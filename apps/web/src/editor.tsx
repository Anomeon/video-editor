import {
  INSIDE_FRAME,
  moveClip,
  TrimRefusal,
  moveEdge,
  resolveClip,
  stepClip,
  stepEdge,
  type Edge,
  type Mode,
  type Range,
  type RefusalReason,
} from '@video-editor/core';
import { FolderOpen, Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { EditBar, ErrorBar, ExportBar, ResultBar } from './bars.tsx';
import { Details } from './details.tsx';
import { loadEngine, loadPlans, type EngineChoice, type Plans } from './engine.ts';
import { LocaleSwitch, useLocale } from './locales/locale.tsx';
import { OnKeyboard } from './main-button.tsx';
import { ShortcutList, useShortcuts } from './shortcuts.tsx';
import { Timeline } from './timeline.tsx';
import { Button } from './ui/button.tsx';
import { Kbd } from './ui/kbd.tsx';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './ui/tooltip.tsx';
import { readThumbnails, type Video } from './video.ts';

type Step = 'edit' | 'export' | 'error' | 'result';
type Result = { url: string; name: string; size: number };
type Edit = { marks: Range; mode: Mode };
type Props = {
  video: Video;
  engine: EngineChoice;
  notice: ReactNode;
  onEngine: (engine: EngineChoice) => void;
  onOpen: () => void;
};

/** Quicker exports never flash a progress bar. */
const PROGRESS_DELAY = 500;
const UNDO_LIMIT = 100;

const isSame = (a: Edit, b: Edit) =>
  a.mode === b.mode && a.marks.start === b.marks.start && a.marks.end === b.marks.end;

/** Everything after a video is open. Mounted anew for each video. */
export function Editor({ video, engine, notice, onEngine, onOpen }: Props) {
  const locale = useLocale();
  const { text } = locale;
  const { duration, fps } = video;
  const [thumbnails, setThumbnails] = useState<HTMLCanvasElement[]>([]);
  const [plans, setPlans] = useState<{ engine: EngineChoice; plans: Plans }>();
  const [marks, setMarks] = useState<Range>({ start: 0, end: duration });
  const [mode, setMode] = useState<Mode>('precise');
  const [step, setStep] = useState<Step>('edit');
  const [progress, setProgress] = useState<number>();
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState<'video' | 'clip'>();
  const [result, setResult] = useState<Result>();
  const [failure, setFailure] = useState<RefusalReason>();
  const [view, zoomTo] = useZoom({ start: 0, end: duration });
  const player = useRef<HTMLVideoElement>(null);
  const history = useRef<Edit[]>([]);
  const job = useRef<AbortController>(undefined);

  const clip = resolveClip(marks, mode, video);
  const editing = step === 'edit';
  const whole = { start: 0, end: duration };
  /** The part that can be watched: after the export only the result is left. */
  const watchable = result ? clip : whole;
  /** The player shows the result itself, and there the clip starts at zero. */
  const playerStart = watchable.start;

  useEffect(() => readThumbnails(video, setThumbnails), [video]);
  useEffect(() => {
    let isCurrent = true;
    loadPlans(video.file, engine)
      .then((loaded) => isCurrent && setPlans({ engine, plans: loaded }))
      // Trimming may still work, and if not, it says why.
      .catch((error: unknown) => console.warn('Could not plan the clip', error));
    return () => {
      isCurrent = false;
    };
  }, [video, engine]);
  useEffect(() => () => job.current?.abort(), []);
  useEffect(() => () => result && URL.revokeObjectURL(result.url), [result]);

  const showFrame = (at: number) => {
    setTime(at);
    if (!player.current) return;
    const last = watchable.end - playerStart - 0.01;
    player.current.currentTime = Math.min(at - playerStart + INSIDE_FRAME, last);
  };
  const seek = (at: number) => showFrame(Math.min(watchable.end, Math.max(watchable.start, at)));
  const pause = () => {
    setPlaying(undefined);
    player.current?.pause();
  };

  const remember = () => {
    history.current.push({ marks, mode });
    history.current.splice(0, history.current.length - UNDO_LIMIT);
  };
  /** Applies an edit and shows the frame at the edge that moved. */
  const apply = (edit: Edit, edge: Edge) => {
    pause();
    setMarks(edit.marks);
    setMode(edit.mode);
    showFrame(resolveClip(edit.marks, edit.mode, video)[edge]);
  };
  const setEdge = (edge: Edge, at: number) => {
    if (!editing) return;
    remember();
    apply({ marks: moveEdge(marks, edge, at, mode, video), mode }, edge);
  };
  const chooseMode = (next: Mode) => {
    if (next === mode) return;
    remember();
    apply({ marks, mode: next }, 'start');
  };
  const undo = () => {
    if (!editing) return;
    // Some steps changed nothing: a grabbed edge that did not move, a step at the end of the video.
    let previous = history.current.pop();
    while (previous && isSame(previous, { marks, mode })) previous = history.current.pop();
    if (previous) apply(previous, 'start');
  };

  const togglePlay = (what: 'video' | 'clip') => {
    if (step === 'export' || !player.current) return;
    if (playing === what) {
      pause();
      return;
    }
    if (what === 'clip') showFrame(clip.start);
    else if (time >= watchable.end - 0.05) showFrame(watchable.start);
    setPlaying(what);
    player.current.play().catch(pause);
  };
  useEffect(() => {
    if (!playing) return undefined;
    const end = playing === 'clip' ? clip.end : watchable.end;
    let frame = requestAnimationFrame(function tick() {
      const current = player.current;
      if (!current) return;
      if (!current.seeking) {
        const now = current.currentTime + playerStart;
        setTime(Math.min(now, end));
        if (current.ended || now >= end - 0.01) {
          current.pause();
          setTime(end);
          setPlaying(undefined);
          return;
        }
      }
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, clip.end, watchable.end, playerStart]);

  const cut = async (next: Mode) => {
    const target = resolveClip(marks, next, video);
    const controller = new AbortController();
    const { signal } = controller;
    // The bar appears on time even if the engine has reported nothing yet.
    let share = 0;
    let isShown = false;
    const delay = setTimeout(() => {
      isShown = true;
      setProgress(share);
    }, PROGRESS_DELAY);
    job.current = controller;
    pause();
    setMode(next);
    setStep('export');
    setProgress(undefined);
    try {
      const { trim } = await loadEngine(engine);
      const trimmed = await trim({
        file: video.file,
        clip: target,
        mode: next,
        signal,
        onProgress: (reported) => {
          share = reported;
          if (isShown) setProgress(share);
        },
      });
      if (signal.aborted) return;
      setResult({
        url: URL.createObjectURL(trimmed.file),
        name: `${video.name.replace(/\.[^.]+$/, '')}-clip.${trimmed.extension}`,
        size: trimmed.file.size,
      });
      setStep('result');
      setTime(target.start);
      zoomTo(target);
    } catch (error) {
      if (signal.aborted) return;
      console.warn('Trimming failed', error);
      setFailure(error instanceof TrimRefusal ? error.reason : undefined);
      setStep('error');
    } finally {
      clearTimeout(delay);
    }
  };
  const back = () => {
    job.current?.abort();
    pause();
    if (result) zoomTo(whole);
    setResult(undefined);
    setStep('edit');
    showFrame(clip.start);
  };

  const onKeyboard = useShortcuts({
    undo,
    togglePlay: () => togglePlay('video'),
    takeEdge: (edge) => setEdge(edge, time),
    stepPlayhead: (direction, big) => {
      if (step === 'export') return;
      pause();
      seek(time + direction * (big ? 1 : 1 / fps));
    },
    stepClip: (direction, big) => {
      if (!editing) return;
      remember();
      apply({ marks: stepClip(marks, direction, big, mode, video), mode }, 'start');
    },
    leave: () => {
      if (editing) return false;
      back();
      return true;
    },
  });

  return (
    <TooltipProvider delay={400}>
      <OnKeyboard value={onKeyboard}>
        <main className="relative flex min-h-svh flex-col bg-black">
          <header className="grid h-11 grid-cols-[1fr_auto_1fr] items-center gap-3 px-3">
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    className="text-muted-foreground pointer-coarse:size-11"
                    aria-label={text.openAnother}
                    onClick={onOpen}
                  />
                }
              >
                <FolderOpen />
              </TooltipTrigger>
              <TooltipContent side="bottom">{text.openAnother}</TooltipContent>
            </Tooltip>
            <h1 className="truncate text-[13px] font-medium">{video.name}</h1>
            <div className="flex items-center gap-2 justify-self-end text-[13px] text-muted-foreground tabular-nums">
              {locale.time(watchable.end - watchable.start)}
              <div className="flex items-center">
                <LocaleSwitch />
                <ShortcutList />
              </div>
            </div>
          </header>
          <div className="relative min-h-52 flex-1">
            {notice}
            <video
              ref={player}
              src={result?.url ?? video.url}
              playsInline
              className="absolute inset-0 size-full object-contain"
              onLoadedData={() => showFrame(time)}
              onClick={() => togglePlay('video')}
            />
          </div>
          <footer className="overflow-x-clip border-t bg-background px-3 pt-9 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4 sm:pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="flex gap-2">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <Button
                      variant="secondary"
                      className="h-14 w-12 rounded-lg border-border bg-card hover:bg-secondary [&_svg]:size-5!"
                      disabled={step === 'export'}
                      aria-label={playing === 'video' ? text.pause : text.play}
                      onClick={() => togglePlay('video')}
                    />
                  }
                >
                  {playing === 'video' ? (
                    <Pause className="fill-current" />
                  ) : (
                    <Play className="fill-current" />
                  )}
                </TooltipTrigger>
                <TooltipContent>
                  {playing === 'video' ? text.pause : text.play} <Kbd>{text.space}</Kbd>
                </TooltipContent>
              </Tooltip>
              <Timeline
                video={video}
                thumbnails={thumbnails}
                view={view}
                marks={marks}
                clip={clip}
                time={time}
                fast={mode === 'fast'}
                state={editing ? 'edit' : step === 'result' ? 'result' : 'locked'}
                progress={step === 'export' ? progress : undefined}
                onSeek={(at) => {
                  pause();
                  seek(at);
                }}
                onGrab={remember}
                onMoveEdge={(edge, at) =>
                  apply({ marks: moveEdge(marks, edge, at, mode, video), mode }, edge)
                }
                onMoveClip={(start, length) =>
                  apply({ marks: moveClip(start, length, mode, video), mode }, 'start')
                }
                onStepEdge={(edge, direction, big) => {
                  remember();
                  apply({ marks: stepEdge(marks, edge, direction, big, mode, video), mode }, edge);
                }}
              />
            </div>
            <div className="mt-4 flex min-h-9.5 items-center">
              {step === 'error' ? (
                <ErrorBar
                  mode={mode}
                  failure={failure}
                  onBack={back}
                  onRetry={(next) => void cut(next)}
                />
              ) : step === 'result' && result ? (
                <ResultBar
                  result={result}
                  length={clip.end - clip.start}
                  mode={mode}
                  onBack={back}
                />
              ) : step === 'export' && progress !== undefined ? (
                <ExportBar progress={progress} onCancel={back} />
              ) : (
                <EditBar
                  marks={marks}
                  clip={clip}
                  mode={mode}
                  disabled={!editing}
                  previewing={playing === 'clip'}
                  onEdge={setEdge}
                  onTakeEdge={(edge) => setEdge(edge, time)}
                  onPreview={() => togglePlay('clip')}
                  keyframes={video.keyframes}
                  onMode={chooseMode}
                  onCut={() => void cut(mode)}
                />
              )}
            </div>
            <Details
              video={video}
              engine={engine}
              // After a switch the old plans are about the other engine.
              plans={plans?.engine === engine ? plans.plans : undefined}
              mode={mode}
              clip={clip}
              clipSize={result?.size}
              disabled={!editing}
              onEngine={onEngine}
            />
          </footer>
        </main>
      </OnKeyboard>
    </TooltipProvider>
  );
}

/** The visible part of the timeline and a way to change it smoothly. */
function useZoom(initial: Range): [Range, (to: Range) => void] {
  const [view, setView] = useState(initial);
  const frame = useRef(0);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const zoomTo = (to: Range) => {
    cancelAnimationFrame(frame.current);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setView(to);
      return;
    }
    const startedAt = performance.now();
    const tick = () => {
      const share = Math.min(1, (performance.now() - startedAt) / 380);
      const eased = 1 - (1 - share) ** 3;
      setView({
        start: view.start + (to.start - view.start) * eased,
        end: view.end + (to.end - view.end) * eased,
      });
      if (share < 1) frame.current = requestAnimationFrame(tick);
    };
    tick();
  };
  return [view, zoomTo];
}
