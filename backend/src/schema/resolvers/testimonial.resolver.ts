import { GraphQLError } from 'graphql';
import type { Testimonial, TestimonialStatus } from '@prisma/client';
import type { GraphQLContext } from '../../context';
import { requireAuth } from '../../lib/requireAuth';
import { testimonialAttemptLimiter, testimonialSubmitLimiter } from '../../lib/rateLimit';
import {
   PHOTO_FILENAME_PREFIX,
   cleanupOrphanPhotos,
   signedPhotoQuery,
} from '../../lib/testimonialPhotos';
import { sendNewTestimonialEmail } from '../../lib/mailer';

interface TestimonialSubmitInput {
   name: string;
   designation: string;
   country: string;
   email: string;
   review: string;
   linkedinUrl?: string | null;
   photoId?: string | null;
   website?: string | null; // honeypot: hidden in the form, humans leave it empty
}

// Hard caps on every public field. WHY: no validation library in this repo,
// and the public mutation must never store unbounded visitor input.
const LIMITS = {
   name: 100,
   designation: 150,
   country: 80,
   email: 200,
   review: 3000,
   linkedinUrl: 300,
} as const;
const MIN_REVIEW_CHARS = 20;

// WHY a cap: even with per-IP limits, many IPs could flood the queue. Past
// this many unreviewed rows, new submissions are refused until the owner
// moderates.
const MAX_PENDING = 200;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES: readonly TestimonialStatus[] = ['PENDING', 'APPROVED', 'REJECTED'];

const badInput = (message: string) =>
   new GraphQLError(message, { extensions: { code: 'BAD_USER_INPUT' } });

// Trims, collapses whitespace and enforces the length cap.
const cleanText = (value: unknown, field: keyof typeof LIMITS, label: string): string => {
   if (typeof value !== 'string') throw badInput(`${label} is required`);
   // WHY keep \n in review only: the other fields are single-line labels.
   const normalized =
      field === 'review'
         ? value.replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ')
         : value.replace(/\s+/g, ' ');
   const trimmed = normalized.trim();
   if (!trimmed) throw badInput(`${label} is required`);
   if (trimmed.length > LIMITS[field]) {
      throw badInput(`${label} must be ${LIMITS[field]} characters or fewer`);
   }
   return trimmed;
};

// Only https LinkedIn URLs. Parsed with URL so tricks like
// "https://linkedin.com.evil.com" or "javascript:" never pass.
const cleanLinkedinUrl = (value: string | null | undefined): string | null => {
   const raw = value?.trim();
   if (!raw) return null;
   if (raw.length > LIMITS.linkedinUrl) {
      throw badInput(`LinkedIn URL must be ${LIMITS.linkedinUrl} characters or fewer`);
   }
   let url: URL;
   try {
      url = new URL(raw);
   } catch {
      throw badInput('LinkedIn URL is not valid');
   }
   const host = url.hostname.toLowerCase();
   if (
      url.protocol !== 'https:' ||
      (host !== 'linkedin.com' && host !== 'www.linkedin.com') ||
      url.username ||
      url.password ||
      url.port ||
      url.pathname.length <= 1
   ) {
      throw badInput('LinkedIn URL must look like https://www.linkedin.com/in/your-name');
   }
   url.hash = '';
   return url.toString();
};

const photoUrlFor = (ctx: GraphQLContext, photoImageId: string | null): string | null =>
   photoImageId ? `${ctx.baseUrl}/images/${photoImageId}` : null;

// Admin URLs carry a short-lived signature so the panel can preview photos of
// PENDING and REJECTED submissions, which GET /images/:id hides from the public.
const adminPhotoUrlFor = (ctx: GraphQLContext, photoImageId: string | null): string | null =>
   photoImageId ? `${ctx.baseUrl}/images/${photoImageId}?${signedPhotoQuery(photoImageId)}` : null;

