import {
  effectiveMode,
  reencodedStart,
  type MediaInfo,
  type Mode,
  type Range,
} from '@video-editor/core';
import { cn } from 'cn';
import { CircleAlert } from 'lucide-react';
import type { EngineChoice, Plans } from './engine.ts';
import { useLocale } from './locales/locale.tsx';
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group.tsx';
import type { Video } from './video.ts';

/** Names people know. The rest are readable as they are, in capitals. */
const CODECS: Record<string, string> = {
  avc: 'H.264',
  hevc: 'H.265 (HEVC)',
  prores: 'ProRes',
  opus: 'Opus',
  vorbis: 'Vorbis',
};
const codecName = (codec: string) =>
  CODECS[codec] ?? (codec.startsWith('pcm') ? 'PCM' : codec.toUpperCase());

type Props = {
  video: Video;
  engine: EngineChoice;
  /** Empty until the engine has looked at the file. */
  plans: Plans | undefined;
  mode: Mode;
  clip: Range;
  /** Bytes in the finished clip. Empty until it is ready. */
  clipSize: number | undefined;
  /** The engine cannot be changed while the clip is being made or is ready. */
  disabled: boolean;
  onEngine: (engine: EngineChoice) => void;
};

/** What is in the video, what the clip will be, and what is re-encoded on the way. */
export function Details({ video, engine, plans, mode, clip, clipSize, disabled, onEngine }: Props) {
  const { text, time, fileSize } = useLocale();
  const facts = useFacts();
  const real = effectiveMode(mode, clip, video.keyframes);
  // Hybrid checks the file first, even when it then has nothing to copy.
  const chosen = plans?.[mode];
  const plan = typeof chosen === 'string' ? chosen : plans?.[real];
  const refusal = typeof plan === 'string' ? plan : undefined;
  const target = typeof plan === 'string' ? undefined : plan;

  const length = clip.end - clip.start;
  const sound = real === 'precise' ? length : 0;
  const picture = real === 'hybrid' ? reencodedStart(clip, video.keyframes) : sound;

  // Copied data keeps its size, so the share of the length is close. Re-encoded data can be any size.
  const estimate = fileSize((video.file.size * length) / video.duration);
  const size =
    clipSize !== undefined
      ? fileSize(clipSize)
      : real === 'precise'
        ? text.sizeLater
        : text.about(estimate);

  const showsBits = (video.media.picture.bitDepth ?? 8) > 8;
  const before = facts(video.media, showsBits);
  const after = target && facts(target, showsBits);
  return (
    <section aria-label={text.details} className="mt-4 border-t pt-3 text-[13px] leading-snug">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <ToggleGroup
          aria-label={text.engine}
          disabled={disabled}
          className="flex h-8 w-fit items-center rounded-lg border bg-card p-0.5 pointer-coarse:h-11"
          value={[engine]}
          onValueChange={([value]) => {
            if (value === 'auto' || value === 'server') onEngine(value);
          }}
        >
          <ToggleGroupItem value="auto">{text.engineAuto}</ToggleGroupItem>
          <ToggleGroupItem value="server">{text.engineServer}</ToggleGroupItem>
        </ToggleGroup>
        {refusal ? (
          <p role="status" className="flex items-start gap-1.5">
            <CircleAlert className="mt-px size-4 shrink-0 text-destructive" />
            {text.failures[refusal]}
          </p>
        ) : (
          <p className="text-muted-foreground">
            {target?.place === 'server' &&
              (engine === 'auto' ? text.onSpareServer : text.onServer)(fileSize(video.file.size))}
            {target?.place === 'browser' && text.inBrowser}
          </p>
        )}
      </div>
      <table className="mt-2 w-full table-fixed text-left">
        <thead className="text-muted-foreground">
          <tr>
            <td className="w-18 sm:w-24" />
            <th scope="col" className="py-1 pr-4 font-normal sm:w-[32%]">
              {text.original}
            </th>
            <th scope="col" className="py-1 font-normal">
              {text.clip}
            </th>
          </tr>
        </thead>
        <tbody>
          <Row
            title={text.container}
            before={[...before.container, time(video.duration), fileSize(video.file.size)]}
            after={after && [...after.container, time(length), size]}
          />
          <Row
            title={text.picture}
            before={before.picture}
            after={after?.picture}
            work={{ reencoded: picture, length }}
          />
          <Row
            title={text.sound}
            before={before.sound ?? [text.noSound]}
            after={after && (after.sound ?? [text.noSound])}
            work={video.media.sound && { reencoded: sound, length }}
          />
        </tbody>
      </table>
    </section>
  );
}

function useFacts() {
  const { text, number } = useLocale();
  /** Ordinary 8 bits are worth a word only when the original had more. */
  return ({ container, picture, sound }: MediaInfo, showsBits: boolean) => ({
    container: [container],
    picture: [
      codecName(picture.codec),
      `${picture.width}×${picture.height}`,
      text.fps(number(picture.fps)),
      ...(picture.isHdr ? ['HDR'] : []),
      ...(showsBits && picture.bitDepth ? [text.bits(picture.bitDepth)] : []),
    ],
    sound: sound && [
      codecName(sound.codec),
      text.channels(sound.channels),
      `${number(sound.sampleRate / 1000)} ${text.kilohertz}`,
    ],
  });
}

/** What stays the same steps back, what changes stands out. */
function Facts({ list, before }: { list: string[]; before?: string[] }) {
  return list.map((fact, index) => (
    <span key={fact} className={cn(before?.includes(fact) && 'text-muted-foreground')}>
      <span className="whitespace-nowrap">
        {fact}
        {index < list.length - 1 && ','}
      </span>{' '}
    </span>
  ));
}

type Work = { reencoded: number; length: number };
type RowProps = {
  title: string;
  before: string[];
  after: string[] | undefined;
  work?: Work | undefined;
};

function Row({ title, before, after, work }: RowProps) {
  return (
    <tr className="border-t align-top">
      <th scope="row" className="py-1.5 pr-2 font-normal text-muted-foreground">
        {title}
      </th>
      <td className="py-1.5 pr-4">
        <Facts list={before} />
      </td>
      <td className="flex flex-wrap items-center gap-x-5 gap-y-1 py-1.5">
        <span data-testid="facts" className="sm:min-w-56">
          {after ? <Facts list={after} before={before} /> : '–'}
        </span>
        {after && work && <WorkStrip {...work} />}
      </td>
    </tr>
  );
}

/** The strip is only for a clip made of both parts: yellow is re-encoded, gray is copied. */
function WorkStrip({ reencoded, length }: Work) {
  const { text, seconds } = useLocale();
  // Less than one digit after the point.
  if (reencoded < 0.05) return text.copied;
  if (reencoded >= length) return text.reencoded;
  return (
    <span className="flex min-w-0 flex-1 basis-32 flex-wrap items-center gap-x-3 gap-y-1">
      <span
        aria-hidden
        data-testid="strip"
        className="flex h-1.5 w-28 gap-0.5 overflow-hidden rounded-full"
      >
        <span className="min-w-1 bg-clip" style={{ flexGrow: reencoded, flexBasis: 0 }} />
        <span
          className="bg-muted-foreground/50"
          style={{ flexGrow: length - reencoded, flexBasis: 0 }}
        />
      </span>
      <span>{text.reencodedPart(seconds(reencoded))}</span>
    </span>
  );
}
