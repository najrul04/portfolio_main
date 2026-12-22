import { useCallback, useEffect, useRef, useState } from 'react';
import { compressVideo } from './compressVideo';
import { MAX_VIDEO_BYTES } from './uploadImage';

// Shared by the cover field and the editor's video dialog: makes a picked video
// fit the upload cap and exposes the progress for the UI.
export const useVideoCompression = () => {
   // Whole percent while compressing, null otherwise.
   const [percent, setPercent] = useState<number | null>(null);
   const controllerRef = useRef<AbortController | null>(null);

   const cancel = useCallback(() => controllerRef.current?.abort(), []);

   // Closing the editor must not leave the encoder running in the background.
   useEffect(() => cancel, [cancel]);

   // Returns the file to upload: the original when it already fits, a smaller
   // MP4 otherwise, or null when the user cancelled.
   const fitVideo = useCallback(async (file: File): Promise<File | null> => {
      if (file.size <= MAX_VIDEO_BYTES) return file;

      const controller = new AbortController();
      controllerRef.current = controller;
      setPercent(0);
      try {
         return await compressVideo(file, {
            signal: controller.signal,
            onProgress: (fraction) => setPercent(Math.min(100, Math.floor(fraction * 100))),
         });
      } catch (err) {
         if (controller.signal.aborted) return null;
         throw err;
      } finally {
         controllerRef.current = null;
         setPercent(null);
      }
   }, []);

   return { percent, fitVideo, cancel };
};
