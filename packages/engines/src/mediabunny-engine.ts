import { INSIDE_FRAME, TrimRefusal, type Range, type TrimEngine } from '@video-editor/core';
import {
  BufferTarget,
  Conversion,
  Mp4OutputFormat,
  Output,
  WebMOutputFormat,
  type ConversionOptions,
} from 'mediabunny';
import { join } from './join.ts';
import { toFrames, withVideo } from './open-input.ts';
import { planInBrowser } from './plan-in-browser.ts';

/** Trims in the browser with its own decoder and encoder. The file never leaves the computer. */
export const mediabunnyEngine: TrimEngine = {
  plan: (file, mode) => withVideo(file, (input, video) => planInBrowser(input, video, mode)),

  trim: ({ file, clip, mode, signal, onProgress }) =>
    withVideo(file, async (input, video) => {
      const plan = await planInBrowser(input, video, mode);
      const { extension } = plan;
      const isWebm = extension === 'webm';
      const target = new BufferTarget();
      const output = new Output({
        // The index goes first, so the clip starts playing before it is fully downloaded.
        format: isWebm ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: 'in-memory' }),
        target,
      });
      const result = () => {
        signal.throwIfAborted();
        if (!target.buffer) throw new Error('Mediabunny finished without a file');
        return {
          file: new Blob([target.buffer], { type: isWebm ? 'video/webm' : 'video/mp4' }),
          extension,
        };
      };

      if (mode === 'hybrid') {
        const exact = await toFrames(clip, video);
        try {
          const job = { input, video, output, clip: exact, isWebm, signal, onProgress };
          if (await join(job)) return result();
        } catch (error) {
          await output.cancel();
          throw error;
        }
        // No keyframe inside the clip, so there is nothing to copy. Re-encode all of it.
      }

      const { picture, sound } =
        mode === 'hybrid' ? await planInBrowser(input, video, 'precise') : plan;
      const cut: Cut =
        mode === 'fast' ? copy(clip, isWebm) : { trim: await toFrames(clip, video), copy: false };
      const conversion = await Conversion.init({
        input,
        output,
        tracks: 'primary',
        video: { codec: picture.codec },
        ...(sound && { audio: { codec: sound.codec } }),
        ...cut,
      });
      // A discarded track means a clip without picture or sound.
      if (!conversion.isValid || conversion.discardedTracks.length > 0) {
        throw new TrimRefusal(mode === 'fast' ? 'cannot-copy' : 'cannot-encode');
      }

      conversion.onProgress = onProgress;
      const cancel = () => void conversion.cancel();
      signal.throwIfAborted();
      signal.addEventListener('abort', cancel);
      try {
        await conversion.execute();
      } finally {
        signal.removeEventListener('abort', cancel);
      }
      return result();
    }),
};

type Cut = Required<Pick<ConversionOptions, 'trim' | 'copy'>>;

/**
 * Sound is cut in blocks of about 20 ms that do not match the frames. MP4 can hide the extra part
 * of a block, so we keep it. WebM cannot, so there we drop the incomplete block instead.
 */
function copy({ start, end }: Range, isWebm: boolean): Cut {
  const copyOptions = {
    mode: 'forced',
    // If the start is not a keyframe after all, fail instead of moving it.
    boundaryTolerance: 0.2,
  } as const;
  if (!isWebm) return { trim: { start, end }, copy: { ...copyOptions, boundaryPolicy: 'expand' } };
  return {
    // WebM rounds times to a millisecond, and the last frame may seem to end too late.
    trim: { start, end: end + 2 * INSIDE_FRAME },
    copy: { ...copyOptions, boundaryPolicy: 'shrink' },
  };
}
