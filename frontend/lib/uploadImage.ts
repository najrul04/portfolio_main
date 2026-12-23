// Shared image upload used by the markdown editor (inline images) and the
// post cover field. One place for the size cap, the type check and the auth
// header so both entry points behave identically.

// Server-side cap. Must match MAX_UPLOAD_BYTES in backend/src/routes/images.ts.
// At 5MB we can still use photos straight from a phone without resizing.
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
// PDFs (slide decks) get a bigger cap. Must match MAX_PDF_BYTES in the backend.
export const MAX_PDF_BYTES = 15 * 1024 * 1024;

// REST base URL for image upload/serve. Separate from NEXT_PUBLIC_GRAPHQL_URL because
// they're different protocols on the same host (GraphQL on /graphql, REST on /images).
const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';
const AUTH_TOKEN_KEY = 'auth_token';

const toMb = (bytes: number): string => (bytes / 1024 / 1024).toFixed(1);

// Client-side pre-check so the user gets a clear message instantly instead of
// waiting for a (possibly cold-starting) backend to reject the upload.
// Returns an error message, or null when the file is fine to upload.
export const validateImageFile = (file: File): string | null => {
   if (!file.type.startsWith('image/')) {
      return 'That file is not an image. Pick a JPG, PNG, GIF or WebP file.';
   }
   if (file.size > MAX_UPLOAD_BYTES) {
      return (
         `Image is too large (${toMb(file.size)}MB). ` +
         `Max ${MAX_UPLOAD_BYTES / 1024 / 1024}MB. Compress it first or use an image link instead.`
      );
   }
   return null;
};

// Same pre-check for PDF documents (embedded in posts as a slide carousel).
export const validatePdfFile = (file: File): string | null => {
   if (file.type !== 'application/pdf') {
      return 'That file is not a PDF.';
   }
   if (file.size > MAX_PDF_BYTES) {
      return (
         `PDF is too large (${toMb(file.size)}MB). ` +
         `Max ${MAX_PDF_BYTES / 1024 / 1024}MB. Export it with smaller images first.`
      );
   }
   return null;
};

// Videos embedded in posts. Must match MAX_VIDEO_BYTES and VIDEO_TYPES in the backend.
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];

// No size check: bigger videos are compressed to fit (lib/useMediaUpload.ts).
export const validateVideoFile = (file: File): string | null => {
   if (!VIDEO_TYPES.includes(file.type)) {
      return 'That file is not a supported video. Pick an MP4, WebM or MOV file.';
   }
   return null;
};

// Files above this go up in pieces of this size. Must match UPLOAD_CHUNK_BYTES
// in backend/src/lib/imageStorage.ts.
export const UPLOAD_CHUNK_BYTES = 2 * 1024 * 1024;

// Waits before each retry of a failed request. Long enough in total for the
// backend to restart, so a hiccup doesn't lose the whole upload.
const RETRY_DELAYS_MS = [1000, 3000, 8000, 20000];

export interface UploadOptions {
   onProgress?: (fraction: number) => void; // 0 to 1, only for files sent in pieces
   signal?: AbortSignal;
}

const wait = (ms: number, signal?: AbortSignal): Promise<void> =>
   new Promise((resolve, reject) => {
      const onAbort = () => {
         clearTimeout(timer);
         reject(signal?.reason);
      };
      const timer = setTimeout(() => {
         signal?.removeEventListener('abort', onAbort);
         resolve();
      }, ms);
      signal?.addEventListener('abort', onAbort, { once: true });
   });

const readError = async (res: Response): Promise<string> => {
   if (res.status === 401) return 'Your session has expired. Sign in again, then retry.';
   const body: { error?: string } | null = await res.json().catch(() => null);
   return body?.error || `Upload failed (${res.status})`;
};

// fetch that retries when the server is unreachable or failing (5xx). Other
// errors (signed out, file refused) would fail again, so they throw at once.
const fetchWithRetry = async (url: string, init: RequestInit, signal?: AbortSignal): Promise<Response> => {
   for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, { ...init, signal }).catch(() => null);
      signal?.throwIfAborted();
      if (res?.ok) return res;
      if (res && res.status < 500) throw new Error(await readError(res));
      if (attempt >= RETRY_DELAYS_MS.length) {
         throw new Error('The server is not responding, so the file was not uploaded. Try again in a minute.');
      }
      await wait(RETRY_DELAYS_MS[attempt], signal);
   }
};

// Sends the file piece by piece. WHY: the backend runs on a small instance that
// ran out of memory and crashed when it received a whole video at once.
const uploadInChunks = async (file: File, token: string, { onProgress, signal }: UploadOptions): Promise<string> => {
   const uploadUrl = `${API_BASE}/images/uploads/${crypto.randomUUID()}`;
   const auth = { Authorization: `Bearer ${token}` };
   try {
      for (let start = 0; start < file.size; start += UPLOAD_CHUNK_BYTES) {
         const end = Math.min(start + UPLOAD_CHUNK_BYTES, file.size);
         await fetchWithRetry(
            `${uploadUrl}/${start / UPLOAD_CHUNK_BYTES}`,
            {
               method: 'PUT',
               headers: { ...auth, 'Content-Type': 'application/octet-stream' },
               body: file.slice(start, end),
            },
            signal,
         );
         onProgress?.(end / file.size);
      }
      const res = await fetchWithRetry(
         `${uploadUrl}/complete`,
         {
            method: 'POST',
            headers: { ...auth, 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename: file.name, mimeType: file.type, size: file.size }),
         },
         signal,
      );
      return (await res.json()).url;
   } catch (err) {
      // Free the space now. If this fails too, the backend cleans up a day later.
      fetch(uploadUrl, { method: 'DELETE', headers: auth }).catch(() => {});
      throw err;
   }
};

// Uploads an image, PDF or video and returns its public URL.
// Throws a readable error on auth failure, size limit, network, or a refused type.
export const uploadImage = async (file: File, options: UploadOptions = {}): Promise<string> => {
   const token = localStorage.getItem(AUTH_TOKEN_KEY);
   if (!token) {
      throw new Error('You must be signed in to upload files.');
   }
   if (file.size > UPLOAD_CHUNK_BYTES) return uploadInChunks(file, token, options);

   const formData = new FormData();
   formData.append('image', file);

   // NOTE: do NOT set Content-Type manually. The browser sets multipart/form-data
   // with the correct boundary string when we pass FormData. Setting it by hand
   // breaks the boundary and the server rejects.
   const res = await fetchWithRetry(
      `${API_BASE}/images`,
      { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: formData },
      options.signal,
   );
   return (await res.json()).url;
};
