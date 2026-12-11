'use client';

import { useEffect, useRef, useState } from 'react';
import { useApolloClient, useQuery, useMutation } from '@apollo/client';
import {
   AiOutlinePlus,
   AiOutlineDelete,
   AiOutlineEdit,
   AiOutlineArrowLeft,
   AiOutlineLogout,
   AiOutlineEye,
   AiOutlineEyeInvisible,
   AiOutlineImport,
   AiOutlineSend,
} from 'react-icons/ai';
import { useAuth } from '@/lib/auth-context';
import { ALL_POSTS, POST_BY_ID } from '@/lib/graphql/queries';
import {
   CREATE_POST,
   UPDATE_POST,
   DELETE_POST,
   TOGGLE_PUBLISH,
} from '@/lib/graphql/mutations';
import LoginForm from '@/components/blog/LoginForm';
import PostForm, {
   type PostFormInitial,
   type PostFormValues,
} from '@/components/blog/PostForm';
import TestimonialsPanel from '@/components/admin/TestimonialsPanel';
import CommentsPanel from '@/components/admin/CommentsPanel';
import LinkedInImportPanel from '@/components/admin/LinkedInImportPanel';
import NotificationBell from '@/components/admin/NotificationBell';
import PlatformCell from '@/components/admin/PlatformCell';
import type { Platform } from '@/lib/platforms';
import CoverImage from '@/components/blog/CoverImage';
import { useDialog } from '@/components/ui/DialogProvider';

interface AdminPost {
   id: string;
   number: number;
   title: string;
   slug: string;
   excerpt: string | null;
   thumbnailUrl: string | null;
   tags: string[] | null;
   platform: Platform | null;
   group: { name: string } | null;
   sourceUrl: string | null;
   published: boolean;
   publishedAt: string | null;
   scheduled: boolean;
   createdAt: string;
   updatedAt: string;
}

interface AllPostsResult {
   allPosts: AdminPost[];
}

interface PostByIdResult {
   postById: (PostFormInitial & { id: string }) | null;
}

type PostStatus = 'published' | 'scheduled' | 'draft';

// Status is computed here from published + publishedAt against a clock that
// ticks every 30s (see AdminPanel), NOT from the server's `scheduled` flag.
// WHY: the server flag is frozen at fetch time, so a scheduled post would sit
// under Scheduled after it went live until a reload. The public blog filters on
// publishedAt <= now the same way, so this matches what visitors see.
// The server flag still gates it: a post the server already counts as live
// stays Published even if this machine's clock runs a little behind (e.g.
// right after "Publish now", where publishedAt is the server's now).
const statusOf = (post: AdminPost, now: number): PostStatus => {
   if (!post.published) return 'draft';
   if (post.scheduled && post.publishedAt && new Date(post.publishedAt).getTime() > now) return 'scheduled';
   return 'published';
};

const STATUS_TABS: { id: PostStatus; label: string; empty: string; emptyHint: string }[] = [
   {
      id: 'published',
      label: 'Published',
      empty: 'No published posts',
      emptyHint: 'Posts you publish, and scheduled posts once they go live, show up here.',
   },
   {
      id: 'scheduled',
      label: 'Scheduled',
      empty: 'No scheduled posts',
      emptyHint: 'Pick Schedule when saving a post to queue it for later.',
   },
   {
      id: 'draft',
      label: 'Drafts',
      empty: 'No drafts',
      emptyHint: 'Click New post to start one.',
   },
];

// "Dec 1, 9:00 PM". The year only shows when it is not this year, which keeps
// the cell short enough to stay on one line.
const formatCompact = (iso: string, now: number, withTime: boolean): string => {
   const d = new Date(iso);
   const sameYear = d.getFullYear() === new Date(now).getFullYear();
   return d.toLocaleString(undefined, {
      year: sameYear ? undefined : 'numeric',
      month: 'short',
      day: 'numeric',
      ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}),
   });
};

