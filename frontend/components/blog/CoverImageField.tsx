'use client';

import { useRef, useState } from 'react';
import { AiOutlineCloudUpload, AiOutlineDelete, AiOutlineSwap, AiOutlineLink } from 'react-icons/ai';
import { uploadImage, validateImageFile } from '@/lib/uploadImage';

interface CoverImageFieldProps {
   value: string; // current cover URL, '' when there is none
   onChange: (url: string) => void;
   disabled?: boolean;
}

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
const CoverImageField = ({ value, onChange, disabled = false }: CoverImageFieldProps) => {
   const fileInputRef = useRef<HTMLInputElement>(null);
   const [uploading, setUploading] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [dragOver, setDragOver] = useState(false);
   const [linkOpen, setLinkOpen] = useState(false);
   const [linkDraft, setLinkDraft] = useState('');
   const busy = disabled || uploading;

   const handleFile = async (file: File | undefined) => {
      if (!file) return;
      const invalid = validateImageFile(file);
      if (invalid) {
         setError(invalid);
         return;
      }
      setError(null);
      setUploading(true);
      try {
         onChange(await uploadImage(file));
         setLinkOpen(false);
      } catch (err) {
         setError(err instanceof Error ? err.message : 'Upload failed. Try again.');
      } finally {
         setUploading(false);
      }
   };

   const openPicker = () => fileInputRef.current?.click();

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
            accept="image/*"
            hidden
            onChange={(e) => {
               handleFile(e.target.files?.[0]);
               e.target.value = ''; // reset so picking the same file twice still fires onChange
            }}
         />

         {value ? (
            <div className={`cover_field_preview ${dragOver ? 'is-drag' : ''}`} {...dropProps}>
               <img src={value} alt="Cover preview" />
               {uploading && <span className="cover_field_overlay" role="status">Uploading…</span>}
               <div className="cover_field_actions">
                  <button type="button" className="cover_field_btn" onClick={openPicker} disabled={busy}>
                     <AiOutlineSwap aria-hidden /> Replace
                  </button>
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
                  {uploading ? 'Uploading your cover…' : 'Add a cover image'}
               </p>
               <p className="cover_field_hint">Drag an image here, or</p>
               <button type="button" className="btn cover_field_upload" onClick={openPicker} disabled={busy}>
                  {uploading ? 'Uploading…' : 'Upload from your computer'}
               </button>
               <p className="cover_field_hint">Any image up to 5MB</p>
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

         {error && (
            <p className="cover_field_error" role="alert">
               {error}
            </p>
         )}
      </div>
   );
};

export default CoverImageField;
