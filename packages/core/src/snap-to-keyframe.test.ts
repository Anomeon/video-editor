import { expect, test } from 'vite-plus/test';
import { snapToKeyframe } from './snap-to-keyframe.ts';

test('picks the nearest keyframe on either side', () => {
  expect(snapToKeyframe(9, [0, 8, 16])).toBe(8);
  expect(snapToKeyframe(15, [0, 8, 16])).toBe(16);
});

test('on a tie picks the earlier one, in any order', () => {
  expect(snapToKeyframe(12, [0, 8, 16])).toBe(8);
  expect(snapToKeyframe(12, [16, 8, 0])).toBe(8);
});

test('outside the video picks the outermost keyframe', () => {
  expect(snapToKeyframe(99, [0, 8, 16])).toBe(16);
});

test('returns nothing when there are no keyframes', () => {
  expect(snapToKeyframe(5, [])).toBeUndefined();
});
