import { INSIDE_FRAME, planCopy, TrimRefusal, type Range } from '@video-editor/core';
import {
  EncodedAudioPacketSource,
  EncodedPacket,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  VideoSampleSink,
  type Input,
  type InputAudioTrack,
  type InputVideoTrack,
  type Output,
} from 'mediabunny';
import { readSettings, resetsDecoder, rewriteFrame, type H264Settings } from './h264.ts';

/** Frames may be stored out of order, but never this far from their place. */
const MAX_REORDER = 32;
/** The browser's encoder works in real time and needs more data for the same quality. */
const BITRATE_FACTOR = 2;
const MIN_BITRATE = 1_000_000;
const MAX_ENCODER_QUEUE = 8;

type Job = {
  input: Input;
  video: InputVideoTrack;
  output: Output;
  clip: Range;
  isWebm: boolean;
  signal: AbortSignal;
  onProgress: (share: number) => void;
};

/**
 * Re-encodes the clip up to its first keyframe and copies the rest. Sometimes the last few frames
 * are re-encoded too, see `planCopy`. Returns false, with nothing written, if there is nothing to copy.
 */
export async function join(job: Job): Promise<boolean> {
  const { input, video, output, clip, isWebm, signal } = job;
  const source = await readSource(video);
  const copied = await findCopied(source, clip);
  if (!copied) return false;

  const audio = await input.getPrimaryAudioTrack();
  const audioCodec = await audio?.getCodec();
  if (audio && !output.format.getSupportedAudioCodecs().some((codec) => codec === audioCodec)) {
    throw new TrimRefusal('cannot-join');
  }
  const encode = await prepareEncoder(video, source.config);

  const videoSource = new EncodedVideoPacketSource(source.codec);
  output.addVideoTrack(videoSource, { rotation: await video.getRotation() });
  const audioSource = audioCodec ? new EncodedAudioPacketSource(audioCodec) : undefined;
  if (audioSource) output.addAudioTrack(audioSource);
  await output.start();

  const head: Range = { start: clip.start, end: copied.first.timestamp };
  const tail: Range = { start: copied.tailStart ?? clip.end, end: clip.end };
  const toEncode = Math.max(INSIDE_FRAME, head.end - head.start + tail.end - tail.start);
  let encoded = 0;

  const write = async (packet: EncodedPacket, settings: H264Settings | undefined) => {
    signal.throwIfAborted();
    const data =
      settings && source.settings
        ? rewriteFrame(packet.data, settings, packet.type === 'key', source.settings.lengthSize)
        : packet.data;
    const timestamp = Math.max(0, packet.timestamp - clip.start);
    // Transparency is stored beside the picture. The re-encoded part has none, so we drop it everywhere.
    const plain = packet.clone({ data, timestamp, sideData: {} });
    await videoSource.add(plain, { decoderConfig: source.config });
  };
  const writeEncoded = async (range: Range) => {
    if (range.end - range.start < INSIDE_FRAME) return;
    const part = await encode(range, signal, (seconds) =>
      job.onProgress((encoded + seconds) / toEncode),
    );
    encoded += range.end - range.start;
    for (const packet of part.packets) await write(packet, part.settings);
  };
  const writeVideo = async () => {
    await writeEncoded(head);
    let index = 0;
    for await (const packet of source.sink.packets(copied.first)) {
      if (index === copied.count) break;
      index += 1;
      if (packet.timestamp >= copied.first.timestamp) await write(packet, source.settings);
    }
    await writeEncoded(tail);
    videoSource.close();
  };
  await Promise.all([
    writeVideo(),
    audio && audioSource && copyAudio(audio, audioSource, clip, isWebm, signal),
  ]);
  await output.finalize();
  return true;
}

/** Refuses a video whose copied frames cannot be joined with ones made by this browser. */
export async function checkJoin(video: InputVideoTrack): Promise<void> {
  const { config } = await readSource(video);
  await checkEncoder(await encoderConfig(video, config, MIN_BITRATE));
}

type Source = Awaited<ReturnType<typeof readSource>>;

async function readSource(video: InputVideoTrack) {
  const codec = await video.getCodec();
  const config = await video.getDecoderConfig();
  // Checked only with these. HEVC and AV1 keep their settings in another way.
  const isKnown = codec === 'avc' || codec === 'vp8' || config?.codec.startsWith('vp09.00');
  const settings =
    codec === 'avc' && config?.description ? readSettings(config.description) : undefined;
  // The browser encodes only the ordinary range of brightness. The file describes its colors once,
  // so next to a full range copy the re-encoded part would look brighter.
  const isFullRange = config?.colorSpace?.fullRange === true;
  if (!codec || !config || !isKnown || isFullRange || (codec === 'avc' && !settings)) {
    throw new TrimRefusal('cannot-join');
  }
  return {
    codec,
    // `avc3` is the exact name for settings inside frames, but Apple's players do not open it.
    config: { ...config, codec: config.codec.replace(/^avc3/, 'avc1') },
    settings,
    sink: new EncodedPacketSink(video),
  };
}

