'use client';

import { useRef, useState, useCallback, lazy, Suspense, type ReactNode, type RefObject } from 'react';
import {
   AiOutlineBold,
   AiOutlineItalic,
   AiOutlineLink,
   AiOutlinePicture,
   AiOutlineUnorderedList,
   AiOutlineOrderedList,
   AiOutlineCode,
   AiOutlineFilePdf,
   AiOutlineVideoCamera,
} from 'react-icons/ai';
import { BiHeading } from 'react-icons/bi';
import { RiDoubleQuotesL } from 'react-icons/ri';
import { uploadImage, validateImageFile, validatePdfFile, validateVideoFile } from '@/lib/uploadImage';
import { useVideoCompression } from '@/lib/useVideoCompression';
import { useAutoGrow } from '@/lib/useAutoGrow';
import { makePdfThumbnail } from '@/lib/pdfThumbnail';
import { useDialog } from '@/components/ui/DialogProvider';

// Preview is loaded lazily so react-markdown + remark-gfm (~55kb gzipped)
// only ship to users who actually toggle preview. The /blog list and the
// editor's "Write" tab stay fast for everyone else.
const PostPreview = lazy(() => import('./PostPreview'));

interface EditResult {
   newValue: string;
   newSelectionStart: number;
   newSelectionEnd: number;
}

interface ImageDialogState {
   url: string;
   alt: string;
}

interface VideoDialogState {
   url: string;
   // Optional thumbnail shown over the video until it plays.
   poster: string;
   title: string;
}

// Which part of the video dialog is uploading, so each button shows its own status.
type VideoUploadTarget = 'video' | 'poster' | null;

interface MarkdownEditorProps {
   value: string;
   onChange: (value: string) => void;
   placeholder?: string;
   minRows?: number;
   // 'classic' = boxed editor with Write/Preview tabs (original look).
   // 'writing' = distraction-free page: sticky toolbar, then `header` (cover,
   // title, subtitle) and an auto-growing borderless body styled like the article.
   variant?: 'classic' | 'writing';
   header?: ReactNode;
   // Writing variant only: true while the parent shows its own preview, so the
   // auto-grow re-measures when the (hidden) textarea becomes visible again.
   paused?: boolean;
   disabled?: boolean;
   // Accessible name for the body textarea (it has no visible label in writing mode).
   textareaLabel?: string;
   // Lets the parent focus the body (e.g. Enter in the subtitle jumps to it).
   textareaRef?: RefObject<HTMLTextAreaElement | null>;
}

// Wraps the user's selection (or the cursor position) with `before` and `after`.
// Returns a new value + the selection range to restore after React re-renders.
const wrapSelection = (
   textarea: HTMLTextAreaElement,
   before: string,
   after: string = before,
   placeholder = ''
): EditResult => {
   const { selectionStart: start, selectionEnd: end, value } = textarea;
   const selected = value.slice(start, end) || placeholder;
   const newValue = value.slice(0, start) + before + selected + after + value.slice(end);
   const newSelectionStart = start + before.length;
   const newSelectionEnd = newSelectionStart + selected.length;
   return { newValue, newSelectionStart, newSelectionEnd };
};

// Inserts text at the start of every line in the selection (for lists, blockquotes).
// If nothing is selected, prefixes the current line.
const prefixLines = (textarea: HTMLTextAreaElement, prefix: string): EditResult => {
   const { selectionStart, selectionEnd, value } = textarea;
   const lineStart = value.lastIndexOf('\n', selectionStart - 1) + 1;
   const lineEnd = value.indexOf('\n', selectionEnd);
   const sliceEnd = lineEnd === -1 ? value.length : lineEnd;
   const block = value.slice(lineStart, sliceEnd);
   const prefixed = block
      .split('\n')
      .map((line, i) => {
         // Numbered lists: increment per line so "1. ", "2. ", ... not all "1. ".
         if (prefix === '1. ') return `${i + 1}. ${line}`;
         return prefix + line;
      })
      .join('\n');
   const newValue = value.slice(0, lineStart) + prefixed + value.slice(sliceEnd);
   const newSelectionStart = lineStart;
   const newSelectionEnd = lineStart + prefixed.length;
   return { newValue, newSelectionStart, newSelectionEnd };
};

