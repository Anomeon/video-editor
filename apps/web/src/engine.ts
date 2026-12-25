import type { TrimEngine } from '@video-editor/core';

/** For developers: `?engine=server` sends the file to our server instead of trimming in the browser. */
export const usesServer = new URLSearchParams(location.search).get('engine') === 'server';

/** The engines are large, so they load only when there is something to trim. */
export async function loadEngine(): Promise<TrimEngine> {
  const { mediabunnyEngine, serverEngine } = await import('@video-editor/engines');
  return usesServer ? serverEngine : mediabunnyEngine;
}