/** The first keyframe we can copy from, and how many frames after it. */
async function findCopied({ sink, settings }: Source, { start, end }: Range) {
  let first = await sink.getKeyPacket(start + INSIDE_FRAME);
  const canStart = (packet: EncodedPacket) =>
    packet.timestamp >= start - INSIDE_FRAME && (!settings || resetsDecoder(packet.data, settings));
  while (first && !canStart(first)) first = await sink.getNextKeyPacket(first);
  if (!first || first.timestamp >= end - INSIDE_FRAME) return undefined;

  const times: number[] = [];
  let outside = 0;
  for await (const { timestamp } of sink.packets(first, undefined, { metadataOnly: true })) {
    times.push(timestamp);
    outside = timestamp >= end ? outside + 1 : 0;
    if (outside > MAX_REORDER) break;
  }
  return { first, ...planCopy(times, end) };
}

/** Frames of the same kind as in the source. */
async function encoderConfig(
  video: InputVideoTrack,
  source: VideoDecoderConfig,
  bitrate: number,
): Promise<VideoEncoderConfig> {
  const { bestGuessFrameRate } = await video.computeFrameRateMetrics();
  return {
    codec: source.codec,
    width: source.codedWidth ?? 0,
    height: source.codedHeight ?? 0,
    bitrate,
    framerate: bestGuessFrameRate,
    latencyMode: 'quality',
    ...(source.codec.startsWith('avc') && { avc: { format: 'avc' } }),
  };
}

async function checkEncoder(config: VideoEncoderConfig) {
  const { supported } = await VideoEncoder.isConfigSupported(config);
  if (!supported) throw new TrimRefusal('cannot-encode');
}

async function prepareEncoder(video: InputVideoTrack, source: VideoDecoderConfig) {
  const { averageBitrate } = await video.computePacketStats();
  const bitrate = Math.max(MIN_BITRATE, Math.round(averageBitrate * BITRATE_FACTOR));
  const config = await encoderConfig(video, source, bitrate);
  await checkEncoder(config);
  const samples = new VideoSampleSink(video);

  return async (range: Range, signal: AbortSignal, onProgress: (seconds: number) => void) => {
    const packets: EncodedPacket[] = [];
    let settings: H264Settings | undefined;
    let failure: DOMException | undefined;
    const encoder = new VideoEncoder({
      output: (chunk, metadata) => {
        const description = metadata?.decoderConfig?.description;
        if (description && config.avc) settings = readSettings(description);
        packets.push(EncodedPacket.fromEncodedChunk(chunk));
      },
      error: (error) => {
        failure = error;
      },
    });
    try {
      encoder.configure(config);
      let isFirst = true;
      for await (const sample of samples.samples(range.start, range.end - INSIDE_FRAME)) {
        using current = sample;
        signal.throwIfAborted();
        if (failure) throw failure;
        // The sink may start with the frame before the range.
        if (current.timestamp < range.start - INSIDE_FRAME) continue;
        const frame = current.toVideoFrame();
        encoder.encode(frame, { keyFrame: isFirst });
        frame.close();
        isFirst = false;
        onProgress(current.timestamp - range.start);
        if (encoder.encodeQueueSize > MAX_ENCODER_QUEUE) {
          await new Promise((resolve) => {
            encoder.addEventListener('dequeue', resolve, { once: true });
          });
        }
      }
      await encoder.flush();
      return { packets, settings };
    } finally {
      if (encoder.state !== 'closed') encoder.close();
    }
  };
}

/** The sound is one piece, without a join. The same rule for incomplete blocks as in Fast. */
async function copyAudio(
  audio: InputAudioTrack,
  target: EncodedAudioPacketSource,
  { start, end }: Range,
  isWebm: boolean,
  signal: AbortSignal,
) {
  const decoderConfig = await audio.getDecoderConfig();
  if (!decoderConfig) throw new TrimRefusal('cannot-join');
  const sink = new EncodedPacketSink(audio);
  const first = (await sink.getPacket(start)) ?? undefined;
  for await (const packet of sink.packets(first)) {
    signal.throwIfAborted();
    if (packet.timestamp >= end) break;
    const isIncomplete =
      packet.timestamp < start || packet.timestamp + packet.duration > end + 2 * INSIDE_FRAME;
    if (isWebm && isIncomplete) continue;
    await target.add(packet.clone({ timestamp: packet.timestamp - start }), { decoderConfig });
  }
  target.close();
}
