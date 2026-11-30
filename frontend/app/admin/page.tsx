'use client';

import { useState } from 'react';
import { useQuery, useMutation } from '@apollo/client';
import {
   AiOutlinePlus,
   AiOutlineDelete,
   AiOutlineEdit,
   AiOutlineArrowLeft,
   AiOutlineLogout,
   AiOutlineEye,
   AiOutlineEyeInvisible,
   AiOutlineImport,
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

interface AdminPost {
   id: string;
   number: number;
   title: string;
   slug: string;
   excerpt: string | null;
   tags: string[] | null;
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

const formatDate = (iso: string): string =>
   new Date(iso).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
   });

const formatDateTime = (iso: string): string =>
   new Date(iso).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
   });

type PostStatus = 'published' | 'draft' | 'scheduled';

// `scheduled` comes from the server (published && publishedAt > now at fetch
// time), so a list left open past the go-live time still says Scheduled until
// the next refetch. Good enough for an admin table.
const statusOf = (post: AdminPost): PostStatus => {
   if (!post.published) return 'draft';
   return post.scheduled ? 'scheduled' : 'published';
};

const STATUS_LABEL: Record<PostStatus, string> = {
   published: 'Published',
   draft: 'Draft',
   scheduled: 'Scheduled',
};

// Three-mode container: list | new | edit. Same pattern as the old Blog.jsx,
// but now backed by GraphQL mutations and gated by auth.
type AdminSection = 'posts' | 'comments' | 'testimonials';

const SECTIONS: { id: AdminSection; label: string; heading: string }[] = [
   { id: 'posts', label: 'Posts', heading: 'Manage Posts' },
   { id: 'comments', label: 'Comments', heading: 'Manage Comments' },
   { id: 'testimonials', label: 'Testimonials', heading: 'Manage Testimonials' },
];

const Admin = () => {
   const { isAuthenticated, email, logout } = useAuth();
   const [section, setSection] = useState<AdminSection>('posts');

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
            <div className="admin_tabs" role="tablist" aria-label="Admin sections">
               {SECTIONS.map(({ id, label }) => (
                  <button
                     key={id}
                     type="button"
                     role="tab"
                     aria-selected={section === id}
                     className={`admin_tab ${section === id ? 'active' : ''}`}
                     onClick={() => setSection(id)}
                  >
                     {label}
                  </button>
               ))}
            </div>
            {section === 'posts' && <AdminPanel />}
            {section === 'comments' && <CommentsPanel />}
            {section === 'testimonials' && <TestimonialsPanel />}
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
         <span className="admin_email" title={email ?? undefined}>
            {email}
         </span>
         <button className="btn admin_action_btn" onClick={onLogout}>
            <AiOutlineLogout /> Sign out
         </button>
      </div>
   </header>
);

type AdminMode = 'list' | 'new' | 'edit';
type StatusFilter = 'all' | PostStatus;

