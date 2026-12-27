import {
  formatMessage,
  getEnglishFallback,
  isRtlLocale,
  loadLocaleDict,
  resolveLocale,
  type LocaleCode,
  type TranslationDict,
  type TranslationUi,
} from './core';

export {
  LOCALE_LIST,
  SUPPORTED_LOCALES,
  formatMessage,
  isRtlLocale,
  resolveLocale,
  type LocaleCode,
  type LocaleMeta,
  type TranslationDict,
  type TranslationUi,
} from './core';

const STORAGE_KEY = 'spinnenland_lang';

let currentLocale: LocaleCode = 'en';
let currentDict: TranslationDict = getEnglishFallback();
const listeners = new Set<() => void>();

function applyDocumentLocale(code: LocaleCode): void {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = code;
    document.documentElement.dir = isRtlLocale(code) ? 'rtl' : 'ltr';
  }
}

export function getLocale(): LocaleCode {
  return currentLocale;
}

export function getDict(): TranslationDict {
  return currentDict;
}

export function t(key: keyof TranslationUi, params?: Record<string, string | number>): string {
  return formatMessage(currentDict.ui[key], params);
}

export function onLocaleChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function setLocale(code: LocaleCode, persist = true): Promise<LocaleCode> {
  const dict = await loadLocaleDict(code);
  currentLocale = code;
  currentDict = dict;
  applyDocumentLocale(code);
  if (persist) {
    try {
      window.localStorage?.setItem(STORAGE_KEY, code);
    } catch {
      // Ignore storage errors (private mode / quota)
    }
  }
  for (const listener of listeners) {
    listener();
  }
  return code;
}

export async function initI18n(): Promise<LocaleCode> {
  const candidates: (string | null | undefined)[] = [];
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    candidates.push(params.get('lang'));
    try {
      candidates.push(window.localStorage?.getItem(STORAGE_KEY));
    } catch {
      // Ignore storage errors
    }
  }
  if (typeof navigator !== 'undefined') {
    if (Array.isArray(navigator.languages)) {
      candidates.push(...navigator.languages);
    }
    candidates.push(navigator.language);
  }
  const initial = resolveLocale(candidates);
  return setLocale(initial, false);
}
