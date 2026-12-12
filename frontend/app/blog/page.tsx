'use client';

import { useState, useEffect, useRef } from 'react';
import { useQuery } from '@apollo/client';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { motion } from 'framer-motion';
import {
   AiOutlineArrowLeft,
   AiOutlineUnorderedList,
   AiOutlineAppstore,
   AiOutlineSearch,
} from 'react-icons/ai';
import { GROUPS, PLATFORMS, POSTS, POST_TOTAL, TAGS } from '@/lib/graphql/queries';
import type { PostGroup } from '@/lib/groups';
import CoverImage from '@/components/blog/CoverImage';
import SourceBadge from '@/components/blog/SourceBadge';
import CardEngagement from '@/components/blog/CardEngagement';
import CardShareButton from '@/components/blog/CardShareButton';
import PlatformBadge from '@/components/blog/PlatformBadge';
import type { ReactionType } from '@/lib/reactions';
import PlatformLogo from '@/components/blog/PlatformLogo';
import { platformTone, type Platform } from '@/lib/platforms';
import { stripMarkdown, truncateText } from '@/lib/blogText';

// First screenful; the next batch loads as the reader scrolls (see the
// sentinel below), so the page opens fast however many posts there are.
const POSTS_PER_PAGE = 8;
// Tags shown per card before collapsing the rest into "+N". Two keeps the
// row to one line on the narrow grid cards.
const MAX_CARD_TAGS = 2;
const VIEW_MODE_KEY = 'blog_view_mode';

interface PostListItem {
   id: string;
   number: number;
   title: string;
   slug: string;
   excerpt: string | null;
   thumbnailUrl: string | null;
   sourceUrl: string | null;
   platform: Platform | null;
   group: PostGroup | null;
   content: string | null;
   tags: string[] | null;
   publishedAt: string | null;
   createdAt: string;
   reactionCount: number;
   commentCount: number;
   topReactions: ReactionType[];
}

interface TagsResult {
   tags: string[];
}

interface PostsPage {
   items: PostListItem[];
   total: number;
   page: number;
   perPage: number;
   totalPages: number;
   hasNext: boolean;
   hasPrev: boolean;
}

interface PostsResult {
   posts: PostsPage;
}

const formatDate = (iso: string): string =>
   new Date(iso).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
   });

