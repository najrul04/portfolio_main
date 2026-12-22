'use client';

import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import {
   AiOutlineArrowLeft,
   AiOutlineEye,
   AiOutlineEdit,
   AiOutlineSetting,
   AiOutlineDown,
} from 'react-icons/ai';
import MarkdownEditor from './MarkdownEditor';
import CoverImageField from './CoverImageField';
import PostVideo from './PostVideo';
import DateTimePicker from './DateTimePicker';
import { addMissingPdfThumbnails } from '@/lib/pdfThumbnail';
import SourceBadge from './SourceBadge';
import PlatformBadge from './PlatformBadge';
import { useQuery } from '@apollo/client';
import PlatformPicker from './PlatformPicker';
import GroupPicker from './GroupPicker';
import type { PostGroup } from '@/lib/groups';
import { useDialog } from '@/components/ui/DialogProvider';
import { guessPlatformKey, type Platform } from '@/lib/platforms';
import { GROUPS, PLATFORMS } from '@/lib/graphql/queries';
import { generateSlug } from '@/lib/utils/slug';
import { useAutoGrow } from '@/lib/useAutoGrow';

// Same lazy chunk the public post page uses, so the preview renders with the
// exact markdown pipeline and article classes of the published post.
const PostPreview = lazy(() => import('./PostPreview'));

// Shared form for create + edit. Same fields, same validation, driven by the
// `initial` prop. Returning the cleaned values via onSubmit keeps the form
// agnostic to whether create or update is being called.
//
// Layout is a "writing mode" (Substack style): a sticky top bar, a sticky
// formatting toolbar, then the post itself (cover, title, subtitle, body) in
// the article's own typography. Secondary fields live in a "Post settings"
// panel (right side on wide screens, collapsible below the body on phones).

// Shape of a stored post passed in via `initial` (subset of the GraphQL Post).
export interface PostFormInitial {
   id?: string | null; // used to key the local unsaved-changes backup per post
   title?: string | null;
   slug?: string | null;
   excerpt?: string | null;
   coverImage?: string | null;
   coverVideo?: string | null;
   sourceUrl?: string | null;
   platform?: Pick<Platform, 'id'> | null;
   group?: Pick<PostGroup, 'id'> | null;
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
   // Optional top-of-post video; coverImage is then its thumbnail.
   coverVideo: string | null;
   sourceUrl: string | null;
   platformId: string | null;
   groupId: string | null;
   tags: string[];
   content: string;
   published: boolean;
   // ISO instant to go live at. null = "backend decides": keeps an existing
   // past publishedAt, otherwise stamps now (see the scheduled posts contract).
   publishedAt: string | null;
}

// Draft = hidden, Publish now = live immediately, Schedule = live at a chosen
// future time, Earlier date = live now but dated in the past (a post first
// shared elsewhere, e.g. LinkedIn months ago), so it sits in date order.
type PublishMode = 'draft' | 'now' | 'schedule' | 'past';

interface PostDraft {
   title: string;
   slug: string;
   excerpt: string;
   coverImage: string;
   coverVideo: string;
   sourceUrl: string;
   platform: string; // platform id, '' = only on this blog
   group: string; // group id, '' = no group
   tags: string; // comma-separated string in the form, split on submit
   content: string;
   mode: PublishMode;
   // "YYYY-MM-DDTHH:mm" in the browser's timezone. The chosen time for both
   // Schedule (future) and Earlier date (past); only one is shown at a time.
   scheduleAt: string;
}

interface PostFormProps {
   initial?: PostFormInitial;
   onSubmit: (values: PostFormValues) => void;
   onCancel: () => void;
   submitting?: boolean;
   // Kept for backward compatibility. The primary button now names the action
   // it performs (Save draft / Publish / Schedule / Update), so this is unused.
   submitLabel?: string;
   // Overrides the local backup key. Defaults to the post id, or "new".
   draftKey?: string;
   // Open straight into Preview (admin list: clicking a post row).
   initialPreview?: boolean;
}

