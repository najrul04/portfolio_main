'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery } from '@apollo/client';
import { AiOutlineDelete } from 'react-icons/ai';
import { ADMIN_COMMENTS } from '@/lib/graphql/queries';
import { DELETE_COMMENT } from '@/lib/graphql/mutations';
import { useDialog } from '@/components/ui/DialogProvider';
import CommentReplyForm from '@/components/blog/CommentReplyForm';

interface AdminComment {
   id: string;
   postId: string;
   name: string;
   email: string | null;
   body: string;
   isAuthor: boolean;
   parentId: string | null; // set on replies
   parentName: string | null;
   createdAt: string;
   postTitle: string;
   postSlug: string;
   postPublished: boolean;
}

interface AdminCommentsResult {
   adminComments: AdminComment[];
}

// Backend caps this at 200.
const COMMENT_LIMIT = 100;

const formatDateTime = (iso: string): string =>
   new Date(iso).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
   });

const errorText = (err: unknown): string => (err instanceof Error ? err.message : 'Unknown error');

// Recent comments across every post, newest first. Comments go live without
// approval, so this view is for follow-up: read, reply, jump to the post, delete.
const CommentsPanel = () => {
   const { confirm, notify } = useDialog();
   const [query, setQuery] = useState('');
   const [replyingTo, setReplyingTo] = useState<string | null>(null);
   const { data, loading, error } = useQuery<AdminCommentsResult>(ADMIN_COMMENTS, {
      variables: { limit: COMMENT_LIMIT },
      fetchPolicy: 'cache-and-network',
   });
   const [deleteComment] = useMutation(DELETE_COMMENT, { refetchQueries: ['AdminComments'] });

   const all = useMemo(() => data?.adminComments ?? [], [data]);
   // Replies are newer than what they answer, so a listed comment's replies are listed too.
   const answered = useMemo(() => new Set(all.map((c) => c.parentId)), [all]);
   const q = query.trim().toLowerCase();
   const visible = q
      ? all.filter(
           (c) =>
              c.name.toLowerCase().includes(q) ||
              c.body.toLowerCase().includes(q) ||
              c.postTitle.toLowerCase().includes(q) ||
              (c.email ?? '').toLowerCase().includes(q),
        )
      : all;

   const handleDelete = async (c: AdminComment) => {
      const ok = await confirm({
         title: `Delete ${c.name}'s comment?`,
         message: answered.has(c.id)
            ? 'It will disappear from the post, together with the replies to it. This cannot be undone.'
            : 'It will disappear from the post. This cannot be undone.',
      });
      if (!ok) return;
      try {
         const result = await deleteComment({ variables: { id: c.id } });
         if (result.errors?.length) void notify({ title: "Couldn't delete", message: result.errors[0].message });
      } catch (err) {
         void notify({ title: "Couldn't delete", message: errorText(err) });
      }
   };

   return (
      <>
         <div className="admin_toolbar">
            <div className="admin_filters">
               <input
                  type="search"
                  className="admin_search"
                  placeholder="Search by name, text or post…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Search comments"
               />
            </div>
            <span className="text-light admin_testimonial_summary">
               {all.length} recent comment{all.length === 1 ? '' : 's'}
            </span>
         </div>

         {loading && !data && <p className="text-light">Loading comments…</p>}
         {error && (
            <div className="admin_error">
               Couldn&apos;t load comments.{' '}
               {error.message?.includes('Not authenticated')
                  ? 'Your session expired. Please sign in again.'
                  : 'Check that the backend is running.'}
            </div>
         )}

         {!loading && !error && all.length === 0 && (
            <div className="blog_empty">
               <h3>No comments yet</h3>
               <p>Comments from blog posts will show up here.</p>
            </div>
         )}

         {all.length > 0 && visible.length === 0 && (
            <div className="blog_empty">
               <h3>No matching comments</h3>
               <p>Try a different search.</p>
            </div>
         )}

         <ul className="admin_testimonial_list">
            {visible.map((c) => (
               <li key={c.id} className="admin_testimonial_card">
                  <div className="admin_testimonial_top">
                     <span className="admin_testimonial_avatar">{c.name.charAt(0).toUpperCase()}</span>
                     <div className="admin_testimonial_who">
                        <div className="admin_post_title">
                           {c.name}
                           {c.isAuthor && <span className="post_comment_badge">Author</span>}
                        </div>
                        <div className="text-light admin_testimonial_sub">
                           {c.parentName && `replied to ${c.parentName} `}
                           on{' '}
                           <Link href={`/blog/${c.postSlug}`} target="_blank" rel="noopener noreferrer">
                              {c.postTitle}
                           </Link>
                           {!c.postPublished && ' (draft)'}
                        </div>
                        {c.email && (
                           <div className="admin_testimonial_links">
                              <a href={`mailto:${c.email}`}>{c.email}</a>
                           </div>
                        )}
                     </div>
                     <div className="admin_testimonial_state">
                        <span className="text-light admin_testimonial_date">
                           {formatDateTime(c.createdAt)}
                        </span>
                        <button
                           className="blog_icon_btn blog_icon_btn--danger"
                           onClick={() => handleDelete(c)}
                           title="Delete"
                           aria-label="Delete comment"
                        >
                           <AiOutlineDelete />
                        </button>
                     </div>
                  </div>
                  {/* Plain text: React escapes it, pre-line keeps line breaks. */}
                  <p className="admin_testimonial_review">{c.body}</p>
                  {!c.isAuthor &&
                     (replyingTo === c.id ? (
                        <CommentReplyForm
                           postId={c.postId}
                           parentId={c.id}
                           parentName={c.name}
                           onClose={() => setReplyingTo(null)}
                        />
                     ) : (
                        <button type="button" className="post_reply_toggle" onClick={() => setReplyingTo(c.id)}>
                           {answered.has(c.id) ? 'Replied · Reply again' : 'Reply'}
                        </button>
                     ))}
               </li>
            ))}
         </ul>
      </>
   );
};

export default CommentsPanel;
