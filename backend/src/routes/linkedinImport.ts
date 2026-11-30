import { Router, type Response, type NextFunction } from 'express';
import multer from 'multer';
import { prisma } from '../lib/prisma';
import { requireRestAuth, type AuthedRequest } from '../middleware/auth.middleware';
import { ImportError, importLinkedInShares, readSharesCsv } from '../lib/linkedinImport';
import { ZipError } from '../lib/zip';

const router = Router();

// Full LinkedIn export ZIPs include media and can be large; 50MB covers them.
// WHY memory storage: admin-only, one file at a time, and we never want the
// upload on disk.
const MAX_IMPORT_BYTES = 50 * 1024 * 1024;

const upload = multer({
   storage: multer.memoryStorage(),
   limits: { fileSize: MAX_IMPORT_BYTES, files: 1, fields: 5 },
   fileFilter: (_req, file, cb) => {
      // WHY by extension: browsers report ZIP/CSV mimetypes inconsistently
      // (application/x-zip-compressed, text/plain, application/vnd.ms-excel).
      // The content is checked again after upload.
      if (!/\.(zip|csv)$/i.test(file.originalname)) {
         cb(new Error('Upload the LinkedIn export .zip or its Shares.csv'));
         return;
      }
      cb(null, true);
   },
});

// Multipart text fields arrive as strings. Missing means the default.
const flag = (value: unknown, fallback: boolean): boolean => {
   if (typeof value !== 'string' || value === '') return fallback;
   return value === 'true' || value === '1' || value === 'on';
};

// POST /admin/linkedin-import — admin only. Multipart:
//   file    (required) LinkedIn export .zip or Shares.csv
//   publish (optional, default "true")  publish the imported posts
//   dryRun  (optional, default "false") parse and preview only, write nothing
// 200 -> ImportResult (see lib/linkedinImport.ts). Errors -> { error }.
router.post(
   '/admin/linkedin-import',
   requireRestAuth,
   (req: AuthedRequest, res: Response, next: NextFunction) => {
      upload.single('file')(req, res, (err: unknown) => {
         if (err instanceof multer.MulterError) {
            const message =
               err.code === 'LIMIT_FILE_SIZE' ? 'File must be 50MB or smaller' : err.message;
            return res.status(400).json({ error: message });
         }
         if (err instanceof Error) {
            return res.status(400).json({ error: err.message });
         }
         next();
      });
   },
   async (req: AuthedRequest, res: Response) => {
      const file = req.file;
      if (!file) {
         return res.status(400).json({ error: 'No file uploaded (expected field name "file")' });
      }
      const body: Record<string, unknown> =
         typeof req.body === 'object' && req.body !== null ? req.body : {};

      try {
         const csvText = readSharesCsv(file.buffer);
         const result = await importLinkedInShares(prisma, csvText, {
            publish: flag(body.publish, true),
            dryRun: flag(body.dryRun, false),
         });
         return res.json(result);
      } catch (err) {
         if (err instanceof ImportError || err instanceof ZipError) {
            return res.status(400).json({ error: err.message });
         }
         console.error('LinkedIn import failed:', err);
         return res.status(500).json({ error: 'Import failed' });
      }
   }
);

export default router;
