import { snapToKeyframe, type Edge, type Range } from '@video-editor/core';
import { cn } from 'cn';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { FilmStrip } from './film-strip.tsx';
import { useLocale } from './locales/locale.tsx';
import type { Video } from './video.ts';

type Props = {
  video: Video;
  thumbnails: HTMLCanvasElement[];
  /** The visible part of the video. */
  view: Range;
  /** What the user asked for. */
  marks: Range;
  /** What the clip really gets. */
  clip: Range;
  time: number;
  fast: boolean;
  state: 'edit' | 'locked' | 'result';
  progress: number | undefined;
  onSeek: (time: number) => void;
  /** An edge or the clip is about to move. */
  onGrab: () => void;
  onMoveEdge: (edge: Edge, time: number) => void;
  onMoveClip: (start: number, length: number) => void;
  onStepEdge: (edge: Edge, direction: 1 | -1, big: boolean) => void;
};

/** `offset` is the distance from the pointer to the dragged thing, `from` is where the press began. */
type Drag = { what: Edge | 'playhead' | 'clip'; offset: number; from: number; length: number };

const EDGES = ['start', 'end'] as const;
/** A press becomes a drag after this many pixels, so a plain click still seeks. */
const DRAG_THRESHOLD = 5;
/** Closer lines, as in an hour-long video, would hide the picture. The marks still snap. */
const MIN_LINE_GAP = 6;

export function Timeline(props: Props) {
  const { video, view, marks, clip, time, fast, state, progress } = props;
  const locale = useLocale();
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag>(undefined);
  const dragging = useRef(false);
  const [width, setWidth] = useState(0);
  const [slidingClip, setSlidingClip] = useState(false);
  const [hover, setHover] = useState<number>();
  const editing = state === 'edit';
  const span = view.end - view.start;
  const percent = (at: number) => `${((at - view.start) / span) * 100}%`;
  const clipBox = { left: percent(clip.start), right: `calc(100% - ${percent(clip.end)})` };

  useEffect(() => {
    if (!box.current) return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  /** May be outside the video: a clip grabbed by its end is dragged past the edge. */
  const timeAt = (x: number) => {
    const { left, width: size } = box.current!.getBoundingClientRect();
    return view.start + ((x - left) / size) * span;
  };
  const showsLines = fast && editing && width / video.keyframes.length >= MIN_LINE_GAP;
  const snap = (at: number) => (fast && editing ? (snapToKeyframe(at, video.keyframes) ?? at) : at);

  const press = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || state === 'locked' || !(event.target instanceof Element)) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const at = timeAt(event.clientX);
    const part = event.target.closest<HTMLElement>('[data-part]')?.dataset['part'];
    const start = { from: event.clientX, length: clip.end - clip.start };
    dragging.current = false;
    if (part === 'start' || part === 'end') {
      props.onGrab();
      dragging.current = true;
      drag.current = { ...start, what: part, offset: at - clip[part] };
      event.target.closest<HTMLElement>('[role=slider]')?.focus({ preventScroll: true });
    } else if (part === 'playhead') {
      drag.current = { ...start, what: 'playhead', offset: at - time };
    } else if (part === 'clip') {
      drag.current = { ...start, what: 'clip', offset: at - clip.start };
    } else {
      drag.current = { ...start, what: 'playhead', offset: 0 };
      props.onSeek(snap(at));
    }
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current) {
      const onEdge = event.target instanceof Element && event.target.closest('[role=slider]');
      const shows = event.pointerType === 'mouse' && state !== 'locked' && !onEdge;
      setHover(shows ? Math.min(view.end, Math.max(view.start, timeAt(event.clientX))) : undefined);
      return;
    }
    setHover(undefined);
    if (!dragging.current) {
      if (Math.abs(event.clientX - current.from) < DRAG_THRESHOLD) return;
      dragging.current = true;
      if (current.what === 'clip') {
        props.onGrab();
        setSlidingClip(true);
      }
    }
    const at = timeAt(event.clientX) - current.offset;
    if (current.what === 'clip') props.onMoveClip(at, current.length);
    else if (current.what === 'playhead') props.onSeek(at);
    else props.onMoveEdge(current.what, at);
  };

  const release = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.what === 'clip' && !dragging.current) {
      props.onSeek(snap(timeAt(event.clientX)));
    }
    cancel();
  };
  const cancel = () => {
    drag.current = undefined;
    setSlidingClip(false);
  };

  const bubble = (at: number) => ({
    // Stays inside the strip at both ends.
    style: { left: Math.min(width - 26, Math.max(26, ((at - view.start) / span) * width)) },
    // The result is a separate file, so its time starts from zero.
    children: locale.time(at - (state === 'result' ? clip.start : 0)),
  });
  const bubbleClass =
    'absolute bottom-full mb-2 -translate-x-1/2 rounded-[5px] px-1.5 py-0.5 text-xs font-medium tabular-nums';

  return (
    <div className="min-w-0 flex-1 px-3.5 select-none">
      <div
        ref={box}
        data-testid="timeline"
        className="relative h-14 cursor-pointer touch-none"
        onPointerDown={press}
        onPointerMove={move}
        onPointerUp={release}
        onPointerCancel={cancel}
        onPointerLeave={() => setHover(undefined)}
      >
        <FilmStrip
          video={video}
          view={view}
          width={width}
          thumbnails={props.thumbnails}
          className={cn('size-full bg-muted', state === 'result' ? 'rounded-lg' : 'rounded-[5px]')}
        />
        {state !== 'result' && (
          <>
            <div
              className="pointer-events-none absolute inset-y-0 left-0 rounded-l-[5px] bg-background/70"
              style={{ width: clipBox.left }}
            />
            <div
              className="pointer-events-none absolute inset-y-0 right-0 rounded-r-[5px] bg-background/70"
              style={{ left: percent(clip.end) }}
            />
            {progress !== undefined && (
              <div
                className="pointer-events-none absolute inset-y-0 bg-clip/45"
                style={{
                  left: clipBox.left,
                  width: `${((clip.end - clip.start) / span) * progress * 100}%`,
                }}
              />
            )}
            <div
              className="pointer-events-none absolute -inset-y-[3px] z-10 border-y-[3px] border-clip"
              style={clipBox}
            />
          </>
        )}
        {showsLines &&
          video.keyframes.map((keyframe) => (
            <i
              key={keyframe}
              data-testid="keyframe"
              className="pointer-events-none absolute top-0 -bottom-2 w-px -translate-x-1/2 bg-white/80"
              style={{ left: percent(keyframe) }}
            />
          ))}
        {fast &&
          editing &&
          EDGES.filter((edge) => Math.abs(marks[edge] - clip[edge]) > 0.02).map((edge) => (
            <i
              key={edge}
              data-testid="wanted-mark"
              className="pointer-events-none absolute -inset-y-[3px] z-10 border-l-2 border-dashed border-clip"
              style={{ left: percent(marks[edge]) }}
            />
          ))}
        {editing && clip.end - clip.start < video.duration - 0.02 && (
          <div
            data-part="clip"
            className={cn(
              'absolute inset-y-0 z-10',
              slidingClip ? 'cursor-grabbing' : 'cursor-grab',
            )}
            style={clipBox}
          />
        )}
        {hover !== undefined && (
          <div
            className="pointer-events-none absolute inset-y-0 z-10 w-px bg-white/60"
            style={{ left: percent(hover) }}
          />
        )}
        <div
          className="pointer-events-none absolute -top-2 -bottom-1 z-10 w-0.5 -translate-x-1/2 rounded-full bg-white shadow-[0_0_0_1px_rgb(0_0_0/.5)]"
          style={{ left: percent(time) }}
        />
        <span
          data-part="playhead"
          data-testid="playhead"
          className={cn(
            bubbleClass,
            'z-20 bg-white text-black',
            state !== 'locked' && 'cursor-ew-resize',
          )}
          {...bubble(time)}
        />
        {hover !== undefined && (
          <span
            className={cn(bubbleClass, 'pointer-events-none z-30 bg-neutral-700 text-white')}
            {...bubble(hover)}
          />
        )}
        {state !== 'result' &&
          EDGES.map((edge) => (
            <EdgeHandle
              key={edge}
              edge={edge}
              left={percent(clip[edge])}
              time={clip[edge]}
              duration={video.duration}
              enabled={editing}
              onStep={props.onStepEdge}
            />
          ))}
      </div>
    </div>
  );
}

