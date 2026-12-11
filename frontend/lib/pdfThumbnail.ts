// Turns a PDF's first page into an uploaded image, used as the post card
// thumbnail. Embedded PDFs are written as ![Title](url#pdf "thumbnail-url"),
// the same title-slot pattern video embeds use for their poster.
//
// WHY in the browser at upload/save time instead of on every card: a card
// would otherwise download the whole PDF (up to 15MB) plus ~1MB of pdf.js
// just to draw one picture. Doing it once in the admin keeps cards a plain <img>.

import { loadPdfJs } from './pdfjs';
import { uploadImage } from './uploadImage';

// Wide enough for a sharp card on retina screens, small enough to stay well
// under the 5MB image upload cap.
const THUMB_WIDTH = 1200;
const THUMB_QUALITY = 0.85;

// Renders page 1 of a PDF (a picked File or a public URL) to a webp File.
export const renderPdfFirstPage = async (source: File | string, name: string): Promise<File> => {
   const pdfjs = await loadPdfJs();
   const data = typeof source === 'string' ? { url: source } : { data: new Uint8Array(await source.arrayBuffer()) };
   const doc = await pdfjs.getDocument(data).promise;
   try {
      const page = await doc.getPage(1);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: THUMB_WIDTH / base.width });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas is not available');
      await page.render({ canvasContext: ctx, viewport }).promise;
      const blob = await new Promise<Blob | null>((resolve) =>
         canvas.toBlob(resolve, 'image/webp', THUMB_QUALITY),
      );
      if (!blob) throw new Error('Could not encode the PDF preview');
      return new File([blob], `${name}-preview.webp`, { type: blob.type || 'image/webp' });
   } finally {
      await doc.destroy();
   }
};

// Makes and uploads the thumbnail. Returns its public URL, or null on any
// failure: a missing thumbnail only means the card falls back to text, so it
// must never block inserting the PDF or saving the post.
// The URL gets a #page marker so cards show the whole page instead of
// cropping it (CoverImage reads it; the browser ignores it when fetching).
export const makePdfThumbnail = async (source: File | string, name = 'document'): Promise<string | null> => {
   try {
      return `${await uploadImage(await renderPdfFirstPage(source, name))}#page`;
   } catch {
      return null;
   }
};

// ![alt](url#pdf) with no title yet. Group 1 = alt, group 2 = the URL.
const PDF_WITHOUT_THUMB = /!\[([^\]]*)\]\(([^)\s]+#pdf)\)/g;

// Adds a thumbnail to every embedded PDF that doesn't have one yet (posts
// written before thumbnails existed). Returns the content unchanged when
// there is nothing to do or every attempt fails.
export const addMissingPdfThumbnails = async (markdown: string): Promise<string> => {
   const matches = [...markdown.matchAll(PDF_WITHOUT_THUMB)];
   if (matches.length === 0) return markdown;

   let result = markdown;
   for (const [whole, alt, url] of matches) {
      const thumb = await makePdfThumbnail(url.replace(/#pdf$/, ''), alt || 'document');
      if (thumb) result = result.replace(whole, `![${alt}](${url} "${thumb}")`);
   }
   return result;
};
