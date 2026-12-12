'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@apollo/client';
import { AiOutlineBell, AiOutlineComment } from 'react-icons/ai';
import { ADMIN_ACTIVITY } from '@/lib/graphql/queries';
import { reactionMeta, type ReactionType } from '@/lib/reactions';
import { truncateText } from '@/lib/blogText';

interface ActivityItem {
   id: string;
   kind: 'COMMENT' | 'REACTION';
   at: string;
   postTitle: string;
   postSlug: string;
   name: string | null;
   body: string | null;
   reaction: ReactionType | null;
}

interface ActivityResult {
   adminActivity: ActivityItem[];
}

// WHY localStorage: there is one admin, so "read up to" lives in their browser
// and needs no database column. A new browser simply shows everything as new once.
const SEEN_KEY = 'admin_activity_seen_at';
// Check for new likes and comments every minute while the admin is open.
const POLL_MS = 60_000;

const readSeen = (): number => {
   const raw = typeof window === 'undefined' ? null : localStorage.getItem(SEEN_KEY);
   const n = raw ? Number(raw) : 0;
   return Number.isFinite(n) ? n : 0;
};

const timeAgo = (iso: string): string => {
   const secs = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
   if (secs < 60) return 'just now';
   const mins = Math.round(secs / 60);
   if (mins < 60) return `${mins}m ago`;
   const hours = Math.round(mins / 60);
   if (hours < 24) return `${hours}h ago`;
   const days = Math.round(hours / 24);
   if (days < 30) return `${days}d ago`;
   return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

const NotificationBell = () => {
   const [open, setOpen] = useState(false);
   const [seenAt, setSeenAt] = useState(0);
   const wrapRef = useRef<HTMLDivElement>(null);

   const { data } = useQuery<ActivityResult>(ADMIN_ACTIVITY, {
      variables: { limit: 30 },
      pollInterval: POLL_MS,
      fetchPolicy: 'cache-and-network',
   });
   const items = data?.adminActivity ?? [];
   const unread = items.filter((i) => new Date(i.at).getTime() > seenAt).length;

   // Read after mount (localStorage is browser-only; avoids a hydration mismatch).
   useEffect(() => setSeenAt(readSeen()), []);

   // Close on outside click or Escape.
   useEffect(() => {
      if (!open) return;
      const onDown = (e: MouseEvent) => {
         if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
      };
      const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
      document.addEventListener('mousedown', onDown);
      document.addEventListener('keydown', onKey);
      return () => {
         document.removeEventListener('mousedown', onDown);
         document.removeEventListener('keydown', onKey);
      };
   }, [open]);

   const toggle = () => {
      if (open) {
         // Mark everything shown as read when the panel closes, so new items
         // keep their highlight while the admin is looking at them.
         const newest = items[0] ? new Date(items[0].at).getTime() : Date.now();
         localStorage.setItem(SEEN_KEY, String(newest));
         setSeenAt(newest);
      }
      setOpen(!open);
   };

   return (
      <div className="notif" ref={wrapRef}>
         <button
            type="button"
            className="notif_btn"
            onClick={toggle}
            aria-expanded={open}
            aria-haspopup="true"
            aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'}
            title="Likes and comments"
         >
            <AiOutlineBell aria-hidden />
            {unread > 0 && <span className="notif_count">{unread > 9 ? '9+' : unread}</span>}
         </button>

         {open && (
            <div className="notif_panel" role="dialog" aria-label="Likes and comments">
               <div className="notif_head">
                  <strong>Activity</strong>
                  <small className="text-light">{unread ? `${unread} new` : 'All caught up'}</small>
               </div>
               {items.length === 0 ? (
                  <p className="notif_empty text-light">No likes or comments yet.</p>
               ) : (
                  <ul className="notif_list">
                     {items.map((item) => {
                        const isNew = new Date(item.at).getTime() > seenAt;
                        const meta = item.reaction ? reactionMeta(item.reaction) : undefined;
                        return (
                           <li key={item.id} className={`notif_item ${isNew ? 'is-new' : ''}`}>
                              <Link href={`/blog/${item.postSlug}`} className="notif_link" target="_blank">
                                 <span className="notif_icon" aria-hidden>
                                    {item.kind === 'COMMENT' ? <AiOutlineComment /> : meta?.emoji}
                                 </span>
                                 <span className="notif_text">
                                    {item.kind === 'COMMENT' ? (
                                       <>
                                          <span>
                                             <strong>{item.name}</strong> commented on{' '}
                                             <em>{truncateText(item.postTitle, 40)}</em>
                                          </span>
                                          {item.body && (
                                             <span className="notif_quote">
                                                &ldquo;{truncateText(item.body, 90)}&rdquo;
                                             </span>
                                          )}
                                       </>
                                    ) : (
                                       <span>
                                          Someone reacted <strong>{meta?.label ?? 'Like'}</strong> to{' '}
                                          <em>{truncateText(item.postTitle, 40)}</em>
                                       </span>
                                    )}
                                    <time className="notif_time" dateTime={item.at}>
                                       {timeAgo(item.at)}
                                    </time>
                                 </span>
                              </Link>
                           </li>
                        );
                     })}
                  </ul>
               )}
            </div>
         )}
      </div>
   );
};

export default NotificationBell;