const emptyDraft: PostDraft = {
   title: '',
   slug: '',
   excerpt: '',
   coverImage: '',
   coverVideo: '',
   sourceUrl: '',
   platform: '',
   group: '',
   tags: '',
   content: '',
   mode: 'draft',
   scheduleAt: '',
};

const DRAFT_FIELDS = Object.keys(emptyDraft) as (keyof PostDraft)[];
const PUBLISH_MODES: PublishMode[] = ['draft', 'now', 'schedule', 'past'];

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
   {
      mode: 'past',
      label: 'Earlier date',
      help: 'Live now, dated in the past. For posts first shared elsewhere.',
   },
];

// Convert a stored post (from GraphQL) → form-friendly draft.
const postToDraft = (post: PostFormInitial): PostDraft => ({
   title: post.title ?? '',
   slug: post.slug ?? '',
   excerpt: post.excerpt ?? '',
   coverImage: post.coverImage ?? '',
   coverVideo: post.coverVideo ?? '',
   sourceUrl: post.sourceUrl ?? '',
   platform: post.platform?.id ?? '',
   group: post.group?.id ?? '',
   tags: Array.isArray(post.tags) ? post.tags.join(', ') : '',
   content: post.content ?? '',
   mode: modeFor(post),
   scheduleAt:
      post.publishedAt && isFuture(post.publishedAt)
         ? toLocalInput(new Date(post.publishedAt))
         : '',
});

// Tags are stored as String[] on the backend: split, trim, drop empties.
const parseTags = (raw: string): string[] =>
   raw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

const sameDraft = (a: PostDraft, b: PostDraft): boolean =>
   DRAFT_FIELDS.every((field) => a[field] === b[field]);

const isHttpUrl = (raw: string): boolean => {
   try {
      const url = new URL(raw);
      return url.protocol === 'http:' || url.protocol === 'https:';
   } catch {
      return false;
   }
};

// ── Local unsaved-changes backup ───────────────────────────────────────────
// WHY: the admin can unmount this form (switching tabs, the back button, a
// reload) and React state dies with it. A per-post localStorage copy brings
// the writing back. It is only a browser-local safety net, never the server
// copy, so the UI words it as "Saved locally". Every access is wrapped in
// try/catch because storage can be blocked (private mode, site data off).

const DRAFT_KEY_PREFIX = 'admin_post_draft:';
const AUTOSAVE_DELAY_MS = 800;
// After a save request finishes, wait this long before re-backing-up the
// draft. A successful save unmounts the form within a frame or two (the admin
// goes back to the list), which cancels this timer, so the backup only comes
// back when the save failed and the form is still on screen.
const RESTORE_BACKUP_AFTER_SAVE_MS = 1500;

interface StoredDraft {
   draft: PostDraft;
   slugTouched: boolean;
}

const readStoredDraft = (key: string): StoredDraft | null => {
   try {
      const raw = localStorage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { draft?: Record<string, unknown>; slugTouched?: unknown };
      if (!parsed || typeof parsed.draft !== 'object' || parsed.draft === null) return null;
      // Rebuild field by field so an old or hand-edited entry can't inject
      // non-string values into controlled inputs.
      const draft: PostDraft = { ...emptyDraft };
      for (const field of DRAFT_FIELDS) {
         const value = parsed.draft[field];
         if (typeof value === 'string') (draft as unknown as Record<string, string>)[field] = value;
      }
      if (!PUBLISH_MODES.includes(draft.mode)) draft.mode = 'draft';
      return { draft, slugTouched: parsed.slugTouched === true };
   } catch {
      return null;
   }
};

const writeStoredDraft = (key: string, value: StoredDraft): boolean => {
   try {
      localStorage.setItem(key, JSON.stringify({ ...value, savedAt: Date.now() }));
      return true;
   } catch {
      return false;
   }
};

const removeStoredDraft = (key: string) => {
   try {
      localStorage.removeItem(key);
   } catch {
      /* storage blocked: nothing to remove */
   }
};

type BackupState = 'idle' | 'pending' | 'saved' | 'blocked';

const formatPreviewDate = (date: Date): string =>
   date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

