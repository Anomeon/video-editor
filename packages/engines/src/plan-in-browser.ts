import { TrimRefusal, type Mode, type TrimPlan } from '@video-editor/core';
import {
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
  NON_PCM_AUDIO_CODECS,
  Quality,
  type AudioCodec,
  type Input,
  type InputVideoTrack,
  type VideoCodec,
} from 'mediabunny';
import {
  clipContainer,
  clipFormat,
  copiedCodecs,
  describe,
  ENCODED_BIT_DEPTH,
} from './describe.ts';
import { checkJoin } from './join.ts';

/** Mediabunny uses the same value when it is not told anything. */
const QUALITY = new Quality('high');
/** If the browser cannot encode the sound as it is, Mediabunny turns it into this. */
const COMMON_SOUND = { channels: 2, sampleRate: 48_000 };

export type BrowserPlan = TrimPlan & {
  extension: 'mp4' | 'webm';
  picture: { codec: VideoCodec };
  sound: { codec: AudioCodec } | undefined;
};

/** The engine trims by this plan, so the interface cannot promise one thing and get another. */
export async function planInBrowser(
  input: Input,
  video: InputVideoTrack,
  mode: Mode,
): Promise<BrowserPlan> {
  const source = await describe(input, video);
  const target = { ...clipContainer(source), place: 'browser' } as const;

  if (mode !== 'precise') {
    const refusal = mode === 'fast' ? 'cannot-copy' : 'cannot-join';
    const { picture, sound } = copiedCodecs(source, target.extension, refusal);
    if (mode === 'hybrid') await checkJoin(video);
    return {
      ...target,
      picture: { ...source.picture, codec: picture },
      sound: source.sound && sound && { ...source.sound, codec: sound },
    };
  }

  const format = clipFormat(target.extension);
  const { width, height } = source.picture;
  const codec = (await video.canDecode())
    ? await getFirstEncodableVideoCodec(format.getSupportedVideoCodecs(), {
        width,
        height,
        quality: QUALITY,
      })
    : null;
  if (!codec) throw new TrimRefusal('cannot-encode');
  return {
    ...target,
    picture: { ...source.picture, codec, bitDepth: ENCODED_BIT_DEPTH },
    sound: source.sound && (await planSound(input, source.sound, format.getSupportedAudioCodecs())),
  };
}

async function planSound(
  input: Input,
  source: { channels: number; sampleRate: number },
  supported: AudioCodec[],
) {
  const audio = await input.getPrimaryAudioTrack();
  const compressed = supported.filter((codec) =>
    NON_PCM_AUDIO_CODECS.some((other) => other === codec),
  );
  const pick = async (sound: { channels: number; sampleRate: number }) => {
    const codec = await getFirstEncodableAudioCodec(compressed, {
      numberOfChannels: sound.channels,
      sampleRate: sound.sampleRate,
      quality: QUALITY,
    });
    return codec && { codec, channels: sound.channels, sampleRate: sound.sampleRate };
  };
  const plan = (await audio?.canDecode())
    ? ((await pick(source)) ?? (await pick(COMMON_SOUND)))
    : null;
  if (!plan) throw new TrimRefusal('cannot-encode');
  return plan;
}
