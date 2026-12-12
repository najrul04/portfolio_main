-- Platforms become a table so the admin can add new ones (name + logo).
CREATE TABLE "Platform" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "logoUrl" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Platform_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Platform_key_key" ON "Platform"("key");

-- The three built-in platforms (logos come from the frontend by key).
INSERT INTO "Platform" ("id", "key", "name", "sortOrder") VALUES
    ('platform-linkedin', 'linkedin', 'LinkedIn', 1),
    ('platform-linkedin-newsletter', 'linkedin-newsletter', 'LinkedIn newsletter', 2),
    ('platform-substack', 'substack', 'Substack', 3);

-- Move posts from the old enum column to the new link, then drop the enum.
ALTER TABLE "Post" ADD COLUMN "platformId" TEXT;
UPDATE "Post" SET "platformId" = CASE "platform"
    WHEN 'LINKEDIN' THEN 'platform-linkedin'
    WHEN 'LINKEDIN_NEWSLETTER' THEN 'platform-linkedin-newsletter'
    WHEN 'SUBSTACK' THEN 'platform-substack'
END
WHERE "platform" IS NOT NULL;

DROP INDEX "Post_platform_idx";
ALTER TABLE "Post" DROP COLUMN "platform";
DROP TYPE "PostPlatform";

CREATE INDEX "Post_platformId_idx" ON "Post"("platformId");
ALTER TABLE "Post" ADD CONSTRAINT "Post_platformId_fkey"
    FOREIGN KEY ("platformId") REFERENCES "Platform"("id") ON DELETE SET NULL ON UPDATE CASCADE;
