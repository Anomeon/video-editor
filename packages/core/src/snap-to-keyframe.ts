/**
 * The keyframe nearest to `time`. Times are in seconds, keyframes may be in any order.
 * On a tie the earlier one wins: extra footage is better than lost footage.
 */
export function snapToKeyframe(time: number, keyframes: readonly number[]): number | undefined {
  let best: number | undefined;
  for (const keyframe of keyframes) {
    if (best === undefined) {
      best = keyframe;
      continue;
    }
    const distance = Math.abs(keyframe - time);
    const bestDistance = Math.abs(best - time);
    if (distance < bestDistance || (distance === bestDistance && keyframe < best)) best = keyframe;
  }
  return best;
}
