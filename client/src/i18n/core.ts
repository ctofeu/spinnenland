import de from './locales/de';
import en from './locales/en';
import { LOCALE_LIST, type LocaleCode, type TranslationDict } from './types';

export { LOCALE_LIST, type LocaleCode, type LocaleMeta, type TranslationDict, type TranslationUi } from './types';

export const SUPPORTED_LOCALES: readonly LocaleCode[] = LOCALE_LIST.map((l) => l.code);

const SUPPORTED_SET = new Set<string>(SUPPORTED_LOCALES);
const RTL_SET = new Set<LocaleCode>(LOCALE_LIST.filter((l) => l.rtl).map((l) => l.code));

export const LOCALE_LOADERS: Record<LocaleCode, () => Promise<{ default: TranslationDict }>> = {
  ar: () => import('./locales/ar'),
  bg: () => import('./locales/bg'),
  cs: () => import('./locales/cs'),
  da: () => import('./locales/da'),
  de: () => Promise.resolve({ default: de }),
  el: () => import('./locales/el'),
  en: () => Promise.resolve({ default: en }),
  es: () => import('./locales/es'),
  et: () => import('./locales/et'),
  fi: () => import('./locales/fi'),
  fr: () => import('./locales/fr'),
  ga: () => import('./locales/ga'),
  hi: () => import('./locales/hi'),
  hr: () => import('./locales/hr'),
  hu: () => import('./locales/hu'),
  id: () => import('./locales/id'),
  it: () => import('./locales/it'),
  ja: () => import('./locales/ja'),
  ko: () => import('./locales/ko'),
  lt: () => import('./locales/lt'),
  lv: () => import('./locales/lv'),
  mt: () => import('./locales/mt'),
  nb: () => import('./locales/nb'),
  nl: () => import('./locales/nl'),
  pl: () => import('./locales/pl'),
  pt: () => import('./locales/pt'),
  ro: () => import('./locales/ro'),
  ru: () => import('./locales/ru'),
  sk: () => import('./locales/sk'),
  sl: () => import('./locales/sl'),
  sv: () => import('./locales/sv'),
  tr: () => import('./locales/tr'),
  uk: () => import('./locales/uk'),
  vi: () => import('./locales/vi'),
  'zh-CN': () => import('./locales/zh-CN'),
  'zh-TW': () => import('./locales/zh-TW'),
};

const dictCache = new Map<LocaleCode, TranslationDict>([
  ['en', en],
  ['de', de],
]);

export function getEnglishFallback(): TranslationDict {
  return en;
}

export function isRtlLocale(code: LocaleCode): boolean {
  return RTL_SET.has(code);
}

export function formatMessage(
  template: string,
  params?: Record<string, string | number>
): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = params[key];
    return value === undefined ? match : String(value);
  });
}

function matchSingleLocale(raw: string): LocaleCode | null {
  const normalized = raw.trim().replace(/_/g, '-');
  if (!normalized) return null;
  const lower = normalized.toLowerCase();

  // Exact match (case-insensitive)
  for (const code of SUPPORTED_LOCALES) {
    if (code.toLowerCase() === lower) return code;
  }

  // Chinese script/region mapping
  if (lower === 'zh' || lower.startsWith('zh-')) {
    if (
      lower.includes('hant') ||
      lower.includes('-tw') ||
      lower.includes('-hk') ||
      lower.includes('-mo')
    ) {
      return 'zh-TW';
    }
    return 'zh-CN';
  }

  // Norwegian variants map to Bokmål
  const primary = lower.split('-')[0];
  if (primary === 'no' || primary === 'nb' || primary === 'nn') {
    return 'nb';
  }

  // Primary subtag fallback
  if (SUPPORTED_SET.has(primary)) {
    return primary as LocaleCode;
  }

  return null;
}

export function resolveLocale(candidates: readonly (string | null | undefined)[]): LocaleCode {
  for (const candidate of candidates) {
    if (!candidate) continue;
    const matched = matchSingleLocale(candidate);
    if (matched) return matched;
  }
  return 'en';
}

export async function loadLocaleDict(code: LocaleCode): Promise<TranslationDict> {
  const cached = dictCache.get(code);
  if (cached) return cached;
  const mod = await LOCALE_LOADERS[code]();
  dictCache.set(code, mod.default);
  return mod.default;
}
