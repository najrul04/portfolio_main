'use client';

import { useQuery } from '@apollo/client';
import { AiOutlineComment, AiOutlineLike } from 'react-icons/ai';
import { GlassTilt } from '@/components/ui';
import { POSTS } from '@/lib/graphql/queries';
import { stripMarkdown } from '@/lib/blogText';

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
   publishedAt: string | null;
   createdAt: string;
   reactionCount: number;
   commentCount: number;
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
         <h5>Notes from the build</h5>
         <h2>Latest Writing</h2>

         <div className="container latest_writing_container">
            <div className="latest_writing_head">
               <p>What I&apos;m learning and building, written down as I go.</p>
               {/* Opens in a new tab like the dock's Blog link, so the visitor
                   keeps their place on the portfolio. */}
               <a href="/blog" target="_blank" rel="noreferrer" className="latest_writing_all">
                  View all posts &rarr;
               </a>
            </div>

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
                                         <img src={post.thumbnailUrl} alt="" loading="lazy" />
                                      ) : (
                                         // No image: the opening words stand in for a cover.
                                         <p className="latest_card_cover_text">{stripMarkdown(post.content)}</p>
                                      )}
                                   </div>
                                   {isNew && <span className="latest_card_new">New</span>}
                                   <h3 className="latest_card_title">{post.title}</h3>
                                   {summary && <p className="latest_card_excerpt">{summary}</p>}
                                   <div className="latest_card_meta">
                                      <time dateTime={date}>{formatDate(date)}</time>
                                      {/* Counts only once there is something to count. */}
                                      {post.reactionCount > 0 && (
                                         <span title={`${post.reactionCount} reactions`}>
                                            <AiOutlineLike aria-hidden /> {post.reactionCount}
                                         </span>
                                      )}
                                      {post.commentCount > 0 && (
                                         <span title={`${post.commentCount} comments`}>
                                            <AiOutlineComment aria-hidden /> {post.commentCount}
                                         </span>
                                      )}
                                      {post.tags[0] && <span className="latest_card_tag">#{post.tags[0]}</span>}
                                   </div>
                                </a>
                             </GlassTilt>
                          </li>
                       );
                    })}
            </ul>
         </div>
      </section>
   );
};

export default LatestWriting;
