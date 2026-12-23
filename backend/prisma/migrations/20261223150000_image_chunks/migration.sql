-- Big uploads (videos, PDFs) are stored in 2MB pieces, so the backend never
-- holds a whole file in memory. Only adds a table; existing files are untouched.
CREATE TABLE "ImageChunk" (
    "imageId" TEXT NOT NULL,
    "index" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "size" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImageChunk_pkey" PRIMARY KEY ("imageId", "index")
);
-- Media is already compressed. EXTERNAL skips recompressing it and lets
-- substring() read just the requested part of a piece.
ALTER TABLE "ImageChunk" ALTER COLUMN "data" SET STORAGE EXTERNAL;
