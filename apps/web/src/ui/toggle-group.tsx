import { Toggle } from '@base-ui/react/toggle';
import { ToggleGroup as Group } from '@base-ui/react/toggle-group';

export const ToggleGroup = Group;

export function ToggleGroupItem(props: Toggle.Props) {
  return (
    <Toggle
      className="inline-flex h-full shrink-0 items-center justify-center rounded-[6px] px-3 text-[13px] font-medium whitespace-nowrap text-muted-foreground transition-all outline-none hover:bg-muted hover:text-foreground focus-visible:z-10 focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-pressed:bg-white/15 aria-pressed:text-foreground"
      {...props}
    />
  );
}
