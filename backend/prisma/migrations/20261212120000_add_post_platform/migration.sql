-- Where a blog post was also published (card logo + /blog platform filter).
CREATE TYPE "PostPlatform" AS ENUM ('LINKEDIN', 'LINKEDIN_NEWSLETTER', 'SUBSTACK');

ALTER TABLE "Post" ADD COLUMN "platform" "PostPlatform";

-- Backfill from existing source links so current posts land in the right filter.
-- LinkedIn articles/newsletters live under /pulse/ or /newsletters/.
UPDATE "Post" SET "platform" = 'LINKEDIN_NEWSLETTER'
  WHERE "sourceUrl" ~* 'linkedin\.com/(pulse|newsletters)/';
UPDATE "Post" SET "platform" = 'LINKEDIN'
  WHERE "platform" IS NULL AND "sourceUrl" ~* '://([a-z0-9-]+\.)*linkedin\.com/';
UPDATE "Post" SET "platform" = 'SUBSTACK'
  WHERE "platform" IS NULL AND "sourceUrl" ~* '://([a-z0-9-]+\.)*substack\.com';

CREATE INDEX "Post_platform_idx" ON "Post"("platform");