type EdgeHandleProps = {
  edge: Edge;
  left: string;
  time: number;
  duration: number;
  enabled: boolean;
  onStep: Props['onStepEdge'];
};

/** The visible grip is narrow, the area that reacts to the pointer is wider. */
function EdgeHandle({ edge, left, time, duration, enabled, onStep }: EdgeHandleProps) {
  const locale = useLocale();
  const isStart = edge === 'start';
  return (
    <div
      role="slider"
      data-part={edge}
      tabIndex={enabled ? 0 : -1}
      aria-label={isStart ? locale.text.clipStart : locale.text.clipEnd}
      aria-valuemin={0}
      aria-valuemax={duration}
      aria-valuenow={time}
      aria-valuetext={locale.time(time)}
      onKeyDown={(event) => {
        if (event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
        event.preventDefault();
        onStep(edge, event.key === 'ArrowLeft' ? -1 : 1, event.shiftKey);
      }}
      className={cn(
        'group absolute -inset-y-[3px] z-20 w-9 cursor-ew-resize touch-none outline-none',
        isStart ? '-translate-x-[32px]' : '-translate-x-1',
      )}
      style={{ left }}
    >
      <span
        className={cn(
          'absolute inset-y-0 flex w-3.5 items-center justify-center bg-clip text-black group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-white',
          isStart ? 'left-[18px] rounded-l-lg' : 'left-1 rounded-r-lg',
        )}
      >
        <svg
          viewBox="0 0 6 14"
          className="h-3.5 w-1.5 fill-none stroke-current stroke-2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={isStart ? 'M5 1 1 7l4 6' : 'M1 1l4 6-4 6'} />
        </svg>
      </span>
    </div>
  );
}
