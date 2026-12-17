import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Lang, TranslationSchema } from '../types/domain';
import { TRANSLATIONS } from './translations';

export const LANG_STORAGE_KEY = 'mmsmart-lang';

export interface LanguageContextValue {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: TranslationSchema;
}

export function readInitialLang(
  storage?: Pick<Storage, 'getItem'> | null,
): Lang {
  try {
    const resolvedStorage =
      storage !== undefined
        ? storage
        : typeof window !== 'undefined'
          ? window.localStorage
          : null;
    const raw = resolvedStorage?.getItem(LANG_STORAGE_KEY);
    if (raw === 'ru' || raw === 'en') {
      return raw;
    }
  } catch {
    // Ignore SecurityError / unavailable storage and fall back to Russian
  }
  return 'ru';
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'ru',
  setLang: () => {},
  t: TRANSLATIONS.ru,
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => readInitialLang());

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(LANG_STORAGE_KEY, next);
      }
    } catch {
      // Ignore storage write failures (private browsing / restricted iframe)
    }
  }, []);

  const t = TRANSLATIONS[lang];

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.lang = lang;
    document.title = t.meta.title;
    const metaDesc = document.querySelector<HTMLMetaElement>(
      'meta[name="description"]',
    );
    if (metaDesc) {
      metaDesc.content = t.meta.description;
    }
  }, [lang, t]);

  const value = useMemo<LanguageContextValue>(
    () => ({ lang, setLang, t }),
    [lang, setLang, t],
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  return useContext(LanguageContext);
}
