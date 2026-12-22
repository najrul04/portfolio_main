// Shrinks a video that is over the upload cap so it fits, without trimming it.
//
// WHY in the browser: the backend runs on a small instance, and doing it there
// would mean uploading the huge original first. WebCodecs uses the computer's
// own (usually hardware) encoder. Mediabunny reads and writes the files.

import type { InputAudioTrack } from 'mediabunny';
import { MAX_VIDEO_BYTES } from './uploadImage';

// Encoders only aim for a bitrate, so leave room below the hard cap.
const TARGET_BYTES = MAX_VIDEO_BYTES * 0.95;
// If the encoder still overshoots, try again with a corrected bitrate.
const MAX_ATTEMPTS = 3;
// Below this the picture is unwatchable, so refuse instead (about 35 minutes).
const MIN_VIDEO_BITRATE = 150_000;
const AUDIO_BITRATE = 128_000;
const LOW_AUDIO_BITRATE = 64_000;
// Audio never takes more than this share of the file (matters for long videos).
const MAX_AUDIO_SHARE = 0.2;
// Bits per pixel H.264 needs to look clean. With fewer, a smaller sharp picture
// looks better than a full-size blocky one, so the resolution steps down.
const MIN_BITS_PER_PIXEL = 0.045;
const REDUCED_FPS = 30;
// Short side in pixels: 1440p, 1080p, 720p...
const SIZE_STEPS = [1440, 1080, 720, 540, 480, 360];

interface CompressOptions {
   onProgress?: (fraction: number) => void;
   signal?: AbortSignal;
}

interface PictureSize {
   width: number;
   height: number;
}

// H.264 needs even dimensions.
const toEven = (n: number): number => Math.max(2, Math.round(n / 2) * 2);

// The original size first, then each smaller step with the same aspect ratio.
const sizeOptions = (width: number, height: number): PictureSize[] => {
   const shortSide = Math.min(width, height);
   const scales = [1, ...SIZE_STEPS.filter((step) => step < shortSide).map((step) => step / shortSide)];
   return scales.map((scale) => ({ width: toEven(width * scale), height: toEven(height * scale) }));
};

const pickPicture = (sizes: PictureSize[], fps: number, bitrate: number) => {
   const looksClean = (size: PictureSize, rate: number) =>
      bitrate / (size.width * size.height * rate) >= MIN_BITS_PER_PIXEL;

   if (looksClean(sizes[0], fps)) return { size: sizes[0], frameRate: undefined };
   // Halving 60fps costs less visible quality than losing resolution.
   const reduced = fps > REDUCED_FPS + 1;
   const rate = reduced ? REDUCED_FPS : fps;
   const size = sizes.find((s) => looksClean(s, rate)) ?? sizes[sizes.length - 1];
   return { size, frameRate: reduced ? REDUCED_FPS : undefined };
};

