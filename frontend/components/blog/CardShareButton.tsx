'use client';

import { useEffect, useRef, useState } from 'react';
import { AiOutlineCheck, AiOutlineShareAlt } from 'react-icons/ai';

interface CardShareButtonProps {
   title: string;
   slug: string;
   className?: string;
}

const COPIED_FOR_MS = 2000;

// Small share button on blog cards. Phones get the native share sheet;
// desktops copy the post link and show "Copied".
// WHY a sibling of the card link (positioned by CSS), never inside it: a
// button inside an <a> is invalid HTML and the click would also open the post.
const CardShareButton = ({ title, slug, className = '' }: CardShareButtonProps) => {
   const [copied, setCopied] = useState(false);
   const timer = useRef<number | undefined>(undefined);

   useEffect(() => () => window.clearTimeout(timer.current), []);

   const share = async () => {
      const url = `${window.location.origin}/blog/${slug}`;
      // WHY only on touch devices: desktop Chrome/Edge also expose
      // navigator.share, but there a one-click copy is what people expect.
      const touch = window.matchMedia('(pointer: coarse)').matches;
      if (touch && typeof navigator.share === 'function') {
         try {
            await navigator.share({ title, url });
         } catch {
            // the visitor closed the share sheet: not an error
         }
         return;
      }
      try {
         await navigator.clipboard.writeText(url);
         setCopied(true);
         window.clearTimeout(timer.current);
         timer.current = window.setTimeout(() => setCopied(false), COPIED_FOR_MS);
      } catch {
         // clipboard unavailable (http, old browser): nothing to do
      }
   };

   return (
      <button
         type="button"
         className={`card_share ${copied ? 'is-copied' : ''} ${className}`.trim()}
         onClick={share}
         aria-label={copied ? 'Link copied' : `Share "${title}"`}
         title={copied ? 'Link copied' : 'Share'}
      >
         {copied ? <AiOutlineCheck aria-hidden /> : <AiOutlineShareAlt aria-hidden />}
         <span className="card_share_label" aria-live="polite">
            {copied ? 'Copied' : 'Share'}
         </span>
      </button>
   );
};

export default CardShareButton;
