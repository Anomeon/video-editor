import { TrimRefusal } from '@video-editor/core';
import { ALL_FORMATS, BlobSource, Input, type InputVideoTrack } from 'mediabunny';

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
