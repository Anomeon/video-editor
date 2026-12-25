import { INSIDE_FRAME, type Mode, type Range } from './clip.ts';

/** Seconds at the start of a Hybrid clip that have to be re-encoded: up to the first keyframe. */
export function reencodedStart({ start, end }: Range, keyframes: readonly number[]): number {
  const first = keyframes.find((keyframe) => keyframe >= start - INSIDE_FRAME);
  return first === undefined || first >= end ? end - start : Math.max(0, first - start);
}

/** Hybrid without a keyframe inside the clip has nothing to copy, so it does the same as Precise. */
export function effectiveMode(mode: Mode, clip: Range, keyframes: readonly number[]): Mode {
  const isAll = reencodedStart(clip, keyframes) >= clip.end - clip.start;
  return mode === 'hybrid' && isAll ? 'precise' : mode;
}

/**
 * How many frames can be copied, and where the rest, which has to be re-encoded, starts.
 *
 * Files store frames in decoding order: a frame may need one that is shown later. If that later
 * frame is outside the clip, the frames that need it cannot be copied without it.
 * @param times when each frame is shown, in decoding order. The first one is a keyframe.
 */
export function planCopy(
  times: readonly number[],
  end: number,
): { count: number; tailStart: number | undefined } {
  const keyframe = times[0] ?? end;
  // Frames shown before the keyframe belong to the part before it.
  const isOurs = (time: number) => time >= keyframe && time < end - INSIDE_FRAME;
  const outside = times.findIndex((time) => time >= end - INSIDE_FRAME);
  const limit = outside === -1 ? times.length : outside;

  // For each place to stop: the earliest frame that would be left out.
  const leftOut = Array.from({ length: times.length + 1 }, () => Infinity);
  for (let index = times.length - 1; index >= 0; index--) {
    const time = times[index]!;
    leftOut[index] = isOurs(time) ? Math.min(time, leftOut[index + 1]!) : leftOut[index + 1]!;
  }
  let count = 0;
  let last = -Infinity;
  for (let index = 0; index < limit; index++) {
    last = Math.max(last, times[index]!);
    // Without gaps: everything we copy is shown before everything we leave out.
    if (last < leftOut[index + 1]!) count = index + 1;
  }
  const tailStart = leftOut[count]!;
  return { count, tailStart: tailStart === Infinity ? undefined : tailStart };
}
