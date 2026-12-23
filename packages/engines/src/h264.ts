/**
 * An H.264 decoder needs settings (parameter sets) from the encoder that made the frames. MP4 keeps
 * them once for the whole file, but a joined clip comes from two encoders. So we also put
 * the settings inside every keyframe, and the decoder switches to them on the way.
 */
export type H264Settings = { parameterSets: Uint8Array[]; lengthSize: number };

const IDR = 5;
const ACCESS_UNIT_DELIMITER = 9;

/** Reads the `avcC` record, ISO/IEC 14496-15, 5.3.3.1. */
export function readSettings(description: AllowSharedBufferSource): H264Settings {
  const bytes = ArrayBuffer.isView(description)
    ? new Uint8Array(description.buffer, description.byteOffset, description.byteLength)
    : new Uint8Array(description);
  const parameterSets: Uint8Array[] = [];
  let offset = 5;
  // First the sequence sets, then the picture sets. The count of the first ones has 5 bits.
  for (const mask of [0x1f, 0xff]) {
    const count = bytes[offset]! & mask;
    offset += 1;
    for (let index = 0; index < count; index++) {
      const length = bytes[offset]! * 256 + bytes[offset + 1]!;
      parameterSets.push(bytes.slice(offset + 2, offset + 2 + length));
      offset += 2 + length;
    }
  }
  return { parameterSets, lengthSize: (bytes[4]! & 3) + 1 };
}

/** The frame as separate units, each without its length. */
function* readUnits(frame: Uint8Array, lengthSize: number): Generator<Uint8Array> {
  let offset = 0;
  while (offset + lengthSize < frame.length) {
    let length = 0;
    for (let index = 0; index < lengthSize; index++) length = length * 256 + frame[offset + index]!;
    offset += lengthSize;
    yield frame.subarray(offset, offset + length);
    offset += length;
  }
}

const typeOf = (unit: Uint8Array) => unit[0]! & 0x1f;

/** Not every keyframe resets the decoder. Only after a full reset can another encoder's frames go. */
export const resetsDecoder = (frame: Uint8Array, { lengthSize }: H264Settings) =>
  [...readUnits(frame, lengthSize)].some((unit) => typeOf(unit) === IDR);

/** Writes the frame again, with `outputLengthSize` and, for keyframes, with the settings inside. */
export function rewriteFrame(
  frame: Uint8Array,
  settings: H264Settings,
  isKeyframe: boolean,
  outputLengthSize: number,
): Uint8Array {
  const units = [...readUnits(frame, settings.lengthSize)];
  if (isKeyframe) {
    // The delimiter, if there is one, has to stay first.
    const position = units[0] && typeOf(units[0]) === ACCESS_UNIT_DELIMITER ? 1 : 0;
    units.splice(position, 0, ...settings.parameterSets);
  }
  const size = units.reduce((total, unit) => total + outputLengthSize + unit.length, 0);
  const result = new Uint8Array(size);
  let offset = 0;
  for (const unit of units) {
    for (let index = 0; index < outputLengthSize; index++) {
      result[offset + index] = Math.floor(unit.length / 256 ** (outputLengthSize - 1 - index));
    }
    result.set(unit, offset + outputLengthSize);
    offset += outputLengthSize + unit.length;
  }
  return result;
}
