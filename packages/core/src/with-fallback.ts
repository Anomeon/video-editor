import { TrimRefusal, type TrimEngine } from './trim-engine.ts';

/** Only when `main` cannot re-encode. The other refusals are about the file or the mode itself. */
const isForSpare = (error: unknown) =>
  error instanceof TrimRefusal && error.reason === 'cannot-encode';

/**
 * Gives the job to `spare` when `main` says beforehand that it cannot do it. If `main` started and
 * broke on the way, the job fails: `spare` may upload the file, and nobody was told about that.
 */
export function withFallback(main: TrimEngine, spare: TrimEngine): TrimEngine {
  const choose = async (file: Blob, mode: Parameters<TrimEngine['plan']>[1]) => {
    try {
      return { engine: main, plan: await main.plan(file, mode) };
    } catch (error) {
      if (!isForSpare(error)) throw error;
      return { engine: spare, plan: await spare.plan(file, mode) };
    }
  };
  return {
    plan: async (file, mode) => (await choose(file, mode)).plan,
    trim: async (request) => (await choose(request.file, request.mode)).engine.trim(request),
  };
}
