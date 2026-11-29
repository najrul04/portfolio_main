import crypto from 'crypto';
import type { PrismaClient } from '@prisma/client';

// Shared rules for visitor-uploaded testimonial photos (Image rows whose
// filename starts with this prefix). Used by the upload route, GET /images/:id
// and the testimonial resolver so the three always agree.
export const PHOTO_FILENAME_PREFIX = 'testimonial-photo.';

export const isTestimonialPhoto = (filename: string): boolean =>
   filename.startsWith(PHOTO_FILENAME_PREFIX);

const SECRET = process.env.JWT_SECRET;
if (!SECRET) {
   throw new Error('JWT_SECRET is not set. Add it to backend/.env');
}

// WHY signed URLs: the admin panel shows pending photos in <img> tags, which
// cannot send the Bearer header. A short-lived HMAC in the query string lets
// the admin preview a photo that is not public yet.
const ADMIN_PREVIEW_TTL_MS = 60 * 60 * 1000;

const sign = (id: string, exp: number): string =>
   crypto.createHmac('sha256', SECRET).update(`testimonial-photo:${id}:${exp}`).digest('hex');

export const signedPhotoQuery = (id: string): string => {
   const exp = Date.now() + ADMIN_PREVIEW_TTL_MS;
   return `exp=${exp}&sig=${sign(id, exp)}`;
};

export const verifyPhotoSignature = (id: string, exp: unknown, sig: unknown): boolean => {
   if (typeof exp !== 'string' || typeof sig !== 'string') return false;
   const expNum = Number(exp);
   if (!Number.isFinite(expNum) || expNum < Date.now()) return false;
   const expected = Buffer.from(sign(id, expNum), 'hex');
   const given = Buffer.from(sig, 'hex');
   return given.length === expected.length && crypto.timingSafeEqual(given, expected);
};

// Uploads not attached to any testimonial within this window are deleted.
const ORPHAN_MAX_AGE_MS = 60 * 60 * 1000;
// Run the sweep at most this often, however many uploads arrive.
const CLEANUP_INTERVAL_MS = 10 * 60 * 1000;
let lastCleanup = 0;

// Deletes testimonial photos older than an hour that no Testimonial references
// (abandoned forms, failed submits, direct calls to the upload endpoint).
// Throttled and never throws, so callers can fire and forget it.
export const cleanupOrphanPhotos = async (prisma: PrismaClient): Promise<void> => {
   const now = Date.now();
   if (now - lastCleanup < CLEANUP_INTERVAL_MS) return;
   lastCleanup = now;
   try {
      const used = await prisma.testimonial.findMany({
         where: { photoImageId: { not: null } },
         select: { photoImageId: true },
      });
      const usedIds = used.map((t) => t.photoImageId).filter((id): id is string => id !== null);
      await prisma.image.deleteMany({
         where: {
            filename: { startsWith: PHOTO_FILENAME_PREFIX },
            createdAt: { lt: new Date(now - ORPHAN_MAX_AGE_MS) },
            id: { notIn: usedIds },
         },
      });
   } catch (err) {
      console.error('Testimonial photo cleanup failed:', err);
   }
};
