import type { Mode } from '@video-editor/core';

type Job = { mode: Mode; signal: AbortSignal; onProgress: (share: number) => void };

/**
 * Stands in for a real engine until Mediabunny arrives, see #3. It takes time but creates no file.
 * Open the page with ?fail=fast or ?fail=precise to see that mode fail.
 */
export function pretendToTrim({ mode, signal, onProgress }: Job): Promise<void> {
  const length = mode === 'fast' ? 300 : 4500;
  const fails = new URLSearchParams(location.search).get('fail') === mode;
  const startedAt = performance.now();
  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      const share = Math.min(1, (performance.now() - startedAt) / length);
      onProgress(share);
      if (fails && share > 0.6) finish(() => reject(new Error('Asked to fail')));
      else if (share === 1) finish(resolve);
    }, 50);
    const cancel = () => finish(() => reject(new Error('Cancelled')));
    const finish = (settle: () => void) => {
      clearInterval(timer);
      signal.removeEventListener('abort', cancel);
      settle();
    };
    signal.addEventListener('abort', cancel);
  });
}
