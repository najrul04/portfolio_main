'use client';

import { lazy, Suspense } from 'react';
import { useQuery } from '@apollo/client';
import { useRouter, useParams } from 'next/navigation';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { AiOutlineArrowLeft } from 'react-icons/ai';
import { POST_BY_SLUG } from '@/lib/graphql/queries';
import SourceBadge from '@/components/blog/SourceBadge';
import PlatformBadge from '@/components/blog/PlatformBadge';
import type { Platform } from '@/lib/platforms';
import CoverImage from '@/components/blog/CoverImage';
import PostVideo from '@/components/blog/PostVideo';
import PostFooter from '@/components/blog/PostFooter';

// Lazy-load the markdown renderer — ~55kb of markdown libs only ship when a
// visitor actually opens a post.
const PostPreview = lazy(() => import('@/components/blog/PostPreview'));

interface Post {
   id: string;
   title: string;
   slug: string;
   content: string;
   excerpt: string | null;
   coverImage: string | null;
   coverVideo: string | null;
   sourceUrl: string | null;
   platform: Platform | null;
   group: { key: string; name: string } | null;
   tags: string[] | null;
   publishedAt: string | null;
   createdAt: string;
   updatedAt: string;
}

interface PostResult {
   post: Post | null;
}

const formatDate = (iso: string): string =>
   new Date(iso).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
   });

// Standalone post view. Mounted at /blog/[slug] so each post has its own URL —
// shareable, bookmarkable, and openable in a new tab from the list.
const BlogPost = () => {
   const params = useParams<{ slug: string }>();
   const slug = params.slug;
   const router = useRouter();
   const { data, loading, error } = useQuery<PostResult>(POST_BY_SLUG, {
      variables: { slug },
   });
   const post = data?.post;

   return (
      <section className="blog_section">
         <div className="blog_container">
            <header className="blog_header">
               <button
                  type="button"
                  className="btn blog_back_btn"
                  onClick={() => router.push('/blog')}
               >
                  <AiOutlineArrowLeft /> Back
               </button>
               <h2 className="blog_header_title">
                  {post?.title || (loading ? 'Loading…' : 'Post')}
               </h2>
               <span aria-hidden />
            </header>

            {loading && <p className="text-light blog_status">Loading post…</p>}
            {error && <div className="blog_error">Couldn&apos;t load this post.</div>}
            {!loading && !post && !error && (
               <div className="blog_empty">
                  <h3>Post not found</h3>
                  <p>It may have been unpublished or removed.</p>
               </div>
            )}

            {post && (
               <motion.article
                  className="blog_view"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.35, ease: 'easeOut' }}
               >
                  <div className="blog_view_meta">
                     {post.group && (
                        // Opens /blog filtered to this group.
                        <Link href={`/blog?group=${post.group.key}`} className="blog_card_group blog_card_group--link">
                           {post.group.name}
                        </Link>
                     )}
                     <span>{formatDate(post.publishedAt ?? post.createdAt)}</span>
                     {post.tags && post.tags.length > 0 && (
                        <div className="blog_tags">
                           {post.tags.map((tag) => (
                              <span key={tag} className="blog_tag">
                                 {tag}
                              </span>
                           ))}
                        </div>
                     )}
                     {post.platform ? (
                        <PlatformBadge
                           platform={post.platform}
                           url={post.sourceUrl}
                           className="platform_badge--inline"
                        />
                     ) : (
                        post.sourceUrl && (
                           <SourceBadge url={post.sourceUrl} className="blog_source_link--inline" />
                        )
                     )}
                  </div>
                  {post.coverVideo ? (
                     // The cover image, if set, is the video's thumbnail.
                     <PostVideo src={post.coverVideo} poster={post.coverImage ?? undefined} title={post.title} />
                  ) : (
                     post.coverImage && (
                        <CoverImage
                           src={post.coverImage}
                           className="blog_view_cover_wrap"
                           imgClassName="blog_view_cover"
                        />
                     )
                  )}
                  <Suspense fallback={<p className="text-light">Loading…</p>}>
                     <PostPreview content={post.content} />
                  </Suspense>
                  <PostFooter
                     postId={post.id}
                     title={post.title}
                     slug={post.slug}
                     sourceUrl={post.sourceUrl}
                     tags={post.tags}
                  />
               </motion.article>
            )}
         </div>
      </section>
   );
};

export default BlogPost;
