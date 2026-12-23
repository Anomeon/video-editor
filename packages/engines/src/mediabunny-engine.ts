import { INSIDE_FRAME, TrimRefusal, type Range, type TrimEngine } from '@video-editor/core';
import {
  BufferTarget,
  Conversion,
  EncodedPacketSink,
  Mp4OutputFormat,
  Output,
  WEBM,
  WebMOutputFormat,
  type ConversionOptions,
  type InputVideoTrack,
} from 'mediabunny';
import { withVideo } from './open-input.ts';

/** Trims in the browser with its own decoder and encoder. The file never leaves the computer. */
export const mediabunnyEngine: TrimEngine = {
  trim: ({ file, clip, mode, signal, onProgress }) =>
    withVideo(file, async (input, video) => {
      const isWebm = (await input.getFormat()) === WEBM;
      const target = new BufferTarget();
      const output = new Output({
        // The index goes first, so the clip starts playing before it is fully downloaded.
        format: isWebm ? new WebMOutputFormat() : new Mp4OutputFormat({ fastStart: 'in-memory' }),
        target,
      });
      const cut = mode === 'fast' ? copy(clip, isWebm) : await reencode(clip, video);
      const conversion = await Conversion.init({ input, output, tracks: 'primary', ...cut });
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
      signal.throwIfAborted();
      if (!target.buffer) throw new Error('Mediabunny finished without a file');
      return {
        file: new Blob([target.buffer], { type: isWebm ? 'video/webm' : 'video/mp4' }),
        extension: isWebm ? 'webm' : 'mp4',
      };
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

/** Starts with the frame the player shows at the start mark and ends before the one at the end mark. */
async function reencode({ start, end }: Range, video: InputVideoTrack): Promise<Cut> {
  const sink = new EncodedPacketSink(video);
  const frameAt = async (time: number) =>
    (await sink.getPacket(time + INSIDE_FRAME, { metadataOnly: true }))?.timestamp ?? time;
  const videoEnd = await video.computeDuration();
  return {
    trim: {
      start: await frameAt(start),
      end: end < videoEnd - INSIDE_FRAME ? await frameAt(end) : end,
    },
    copy: false,
  };
}
