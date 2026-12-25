import type { VideoInfo } from '@video-editor/core';

export type Video = VideoInfo & { name: string; url: string; ratio: number };

export const THUMBNAILS = 48;

const once = (target: EventTarget, name: string) =>
  new Promise<void>((resolve) => {
    target.addEventListener(name, () => resolve(), { once: true });
  });

function createPlayer(url: string): HTMLVideoElement {
  const player = document.createElement('video');
  player.muted = true;
  player.preload = 'auto';
  player.src = url;
  return player;
}

/** Fails when the browser cannot play the file. The caller revokes `url`. */
export async function openVideo(file: File): Promise<Video> {
  if (!file.type.startsWith('video/')) throw new Error('Not a video');
  const url = URL.createObjectURL(file);
  try {
    const player = createPlayer(url);
    await Promise.race([
      once(player, 'loadeddata'),
      once(player, 'error').then(() => {
        throw new Error('The browser cannot play this file');
      }),
    ]);
    if (player.duration === Infinity) {
      // Screen recordings often come without a duration. Seeking to the end reveals it.
      const known = once(player, 'durationchange');
      player.currentTime = 1e9;
      await Promise.race([known, new Promise((resolve) => setTimeout(resolve, 4000))]);
    }
    const { duration, videoWidth, videoHeight } = player;
    if (!Number.isFinite(duration) || duration < 1 || videoWidth === 0) {
      throw new Error('No picture or no duration');
    }
    return { name: file.name, url, duration, ratio: videoWidth / videoHeight, ...guess(duration) };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

/** The browser does not tell the frame rate or the keyframes. Mediabunny will read them, see #3. */
const guess = (duration: number) => ({
  fps: 25,
  keyframes: Array.from({ length: Math.ceil(duration / 4) }, (_, index) => index * 4),
});

/** Takes evenly spaced frames one by one and calls `onChange` after each. Returns a cancel function. */
export function readThumbnails(
  { url, duration, ratio }: Video,
  onChange: (thumbnails: HTMLCanvasElement[]) => void,
): () => void {
  const reading = new AbortController();
  const player = createPlayer(url);
  void (async () => {
    await once(player, 'loadeddata');
    const thumbnails: HTMLCanvasElement[] = [];
    while (!reading.signal.aborted && thumbnails.length < THUMBNAILS) {
      const ready = once(player, 'seeked');
      player.currentTime = ((thumbnails.length + 0.5) / THUMBNAILS) * duration;
      await ready;
      const canvas = document.createElement('canvas');
      canvas.height = 144;
      canvas.width = Math.max(1, Math.round(canvas.height * ratio));
      canvas.getContext('2d')?.drawImage(player, 0, 0, canvas.width, canvas.height);
      thumbnails.push(canvas);
      if (!reading.signal.aborted) onChange([...thumbnails]);
    }
  })();
  return () => {
    reading.abort();
    player.removeAttribute('src');
  };
}
