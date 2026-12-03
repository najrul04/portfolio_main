'use client';

import { useEffect, useRef, useState } from 'react';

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

   // A cached image can finish before React attaches onLoad; catch that case.
   useEffect(() => {
      const img = imgRef.current;
      if (img?.complete && img.naturalWidth > 0) setStatus('loaded');
   }, [src]);

   if (status === 'error') return null;

   return (
      <span className={`cover_image_wrap ${status === 'loaded' ? 'is-loaded' : ''} ${className}`}>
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