const MarkdownEditor = ({
   value,
   onChange,
   placeholder,
   minRows = 14,
   variant = 'classic',
   header,
   paused = false,
   disabled = false,
   textareaLabel,
   textareaRef: externalTextareaRef,
}: MarkdownEditorProps) => {
   const { notify } = useDialog();
   const internalTextareaRef = useRef<HTMLTextAreaElement>(null);
   const textareaRef = externalTextareaRef ?? internalTextareaRef;
   const isWriting = variant === 'writing';
   useAutoGrow(textareaRef, value, isWriting && !paused);
   const fileInputRef = useRef<HTMLInputElement>(null);
   const pdfInputRef = useRef<HTMLInputElement>(null);
   const videoInputRef = useRef<HTMLInputElement>(null);
   const posterInputRef = useRef<HTMLInputElement>(null);
   const [videoDialog, setVideoDialog] = useState<VideoDialogState | null>(null);
   const [videoUploading, setVideoUploading] = useState<VideoUploadTarget>(null);
   const { percent: compressPercent, fitVideo, cancel: cancelCompression } = useVideoCompression();
   const [tab, setTab] = useState<'write' | 'preview'>('write');
   const [imageDialog, setImageDialog] = useState<ImageDialogState | null>(null);
   const [uploading, setUploading] = useState(false);

   // After mutating the textarea content via setState, we need to restore
   // the selection on the next paint — otherwise the cursor jumps to end.
   const applyEdit = useCallback(
      ({ newValue, newSelectionStart, newSelectionEnd }: EditResult) => {
         onChange(newValue);
         // requestAnimationFrame lets React commit the new value first.
         requestAnimationFrame(() => {
            const ta = textareaRef.current;
            if (!ta) return;
            ta.focus();
            ta.setSelectionRange(newSelectionStart, newSelectionEnd);
         });
      },
      [onChange]
   );

   const command = (cmd: string) => () => {
      const ta = textareaRef.current;
      if (!ta) return;

      switch (cmd) {
         case 'bold':
            return applyEdit(wrapSelection(ta, '**', '**', 'bold text'));
         case 'italic':
            return applyEdit(wrapSelection(ta, '*', '*', 'italic text'));
         case 'code':
            return applyEdit(wrapSelection(ta, '`', '`', 'code'));
         case 'codeblock':
            return applyEdit(wrapSelection(ta, '\n```\n', '\n```\n', 'code block'));
         case 'h1':
            return applyEdit(prefixLines(ta, '# '));
         case 'h2':
            return applyEdit(prefixLines(ta, '## '));
         case 'h3':
            return applyEdit(prefixLines(ta, '### '));
         case 'ul':
            return applyEdit(prefixLines(ta, '- '));
         case 'ol':
            return applyEdit(prefixLines(ta, '1. '));
         case 'quote':
            return applyEdit(prefixLines(ta, '> '));
         case 'link': {
            const url = window.prompt('Link URL', 'https://');
            if (!url) return;
            return applyEdit(wrapSelection(ta, '[', `](${url})`, 'link text'));
         }
         default:
            return;
      }
   };

   // block = put it on its own paragraph (a PDF carousel can't sit inside text).
   const insertImageMarkdown = (url: string, alt = '', block = false) => {
      const ta = textareaRef.current;
      if (!ta) return;
      const md = block ? `\n\n![${alt}](${url})\n\n` : `![${alt}](${url})`;
      const { selectionStart: start, value } = ta;
      const newValue = value.slice(0, start) + md + value.slice(start);
      applyEdit({
         newValue,
         newSelectionStart: start + md.length,
         newSelectionEnd: start + md.length,
      });
   };

   const handleFile = async (file: File | undefined) => {
      if (!file) return;
      const invalid = validateImageFile(file);
      if (invalid) {
         void notify({ title: "That file can't be used", message: invalid });
         return;
      }

      setUploading(true);
      try {
         const url = await uploadImage(file);
         insertImageMarkdown(url, file.name.replace(/\.[^.]+$/, ''));
      } catch (err) {
         void notify({ title: 'Upload failed', message: err instanceof Error ? err.message : 'Try again.' });
      } finally {
         setUploading(false);
      }
   };

   // A PDF uploads like an image and is embedded as ![Title](url#pdf "thumb");
   // the post renders that as a LinkedIn-style slide carousel (PdfCarousel),
   // and "thumb" (page 1 as an image) is what post cards show.
   const handlePdf = async (file: File | undefined) => {
      if (!file) return;
      const invalid = validatePdfFile(file);
      if (invalid) {
         void notify({ title: "That file can't be used", message: invalid });
         return;
      }

      setUploading(true);
      try {
         const name = file.name.replace(/\.pdf$/i, '');
         const url = await uploadImage(file);
         // Rendered from the local file, so no second download. Null on failure:
         // the PDF still goes in, and saving the post retries the thumbnail.
         const thumb = await makePdfThumbnail(file, name);
         insertImageMarkdown(thumb ? `${url}#pdf "${thumb}"` : `${url}#pdf`, name, true);
      } catch (err) {
         void notify({ title: 'Upload failed', message: err instanceof Error ? err.message : 'Try again.' });
      } finally {
         setUploading(false);
      }
   };

   // Video and thumbnail upload inside the dialog and fill its URL fields, so the
   // admin can still change the title or thumbnail before inserting.
   const handleVideoDialogFile = async (target: 'video' | 'poster', file: File | undefined) => {
      if (!file || !videoDialog) return;
      const invalid = target === 'video' ? validateVideoFile(file) : validateImageFile(file);
      if (invalid) {
         void notify({ title: "That file can't be used", message: invalid });
         return;
      }

      setVideoUploading(target);
      try {
         const ready = target === 'video' ? await fitVideo(file) : file;
         if (!ready) return; // cancelled while compressing
         const url = await uploadImage(ready);
         // Functional update: the dialog may have been edited while uploading.
         setVideoDialog((prev) => {
            if (!prev) return prev;
            if (target === 'poster') return { ...prev, poster: url };
            return { ...prev, url, title: prev.title || file.name.replace(/\.[^.]+$/, '') };
         });
      } catch (err) {
         void notify({ title: 'Upload failed', message: err instanceof Error ? err.message : 'Try again.' });
      } finally {
         setVideoUploading(null);
      }
   };

   // Embedded as ![Title](url#video "thumbnail-url"); PostPreview renders it
   // as a <video> with the thumbnail as its poster.
   const submitVideoDialog = (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      // Same reason as the image dialog: don't submit the surrounding post form.
      e.stopPropagation();
      if (!videoDialog?.url) return;
      const url = videoDialog.url.trim().replace(/#.*$/, '');
      // Brackets and quotes would break the markdown syntax around them.
      const title = videoDialog.title.replace(/[[\]]/g, '');
      const poster = videoDialog.poster.trim().replace(/"/g, '%22');
      insertImageMarkdown(poster ? `${url}#video "${poster}"` : `${url}#video`, title, true);
      setVideoDialog(null);
   };

   const submitImageDialog = (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      // This dialog renders inside PostForm's <form>, and React synthetic submit
      // events bubble through the component tree. Without this, pressing Insert
      // would also submit (and save) the whole post.
      e.stopPropagation();
      if (!imageDialog?.url) return;
      insertImageMarkdown(imageDialog.url, imageDialog.alt || '');
      setImageDialog(null);
   };

   // Cmd/Ctrl + B / I — common shortcuts everyone reaches for instinctively.
   const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === 'b') {
         e.preventDefault();
         command('bold')();
      } else if (key === 'i') {
         e.preventDefault();
         command('italic')();
      }
   };

   const toolbar = (
      <div
         className={`md_toolbar ${isWriting ? 'md_toolbar--sticky' : ''}`}
         role="toolbar"
         aria-label="Formatting"
      >
         <button type="button" title="Heading 1" aria-label="Heading 1" onClick={command('h1')} disabled={disabled}>
            <BiHeading /><sub>1</sub>
         </button>
         <button type="button" title="Heading 2" aria-label="Heading 2" onClick={command('h2')} disabled={disabled}>
            <BiHeading /><sub>2</sub>
         </button>
         <button type="button" title="Heading 3" aria-label="Heading 3" onClick={command('h3')} disabled={disabled}>
            <BiHeading /><sub>3</sub>
         </button>
         <span className="md_toolbar_sep" />
         <button type="button" title="Bold (Ctrl/⌘ B)" aria-label="Bold" onClick={command('bold')} disabled={disabled}>
            <AiOutlineBold />
         </button>
         <button type="button" title="Italic (Ctrl/⌘ I)" aria-label="Italic" onClick={command('italic')} disabled={disabled}>
            <AiOutlineItalic />
         </button>
         <button type="button" title="Inline code" aria-label="Inline code" onClick={command('code')} disabled={disabled}>
            <AiOutlineCode />
         </button>
         <span className="md_toolbar_sep" />
         <button type="button" title="Bulleted list" aria-label="Bulleted list" onClick={command('ul')} disabled={disabled}>
            <AiOutlineUnorderedList />
         </button>
         <button type="button" title="Numbered list" aria-label="Numbered list" onClick={command('ol')} disabled={disabled}>
            <AiOutlineOrderedList />
         </button>
         <button type="button" title="Quote" aria-label="Quote" onClick={command('quote')} disabled={disabled}>
            <RiDoubleQuotesL />
         </button>
         <span className="md_toolbar_sep" />
         <button type="button" title="Link" aria-label="Link" onClick={command('link')} disabled={disabled}>
            <AiOutlineLink />
         </button>
         <button
            type="button"
            title="Image"
            aria-label="Insert image"
            onClick={() => setImageDialog({ url: '', alt: '' })}
            disabled={disabled || uploading}
         >
            <AiOutlinePicture />
         </button>
         <button
            type="button"
            title="PDF document (shown as slides)"
            aria-label="Insert PDF document"
            onClick={() => pdfInputRef.current?.click()}
            disabled={disabled || uploading}
         >
            <AiOutlineFilePdf />
         </button>
         <button
            type="button"
            title="Video (with optional thumbnail)"
            aria-label="Insert video"
            onClick={() => setVideoDialog({ url: '', poster: '', title: '' })}
            disabled={disabled || uploading}
         >
            <AiOutlineVideoCamera />
         </button>
         <input
            ref={pdfInputRef}
            type="file"
            accept="application/pdf"
            style={{ display: 'none' }}
            onChange={(e) => {
               handlePdf(e.target.files?.[0]);
               e.target.value = ''; // picking the same file twice still fires onChange
            }}
         />
         {uploading && (
            <span className="md_toolbar_status" role="status">
               Uploading…
            </span>
         )}
      </div>
   );

   const textarea = (
      <textarea
         ref={textareaRef}
         className={isWriting ? 'md_textarea md_textarea--writing' : 'md_textarea'}
         value={value}
         onChange={(e) => onChange(e.target.value)}
         onKeyDown={handleKeyDown}
         // Writing mode starts small and grows with the text (useAutoGrow).
         rows={isWriting ? 8 : minRows}
         placeholder={placeholder}
         aria-label={textareaLabel}
         disabled={disabled}
      />
   );

   return (
      <div className={isWriting ? 'md_editor md_editor--writing' : 'md_editor'}>
         {isWriting ? (
            <>
               {toolbar}
               <div className="md_writing_sheet">
                  {header}
                  {textarea}
               </div>
            </>
         ) : (
            <>
               <div className="md_editor_tabs" role="tablist">
                  <button
                     type="button"
                     role="tab"
                     aria-selected={tab === 'write'}
                     className={tab === 'write' ? 'active' : ''}
                     onClick={() => setTab('write')}
                  >
                     Write
                  </button>
                  <button
                     type="button"
                     role="tab"
                     aria-selected={tab === 'preview'}
                     className={tab === 'preview' ? 'active' : ''}
                     onClick={() => setTab('preview')}
                  >
                     Preview
                  </button>
               </div>

               {tab === 'write' && (
                  <>
                     {toolbar}
                     {textarea}
                     <p className="md_hint">
                        Markdown supported: <code>**bold**</code>, <code>*italic*</code>,
                        {' '}<code># heading</code>, <code>[link](url)</code>,
                        {' '}<code>![alt](image-url)</code>, <code>```code```</code>
                     </p>
                  </>
               )}

               {tab === 'preview' && (
                  <Suspense fallback={<div className="md_preview md_preview--loading">Loading preview…</div>}>
                     <div className="md_preview">
                        {value.trim() ? (
                           <PostPreview content={value} />
                        ) : (
                           <p className="text-light">Nothing to preview yet. Switch to Write and start typing.</p>
                        )}
                     </div>
                  </Suspense>
               )}
            </>
         )}

         {imageDialog && (
            // Inline modal — small enough that a portal/library would be overkill.
            <div className="md_modal_backdrop" onClick={() => setImageDialog(null)}>
               <form
                  className="md_modal"
                  onClick={(e) => e.stopPropagation()}
                  onSubmit={submitImageDialog}
               >
                  <h4>Insert image</h4>

                  <label className="blog_field">
                     <span>Image URL</span>
                     <input
                        type="url"
                        value={imageDialog.url}
                        onChange={(e) => setImageDialog({ ...imageDialog, url: e.target.value })}
                        placeholder="https://example.com/image.png"
                        autoFocus
                     />
                  </label>

                  <label className="blog_field">
                     <span>Alt text (optional)</span>
                     <input
                        type="text"
                        value={imageDialog.alt}
                        onChange={(e) => setImageDialog({ ...imageDialog, alt: e.target.value })}
                        placeholder="Describe the image"
                     />
                  </label>

                  <div className="md_modal_or">or</div>

                  <button
                     type="button"
                     className="btn"
                     onClick={() => fileInputRef.current?.click()}
                     disabled={uploading}
                  >
                     {uploading ? 'Uploading…' : 'Upload from this device'}
                  </button>
                  <input
                     ref={fileInputRef}
                     type="file"
                     accept="image/*"
                     style={{ display: 'none' }}
                     onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                           handleFile(file);
                           setImageDialog(null);
                           e.target.value = ''; // reset so picking the same file twice still fires onChange
                        }
                     }}
                  />

                  <div className="md_modal_actions">
                     <button type="button" className="btn" onClick={() => setImageDialog(null)}>
                        Cancel
                     </button>
                     <button type="submit" className="btn btn-primary" disabled={!imageDialog.url}>
                        Insert
                     </button>
                  </div>
               </form>
            </div>
         )}

         {videoDialog && (
            <div
               className="md_modal_backdrop"
               // Don't lose an in-flight upload by clicking outside.
               onClick={() => !videoUploading && setVideoDialog(null)}
            >
               <form
                  className="md_modal"
                  onClick={(e) => e.stopPropagation()}
                  onSubmit={submitVideoDialog}
               >
                  <h4>Insert video</h4>

                  <label className="blog_field">
                     <span>Video URL (MP4, WebM or MOV file link)</span>
                     <input
                        type="url"
                        value={videoDialog.url}
                        onChange={(e) => setVideoDialog({ ...videoDialog, url: e.target.value })}
                        placeholder="https://example.com/video.mp4"
                        autoFocus
                     />
                  </label>
                  <button
                     type="button"
                     className="btn"
                     onClick={() => videoInputRef.current?.click()}
                     disabled={videoUploading !== null}
                  >
                     {compressPercent !== null
                        ? `Compressing video… ${compressPercent}%`
                        : videoUploading === 'video'
                          ? 'Uploading video…'
                          : 'Upload video from this device'}
                  </button>
                  {compressPercent !== null && (
                     <>
                        <progress
                           className="compress_progress"
                           value={compressPercent}
                           max={100}
                           aria-label="Compressing video"
                        />
                        <p className="cover_field_hint">
                           Over 50MB, so it is being made smaller. Keep this tab open.
                        </p>
                     </>
                  )}
                  <input
                     ref={videoInputRef}
                     type="file"
                     accept="video/mp4,video/webm,video/quicktime"
                     style={{ display: 'none' }}
                     onChange={(e) => {
                        handleVideoDialogFile('video', e.target.files?.[0]);
                        e.target.value = '';
                     }}
                  />

                  <label className="blog_field">
                     <span>Thumbnail URL (optional, shown before the video plays)</span>
                     <input
                        type="url"
                        value={videoDialog.poster}
                        onChange={(e) => setVideoDialog({ ...videoDialog, poster: e.target.value })}
                        placeholder="https://example.com/thumbnail.jpg"
                     />
                  </label>
                  <button
                     type="button"
                     className="btn"
                     onClick={() => posterInputRef.current?.click()}
                     disabled={videoUploading !== null}
                  >
                     {videoUploading === 'poster' ? 'Uploading thumbnail…' : 'Upload thumbnail from this device'}
                  </button>
                  <input
                     ref={posterInputRef}
                     type="file"
                     accept="image/*"
                     style={{ display: 'none' }}
                     onChange={(e) => {
                        handleVideoDialogFile('poster', e.target.files?.[0]);
                        e.target.value = '';
                     }}
                  />
                  {videoDialog.poster && (
                     // eslint-disable-next-line @next/next/no-img-element
                     <img className="md_modal_thumb" src={videoDialog.poster} alt="Thumbnail preview" />
                  )}

                  <label className="blog_field">
                     <span>Title (optional, read by screen readers)</span>
                     <input
                        type="text"
                        value={videoDialog.title}
                        onChange={(e) => setVideoDialog({ ...videoDialog, title: e.target.value })}
                        placeholder="What the video shows"
                     />
                  </label>

                  <div className="md_modal_actions">
                     <button
                        type="button"
                        className="btn"
                        // While compressing, Cancel stops that and keeps the dialog open.
                        onClick={() => (compressPercent !== null ? cancelCompression() : setVideoDialog(null))}
                        disabled={videoUploading !== null && compressPercent === null}
                     >
                        Cancel
                     </button>
                     <button
                        type="submit"
                        className="btn btn-primary"
                        disabled={!videoDialog.url || videoUploading !== null}
                     >
                        Insert
                     </button>
                  </div>
               </form>
            </div>
         )}
      </div>
   );
};

export default MarkdownEditor;
