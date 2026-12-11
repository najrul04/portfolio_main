-- Topic groups / series for blog posts (AI Engineering, JavaScript relearning, ...).
CREATE TABLE "PostGroup" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PostGroup_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PostGroup_key_key" ON "PostGroup"("key");

ALTER TABLE "Post" ADD COLUMN "groupId" TEXT;
CREATE INDEX "Post_groupId_idx" ON "Post"("groupId");
ALTER TABLE "Post" ADD CONSTRAINT "Post_groupId_fkey"
    FOREIGN KEY ("groupId") REFERENCES "PostGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;
