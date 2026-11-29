'use client';

import { useRef, useState, type ChangeEvent } from 'react';
import { AiOutlineClose, AiOutlineUpload } from 'react-icons/ai';
import { AUTH_TOKEN_KEY } from '@/lib/apollo-client';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

// Matches the backend multer limit, checked here so a huge file fails fast.
const MAX_IMPORT_BYTES = 50 * 1024 * 1024;

interface ImportedPostPreview {
   number: number;
   title: string;
   slug: string;
   date: string;
   sourceUrl: string;
   tags: string[];
   visibility: string | null;
   possibleDuplicate?: boolean;
}

interface ImportResult {
   dryRun: boolean;
   published: boolean;
   totalRows: number;
   imported: number;
   skippedDuplicates: number;
   skippedEmpty: number;
   skippedInvalid: number;
   posts: ImportedPostPreview[];
}

const isImportResult = (value: unknown): value is ImportResult =>
   typeof value === 'object' &&
   value !== null &&
   typeof (value as { imported?: unknown }).imported === 'number' &&
   Array.isArray((value as { posts?: unknown }).posts);

const errorFrom = (value: unknown): string | null => {
   if (typeof value === 'object' && value !== null) {
      const error = (value as { error?: unknown }).error;
      if (typeof error === 'string') return error;
   }
   return null;
};

const formatDate = (iso: string): string =>
   new Date(iso).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
   });

const readToken = (): string | null => {
   try {
      return window.localStorage.getItem(AUTH_TOKEN_KEY);
   } catch {
      return null;
   }
};

interface LinkedInImportPanelProps {
   onImported: () => void;
   onClose: () => void;
}

