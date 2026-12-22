'use client';

import { useEffect, useRef, useState } from 'react';
import {
   AiOutlineCloudUpload,
   AiOutlineDelete,
   AiOutlineSwap,
   AiOutlineLink,
   AiOutlinePicture,
   AiOutlineVideoCamera,
} from 'react-icons/ai';
import { uploadImage, validateImageFile, validateVideoFile } from '@/lib/uploadImage';
import { useVideoCompression } from '@/lib/useVideoCompression';

interface CoverImageFieldProps {
   value: string; // current cover URL, '' when there is none
   onChange: (url: string) => void;
   // Optional cover video. When set, the cover image above is its thumbnail
   // (shown on top of the video until it plays, and on blog cards / link previews).
   // Leave onVideoChange out to keep this an image-only field.
   video?: string;
   onVideoChange?: (url: string) => void;
   disabled?: boolean;
   // Told when an upload starts and ends, so the form can block saving meanwhile.
   onBusyChange?: (busy: boolean) => void;
}

const VIDEO_ACCEPT = 'video/mp4,video/webm,video/quicktime';

type UploadTarget = 'cover' | 'thumbnail';

// Accept only http(s) links for the paste option. WHY: the published page puts
// this straight into <img src>, so a typo like "www.site.com/a.jpg" would
// otherwise save a broken cover without any hint.
const isHttpUrl = (raw: string): boolean => {
   try {
      const url = new URL(raw);
      return url.protocol === 'http:' || url.protocol === 'https:';
   } catch {
      return false;
   }
};