const tooMany = (message: string) =>
   new GraphQLError(message, { extensions: { code: 'TOO_MANY_REQUESTS' } });

// Public shape. WHY an explicit mapper (not a spread): guarantees email and
// moderation fields can never leak through the public query.
const serializePublic = (t: Testimonial, ctx: GraphQLContext) => ({
   id: t.id,
   name: t.name,
   designation: t.designation,
   country: t.country,
   review: t.review,
   linkedinUrl: t.linkedinUrl,
   photoUrl: photoUrlFor(ctx, t.photoImageId),
   date: (t.approvedAt ?? t.createdAt).toISOString(),
});

const serializeAdmin = (t: Testimonial, ctx: GraphQLContext) => ({
   ...t,
   photoUrl: adminPhotoUrlFor(ctx, t.photoImageId),
   approvedAt: t.approvedAt ? t.approvedAt.toISOString() : null,
   createdAt: t.createdAt.toISOString(),
   updatedAt: t.updatedAt.toISOString(),
});

const assertStatus = (status: unknown): TestimonialStatus => {
   if (typeof status === 'string' && (STATUSES as readonly string[]).includes(status)) {
      return status as TestimonialStatus;
   }
   throw badInput('Unknown status');
};

const notFound = () =>
   new GraphQLError('Testimonial not found', { extensions: { code: 'NOT_FOUND' } });