const relativeFormatter =
   typeof Intl !== 'undefined' && 'RelativeTimeFormat' in Intl
      ? new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
      : null;

// "in 21 hours", "tomorrow", "in 3 weeks". Picks the largest unit that still
// reads naturally; no date library needed.
const formatRelative = (iso: string, now: number): string => {
   if (!relativeFormatter) return '';
   const diffSec = (new Date(iso).getTime() - now) / 1000;
   const abs = Math.abs(diffSec);
   const MIN = 60;
   const HOUR = 60 * MIN;
   const DAY = 24 * HOUR;
   if (abs < HOUR) return relativeFormatter.format(Math.round(diffSec / MIN) || (diffSec >= 0 ? 1 : -1), 'minute');
   if (abs < DAY) return relativeFormatter.format(Math.round(diffSec / HOUR), 'hour');
   if (abs < 14 * DAY) return relativeFormatter.format(Math.round(diffSec / DAY), 'day');
   if (abs < 60 * DAY) return relativeFormatter.format(Math.round(diffSec / (7 * DAY)), 'week');
   return relativeFormatter.format(Math.round(diffSec / (30 * DAY)), 'month');
};

// The date that column shows, and the key each tab sorts by.
const dateFor = (post: AdminPost, status: PostStatus): string => {
   if (status === 'draft') return post.updatedAt;
   return post.publishedAt ?? post.createdAt;
};

const DATE_HEADING: Record<PostStatus, string> = {
   published: 'Published',
   scheduled: 'Goes live',
   draft: 'Last edited',
};

// Admin sections. All three panels stay mounted and the inactive ones are
// hidden. WHY: rendering only the active one unmounted the Posts panel on a tab
// switch, which threw away a half-written post in the open editor.
type AdminSection = 'posts' | 'comments' | 'testimonials';

const SECTIONS: { id: AdminSection; label: string; heading: string }[] = [
   { id: 'posts', label: 'Posts', heading: 'Manage Posts' },
   { id: 'comments', label: 'Comments', heading: 'Manage Comments' },
   { id: 'testimonials', label: 'Testimonials', heading: 'Manage Testimonials' },
];

// Operation names refetched when a section is shown again. Remounting used to
// refresh these lists for free; now that panels stay mounted we ask for it.
const SECTION_QUERIES: Partial<Record<AdminSection, string>> = {
   comments: 'AdminComments',
   testimonials: 'Testimonials',
};

// Arrow/Home/End keys for a role="tablist" with roving tabIndex (only the
// active tab is in the Tab order, so the rest are reached with the arrows).
const tabListKeys =
   <T extends string>(ids: readonly T[], current: T, select: (id: T) => void, idPrefix: string) =>
   (e: React.KeyboardEvent<HTMLDivElement>) => {
      const i = ids.indexOf(current);
      let next: number;
      if (e.key === 'ArrowRight') next = (i + 1) % ids.length;
      else if (e.key === 'ArrowLeft') next = (i - 1 + ids.length) % ids.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = ids.length - 1;
      else return;
      e.preventDefault();
      select(ids[next]);
      document.getElementById(`${idPrefix}${ids[next]}`)?.focus();
   };

