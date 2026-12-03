// WHY: Next 16 removed `next lint`, and eslint-config-next 16 ships flat
// configs for ESLint 9, so linting runs through the plain `eslint` CLI.
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const eslintConfig = [
   ...nextVitals,
   ...nextTs,
   {
      ignores: [
         '.next/**',
         'node_modules/**',
         'next-env.d.ts',
         // Copied from pdfjs-dist at build time (scripts/copy-pdf-worker.mjs).
         'public/pdf.worker*.mjs',
      ],
   },
];

export default eslintConfig;
