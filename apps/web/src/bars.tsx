import {
  reencodedStart,
  type Edge,
  type Mode,
  type Range,
  type RefusalReason,
} from '@video-editor/core';
import { cn } from 'cn';
import { Check, CircleAlert, Pause, SquarePlay, Undo2 } from 'lucide-react';
import { useLocale } from './locales/locale.tsx';
import { MainButton } from './main-button.tsx';
import { TimeField } from './time-field.tsx';
import { Button } from './ui/button.tsx';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group.tsx';

// The row under the timeline. Every step replaces it as a whole, so nothing else on the screen moves.

const BUTTON = 'h-8 rounded-lg px-3.5 text-[13px] pointer-coarse:h-11';

type EditBarProps = {
  marks: Range;
  clip: Range;
  mode: Mode;
  keyframes: readonly number[];
  disabled: boolean;
  previewing: boolean;
  onEdge: (edge: Edge, time: number) => void;
  onTakeEdge: (edge: Edge) => void;
  onPreview: () => void;
  onMode: (mode: Mode) => void;
  onCut: () => void;
};

export function EditBar(props: EditBarProps) {
  const { text, time } = useLocale();
  const { marks, clip, mode, keyframes, disabled, previewing } = props;
  return (
    <div inert={disabled} className="flex flex-1 flex-wrap items-center gap-x-2 gap-y-2.5">
      <TimeField
        id="from"
        label={text.start}
        hotkey="I"
        value={clip.start}
        disabled={disabled}
        onCommit={(at) => props.onEdge('start', at)}
        onTake={() => props.onTakeEdge('start')}
      />
      <TimeField
        id="to"
        label={text.end}
        hotkey="O"
        value={clip.end}
        disabled={disabled}
        onCommit={(at) => props.onEdge('end', at)}
        onTake={() => props.onTakeEdge('end')}
      />
      <Button variant="ghost" className={BUTTON} onClick={props.onPreview}>
        {previewing ? <Pause data-icon="inline-start" /> : <SquarePlay data-icon="inline-start" />}
        {previewing ? text.pause : text.preview}
      </Button>
      <p
        aria-live="polite"
        className="min-w-48 flex-1 px-2 text-[13px] leading-snug text-muted-foreground lg:text-right"
      >
        <Hint {...{ marks, clip, mode, keyframes }} onRestore={() => props.onMode('precise')} />
      </p>
      <ToggleGroup
        aria-label={text.mode}
        className="flex h-8 w-fit items-center rounded-lg border bg-card p-0.5 pointer-coarse:h-11"
        value={[mode]}
        onValueChange={([value]) => {
          // Pressing the chosen button again gives an empty list. One mode is always on.
          if (value === 'precise' || value === 'hybrid' || value === 'fast') props.onMode(value);
        }}
      >
        <ToggleGroupItem value="precise">{text.precise}</ToggleGroupItem>
        <ToggleGroupItem value="hybrid">{text.hybrid}</ToggleGroupItem>
        <ToggleGroupItem value="fast">{text.fast}</ToggleGroupItem>
      </ToggleGroup>
      <MainButton waiting={disabled} className={cn(BUTTON, 'max-sm:flex-1')} onClick={props.onCut}>
        {text.trim} <span className="tabular-nums opacity-60">{time(clip.end - clip.start)}</span>
      </MainButton>
    </div>
  );
}

function HybridHint({ clip, keyframes }: { clip: Range; keyframes: readonly number[] }) {
  const { text, seconds } = useLocale();
  const reencoded = reencodedStart(clip, keyframes);
  if (reencoded >= clip.end - clip.start) return text.hybridAllHint;
  // Less than one digit after the point.
  return reencoded < 0.05 ? text.hybridNoneHint : text.hybridHint(seconds(reencoded));
}

type HintProps = {
  marks: Range;
  clip: Range;
  mode: Mode;
  keyframes: readonly number[];
  onRestore: () => void;
};

