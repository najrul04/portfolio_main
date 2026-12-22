'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@apollo/client';
import { AiOutlineDelete } from 'react-icons/ai';
import { useAuth } from '@/lib/auth-context';
import { COMMENTS } from '@/lib/graphql/queries';
import { ADD_COMMENT, DELETE_COMMENT } from '@/lib/graphql/mutations';
import { useDialog } from '@/components/ui/DialogProvider';
import CommentReplyForm from './CommentReplyForm';

interface PostComment {
   id: string;
   postId: string;
   name: string;
   body: string;
   isAuthor: boolean;
   parentId: string | null; // set on replies
   createdAt: string;
}

interface CommentsResult {
   comments: PostComment[];
}

interface AddCommentResult {
   addComment: PostComment;
}

// Same limits the backend enforces, checked here first for instant feedback.
const MAX_NAME = 80;
const MAX_BODY = 2000;
const MIN_BODY = 2;
const MAX_LINKS = 2;
// Same rule as the backend: one match per URL, so "https://www.x.com" counts once.
const LINK_RE = /\b(?:https?:\/\/|www\.)\S+/gi;

const formatDate = (iso: string): string =>
   new Date(iso).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
   });

// The commenter's name and email are remembered in this browser only, so a
// returning visitor doesn't retype them. Storage can be blocked (private
// mode, disabled site data), so every access is wrapped and failure is fine.
const COMMENTER_KEY = 'blog_commenter';

