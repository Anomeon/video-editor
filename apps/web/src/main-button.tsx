import { createContext, use, useEffect, useRef, type ComponentProps, type RefObject } from 'react';
import { Button } from './ui/button.tsx';

const OnKeyboardContext = createContext<RefObject<boolean>>({ current: false });
/** Provides the ref from `useShortcuts`. */
export const OnKeyboard = OnKeyboardContext.Provider;

type Props = ComponentProps<typeof Button> & { waiting?: boolean };

/**
 * The main button of a step. When the step changes, the focused button disappears and this one takes
 * the focus over. Only for keyboard users: after a mouse click Space must play the video.
 */
export function MainButton({ waiting = false, ...props }: Props) {
  const ref = useRef<HTMLButtonElement>(null);
  const onKeyboard = use(OnKeyboardContext);
  useEffect(() => {
    if (waiting || !onKeyboard.current || document.activeElement !== document.body) return;
    ref.current?.focus({ preventScroll: true });
  }, [waiting, onKeyboard]);
  return <Button ref={ref} {...props} />;
}