// Returns an MP4 under MAX_VIDEO_BYTES. Throws a readable Error when the browser
// can't do it, and the signal's abort reason when cancelled.
export const compressVideo = async (
   file: File,
   { onProgress, signal }: CompressOptions = {},
): Promise<File> => {
   if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') {
      throw new Error('This browser cannot compress videos. Use an up-to-date Chrome or Edge.');
   }

   // Lazy: only needed for oversized videos, so it stays out of the editor bundle.
   const mb = await import('mediabunny');
   const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });

   try {
      if (!(await input.canRead())) {
         throw new Error('That video file could not be read. It may be damaged or incomplete.');
      }
      const video = await input.getPrimaryVideoTrack();
      if (!video) throw new Error('No video was found in that file.');
      if (!(await video.canDecode())) {
         throw new Error(
            'This browser cannot read the format of that video (often HEVC from an iPhone). ' +
               'Export it as H.264 MP4 and try again.',
         );
      }

      const audio: InputAudioTrack | null = await input.getPrimaryAudioTrack();
      const duration = await input.computeDuration(audio ? [video, audio] : [video]);
      if (!(duration > 0)) throw new Error('Could not read the length of that video.');

      const totalBitrate = (TARGET_BYTES * 8) / duration;
      let audioBitrate = 0;
      let copyAudio = false;
      if (audio) {
         audioBitrate = totalBitrate * MAX_AUDIO_SHARE >= AUDIO_BITRATE ? AUDIO_BITRATE : LOW_AUDIO_BITRATE;
         // Untouched audio is lossless, so keep it when it is already small enough.
         const source = await audio.computePacketStats();
         copyAudio =
            (await audio.getCodec()) === 'aac' &&
            source.averageBitrate <= audioBitrate * 1.6 &&
            source.averageBitrate <= totalBitrate * MAX_AUDIO_SHARE;
         if (copyAudio) audioBitrate = source.averageBitrate;
      }

      let videoBitrate = Math.floor(totalBitrate - audioBitrate);
      if (videoBitrate < MIN_VIDEO_BITRATE) {
         throw new Error(
            `This video is too long (${Math.round(duration / 60)} minutes) to fit in ` +
               `${MAX_VIDEO_BYTES / 1024 / 1024}MB at a watchable quality. Paste a video link instead.`,
         );
      }

      // H.264 and AAC because every browser and phone plays them. Opus is the
      // fallback where the browser has no AAC encoder (Firefox).
      const audioCodec =
         audio && !copyAudio
            ? await mb.getFirstEncodableAudioCodec(['aac', 'opus'], {
                 numberOfChannels: 2,
                 sampleRate: 48_000,
                 quality: new mb.Quality({ bitrate: audioBitrate }),
              })
            : null;
      if (audio && !copyAudio && !audioCodec) {
         throw new Error('This browser cannot re-encode the sound of that video. Try Chrome or Edge.');
      }

      const fps = (await video.computePacketStats()).averagePacketRate;
      const allSizes = sizeOptions(await video.getDisplayWidth(), await video.getDisplayHeight());
      const sizes: PictureSize[] = [];
      for (const size of allSizes) {
         if (await mb.canEncodeVideo('avc', { ...size, quality: new mb.Quality({ bitrate: videoBitrate }) })) {
            sizes.push(size);
         }
      }
      if (sizes.length === 0) {
         throw new Error('This browser cannot create MP4 videos. Try Chrome or Edge.');
      }

      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
         signal?.throwIfAborted();
         onProgress?.(0);

         const { size, frameRate } = pickPicture(sizes, fps, videoBitrate);
         const target = new mb.BufferTarget();
         const conversion = await mb.Conversion.init({
            input,
            // in-memory = index at the front of the file, so it starts playing
            // before it has fully downloaded.
            output: new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target }),
            tracks: 'primary',
            video: {
               ...size,
               fit: 'fill', // same aspect ratio already; avoids 1px bars from rounding
               frameRate,
               codec: 'avc',
               quality: new mb.Quality({ bitrate: videoBitrate }),
               forceTranscode: true,
            },
            audio: copyAudio
               ? {}
               : {
                    codec: audioCodec ?? undefined,
                    numberOfChannels: 2,
                    sampleRate: 48_000,
                    quality: new mb.Quality({ bitrate: audioBitrate }),
                    forceTranscode: true,
                 },
            // WHY empty: phone videos carry GPS and device tags, which should
            // not end up on a public page.
            tags: {},
            showWarnings: false,
         });

         // Never hand back a silent or picture-less file without saying so.
         const kept = conversion.utilizedTracks;
         if (!conversion.isValid || !kept.includes(video) || (audio && !kept.includes(audio))) {
            throw new Error('This browser cannot convert the picture or sound of that video.');
         }

         conversion.onProgress = (fraction) => onProgress?.(fraction);
         const cancel = () => void conversion.cancel();
         signal?.addEventListener('abort', cancel, { once: true });
         try {
            signal?.throwIfAborted();
            await conversion.execute();
         } catch (err) {
            signal?.throwIfAborted();
            throw err;
         } finally {
            signal?.removeEventListener('abort', cancel);
         }

         const result = target.buffer;
         if (!result) throw new Error('Compressing the video failed. Try again.');
         if (result.byteLength <= MAX_VIDEO_BYTES) {
            return new File([result], `${file.name.replace(/\.[^.]+$/, '')}.mp4`, { type: 'video/mp4' });
         }
         videoBitrate = Math.floor(videoBitrate * (TARGET_BYTES / result.byteLength) * 0.95);
      }

      throw new Error(
         `Could not get this video under ${MAX_VIDEO_BYTES / 1024 / 1024}MB. Shorten it or paste a video link.`,
      );
   } finally {
      input.dispose();
   }
};
