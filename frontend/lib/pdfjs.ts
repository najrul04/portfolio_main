// Lazy pdf.js loader shared by the post carousel and the thumbnail maker.
// pdf.js is ~1MB, so it is only imported when something actually needs it.
// The legacy build supports older Safari versions that lack the newer JS
// features the modern build relies on.
export const loadPdfJs = async () => {
   const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
   // Served from public/ (copied there by scripts/copy-pdf-worker.mjs).
   pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
   return pdfjs;
};
