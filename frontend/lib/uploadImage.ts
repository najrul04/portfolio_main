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

export const validateVideoFile = (file: File): string | null => {
   if (!VIDEO_TYPES.includes(file.type)) {
      return 'That file is not a supported video. Pick an MP4, WebM or MOV file.';
   }
   if (file.size > MAX_VIDEO_BYTES) {
      return (
         `Video is too large (${toMb(file.size)}MB). ` +
         `Max ${MAX_VIDEO_BYTES / 1024 / 1024}MB. Compress it first or paste a video link instead.`
      );
   }
   return null;
};

// Uploads to backend `POST /images` and returns the public URL of the stored image.
// Throws on auth failure, size limit, network, or non-image mimetype.
export const uploadImage = async (file: File): Promise<string> => {
   const token = localStorage.getItem(AUTH_TOKEN_KEY);
   if (!token) {
      throw new Error('You must be signed in to upload images.');
   }

   const formData = new FormData();
   formData.append('image', file);

   const res = await fetch(`${API_BASE}/images`, {
      method: 'POST',
      // NOTE: do NOT set Content-Type manually. The browser sets multipart/form-data
      // with the correct boundary string when we pass FormData. Setting it by hand
      // breaks the boundary and the server rejects.
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
   });

   if (!res.ok) {
      const errBody = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
      throw new Error(errBody.error || `Upload failed (${res.status})`);
   }

   const data = await res.json();
   return data.url;
};
