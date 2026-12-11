import type { PrismaClient } from '@prisma/client';
import { csvToRecords, parseCsv } from './csv';
import { extractZipEntry, isZip } from './zip';
import { normalizeTags } from './tags';
import { generateSlug, uniqueSlug } from './slug';

// Imports the owner's LinkedIn posts from the member data export.
// WHY an export file (not the API): LinkedIn's API does not let a member read
// their own personal posts, but "Get a copy of your data" includes Shares.csv.

// Inflated Shares.csv cap. Exports with years of posts are a few MB at most.
const MAX_CSV_BYTES = 50 * 1024 * 1024;
const TITLE_MAX = 90;
const EXCERPT_MAX = 200;

export class ImportError extends Error {}

export interface LinkedInShare {
   date: Date;
   shareLink: string;
   commentary: string;
   sharedUrl: string;
   visibility: string;
}

export interface ParsedShares {
   totalRows: number;
   shares: LinkedInShare[];
   skippedEmpty: number;
   skippedInvalid: number;
}

export interface ImportPreviewPost {
   number: number;
   title: string;
   slug: string;
   date: string;
   sourceUrl: string;
   tags: string[];
   visibility: string;
   // Title or day matches an existing LinkedIn-sourced post (see below).
   possibleDuplicate: boolean;
}

export interface ImportResult {
   dryRun: boolean;
   published: boolean;
   totalRows: number;
   // In a dry run: how many WOULD be imported.
   imported: number;
   skippedDuplicates: number;
   skippedEmpty: number;
   skippedInvalid: number;
   posts: ImportPreviewPost[];
}

// Matches "Shares.csv" at the ZIP root or inside a folder, but not
// "Shares_2.csv" or anything under Articles/.
const SHARES_ENTRY_RE = /(^|\/)shares\.csv$/i;

// Accepts the full export ZIP or a bare Shares.csv and returns the CSV text.
export const readSharesCsv = (file: Buffer): string => {
   let bytes: Buffer = file;
   if (isZip(file)) {
      const entry = extractZipEntry(file, (name) => SHARES_ENTRY_RE.test(name), MAX_CSV_BYTES);
      if (!entry) {
         throw new ImportError(
            'No Shares.csv found in the ZIP. Make sure the export includes your posts.'
         );
      }
      bytes = entry;
   }
   const text = bytes.toString('utf8');
   // WHY: a NUL byte means this is not a text CSV (some other binary upload).
   if (text.includes('\u0000')) throw new ImportError('File is not a CSV or ZIP');
   return text;
};

// Header names vary in case and spacing between export versions, so compare
// them with everything but letters and digits removed.
const headerKey = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');

const pick = (record: Record<string, string>, ...names: string[]): string => {
   for (const name of names) {
      const value = record[name];
      if (value !== undefined) return value;
   }
   return '';
};

// LinkedIn dates look like "2024-03-15 09:42:17" with no zone; they are UTC.
const parseShareDate = (raw: string): Date | null => {
   const s = raw.trim();
   if (!s) return null;
   const m = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/);
   const date = m ? new Date(`${m[1]}T${m[2]}Z`) : new Date(s);
   return Number.isNaN(date.getTime()) ? null : date;
};

// Turns LinkedIn's export markup into plain text.
const cleanCommentary = (raw: string): string => {
   let text = raw.replace(/\r\n?/g, '\n');
   // {hashtag|\#|tag} markup -> #tag
   text = text.replace(/\{hashtag\|\\?#\|([^}]+)\}/gi, '#$1');
   // @[Name](urn:li:person:...) mention markup -> Name
   text = text.replace(/@\[([^\]]+)\]\(urn:li:[^)]+\)/g, '$1');

   // WHY heuristic: some exports wrap every line in its own quotes. Only strip
   // when EVERY non-empty line is wrapped, so a real quoted line survives.
   const lines = text.split('\n');
   const nonEmpty = lines.filter((l) => l.trim() !== '');
   if (nonEmpty.length > 1 && nonEmpty.every((l) => /^\s*".*"\s*$/.test(l))) {
      text = lines.map((l) => l.replace(/^\s*"(.*)"\s*$/, '$1')).join('\n');
   }

   return text
      .split('\n')
      .map((l) => l.replace(/\s+$/, ''))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
};

