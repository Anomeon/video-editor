import type { MediaInfo, VideoInfo } from '@video-editor/core';

export type Video = VideoInfo & {
  file: File;
  name: string;
  url: string;
  ratio: number;
  media: MediaInfo;
};

export const THUMBNAILS = 48;
const MIN_DURATION = 1;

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

/** Fails when the browser cannot play the file or we cannot read it. The caller revokes `url`. */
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
    const { inspectVideo } = await import('@video-editor/engines');
    const info = await inspectVideo(file);
    const { videoWidth, videoHeight } = player;
    if (videoWidth === 0 || info.duration < MIN_DURATION)
      throw new Error('No picture, or too short');
    return { ...info, file, name: file.name, url, ratio: videoWidth / videoHeight };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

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