export const testimonialResolvers = {
   Query: {
      // Public: approved only, newest approval first. Small list, no pagination.
      approvedTestimonials: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
         const rows = await ctx.prisma.testimonial.findMany({
            where: { status: 'APPROVED' },
            orderBy: [{ approvedAt: 'desc' }, { createdAt: 'desc' }],
            take: 100,
         });
         return rows.map((t) => serializePublic(t, ctx));
      },

      // Admin only: every submission (optionally one status), includes email.
      testimonials: async (
         _: unknown,
         args: { status?: TestimonialStatus | null },
         ctx: GraphQLContext
      ) => {
         requireAuth(ctx);
         const status = args.status ? assertStatus(args.status) : undefined;
         const rows = await ctx.prisma.testimonial.findMany({
            where: status ? { status } : undefined,
            orderBy: { createdAt: 'desc' },
         });
         return rows.map((t) => serializeAdmin(t, ctx));
      },
   },

   Mutation: {
      submitTestimonial: async (
         _: unknown,
         { input }: { input: TestimonialSubmitInput },
         ctx: GraphQLContext
      ) => {
         // Honeypot: report success so bots move on, but store nothing.
         if (input.website && input.website.trim()) return { ok: true };

         // Loose cap on attempts of any kind. The real quota (3 saved per
         // hour) is checked just before the insert, so a visitor who fixes a
         // validation error does not lose a submission.
         if (!testimonialAttemptLimiter.hit(ctx.ip)) {
            throw tooMany('Too many attempts. Please try again later.');
         }

         const name = cleanText(input.name, 'name', 'Name');
         const designation = cleanText(input.designation, 'designation', 'Designation');
         const country = cleanText(input.country, 'country', 'Country');
         const email = cleanText(input.email, 'email', 'Email').toLowerCase();
         if (!EMAIL_RE.test(email)) throw badInput('Email is not valid');
         const review = cleanText(input.review, 'review', 'Review');
         if (review.length < MIN_REVIEW_CHARS) {
            throw badInput(`Review must be at least ${MIN_REVIEW_CHARS} characters`);
         }
         const linkedinUrl = cleanLinkedinUrl(input.linkedinUrl);

         let photoImageId: string | null = null;
         const photoId = input.photoId?.trim();
         if (photoId) {
            if (!UUID_RE.test(photoId)) throw badInput('Photo is not valid');
            // WHY these checks: the id must be a photo uploaded through the
            // public testimonial endpoint (not an arbitrary blog image) and not
            // already attached to another submission.
            const [image, alreadyUsed] = await Promise.all([
               ctx.prisma.image.findUnique({
                  where: { id: photoId },
                  select: { id: true, filename: true },
               }),
               ctx.prisma.testimonial.count({ where: { photoImageId: photoId } }),
            ]);
            if (!image || !image.filename.startsWith(PHOTO_FILENAME_PREFIX) || alreadyUsed > 0) {
               throw badInput('Photo is not valid. Please upload it again.');
            }
            photoImageId = image.id;
         }

         // One waiting submission per email. WHY: stops a single address from
         // filling the moderation queue (and the owner's inbox).
         const [pending, pendingForEmail] = await Promise.all([
            ctx.prisma.testimonial.count({ where: { status: 'PENDING' } }),
            ctx.prisma.testimonial.count({ where: { status: 'PENDING', email } }),
         ]);
         if (pendingForEmail > 0) {
            throw badInput('You already have a testimonial waiting for review. Thank you!');
         }
         if (pending >= MAX_PENDING) {
            throw tooMany('Submissions are paused right now. Please try again later.');
         }

         // Counted only now, after every check passed, so only real saves
         // use up the per-IP quota.
         if (!testimonialSubmitLimiter.hit(ctx.ip)) {
            throw tooMany('Too many submissions. Please try again later.');
         }

         await ctx.prisma.testimonial.create({
            data: { name, designation, country, email, review, linkedinUrl, photoImageId },
         });

         // Fire and forget: the row is already saved, and a mail failure must
         // not fail the request (sendNewTestimonialEmail never throws).
         void sendNewTestimonialEmail({
            name,
            designation,
            country,
            email,
            review,
            linkedinUrl,
            hasPhoto: photoImageId !== null,
         });
         // Throttled; removes photos that were uploaded but never attached.
         void cleanupOrphanPhotos(ctx.prisma);

         return { ok: true };
      },

      setTestimonialStatus: async (
         _: unknown,
         args: { id: string; status: TestimonialStatus },
         ctx: GraphQLContext
      ) => {
         requireAuth(ctx);
         const status = assertStatus(args.status);
         const existing = await ctx.prisma.testimonial.findUnique({ where: { id: args.id } });
         if (!existing) throw notFound();
         const updated = await ctx.prisma.testimonial.update({
            where: { id: args.id },
            data: {
               status,
               // Approval time is the public date. Keep the first approval time
               // on re-approve; clear it when moved out of APPROVED.
               approvedAt: status === 'APPROVED' ? (existing.approvedAt ?? new Date()) : null,
            },
         });
         return serializeAdmin(updated, ctx);
      },

      deleteTestimonial: async (_: unknown, { id }: { id: string }, ctx: GraphQLContext) => {
         requireAuth(ctx);
         const existing = await ctx.prisma.testimonial.findUnique({ where: { id } });
         if (!existing) throw notFound();
         // Remove the photo bytes too so deleted submissions leave no orphans.
         await ctx.prisma.$transaction([
            ctx.prisma.testimonial.delete({ where: { id } }),
            ...(existing.photoImageId
               ? [ctx.prisma.image.deleteMany({ where: { id: existing.photoImageId } })]
               : []),
         ]);
         return true;
      },

      // Bulk clean-up for spam: deletes every PENDING submission and its photo.
      // Returns how many submissions were removed.
      deletePendingTestimonials: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
         requireAuth(ctx);
         const pending = await ctx.prisma.testimonial.findMany({
            where: { status: 'PENDING' },
            select: { id: true, photoImageId: true },
         });
         if (pending.length === 0) return 0;
         const photoIds = pending
            .map((t) => t.photoImageId)
            .filter((id): id is string => id !== null);
         await ctx.prisma.$transaction([
            ctx.prisma.testimonial.deleteMany({ where: { id: { in: pending.map((t) => t.id) } } }),
            ctx.prisma.image.deleteMany({ where: { id: { in: photoIds } } }),
         ]);
         return pending.length;
      },
   },
};