// Plain commentary -> markdown that renders with the same line breaks.
// WHY two trailing spaces: in markdown a single newline is a soft break (shown
// as a space). LinkedIn posts rely on line breaks, so each one inside a
// paragraph becomes a hard break. Lines that would turn into headings
// ("# word") are escaped; "#tag" without a space is not a heading.
const toMarkdown = (text: string, sharedUrl: string): string => {
   const body = text
      .split('\n\n')
      .map((para) =>
         para
            .split('\n')
            .map((line) => line.replace(/^(\s*)(#{1,6}\s)/, '$1\\$2'))
            .join('  \n')
      )
      .join('\n\n');
   const url = sharedUrl.trim();
   // WHY append the shared link: link posts lose their point without it.
   if (/^https?:\/\//i.test(url) && !text.includes(url)) return `${body}\n\n<${url}>`;
   return body;
};

const HASHTAG_RE = /(^|[^\p{L}\p{N}_&/])#([\p{L}\p{N}_]+)/gu;

const extractHashtags = (text: string): string[] =>
   normalizeTags([...text.matchAll(HASHTAG_RE)].map((m) => m[2]));

const truncateWords = (s: string, max: number): string => {
   if (s.length <= max) return s;
   const cut = s.slice(0, max - 3);
   const lastSpace = cut.lastIndexOf(' ');
   return `${(lastSpace > max / 2 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.]+$/, '')}...`;
};

const formatDay = (d: Date) =>
   d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

// Lines with real words, hashtags removed (a "#a #b" line counts as empty).
const meaningfulLines = (text: string): string[] =>
   text
      .split('\n')
      .map((l) => l.replace(HASHTAG_RE, '$1').replace(/\s+/g, ' ').trim())
      .filter((l) => /[\p{L}\p{N}]/u.test(l));

// WHY min length: "Hi!" or "Big news." alone makes a poor title, so short
// openers are joined with the following line(s).
const TITLE_MIN = 20;

// Title = first sentence of the opening text, trimmed to ~90 chars.
const buildTitle = (text: string, date: Date): string => {
   const lines = meaningfulLines(text);
   if (lines.length === 0) return `LinkedIn post, ${formatDay(date)}`;
   let opening = lines[0];
   for (let i = 1; opening.length < TITLE_MIN && i < lines.length; i += 1) {
      opening = `${opening} ${lines[i]}`;
   }
   const sentence = opening.match(/^(.+?[.!?])(\s|$)/u);
   const base = sentence && sentence[1].length >= TITLE_MIN ? sentence[1] : opening;
   return truncateWords(base, TITLE_MAX);
};

const buildExcerpt = (text: string): string =>
   truncateWords(meaningfulLines(text).join(' '), EXCERPT_MAX);

// Dedupe key for a LinkedIn post URL. WHY not plain string equality: the same
// post can be stored URL-encoded ("urn%3Ali%3Ashare%3A123") or decoded, with or
// without a trailing slash or query, depending on where the link was copied.
// The "Copy link to post" form (/posts/<user>_<slug>-activity-<id>-<hash>)
// carries the id after "-activity-", so it reduces to the same key.
const linkKey = (url: string): string => {
   let decoded = url.trim();
   try {
      decoded = decodeURIComponent(decoded);
   } catch {
      // keep the raw value
   }
   const urn = decoded.match(/(?:urn:li:(?:share|activity|ugcPost):|-activity-)(\d+)/i);
   if (urn) return `urn:${urn[1]}`;
   return decoded.toLowerCase().replace(/[?#].*$/, '').replace(/\/+$/, '');
};

export const parseLinkedInShares = (csvText: string): ParsedShares => {
   const rows = parseCsv(csvText);
   if (rows.length === 0) throw new ImportError('The CSV file is empty');
   const headers = rows[0].map(headerKey);
   if (!headers.includes('sharecommentary') && !headers.includes('commentary')) {
      throw new ImportError(
         'This does not look like LinkedIn Shares.csv (no ShareCommentary column)'
      );
   }
   const records = csvToRecords([headers, ...rows.slice(1)]);

   const shares: LinkedInShare[] = [];
   let skippedEmpty = 0;
   let skippedInvalid = 0;
   for (const r of records) {
      const commentary = cleanCommentary(pick(r, 'sharecommentary', 'commentary'));
      if (!commentary) {
         skippedEmpty += 1;
         continue;
      }
      const date = parseShareDate(pick(r, 'date', 'createdat', 'sharedate'));
      const shareLink = pick(r, 'sharelink', 'link', 'url').trim();
      // WHY skip without a date or link: the date orders and numbers posts, and
      // the link is the dedupe key that makes re-imports safe.
      if (!date || !/^https?:\/\//i.test(shareLink)) {
         skippedInvalid += 1;
         continue;
      }
      shares.push({
         date,
         shareLink,
         commentary,
         sharedUrl: pick(r, 'sharedurl'),
         visibility: pick(r, 'visibility').trim(),
      });
   }
   return { totalRows: records.length, shares, skippedEmpty, skippedInvalid };
};

export const importLinkedInShares = async (
   prisma: PrismaClient,
   csvText: string,
   options: { publish: boolean; dryRun: boolean }
): Promise<ImportResult> => {
   const parsed = parseLinkedInShares(csvText);

   const [existing, maxAgg] = await Promise.all([
      prisma.post.findMany({
         select: { slug: true, sourceUrl: true, title: true, createdAt: true },
      }),
      prisma.post.aggregate({ _max: { number: true } }),
   ]);
   const takenSlugs = new Set(existing.map((p) => p.slug));
   const seenLinks = new Set(
      existing.flatMap((p) => (p.sourceUrl ? [linkKey(p.sourceUrl)] : []))
   );
   // WHY a soft "possible duplicate" check: a share id and an activity id for
   // the same post are not always the same number, so a hand-mirrored post can
   // slip past linkKey. Matching title or UTC day against existing LinkedIn
   // posts only flags it in the preview; the owner decides.
   const linkedInPosts = existing.filter(
      (p) => p.sourceUrl !== null && /linkedin\.com/i.test(p.sourceUrl)
   );
   const titleKey = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
   const dayKey = (d: Date) => d.toISOString().slice(0, 10);
   const existingTitles = new Set(linkedInPosts.map((p) => titleKey(p.title)));
   const existingDays = new Set(linkedInPosts.map((p) => dayKey(p.createdAt)));

   // Oldest first so the new posts' numbers follow their LinkedIn order.
   // WHY not interleave with existing numbers: Post.number is stable and
   // unique; renumbering old posts would break that promise.
   const sorted = [...parsed.shares].sort((a, b) => a.date.getTime() - b.date.getTime());
   let nextNumber = (maxAgg._max.number ?? 0) + 1;
   let skippedDuplicates = 0;

   const now = new Date();
   // Imported posts are tagged LinkedIn (null if that platform was deleted).
   const linkedInPlatformId =
      (await prisma.platform.findUnique({ where: { key: 'linkedin' }, select: { id: true } }))?.id ??
      null;
   const toCreate: {
      number: number;
      title: string;
      slug: string;
      content: string;
      excerpt: string;
      sourceUrl: string;
      platformId: string | null;
      tags: string[];
      published: boolean;
      publishedAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
   }[] = [];
   const preview: ImportPreviewPost[] = [];

   for (const share of sorted) {
      const key = linkKey(share.shareLink);
      if (seenLinks.has(key)) {
         skippedDuplicates += 1;
         continue;
      }
      seenLinks.add(key); // also dedupes repeated rows inside one file

      const title = buildTitle(share.commentary, share.date);
      const slug = uniqueSlug(generateSlug(title), takenSlugs);
      const tags = extractHashtags(share.commentary);
      const number = nextNumber;
      nextNumber += 1;

      toCreate.push({
         number,
         title,
         slug,
         content: toMarkdown(share.commentary, share.sharedUrl),
         excerpt: buildExcerpt(share.commentary),
         sourceUrl: share.shareLink,
         platformId: linkedInPlatformId,
         tags,
         published: options.publish,
         // WHY the original date: imported posts keep their LinkedIn date as
         // the public date and sort among older posts, not as "just published".
         publishedAt: options.publish ? share.date : null,
         createdAt: share.date,
         updatedAt: now,
      });
      preview.push({
         number,
         title,
         slug,
         date: share.date.toISOString(),
         sourceUrl: share.shareLink,
         tags,
         visibility: share.visibility,
         possibleDuplicate:
            existingTitles.has(titleKey(title)) || existingDays.has(dayKey(share.date)),
      });
   }

   if (!options.dryRun && toCreate.length > 0) {
      // One statement: all imported or none (no half-imported batch on error).
      await prisma.post.createMany({ data: toCreate });
   }

   return {
      dryRun: options.dryRun,
      published: options.publish,
      totalRows: parsed.totalRows,
      imported: toCreate.length,
      skippedDuplicates,
      skippedEmpty: parsed.skippedEmpty,
      skippedInvalid: parsed.skippedInvalid,
      // Newest first, matching the blog list.
      posts: preview.reverse(),
   };
};
