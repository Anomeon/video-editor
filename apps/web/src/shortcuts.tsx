import { Keyboard } from 'lucide-react';
import { useEffect, useEffectEvent, type RefObject, useRef } from 'react';
import { useLocale } from './locales/locale.tsx';
import { Button } from './ui/button.tsx';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover.tsx';

export const KEYCAP =
  'rounded-[5px] border border-white/[.14] bg-linear-to-b from-white/[.12] to-white/[.04] font-medium text-foreground/80';

const [COMMAND, OPTION] = /Mac|iP/.test(navigator.userAgent) ? ['⌘', '⌥'] : ['Ctrl', 'Alt'];

export function ShortcutList() {
  const { text } = useLocale();
  const shortcuts = [
    { action: text.playPause, keys: [text.space] },
    { action: text.startHere, keys: ['I'] },
    { action: text.endHere, keys: ['O'] },
    { action: text.nextFrame, keys: ['←', '→'] },
    { action: text.bySecond, keys: ['⇧', '←', '→'] },
    { action: text.moveClip, keys: [OPTION, '←', '→'] },
    { action: text.undo, keys: [COMMAND, 'Z'] },
    { action: text.leave, keys: ['Esc'] },
  ];
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-lg"
            className="text-muted-foreground pointer-coarse:hidden"
            aria-label={text.shortcuts}
          />
        }
      >
        <Keyboard />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 gap-0 p-1.5">
        <dl className="text-[13px]">
          {shortcuts.map(({ action, keys }) => (
            <div key={action} className="flex items-center justify-between gap-4 px-2 py-1.5">
              <dt className="text-muted-foreground">{action}</dt>
              <dd className="flex gap-1">
                {keys.map((key) => (
                  <kbd
                    key={key}
                    className={`grid h-5.5 min-w-5.5 place-items-center px-1.5 font-sans text-xs ${KEYCAP}`}
                  >
                    {key}
                  </kbd>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </PopoverContent>
    </Popover>
  );
}

export type Shortcuts = {
  togglePlay: () => void;
  takeEdge: (edge: 'start' | 'end') => void;
  stepPlayhead: (direction: 1 | -1, big: boolean) => void;
  stepClip: (direction: 1 | -1, big: boolean) => void;
  undo: () => void;
  /** Leaves the current step. Returns false when there is nothing to leave. */
  leave: () => boolean;
};

/** Returns a ref that tells whether the user is on the keyboard right now. */
export function useShortcuts(actions: Shortcuts): RefObject<boolean> {
  const onKeyboard = useRef(false);

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    onKeyboard.current = true;
    const target = event.target instanceof Element ? event.target : document.body;
    if (event.defaultPrevented || target.matches('input')) return;
    const { key, code, altKey, shiftKey } = event;
    const command = event.metaKey || event.ctrlKey;
    const direction = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : undefined;

    if (key === 'Escape') {
      if (actions.leave()) event.preventDefault();
    } else if (command && code === 'KeyZ') {
      event.preventDefault();
      actions.undo();
    } else if (command) {
      return;
    } else if (altKey) {
      if (!direction) return;
      event.preventDefault();
      actions.stepClip(direction, shiftKey);
    } else if (code === 'Space') {
      // A focused button handles Space itself.
      if (target.closest('button')) return;
      event.preventDefault();
      actions.togglePlay();
    } else if (code === 'KeyI') {
      actions.takeEdge('start');
    } else if (code === 'KeyO') {
      actions.takeEdge('end');
    } else if (direction && !target.closest('[role=group],[role=slider]')) {
      event.preventDefault();
      actions.stepPlayhead(direction, shiftKey);
    }
  });

  useEffect(() => {
    const listeners = new AbortController();
    const { signal } = listeners;
    addEventListener('keydown', onKey, { signal });
    addEventListener('pointerdown', () => (onKeyboard.current = false), { signal, capture: true });
    // A button clicked with the mouse must not swallow the next Space.
    addEventListener(
      'click',
      ({ detail, target }) => {
        if (detail > 0 && target instanceof Element) target.closest('button')?.blur();
      },
      { signal },
    );
    return () => listeners.abort();
  }, []);

  return onKeyboard;
}