// Public-facing list. Read-only — no edit, delete, or new buttons.
// Why a separate page from /admin: visitors should never see admin chrome,
// even momentarily. Splitting the routes also means lighter JS for visitors
// (no PostForm or auth code in this page's chunk).
const Blog = () => {
   const router = useRouter();
   const [page, setPage] = useState(1);
   // Lazy initializer reads localStorage once on mount instead of every render.
   // Guarded for SSR-safety. Default is grid: visitors should see more posts at
   // a glance; only honour 'list' when the user has explicitly opted in.
   const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => {
      if (typeof window === 'undefined') return 'grid';
      return window.localStorage.getItem(VIEW_MODE_KEY) === 'list' ? 'list' : 'grid';
   });

   useEffect(() => {
      window.localStorage.setItem(VIEW_MODE_KEY, viewMode);
   }, [viewMode]);

   // Filters — both applied server-side (Prisma where clause) so pagination
   // counts stay correct. The search input is debounced: one query ~300ms
   // after the user stops typing instead of one per keystroke.
   const [tag, setTag] = useState('');
   // Platform key; '' = All platforms.
   const [platform, setPlatform] = useState('');
   // Group key; '' = All. Also kept in the URL (?group=ai-engineering) so a
   // group can be linked to directly.
   const [group, setGroup] = useState('');
   useEffect(() => {
      // WHY read location here (not useSearchParams): this page is statically
      // rendered, and useSearchParams would need a Suspense boundary.
      const fromUrl = new URLSearchParams(window.location.search).get('group');
      if (fromUrl) setGroup(fromUrl);
   }, []);
   const [search, setSearch] = useState('');
   const [debouncedSearch, setDebouncedSearch] = useState('');

   useEffect(() => {
      const t = setTimeout(() => {
         setDebouncedSearch(search);
         setPage(1); // new filter → results shrink; page 5 may no longer exist
      }, 300);
      return () => clearTimeout(t);
   }, [search]);

   const handleTagChange = (nextTag: string) => {
      setTag(nextTag);
      setPage(1);
   };

   const handlePlatformChange = (next: string) => {
      setPlatform(next);
      setPage(1);
   };

   const handleGroupChange = (next: string) => {
      setGroup(next);
      setPage(1);
      const url = new URL(window.location.href);
      if (next) url.searchParams.set('group', next);
      else url.searchParams.delete('group');
      window.history.replaceState(null, '', url);
   };

   // Apollo caches per-variable-set, so navigating back to a previously-seen
   // page is instant. cache-and-network (default) refetches in the background
   // so newly published posts surface without a manual refresh.
   const { data, loading, error } = useQuery<PostsResult>(POSTS, {
      variables: {
         page,
         perPage: POSTS_PER_PAGE,
         tag: tag || null,
         search: debouncedSearch || null,
         platform: platform || null,
         group: group || null,
      },
   });

   const { data: tagsData } = useQuery<TagsResult>(TAGS);
   const availableTags = tagsData?.tags ?? [];
   const { data: platformsData } = useQuery<{ platforms: Platform[] }>(PLATFORMS);
   const platforms = platformsData?.platforms ?? [];
   const { data: groupsData } = useQuery<{ groups: PostGroup[] }>(GROUPS);
   // Only groups with a published post (plus the selected one, from a link).
   const groups = (groupsData?.groups ?? []).filter((g) => (g.postCount ?? 0) > 0 || g.key === group);
   const hasActiveFilters = Boolean(tag || debouncedSearch || platform || group);
   // All published posts, whatever the filters (title badge and the All tab).
   const { data: totalData } = useQuery<{ posts: { total: number } }>(POST_TOTAL);
   const totalPosts = totalData?.posts.total;

   const postsPage = data?.posts;
   // Every batch loaded so far. Page 1 (new search/filter) replaces the list;
   // later pages append. Deduped by id in case a post shifts between batches.
   const [items, setItems] = useState<PostListItem[]>([]);
   useEffect(() => {
      if (!postsPage) return;
      setItems((prev) =>
         postsPage.page === 1
            ? postsPage.items
            : [
                 ...prev.filter((p) => !postsPage.items.some((n) => n.id === p.id)),
                 ...postsPage.items,
              ],
      );
   }, [postsPage]);

   const hasMore = postsPage ? postsPage.page < postsPage.totalPages : false;
   const firstLoad = loading && page === 1;
   const loadingMore = loading && page > 1;

   // Infinite scroll: when the invisible marker under the list comes within
   // ~200px of the screen, ask for the next batch. Re-armed after each load.
   const sentinelRef = useRef<HTMLDivElement>(null);
   useEffect(() => {
      const el = sentinelRef.current;
      if (!el || !hasMore || loading) return;
      const io = new IntersectionObserver(
         ([entry]) => {
            if (entry.isIntersecting) setPage((p) => p + 1);
         },
         { rootMargin: '200px 0px' },
      );
      io.observe(el);
      return () => io.disconnect();
   }, [hasMore, loading, items.length]);

   // Skeleton cards shaped like the real ones (same .blog_list and .blog_card
   // classes, so grid/list layout and spacing match) while a batch loads.
   const renderSkeletons = (count: number) => (
      <ul
         className={`blog_list ${viewMode === 'grid' ? 'blog_list--grid' : ''}`}
         aria-busy="true"
         aria-label="Loading posts"
      >
         {Array.from({ length: count }, (_, i) => (
            <li key={i} className="blog_card blog_skeleton" aria-hidden="true">
               <div className="blog_card_body">
                  <span className="skeleton_block skeleton_cover" />
                  <span className="skeleton_block skeleton_title" />
                  <span className="skeleton_block skeleton_line" />
                  <span className="skeleton_block skeleton_line skeleton_line--short" />
                  <div className="blog_card_meta">
                     <span className="skeleton_block skeleton_date" />
                     <div className="blog_tags">
                        <span className="skeleton_block skeleton_tag" />
                        <span className="skeleton_block skeleton_tag" />
                     </div>
                  </div>
               </div>
            </li>
         ))}
      </ul>
   );

   return (
      <section className="blog_section">
         <div className={`blog_container ${viewMode === 'grid' ? 'blog_container--wide' : ''}`}>
            <header className="blog_header">
               <button type="button" className="btn blog_back_btn" onClick={() => router.push('/')}>
                  <AiOutlineArrowLeft /> Back
               </button>
               <h2 className="blog_header_title">
                  Blogs
                  {typeof totalPosts === 'number' && (
                     <span className="blog_total" title={`${totalPosts} published posts`}>
                        {totalPosts}
                     </span>
                  )}
               </h2>
               {/* Right column of the 1fr auto 1fr header grid — keeps the title
                   centered while giving the layout toggle a home. */}
               <div className="blog_view_toggle" role="group" aria-label="Layout">
                  <button
                     type="button"
                     className={`blog_view_toggle_btn ${viewMode === 'grid' ? 'is-active' : ''}`}
                     onClick={() => setViewMode('grid')}
                     aria-pressed={viewMode === 'grid'}
                     aria-label="Grid view"
                     title="Grid view"
                  >
                     <AiOutlineAppstore />
                  </button>
                  <button
                     type="button"
                     className={`blog_view_toggle_btn ${viewMode === 'list' ? 'is-active' : ''}`}
                     onClick={() => setViewMode('list')}
                     aria-pressed={viewMode === 'list'}
                     aria-label="List view"
                     title="List view"
                  >
                     <AiOutlineUnorderedList />
                  </button>
               </div>
            </header>

            {/* Group tabs: the main way to browse once there are topics. */}
            {groups.length > 0 && (
               <div className="blog_groups" role="tablist" aria-label="Groups">
                  {[{ id: 'all', key: '', name: 'All', postCount: totalPosts }, ...groups].map((g) => {
                     const active = group === g.key;
                     return (
                        <button
                           key={g.id}
                           type="button"
                           role="tab"
                           aria-selected={active}
                           className={`blog_group_tab ${active ? 'is-active' : ''}`}
                           onClick={() => handleGroupChange(g.key)}
                        >
                           {g.name}
                           {'postCount' in g && typeof g.postCount === 'number' && (
                              <span className="blog_group_count">{g.postCount}</span>
                           )}
                        </button>
                     );
                  })}
               </div>
            )}

            <div className="blog_filters">
               <span className="blog_search_wrap">
                  <AiOutlineSearch className="blog_search_icon" aria-hidden />
                  <input
                     type="search"
                     className="blog_search"
                     placeholder="Search posts…"
                     value={search}
                     onChange={(e) => setSearch(e.target.value)}
                     aria-label="Search posts"
                  />
               </span>
               {availableTags.length > 0 && (
                  <span className="blog_select_wrap">
                     <select
                        className="blog_filter_select"
                        value={tag}
                        onChange={(e) => handleTagChange(e.target.value)}
                        aria-label="Filter by tag"
                     >
                        <option value="">All tags</option>
                        {availableTags.map((t) => (
                           <option key={t} value={t}>
                              {t}
                           </option>
                        ))}
                     </select>
                  </span>
               )}
            </div>

            {/* Platform filter: All is the default; one active at a time. */}
            {platforms.length > 0 && (
               <div className="blog_platforms" role="group" aria-label="Filter by platform">
                  <button
                     type="button"
                     className={`blog_platform_btn ${platform === '' ? 'is-active' : ''}`}
                     onClick={() => handlePlatformChange('')}
                     aria-pressed={platform === ''}
                  >
                     All
                  </button>
                  {platforms.map((p) => {
                     const active = platform === p.key;
                     return (
                        <button
                           key={p.id}
                           type="button"
                           className={`blog_platform_btn blog_platform_btn--${platformTone(p)} ${active ? 'is-active' : ''}`}
                           onClick={() => handlePlatformChange(p.key)}
                           aria-pressed={active}
                        >
                           <PlatformLogo platform={p} />
                           {p.name}
                        </button>
                     );
                  })}
               </div>
            )}

            {/* How many posts the current filters match. */}
            {hasActiveFilters && postsPage && !firstLoad && (
               <p className="blog_result_count text-light" role="status">
                  {postsPage.total} of {totalPosts ?? postsPage.total} post
                  {(totalPosts ?? postsPage.total) === 1 ? '' : 's'}
               </p>
            )}

            {firstLoad && renderSkeletons(viewMode === 'grid' ? 8 : 4)}

            {error && (
               <div className="blog_error">
                  Couldn&apos;t load posts. Make sure the backend is running on{' '}
                  <code>
                     {process.env.NEXT_PUBLIC_GRAPHQL_URL || 'http://localhost:4001/graphql'}
                  </code>
                  .
               </div>
            )}

            {!loading && !error && items.length === 0 && (
               <div className="blog_empty">
                  {hasActiveFilters ? (
                     <>
                        <h3>No matching posts</h3>
                        <p>Try a different search, tag or platform.</p>
                     </>
                  ) : (
                     <>
                        <h3>No posts yet</h3>
                        <p>Check back soon. First post coming up.</p>
                     </>
                  )}
               </div>
            )}

            {items.length > 0 && !firstLoad && (
               <>
                  <ul className={`blog_list ${viewMode === 'grid' ? 'blog_list--grid' : ''}`}>
                     {items.map((post, idx) => (
                        // Subtle fade-up on mount. Stagger by index gives a cascade
                        // feel; capped at ~0.35s total so it never feels slow when
                        // a batch of 8 loads. Only new cards animate: already-shown
                        // ones keep their key, so they don't replay on scroll.
                        <motion.li
                           key={post.id}
                           className={`blog_card ${post.sourceUrl ? 'blog_card--has-source' : ''}`}
                           initial={{ opacity: 0, y: 12 }}
                           animate={{ opacity: 1, y: 0 }}
                           transition={{
                              duration: 0.3,
                              delay: Math.min((idx % POSTS_PER_PAGE) * 0.05, 0.35),
                              ease: 'easeOut',
                           }}
                        >
                           {/* Link (not button) so the post opens in a new tab and
                               is shareable as a real URL. rel=noopener stops the new
                               tab from getting window.opener access for security. */}
                           <Link
                              className="blog_card_body"
                              href={`/blog/${post.slug}`}
                              target="_blank"
                              rel="noopener noreferrer"
                           >
                              {post.thumbnailUrl && (
                                 <CoverImage src={post.thumbnailUrl} className="blog_card_cover" />
                              )}
                              {post.group && <span className="blog_card_group">{post.group.name}</span>}
                              <h3>{post.title}</h3>
                              {post.excerpt && <p className="blog_excerpt">{post.excerpt}</p>}
                              {/* No-image fallback: show a stripped preview of the
                                  body so the card doesn't look empty in grid mode.
                                  flex-grow on this block pushes meta to the bottom,
                                  so cards in the same row end up the same height. */}
                              {!post.thumbnailUrl && post.content && (
                                 <p className="blog_card_preview">{stripMarkdown(post.content)}</p>
                              )}
                              <div className="blog_card_meta">
                                 {post.tags && post.tags.length > 0 && (
                                    <div className="blog_tags">
                                       {/* WHY capped: a long tag list or one long tag used to
                                           make cards different sizes. Full tags stay in the
                                           title attribute and on the post page. */}
                                       {post.tags.slice(0, MAX_CARD_TAGS).map((tag) => (
                                          <span key={tag} className="blog_tag" title={tag}>
                                             {truncateText(tag)}
                                          </span>
                                       ))}
                                       {post.tags.length > MAX_CARD_TAGS && (
                                          <span
                                             className="blog_tag blog_tag--more"
                                             title={post.tags.slice(MAX_CARD_TAGS).join(', ')}
                                          >
                                             +{post.tags.length - MAX_CARD_TAGS}
                                          </span>
                                       )}
                                    </div>
                                 )}
                              </div>
                           </Link>
                           {/* Bottom strip: number, date, reactions + comments left, source + Share right.
                               A sibling of the card Link, not a child: nested links and
                               buttons inside an <a> are invalid HTML. */}
                           <div className="card_actions">
                              <small className="card_actions_date text-light">
                                 <span className="blog_card_number">#{post.number}</span>
                                 {formatDate(post.publishedAt ?? post.createdAt)}
                              </small>
                              <CardEngagement
                                 reactionCount={post.reactionCount}
                                 commentCount={post.commentCount}
                                 topReactions={post.topReactions}
                              />
                              <div className="card_actions_right">
                                 {post.platform ? (
                                    <PlatformBadge platform={post.platform} url={post.sourceUrl} />
                                 ) : (
                                    post.sourceUrl && <SourceBadge url={post.sourceUrl} />
                                 )}
                                 <CardShareButton title={post.title} slug={post.slug} />
                              </div>
                           </div>
                        </motion.li>
                     ))}
                  </ul>

                  {loadingMore && renderSkeletons(viewMode === 'grid' ? 4 : 2)}
                  {hasMore && (
                     <div ref={sentinelRef} className="blog_load_sentinel" aria-hidden="true" />
                  )}
                  {!hasMore && items.length > POSTS_PER_PAGE && (
                     <p className="blog_end text-light">
                        That&apos;s everything. Thanks for reading.
                     </p>
                  )}
               </>
            )}
         </div>
      </section>
   );
};

export default Blog;
