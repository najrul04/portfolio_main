'use client';

interface PostVideoProps {
   // Public URL of the video (the #video marker is stripped before playback).
   src: string;
   // Optional thumbnail shown on top of the video until it plays.
   poster?: string;
   title?: string;
}

// A video embedded in a post as ![Title](url#video "thumbnail-url").
// WHY the markdown image title slot for the thumbnail: it is standard markdown
// syntax, so the post body stays plain text and old posts need no migration.
const PostVideo = ({ src, poster, title }: PostVideoProps) => {
   const url = src.replace(/#video$/, '');
   return (
      <figure className="post_video">
         <video
            className="post_video_player"
            src={url}
            poster={poster || undefined}
            controls
            playsInline
            // WHY: with a thumbnail nothing needs downloading until the reader
            // presses play. Without one, fetch just enough to show the first frame.
            preload={poster ? 'none' : 'metadata'}
            aria-label={title || 'Video'}
         >
            <a href={url}>Download the video</a>
         </video>
      </figure>
   );
};

export default PostVideo;
