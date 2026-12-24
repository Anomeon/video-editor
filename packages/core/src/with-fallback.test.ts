import { describe, expect, it } from 'vite-plus/test';
import { TrimRefusal, type RefusalReason, type TrimEngine, type TrimPlan } from './trim-engine.ts';
import { withFallback } from './with-fallback.ts';

const file = new Blob();
const request = {
  file,
  clip: { start: 0, end: 1 },
  mode: 'precise',
  signal: new AbortController().signal,
  onProgress: () => undefined,
} as const;

function fake(place: TrimPlan['place'], refusal?: RefusalReason, failure?: Error): TrimEngine {
  const picture = { codec: 'avc', width: 1, height: 1, fps: 25, isHdr: false, bitDepth: 8 };
  return {
    plan: async () => {
      if (refusal) throw new TrimRefusal(refusal);
      return { container: 'MP4', picture, sound: undefined, place };
    },
    trim: async () => {
      if (failure) throw failure;
      return { file: new Blob([place]), extension: 'mp4' };
    },
  };
}
const madeBy = async (engine: TrimEngine) => (await engine.trim(request)).file.text();

describe('withFallback', () => {
  it('uses the main engine while it can do the job', async () => {
    const engine = withFallback(fake('browser'), fake('server'));
    expect((await engine.plan(file, 'precise')).place).toBe('browser');
    expect(await madeBy(engine)).toBe('browser');
  });

  it('plans and trims with the spare one when the main one cannot re-encode', async () => {
    const engine = withFallback(fake('browser', 'cannot-encode'), fake('server'));
    expect((await engine.plan(file, 'precise')).place).toBe('server');
    expect(await madeBy(engine)).toBe('server');
  });

  it('keeps the other refusals', async () => {
    const engine = withFallback(fake('browser', 'cannot-join'), fake('server'));
    await expect(engine.plan(file, 'hybrid')).rejects.toMatchObject({ reason: 'cannot-join' });
  });

  it('never sends the file to the spare engine after a failure on the way', async () => {
    const engine = withFallback(fake('browser', undefined, new Error('Broken')), fake('server'));
    await expect(engine.trim(request)).rejects.toThrow('Broken');
  });
});
