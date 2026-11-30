'use client';

import { useState, useEffect } from 'react';
import MarkdownEditor from './MarkdownEditor';
import { generateSlug } from '@/lib/utils/slug';

// Shared form for create + edit. Same fields, same validation — driven by the
// `initial` prop. Returning the cleaned values via onSubmit keeps the form
// agnostic to whether create or update is being called.

// Shape of a stored post passed in via `initial` (subset of the GraphQL Post).
export interface PostFormInitial {
   title?: string | null;
   slug?: string | null;
   excerpt?: string | null;
   coverImage?: string | null;
   sourceUrl?: string | null;
   tags?: string[] | null;
   content?: string | null;
   published?: boolean | null;
   publishedAt?: string | null; // ISO instant, null for never-published drafts
}

// Cleaned values handed back to the caller on submit.
export interface PostFormValues {
   title: string;
   slug: string;
   excerpt: string;
   coverImage: string | null;
   sourceUrl: string | null;
   tags: string[];
   content: string;
   published: boolean;
   // ISO instant to go live at. null = "backend decides": keeps an existing
   // past publishedAt, otherwise stamps now (see the scheduled posts contract).
   publishedAt: string | null;
}

// Draft = hidden, Publish now = live immediately, Schedule = live at a chosen time.
type PublishMode = 'draft' | 'now' | 'schedule';

interface PostDraft {
   title: string;
   slug: string;
   excerpt: string;
   coverImage: string;
   sourceUrl: string;
   tags: string; // comma-separated string in the form, split on submit
   content: string;
   mode: PublishMode;
   scheduleAt: string; // datetime-local value "YYYY-MM-DDTHH:mm" in the browser's timezone
}

interface PostFormProps {
   initial?: PostFormInitial;
   onSubmit: (values: PostFormValues) => void;
   onCancel: () => void;
   submitting?: boolean;
   submitLabel?: string;
}

const emptyDraft: PostDraft = {
   title: '',
   slug: '',
   excerpt: '',
   coverImage: '',
   sourceUrl: '',
   tags: '',
   content: '',
   mode: 'draft',
   scheduleAt: '',
};

