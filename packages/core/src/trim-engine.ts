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

/** What is inside a video file. Codecs have their short technical names, such as `avc`. */
export type MediaInfo = {
  container: string;
  picture: {
    codec: string;
    width: number;
    height: number;
    fps: number;
    isHdr: boolean;
    /** Bits per color: 8 in ordinary video, usually 10 in HDR. Empty when the file does not say. */
    bitDepth: number | undefined;
  };
  /** Empty when the video is silent. */
  sound: { codec: string; channels: number; sampleRate: number } | undefined;
};

/** What the clip will be, and where it will be made. On the server means that the file is uploaded. */
export type TrimPlan = MediaInfo & { place: 'browser' | 'server' };

export type TrimResult = { file: Blob; extension: 'mp4' | 'webm' };

/**
 * All engines do the same job in different ways. An engine either does exactly what was asked
 * or fails: it never changes the mode, drops the sound or moves the boundaries silently.
 */
export type TrimEngine = {
  /** What the clip will be, before any work. Refuses if this mode cannot handle this file. */
  plan: (file: Blob, mode: Mode) => Promise<TrimPlan>;
  trim: (request: TrimRequest) => Promise<TrimResult>;
};

export type RefusalReason =
  /** The file cannot be read, or there is no video in it. */
  | 'unreadable'
  /** Fast: the picture or the sound cannot be copied as it is. */
  | 'cannot-copy'
  /** Hybrid: a copied part of this file cannot be joined with a re-encoded one. */
  | 'cannot-join'
  /** Hybrid: this engine does not have it, whatever the file is. */
  | 'no-hybrid'
  /** Precise: the engine cannot decode or encode the picture or the sound. */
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
