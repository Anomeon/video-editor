import { snapToKeyframe } from './snap-to-keyframe.ts';

/**
 * Precise re-encodes and cuts at any frame, Fast copies and cuts only at keyframes.
 * Hybrid cuts at any frame, re-encodes up to the first keyframe and copies the rest.
 */
export type Mode = 'precise' | 'hybrid' | 'fast';
export type Edge = 'start' | 'end';
/** Times are in seconds. */
export type Range = { start: number; end: number };
/** What the logic needs to know about a video. Keyframes are in ascending order. */
export type VideoInfo = { duration: number; fps: number; keyframes: readonly number[] };

export const MIN_CLIP = 0.4;
/**
 * Files round frame times, often to a millisecond, so the exact start of a frame may still belong
 * to the previous one. The player and the engines all look this far past a mark to get the same frame.
 */
export const INSIDE_FRAME = 0.001;
/** Times closer than this are the same place. Shorter than a frame. */
const SAME = 0.01;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const toFrame = (time: number, { fps }: VideoInfo) => Math.round(time * fps) / fps;
const nearest = (time: number, candidates: readonly number[]) =>
  snapToKeyframe(time, candidates) ?? 0;

/** Keyframes a Fast clip may start at when it has to end after `limit`. The first one always fits. */
const startStops = (limit: number, { keyframes }: VideoInfo) =>
  keyframes.filter((keyframe, index) => index === 0 || keyframe < limit);

/** Where a Fast clip may end: any keyframe after the start, or the end of the video. */
const endStops = (start: number, { duration, keyframes }: VideoInfo) => [
  ...keyframes.filter((keyframe) => keyframe > start + SAME && keyframe < duration - SAME),
  duration,
];

/** The boundaries the clip really gets. The wanted marks are kept, so Precise can bring them back. */
export function resolveClip(marks: Range, mode: Mode, video: VideoInfo): Range {
  if (mode !== 'fast') return marks;
  const start = nearest(marks.start, startStops(marks.end - MIN_CLIP + SAME, video));
  return { start, end: nearest(marks.end, endStops(start, video)) };
}

/** Puts one edge near `time` and leaves the other mark alone. */
export function moveEdge(
  marks: Range,
  edge: Edge,
  time: number,
  mode: Mode,
  video: VideoInfo,
): Range {
  const { duration } = video;
  // The last frame starts before the video ends, so rounding alone would never reach the end.
  const target = time >= duration - 0.02 ? duration : clamp(toFrame(time, video), 0, duration);
  if (mode === 'fast') {
    const clip = resolveClip(marks, mode, video);
    const stops =
      edge === 'start' ? startStops(clip.end - SAME, video) : endStops(clip.start, video);
    return { ...marks, [edge]: nearest(target, stops) };
  }
  if (edge === 'start') {
    return { ...marks, start: Math.max(0, Math.min(target, marks.end - MIN_CLIP)) };
  }
  return { ...marks, end: Math.min(duration, Math.max(target, marks.start + MIN_CLIP)) };
}

/** One keyboard step: a frame or a second in Precise, the next keyframe in Fast. */
export function stepEdge(
  marks: Range,
  edge: Edge,
  direction: 1 | -1,
  big: boolean,
  mode: Mode,
  video: VideoInfo,
): Range {
  if (mode !== 'fast') {
    return moveEdge(marks, edge, marks[edge] + direction * stepLength(big, video), mode, video);
  }
  const clip = resolveClip(marks, mode, video);
  const stops = edge === 'start' ? startStops(clip.end - SAME, video) : endStops(clip.start, video);
  const next = neighbour(stops, clip[edge], direction);
  return next === undefined ? marks : moveEdge(marks, edge, next, mode, video);
}

/**
 * Moves the whole clip so that it starts near `time`. `length` is the length when the move began:
 * keyframes are uneven, and without it a Fast clip would grow or shrink with every step.
 */
export function moveClip(time: number, length: number, mode: Mode, video: VideoInfo): Range {
  const { duration } = video;
  const target = clamp(time, 0, Math.max(0, duration - length));
  if (mode !== 'fast') {
    const start = Math.max(0, Math.min(toFrame(target, video), duration - length));
    return { start, end: start + length };
  }
  const start = nearest(target, startStops(duration - MIN_CLIP, video));
  return { start, end: nearest(start + length, endStops(start, video)) };
}

/** One keyboard step of the whole clip. Returns the same marks when there is nowhere to go. */
export function stepClip(
  marks: Range,
  direction: 1 | -1,
  big: boolean,
  mode: Mode,
  video: VideoInfo,
): Range {
  const clip = resolveClip(marks, mode, video);
  const length = clip.end - clip.start;
  if (mode !== 'fast') {
    return moveClip(clip.start + direction * stepLength(big, video), length, mode, video);
  }
  const next = neighbour(video.keyframes, clip.start, direction);
  return next === undefined ? marks : moveClip(next, length, mode, video);
}

const stepLength = (big: boolean, { fps }: VideoInfo) => (big ? 1 : 1 / fps);

function neighbour(stops: readonly number[], time: number, direction: 1 | -1): number | undefined {
  return direction < 0
    ? stops.findLast((stop) => stop < time - SAME)
    : stops.find((stop) => stop > time + SAME);
}