const Admin = () => {
   const { isAuthenticated, email, logout } = useAuth();
   const [section, setSection] = useState<AdminSection>('posts');
   const client = useApolloClient();

   const showSection = (id: AdminSection) => {
      if (id === section) return;
      setSection(id);
      const op = SECTION_QUERIES[id];
      if (op) void client.refetchQueries({ include: [op] }).catch(() => {});
   };

   if (!isAuthenticated) {
      return (
         <section className="admin_section">
            <div className="admin_container">
               <header className="admin_header">
                  <div>
                     <h5>Admin</h5>
                     <h2>Sign in to the admin panel</h2>
                  </div>
               </header>
               <LoginForm />
            </div>
         </section>
      );
   }

   return (
      <section className="admin_section">
         <div className="admin_container">
            <AdminHeader email={email} onLogout={logout} section={section} />
            <div
               className="admin_tabs"
               role="tablist"
               aria-label="Admin sections"
               onKeyDown={tabListKeys(
                  SECTIONS.map((t) => t.id),
                  section,
                  showSection,
                  'admin-tab-',
               )}
            >
               {SECTIONS.map(({ id, label }) => (
                  <button
                     key={id}
                     id={`admin-tab-${id}`}
                     type="button"
                     role="tab"
                     aria-selected={section === id}
                     aria-controls={`admin-panel-${id}`}
                     tabIndex={section === id ? 0 : -1}
                     className={`admin_tab ${section === id ? 'active' : ''}`}
                     onClick={() => showSection(id)}
                  >
                     {label}
                  </button>
               ))}
            </div>
            <div
               id="admin-panel-posts"
               role="tabpanel"
               aria-labelledby="admin-tab-posts"
               className="admin_panel"
               hidden={section !== 'posts'}
            >
               <AdminPanel active={section === 'posts'} />
            </div>
            <div
               id="admin-panel-comments"
               role="tabpanel"
               aria-labelledby="admin-tab-comments"
               className="admin_panel"
               hidden={section !== 'comments'}
            >
               <CommentsPanel />
            </div>
            <div
               id="admin-panel-testimonials"
               role="tabpanel"
               aria-labelledby="admin-tab-testimonials"
               className="admin_panel"
               hidden={section !== 'testimonials'}
            >
               <TestimonialsPanel />
            </div>
         </div>
      </section>
   );
};

interface AdminHeaderProps {
   email: string | null;
   onLogout: () => void;
   section: AdminSection;
}

const AdminHeader = ({ email, onLogout, section }: AdminHeaderProps) => (
   <header className="admin_header">
      <div>
         <h5>Admin</h5>
         <h2>{SECTIONS.find((s) => s.id === section)?.heading}</h2>
      </div>
      <div className="admin_header_right">
         <NotificationBell />
         <span className="admin_email" title={email ?? undefined}>
            {email}
         </span>
         <button className="btn admin_action_btn" onClick={onLogout}>
            <AiOutlineLogout /> Sign out
         </button>
      </div>
   </header>
);

// Three-mode container: list | new | edit, backed by GraphQL mutations.
type AdminMode = 'list' | 'new' | 'edit';

