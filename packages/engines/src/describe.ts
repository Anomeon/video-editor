import { TrimRefusal, type MediaInfo } from '@video-editor/core';
import {
  MATROSKA,
  MP4,
  Mp4OutputFormat,
  QTFF,
  WEBM,
  WebMOutputFormat,
  type Input,
  type InputFormat,
  type InputVideoTrack,
} from 'mediabunny';
import { readBitDepth } from './bit-depth.ts';

const NAMES = new Map<InputFormat, string>([
  [MP4, 'MP4'],
  [QTFF, 'MOV'],
  [MATROSKA, 'MKV'],
  [WEBM, 'WebM'],
]);

export async function describe(input: Input, video: InputVideoTrack): Promise<MediaInfo> {
  const format = await input.getFormat();
  const audio = await input.getPrimaryAudioTrack();
  const config = await video.getDecoderConfig();
  const { bestGuessFrameRate } = await video.computeFrameRateMetrics();
  return {
    container: NAMES.get(format) ?? format.name,
    picture: {
      codec: (await video.getCodec()) ?? 'unknown',
      // As it is shown: a phone video may be stored sideways.
      width: await video.getDisplayWidth(),
      height: await video.getDisplayHeight(),
      fps: bestGuessFrameRate,
      isHdr: await video.hasHighDynamicRange(),
      bitDepth: config ? readBitDepth(config.codec) : undefined,
    },
    sound: audio
      ? {
          codec: (await audio.getCodec()) ?? 'unknown',
          channels: await audio.getNumberOfChannels(),
          sampleRate: await audio.getSampleRate(),
        }
      : undefined,
  };
}

/** Both engines keep WebM as WebM and turn everything else into MP4. */
export const clipContainer = (source: MediaInfo) =>
  source.container === 'WebM'
    ? ({ container: 'WebM', extension: 'webm' } as const)
    : ({ container: 'MP4', extension: 'mp4' } as const);

export const clipFormat = (extension: 'mp4' | 'webm') =>
  extension === 'webm' ? new WebMOutputFormat() : new Mp4OutputFormat();

/** Both engines re-encode with 8 bits per color, the format every player opens. */
export const ENCODED_BIT_DEPTH = 8;

/** What is copied has to fit into the container of the clip. */
export function copiedCodecs(
  source: MediaInfo,
  extension: 'mp4' | 'webm',
  refusal: 'cannot-copy' | 'cannot-join',
) {
  const format = clipFormat(extension);
  const picture = format.getSupportedVideoCodecs().find((codec) => codec === source.picture.codec);
  const sound = format.getSupportedAudioCodecs().find((codec) => codec === source.sound?.codec);
  if (!picture || (source.sound && !sound)) throw new TrimRefusal(refusal);
  return { picture, sound };
}
