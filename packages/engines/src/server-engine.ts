import {
  TrimRefusal,
  type MediaInfo,
  type Mode,
  type RefusalReason,
  type TrimEngine,
  type TrimPlan,
} from '@video-editor/core';
import { clipContainer, copiedCodecs, describe, ENCODED_BIT_DEPTH } from './describe.ts';
import { toFrames, withVideo } from './open-input.ts';

/** Answers of the server: `Created` in server/src/api.rs and `Status` in server/src/jobs.rs. */
type Created = { id: string };
type Status = { state: 'running'; progress: number } | { state: 'done' } | { state: 'failed' };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
const isCreated = (value: unknown): value is Created =>
  isObject(value) && typeof value['id'] === 'string';
const isStatus = (value: unknown): value is Status =>
  isObject(value) &&
  (value['state'] === 'done' ||
    value['state'] === 'failed' ||
    (value['state'] === 'running' && typeof value['progress'] === 'number'));

/** What ffmpeg is told to do, see `arguments` in server/src/ffmpeg.rs. */
function planOnServer(source: MediaInfo, mode: Mode): TrimPlan {
  if (mode === 'hybrid') throw new TrimRefusal('no-hybrid');
  const { container, extension } = clipContainer(source);
  const place = 'server';
  if (mode === 'fast') {
    copiedCodecs(source, extension, 'cannot-copy');
    return { ...source, container, place };
  }
  const isWebm = extension === 'webm';
  return {
    place,
    container,
    picture: {
      ...source.picture,
      codec: isWebm ? 'vp9' : 'avc',
      bitDepth: ENCODED_BIT_DEPTH,
    },
    // Opus always works at 48 kHz.
    sound: source.sound && {
      ...source.sound,
      ...(isWebm ? { codec: 'opus', sampleRate: 48_000 } : { codec: 'aac' }),
    },
  };
}

/** Uploads the file to our Rust server, which trims it with native ffmpeg. */
export const serverEngine: TrimEngine = {
  plan: (file, mode) =>
    withVideo(file, async (input, video) => planOnServer(await describe(input, video), mode)),

  trim: async ({ file, clip, mode, signal, onProgress }) => {
    const { exact, extension } = await withVideo(file, async (input, video) => {
      const source = await describe(input, video);
      planOnServer(source, mode);
      return { exact: await toFrames(clip, video), extension: clipContainer(source).extension };
    });

    const query = new URLSearchParams({
      start: String(exact.start),
      end: String(exact.end),
      mode,
      container: extension,
    });
    const created = await fetch(`/api/jobs?${query}`, {
      method: 'POST',
      // The server accepts only this type, so other sites cannot use it, see server/src/api.rs.
      headers: { 'content-type': 'application/octet-stream' },
      body: file,
      signal,
    });
    if (!created.ok) throw new Error(`The server did not take the job: ${created.status}`);
    const answer: unknown = await created.json();
    if (!isCreated(answer)) throw new Error('The server gave an unknown answer');
    const job = `/api/jobs/${answer.id}`;
    try {
      const refusal = mode === 'fast' ? 'cannot-copy' : 'cannot-encode';
      await finish(`${job}/events`, refusal, signal, onProgress);
      const response = await fetch(`${job}/clip`, { signal });
      if (!response.ok) throw new Error(`The server did not give the clip: ${response.status}`);
      return { file: await response.blob(), extension };
    } finally {
      // Stops ffmpeg after a cancellation, and deletes the files in any case. If this request is
      // lost, the server deletes them later by itself.
      void fetch(job, { method: 'DELETE', keepalive: true }).catch(() => undefined);
    }
  },
};

function finish(
  url: string,
  refusal: RefusalReason,
  signal: AbortSignal,
  onProgress: (share: number) => void,
): Promise<void> {
  const { promise, resolve, reject } = Promise.withResolvers<void>();
  const events = new EventSource(url);
  const cancel = () => reject(new DOMException('Cancelled', 'AbortError'));
  signal.addEventListener('abort', cancel);
  if (signal.aborted) cancel();
  events.addEventListener('message', ({ data }: MessageEvent<string>) => {
    const status: unknown = JSON.parse(data);
    if (!isStatus(status)) {
      reject(new Error('The server gave an unknown state'));
      return;
    }
    if (status.state === 'running') onProgress(status.progress);
    if (status.state === 'done') resolve();
    if (status.state === 'failed') reject(new TrimRefusal(refusal));
  });
  // The browser reconnects by itself, except when the job is gone.
  events.addEventListener('error', () => {
    if (events.readyState === EventSource.CLOSED) reject(new Error('The server lost the job'));
  });
  return promise.finally(() => {
    events.close();
    signal.removeEventListener('abort', cancel);
  });
}
