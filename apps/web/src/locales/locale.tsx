import { formatTime } from '@video-editor/core';
import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import { Button } from '../ui/button.tsx';
import { en, type Text } from './en.ts';
import { ru } from './ru.ts';

/** To add a language, write its dictionary and list it here. */
const LOCALES = {
  en: { name: 'English', text: en },
  ru: { name: 'Русский', text: ru },
};
type Locale = keyof typeof LOCALES;

const DEFAULT: Locale = 'en';
const STORAGE_KEY = 'locale';
const isLocale = (value: string | null): value is Locale => value !== null && value in LOCALES;

/** The browser may forbid storage. Then the choice lasts until the page is closed. */
function readChoice(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return isLocale(saved) ? saved : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

function saveChoice(locale: Locale) {
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // See readChoice.
  }
}

const formatUnit = (locale: Locale, value: number, unit: 'second' | 'megabyte') =>
  new Intl.NumberFormat(locale, {
    style: 'unit',
    unit,
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value);

type LocaleValue = {
  locale: Locale;
  text: Text;
  setLocale: (locale: Locale) => void;
  /** 75.5 → "1:15.50" */
  time: (seconds: number) => string;
  /** 0.64 → "0.6 sec" */
  seconds: (seconds: number) => string;
  /** 1_848_058 → "1.8 MB" */
  fileSize: (bytes: number) => string;
  /** 29.97003 → "29.97" */
  number: (value: number) => string;
};

const LocaleContext = createContext<LocaleValue | undefined>(undefined);

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState(readChoice);
  const { text } = LOCALES[locale];
  useEffect(() => {
    document.documentElement.lang = locale;
    document.title = text.title;
  }, [locale, text]);
  const value: LocaleValue = {
    locale,
    text,
    setLocale: (next) => {
      setLocale(next);
      saveChoice(next);
    },
    time: (seconds) => formatTime(seconds, text.decimal),
    seconds: (seconds) => formatUnit(locale, seconds, 'second'),
    // Tiny clips still show 0.1, not zero.
    fileSize: (bytes) => formatUnit(locale, Math.max(0.1, bytes / 1e6), 'megabyte'),
    number: (amount) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(amount),
  };
  return <LocaleContext value={value}>{children}</LocaleContext>;
}

export function useLocale(): LocaleValue {
  const value = use(LocaleContext);
  if (!value) throw new Error('useLocale needs LocaleProvider above it');
  return value;
}

/** A button for every other language, named in that language. With one language there is nothing to show. */
export function LocaleSwitch() {
  const { locale, setLocale } = useLocale();
  return Object.entries(LOCALES).map(
    ([other, { name }]) =>
      isLocale(other) &&
      other !== locale && (
        <Button
          key={other}
          variant="ghost"
          size="lg"
          lang={other}
          className="text-[13px] font-normal text-muted-foreground pointer-coarse:h-11"
          onClick={() => setLocale(other)}
        >
          {name}
        </Button>
      ),
  );
}
