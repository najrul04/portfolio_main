-- Scheduled posting: a post is live when published = true AND
-- "publishedAt" <= now(). Visibility is computed at read time, so no cron job
-- is needed. Additive only: existing published posts are backfilled with their
-- creation time, so they stay visible with the same public date.

-- AlterTable
ALTER TABLE "Post" ADD COLUMN "publishedAt" TIMESTAMP(3);

-- Backfill
UPDATE "Post" SET "publishedAt" = "createdAt" WHERE "published" = true;

-- DropIndex
DROP INDEX IF EXISTS "Post_published_createdAt_idx";

-- CreateIndex
CREATE INDEX "Post_published_publishedAt_idx" ON "Post"("published", "publishedAt");