const AdminPanel = () => {
   const [mode, setMode] = useState<AdminMode>('list');
   const [editingId, setEditingId] = useState<string | null>(null);
   const [showImport, setShowImport] = useState(false);

   // List filters — client-side. WHY: the admin list is small (all posts are
   // already fetched for the table), so filtering in the browser is instant
   // and needs no new GraphQL surface.
   const [query, setQuery] = useState('');
   const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

   // List query — admin sees drafts too. cache-and-network (default policy)
   // means stale data shows immediately while a fresh fetch refills.
   const {
      data: listData,
      loading: listLoading,
      error: listError,
      refetch: refetchList,
   } = useQuery<AllPostsResult>(ALL_POSTS, { skip: mode !== 'list' });

   // Edit mode — fetch a single post by id to pre-fill the form.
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
         window.alert(`Couldn't save: ${err instanceof Error ? err.message : 'Unknown error'}`);
      }
   };

   const handleUpdate = async (input: PostFormValues) => {
      try {
         await updatePost({ variables: { id: editingId, input } });
         goList();
      } catch (err) {
         window.alert(`Couldn't save: ${err instanceof Error ? err.message : 'Unknown error'}`);
      }
   };

   const handleDelete = async (id: string) => {
      if (!window.confirm('Delete this post? This cannot be undone.')) return;
      try {
         await deletePost({ variables: { id } });
      } catch (err) {
         window.alert(`Couldn't delete: ${err instanceof Error ? err.message : 'Unknown error'}`);
      }
   };

   const handleTogglePublish = async (id: string) => {
      try {
         await togglePublish({ variables: { id } });
         // togglePublish returns { id, published } — Apollo writes that into
         // the cache, but ALL_POSTS includes it too. Refetch to keep order
         // accurate after publish state changes.
         await refetchList();
      } catch (err) {
         window.alert(`Couldn't toggle: ${err instanceof Error ? err.message : 'Unknown error'}`);
      }
   };

   if (mode === 'new') {
      return (
         <>
            <button className="btn admin_back_btn" onClick={goList}>
               <AiOutlineArrowLeft /> Back to posts
            </button>
            <PostForm
               onSubmit={handleCreate}
               onCancel={goList}
               submitting={creating}
               submitLabel="Save post"
            />
         </>
      );
   }

   if (mode === 'edit') {
      return (
         <>
            <button className="btn admin_back_btn" onClick={goList}>
               <AiOutlineArrowLeft /> Back to posts
            </button>
            {editLoading && <p className="text-light">Loading post…</p>}
            {editError && <div className="admin_error">Couldn&apos;t load that post.</div>}
            {editData?.postById && (
               <PostForm
                  initial={editData.postById}
                  onSubmit={handleUpdate}
                  onCancel={goList}
                  submitting={updating}
                  submitLabel="Save changes"
               />
            )}
         </>
      );
   }

   // mode === 'list'
   const posts = listData?.allPosts ?? [];

   const q = query.trim().toLowerCase();
   const visiblePosts = posts.filter((post) => {
      const matchesQuery =
         !q ||
         post.title.toLowerCase().includes(q) ||
         post.slug.toLowerCase().includes(q) ||
         (post.tags ?? []).some((tag) => tag.toLowerCase().includes(q));
      const matchesStatus = statusFilter === 'all' || statusFilter === statusOf(post);
      return matchesQuery && matchesStatus;
   });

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
               {/* Wrapper draws the custom dropdown chevron (see admin.css) */}
               <span className="admin_select_wrap">
                  <select
                     className="admin_filter_select"
                     value={statusFilter}
                     onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                     aria-label="Filter by status"
                  >
                     <option value="all">All statuses</option>
                     <option value="published">Published</option>
                     <option value="scheduled">Scheduled</option>
                     <option value="draft">Drafts</option>
                  </select>
               </span>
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

         {listLoading && <p className="text-light">Loading posts…</p>}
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

         {!listLoading && !listError && posts.length > 0 && visiblePosts.length === 0 && (
            <div className="blog_empty">
               <h3>No matching posts</h3>
               <p>Try a different search or status filter.</p>
            </div>
         )}

         {visiblePosts.length > 0 && (
            <table className="admin_table">
               <thead>
                  <tr>
                     <th className="admin_col_num">#</th>
                     <th>Title</th>
                     <th className="admin_col_status">Status</th>
                     <th className="admin_col_date">Updated</th>
                     <th className="admin_col_actions">Actions</th>
                  </tr>
               </thead>
               <tbody>
                  {visiblePosts.map((post) => {
                     const status = statusOf(post);
                     return (
                        <tr key={post.id}>
                           {/* DB creation-order number (not the row index) — stays
                               stable under filtering and across deletions. */}
                           <td className="admin_col_num text-light">{post.number}</td>
                           <td>
                              <div className="admin_post_title">{post.title}</div>
                              <div className="admin_post_slug text-light">/{post.slug}</div>
                           </td>
                           <td>
                              <span className={`admin_status admin_status--${status}`}>
                                 {STATUS_LABEL[status]}
                                 {status === 'scheduled' && post.publishedAt
                                    ? ` · ${formatDateTime(post.publishedAt)}`
                                    : ''}
                              </span>
                           </td>
                           <td className="text-light admin_col_date">
                              {formatDate(post.updatedAt)}
                           </td>
                           <td className="admin_col_actions">
                              {/* WHY a wrapper: flex must live INSIDE the cell — putting
                                  display:flex on the <td> itself breaks table-cell layout
                                  and ejects the buttons out of the table. */}
                              <div className="admin_actions">
                                 <button
                                    className="blog_icon_btn"
                                    onClick={() => handleTogglePublish(post.id)}
                                    // Backend togglePublish on a scheduled post publishes it now.
                                    title={
                                       status === 'published'
                                          ? 'Unpublish'
                                          : status === 'scheduled'
                                            ? 'Publish now'
                                            : 'Publish'
                                    }
                                 >
                                    {status === 'published' ? <AiOutlineEyeInvisible /> : <AiOutlineEye />}
                                 </button>
                                 <button
                                    className="blog_icon_btn"
                                    onClick={() => {
                                       setEditingId(post.id);
                                       setMode('edit');
                                    }}
                                    title="Edit"
                                 >
                                    <AiOutlineEdit />
                                 </button>
                                 <button
                                    className="blog_icon_btn blog_icon_btn--danger"
                                    onClick={() => handleDelete(post.id)}
                                    title="Delete"
                                 >
                                    <AiOutlineDelete />
                                 </button>
                              </div>
                           </td>
                        </tr>
                     );
                  })}
               </tbody>
            </table>
         )}
      </>
   );
};

export default Admin;