// Cover picker for the post editor: upload from the computer (button or drag
// and drop) through the same backend endpoint as inline images, with pasting a
// link kept as a secondary option. Shows the chosen cover wide, like the post.
const CoverImageField = ({
   value,
   onChange,
   video = '',
   onVideoChange,
   disabled = false,
   onBusyChange,
}: CoverImageFieldProps) => {
   const fileInputRef = useRef<HTMLInputElement>(null);
   const thumbInputRef = useRef<HTMLInputElement>(null);
   const allowVideo = !!onVideoChange;
   const [uploading, setUploading] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [dragOver, setDragOver] = useState(false);
   const [linkOpen, setLinkOpen] = useState(false);
   const [linkDraft, setLinkDraft] = useState('');
   const { percent, fitVideo, cancel: cancelCompression } = useVideoCompression();
   const busy = disabled || uploading;
   const uploadLabel = percent === null ? 'Uploading…' : `Compressing video… ${percent}%`;

   useEffect(() => {
      onBusyChange?.(uploading);
   }, [uploading, onBusyChange]);

   // target 'cover': a video becomes the cover video, an image the cover image.
   // target 'thumbnail': images only (the picture shown over the video).
   const handleFile = async (file: File | undefined, target: UploadTarget = 'cover') => {
      if (!file) return;
      const isVideoFile = allowVideo && target === 'cover' && file.type.startsWith('video/');
      const invalid = isVideoFile ? validateVideoFile(file) : validateImageFile(file);
      if (invalid) {
         setError(invalid);
         return;
      }
      setError(null);
      setUploading(true);
      try {
         const ready = isVideoFile ? await fitVideo(file) : file;
         if (!ready) return; // cancelled while compressing
         const url = await uploadImage(ready);
         if (isVideoFile) onVideoChange?.(url);
         else onChange(url);
         setLinkOpen(false);
      } catch (err) {
         setError(err instanceof Error ? err.message : 'Upload failed. Try again.');
      } finally {
         setUploading(false);
      }
   };

   const openPicker = () => fileInputRef.current?.click();
   const openThumbPicker = () => thumbInputRef.current?.click();

   const applyLink = () => {
      const url = linkDraft.trim();
      if (!isHttpUrl(url)) {
         setError('That link does not look right. It should start with https://');
         return;
      }
      setError(null);
      onChange(url);
      setLinkDraft('');
      setLinkOpen(false);
   };

   // Drag handlers shared by the empty drop zone and the filled preview, so
   // dropping a new file on an existing cover replaces it.
   const dropProps = {
      onDragOver: (e: React.DragEvent) => {
         // Always preventDefault (required, or the browser never fires drop).
         // WHY even when busy: otherwise a second file dropped mid-upload gets
         // the browser default and opens the image in place of /admin.
         e.preventDefault();
         if (busy) {
            e.dataTransfer.dropEffect = 'none';
            return;
         }
         setDragOver(true);
      },
      onDragLeave: () => setDragOver(false),
      onDrop: (e: React.DragEvent) => {
         e.preventDefault();
         setDragOver(false);
         if (busy) return;
         handleFile(e.dataTransfer.files?.[0]);
      },
   };

   return (
      <div className="cover_field">
         <input
            ref={fileInputRef}
            type="file"
            accept={allowVideo ? `image/*,${VIDEO_ACCEPT}` : 'image/*'}
            hidden
            onChange={(e) => {
               handleFile(e.target.files?.[0]);
               e.target.value = ''; // reset so picking the same file twice still fires onChange
            }}
         />
         <input
            ref={thumbInputRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
               handleFile(e.target.files?.[0], 'thumbnail');
               e.target.value = '';
            }}
         />

         {video ? (
            <div className={`cover_field_preview ${dragOver ? 'is-drag' : ''}`} {...dropProps}>
               <video
                  className="cover_field_video"
                  src={video}
                  poster={value || undefined}
                  controls
                  playsInline
                  preload="metadata"
               />
               {uploading && <span className="cover_field_overlay">{uploadLabel}</span>}
               <div className="cover_field_actions">
                  <button type="button" className="cover_field_btn" onClick={openThumbPicker} disabled={busy}>
                     <AiOutlinePicture aria-hidden /> {value ? 'Change thumbnail' : 'Add thumbnail'}
                  </button>
                  {value && (
                     <button
                        type="button"
                        className="cover_field_btn"
                        onClick={() => {
                           setError(null);
                           onChange('');
                        }}
                        disabled={busy}
                     >
                        <AiOutlineDelete aria-hidden /> Remove thumbnail
                     </button>
                  )}
                  <button
                     type="button"
                     className="cover_field_btn"
                     onClick={() => {
                        setError(null);
                        onVideoChange?.('');
                     }}
                     disabled={busy}
                  >
                     <AiOutlineDelete aria-hidden /> Remove video
                  </button>
               </div>
               {!value && (
                  <p className="cover_field_hint cover_field_video_hint">
                     Optional: add a thumbnail. It shows on top of the video until it plays, and on blog cards.
                  </p>
               )}
            </div>
         ) : value ? (
            <div className={`cover_field_preview ${dragOver ? 'is-drag' : ''}`} {...dropProps}>
               <img src={value} alt="Cover preview" />
               {uploading && <span className="cover_field_overlay">{uploadLabel}</span>}
               <div className="cover_field_actions">
                  <button type="button" className="cover_field_btn" onClick={openPicker} disabled={busy}>
                     <AiOutlineSwap aria-hidden /> Replace
                  </button>
                  {allowVideo && (
                     // The current image stays as the new video's thumbnail.
                     <button type="button" className="cover_field_btn" onClick={openPicker} disabled={busy}>
                        <AiOutlineVideoCamera aria-hidden /> Add video
                     </button>
                  )}
                  <button
                     type="button"
                     className="cover_field_btn"
                     onClick={() => {
                        setError(null);
                        onChange('');
                     }}
                     disabled={busy}
                  >
                     <AiOutlineDelete aria-hidden /> Remove
                  </button>
               </div>
            </div>
         ) : (
            <div className={`cover_field_drop ${dragOver ? 'is-drag' : ''}`} {...dropProps}>
               <AiOutlineCloudUpload className="cover_field_icon" aria-hidden />
               <p className="cover_field_title">
                  {uploading ? uploadLabel : allowVideo ? 'Add media' : 'Add a cover image'}
               </p>
               <p className="cover_field_hint">
                  {allowVideo ? 'Drag an image or video here, or' : 'Drag an image here, or'}
               </p>
               <button type="button" className="btn cover_field_upload" onClick={openPicker} disabled={busy}>
                  {uploading ? 'Please wait…' : 'Upload from your computer'}
               </button>
               <p className="cover_field_hint">
                  {allowVideo
                     ? 'An image up to 5MB, or a video (MP4, WebM, MOV). Videos over 50MB are compressed to fit.'
                     : 'Any image up to 5MB'}
               </p>
               {!linkOpen && (
                  <button
                     type="button"
                     className="cover_field_link_toggle"
                     onClick={() => setLinkOpen(true)}
                     disabled={busy}
                  >
                     <AiOutlineLink aria-hidden /> or paste an image link
                  </button>
               )}
            </div>
         )}

         {linkOpen && !value && (
            <div className="cover_field_link">
               <input
                  type="url"
                  value={linkDraft}
                  onChange={(e) => setLinkDraft(e.target.value)}
                  onKeyDown={(e) => {
                     // Enter would submit the whole post form; apply the link instead.
                     if (e.key === 'Enter') {
                        e.preventDefault();
                        applyLink();
                     }
                  }}
                  placeholder="https://example.com/cover.jpg"
                  aria-label="Cover image link"
                  disabled={busy}
                  autoFocus
               />
               <button type="button" className="btn" onClick={applyLink} disabled={busy || !linkDraft.trim()}>
                  Use link
               </button>
               <button
                  type="button"
                  className="cover_field_link_toggle"
                  onClick={() => {
                     setLinkOpen(false);
                     setError(null);
                  }}
               >
                  Cancel
               </button>
            </div>
         )}

         {percent !== null && (
            <div className="cover_field_compress">
               <progress className="compress_progress" value={percent} max={100} aria-label="Compressing video" />
               <p className="cover_field_hint">
                  Over 50MB, so it is being made smaller. Keep this tab open.
               </p>
               <button type="button" className="cover_field_link_toggle" onClick={cancelCompression}>
                  Cancel
               </button>
            </div>
         )}

         {error && (
            <p className="cover_field_error" role="alert">
               {error}
            </p>
         )}
      </div>
   );
};

export default CoverImageField;