const PostForm = ({
   initial,
   onSubmit,
   onCancel,
   submitting,
   draftKey,
   initialPreview = false,
}: PostFormProps) => {
   const { confirm } = useDialog();
   const storageKey = DRAFT_KEY_PREFIX + (draftKey ?? (initial?.id ? initial.id : 'new'));
   const isEditing = !!initial;

   const [draft, setDraft] = useState<PostDraft>(() => (initial ? postToDraft(initial) : emptyDraft));
   // What the server has (or an empty form). "Unsaved changes" = draft differs from this.
   const [baseline, setBaseline] = useState<PostDraft>(() =>
      initial ? postToDraft(initial) : emptyDraft
   );
   // Track whether the user has manually edited the slug. Once they do,
   // stop auto-generating from the title (prevents clobbering their edit).
   const [slugTouched, setSlugTouched] = useState(!!initial?.slug);
   const [scheduleError, setScheduleError] = useState<string | null>(null);
   // Platforms for the "Shared on" picker (the admin can add more there).
   const { data: platformsData } = useQuery<{ platforms: Platform[] }>(PLATFORMS);
   const platforms = platformsData?.platforms ?? [];
   const selectedPlatform = platforms.find((p) => p.id === draft.platform);
   const { data: groupsData } = useQuery<{ groups: PostGroup[] }>(GROUPS);
   const groups = groupsData?.groups ?? [];
   const [formError, setFormError] = useState<string | null>(null);
   // True while embedded PDFs without a card thumbnail get one, just before saving.
   const [preparingMedia, setPreparingMedia] = useState(false);
   // WHY block saving: compressing a big cover video takes minutes, and saving
   // meanwhile would publish the post without it.
   const [coverBusy, setCoverBusy] = useState(false);
   const [preview, setPreview] = useState(initialPreview);
   const [settingsOpen, setSettingsOpen] = useState(false);
   const [restored, setRestored] = useState(false);
   const [hydrated, setHydrated] = useState(false);
   const [backup, setBackup] = useState<BackupState>('idle');
   const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

   const titleRef = useRef<HTMLTextAreaElement>(null);
   const subtitleRef = useRef<HTMLTextAreaElement>(null);
   const bodyRef = useRef<HTMLTextAreaElement>(null);
   useAutoGrow(titleRef, draft.title, !preview);
   useAutoGrow(subtitleRef, draft.excerpt, !preview);

   const dirty = !sameDraft(draft, baseline);

   // Latest values for effects/cleanups that must not re-run on every keystroke.
   const latest = useRef({ draft, slugTouched, baseline, storageKey });
   latest.current = { draft, slugTouched, baseline, storageKey };
   // True from a submit until the request settles: the backup is cleared
   // optimistically and must not be re-written in that window.
   const awaitingSaveRef = useRef(false);
   // Set on an explicit cancel/discard so the unmount flush doesn't re-save.
   const discardedRef = useRef(false);

   // Load the post (or empty form), then restore a local backup if one exists
   // and differs from what was loaded.
   useEffect(() => {
      // WHY: a successful save writes the mutation result (and a refetch)
      // into the Apollo cache, which can hand us a new `initial` before the
      // form unmounts. Re-backing-up or restoring here would resurrect the
      // backup handleSubmit just cleared. On failure the cache is unchanged
      // and the `submitting` effect puts the backup back.
      if (awaitingSaveRef.current) return;
      // If the user already has edits (the `initial` object changed under
      // them), back those up first so the restore below brings them back.
      const prev = latest.current;
      if (!sameDraft(prev.draft, prev.baseline)) {
         writeStoredDraft(storageKey, { draft: prev.draft, slugTouched: prev.slugTouched });
      }

      const base = initial ? postToDraft(initial) : emptyDraft;
      setBaseline(base);
      const saved = readStoredDraft(storageKey);
      if (saved && !sameDraft(saved.draft, base)) {
         setDraft(saved.draft);
         setSlugTouched(saved.slugTouched || !!initial?.slug);
         setRestored(true);
      } else {
         if (saved) removeStoredDraft(storageKey);
         setDraft(base);
         setSlugTouched(!!initial?.slug);
         setRestored(false);
      }
      setHydrated(true);
   }, [initial, storageKey]);

   // Debounced backup of the in-progress form.
   useEffect(() => {
      if (!hydrated || awaitingSaveRef.current) return;
      if (!dirty) {
         // Back to exactly what was loaded: no backup needed.
         removeStoredDraft(storageKey);
         setBackup('idle');
         return;
      }
      setBackup('pending');
      const timer = setTimeout(() => {
         setBackup(writeStoredDraft(storageKey, { draft, slugTouched }) ? 'saved' : 'blocked');
      }, AUTOSAVE_DELAY_MS);
      return () => clearTimeout(timer);
   }, [draft, slugTouched, dirty, hydrated, storageKey]);

   // Flush on unmount. WHY: switching admin tabs inside the 800ms debounce
   // would otherwise drop the last few keystrokes.
   useEffect(
      () => () => {
         const { draft: d, slugTouched: st, baseline: b, storageKey: key } = latest.current;
         if (discardedRef.current || awaitingSaveRef.current || sameDraft(d, b)) return;
         writeStoredDraft(key, { draft: d, slugTouched: st });
      },
      []
   );

   // After a save request settles while the form is still mounted (= it
   // failed, see RESTORE_BACKUP_AFTER_SAVE_MS), put the backup back.
   const wasSubmitting = useRef(false);
   useEffect(() => {
      const finished = wasSubmitting.current && !submitting;
      wasSubmitting.current = !!submitting;
      if (!finished || !awaitingSaveRef.current) return;
      const timer = setTimeout(() => {
         awaitingSaveRef.current = false;
         const { draft: d, slugTouched: st, baseline: b, storageKey: key } = latest.current;
         if (!sameDraft(d, b)) {
            setBackup(writeStoredDraft(key, { draft: d, slugTouched: st }) ? 'saved' : 'blocked');
         }
      }, RESTORE_BACKUP_AFTER_SAVE_MS);
      return () => clearTimeout(timer);
   }, [submitting]);

   // Warn before closing or reloading the tab with unsaved changes.
   useEffect(() => {
      if (!dirty) return;
      const warn = (e: BeforeUnloadEvent) => {
         e.preventDefault();
         e.returnValue = ''; // some browsers still need this to show the prompt
      };
      window.addEventListener('beforeunload', warn);
      return () => window.removeEventListener('beforeunload', warn);
   }, [dirty]);

   const setField =
      (field: keyof PostDraft) =>
      (eOrValue: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement> | string) => {
         const value =
            typeof eOrValue === 'string' ? eOrValue : eOrValue.target.value;
         setFormError(null);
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
      setDraft((prev) => ({ ...prev, slug: e.target.value }));
   };

   const setMode = (mode: PublishMode) => {
      setScheduleError(null);
      setDraft((prev) => {
         // The time field is shared by Schedule and Earlier date; drop a value
         // that's on the wrong side of now for the new mode.
         let scheduleAt = prev.scheduleAt;
         const at = scheduleAt ? new Date(scheduleAt).getTime() : NaN;
         if (mode === 'schedule' && !(at > Date.now())) scheduleAt = '';
         if (mode === 'past') {
            if (!(at <= Date.now())) scheduleAt = '';
            // Editing a live post: start from its current date.
            if (!scheduleAt && initial?.published && initial.publishedAt && !isFuture(initial.publishedAt)) {
               scheduleAt = toLocalInput(new Date(initial.publishedAt));
            }
         }
         return { ...prev, mode, scheduleAt };
      });
   };

   // Enter in the single-line-looking title/subtitle moves on instead of
   // inserting a newline (they are textareas only so long text can wrap).
   const enterMovesTo =
      (next: React.RefObject<HTMLTextAreaElement | null>) =>
      (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
         if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            next.current?.focus();
         }
      };

   // Show an error and bring the offending field into view. Fields in the
   // settings panel may be collapsed (phones) or hidden by preview mode.
   const failOn = (message: string, focusId: string, inSettings = false) => {
      setFormError(message);
      setPreview(false);
      if (inSettings) setSettingsOpen(true);
      requestAnimationFrame(() => document.getElementById(focusId)?.focus());
   };

   const handleCancel = async () => {
      if (dirty) {
         const ok = await confirm({
            title: 'Discard your changes?',
            message: 'Your unsaved edits to this post will be lost.',
            confirmLabel: 'Discard',
            cancelLabel: 'Keep editing',
         });
         if (!ok) return;
      }
      discardedRef.current = true;
      removeStoredDraft(storageKey);
      onCancel();
   };

   const discardRestored = () => {
      removeStoredDraft(storageKey);
      setDraft(baseline);
      setSlugTouched(!!initial?.slug);
      setRestored(false);
   };

   // The form uses noValidate: native bubbles can't reach fields hidden by
   // preview mode or the collapsed settings panel (submit would silently do
   // nothing), so every rule is checked here with an inline message instead.
   const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      if (submitting || preparingMedia || coverBusy) return;

      if (!draft.title.trim()) return failOn('Give your post a title.', 'post_form_title');
      if (!draft.excerpt.trim()) {
         return failOn('Add a subtitle. It is shown under the title on the blog list.', 'post_form_subtitle');
      }
      if (draft.sourceUrl.trim() && !isHttpUrl(draft.sourceUrl.trim())) {
         return failOn('The original post link should start with https://', 'post_form_source', true);
      }

      let publishedAt: string | null = null;
      if (draft.mode === 'schedule') {
         // new Date("YYYY-MM-DDTHH:mm") parses as LOCAL time, which is what
         // the picker showed, so toISOString() yields the right UTC instant.
         const at = draft.scheduleAt ? new Date(draft.scheduleAt) : null;
         if (!at || Number.isNaN(at.getTime())) {
            setScheduleError('Pick a date and time to schedule this post.');
            return failOn('Pick a date and time to schedule this post.', 'post_form_schedule_input', true);
         }
         if (at.getTime() <= Date.now()) {
            const msg = 'That time has already passed. Pick a future time or choose Publish now.';
            setScheduleError(msg);
            return failOn(msg, 'post_form_schedule_input', true);
         }
         publishedAt = at.toISOString();
      }
      if (draft.mode === 'past') {
         const at = draft.scheduleAt ? new Date(draft.scheduleAt) : null;
         if (!at || Number.isNaN(at.getTime())) {
            const msg = 'Pick the date it was first posted.';
            setScheduleError(msg);
            return failOn(msg, 'post_form_schedule_input', true);
         }
         if (at.getTime() > Date.now()) {
            const msg = "That date is in the future. Pick an earlier one, or choose Schedule.";
            setScheduleError(msg);
            return failOn(msg, 'post_form_schedule_input', true);
         }
         publishedAt = at.toISOString();
      }
      setScheduleError(null);
      setFormError(null);

      // WHY on save: posts written before PDF thumbnails existed get one the
      // next time they are saved, so their cards show the first page instead
      // of text. Quick check first so posts without PDFs skip pdf.js entirely.
      let content = draft.content;
      if (/#pdf\)/.test(content)) {
         setPreparingMedia(true);
         try {
            content = await addMissingPdfThumbnails(content);
         } finally {
            setPreparingMedia(false);
         }
         if (content !== draft.content) setDraft((prev) => ({ ...prev, content }));
      }

      // Clear the backup now; it is put back if the save fails (see the
      // `submitting` effect). Without a `submitting` prop we can't observe the
      // request, so fall back to re-backing-up after a fixed delay.
      removeStoredDraft(storageKey);
      awaitingSaveRef.current = true;
      if (submitting === undefined) {
         setTimeout(() => {
            awaitingSaveRef.current = false;
         }, RESTORE_BACKUP_AFTER_SAVE_MS);
      }

      onSubmit({
         title: draft.title.trim(),
         slug: draft.slug.trim() || generateSlug(draft.title),
         excerpt: draft.excerpt.trim(),
         coverImage: draft.coverImage.trim() || null,
         coverVideo: draft.coverVideo.trim() || null,
         sourceUrl: draft.sourceUrl.trim() || null,
         platformId: draft.platform || null,
         groupId: draft.group || null,
         tags: parseTags(draft.tags),
         content,
         published: draft.mode !== 'draft',
         // Publish now sends null so an already-live post keeps its original
         // date instead of jumping to the top of the blog.
         publishedAt,
      });
   };

   // The primary button names what it will do.
   const wasLive = !!initial?.published && !isFuture(initial?.publishedAt);
   const wasScheduled = !!initial?.published && isFuture(initial?.publishedAt);
   const primaryLabel = preparingMedia
      ? 'Preparing PDF preview…'
      : coverBusy
      ? 'Adding media…'
      : submitting
      ? 'Saving…'
      : draft.mode === 'draft'
        ? 'Save draft'
        : draft.mode === 'schedule'
          ? wasScheduled
             ? 'Update schedule'
             : 'Schedule'
          : wasLive
            ? 'Update'
            : 'Publish';

   const statusText = submitting
      ? 'Saving…'
      : backup === 'pending'
        ? 'Unsaved changes'
        : backup === 'saved'
          ? 'Saved locally'
          : backup === 'blocked'
            ? 'Unsaved changes · browser storage is off'
            : isEditing
              ? 'No unsaved changes'
              : 'New post';

   const modeLabel = PUBLISH_OPTIONS.find((o) => o.mode === draft.mode)?.label ?? '';
   const tags = parseTags(draft.tags);
   const previewDate =
      (draft.mode === 'schedule' || draft.mode === 'past') && draft.scheduleAt
         ? new Date(draft.scheduleAt)
         : initial?.publishedAt && wasLive
           ? new Date(initial.publishedAt)
           : new Date();

   const writingHeader = (
      <>
         <CoverImageField
            value={draft.coverImage}
            onChange={setField('coverImage')}
            video={draft.coverVideo}
            onVideoChange={setField('coverVideo')}
            disabled={submitting}
            onBusyChange={setCoverBusy}
         />
         <textarea
            id="post_form_title"
            ref={titleRef}
            className="post_editor_title"
            value={draft.title}
            onChange={setField('title')}
            onKeyDown={enterMovesTo(subtitleRef)}
            placeholder="Title"
            aria-label="Post title"
            rows={1}
            autoFocus={!isEditing}
            disabled={submitting}
         />
         <textarea
            id="post_form_subtitle"
            ref={subtitleRef}
            className="post_editor_subtitle"
            value={draft.excerpt}
            onChange={setField('excerpt')}
            onKeyDown={enterMovesTo(bodyRef)}
            placeholder="Add a subtitle..."
            aria-label="Subtitle (shown on the blog list)"
            rows={1}
            disabled={submitting}
         />
      </>
   );

   return (
      <form className="post_editor" onSubmit={handleSubmit} noValidate>
         <div className="post_editor_bar">
            <div className="post_editor_bar_left">
               <button
                  type="button"
                  className="post_editor_icon_btn"
                  onClick={handleCancel}
                  disabled={submitting}
                  aria-label="Cancel and go back to posts"
                  title="Back to posts"
               >
                  <AiOutlineArrowLeft aria-hidden />
               </button>
               <span
                  className={`post_editor_status is-${submitting ? 'saving' : backup}`}
                  title={
                     backup === 'saved'
                        ? 'Kept in this browser only. Use the save button to store it on the server.'
                        : undefined
                  }
               >
                  {statusText}
               </span>
               {/* WHY: the visible status flips on every typing pause, so it is
                   not a live region. Only states that need attention are announced. */}
               <span className="post_editor_sr" role="status">
                  {submitting
                     ? 'Saving…'
                     : backup === 'blocked'
                       ? 'Browser storage is off. Unsaved changes are not backed up.'
                       : ''}
               </span>
            </div>
            <div className="post_editor_bar_right">
               <button
                  type="button"
                  className="post_editor_icon_btn post_editor_settings_jump"
                  onClick={() => {
                     setSettingsOpen(true);
                     requestAnimationFrame(() =>
                        document
                           .getElementById('post_editor_settings')
                           ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                     );
                  }}
                  aria-label="Post settings"
                  title="Post settings"
               >
                  <AiOutlineSetting aria-hidden />
               </button>
               <button
                  type="button"
                  className="btn post_editor_preview_btn"
                  onClick={() => setPreview((p) => !p)}
                  aria-pressed={preview}
               >
                  {preview ? <AiOutlineEdit aria-hidden /> : <AiOutlineEye aria-hidden />}
                  <span>{preview ? 'Edit' : 'Preview'}</span>
               </button>
               <button
                  type="submit"
                  className="btn btn-primary post_editor_primary"
                  disabled={submitting || preparingMedia || coverBusy}
               >
                  {primaryLabel}
               </button>
            </div>
         </div>

         {restored && (
            <div className="post_editor_notice" role="status">
               <span>Restored your unsaved changes.</span>
               <button type="button" className="post_editor_text_btn" onClick={discardRestored}>
                  Discard
               </button>
            </div>
         )}
         {formError && (
            <p className="post_editor_error" role="alert">
               {formError}
            </p>
         )}

         <div className="post_editor_layout">
            <div className="post_editor_main">
               {/* Kept mounted (just hidden) during preview so the textarea's
                   undo history and the cursor position survive the toggle. */}
               <div hidden={preview}>
                  <MarkdownEditor
                     variant="writing"
                     header={writingHeader}
                     value={draft.content}
                     onChange={setField('content')}
                     placeholder="Start writing..."
                     textareaLabel="Post body (markdown)"
                     textareaRef={bodyRef}
                     paused={preview}
                     disabled={submitting}
                  />
               </div>

               {preview && (
                  <div className="post_editor_preview">
                     <h2 className="blog_header_title">{draft.title.trim() || 'Untitled post'}</h2>
                     {draft.excerpt.trim() && (
                        <p className="post_editor_preview_subtitle">{draft.excerpt.trim()}</p>
                     )}
                     <article className="blog_view">
                        <div className="blog_view_meta">
                           <span>{formatPreviewDate(previewDate)}</span>
                           {tags.length > 0 && (
                              <div className="blog_tags">
                                 {tags.map((tag) => (
                                    <span key={tag} className="blog_tag">
                                       {tag}
                                    </span>
                                 ))}
                              </div>
                           )}
                           {selectedPlatform ? (
                              <PlatformBadge
                                 platform={selectedPlatform}
                                 url={isHttpUrl(draft.sourceUrl.trim()) ? draft.sourceUrl.trim() : null}
                                 className="platform_badge--inline"
                              />
                           ) : (
                              isHttpUrl(draft.sourceUrl.trim()) && (
                                 <SourceBadge url={draft.sourceUrl.trim()} className="blog_source_link--inline" />
                              )
                           )}
                        </div>
                        {draft.coverVideo ? (
                           <PostVideo src={draft.coverVideo} poster={draft.coverImage} title={draft.title} />
                        ) : (
                           draft.coverImage && <img src={draft.coverImage} alt="" className="blog_view_cover" />
                        )}
                        {draft.content.trim() ? (
                           <Suspense fallback={<p className="text-light">Loading preview…</p>}>
                              <PostPreview content={draft.content} />
                           </Suspense>
                        ) : (
                           <p className="text-light">Nothing written yet. Switch back to Edit and start writing.</p>
                        )}
                     </article>
                  </div>
               )}
            </div>

            <aside
               id="post_editor_settings"
               className={`post_editor_settings ${settingsOpen ? 'is-open' : ''}`}
            >
               {/* Phones: a toggle. Wide screens: a plain heading (CSS swaps them). */}
               <button
                  type="button"
                  className="post_editor_settings_toggle"
                  onClick={() => setSettingsOpen((o) => !o)}
                  aria-expanded={settingsOpen}
                  aria-controls="post_editor_settings_body"
               >
                  <AiOutlineSetting aria-hidden />
                  <span>Post settings</span>
                  <small className="text-light">{modeLabel}</small>
                  <AiOutlineDown aria-hidden className="post_editor_settings_chevron" />
               </button>
               <h3 className="post_editor_settings_heading">Post settings</h3>

               <div id="post_editor_settings_body" className="post_editor_settings_body">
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

                     {(draft.mode === 'schedule' || draft.mode === 'past') && (
                        // The label wraps only the text and the input so the hint and error are
                        // announced as the input's description (aria-describedby), not its name.
                        <div className="blog_field post_form_schedule">
                           <label htmlFor="post_form_schedule_input">
                              {draft.mode === 'past' ? 'Originally posted on' : 'Publish at'}
                           </label>
                           <DateTimePicker
                              id="post_form_schedule_input"
                              value={draft.scheduleAt}
                              onChange={(scheduleAt) => {
                                 setScheduleError(null);
                                 setFormError(null);
                                 setDraft((prev) => ({ ...prev, scheduleAt }));
                              }}
                              invalid={!!scheduleError}
                              disabled={submitting}
                              direction={draft.mode === 'past' ? 'past' : 'future'}
                              describedBy={
                                 scheduleError
                                    ? 'post_form_schedule_hint post_form_schedule_error'
                                    : 'post_form_schedule_hint'
                              }
                           />
                           <small id="post_form_schedule_hint" className="text-light post_form_help">
                              {draft.mode === 'past'
                                 ? `Time is in your timezone (${timeZone}). The post goes live now but shows this date, and sits among your older posts by date.`
                                 : `Time is in your timezone (${timeZone}). The post appears on the blog automatically once this time passes.`}
                           </small>
                           {scheduleError && (
                              <small id="post_form_schedule_error" className="post_form_error" role="alert">
                                 {scheduleError}
                              </small>
                           )}
                        </div>
                     )}
                  </fieldset>

                  <label className="blog_field">
                     <span>URL slug</span>
                     <input
                        type="text"
                        value={draft.slug}
                        onChange={handleSlugChange}
                        placeholder="post-url-slug"
                        disabled={submitting}
                        spellCheck={false}
                     />
                     <small className="text-light post_form_help">
                        /blog/{draft.slug.trim() || 'your-post'} · auto-generated from the title until you edit it.
                     </small>
                  </label>

                  <label className="blog_field">
                     <span>Tags</span>
                     <input
                        type="text"
                        value={draft.tags}
                        onChange={setField('tags')}
                        placeholder="react, graphql, tutorial"
                        disabled={submitting}
                     />
                     <small className="text-light post_form_help">
                        Separate with commas or spaces, # optional.
                     </small>
                  </label>

                  <div className="blog_field">
                     <span>
                        Group <small className="text-light">(optional)</small>
                     </span>
                     <GroupPicker
                        groups={groups}
                        value={draft.group}
                        onChange={setField('group')}
                        disabled={submitting}
                     />
                     <small className="text-light post_form_help">
                        A topic or series, like AI Engineering. Shows on the cards and as a filter on /blog.
                     </small>
                  </div>

                  <div className="blog_field">
                     <span>
                        Shared on <small className="text-light">(optional)</small>
                     </span>
                     <PlatformPicker
                        platforms={platforms}
                        value={draft.platform}
                        onChange={setField('platform')}
                        disabled={submitting}
                     />
                     <small className="text-light post_form_help">
                        Shows the logo on the post cards and puts the post under that filter on /blog.
                     </small>
                  </div>

                  <label className="blog_field">
                     <span>
                        Link to the post there <small className="text-light">(optional, can be added later)</small>
                     </span>
                     <input
                        id="post_form_source"
                        type="url"
                        value={draft.sourceUrl}
                        onChange={(e) => {
                           const url = e.target.value;
                           setField('sourceUrl')(url);
                           // Pre-fill the picker from a recognisable link, but never
                           // overwrite a platform the admin already chose.
                           const key = guessPlatformKey(url.trim());
                           const match = key ? platforms.find((p) => p.key === key) : undefined;
                           if (match && !draft.platform) setField('platform')(match.id);
                        }}
                        placeholder="https://www.linkedin.com/posts/... or https://you.substack.com/p/..."
                        disabled={submitting}
                     />
                     <small className="text-light post_form_help">
                        Clicking the logo on the post opens this link. Without it, the logo shows but does not link anywhere.
                     </small>
                  </label>
               </div>
            </aside>
         </div>
      </form>
   );
};

export default PostForm;
