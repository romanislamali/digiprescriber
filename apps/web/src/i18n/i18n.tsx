import { createContext, type ReactNode, use, useEffect, useMemo, useState } from 'react';
import { ApiError } from '../lib/api';
import { bn } from './bn';
import { en, type Messages } from './en';

type Language = 'bn' | 'en';
const dictionaries: Record<Language, Messages> = { bn, en };

/** A display preference, not personal data. */
const STORAGE_KEY = 'digi.language';

function storedLanguage(): Language {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'en' ? 'en' : 'bn';
  } catch {
    return 'bn'; // storage can be blocked by the browser
  }
}

interface I18n {
  t: Messages;
  toggleLanguage: () => void;
  errorText: (error: unknown) => string;
  number: (value: number) => string;
  /** Shows a "YYYY-MM-DD" calendar date. */
  date: (value: string) => string;
  /** Shows a moment in the time zone of this device. */
  dateTime: (value: string) => string;
}
const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState(storedLanguage);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const value = useMemo<I18n>(() => {
    const t = dictionaries[language];
    const locale = `${language}-BD`;
    const number = (value: number) => value.toLocaleString(locale);
    return {
      t,
      number,
      date: (value) =>
        new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
          new Date(value),
        ),
      dateTime: (value) =>
        new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
          new Date(value),
        ),
      toggleLanguage: () => {
        const next = language === 'bn' ? 'en' : 'bn';
        setLanguage(next);
        try {
          localStorage.setItem(STORAGE_KEY, next);
        } catch {
          // The choice still applies until the page is closed.
        }
      },
      errorText: (error) => {
        if (!(error instanceof ApiError)) return t.errors.unknown;
        if (error.code === 'TOO_MANY_ATTEMPTS') {
          const minutes = Math.ceil((error.retryAfterSeconds ?? 60) / 60);
          return t.errors.tooManyAttempts(number(minutes));
        }
        const text: unknown = Object.entries(t.errors).find(([code]) => code === error.code)?.[1];
        return typeof text === 'string' ? text : t.errors.unknown;
      },
    };
  }, [language]);

  return <I18nContext value={value}>{children}</I18nContext>;
}

export function useI18n(): I18n {
  const value = use(I18nContext);
  if (!value) throw new Error('useI18n needs I18nProvider');
  return value;
}
