import {
  TrimRefusal,
  withFallback,
  type Mode,
  type RefusalReason,
  type TrimEngine,
  type TrimPlan,
} from '@video-editor/core';

/** `auto` trims in the browser and turns to the server only for what the browser cannot do. */
export type EngineChoice = 'auto' | 'server';

const STORAGE_KEY = 'engine';

/** The browser may forbid storage. Then the choice lasts until the page is closed. */
export function readEngineChoice(): EngineChoice {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'server' ? 'server' : 'auto';
  } catch {
    return 'auto';
  }
}

export function saveEngineChoice(choice: EngineChoice) {
  try {
    localStorage.setItem(STORAGE_KEY, choice);
  } catch {
    // See readEngineChoice.
  }
}

/** The engines are large, so they load only when there is something to trim. */
export async function loadEngine(choice: EngineChoice): Promise<TrimEngine> {
  const { mediabunnyEngine, serverEngine } = await import('@video-editor/engines');
  return choice === 'server' ? serverEngine : withFallback(mediabunnyEngine, serverEngine);
}

/** What the clip will be in each mode, or why the mode does not work for this file. */
export type Plans = Record<Mode, TrimPlan | RefusalReason>;

export async function loadPlans(file: Blob, choice: EngineChoice): Promise<Plans> {
  const engine = await loadEngine(choice);
  const plan = (mode: Mode) =>
    engine.plan(file, mode).catch((error: unknown) => {
      if (error instanceof TrimRefusal) return error.reason;
      throw error;
    });
  const [precise, hybrid, fast] = await Promise.all([
    plan('precise'),
    plan('hybrid'),
    plan('fast'),
  ]);
  return { precise, hybrid, fast };
}