function Hint({ marks, clip, mode, keyframes, onRestore }: HintProps) {
  const { text, seconds } = useLocale();
  if (mode === 'precise') return text.preciseHint;
  if (mode === 'hybrid') return <HybridHint clip={clip} keyframes={keyframes} />;
  const start = clip.start - marks.start;
  const end = clip.end - marks.end;
  const shifts = [
    isShift(start) && text.movedStart(seconds(Math.abs(start)), start < 0),
    isShift(end) && text.movedEnd(seconds(Math.abs(end)), end < 0),
  ].filter((shift) => shift !== false);
  return (
    <>
      {shifts.length === 0 ? (
        text.fastHint
      ) : (
        <>
          {text.moved} {shifts.join(', ')}{' '}
          <Button
            variant="link"
            className="h-auto p-0! text-[13px] text-foreground underline decoration-white/30"
            onClick={onRestore}
          >
            {text.restore}
          </Button>
        </>
      )}
    </>
  );
}

const isShift = (seconds: number) => Math.abs(seconds) > 0.02;

export function ExportBar({ progress, onCancel }: { progress: number; onCancel: () => void }) {
  const { text } = useLocale();
  const percent = Math.round(progress * 100);
  return (
    <div className="flex flex-1 items-center gap-4">
      <p
        role="progressbar"
        aria-label={text.trimming}
        aria-valuenow={percent}
        className="text-[13px]"
      >
        {text.trimming} <span className="ml-1 text-muted-foreground tabular-nums">{percent}%</span>
      </p>
      <MainButton variant="secondary" className={cn(BUTTON, 'ml-auto')} onClick={onCancel}>
        {text.cancel}
      </MainButton>
    </div>
  );
}

type ErrorBarProps = {
  mode: Mode;
  /** Empty when the engine tried and something broke on the way. */
  failure: RefusalReason | undefined;
  onBack: () => void;
  onRetry: (mode: Mode) => void;
};

export function ErrorBar({ mode, failure, onBack, onRetry }: ErrorBarProps) {
  const { text } = useLocale();
  return (
    <div role="alert" className="flex flex-1 flex-wrap items-center gap-2">
      <CircleAlert className="size-4 shrink-0 text-destructive" />
      <p className="min-w-52 flex-1 text-[13px]">
        {text.failed}{' '}
        <span className="text-muted-foreground">
          {text.failures[failure ?? 'unexpected']} {text.marksKept}
        </span>
      </p>
      <Button variant="ghost" className={BUTTON} onClick={onBack}>
        {text.back}
      </Button>
      {mode !== 'precise' ? (
        <>
          <Button variant="secondary" className={BUTTON} onClick={() => onRetry(mode)}>
            {text.retry}
          </Button>
          <MainButton className={BUTTON} onClick={() => onRetry('precise')}>
            {text.retryPrecise}
          </MainButton>
        </>
      ) : (
        <MainButton className={BUTTON} onClick={() => onRetry('precise')}>
          {text.retry}
        </MainButton>
      )}
    </div>
  );
}

type ResultBarProps = {
  result: { url: string; name: string; size: number };
  length: number;
  mode: Mode;
  onBack: () => void;
};

export function ResultBar({ result, length, mode, onBack }: ResultBarProps) {
  const { text, time, fileSize } = useLocale();
  return (
    <div className="flex flex-1 flex-wrap items-center gap-2">
      <Check className="size-4 shrink-0 text-clip" />
      <p aria-live="polite" className="min-w-52 flex-1 text-[13px]">
        {text.ready} {time(length)}{' '}
        <span className="ml-1 text-muted-foreground">
          {fileSize(result.size)}. {mode === 'fast' ? text.readyFast : text.readyPrecise}
        </span>
      </p>
      <Button variant="ghost" className={BUTTON} onClick={onBack}>
        <Undo2 data-icon="inline-start" />
        {text.back}
      </Button>
      <MainButton
        className={BUTTON}
        nativeButton={false}
        render={<a href={result.url} download={result.name} />}
      >
        {text.download}
      </MainButton>
    </div>
  );
}
