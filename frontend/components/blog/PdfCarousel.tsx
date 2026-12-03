'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { FiChevronLeft, FiChevronRight, FiExternalLink } from 'react-icons/fi';

interface PdfCarouselProps {
   // Public URL of the uploaded PDF (the #pdf marker is stripped before fetch).
   src: string;
   title?: string;
}

// pdf.js is ~1MB, so it's only imported when a carousel scrolls into view.
// The legacy build supports older Safari versions that lack the newer JS
// features the modern build relies on.
const loadPdfJs = async () => {
   const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
   // Served from public/ (copied there by scripts/copy-pdf-worker.mjs).
   pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
   return pdfjs;
};

// A PDF shown one page at a time, like a LinkedIn document post: arrows,
// a page counter, swipe on touch screens and arrow keys when focused.
// Pages render into a single canvas on demand, so a 30-page deck costs
// the same memory as a 1-page one.
const PdfCarousel = ({ src, title }: PdfCarouselProps) => {
   const rootRef = useRef<HTMLDivElement>(null);
   const canvasRef = useRef<HTMLCanvasElement>(null);
   const renderTaskRef = useRef<RenderTask | null>(null);
   const swipeStartX = useRef<number | null>(null);

   const [visible, setVisible] = useState(false);
   const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
   const [page, setPage] = useState(1);
   // Width / height of page 1, used to reserve space so the post doesn't jump.
   const [ratio, setRatio] = useState(4 / 5);
   const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');

   const url = src.replace(/#pdf$/, '');
   const pageCount = doc?.numPages ?? 0;

   // Start loading only when the carousel is near the viewport.
   useEffect(() => {
      const el = rootRef.current;
      if (!el) return;
      const io = new IntersectionObserver(
         (entries) => {
            if (entries.some((e) => e.isIntersecting)) {
               setVisible(true);
               io.disconnect();
            }
         },
         { rootMargin: '300px' },
      );
      io.observe(el);
      return () => io.disconnect();
   }, []);

   useEffect(() => {
      if (!visible) return;
      let cancelled = false;
      let loaded: PDFDocumentProxy | null = null;
      setStatus('loading');
      (async () => {
         try {
            const pdfjs = await loadPdfJs();
            loaded = await pdfjs.getDocument({ url }).promise;
            if (cancelled) return;
            const first = await loaded.getPage(1);
            const vp = first.getViewport({ scale: 1 });
            setRatio(vp.width / vp.height);
            setDoc(loaded);
            setPage(1);
            setStatus('ready');
         } catch {
            if (!cancelled) setStatus('error');
         }
      })();
      return () => {
         cancelled = true;
         loaded?.destroy();
      };
   }, [visible, url]);

   // Render the current page at the container's width and the screen's pixel
   // density, so text stays sharp on retina displays.
   useEffect(() => {
      if (!doc || !canvasRef.current || !rootRef.current) return;
      let cancelled = false;
      (async () => {
         const pdfPage = await doc.getPage(page);
         if (cancelled || !canvasRef.current || !rootRef.current) return;
         const canvas = canvasRef.current;
         const cssWidth = rootRef.current.clientWidth;
         const base = pdfPage.getViewport({ scale: 1 });
         const dpr = Math.min(window.devicePixelRatio || 1, 2);
         const viewport = pdfPage.getViewport({ scale: (cssWidth / base.width) * dpr });
         canvas.width = Math.floor(viewport.width);
         canvas.height = Math.floor(viewport.height);
         renderTaskRef.current?.cancel();
         const task = pdfPage.render({ canvasContext: canvas.getContext('2d')!, viewport });
         renderTaskRef.current = task;
         await task.promise.catch(() => undefined); // cancelled renders reject
      })();
      return () => {
         cancelled = true;
      };
   }, [doc, page]);

   const go = useCallback(
      (delta: number) => setPage((p) => Math.min(Math.max(p + delta, 1), pageCount || 1)),
      [pageCount],
   );

   const onKeyDown = (e: React.KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
         e.preventDefault();
         go(1);
      } else if (e.key === 'ArrowLeft') {
         e.preventDefault();
         go(-1);
      }
   };

   const onPointerDown = (e: React.PointerEvent) => {
      if (e.pointerType !== 'mouse') swipeStartX.current = e.clientX;
   };
   const onPointerUp = (e: React.PointerEvent) => {
      if (swipeStartX.current === null) return;
      const dx = e.clientX - swipeStartX.current;
      swipeStartX.current = null;
      if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
   };

   return (
      <div className="pdf_carousel">
         <div className="pdf_carousel_head">
            <span className="pdf_carousel_title">{title || 'Document'}</span>
            {pageCount > 0 && <span className="pdf_carousel_pages">{pageCount} pages</span>}
         </div>

         <div
            ref={rootRef}
            className="pdf_carousel_stage"
            style={{ aspectRatio: String(ratio) }}
            tabIndex={0}
            role="region"
            aria-roledescription="carousel"
            aria-label={`${title || 'Document'}, page ${page} of ${pageCount || '?'}`}
            onKeyDown={onKeyDown}
            onPointerDown={onPointerDown}
            onPointerUp={onPointerUp}
         >
            <canvas ref={canvasRef} className="pdf_carousel_canvas" hidden={status !== 'ready'} />

            {(status === 'idle' || status === 'loading') && (
               <span className="pdf_carousel_loading" aria-label="Loading document" />
            )}

            {status === 'error' && (
               <div className="pdf_carousel_error">
                  <p>This document couldn&apos;t be displayed.</p>
                  <a href={url} target="_blank" rel="noopener noreferrer">
                     Open the PDF <FiExternalLink aria-hidden />
                  </a>
               </div>
            )}

            {status === 'ready' && pageCount > 1 && (
               <>
                  <button
                     type="button"
                     className="pdf_carousel_arrow is-prev"
                     onClick={() => go(-1)}
                     disabled={page === 1}
                     aria-label="Previous page"
                  >
                     <FiChevronLeft aria-hidden />
                  </button>
                  <button
                     type="button"
                     className="pdf_carousel_arrow is-next"
                     onClick={() => go(1)}
                     disabled={page === pageCount}
                     aria-label="Next page"
                  >
                     <FiChevronRight aria-hidden />
                  </button>
                  <span className="pdf_carousel_counter" aria-hidden>
                     {page} / {pageCount}
                  </span>
               </>
            )}
         </div>

         {status === 'ready' && pageCount > 1 && (
            <div className="pdf_carousel_progress" aria-hidden>
               <span style={{ width: `${(page / pageCount) * 100}%` }} />
            </div>
         )}
      </div>
   );
};

export default PdfCarousel;
