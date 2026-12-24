import express, { Router, type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import { prisma } from '../lib/prisma';
import {
   UPLOAD_CHUNK_BYTES,
   chunksMatchSize,
   deleteAbandonedChunks,
   getStoredFile,
   streamStoredFile,
} from '../lib/imageStorage';
import { requireRestAuth } from '../middleware/auth.middleware';
import { isTestimonialPhoto, verifyPhotoSignature } from '../lib/testimonialPhotos';

const router = Router();

type AsyncHandler = (req: Request, res: Response) => Promise<unknown>;

// WHY: Express 4 ignores rejected promises, and Node exits on an unhandled one.
// Without this a single failed database call takes the whole backend down.
const handleAsync =
   (handler: AsyncHandler) =>
   (req: Request, res: Response, next: NextFunction): void => {
      handler(req, res).catch(next);
   };

// Parses a single "bytes=start-end" Range header into an inclusive [start, end].
// Returns null when there is no (usable) header, so the full file is sent, and
// 'invalid' when the range can't be satisfied (416). Multi-range requests are
// rare for video and fall back to the full file.
const parseRange = (header: string | undefined, size: number): [number, number] | null | 'invalid' => {
   if (!header) return null;
   const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
   if (!match) return null;
   const [, rawStart, rawEnd] = match;
   if (rawStart === '' && rawEnd === '') return null;
   let start: number;
   let end: number;
   if (rawStart === '') {
      // "bytes=-500" = the last 500 bytes.
      start = Math.max(size - Number(rawEnd), 0);
      end = size - 1;
   } else {
      start = Number(rawStart);
      end = rawEnd === '' ? size - 1 : Math.min(Number(rawEnd), size - 1);
   }
   if (start >= size || start > end) return 'invalid';
   return [start, end];
};

// 5MB cap — generous enough for most photos, small enough to keep DB rows
// reasonable. Above this, force users to compress (or, in the future, swap
// to an object store).
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
// PDFs (slide decks shown as a carousel in posts) get a bigger cap.
// Must match MAX_PDF_BYTES in frontend/lib/uploadImage.ts.
const MAX_PDF_BYTES = 15 * 1024 * 1024;
const isPdf = (mimetype: string) => mimetype === 'application/pdf';
// Videos embedded in posts. Must match MAX_VIDEO_BYTES in frontend/lib/uploadImage.ts.
// WHY 50MB: bytes live in Postgres (no object store yet), so this keeps one
// upload from eating the database quota. Long videos belong on YouTube.
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
// WHY a fixed list instead of video/*: only formats every modern browser can
// play in a <video> tag. .mov (quicktime) is H.264 from phones in practice.
const VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
const isVideo = (mimetype: string) => VIDEO_TYPES.has(mimetype);

const maxBytesFor = (mimetype: string): number => {
   if (isVideo(mimetype)) return MAX_VIDEO_BYTES;
   return isPdf(mimetype) ? MAX_PDF_BYTES : MAX_UPLOAD_BYTES;
};
const isAllowedType = (mimetype: string): boolean =>
   mimetype.startsWith('image/') || isPdf(mimetype) || isVideo(mimetype);
const TYPE_ERROR = 'Only image, PDF or video (MP4, WebM, MOV) files are allowed';

// Build absolute URL the client can drop straight into markdown.
// Why absolute (not relative): the markdown rendered on /blog/[slug] needs to
// work even if the frontend is ever hosted on a different origin from the API.
// WHY PUBLIC_API_URL first: the local backend writes to the same database as
// the live site, so an upload made on localhost must still be saved with the
// public address, or it breaks on najrul.com. Falls back to the request host.
const publicUrl = (req: Request, id: string): string => {
   const baseUrl =
      process.env.PUBLIC_API_URL?.replace(/\/+$/, '') || `${req.protocol}://${req.get('host')}`;
   return `${baseUrl}/images/${id}`;
};

// memoryStorage = file kept as a Buffer in RAM instead of written to disk first.
// WHY capped at the PDF size: Prisma needs several times the file size to save
// it, and a 50MB video ran the 512MB Render instance out of memory. Anything
// over UPLOAD_CHUNK_BYTES should use the chunked routes below.
const upload = multer({
   storage: multer.memoryStorage(),
   // Multer only knows one limit; the image cap is enforced in the route handler.
   limits: { fileSize: MAX_PDF_BYTES },
   fileFilter: (_req, file, cb) => {
      if (!isAllowedType(file.mimetype)) {
         // Multer's typings want `cb(null, false)` for "reject", or `cb(error)` for crash.
         // We pass an Error so the route's error handler can return a clean 400.
         cb(new Error(TYPE_ERROR));
         return;
      }
      cb(null, true);
   },
});

// POST /images: admin-only upload for small files. Multipart field name: "image".
router.post(
   '/images',
   requireRestAuth,
   // We catch multer errors via an arrow wrapper so file-too-large / wrong-mime
   // become 400 JSON responses instead of unhandled exceptions.
   (req: Request, res: Response, next: NextFunction) => {
      upload.single('image')(req, res, (err: unknown) => {
         if (err instanceof multer.MulterError) {
            if (err.code === 'LIMIT_FILE_SIZE') {
               return res.status(400).json({ error: 'File too large. Reload the page and try again.' });
            }
            return res.status(400).json({ error: err.message });
         }
         if (err instanceof Error) {
            return res.status(400).json({ error: err.message });
         }
         next();
      });
   },
   handleAsync(async (req, res) => {
      const file = req.file;
      if (!file) {
         return res.status(400).json({ error: 'No file uploaded (expected field name "image")' });
      }
      if (file.size > maxBytesFor(file.mimetype)) {
         return res.status(400).json({ error: 'File too large' });
      }

      const image = await prisma.image.create({
         data: {
            filename: file.originalname,
            mimeType: file.mimetype,
            data: file.buffer,
            size: file.size,
         },
         select: { id: true, filename: true, mimeType: true, size: true, createdAt: true },
      });

      res.status(201).json({ ...image, url: publicUrl(req, image.id) });
   })
);

// Chunked upload, used for anything over UPLOAD_CHUNK_BYTES:
//   PUT    /images/uploads/:id/:index    one raw piece, safe to resend
//   POST   /images/uploads/:id/complete  checks the pieces, makes the file public
//   DELETE /images/uploads/:id           cancelled: drop the pieces
// The browser picks the id (a UUID), which also becomes the file's public id.
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const MAX_CHUNKS = Math.ceil(MAX_VIDEO_BYTES / UPLOAD_CHUNK_BYTES);
const imageExists = async (id: string): Promise<boolean> =>
   (await prisma.image.count({ where: { id } })) > 0;

router.put(
   '/images/uploads/:id/:index',
   requireRestAuth,
   express.raw({ type: 'application/octet-stream', limit: UPLOAD_CHUNK_BYTES }),
   handleAsync(async (req, res) => {
      const { id } = req.params;
      const index = Number(req.params.index);
      const data: unknown = req.body;
      if (!UUID_RE.test(id) || !Number.isInteger(index) || index < 0 || index >= MAX_CHUNKS) {
         return res.status(400).json({ error: 'Invalid upload' });
      }
      if (!Buffer.isBuffer(data) || data.length === 0) {
         return res.status(400).json({ error: 'Empty upload' });
      }
      // A finished file is cached forever by browsers, so it must never change.
      if (await imageExists(id)) {
         return res.status(409).json({ error: 'This upload is already finished' });
      }
      await prisma.imageChunk.upsert({
         where: { imageId_index: { imageId: id, index } },
         create: { imageId: id, index, data, size: data.length },
         update: { data, size: data.length },
         select: { index: true },
      });
      res.status(204).end();
   })
);

router.post(
   '/images/uploads/:id/complete',
   requireRestAuth,
   express.json({ limit: '10kb' }),
   handleAsync(async (req, res) => {
      const { id } = req.params;
      const { filename, mimeType, size } = (req.body ?? {}) as Record<string, unknown>;
      if (!UUID_RE.test(id) || typeof filename !== 'string' || !filename || !Number.isInteger(size)) {
         return res.status(400).json({ error: 'Invalid upload' });
      }
      if (typeof mimeType !== 'string' || !isAllowedType(mimeType)) {
         return res.status(400).json({ error: TYPE_ERROR });
      }
      const bytes = size as number;
      if (bytes <= 0 || bytes > maxBytesFor(mimeType)) {
         return res.status(400).json({ error: 'File too large' });
      }
      const select = { id: true, filename: true, mimeType: true, size: true, createdAt: true };

      // Resent after a lost response: the file is already there.
      const existing = await prisma.image.findUnique({ where: { id }, select });
      if (existing) {
         return res.json({ ...existing, url: publicUrl(req, id) });
      }
      if (!(await chunksMatchSize(id, bytes))) {
         return res.status(400).json({ error: 'The upload is incomplete. Try again.' });
      }

      const image = await prisma.image.create({
         data: { id, filename, mimeType, size: bytes, data: Buffer.alloc(0) },
         select,
      });
      res.status(201).json({ ...image, url: publicUrl(req, id) });

      deleteAbandonedChunks().catch((err) => console.error('Chunk cleanup failed:', err));
   })
);

router.delete(
   '/images/uploads/:id',
   requireRestAuth,
   handleAsync(async (req, res) => {
      const { id } = req.params;
      if (!(await imageExists(id))) {
         await prisma.imageChunk.deleteMany({ where: { imageId: id } });
      }
      res.status(204).end();
   })
);

// GET /images/:id: public. Streams the bytes with proper Content-Type so
// browsers render it inside <img> tags natively.
router.get('/images/:id', handleAsync(async (req, res) => {
   const image = await getStoredFile(req.params.id);
   if (!image) {
      return res.status(404).json({ error: 'Image not found' });
   }

   // Visitor testimonial photos are only public once their testimonial is
   // APPROVED. WHY: otherwise the public upload endpoint would work as a free
   // image host, and rejected or abandoned photos would stay reachable.
   // The admin panel previews pending photos through a short-lived signed URL.
   let cacheControl = 'public, max-age=31536000, immutable';
   if (isTestimonialPhoto(image.filename)) {
      if (verifyPhotoSignature(image.id, req.query.exp, req.query.sig)) {
         cacheControl = 'private, no-store';
      } else {
         const approved = await prisma.testimonial.count({
            where: { photoImageId: image.id, status: 'APPROVED' },
         });
         if (approved === 0) {
            return res.status(404).json({ error: 'Image not found' });
         }
         // Short cache: the owner can still reject or delete it later.
         cacheControl = 'public, max-age=300';
      }
   }

   // Image IDs are UUIDs that never change → safe to cache aggressively.
   // `immutable` tells the browser it never needs to revalidate.
   res.set('Content-Type', image.mimeType);
   res.set('Content-Length', image.size.toString());
   res.set('Cache-Control', cacheControl);
   // WHY: public uploads now exist; never let a browser sniff bytes into
   // something other than the stored image type.
   res.set('X-Content-Type-Options', 'nosniff');
   if (isPdf(image.mimeType)) res.set('Content-Disposition', 'inline');

   // Contents never change for an id, so the id is the version.
   res.set('ETag', `"${image.id}"`);
   if (req.fresh) return res.status(304).end();

   // Videos need HTTP Range support. WHY: Safari/iOS refuse to play a <video>
   // whose server ignores Range, and every browser uses ranges to seek.
   if (isVideo(image.mimeType)) {
      res.set('Accept-Ranges', 'bytes');
      const range = parseRange(req.headers.range, image.size);
      if (range === 'invalid') {
         res.set('Content-Range', `bytes */${image.size}`);
         return res.status(416).end();
      }
      if (range) {
         const [start, end] = range;
         res.set('Content-Range', `bytes ${start}-${end}/${image.size}`);
         res.set('Content-Length', String(end - start + 1));
         res.status(206);
         return streamStoredFile(image, start, end, req, res);
      }
   }
   await streamStoredFile(image, 0, image.size - 1, req, res);
}));

// Anything that failed above: JSON for the upload UI, details only in the log.
router.use((err: Error & { status?: number }, _req: Request, res: Response, _next: NextFunction) => {
   // Mid-stream failure: cut the connection so the browser knows it is incomplete.
   if (res.headersSent) {
      console.error('File stream failed:', err);
      return res.destroy();
   }
   const status = err.status && err.status < 500 ? err.status : 500;
   if (status === 500) console.error('File request failed:', err);
   res.removeHeader('Content-Length');
   res.removeHeader('ETag');
   res.set('Cache-Control', 'no-store');
   res.status(status).json({
      error: status === 413 ? 'Upload piece too large' : status === 500 ? 'The server could not process that file.' : err.message,
   });
});

export default router;
