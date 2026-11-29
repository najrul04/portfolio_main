'use client';

import type { HTMLAttributes, ReactNode, RefObject } from 'react';
import { useTilt } from '@/lib/useTilt';

interface GlassTiltProps extends HTMLAttributes<HTMLElement> {
   as?: 'article' | 'div';
   maxTilt?: number; // degrees, see useTilt
   scale?: number;
   children: ReactNode;
}

// WHY: the About cards, About photo and Contact cards all want the same glass
// hover the project / experience / testimonial cards already have (useTilt +
// .tilt_glare). One wrapper keeps that markup in a single place instead of
// repeating ref + handlers + glare span in every section.
// The parent needs a CSS perspective for the tilt to read as 3D.
export const GlassTilt = ({
   as: Tag = 'div',
   maxTilt = 6,
   scale = 1.03,
   className = '',
   children,
   ...rest
}: GlassTiltProps) => {
   const { ref, handlers } = useTilt<HTMLElement>({ maxTilt, scale });
   return (
      <Tag
         // WHY cast: both tags are HTMLElement at runtime, but TS types each
         // intrinsic tag's ref separately and can't narrow the union.
         ref={ref as RefObject<HTMLDivElement>}
         {...rest}
         {...handlers}
         className={`glass_tilt ${className}`.trim()}
      >
         {children}
         <span className="tilt_glare" aria-hidden="true" />
      </Tag>
   );
};