// <input type="datetime-local"> works in local wall-clock time with no zone,
// so convert by hand: ISO instant -> local "YYYY-MM-DDTHH:mm".
const pad = (n: number): string => String(n).padStart(2, '0');
const toLocalInput = (date: Date): string =>
   `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
   `T${pad(date.getHours())}:${pad(date.getMinutes())}`;

const isFuture = (iso: string | null | undefined): boolean =>
   !!iso && new Date(iso).getTime() > Date.now();

const modeFor = (post: PostFormInitial): PublishMode => {
   if (!post.published) return 'draft';
   return isFuture(post.publishedAt) ? 'schedule' : 'now';
};

const PUBLISH_OPTIONS: { mode: PublishMode; label: string; help: string }[] = [
   { mode: 'draft', label: 'Draft', help: 'Visible only to you.' },
   { mode: 'now', label: 'Publish now', help: 'Live on the blog as soon as you save.' },
   { mode: 'schedule', label: 'Schedule', help: 'Goes live automatically at the time you pick.' },
];

// Convert a stored post (from GraphQL) → form-friendly draft.
const postToDraft = (post: PostFormInitial): PostDraft => ({
   title: post.title ?? '',
   slug: post.slug ?? '',
   excerpt: post.excerpt ?? '',
   coverImage: post.coverImage ?? '',
   sourceUrl: post.sourceUrl ?? '',
   tags: Array.isArray(post.tags) ? post.tags.join(', ') : '',
   content: post.content ?? '',
   mode: modeFor(post),
   scheduleAt:
      post.publishedAt && isFuture(post.publishedAt)
         ? toLocalInput(new Date(post.publishedAt))
         : '',
});

const PostForm = ({ initial, onSubmit, onCancel, submitting, submitLabel }: PostFormProps) => {
   const [draft, setDraft] = useState<PostDraft>(() => (initial ? postToDraft(initial) : emptyDraft));
   // Track whether the user has manually edited the slug — once they do,
   // stop auto-generating from the title (prevents clobbering their edit).
   const [slugTouched, setSlugTouched] = useState(!!initial?.slug);
   const [scheduleError, setScheduleError] = useState<string | null>(null);
   const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

   useEffect(() => {
      if (initial) {
         setDraft(postToDraft(initial));
         setSlugTouched(true);
      }
   }, [initial]);

   const setField =
      (field: keyof PostDraft) =>
      (eOrValue: React.ChangeEvent<HTMLInputElement> | string) => {
         const value =
            typeof eOrValue === 'string' ? eOrValue : eOrValue.target.value;
         setDraft((prev) => {
            const next = { ...prev, [field]: value };
            // Auto-derive slug from title until the user touches the slug field.
            if (field === 'title' && !slugTouched) {
               next.slug = generateSlug(value);
            }
            return next;
         });
      };

   const handleSlugChange = (e: React.ChangeEvent<HTMLInputElement>) => {
      setSlugTouched(true);
      setDraft({ ...draft, slug: e.target.value });
   };

   const setMode = (mode: PublishMode) => {
      setScheduleError(null);
      setDraft((prev) => ({ ...prev, mode }));
   };

   const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();

      let publishedAt: string | null = null;
      if (draft.mode === 'schedule') {
         // new Date("YYYY-MM-DDTHH:mm") parses as LOCAL time, which is what
         // the picker showed, so toISOString() yields the right UTC instant.
         const at = draft.scheduleAt ? new Date(draft.scheduleAt) : null;
         if (!at || Number.isNaN(at.getTime())) {
            setScheduleError('Pick a date and time to schedule this post.');
            return;
         }
         if (at.getTime() <= Date.now()) {
            setScheduleError('That time has already passed. Pick a future time or choose Publish now.');
            return;
         }
         publishedAt = at.toISOString();
      }
      setScheduleError(null);

      onSubmit({
         title: draft.title.trim(),
         slug: draft.slug.trim() || generateSlug(draft.title),
         excerpt: draft.excerpt.trim(),
         coverImage: draft.coverImage.trim() || null,
         sourceUrl: draft.sourceUrl.trim() || null,
         // Tags are stored as String[] on the backend — split, trim, drop empties.
         tags: draft.tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
         content: draft.content,
         published: draft.mode !== 'draft',
         // Publish now sends null so an already-live post keeps its original
         // date instead of jumping to the top of the blog.
         publishedAt,
      });
   };

   return (
      <form className="post_form" onSubmit={handleSubmit}>
         <label className="blog_field">
            <span>Title</span>
            <input
               type="text"
               value={draft.title}
               onChange={setField('title')}
               placeholder="Post title"
               required
               autoFocus
               disabled={submitting}
            />
         </label>

         <label className="blog_field">
            <span>Slug</span>
            <input
               type="text"
               value={draft.slug}
               onChange={handleSlugChange}
               placeholder="post-url-slug"
               required
               disabled={submitting}
            />
            <small className="text-light post_form_help">
               Used in the post URL. Auto-generated from title until you edit it.
            </small>
         </label>

         <label className="blog_field">
            <span>Excerpt</span>
            <input
               type="text"
               value={draft.excerpt}
               onChange={setField('excerpt')}
               placeholder="One-line summary shown on the blog list"
               required
               disabled={submitting}
            />
         </label>

         <label className="blog_field">
            <span>Cover image URL <small className="text-light">(optional)</small></span>
            <input
               type="url"
               value={draft.coverImage}
               onChange={setField('coverImage')}
               placeholder="https://example.com/cover.jpg"
               disabled={submitting}
            />
         </label>

         <label className="blog_field">
            <span>Original post link <small className="text-light">(optional: LinkedIn, Facebook, Instagram…)</small></span>
            <input
               type="url"
               value={draft.sourceUrl}
               onChange={setField('sourceUrl')}
               placeholder="https://www.linkedin.com/posts/..."
               disabled={submitting}
            />
            <small className="text-light post_form_help">
               Shows a little platform logo on the post that links back to the original.
            </small>
         </label>

         <label className="blog_field">
            <span>Tags <small className="text-light">(separate with commas or spaces, # optional)</small></span>
            <input
               type="text"
               value={draft.tags}
               onChange={setField('tags')}
               placeholder="react, graphql, tutorial"
               disabled={submitting}
            />
         </label>

         <div className="blog_field">
            <span>Content</span>
            <MarkdownEditor
               value={draft.content}
               onChange={setField('content')}
               placeholder="Write your post in markdown."
            />
         </div>

         <fieldset className="post_form_publish" disabled={submitting}>
            <legend className="post_form_publish_legend">Visibility</legend>
            <div className="post_form_publish_options" role="radiogroup">
               {PUBLISH_OPTIONS.map(({ mode, label, help }) => (
                  <label
                     key={mode}
                     className={`post_form_publish_option ${draft.mode === mode ? 'active' : ''}`}
                  >
                     <input
                        type="radio"
                        name="publish_mode"
                        value={mode}
                        checked={draft.mode === mode}
                        onChange={() => setMode(mode)}
                     />
                     <span>
                        <strong>{label}</strong>
                        <br />
                        <small className="text-light">{help}</small>
                     </span>
                  </label>
               ))}
            </div>

            {draft.mode === 'schedule' && (
               // The label wraps only the text and the input so the hint and error are
               // announced as the input's description (aria-describedby), not its name.
               <div className="blog_field post_form_schedule">
                  <label htmlFor="post_form_schedule_input">Publish at</label>
                  <input
                     id="post_form_schedule_input"
                     type="datetime-local"
                     value={draft.scheduleAt}
                     // No min attribute on purpose: min would trigger the browser's native
                     // constraint bubble and block submit before handleSubmit runs, hiding
                     // the inline error. The form keeps native validation for the required
                     // text fields, so the past-time check lives only in handleSubmit.
                     onChange={(e) => {
                        setScheduleError(null);
                        setDraft({ ...draft, scheduleAt: e.target.value });
                     }}
                     aria-invalid={!!scheduleError}
                     aria-describedby={
                        scheduleError
                           ? 'post_form_schedule_hint post_form_schedule_error'
                           : 'post_form_schedule_hint'
                     }
                  />
                  <small id="post_form_schedule_hint" className="text-light post_form_help">
                     Time is in your timezone ({timeZone}). The post appears on the blog automatically once this time passes.
                  </small>
                  {scheduleError && (
                     <small id="post_form_schedule_error" className="post_form_error" role="alert">
                        {scheduleError}
                     </small>
                  )}
               </div>
            )}
         </fieldset>

         <div className="post_form_actions">
            <button type="button" className="btn" onClick={onCancel} disabled={submitting}>
               Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
               {submitting ? 'Saving…' : submitLabel || 'Save'}
            </button>
         </div>
      </form>
   );
};

export default PostForm;