const AdminPanel = ({ active }: { active: boolean }) => {
   const { confirm, notify } = useDialog();
   const [mode, setMode] = useState<AdminMode>('list');
   const [editingId, setEditingId] = useState<string | null>(null);
   // true when the post was opened by clicking its row: the form starts in Preview.
   const [openInPreview, setOpenInPreview] = useState(false);
   const [showImport, setShowImport] = useState(false);

   // List filters, client-side. WHY: the admin list is small (all posts are
   // already fetched for the table), so filtering in the browser is instant
   // and needs no new GraphQL surface.
   const [query, setQuery] = useState('');
   const [statusTab, setStatusTab] = useState<PostStatus>('published');

   // Clock for the client-side status. Ticks every 30s while the list is on
   // screen, so a scheduled post slides into Published on its own.
   const [now, setNow] = useState(() => Date.now());
   const listVisible = active && mode === 'list';
   useEffect(() => {
      if (!listVisible) return;
      setNow(Date.now()); // catch up right away after being hidden
      const timer = window.setInterval(() => setNow(Date.now()), 30_000);
      return () => window.clearInterval(timer);
   }, [listVisible]);

   // List query, admin sees drafts too. Skipped while the editor is open (the
   // panel stays mounted behind other tabs now, so `mode` is the gate, not
   // whether the panel is visible).
   const {
      data: listData,
      loading: listLoading,
      error: listError,
      refetch: refetchList,
   } = useQuery<AllPostsResult>(ALL_POSTS, { skip: mode !== 'list' });

   // Coming back to the Posts tab used to remount and refetch. Keep that
   // freshness: refetch when the list becomes visible again (not on first
   // mount, the query is already loading then).
   const wasVisible = useRef(listVisible);
   useEffect(() => {
      if (listVisible && !wasVisible.current && mode === 'list') void refetchList().catch(() => {});
      wasVisible.current = listVisible;
   }, [listVisible, mode, refetchList]);

   // Edit mode: fetch a single post by id to pre-fill the form.
   const {
      data: editData,
      loading: editLoading,
      error: editError,
   } = useQuery<PostByIdResult>(POST_BY_ID, {
      skip: mode !== 'edit' || !editingId,
      variables: { id: editingId },
      fetchPolicy: 'network-only', // always fetch fresh content for editing
   });

   const [createPost, { loading: creating }] = useMutation(CREATE_POST, {
      refetchQueries: [{ query: ALL_POSTS }],
   });
   const [updatePost, { loading: updating }] = useMutation(UPDATE_POST, {
      refetchQueries: [{ query: ALL_POSTS }],
   });
   const [deletePost] = useMutation(DELETE_POST, {
      refetchQueries: [{ query: ALL_POSTS }],
   });
   const [togglePublish] = useMutation(TOGGLE_PUBLISH);

   const openPost = (id: string, preview: boolean) => {
      setOpenInPreview(preview);
      setEditingId(id);
      setMode('edit');
   };

   const goList = () => {
      setEditingId(null);
      setMode('list');
   };

   const handleCreate = async (input: PostFormValues) => {
      try {
         await createPost({ variables: { input } });
         goList();
      } catch (err) {
         // GraphQL errors already surface via the mutation result; this catch
         // exists because Apollo throws on transport-level failures (network down).
         void notify({ title: "Couldn't save", message: err instanceof Error ? err.message : 'Unknown error' });
      }
   };

   const handleUpdate = async (input: PostFormValues) => {
      try {
         await updatePost({ variables: { id: editingId, input } });
         goList();
      } catch (err) {
         void notify({ title: "Couldn't save", message: err instanceof Error ? err.message : 'Unknown error' });
      }
   };

   const handleDelete = async (id: string) => {
      const ok = await confirm({
         title: 'Delete this post?',
         message: 'Its comments and reactions go with it. This cannot be undone.',
      });
      if (!ok) return;
      try {
         await deletePost({ variables: { id } });
      } catch (err) {
         void notify({ title: "Couldn't delete", message: err instanceof Error ? err.message : 'Unknown error' });
      }
   };

   const handleTogglePublish = async (id: string) => {
      try {
         await togglePublish({ variables: { id } });
         // togglePublish returns { id, published }. Apollo writes that into
         // the cache, but publishedAt may have changed too (Publish now on a
         // scheduled post sets it to now). Refetch so the row lands in the
         // right sub-tab.
         await refetchList();
         setNow(Date.now());
      } catch (err) {
         void notify({ title: "Couldn't toggle", message: err instanceof Error ? err.message : 'Unknown error' });
      }
   };

   if (mode === 'new') {
      return (
         <PostForm
            onSubmit={handleCreate}
            onCancel={goList}
            submitting={creating}
            submitLabel="Save post"
         />
      );
   }

   if (mode === 'edit') {
      return (
         <>
            {/* PostForm has its own back arrow in its top bar; this one is only
                for the loading/error states where the form isn't shown. */}
            {!editData?.postById && (
               <button className="btn admin_back_btn" onClick={goList}>
                  <AiOutlineArrowLeft /> Back to posts
               </button>
            )}
            {editLoading && <p className="text-light">Loading post…</p>}
            {editError && <div className="admin_error">Couldn&apos;t load that post.</div>}
            {editData?.postById && (
               <PostForm
                  initial={editData.postById}
                  onSubmit={handleUpdate}
                  onCancel={goList}
                  submitting={updating}
                  submitLabel="Save changes"
                  initialPreview={openInPreview}
               />
            )}
         </>
      );
   }

   // mode === 'list'
   const posts = listData?.allPosts ?? [];

   const q = query.trim().toLowerCase();
   const matching = posts.filter(
      (post) =>
         !q ||
         post.title.toLowerCase().includes(q) ||
         post.slug.toLowerCase().includes(q) ||
         (post.tags ?? []).some((tag) => tag.toLowerCase().includes(q)),
   );

   // Bucket once so the sub-tab counts and the table agree. Counts follow the
   // search, so a search shows at a glance which sub-tab holds the matches.
   const buckets: Record<PostStatus, AdminPost[]> = { published: [], scheduled: [], draft: [] };
   for (const post of matching) buckets[statusOf(post, now)].push(post);

   const time = (iso: string) => new Date(iso).getTime();
   const tabPosts = [...buckets[statusTab]].sort((a, b) =>
      statusTab === 'scheduled'
         ? time(dateFor(a, 'scheduled')) - time(dateFor(b, 'scheduled')) // soonest first
         : time(dateFor(b, statusTab)) - time(dateFor(a, statusTab)), // newest first
   );
   const tabInfo = STATUS_TABS.find((t) => t.id === statusTab)!;

   return (
      <>
         <div className="admin_toolbar">
            <div className="admin_filters">
               <input
                  type="search"
                  className="admin_search"
                  placeholder="Search by title, slug or tag…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label="Search posts"
               />
            </div>
            <div className="admin_toolbar_end">
               <button
                  className="btn admin_action_btn"
                  onClick={() => setShowImport((v) => !v)}
                  aria-expanded={showImport}
               >
                  <AiOutlineImport /> Import from LinkedIn
               </button>
               <button className="btn btn-primary admin_action_btn" onClick={() => setMode('new')}>
                  <AiOutlinePlus /> New post
               </button>
            </div>
         </div>

         {showImport && (
            <LinkedInImportPanel
               onImported={() => void refetchList()}
               onClose={() => setShowImport(false)}
            />
         )}

         <div
            className="admin_segments"
            role="tablist"
            aria-label="Post status"
            onKeyDown={tabListKeys(
               STATUS_TABS.map((t) => t.id),
               statusTab,
               setStatusTab,
               'admin-posts-tab-',
            )}
         >
            {STATUS_TABS.map(({ id, label }) => (
               <button
                  key={id}
                  id={`admin-posts-tab-${id}`}
                  type="button"
                  role="tab"
                  aria-selected={statusTab === id}
                  aria-controls="admin-posts-list"
                  tabIndex={statusTab === id ? 0 : -1}
                  className={`admin_segment ${statusTab === id ? 'active' : ''}`}
                  onClick={() => setStatusTab(id)}
               >
                  {label}
                  <span className="admin_segment_count">{buckets[id].length}</span>
               </button>
            ))}
         </div>

         <div id="admin-posts-list" role="tabpanel" aria-labelledby={`admin-posts-tab-${statusTab}`}>
            {listLoading && posts.length === 0 && <p className="text-light">Loading posts…</p>}
            {listError && (
               <div className="admin_error">
                  Couldn&apos;t load posts.{' '}
                  {listError.message?.includes('Not authenticated')
                     ? 'Your session expired. Please sign in again.'
                     : 'Check that the backend is running.'}
               </div>
            )}

            {!listLoading && !listError && posts.length === 0 && (
               <div className="blog_empty">
                  <h3>No posts yet</h3>
                  <p>Click <b>New post</b> to write your first one.</p>
               </div>
            )}

            {!listError && posts.length > 0 && tabPosts.length === 0 && (
               <div className="blog_empty">
                  <h3>{q ? `No matching ${tabInfo.label.toLowerCase()}` : tabInfo.empty}</h3>
                  <p>{q ? 'Try a different search, or check the other tabs.' : tabInfo.emptyHint}</p>
               </div>
            )}

            {tabPosts.length > 0 && (
               <table className="admin_table">
                  <thead>
                     <tr>
                        <th className="admin_col_num">#</th>
                        <th>Title</th>
                        <th className="admin_col_platform">Shared on</th>
                        <th className="admin_col_date">{DATE_HEADING[statusTab]}</th>
                        <th className="admin_col_actions">Actions</th>
                     </tr>
                  </thead>
                  <tbody>
                     {tabPosts.map((post) => (
                        // Clicking a row opens the post in Preview (works for
                        // drafts and scheduled posts too, which the public page
                        // hides). The action buttons stop at their own wrapper.
                        <tr
                           key={post.id}
                           className="admin_row--clickable"
                           onClick={(e) => {
                              if ((e.target as HTMLElement).closest('.admin_actions')) return;
                              openPost(post.id, true);
                           }}
                        >
                           {/* DB creation-order number (not the row index), stays
                               stable under filtering and across deletions. */}
                           <td className="admin_col_num text-light">{post.number}</td>
                           <td>
                              <div className="admin_post_cell">
                                 {/* Same image the blog card uses; an empty frame
                                     keeps titles aligned for posts without one. */}
                                 <span className="admin_post_thumb">
                                    {post.thumbnailUrl && (
                                       <CoverImage src={post.thumbnailUrl} />
                                    )}
                                 </span>
                                 <div>
                                    <button
                                       type="button"
                                       className="admin_post_title admin_post_open"
                                       title="Preview"
                                    >
                                       {post.title}
                                    </button>
                                    <div className="admin_post_slug text-light">
                                       {post.group && <span className="blog_card_group">{post.group.name}</span>}
                                       /{post.slug}
                                    </div>
                                 </div>
                              </div>
                           </td>
                           <td className="admin_col_platform">
                              <PlatformCell
                                 postId={post.id}
                                 platform={post.platform}
                                 sourceUrl={post.sourceUrl}
                              />
                           </td>
                           <td className="admin_col_date">
                              {statusTab === 'scheduled' ? (
                                 <>
                                    <div className="admin_date_main">
                                       {formatCompact(dateFor(post, 'scheduled'), now, true)}
                                    </div>
                                    <div className="admin_date_hint text-light">
                                       {formatRelative(dateFor(post, 'scheduled'), now)}
                                    </div>
                                 </>
                              ) : (
                                 <span className="admin_date_main text-light">
                                    {formatCompact(dateFor(post, statusTab), now, false)}
                                 </span>
                              )}
                           </td>
                           <td className="admin_col_actions">
                              {/* WHY a wrapper: flex must live INSIDE the cell. Putting
                                  display:flex on the <td> itself breaks table-cell layout
                                  and ejects the buttons out of the table. */}
                              <div className="admin_actions">
                                 <PublishButton
                                    status={statusTab}
                                    onClick={() => handleTogglePublish(post.id)}
                                 />
                                 <button
                                    className="blog_icon_btn"
                                    onClick={() => openPost(post.id, false)}
                                    title="Edit"
                                    aria-label="Edit"
                                 >
                                    <AiOutlineEdit />
                                 </button>
                                 <button
                                    className="blog_icon_btn blog_icon_btn--danger"
                                    onClick={() => handleDelete(post.id)}
                                    title="Delete"
                                    aria-label="Delete"
                                 >
                                    <AiOutlineDelete />
                                 </button>
                              </div>
                           </td>
                        </tr>
                     ))}
                  </tbody>
               </table>
            )}
         </div>
      </>
   );
};

// One toggle, three meanings. The backend togglePublish on a scheduled post
// publishes it now (publishedAt becomes now), so it moves to Published.
const PublishButton = ({ status, onClick }: { status: PostStatus; onClick: () => void }) => {
   const label = status === 'published' ? 'Unpublish' : status === 'scheduled' ? 'Publish now' : 'Publish';
   const icon =
      status === 'published' ? <AiOutlineEyeInvisible /> : status === 'scheduled' ? <AiOutlineSend /> : <AiOutlineEye />;
   return (
      <button className="blog_icon_btn" onClick={onClick} title={label} aria-label={label}>
         {icon}
      </button>
   );
};

export default Admin;
