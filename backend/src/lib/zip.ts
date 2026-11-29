import zlib from 'zlib';

// Minimal ZIP reader: finds one entry via the central directory and returns
// its bytes. No dependency, read-only, never touches the filesystem (so
// "../" entry names are harmless). Supports "stored" (0) and "deflate" (8),
// which is what LinkedIn's data export uses. Rejects ZIP64, multi-disk,
// encrypted and other methods with a clear error instead of guessing.

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;
const EOCD_MIN = 22;
const MAX_COMMENT = 0xffff;

export class ZipError extends Error {}

export const isZip = (buf: Buffer): boolean => buf.length >= 4 && buf.readUInt32LE(0) === LOC_SIG;

interface ZipEntry {
   name: string;
   method: number;
   flags: number;
   compressedSize: number;
   uncompressedSize: number;
   localOffset: number;
}

const findEocd = (buf: Buffer): number => {
   const stop = Math.max(0, buf.length - EOCD_MIN - MAX_COMMENT);
   for (let i = buf.length - EOCD_MIN; i >= stop; i -= 1) {
      if (buf.readUInt32LE(i) === EOCD_SIG) return i;
   }
   throw new ZipError('Not a valid ZIP file (no end of central directory)');
};

const readEntries = (buf: Buffer): ZipEntry[] => {
   if (buf.length < EOCD_MIN) throw new ZipError('Not a valid ZIP file');
   const eocd = findEocd(buf);
   const disk = buf.readUInt16LE(eocd + 4);
   const cdDisk = buf.readUInt16LE(eocd + 6);
   const total = buf.readUInt16LE(eocd + 10);
   const cdSize = buf.readUInt32LE(eocd + 12);
   const cdOffset = buf.readUInt32LE(eocd + 16);
   if (disk !== 0 || cdDisk !== 0) throw new ZipError('Multi-part ZIP files are not supported');
   if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
      throw new ZipError('ZIP64 archives are not supported');
   }
   if (cdOffset + cdSize > buf.length) throw new ZipError('ZIP central directory is out of range');

   const entries: ZipEntry[] = [];
   let p = cdOffset;
   for (let n = 0; n < total; n += 1) {
      if (p + 46 > buf.length || buf.readUInt32LE(p) !== CEN_SIG) {
         throw new ZipError('Corrupt ZIP central directory');
      }
      const flags = buf.readUInt16LE(p + 8);
      const method = buf.readUInt16LE(p + 10);
      const compressedSize = buf.readUInt32LE(p + 20);
      const uncompressedSize = buf.readUInt32LE(p + 24);
      const nameLen = buf.readUInt16LE(p + 28);
      const extraLen = buf.readUInt16LE(p + 30);
      const commentLen = buf.readUInt16LE(p + 32);
      const localOffset = buf.readUInt32LE(p + 42);
      // Bit 11 = UTF-8 name; otherwise CP437, for which latin1 is close enough
      // (we only compare against an ASCII file name).
      const name = buf.toString(flags & 0x800 ? 'utf8' : 'latin1', p + 46, p + 46 + nameLen);
      entries.push({ name, method, flags, compressedSize, uncompressedSize, localOffset });
      p += 46 + nameLen + extraLen + commentLen;
   }
   return entries;
};

const readEntryData = (buf: Buffer, entry: ZipEntry, maxBytes: number): Buffer => {
   if (entry.flags & 0x1) throw new ZipError('Encrypted ZIP entries are not supported');
   if (
      entry.compressedSize === 0xffffffff ||
      entry.uncompressedSize === 0xffffffff ||
      entry.localOffset === 0xffffffff
   ) {
      throw new ZipError('ZIP64 archives are not supported');
   }
   if (entry.uncompressedSize > maxBytes) throw new ZipError('File inside the ZIP is too large');

   const lo = entry.localOffset;
   if (lo + 30 > buf.length || buf.readUInt32LE(lo) !== LOC_SIG) {
      throw new ZipError('Corrupt ZIP local header');
   }
   // WHY re-read name/extra lengths here: the local header's values can differ
   // from the central directory's. Sizes come from the central directory
   // because with flag bit 3 the local ones may be 0.
   const start = lo + 30 + buf.readUInt16LE(lo + 26) + buf.readUInt16LE(lo + 28);
   const end = start + entry.compressedSize;
   if (end > buf.length) throw new ZipError('ZIP entry is out of range');
   const raw = buf.subarray(start, end);

   if (entry.method === 0) return Buffer.from(raw);
   if (entry.method === 8) {
      try {
         // maxOutputLength guards against zip bombs regardless of the declared size.
         return zlib.inflateRawSync(raw, { maxOutputLength: maxBytes });
      } catch {
         throw new ZipError('Could not decompress the file inside the ZIP');
      }
   }
   throw new ZipError(`Unsupported ZIP compression method (${entry.method})`);
};

// Returns the bytes of the first file entry whose name matches, or null.
export const extractZipEntry = (
   buf: Buffer,
   match: (name: string) => boolean,
   maxBytes: number
): Buffer | null => {
   const entry = readEntries(buf).find((e) => !e.name.endsWith('/') && match(e.name));
   return entry ? readEntryData(buf, entry, maxBytes) : null;
};