// Backup of the owner's LinkedIn posts. LinkedIn's API does not expose
// personal posts, so the source is the member data export (ZIP or its
// Shares.csv). Two steps: a dry run shows what would be imported, then the
// owner confirms and the same file is sent again for real.
const LinkedInImportPanel = ({ onImported, onClose }: LinkedInImportPanelProps) => {
   const inputRef = useRef<HTMLInputElement>(null);
   const [file, setFile] = useState<File | null>(null);
   const [publish, setPublish] = useState(true);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [preview, setPreview] = useState<ImportResult | null>(null);
   const [done, setDone] = useState<ImportResult | null>(null);

   const reset = () => {
      setPreview(null);
      setDone(null);
      setError(null);
   };

   const handleFile = (e: ChangeEvent<HTMLInputElement>) => {
      const next = e.target.files?.[0] ?? null;
      reset();
      if (next && !/\.(zip|csv)$/i.test(next.name)) {
         setError('Choose the LinkedIn export .zip or its Shares.csv.');
         setFile(null);
         return;
      }
      if (next && next.size > MAX_IMPORT_BYTES) {
         setError('File must be 50MB or smaller.');
         setFile(null);
         return;
      }
      setFile(next);
   };

   const send = async (dryRun: boolean) => {
      if (!file) return;
      const token = readToken();
      if (!token) {
         setError('Your session expired. Please sign in again.');
         return;
      }
      setBusy(true);
      setError(null);
      try {
         const form = new FormData();
         form.append('publish', String(publish));
         form.append('dryRun', String(dryRun));
         // WHY file last: multer reads fields in order, and text fields that
         // come before the file are guaranteed to be parsed when it runs.
         form.append('file', file);
         const res = await fetch(`${API_BASE}/admin/linkedin-import`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
            body: form,
         });
         const json: unknown = await res.json().catch(() => null);
         if (!res.ok || !isImportResult(json)) {
            setError(
               errorFrom(json) ??
                  (res.status === 401
                     ? 'Your session expired. Please sign in again.'
                     : 'Import failed. Please try again.'),
            );
            return;
         }
         if (dryRun) {
            setPreview(json);
         } else {
            setPreview(null);
            setDone(json);
            setFile(null);
            if (inputRef.current) inputRef.current.value = '';
            if (json.imported > 0) onImported();
         }
      } catch {
         setError('Could not reach the backend. Check that it is running.');
      } finally {
         setBusy(false);
      }
   };

   const result = done ?? preview;

   return (
      <div className="admin_import">
         <div className="admin_import_head">
            <h3>Import from LinkedIn</h3>
            <button
               type="button"
               className="blog_icon_btn"
               onClick={onClose}
               title="Close"
               aria-label="Close import"
            >
               <AiOutlineClose />
            </button>
         </div>
         <p className="text-light admin_import_help">
            On LinkedIn open Settings &gt; Data privacy &gt; Get a copy of your data, pick
            Posts (or the full archive) and download it when the email arrives. Upload the
            .zip as it is, or just the Shares.csv inside it. Posts already imported are
            skipped, so a newer export only adds new posts.
         </p>

         <div className="admin_import_controls">
            <input
               ref={inputRef}
               type="file"
               accept=".zip,.csv"
               onChange={handleFile}
               className="admin_import_file"
               aria-label="LinkedIn export file"
            />
            <label className="admin_import_check">
               <input
                  type="checkbox"
                  checked={publish}
                  onChange={(e) => {
                     setPublish(e.target.checked);
                     setPreview(null);
                  }}
               />
               Publish imported posts
            </label>
            <button
               type="button"
               className="btn admin_action_btn"
               onClick={() => send(true)}
               disabled={!file || busy}
            >
               {busy && !preview ? 'Reading…' : 'Preview'}
            </button>
         </div>

         {error && (
            <div className="admin_error" role="alert">
               {error}
            </div>
         )}

         {result && (
            <div className="admin_import_result" role="status">
               <p className="admin_import_summary">
                  {done
                     ? `Imported ${done.imported} post${done.imported === 1 ? '' : 's'}${
                          done.imported > 0 ? (done.published ? ', published' : ' as drafts') : ''
                       }.`
                     : `${result.imported} new post${result.imported === 1 ? '' : 's'} ready to import${
                          result.published ? ' and publish' : ' as drafts'
                       }.`}
               </p>
               <ul className="admin_import_counts text-light">
                  <li>{result.totalRows} rows in file</li>
                  <li>{result.skippedDuplicates} already imported</li>
                  <li>{result.skippedEmpty} without text</li>
                  {result.skippedInvalid > 0 && <li>{result.skippedInvalid} unreadable</li>}
               </ul>

               {preview && preview.posts.length > 0 && (
                  <ul className="admin_import_list">
                     {preview.posts.map((p) => (
                        <li key={p.sourceUrl}>
                           <span className="admin_post_title">{p.title}</span>
                           <span className="text-light admin_import_meta">
                              #{p.number} &middot; {formatDate(p.date)}
                              {/* WHY flag only: connections-only posts are still
                                  imported, the owner decides whether to keep them. */}
                              {p.visibility && /CONNECTION/i.test(p.visibility)
                                 ? ' · connections only on LinkedIn'
                                 : ''}
                              {p.tags.length > 0 ? ` · ${p.tags.map((t) => `#${t}`).join(' ')}` : ''}
                              {/* WHY flag only: share and activity ids can differ, so a
                                  post mirrored by hand may not match by link. */}
                              {p.possibleDuplicate ? ' · possible duplicate of an existing post' : ''}
                           </span>
                        </li>
                     ))}
                  </ul>
               )}

               {preview && preview.imported > 0 && (
                  <div className="admin_actions admin_import_actions">
                     <button
                        type="button"
                        className="btn btn-primary admin_action_btn"
                        onClick={() => send(false)}
                        disabled={busy}
                     >
                        <AiOutlineUpload /> {busy ? 'Importing…' : `Import ${preview.imported}`}
                     </button>
                     <button type="button" className="btn admin_action_btn" onClick={reset} disabled={busy}>
                        Cancel
                     </button>
                  </div>
               )}
            </div>
         )}
      </div>
   );
};

export default LinkedInImportPanel;
