-- Optional video shown at the top of a post. Nullable, so existing rows and
-- older backend builds are unaffected.
ALTER TABLE "Post" ADD COLUMN "coverVideo" TEXT;