const loadCommenter = (): { name: string; email: string } => {
   try {
      const raw = window.localStorage.getItem(COMMENTER_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : null;
      if (parsed && typeof parsed === 'object') {
         const { name, email } = parsed as Record<string, unknown>;
         return {
            name: typeof name === 'string' ? name.slice(0, MAX_NAME) : '',
            email: typeof email === 'string' ? email : '',
         };
      }
   } catch {
      // storage blocked or bad JSON: start empty
   }
   return { name: '', email: '' };
};

const saveCommenter = (name: string, email: string) => {
   try {
      if (name || email) {
         window.localStorage.setItem(COMMENTER_KEY, JSON.stringify({ name, email }));
      } else {
         window.localStorage.removeItem(COMMENTER_KEY);
      }
   } catch {
      // storage blocked: nothing remembered, the comment still posts
   }
};

// Name is optional: a blank name is shown as "Guest" (the backend fills it in).
const validate = (name: string, body: string): string | null => {
   if (name.trim().length > MAX_NAME) return `Name must be ${MAX_NAME} characters or fewer.`;
   if (body.trim().length < MIN_BODY) return 'Please write a comment.';
   if (body.length > MAX_BODY) return `Comment must be ${MAX_BODY} characters or fewer.`;
   if ((body.match(LINK_RE) ?? []).length > MAX_LINKS) {
      return `Please include at most ${MAX_LINKS} links.`;
   }
   return null;
};

interface PostCommentsProps {
   postId: string;
}

const PostComments = ({ postId }: PostCommentsProps) => {
   const { confirm, notify } = useDialog();
   const { isAuthenticated } = useAuth();
   const [name, setName] = useState('');
   const [email, setEmail] = useState('');
   const [body, setBody] = useState('');
   // Honeypot: hidden from people, bots that fill every field fill it too.
   const [website, setWebsite] = useState('');
   const [formError, setFormError] = useState<string | null>(null);
   const [posted, setPosted] = useState(false);
   // Id of the comment whose reply box is open (author only).
   const [replyingTo, setReplyingTo] = useState<string | null>(null);

   // Read after mount, not in useState: localStorage doesn't exist on the
   // server, and reading it during render would mismatch the server HTML.
   useEffect(() => {
      const saved = loadCommenter();
      if (saved.name) setName(saved.name);
      if (saved.email) setEmail(saved.email);
   }, []);

   const { data, loading, error } = useQuery<CommentsResult>(COMMENTS, {
      variables: { postId },
   });

   const [addComment, { loading: sending }] = useMutation<AddCommentResult>(ADD_COMMENT, {
      // Append the saved comment to the cached list instead of refetching.
      update(cache, { data: result }) {
         const saved = result?.addComment;
         if (!saved) return;
         cache.updateQuery<CommentsResult>({ query: COMMENTS, variables: { postId } }, (prev) =>
            prev && !prev.comments.some((c) => c.id === saved.id)
               ? { comments: [...prev.comments, saved] }
               : prev,
         );
      },
   });

   const [deleteComment] = useMutation<{ deleteComment: boolean }>(DELETE_COMMENT);

   const comments = data?.comments ?? [];
   const threads = comments.filter((c) => !c.parentId);
   const repliesTo = new Map<string, PostComment[]>();
   for (const c of comments) {
      if (c.parentId) repliesTo.set(c.parentId, [...(repliesTo.get(c.parentId) ?? []), c]);
   }

   const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      setPosted(false);
      const problem = validate(name, body);
      if (problem) {
         setFormError(problem);
         return;
      }
      setFormError(null);
      try {
         const result = await addComment({
            variables: {
               input: {
                  postId,
                  name: name.trim() || null,
                  body: body.trim(),
                  email: email.trim() || null,
                  website: website || null,
               },
            },
         });
         // errorPolicy 'all' resolves GraphQL errors instead of throwing.
         if (result.errors?.length) {
            setFormError(result.errors[0].message);
            return;
         }
         saveCommenter(name.trim(), email.trim());
         setBody('');
         setPosted(true);
      } catch {
         setFormError('Could not post your comment. Please try again.');
      }
   };

   const handleDelete = async (comment: PostComment) => {
      const ok = await confirm({
         title: `Delete ${comment.name}'s comment?`,
         message: repliesTo.has(comment.id)
            ? 'It will disappear from the post, together with the replies to it. This cannot be undone.'
            : 'It will disappear from the post. This cannot be undone.',
      });
      if (!ok) return;
      try {
         const result = await deleteComment({
            variables: { id: comment.id },
            update(cache, { data: res }) {
               if (!res?.deleteComment) return;
               cache.updateQuery<CommentsResult>(
                  { query: COMMENTS, variables: { postId } },
                  (prev) => prev && { comments: prev.comments.filter((c) => c.id !== comment.id && c.parentId !== comment.id) },
               );
            },
         });
         if (result.errors?.length) void notify({ title: "Couldn't delete", message: result.errors[0].message });
      } catch (err) {
         void notify({ title: "Couldn't delete", message: err instanceof Error ? err.message : 'Unknown error' });
      }
   };

   // The comment itself, shared by top-level comments and replies.
   const renderComment = (c: PostComment) => (
      <>
         <div className="post_comment_head">
            <span className="post_comment_avatar" aria-hidden>
               {c.name.charAt(0).toUpperCase()}
            </span>
            <span className="post_comment_name">{c.name}</span>
            {c.isAuthor && <span className="post_comment_badge">Author</span>}
            <time className="post_comment_date" dateTime={c.createdAt}>
               {formatDate(c.createdAt)}
            </time>
            {isAuthenticated && (
               <button
                  type="button"
                  className="blog_icon_btn blog_icon_btn--danger post_comment_delete"
                  onClick={() => handleDelete(c)}
                  title="Delete comment"
                  aria-label="Delete comment"
               >
                  <AiOutlineDelete />
               </button>
            )}
         </div>
         {/* Plain text only: React escapes it, CSS keeps the line breaks. */}
         <p className="post_comment_body">{c.body}</p>
      </>
   );

   return (
      <section className="post_comments" aria-labelledby="post-comments-title">
         <h4 id="post-comments-title" className="post_comments_title">
            Comments{comments.length > 0 ? ` (${comments.length})` : ''}
         </h4>

         {loading && !data && <p className="text-light post_comments_status">Loading comments…</p>}
         {error && !data && (
            <p className="post_comments_status post_comments_error">Couldn&apos;t load comments.</p>
         )}
         {!loading && !error && comments.length === 0 && (
            <p className="text-light post_comments_status">No comments yet. Start the conversation.</p>
         )}

         {comments.length > 0 && (
            <ul className="post_comments_list">
               {threads.map((c) => (
                  <li key={c.id} className="post_comment">
                     {renderComment(c)}
                     {(repliesTo.get(c.id) ?? []).length > 0 && (
                        <ul className="post_comment_replies" aria-label={`Replies to ${c.name}`}>
                           {(repliesTo.get(c.id) ?? []).map((r) => (
                              <li key={r.id}>{renderComment(r)}</li>
                           ))}
                        </ul>
                     )}
                     {isAuthenticated &&
                        (replyingTo === c.id ? (
                           <CommentReplyForm
                              postId={postId}
                              parentId={c.id}
                              parentName={c.name}
                              onClose={() => setReplyingTo(null)}
                           />
                        ) : (
                           <button type="button" className="post_reply_toggle" onClick={() => setReplyingTo(c.id)}>
                              Reply
                           </button>
                        ))}
                  </li>
               ))}
            </ul>
         )}

         <form className="post_comment_form" onSubmit={handleSubmit} noValidate>
            <h5 className="post_comment_form_title">Leave a comment</h5>
            <div className="post_comment_form_row">
               <label className="post_comment_field">
                  <span>
                     Name <em>(optional, shown as Guest if blank)</em>
                  </span>
                  <input
                     type="text"
                     value={name}
                     onChange={(e) => setName(e.target.value)}
                     maxLength={MAX_NAME}
                     autoComplete="name"
                     placeholder="Guest"
                  />
               </label>
               <label className="post_comment_field">
                  <span>
                     Email <em>(optional, never shown)</em>
                  </span>
                  <input
                     type="email"
                     value={email}
                     onChange={(e) => setEmail(e.target.value)}
                     autoComplete="email"
                  />
               </label>
            </div>
            {/* WHY off-screen (not display:none): some bots skip fields that
                are display:none. tabIndex -1 and aria-hidden keep it away from
                keyboard and screen reader users. */}
            <label className="post_comment_hp" aria-hidden>
               Website
               <input
                  type="text"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
               />
            </label>
            <label className="post_comment_field">
               <span>Comment</span>
               <textarea
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  maxLength={MAX_BODY}
                  rows={4}
                  required
               />
            </label>
            <div className="post_comment_form_foot">
               <span className="text-light post_comment_counter">
                  {body.length}/{MAX_BODY}
               </span>
               <button type="submit" className="btn btn-primary" disabled={sending}>
                  {sending ? 'Posting…' : 'Post comment'}
               </button>
            </div>
            {formError && (
               <p className="post_comments_error" role="alert">
                  {formError}
               </p>
            )}
            {posted && !formError && (
               <p className="post_comments_success" role="status">
                  Thanks, your comment is posted.
               </p>
            )}
         </form>
      </section>
   );
};

export default PostComments;
