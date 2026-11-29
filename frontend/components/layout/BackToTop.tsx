'use client';

import { useEffect, useState } from 'react';
import { FiArrowUp } from 'react-icons/fi';

// How far down (px) the reader scrolls before the button appears. Roughly one
// screen, so it never shows on the hero where "top" is already in view.
const SHOW_AFTER = 600;

// Floating "back to top" arrow, bottom-left. Replaces the old footer text link.
const BackToTop = () => {
   const [visible, setVisible] = useState(false);

   useEffect(() => {
      // WHY rAF: scroll fires many times per frame; one state check per frame
      // is enough, and setVisible bails out when the value hasn't changed.
      let frame = 0;
      const check = () => {
         frame = 0;
         setVisible(window.scrollY > SHOW_AFTER);
      };
      const onScroll = () => {
         if (!frame) frame = requestAnimationFrame(check);
      };
      check();
      window.addEventListener('scroll', onScroll, { passive: true });
      return () => {
         cancelAnimationFrame(frame);
         window.removeEventListener('scroll', onScroll);
      };
   }, []);

   const toTop = () => {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
   };

   return (
      <button
         type="button"
         className={`back_to_top${visible ? ' is-visible' : ''}`}
         onClick={toTop}
         aria-label="Back to top"
         title="Back to top"
         // WHY: hidden from keyboard/screen readers while it's faded out
         tabIndex={visible ? 0 : -1}
         aria-hidden={!visible}
      >
         <FiArrowUp />
      </button>
   );
};

export default BackToTop;
