'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';

interface CoverImageProps {
   src: string;
   alt?: string;
   className?: string;
   imgClassName?: string;
}

// Image with a visible loading state. WHY: images are served by the Render
// backend, which cold-starts after idle, so an image can take seconds to
// arrive and a blank gap looks broken. Until onLoad fires we show a shimmer
// skeleton with a spinner; the image then fades in. On error the skeleton
// collapses so the surrounding text reads cleanly without it.
//
// The wrapper is a <span> (display:block in CSS) so it is also valid inside a
// markdown <p>, where inline post images are rendered.
const CoverImage = ({ src, alt = '', className = '', imgClassName }: CoverImageProps) => {
   const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading');
   const imgRef = useRef<HTMLImageElement>(null);
   // PDF page previews end in #page (see lib/pdfThumbnail.ts). WHY a marker
   // instead of checking the image's shape: LinkedIn-style 4:5 photos have the
   // same shape as a PDF page but look best cropped, while a page must be seen
   // whole. Browsers ignore the #fragment when fetching the image.
   const whole = src.endsWith('#page');

   // A cached image can finish before React attaches onLoad; catch that case.
   useEffect(() => {
      const img = imgRef.current;
      if (img?.complete && img.naturalWidth > 0) setStatus('loaded');
   }, [src]);

   if (status === 'error') return null;

   return (
      <span
         className={`cover_image_wrap ${status === 'loaded' ? 'is-loaded' : ''} ${whole ? 'is-whole' : ''} ${className}`}
         // Feeds the blurred backdrop behind whole-page images (see .is-whole).
         style={whole ? ({ '--cover-src': `url("${src}")` } as CSSProperties) : undefined}
      >
         {status === 'loading' && (
            <span className="cover_image_spinner" aria-label="Loading image" />
         )}
         <img
            ref={imgRef}
            src={src}
            alt={alt}
            className={imgClassName}
            loading="lazy"
            onLoad={() => setStatus('loaded')}
            onError={() => setStatus('error')}
         />
      </span>
   );
};

export default CoverImage;
