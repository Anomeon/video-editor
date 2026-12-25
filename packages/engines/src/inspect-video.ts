import { TrimRefusal, type MediaInfo, type VideoInfo } from '@video-editor/core';
import { EncodedPacketSink } from 'mediabunny';
import { describe } from './describe.ts';
import { withVideo } from './open-input.ts';

/** What the browser's own player does not tell about a video. All engines use this keyframe list. */
export function inspectVideo(file: Blob): Promise<VideoInfo & { media: MediaInfo }> {
  return withVideo(file, async (input, video) => {
    const sink = new EncodedPacketSink(video);
    const options = { metadataOnly: true };
    const keyframes: number[] = [];
    const first = await sink.getFirstPacket(options);
    if (!first) throw new TrimRefusal('unreadable');
    for await (const packet of keyPackets(sink, first)) keyframes.push(packet.timestamp);
    const media = await describe(input, video);
    return {
      // Where the picture ends. The sound is often a little longer, and there are no frames there.
      duration: await video.computeDuration(),
      fps: media.picture.fps,
      keyframes: keyframes.toSorted((a, b) => a - b),
      media,
    };
  });
}

type Packet = NonNullable<Awaited<ReturnType<EncodedPacketSink['getFirstPacket']>>>;

async function* keyPackets(sink: EncodedPacketSink, first: Packet): AsyncGenerator<Packet> {
  const options = { metadataOnly: true };
  let packet: Packet | null =
    first.type === 'key' ? first : await sink.getNextKeyPacket(first, options);
  while (packet) {
    yield packet;
    packet = await sink.getNextKeyPacket(packet, options);
  }
}
