'use client';

import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ComponentPropsWithoutRef } from 'react';
import PdfCarousel from './PdfCarousel';
import PostVideo from './PostVideo';
import CoverImage from './CoverImage';

// An uploaded PDF is embedded as ![Title](url#pdf) and shown as a carousel.
const isPdf = (src: unknown): src is string => typeof src === 'string' && src.endsWith('#pdf');
// A video is embedded as ![Title](url#video "thumbnail-url").
const isVideo = (src: unknown): src is string => typeof src === 'string' && src.endsWith('#video');
// Embeds that render as a block element and so can't live inside a <p>.
const isBlockEmbed = (src: unknown): boolean => isPdf(src) || isVideo(src);

interface HastNode {
   type?: string;
   tagName?: string;
   value?: string;
   properties?: { src?: unknown };
   children?: HastNode[];
}

interface PostPreviewProps {
   content: string;
}

// Default-exported so React.lazy() can code-split the markdown libs
// into a separate chunk (only loaded when the user toggles preview).
//
// remark-gfm enables GitHub-flavored extras: tables, strikethrough,
// task lists, autolinks. Doubles the value of writing markdown vs vanilla CommonMark.
const PostPreview = ({ content }: PostPreviewProps) => (
   <article className="post_preview">
      <ReactMarkdown
         remarkPlugins={[remarkGfm]}
         // Constrain images so a giant pasted-by-URL hero doesn't blow out the layout.
         components={{
            img: ({ node, ...props }: ComponentPropsWithoutRef<'img'> & { node?: unknown }) =>
               isPdf(props.src) ? (
                  <PdfCarousel src={props.src} title={props.alt} />
               ) : isVideo(props.src) ? (
                  <PostVideo src={props.src} poster={props.title} title={props.alt} />
               ) : (
                  // Shimmer + spinner while it loads; the text around it shows right away.
                  <CoverImage
                     src={typeof props.src === 'string' ? props.src : ''}
                     alt={props.alt}
                     className="post_preview_img_wrap"
                     imgClassName="post_preview_img"
                  />
               ),
            // Markdown wraps a lone image in <p>; a carousel or video figure
            // can't sit inside <p>, so an embed-only paragraph renders as a <div>.
            p: ({ node, ...props }: ComponentPropsWithoutRef<'p'> & { node?: HastNode }) => {
               const kids = (node?.children ?? []).filter(
                  (c) => !(c.type === 'text' && !c.value?.trim()),
               );
               const onlyEmbed =
                  kids.length === 1 && kids[0].tagName === 'img' && isBlockEmbed(kids[0].properties?.src);
               return onlyEmbed ? <div {...props} /> : <p {...props} />;
            },
            // Open external links in a new tab — better UX, prevents losing the editor.
            a: ({ node, ...props }: ComponentPropsWithoutRef<'a'> & { node?: unknown }) => {
               const isExternal = props.href?.startsWith('http');
               return (
                  <a
                     {...props}
                     target={isExternal ? '_blank' : undefined}
                     rel={isExternal ? 'noopener noreferrer' : undefined}
                  />
               );
            },
         }}
      >
         {content}
      </ReactMarkdown>
   </article>
);

export default PostPreview;
