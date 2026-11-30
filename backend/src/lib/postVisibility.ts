import type { Prisma } from '@prisma/client';

// Single source of truth for "can a visitor see this post?".
// A post is LIVE when it is published AND its publishedAt has passed.
// WHY null counts as live: the previous backend (still running in prod until
// this deploys) publishes posts without setting publishedAt. Treating
// "published, no date" as live keeps those posts from vanishing after deploy.
// WHY computed at read time (no cron): a scheduled post goes live the first
// request after its time, so a sleeping Render instance can never miss it.

export const livePostWhere = (now: Date = new Date()) =>
   ({
      published: true,
      OR: [{ publishedAt: null }, { publishedAt: { lte: now } }],
   }) satisfies Prisma.PostWhereInput;

export const isPostLive = (
   post: { published: boolean; publishedAt: Date | null },
   now: Date = new Date()
): boolean => post.published && (post.publishedAt === null || post.publishedAt <= now);

// Published but its time has not come yet.
export const isPostScheduled = (
   post: { published: boolean; publishedAt: Date | string | null },
   now: Date = new Date()
): boolean =>
   post.published && post.publishedAt !== null && new Date(post.publishedAt) > now;
