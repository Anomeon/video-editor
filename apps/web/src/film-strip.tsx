import type { Range } from '@video-editor/core';
import { useEffect, useRef } from 'react';
import { THUMBNAILS, type Video } from './video.ts';

type Props = {
  video: Video;
  view: Range;
  width: number;
  thumbnails: HTMLCanvasElement[];
  className: string;
};

/** The video as a row of frames. Frames that are not read yet stay empty. */
export function FilmStrip({ video, view, width, thumbnails, className }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context || width === 0) return;
    const height = canvas.clientHeight;
    const density = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    context.scale(density, density);
    const count = Math.max(1, Math.round(width / (height * video.ratio)));
    const cell = width / count;
    for (let index = 0; index < count; index++) {
      const time = view.start + ((index + 0.5) / count) * (view.end - view.start);
      const image =
        thumbnails[Math.min(THUMBNAILS - 1, Math.floor((time / video.duration) * THUMBNAILS))];
      if (!image) continue;
      const crop = Math.min(image.width, (cell / height) * image.height);
      const left = (image.width - crop) / 2;
      context.drawImage(image, left, 0, crop, image.height, index * cell, 0, cell + 0.5, height);
    }
  }, [width, view, thumbnails, video]);
  return <canvas ref={ref} className={className} />;
}
