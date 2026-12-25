import { describe, expect, test } from 'vite-plus/test';
import { MIN_CLIP, moveClip, moveEdge, resolveClip, stepClip, stepEdge } from './clip.ts';

const video = { duration: 50, fps: 25, keyframes: [0, 9, 14, 17, 22, 24, 32, 43] };

describe('resolveClip', () => {
  test('Precise keeps the marks', () => {
    expect(resolveClip({ start: 14.76, end: 24.52 }, 'precise', video)).toEqual({
      start: 14.76,
      end: 24.52,
    });
  });

  test('Fast snaps both edges to the nearest keyframes', () => {
    expect(resolveClip({ start: 14.76, end: 24.52 }, 'fast', video)).toEqual({
      start: 14,
      end: 24,
    });
  });

  test('Fast can end at the end of the video, which is not a keyframe', () => {
    expect(resolveClip({ start: 30, end: 49 }, 'fast', video)).toEqual({ start: 32, end: 50 });
  });

  test('a clip between two keyframes never becomes empty', () => {
    expect(resolveClip({ start: 25, end: 26 }, 'fast', video)).toEqual({ start: 24, end: 32 });
    expect(resolveClip({ start: 0, end: 0.5 }, 'fast', video)).toEqual({ start: 0, end: 9 });
  });

  test('works when the only keyframe is the first one', () => {
    const rare = { ...video, keyframes: [0] };
    expect(resolveClip({ start: 20, end: 30 }, 'fast', rare)).toEqual({ start: 0, end: 50 });
  });
});

describe('moveEdge', () => {
  const marks = { start: 10, end: 20 };

  test('Precise rounds to a frame', () => {
    expect(moveEdge(marks, 'start', 12.013, 'precise', video)).toEqual({ start: 12, end: 20 });
  });

  test('Precise keeps the shortest clip and stays inside the video', () => {
    expect(moveEdge(marks, 'start', 30, 'precise', video).start).toBe(20 - MIN_CLIP);
    expect(moveEdge(marks, 'end', 5, 'precise', video).end).toBe(10 + MIN_CLIP);
    expect(moveEdge(marks, 'start', -5, 'precise', video).start).toBe(0);
    expect(moveEdge(marks, 'end', 99, 'precise', video).end).toBe(50);
  });

  test('Fast stops only at keyframes and does not jump over the other edge', () => {
    expect(moveEdge(marks, 'end', 30, 'fast', video).end).toBe(32);
    expect(moveEdge(marks, 'start', 49, 'fast', video).start).toBe(17);
  });

  test('does not touch the other wanted mark', () => {
    expect(moveEdge({ start: 14.76, end: 24.52 }, 'end', 31, 'fast', video)).toEqual({
      start: 14.76,
      end: 32,
    });
  });
});

describe('stepEdge', () => {
  test('Precise moves by a frame or by a second', () => {
    const marks = { start: 10, end: 20 };
    expect(stepEdge(marks, 'start', 1, false, 'precise', video).start).toBeCloseTo(10.04);
    expect(stepEdge(marks, 'end', -1, true, 'precise', video).end).toBeCloseTo(19);
  });

  test('Fast goes to the neighbouring keyframe', () => {
    const marks = { start: 14, end: 24 };
    expect(stepEdge(marks, 'start', 1, false, 'fast', video).start).toBe(17);
    expect(stepEdge(marks, 'end', 1, false, 'fast', video).end).toBe(32);
  });

  test('Fast stays where it is when there is no next keyframe', () => {
    const marks = { start: 0, end: 50 };
    expect(stepEdge(marks, 'start', -1, false, 'fast', video)).toEqual(marks);
    expect(stepEdge(marks, 'end', 1, false, 'fast', video)).toEqual(marks);
  });
});

describe('moveClip', () => {
  test('Precise keeps the exact length, also at the edges of the video', () => {
    expect(moveClip(30, 5, 'precise', video)).toEqual({ start: 30, end: 35 });
    expect(moveClip(99, 5, 'precise', video)).toEqual({ start: 45, end: 50 });
    expect(moveClip(-9, 5, 'precise', video)).toEqual({ start: 0, end: 5 });
  });

  test('Fast lands on keyframes for any position', () => {
    const stops = new Set([...video.keyframes, video.duration]);
    for (let time = -5; time < 60; time += 0.3) {
      const clip = moveClip(time, 8, 'fast', video);
      expect(stops.has(clip.start) && stops.has(clip.end) && clip.end > clip.start).toBe(true);
    }
  });
});

describe('stepClip', () => {
  test('Precise moves by a frame or by a second and keeps the length', () => {
    const clip = stepClip({ start: 10, end: 15 }, 1, true, 'precise', video);
    expect(clip).toEqual({ start: 11, end: 16 });
    expect(stepClip(clip, -1, false, 'precise', video).start).toBeCloseTo(10.96);
  });

  test('Fast moves the start to the neighbouring keyframe', () => {
    expect(stepClip({ start: 14, end: 22 }, 1, false, 'fast', video)).toEqual({
      start: 17,
      end: 24,
    });
  });

  test('stays where it is at the first keyframe', () => {
    const marks = { start: 0, end: 9 };
    expect(stepClip(marks, -1, false, 'fast', video)).toEqual(marks);
  });
});
