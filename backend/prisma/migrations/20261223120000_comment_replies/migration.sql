-- Replies to blog comments: a reply points at the comment it answers.
-- Nullable, so existing comments are untouched.
ALTER TABLE "Comment" ADD COLUMN "parentId" TEXT;
CREATE INDEX "Comment_parentId_idx" ON "Comment"("parentId");
ALTER TABLE "Comment" ADD CONSTRAINT "Comment_parentId_fkey"
    FOREIGN KEY ("parentId") REFERENCES "Comment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
