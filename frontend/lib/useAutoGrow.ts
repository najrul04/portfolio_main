import { useLayoutEffect, type RefObject } from 'react';

// Grows a textarea to fit its content so the writing surface reads like a page
// instead of a scrolling box. Re-measures whenever `value` changes.
//
// WHY the scroll save/restore: measuring needs `height: auto` for one frame,
// which briefly shrinks the document. Near the bottom of a long post the
// browser then clamps the scroll position and the page jumps while typing.
export const useAutoGrow = (
   ref: RefObject<HTMLTextAreaElement | null>,
   value: string,
   enabled = true
) => {
   useLayoutEffect(() => {
      const ta = ref.current;
      if (!ta || !enabled) return;
      const fit = () => {
         const scrollY = window.scrollY;
         ta.style.height = 'auto';
         ta.style.height = `${ta.scrollHeight}px`;
         if (window.scrollY !== scrollY) window.scrollTo({ top: scrollY });
      };
      fit();
      // Line wrapping changes with the viewport width (phone rotation, side panel).
      window.addEventListener('resize', fit);
      return () => window.removeEventListener('resize', fit);
   }, [ref, value, enabled]);
};
