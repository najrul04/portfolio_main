'use client';

import { useState } from 'react';
import { useMutation, useQuery } from '@apollo/client';
import { AiOutlineCheck, AiOutlineDelete, AiOutlineStop, AiOutlineUndo } from 'react-icons/ai';
import { TESTIMONIALS } from '@/lib/graphql/queries';
import {
   DELETE_PENDING_TESTIMONIALS,
   DELETE_TESTIMONIAL,
   SET_TESTIMONIAL_STATUS,
} from '@/lib/graphql/mutations';
import { useDialog } from '@/components/ui/DialogProvider';

type TestimonialStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
type StatusFilter = 'all' | TestimonialStatus;

interface AdminTestimonial {
   id: string;
   name: string;
   designation: string;
   country: string;
   email: string;
   review: string;
   linkedinUrl: string | null;
   photoUrl: string | null;
   status: TestimonialStatus;
   approvedAt: string | null;
   createdAt: string;
   updatedAt: string;
}

interface TestimonialsResult {
   testimonials: AdminTestimonial[];
}

const STATUS_LABEL: Record<TestimonialStatus, string> = {
   PENDING: 'Pending',
   APPROVED: 'Approved',
   REJECTED: 'Rejected',
};

// WHY: pending submissions are the ones that need a decision, so they always
// sort to the top; within a status the newest submission comes first.
const STATUS_ORDER: Record<TestimonialStatus, number> = { PENDING: 0, APPROVED: 1, REJECTED: 2 };

const formatDate = (iso: string): string =>
   new Date(iso).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
   });

const errorText = (err: unknown): string => (err instanceof Error ? err.message : 'Unknown error');

