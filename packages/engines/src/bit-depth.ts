/**
 * Bits per color from the full codec name, such as `hvc1.2.4.L120.B0`. HEVC and H.264 name a set of
 * features (a profile), VP9 and AV1 name the number itself.
 */
export function readBitDepth(codec: string): number | undefined {
  const [name, ...fields] = codec.split('.');
  switch (name) {
    case 'vp8':
      return 8;
    case 'avc1':
    case 'avc3': {
      const profile = Number.parseInt(fields[0]?.slice(0, 2) ?? '', 16);
      if ([66, 77, 88, 100].includes(profile)) return 8;
      return profile === 110 ? 10 : undefined;
    }
    case 'hvc1':
    case 'hev1':
      return { 1: 8, 2: 10 }[Number(fields[0])];
    case 'vp09':
    case 'av01':
      return fields[2] ? Number(fields[2]) : undefined;
    default:
      return undefined;
  }
}
