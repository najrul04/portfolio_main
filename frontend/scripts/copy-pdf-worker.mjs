// Copies pdf.js's worker from node_modules into public/ before dev and build.
// WHY: Next 14's minifier can't parse the worker as a bundled asset (it is an
// ES module), so the browser loads it as a plain static file instead. Copying
// from the installed package keeps it in step with the pdfjs-dist version.
import { copyFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
copyFileSync(
   require.resolve('pdfjs-dist/legacy/build/pdf.worker.min.mjs'),
   new URL('../public/pdf.worker.min.mjs', import.meta.url),
);
