import { describe, expect, it } from 'vite-plus/test';
import { readBitDepth } from './bit-depth.ts';

describe('readBitDepth', () => {
  it.each([
    ['avc1.640028', 8],
    ['avc1.6e0028', 10],
    ['hvc1.1.6.L120.B0', 8],
    ['hvc1.2.4.L120.B0', 10],
    ['vp8', 8],
    ['vp09.00.10.08', 8],
    ['vp09.02.40.10.01', 10],
    ['av01.0.08M.10', 10],
  ])('reads %s', (codec, depth) => {
    expect(readBitDepth(codec)).toBe(depth);
  });

  it('does not guess', () => {
    expect(readBitDepth('hvc1.4.10.L120.B0')).toBeUndefined();
    expect(readBitDepth('apch')).toBeUndefined();
  });
});
