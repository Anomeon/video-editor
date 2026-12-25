import { parseTime } from '@video-editor/core';
import { useState } from 'react';
import { useLocale } from './locales/locale.tsx';
import { KEYCAP } from './shortcuts.tsx';
import { Button } from './ui/button.tsx';
import { Input } from './ui/input.tsx';
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip.tsx';

type Props = {
  id: string;
  label: string;
  hotkey: string;
  value: number;
  disabled: boolean;
  onCommit: (time: number) => void;
  onTake: () => void;
};

export function TimeField({ id, label, hotkey, value, disabled, onCommit, onTake }: Props) {
  const { text, time } = useLocale();
  // While the user types, the text is theirs. Anything that is not a time is dropped.
  const [draft, setDraft] = useState<string>();
  const commit = () => {
    const typed = draft === undefined ? undefined : parseTime(draft);
    setDraft(undefined);
    if (typed !== undefined) onCommit(typed);
  };
  return (
    <div className="flex h-8 items-center rounded-lg border bg-card pr-1 transition-colors focus-within:border-ring hover:border-white/20 pointer-coarse:h-11">
      <label htmlFor={id} className="pl-2.5 text-[13px] text-muted-foreground">
        {label}
      </label>
      <Input
        id={id}
        autoComplete="off"
        disabled={disabled}
        className="h-full w-[4.6rem] border-0 bg-transparent! px-2 text-[13px]! font-medium tabular-nums focus-visible:ring-0"
        value={draft ?? time(value)}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') setDraft(undefined);
        }}
      />
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              className={`${KEYCAP} text-xs hover:border-white/30 active:to-white/[.12] pointer-coarse:size-9`}
              aria-label={text.takeFrameFor(label)}
              onClick={onTake}
            />
          }
        >
          {hotkey}
        </TooltipTrigger>
        <TooltipContent>{text.takeFrame}</TooltipContent>
      </Tooltip>
    </div>
  );
}
