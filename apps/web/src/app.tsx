import { CircleAlert, X } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Editor } from './editor.tsx';
import { readEngineChoice, saveEngineChoice, type EngineChoice } from './engine.ts';
import { LocaleSwitch, useLocale } from './locales/locale.tsx';
import { Button } from './ui/button.tsx';
import { openVideo, type Video } from './video.ts';

export function App() {
  const { text } = useLocale();
  const [video, setVideo] = useState<Video>();
  const [engine, setEngine] = useState(readEngineChoice);
  const [refused, setRefused] = useState<string>();
  const [loading, setLoading] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const attempt = useRef(0);

  const open = async (file: File | undefined) => {
    if (!file) return;
    const id = ++attempt.current;
    setLoading(true);
    const opened = await openVideo(file).catch(() => undefined);
    // Another file was chosen while this one was loading.
    if (id !== attempt.current) {
      if (opened) URL.revokeObjectURL(opened.url);
      return;
    }
    setLoading(false);
    setRefused(opened ? undefined : file.name);
    if (!opened) return;
    if (video) URL.revokeObjectURL(video.url);
    setVideo(opened);
  };
  const dropping = useFileDrop((file) => void open(file));

  const refusal = refused !== undefined && (
    <div
      role="alert"
      className="absolute inset-x-4 top-4 z-30 mx-auto flex w-fit max-w-[calc(100%-2rem)] items-start gap-2.5 rounded-lg border bg-popover py-2 pr-1.5 pl-3 text-left text-[13px] shadow-lg"
    >
      <CircleAlert className="mt-1 size-4 shrink-0 text-destructive" />
      <p className="py-0.5">
        {text.refused(refused)} <span className="text-muted-foreground">{text.supported}</span>
      </p>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={text.close}
        onClick={() => setRefused(undefined)}
      >
        <X />
      </Button>
    </div>
  );
  const chooseEngine = (next: EngineChoice) => {
    setEngine(next);
    saveEngineChoice(next);
  };
  const choose = () => input.current?.click();

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="video/*"
        aria-label={text.file}
        hidden
        onChange={(event) => {
          void open(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
      {dropping && (
        <div className="pointer-events-none fixed inset-2 z-40 grid place-items-center rounded-xl border-2 border-clip bg-black/80 text-lg font-medium">
          {text.drop}
        </div>
      )}
      {video ? (
        <Editor
          key={video.url}
          video={video}
          engine={engine}
          notice={refusal}
          onEngine={chooseEngine}
          onOpen={choose}
        />
      ) : (
        <main className="relative flex min-h-svh flex-col items-center justify-center gap-7 bg-black p-6 text-center">
          <div className="absolute top-1.5 right-3">
            <LocaleSwitch />
          </div>
          {refusal}
          <div className="grid gap-2">
            <h1 className="text-2xl font-medium tracking-tight">{text.openTitle}</h1>
            <p className="max-w-xs text-sm text-pretty text-muted-foreground">
              {engine === 'server' ? text.openHintServer : text.openHint}
            </p>
          </div>
          <Button
            size="lg"
            className="h-9 px-4 text-[13px] pointer-coarse:h-11"
            disabled={loading}
            onClick={choose}
          >
            {loading ? text.opening : text.choose}
          </Button>
        </main>
      )}
    </>
  );
}

/** Lets the user drop a file anywhere on the page. Returns true while a file is over it. */
function useFileDrop(onDrop: (file: File | undefined) => void): boolean {
  const [over, setOver] = useState(false);
  const drop = useEffectEvent(onDrop);
  useEffect(() => {
    const listeners = new AbortController();
    const { signal } = listeners;
    // Moving between elements fires enter and leave in pairs.
    let depth = 0;
    const change = (event: DragEvent, step: 1 | -1) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      depth = Math.max(0, depth + step);
      setOver(depth > 0);
    };
    addEventListener('dragenter', (event) => change(event, 1), { signal });
    addEventListener('dragleave', (event) => change(event, -1), { signal });
    addEventListener('dragover', (event) => event.preventDefault(), { signal });
    addEventListener(
      'drop',
      (event) => {
        event.preventDefault();
        depth = 0;
        setOver(false);
        drop(event.dataTransfer?.files[0]);
      },
      { signal },
    );
    return () => listeners.abort();
  }, []);
  return over;
}
