import type { Mode, Range } from './clip.ts';

export type TrimRequest = {
  file: Blob;
  /** In Fast the start and the end are already on keyframes. */
  clip: Range;
  mode: Mode;
  signal: AbortSignal;
  /** Receives a share from 0 to 1. */
  onProgress: (share: number) => void;
};

export type TrimResult = { file: Blob; extension: 'mp4' | 'webm' };

/**
 * All engines do the same job in different ways. An engine either does exactly what was asked
 * or fails: it never changes the mode, drops the sound or moves the boundaries silently.
 */
export type TrimEngine = { trim: (request: TrimRequest) => Promise<TrimResult> };

export type RefusalReason =
  /** The file cannot be read, or there is no video in it. */
  | 'unreadable'
  /** Fast: the picture or the sound cannot be copied as it is. */
  | 'cannot-copy'
  /** Hybrid: a copied part of this file cannot be joined with a re-encoded one. */
  | 'cannot-join'
  /** Precise: this browser cannot decode or encode the picture or the sound. */
  | 'cannot-encode';

/** The engine cannot do this job at all, so trying again will not help. */
export class TrimRefusal extends Error {
  override name = 'TrimRefusal';
  readonly reason: RefusalReason;
  constructor(reason: RefusalReason) {
    super(`Trimming refused: ${reason}`);
    this.reason = reason;
  }
}