// Moderation view for visitor-submitted testimonials. Fetches every status
// once (the list is small) and filters in the browser, like the posts list.
const TestimonialsPanel = () => {
   const { confirm, notify } = useDialog();
   const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
   const { data, loading, error } = useQuery<TestimonialsResult>(TESTIMONIALS, {
      fetchPolicy: 'cache-and-network',
   });

   // Refetch by operation name: the list re-sorts after a status change.
   const refetchQueries = ['Testimonials'];
   const [setStatus, { loading: updating }] = useMutation(SET_TESTIMONIAL_STATUS, { refetchQueries });
   const [deleteTestimonial] = useMutation(DELETE_TESTIMONIAL, { refetchQueries });
   const [deletePending, { loading: clearing }] = useMutation<{ deletePendingTestimonials: number }>(
      DELETE_PENDING_TESTIMONIALS,
      { refetchQueries },
   );

   const handleStatus = async (id: string, status: TestimonialStatus) => {
      try {
         // errorPolicy 'all' resolves GraphQL errors instead of throwing.
         const result = await setStatus({ variables: { id, status } });
         if (result.errors?.length) void notify({ title: "Couldn't update", message: result.errors[0].message });
      } catch (err) {
         void notify({ title: "Couldn't update", message: errorText(err) });
      }
   };

   const handleDelete = async (id: string, name: string) => {
      const ok = await confirm({
         title: `Delete ${name}'s testimonial?`,
         message: 'This cannot be undone.',
      });
      if (!ok) return;
      try {
         const result = await deleteTestimonial({ variables: { id } });
         if (result.errors?.length) void notify({ title: "Couldn't delete", message: result.errors[0].message });
      } catch (err) {
         void notify({ title: "Couldn't delete", message: errorText(err) });
      }
   };

   // Spam clean-up: one click instead of deleting junk rows one by one.
   const handleDeletePending = async (count: number) => {
      const ok = await confirm({
         title: `Delete all ${count} pending testimonial${count === 1 ? '' : 's'}?`,
         message: 'Handy for clearing spam. This cannot be undone.',
         confirmLabel: 'Delete all',
      });
      if (!ok) return;
      try {
         const result = await deletePending();
         if (result.errors?.length) void notify({ title: "Couldn't delete", message: result.errors[0].message });
      } catch (err) {
         void notify({ title: "Couldn't delete", message: errorText(err) });
      }
   };

   const all = [...(data?.testimonials ?? [])].sort(
      (a, b) =>
         STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
         new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
   );
   const pendingCount = all.filter((t) => t.status === 'PENDING').length;
   const visible = statusFilter === 'all' ? all : all.filter((t) => t.status === statusFilter);

   return (
      <>
         <div className="admin_toolbar">
            <div className="admin_filters">
               <span className="admin_select_wrap">
                  <select
                     className="admin_filter_select"
                     value={statusFilter}
                     onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                     aria-label="Filter by status"
                  >
                     <option value="all">All statuses</option>
                     <option value="PENDING">Pending</option>
                     <option value="APPROVED">Approved</option>
                     <option value="REJECTED">Rejected</option>
                  </select>
               </span>
            </div>
            <div className="admin_testimonial_toolbar_end">
               <span className="text-light admin_testimonial_summary">
                  {pendingCount} pending &middot; {all.length} total
               </span>
               {pendingCount > 0 && (
                  <button
                     className="btn admin_action_btn"
                     onClick={() => handleDeletePending(pendingCount)}
                     disabled={clearing}
                  >
                     <AiOutlineDelete /> Delete all pending
                  </button>
               )}
            </div>
         </div>

         {loading && !data && <p className="text-light">Loading testimonials…</p>}
         {error && (
            <div className="admin_error">
               Couldn&apos;t load testimonials.{' '}
               {error.message?.includes('Not authenticated')
                  ? 'Your session expired. Please sign in again.'
                  : 'Check that the backend is running.'}
            </div>
         )}

         {!loading && !error && all.length === 0 && (
            <div className="blog_empty">
               <h3>No testimonials yet</h3>
               <p>Visitor submissions from the home page will show up here.</p>
            </div>
         )}

         {all.length > 0 && visible.length === 0 && (
            <div className="blog_empty">
               <h3>Nothing here</h3>
               <p>No testimonials with this status.</p>
            </div>
         )}

         <ul className="admin_testimonial_list">
            {visible.map((t) => (
               <li key={t.id} className="admin_testimonial_card">
                  <div className="admin_testimonial_top">
                     <span className="admin_testimonial_avatar">
                        {t.photoUrl ? <img src={t.photoUrl} alt={t.name} /> : t.name.charAt(0).toUpperCase()}
                     </span>
                     <div className="admin_testimonial_who">
                        <div className="admin_post_title">{t.name}</div>
                        <div className="text-light admin_testimonial_sub">
                           {t.designation} &middot; {t.country}
                        </div>
                        <div className="admin_testimonial_links">
                           <a href={`mailto:${t.email}`}>{t.email}</a>
                           {t.linkedinUrl && (
                              <a href={t.linkedinUrl} target="_blank" rel="noopener noreferrer nofollow">
                                 LinkedIn
                              </a>
                           )}
                        </div>
                     </div>
                     <div className="admin_testimonial_state">
                        <span
                           className={`admin_status admin_status--${t.status.toLowerCase()}`}
                        >
                           {STATUS_LABEL[t.status]}
                        </span>
                        <span className="text-light admin_testimonial_date">
                           Submitted {formatDate(t.createdAt)}
                        </span>
                        {t.approvedAt && (
                           <span className="text-light admin_testimonial_date">
                              Approved {formatDate(t.approvedAt)}
                           </span>
                        )}
                     </div>
                  </div>

                  <p className="admin_testimonial_review">{t.review}</p>

                  <div className="admin_actions admin_testimonial_actions">
                     {t.status !== 'APPROVED' && (
                        <button
                           className="btn btn-primary admin_action_btn"
                           onClick={() => handleStatus(t.id, 'APPROVED')}
                           disabled={updating}
                        >
                           <AiOutlineCheck /> Approve
                        </button>
                     )}
                     {t.status !== 'REJECTED' && (
                        <button
                           className="btn admin_action_btn"
                           onClick={() => handleStatus(t.id, 'REJECTED')}
                           disabled={updating}
                        >
                           <AiOutlineStop /> Reject
                        </button>
                     )}
                     {t.status !== 'PENDING' && (
                        <button
                           className="blog_icon_btn"
                           onClick={() => handleStatus(t.id, 'PENDING')}
                           disabled={updating}
                           title="Move back to pending"
                           aria-label="Move back to pending"
                        >
                           <AiOutlineUndo />
                        </button>
                     )}
                     <button
                        className="blog_icon_btn blog_icon_btn--danger"
                        onClick={() => handleDelete(t.id, t.name)}
                        title="Delete"
                        aria-label="Delete testimonial"
                     >
                        <AiOutlineDelete />
                     </button>
                  </div>
               </li>
            ))}
         </ul>
      </>
   );
};

export default TestimonialsPanel;
