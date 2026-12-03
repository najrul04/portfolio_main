import { Router, type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import { prisma } from '../lib/prisma';
import { requireRestAuth } from '../middleware/auth.middleware';
import { isTestimonialPhoto, verifyPhotoSignature } from '../lib/testimonialPhotos';

const router = Router();

// 5MB cap — generous enough for most photos, small enough to keep DB rows
// reasonable. Above this, force users to compress (or, in the future, swap
// to an object store).
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
// PDFs (slide decks shown as a carousel in posts) get a bigger cap.
// Must match MAX_PDF_BYTES in frontend/lib/uploadImage.ts.
const MAX_PDF_BYTES = 15 * 1024 * 1024;
const isPdf = (mimetype: string) => mimetype === 'application/pdf';

// memoryStorage = file kept as a Buffer in RAM instead of written to disk first.
// At 5MB max this is fine; for huge files you'd switch to diskStorage + stream
// from disk to Postgres to keep memory flat.
const upload = multer({
   storage: multer.memoryStorage(),
   // Multer only knows one limit, so it gets the larger (PDF) cap and the
   // image cap is enforced in the route handler.
   limits: { fileSize: MAX_PDF_BYTES },
   fileFilter: (_req, file, cb) => {
      if (!file.mimetype.startsWith('image/') && !isPdf(file.mimetype)) {
         // Multer's typings want `cb(null, false)` for "reject", or `cb(error)` for crash.
         // We pass an Error so the route's error handler can return a clean 400.
         cb(new Error('Only image or PDF files are allowed'));
         return;
      }
      cb(null, true);
   },
});

// POST /images — admin-only upload. Multipart field name: "image".
router.post(
   '/images',
   requireRestAuth,
   // We catch multer errors via an arrow wrapper so file-too-large / wrong-mime
   // become 400 JSON responses instead of unhandled exceptions.
   (req: Request, res: Response, next: NextFunction) => {
      upload.single('image')(req, res, (err: unknown) => {
         if (err instanceof multer.MulterError) {
            return res.status(400).json({ error: err.message });
         }
         if (err instanceof Error) {
            return res.status(400).json({ error: err.message });
         }
         next();
      });
   },
   async (req: Request, res: Response) => {
      const file = req.file;
      if (!file) {
         return res.status(400).json({ error: 'No file uploaded (expected field name "image")' });
      }
      if (!isPdf(file.mimetype) && file.size > MAX_UPLOAD_BYTES) {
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

      // Build absolute URL the client can drop straight into markdown.
      // Why absolute (not relative): the markdown rendered on /blog/[slug] needs to
      // work even if the frontend is ever hosted on a different origin from the API.
      const baseUrl = `${req.protocol}://${req.get('host')}`;
      res.status(201).json({
         ...image,
         url: `${baseUrl}/images/${image.id}`,
      });
   }
);

// GET /images/:id — public. Streams the bytes with proper Content-Type so
// browsers render it inside <img> tags natively.
router.get('/images/:id', async (req: Request, res: Response) => {
   const image = await prisma.image.findUnique({
      where: { id: req.params.id },
   });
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
   res.send(image.data);
});

export default router;
