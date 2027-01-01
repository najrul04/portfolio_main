import { useCallback, useEffect, useRef, useState } from 'react';
import { compressVideo } from './compressVideo';
import { MAX_VIDEO_BYTES, UPLOAD_CHUNK_BYTES, uploadImage } from './uploadImage';

export interface MediaProgress {
   phase: 'compressing' | 'uploading';
   percent: number; // whole percent of this phase
}

const toPercent = (fraction: number): number => Math.min(100, Math.floor(fraction * 100));

export const mediaProgressLabel = ({ phase, percent }: MediaProgress): string =>
   phase === 'compressing' ? `Compressing video… ${percent}%` : `Uploading… ${percent}%`;

// Shared by the cover field and the editor's video dialog: makes a picked video
// fit the upload cap, uploads it, and exposes the progress of both steps.
export const useMediaUpload = () => {
   // null when idle, and for files small enough to go up in one request.
   const [progress, setProgress] = useState<MediaProgress | null>(null);
   const controllerRef = useRef<AbortController | null>(null);

   const cancel = useCallback(() => controllerRef.current?.abort(), []);

   // Closing the editor must not leave the work running in the background.
   useEffect(() => cancel, [cancel]);

   // Returns the public URL, or null when the user cancelled.
   const uploadMedia = useCallback(async (file: File): Promise<string | null> => {
      const controller = new AbortController();
      const { signal } = controller;
      controllerRef.current = controller;
      try {
         let ready = file;
         if (file.type.startsWith('video/') && file.size > MAX_VIDEO_BYTES) {
            setProgress({ phase: 'compressing', percent: 0 });
            ready = await compressVideo(file, {
               signal,
               onProgress: (fraction) => setProgress({ phase: 'compressing', percent: toPercent(fraction) }),
            });
         }
         if (ready.size > UPLOAD_CHUNK_BYTES) setProgress({ phase: 'uploading', percent: 0 });
         return await uploadImage(ready, {
            signal,
            onProgress: (fraction) => setProgress({ phase: 'uploading', percent: toPercent(fraction) }),
         });
      } catch (err) {
         if (signal.aborted) return null;
         throw err;
      } finally {
         controllerRef.current = null;
         setProgress(null);
      }
   }, []);

   return { progress, uploadMedia, cancel };
};
