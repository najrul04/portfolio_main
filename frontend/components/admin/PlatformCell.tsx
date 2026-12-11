'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery } from '@apollo/client';
import { AiOutlineCheck } from 'react-icons/ai';
import SiteLogo from '@/components/blog/SiteLogo';
import PlatformLogo from '@/components/blog/PlatformLogo';
import { PLATFORMS } from '@/lib/graphql/queries';
import { SET_POST_PLATFORM } from '@/lib/graphql/mutations';
import { guessPlatformKey, platformTone, type Platform } from '@/lib/platforms';

interface PlatformCellProps {
   postId: string;
   platform: Platform | null;
   sourceUrl: string | null;
}

const PANEL_WIDTH = 272; // px, matches .platform_cell_panel width in CSS

// "Shared on" cell in the admin post list: just the logo (or a dashed +).
// Clicking opens a small menu to pick the platform and paste the link, saved
// straight away without opening the editor.
const PlatformCell = ({ postId, platform, sourceUrl }: PlatformCellProps) => {
   const [open, setOpen] = useState(false);
   const [link, setLink] = useState(sourceUrl ?? '');
   const [error, setError] = useState<string | null>(null);
   const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
   const btnRef = useRef<HTMLButtonElement>(null);
   const panelRef = useRef<HTMLDivElement>(null);

   const { data } = useQuery<{ platforms: Platform[] }>(PLATFORMS, { skip: !open });
   const platforms = data?.platforms ?? [];
   const [save, { loading }] = useMutation(SET_POST_PLATFORM);

   // WHY fixed + measured: the admin table clips overflow, so an absolutely
   // positioned menu inside the cell would be cut off.
   useLayoutEffect(() => {
      if (!open || !btnRef.current) return;
      const place = () => {
         const r = btnRef.current!.getBoundingClientRect();
         const left = Math.min(Math.max(8, r.left + r.width / 2 - PANEL_WIDTH / 2), window.innerWidth - PANEL_WIDTH - 8);
         const below = r.bottom + 8;
         const panelH = panelRef.current?.offsetHeight ?? 320;
         const top = below + panelH > window.innerHeight - 8 ? Math.max(8, r.top - 8 - panelH) : below;
         setPos({ top, left });
      };
      place();
      window.addEventListener('resize', place);
      window.addEventListener('scroll', place, true);
      return () => {
         window.removeEventListener('resize', place);
         window.removeEventListener('scroll', place, true);
      };
   }, [open, platforms.length]);

   // Close on outside click / Escape.
   useEffect(() => {
      if (!open) return;
      const onDown = (e: MouseEvent) => {
         const t = e.target as Node;
         if (!panelRef.current?.contains(t) && !btnRef.current?.contains(t)) setOpen(false);
      };
      const onKey = (e: KeyboardEvent) => {
         if (e.key === 'Escape') {
            setOpen(false);
            btnRef.current?.focus();
         }
      };
      document.addEventListener('mousedown', onDown);
      document.addEventListener('keydown', onKey);
      return () => {
         document.removeEventListener('mousedown', onDown);
         document.removeEventListener('keydown', onKey);
      };
   }, [open]);

   const toggle = () => {
      if (!open) {
         setLink(sourceUrl ?? '');
         setError(null);
         setPos(null);
      }
      setOpen(!open);
   };

   const commit = async (platformId: string | null, url: string) => {
      const trimmed = url.trim();
      if (trimmed && !/^https?:\/\//i.test(trimmed)) {
         setError('The link must start with http:// or https://');
         return false;
      }
      setError(null);
      try {
         await save({ variables: { id: postId, platformId, sourceUrl: trimmed || null } });
         return true;
      } catch (err) {
         setError(err instanceof Error ? err.message : "Couldn't save. Try again.");
         return false;
      }
   };

   // Picking a platform saves at once (keeps whatever link is typed).
   const pick = (id: string | null) => void commit(id, link);

   const saveLink = async () => {
      // A recognisable link picks its platform when none is chosen yet.
      let id = platform?.id ?? null;
      if (!id) {
         const key = guessPlatformKey(link.trim());
         id = platforms.find((p) => p.key === key)?.id ?? null;
      }
      if (await commit(id, link)) setOpen(false);
   };

   const label = platform ? `Shared on ${platform.name}. Change` : 'Not shared anywhere else. Set platform';

   return (
      <>
         <button
            ref={btnRef}
            type="button"
            className={`platform_cell_btn ${platform ? `platform_cell_btn--${platformTone(platform)}` : 'platform_cell_btn--empty'}`}
            // The admin row opens the post on click; this cell must not.
            onClick={(e) => {
               e.stopPropagation();
               toggle();
            }}
            aria-expanded={open}
            aria-haspopup="dialog"
            aria-label={label}
            title={platform ? `${platform.name}${sourceUrl ? '' : ' (no link yet)'}` : 'Only on najrul.com. Click to change'}
         >
            {platform ? <PlatformLogo platform={platform} /> : <SiteLogo />}
            {platform && !sourceUrl && <span className="platform_cell_nolink" aria-hidden />}
         </button>

         {open &&
            createPortal(
               <div
                  ref={panelRef}
                  className="platform_cell_panel"
                  role="dialog"
                  aria-label="Shared on"
                  // React events bubble through portals to the table row; stop them here.
                  onClick={(e) => e.stopPropagation()}
                  style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden', top: 0, left: 0 }}
               >
                  <p className="platform_cell_heading">Shared on</p>
                  <ul className="platform_cell_list">
                     <li>
                        <button
                           type="button"
                           className={`platform_cell_option ${!platform ? 'is-active' : ''}`}
                           onClick={() => pick(null)}
                           disabled={loading}
                        >
                           <span className="platform_cell_option_logo platform_cell_option_logo--site" aria-hidden>
                              <SiteLogo />
                           </span>
                           Only here
                           {!platform && <AiOutlineCheck className="platform_cell_check" aria-hidden />}
                        </button>
                     </li>
                     {platforms.map((p) => (
                        <li key={p.id}>
                           <button
                              type="button"
                              className={`platform_cell_option platform_cell_option--${platformTone(p)} ${platform?.id === p.id ? 'is-active' : ''}`}
                              onClick={() => pick(p.id)}
                              disabled={loading}
                           >
                              <span className="platform_cell_option_logo" aria-hidden>
                                 <PlatformLogo platform={p} />
                              </span>
                              {p.name}
                              {platform?.id === p.id && <AiOutlineCheck className="platform_cell_check" aria-hidden />}
                           </button>
                        </li>
                     ))}
                  </ul>

                  <label className="platform_cell_link">
                     <span>Link to the post there</span>
                     <input
                        type="url"
                        value={link}
                        onChange={(e) => {
                           setLink(e.target.value);
                           setError(null);
                        }}
                        onKeyDown={(e) => {
                           if (e.key === 'Enter') {
                              e.preventDefault();
                              void saveLink();
                           }
                        }}
                        placeholder="https://..."
                        disabled={loading}
                     />
                  </label>
                  {error && <p className="platform_cell_error">{error}</p>}
                  <div className="platform_cell_actions">
                     <button type="button" className="platform_cell_done" onClick={() => void saveLink()} disabled={loading}>
                        {loading ? 'Saving…' : 'Save link'}
                     </button>
                  </div>
               </div>,
               document.body,
            )}
      </>
   );
};

export default PlatformCell;
