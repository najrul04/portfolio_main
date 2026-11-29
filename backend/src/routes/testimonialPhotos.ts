import { Router, type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import { prisma } from '../lib/prisma';
import { testimonialPhotoLimiter } from '../lib/rateLimit';
import { PHOTO_FILENAME_PREFIX, cleanupOrphanPhotos } from '../lib/testimonialPhotos';

const router = Router();

// WHY 2MB (vs 5MB for admin uploads): this endpoint is public, and a profile
// photo never needs more. Keeps abusive uploads cheap for the database.
const MAX_PHOTO_BYTES = 2 * 1024 * 1024;

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

// WHY sniff magic bytes: the multipart mimetype is whatever the client claims.
// Checking the real file signature stops non-images (e.g. HTML or SVG with
// script) being stored and later served from our origin.
const detectImageMime = (buf: Buffer): string | null => {
   if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return 'image/jpeg';
   }
   if (
      buf.length >= 8 &&
      buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
   ) {
      return 'image/png';
   }
   if (
      buf.length >= 12 &&
      buf.toString('ascii', 0, 4) === 'RIFF' &&
      buf.toString('ascii', 8, 12) === 'WEBP'
   ) {
      return 'image/webp';
   }
   return null;
};

const upload = multer({
   storage: multer.memoryStorage(),
   limits: { fileSize: MAX_PHOTO_BYTES, files: 1, fields: 0 },
   fileFilter: (_req, file, cb) => {
      if (!ALLOWED_MIME.has(file.mimetype)) {
         cb(new Error('Only JPEG, PNG or WebP images are allowed'));
         return;
      }
      cb(null, true);
   },
});

// POST /testimonial-photos — public. Multipart field name: "photo".
// Returns { id }. The client passes `id` as `photoId` to submitTestimonial.
// No public URL: GET /images/:id only serves the photo once its testimonial
// is APPROVED (see routes/images.ts).
router.post(
   '/testimonial-photos',
   // Rate limit BEFORE parsing so rejected callers never cost us a 2MB read.
   (req: Request, res: Response, next: NextFunction) => {
      if (!testimonialPhotoLimiter.hit(req.ip ?? 'unknown')) {
         return res.status(429).json({ error: 'Too many uploads. Please try again later.' });
      }
      next();
   },
   (req: Request, res: Response, next: NextFunction) => {
      upload.single('photo')(req, res, (err: unknown) => {
         if (err instanceof multer.MulterError) {
            const message =
               err.code === 'LIMIT_FILE_SIZE' ? 'Photo must be 2MB or smaller' : err.message;
            return res.status(400).json({ error: message });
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
         return res.status(400).json({ error: 'No file uploaded (expected field name "photo")' });
      }

      const mimeType = detectImageMime(file.buffer);
      if (!mimeType) {
         return res.status(400).json({ error: 'Only JPEG, PNG or WebP images are allowed' });
      }

      // Throttled sweep of photos never attached to a testimonial.
      void cleanupOrphanPhotos(prisma);

      try {
         const image = await prisma.image.create({
            data: {
               // WHY not the original name: it is visitor input and never needed.
               filename: `${PHOTO_FILENAME_PREFIX}${mimeType.split('/')[1]}`,
               mimeType,
               data: file.buffer,
               size: file.size,
            },
            select: { id: true },
         });
         return res.status(201).json({ id: image.id });
      } catch (err) {
         console.error('Testimonial photo upload failed:', err);
         return res.status(500).json({ error: 'Upload failed' });
      }
   }
);

export default router;
