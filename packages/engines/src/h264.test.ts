import { describe, expect, it } from 'vite-plus/test';
import { readSettings, resetsDecoder, rewriteFrame } from './h264.ts';

const SEQUENCE = [0x67, 1, 2];
const PICTURE = [0x68, 3];
const avcC = (lengthSize: number) =>
  new Uint8Array([
    1,
    100,
    0,
    30,
    0xfc + lengthSize - 1,
    0xe1,
    0,
    3,
    ...SEQUENCE,
    1,
    0,
    2,
    ...PICTURE,
  ]);

describe('H.264 settings', () => {
  it('reads both kinds of parameter sets', () => {
    const settings = readSettings(avcC(4));
    expect(settings.lengthSize).toBe(4);
    expect(settings.parameterSets.map((set) => [...set])).toEqual([SEQUENCE, PICTURE]);
  });

  it('puts the settings into a keyframe, after the delimiter', () => {
    const frame = new Uint8Array([0, 2, 0x09, 0x10, 0, 2, 0x65, 7]);
    expect([...rewriteFrame(frame, readSettings(avcC(2)), true, 4)]).toEqual(
      [[0x09, 0x10], SEQUENCE, PICTURE, [0x65, 7]].flatMap((unit) => [
        0,
        0,
        0,
        unit.length,
        ...unit,
      ]),
    );
  });

  it('leaves other frames without settings', () => {
    const frame = new Uint8Array([0, 0, 0, 2, 0x41, 7]);
    expect(rewriteFrame(frame, readSettings(avcC(4)), false, 4)).toEqual(frame);
  });

  it('tells a full reset from an ordinary keyframe', () => {
    const settings = readSettings(avcC(4));
    expect(resetsDecoder(new Uint8Array([0, 0, 0, 2, 0x65, 7]), settings)).toBe(true);
    expect(resetsDecoder(new Uint8Array([0, 0, 0, 2, 0x41, 7]), settings)).toBe(false);
  });
});
