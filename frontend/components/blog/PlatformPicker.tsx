'use client';

/* eslint-disable @next/next/no-img-element -- local preview of the logo being uploaded */
import { useRef, useState } from 'react';
import { useMutation } from '@apollo/client';
import { AiOutlineClose, AiOutlinePlus, AiOutlineUpload } from 'react-icons/ai';
import PlatformLogo from './PlatformLogo';
import SiteLogo from './SiteLogo';
import { useDialog } from '@/components/ui/DialogProvider';
import { CREATE_PLATFORM, DELETE_PLATFORM } from '@/lib/graphql/mutations';
import { platformTone, type Platform } from '@/lib/platforms';
import { uploadImage, validateImageFile } from '@/lib/uploadImage';

interface PlatformPickerProps {
   platforms: Platform[];
   value: string; // platform id, '' = only on this blog
   onChange: (id: string) => void;
   disabled?: boolean;
}

// "Shared on" in the post editor: one logo button per platform, plus
// "+ Add platform" (name + logo) for sites added later. New platforms show up
// in the /blog filter and on cards with no code change.
const PlatformPicker = ({ platforms, value, onChange, disabled = false }: PlatformPickerProps) => {
   const { confirm } = useDialog();
   const [adding, setAdding] = useState(false);
   const [name, setName] = useState('');
   const [logoUrl, setLogoUrl] = useState<string | null>(null);
   const [uploading, setUploading] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const fileRef = useRef<HTMLInputElement>(null);

   const [createPlatform, { loading: saving }] = useMutation<{ createPlatform: Platform }>(
      CREATE_PLATFORM,
      { refetchQueries: ['Platforms'], awaitRefetchQueries: true },
   );
   const [deletePlatform] = useMutation(DELETE_PLATFORM, { refetchQueries: ['Platforms'] });

   const resetAdd = () => {
      setAdding(false);
      setName('');
      setLogoUrl(null);
      setError(null);
   };

   const handleLogo = async (file: File | undefined) => {
      if (!file) return;
      const invalid = validateImageFile(file);
      if (invalid) {
         setError(invalid);
         return;
      }
      setError(null);
      setUploading(true);
      try {
         setLogoUrl(await uploadImage(file));
      } catch (err) {
         setError(err instanceof Error ? err.message : 'Upload failed. Try again.');
      } finally {
         setUploading(false);
         if (fileRef.current) fileRef.current.value = '';
      }
   };

   const handleSave = async () => {
      if (!name.trim()) {
         setError('Give the platform a name.');
         return;
      }
      try {
         const { data } = await createPlatform({ variables: { input: { name: name.trim(), logoUrl } } });
         if (data) onChange(data.createPlatform.id); // pick the new one straight away
         resetAdd();
      } catch (err) {
         setError(err instanceof Error ? err.message : 'Could not add it. Try again.');
      }
   };

   const handleDelete = async (p: Platform) => {
      const ok = await confirm({
         title: `Remove ${p.name}?`,
         message: 'It leaves the list and the /blog filter. Posts shared there keep everything else, just not the logo.',
         confirmLabel: 'Remove',
      });
      if (!ok) return;
      if (value === p.id) onChange('');
      await deletePlatform({ variables: { id: p.id } }).catch(() => {});
   };

   return (
      <div className="platform_picker">
         <div className="platform_picker_list" role="radiogroup" aria-label="Shared on">
            <button
               type="button"
               role="radio"
               aria-checked={value === ''}
               className={`platform_chip ${value === '' ? 'is-active' : ''}`}
               onClick={() => onChange('')}
               disabled={disabled}
            >
               <SiteLogo />
               Only here
            </button>
            {platforms.map((p) => (
               <span key={p.id} className="platform_chip_wrap">
                  <button
                     type="button"
                     role="radio"
                     aria-checked={value === p.id}
                     className={`platform_chip platform_chip--${platformTone(p)} ${value === p.id ? 'is-active' : ''}`}
                     onClick={() => onChange(p.id)}
                     disabled={disabled}
                  >
                     <PlatformLogo platform={p} />
                     {p.name}
                  </button>
                  <button
                     type="button"
                     className="platform_chip_remove"
                     onClick={() => handleDelete(p)}
                     disabled={disabled}
                     title={`Remove ${p.name} from the list`}
                     aria-label={`Remove ${p.name} from the list`}
                  >
                     <AiOutlineClose />
                  </button>
               </span>
            ))}
            {!adding && (
               <button
                  type="button"
                  className="platform_chip platform_chip--add"
                  onClick={() => setAdding(true)}
                  disabled={disabled}
               >
                  <AiOutlinePlus aria-hidden /> Add platform
               </button>
            )}
         </div>

         {adding && (
            <div className="platform_add">
               <div className="platform_add_row">
                  <button
                     type="button"
                     className="platform_add_logo"
                     onClick={() => fileRef.current?.click()}
                     disabled={uploading || saving}
                     title="Upload a logo (optional)"
                     aria-label="Upload a logo"
                  >
                     {logoUrl ? <img src={logoUrl} alt="" /> : <AiOutlineUpload />}
                  </button>
                  <input
                     type="text"
                     className="platform_add_name"
                     value={name}
                     onChange={(e) => {
                        setName(e.target.value);
                        setError(null);
                     }}
                     onKeyDown={(e) => {
                        // Enter must not submit the whole post form.
                        if (e.key === 'Enter') {
                           e.preventDefault();
                           void handleSave();
                        }
                        if (e.key === 'Escape') resetAdd();
                     }}
                     placeholder="Name, e.g. Medium"
                     maxLength={40}
                     autoFocus
                     disabled={saving}
                  />
                  <input
                     ref={fileRef}
                     type="file"
                     accept="image/*"
                     hidden
                     onChange={(e) => void handleLogo(e.target.files?.[0])}
                  />
               </div>
               <small className="text-light post_form_help">
                  {uploading
                     ? 'Uploading logo…'
                     : 'Click the square to upload a logo (a small square image works best).'}
               </small>
               {error && <small className="platform_add_error">{error}</small>}
               <div className="platform_add_actions">
                  <button type="button" className="platform_add_cancel" onClick={resetAdd} disabled={saving}>
                     Cancel
                  </button>
                  <button
                     type="button"
                     className="platform_add_save"
                     onClick={() => void handleSave()}
                     disabled={saving || uploading}
                  >
                     {saving ? 'Adding…' : 'Add'}
                  </button>
               </div>
            </div>
         )}
      </div>
   );
};

export default PlatformPicker;
