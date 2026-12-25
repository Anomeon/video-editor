import { describe, expect, it } from 'vite-plus/test';
import { effectiveMode, planCopy, reencodedStart } from './plan-copy.ts';

describe('planCopy', () => {
  it('copies everything when frames are stored in the order they are shown', () => {
    expect(planCopy([4, 5, 6, 7, 8], 7)).toEqual({ count: 3, tailStart: undefined });
  });

  it('copies up to the end of the video', () => {
    expect(planCopy([4, 5, 6], 7)).toEqual({ count: 3, tailStart: undefined });
  });

  it('re-encodes the frames that need a frame after the end', () => {
    // 8 is stored before 6 and 7, because they are built from it.
    expect(planCopy([4, 5, 8, 6, 7, 9], 8)).toEqual({ count: 2, tailStart: 6 });
  });

  it('never leaves a gap in the middle', () => {
    // 7 fits into the clip, but 6 comes only after 8, so copying 7 would lose 6.
    expect(planCopy([4, 7, 5, 8, 6], 8)).toEqual({ count: 1, tailStart: 5 });
  });

  it('ignores frames that are shown before the keyframe', () => {
    expect(planCopy([4, 2, 3, 5, 6], 6)).toEqual({ count: 4, tailStart: undefined });
  });
});

describe('reencodedStart', () => {
  it('is the distance to the first keyframe inside the clip', () => {
    expect(reencodedStart({ start: 5, end: 11 }, [0, 4, 8, 12])).toBe(3);
    expect(reencodedStart({ start: 4, end: 11 }, [0, 4, 8, 12])).toBe(0);
  });

  it('is the whole clip when there is no keyframe inside', () => {
    expect(reencodedStart({ start: 5, end: 7 }, [0, 4, 8])).toBe(2);
    expect(reencodedStart({ start: 13, end: 15 }, [0, 4, 8])).toBe(2);
  });
});

describe('effectiveMode', () => {
  const keyframes = [0, 4, 8];

  it('turns Hybrid into Precise when there is no keyframe inside the clip', () => {
    expect(effectiveMode('hybrid', { start: 5, end: 7 }, keyframes)).toBe('precise');
    expect(effectiveMode('hybrid', { start: 5, end: 9 }, keyframes)).toBe('hybrid');
  });

  it('leaves the other modes alone', () => {
    expect(effectiveMode('fast', { start: 5, end: 7 }, keyframes)).toBe('fast');
    expect(effectiveMode('precise', { start: 5, end: 9 }, keyframes)).toBe('precise');
  });
});
