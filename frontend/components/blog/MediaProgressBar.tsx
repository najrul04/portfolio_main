import type { MediaProgress } from '@/lib/useMediaUpload';

// Bar plus hint under a video being compressed or uploaded.
const MediaProgressBar = ({ progress }: { progress: MediaProgress }) => {
   const compressing = progress.phase === 'compressing';
   return (
      <>
         <progress
            className="compress_progress"
            value={progress.percent}
            max={100}
            aria-label={compressing ? 'Compressing video' : 'Uploading'}
         />
         <p className="cover_field_hint">
            {compressing
               ? 'Over 50MB, so it is being made smaller. Keep this tab open.'
               : 'Keep this tab open until it finishes.'}
         </p>
      </>
   );
};

export default MediaProgressBar;
