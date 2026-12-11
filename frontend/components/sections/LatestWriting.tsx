'use client';

import { useQuery } from '@apollo/client';
import { AiOutlineArrowRight } from 'react-icons/ai';
import { GlassTilt } from '@/components/ui';
import { POSTS } from '@/lib/graphql/queries';
import { stripMarkdown, truncateText } from '@/lib/blogText';
import PlatformBadge from '@/components/blog/PlatformBadge';
import type { Platform } from '@/lib/platforms';
import CoverImage from '@/components/blog/CoverImage';
import CardEngagement from '@/components/blog/CardEngagement';
import CardShareButton from '@/components/blog/CardShareButton';
import type { ReactionType } from '@/lib/reactions';

// "Latest Writing" strip on the home page, right after About: the 3 newest
// live posts, so visitors find out there is a blog without hunting for the
// dock icon. It reads the same public `posts` query as /blog, so scheduled and
// draft posts never show here either.

const LATEST_COUNT = 3;
// A post younger than this gets the green "New" label.
const NEW_FOR_MS = 7 * 24 * 60 * 60 * 1000;

interface LatestPost {
   id: string;
   title: string;
   slug: string;
   excerpt: string;
   thumbnailUrl: string | null;
   content: string;
   tags: string[];
   sourceUrl: string | null;
   platform: Platform | null;
   group: { name: string } | null;
   publishedAt: string | null;
   createdAt: string;
   reactionCount: number;
   commentCount: number;
   topReactions: ReactionType[];
}

interface LatestPostsResult {
   posts: { items: LatestPost[] };
}

const formatDate = (iso: string): string =>
   new Date(iso).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
   });

const LatestWriting = () => {
   // WHY fail soft (errorPolicy 'all', render nothing on error): a sleeping or
   // down backend must never leave a broken block in the middle of the home page.
   const { data, loading, error } = useQuery<LatestPostsResult>(POSTS, {
      variables: { page: 1, perPage: LATEST_COUNT },
      errorPolicy: 'all',
   });

   const posts = data?.posts.items ?? [];
   if (!loading && (error || posts.length === 0)) return null;

   const now = Date.now();

   return (
      <section id="writing" className="latest_writing">
         <h5>From my blog</h5>
         <h2>Latest Writing</h2>

         <div className="container latest_writing_container">
            <ul className="latest_writing_grid">
               {loading && posts.length === 0
                  ? Array.from({ length: LATEST_COUNT }, (_, i) => (
                       <li key={i} className="latest_card latest_card--skeleton" aria-hidden="true">
                          <div className="latest_card_cover" />
                          <div className="latest_skeleton_line" />
                          <div className="latest_skeleton_line latest_skeleton_line--short" />
                       </li>
                    ))
                  : posts.map((post) => {
                       const date = post.publishedAt ?? post.createdAt;
                       const isNew = now - new Date(date).getTime() < NEW_FOR_MS;
                       const summary = post.excerpt || stripMarkdown(post.content);
                       return (
                          <li key={post.id} className="latest_card_stage">
                             <GlassTilt maxTilt={5} scale={1.02} className="latest_card">
                                <a
                                   href={`/blog/${post.slug}`}
                                   target="_blank"
                                   rel="noreferrer"
                                   className="latest_card_link"
                                >
                                   <div className="latest_card_cover">
                                      {post.thumbnailUrl ? (
                                         <CoverImage src={post.thumbnailUrl} />
                                      ) : (
                                         // No image: the opening words stand in for a cover.
                                         <p className="latest_card_cover_text">{stripMarkdown(post.content)}</p>
                                      )}
                                   </div>
                                   {isNew && <span className="latest_card_new">New</span>}
                                   {post.group && <span className="blog_card_group">{post.group.name}</span>}
                                   <h3 className="latest_card_title">{post.title}</h3>
                                   {summary && <p className="latest_card_excerpt">{summary}</p>}
                                   {post.tags[0] && (
                                      <div className="latest_card_meta">
                                         <span className="latest_card_tag" title={post.tags[0]}>
                                            #{truncateText(post.tags[0])}
                                         </span>
                                      </div>
                                   )}
                                </a>
                                <div className="card_actions">
                                   <time className="card_actions_date" dateTime={date}>
                                      {formatDate(date)}
                                   </time>
                                   <CardEngagement
                                      reactionCount={post.reactionCount}
                                      commentCount={post.commentCount}
                                      topReactions={post.topReactions}
                                   />
                                   <div className="card_actions_right">
                                      {post.platform && (
                                         <PlatformBadge platform={post.platform} url={post.sourceUrl} />
                                      )}
                                      <CardShareButton title={post.title} slug={post.slug} />
                                   </div>
                                </div>
                             </GlassTilt>
                          </li>
                       );
                    })}
            </ul>

            {/* Opens in a new tab like the dock's Blog link, so the visitor
                keeps their place on the portfolio. */}
            <div className="latest_writing_more">
               <a href="/blog" target="_blank" rel="noreferrer" className="btn btn-primary">
                  View all posts <AiOutlineArrowRight aria-hidden />
               </a>
            </div>
         </div>
      </section>
   );
};

export default LatestWriting;
