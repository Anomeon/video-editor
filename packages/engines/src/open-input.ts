import { INSIDE_FRAME, TrimRefusal, type Range } from '@video-editor/core';
import {
  ALL_FORMATS,
  BlobSource,
  EncodedPacketSink,
  Input,
  type InputVideoTrack,
} from 'mediabunny';

/** Opens the file, gives its main video track to `use` and always closes the file. */
export async function withVideo<Result>(
  file: Blob,
  use: (input: Input, video: InputVideoTrack) => Promise<Result>,
): Promise<Result> {
  // Reads the file from disk in small parts, so its size does not matter.
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const video = (await input.canRead()) ? await input.getPrimaryVideoTrack() : null;
    if (!video) throw new TrimRefusal('unreadable');
    return await use(input, video);
  } finally {
    input.dispose();
  }
}

/** Starts with the frame the player shows at the start mark and ends before the one at the end mark. */
export async function toFrames({ start, end }: Range, video: InputVideoTrack): Promise<Range> {
  const sink = new EncodedPacketSink(video);
  const frameAt = async (time: number) =>
    (await sink.getPacket(time + INSIDE_FRAME, { metadataOnly: true }))?.timestamp ?? time;
  const videoEnd = await video.computeDuration();
  return {
    start: await frameAt(start),
    end: end < videoEnd - INSIDE_FRAME ? await frameAt(end) : end,
  };
}
