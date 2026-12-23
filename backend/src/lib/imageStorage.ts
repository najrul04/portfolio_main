import { once } from 'node:events';
import type { Request, Response } from 'express';
import { prisma } from './prisma';

// Reads and checks uploaded files without ever holding a whole one in memory.
// WHY: the backend runs on a 512MB instance, and Prisma needs several times a
// value's size to move it. One 50MB video was enough to crash the site.

// Size of every stored piece except the last. Must match UPLOAD_CHUNK_BYTES in
// frontend/lib/uploadImage.ts. Never change it without migrating stored files:
// it is how a byte position is mapped to a piece.
export const UPLOAD_CHUNK_BYTES = 2 * 1024 * 1024;

// How much one database read returns, and how many run at the same time across
// all visitors. Together they cap memory however many people are watching.
const READ_BYTES = 512 * 1024;
const MAX_PARALLEL_READS = 3;

const ABANDONED_AFTER_MS = 24 * 60 * 60 * 1000;

export interface StoredFile {
   id: string;
   filename: string;
   mimeType: string;
   size: number;
   // true: bytes are in ImageChunk. false: in Image.data (small or older files).
   chunked: boolean;
}

export const getStoredFile = async (id: string): Promise<StoredFile | null> => {
   // Raw SQL because Prisma can't check a column's length without loading it.
   const rows = await prisma.$queryRaw<StoredFile[]>`
      SELECT "id", "filename", "mimeType", "size", (octet_length("data") = 0) AS "chunked"
      FROM "Image" WHERE "id" = ${id}`;
   return rows[0] ?? null;
};

let activeReads = 0;
const waitingReads: (() => void)[] = [];

// Runs `read` once a slot is free, in the order asked.
const withReadSlot = async <T>(read: () => Promise<T>): Promise<T> => {
   if (activeReads >= MAX_PARALLEL_READS) {
      // The finishing read hands its slot over, so activeReads stays the same.
      await new Promise<void>((resolve) => waitingReads.push(resolve));
   } else {
      activeReads++;
   }
   try {
      return await read();
   } finally {
      const next = waitingReads.shift();
      if (next) next();
      else activeReads--;
   }
};

// Reads up to `length` bytes from `start`. May return fewer: a read never
// crosses into the next piece.
const readPart = async (file: StoredFile, start: number, length: number): Promise<Buffer> => {
   const offset = file.chunked ? start % UPLOAD_CHUNK_BYTES : start;
   const from = offset + 1; // SQL positions start at 1
   const count = Math.min(length, READ_BYTES, file.chunked ? UPLOAD_CHUNK_BYTES - offset : READ_BYTES);
   const rows = file.chunked
      ? await prisma.$queryRaw<{ part: Uint8Array }[]>`
           SELECT substring("data" FROM ${from}::int FOR ${count}::int) AS "part" FROM "ImageChunk"
           WHERE "imageId" = ${file.id} AND "index" = ${Math.floor(start / UPLOAD_CHUNK_BYTES)}::int`
      : await prisma.$queryRaw<{ part: Uint8Array }[]>`
           SELECT substring("data" FROM ${from}::int FOR ${count}::int) AS "part" FROM "Image"
           WHERE "id" = ${file.id}`;
   const part = rows[0]?.part;
   if (!part || part.length === 0) throw new Error(`File ${file.id} has no bytes at ${start}`);
   return Buffer.from(part);
};

// Sends bytes start..end (inclusive), reading the next part only once the
// visitor's connection has taken the previous one.
export const streamStoredFile = async (
   file: StoredFile,
   start: number,
   end: number,
   req: Request,
   res: Response
): Promise<void> => {
   if (req.method === 'HEAD') {
      res.end();
      return;
   }
   const closed = new AbortController();
   res.once('close', () => closed.abort());

   let position = start;
   while (position <= end) {
      const from = position;
      const part = await withReadSlot(async () =>
         closed.signal.aborted ? null : readPart(file, from, end - from + 1)
      );
      // Browsers drop video requests all the time (seeking, leaving the page).
      if (!part || closed.signal.aborted) return;
      position += part.length;
      if (!res.write(part)) {
         try {
            await once(res, 'drain', { signal: closed.signal });
         } catch {
            return; // the visitor left
         }
      }
   }
   res.end();
};

// True when every piece is present and full-sized, adding up to `size`.
export const chunksMatchSize = async (imageId: string, size: number): Promise<boolean> => {
   const chunks = await prisma.imageChunk.findMany({
      where: { imageId },
      select: { index: true, size: true },
      orderBy: { index: 'asc' },
   });
   if (chunks.length !== Math.ceil(size / UPLOAD_CHUNK_BYTES)) return false;
   return chunks.every(
      (chunk, i) =>
         chunk.index === i && chunk.size === Math.min(UPLOAD_CHUNK_BYTES, size - i * UPLOAD_CHUNK_BYTES)
   );
};

// Removes pieces of uploads that never finished (closed tab, lost connection).
export const deleteAbandonedChunks = async (): Promise<void> => {
   const old = await prisma.imageChunk.findMany({
      where: { createdAt: { lt: new Date(Date.now() - ABANDONED_AFTER_MS) } },
      select: { imageId: true },
      distinct: ['imageId'],
   });
   const ids = old.map((chunk) => chunk.imageId);
   const finished = await prisma.image.findMany({ where: { id: { in: ids } }, select: { id: true } });
   const finishedIds = new Set(finished.map((image) => image.id));
   const abandoned = ids.filter((id) => !finishedIds.has(id));
   if (abandoned.length > 0) {
      await prisma.imageChunk.deleteMany({ where: { imageId: { in: abandoned } } });
   }
};
