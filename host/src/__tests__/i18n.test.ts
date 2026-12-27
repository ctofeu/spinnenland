import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  LOCALE_LIST,
  SUPPORTED_LOCALES,
  isRtlLocale,
  loadLocaleDict,
  resolveLocale,
  type LocaleCode,
  type TranslationDict,
} from '../../../client/src/i18n/core';

const EU_24_LOCALES: LocaleCode[] = [
  'bg',
  'cs',
  'da',
  'de',
  'el',
  'en',
  'es',
  'et',
  'fi',
  'fr',
  'ga',
  'hr',
  'hu',
  'it',
  'lt',
  'lv',
  'mt',
  'nl',
  'pl',
  'pt',
  'ro',
  'sk',
  'sl',
  'sv',
];

const EXTRA_12_LOCALES: LocaleCode[] = [
  'ar',
  'hi',
  'id',
  'ja',
  'ko',
  'nb',
  'ru',
  'tr',
  'uk',
  'vi',
  'zh-CN',
  'zh-TW',
];

function extractPlaceholders(value: string): string[] {
  return [...value.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

const SECTIONS: (keyof TranslationDict)[] = [
  'items',
  'hats',
  'faces',
  'spiderRoles',
  'categories',
  'ui',
];

describe('i18n locales (24 EU + 12 major global languages)', () => {
  it('registers all 36 expected locales with unique codes and native names', () => {
    const expected = [...EU_24_LOCALES, ...EXTRA_12_LOCALES].sort();
    expect([...SUPPORTED_LOCALES].sort()).toEqual(expected);
    expect(LOCALE_LIST).toHaveLength(36);
    expect(new Set(LOCALE_LIST.map((l) => l.code)).size).toBe(36);
    expect(LOCALE_LIST.filter((l) => l.eu)).toHaveLength(24);
    for (const meta of LOCALE_LIST) {
      expect(meta.nativeName.trim().length).toBeGreaterThan(0);
    }
  });

  it('has complete keys, non-empty strings, and identical {placeholders} across all 36 locales', async () => {
    const en = await loadLocaleDict('en');
    for (const code of SUPPORTED_LOCALES) {
      const dict = await loadLocaleDict(code);
      for (const section of SECTIONS) {
        const refMap = en[section] as Record<string, string>;
        const curMap = dict[section] as Record<string, string>;
        expect(Object.keys(curMap).sort(), `${code}.${section} keys`).toEqual(
          Object.keys(refMap).sort()
        );
        for (const [k, refVal] of Object.entries(refMap)) {
          const curVal = curMap[k];
          expect(typeof curVal, `${code}.${section}.${k}`).toBe('string');
          expect(curVal.trim().length, `${code}.${section}.${k} non-empty`).toBeGreaterThan(0);
          expect(
            extractPlaceholders(curVal),
            `${code}.${section}.${k} placeholders`
          ).toEqual(extractPlaceholders(refVal));
        }
      }
    }
  });

  it('resolves regional, script, Norwegian, and fallback locale codes cleanly', () => {
    expect(resolveLocale(['de-AT', 'en-US'])).toBe('de');
    expect(resolveLocale(['fr-CA'])).toBe('fr');
    expect(resolveLocale(['pt-BR'])).toBe('pt');
    expect(resolveLocale(['zh-Hant-TW'])).toBe('zh-TW');
    expect(resolveLocale(['zh-HK'])).toBe('zh-TW');
    expect(resolveLocale(['zh-CN'])).toBe('zh-CN');
    expect(resolveLocale(['zh'])).toBe('zh-CN');
    expect(resolveLocale(['no'])).toBe('nb');
    expect(resolveLocale(['nn-NO'])).toBe('nb');
    expect(resolveLocale(['ar-SA'])).toBe('ar');
    expect(resolveLocale(['xx-UNKNOWN', 'sv-SE'])).toBe('sv');
    expect(resolveLocale(['xx-UNKNOWN', null, undefined])).toBe('en');
    expect(isRtlLocale('ar')).toBe(true);
    expect(isRtlLocale('de')).toBe(false);
    expect(isRtlLocale('en')).toBe(false);
  });

  it('has no orphaned UI translation keys unused by client source code', async () => {
    const en = await loadLocaleDict('en');
    const clientSrcDir = path.resolve(process.cwd(), '../client/src');
    const sourceChunks: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (full.includes(`${path.sep}i18n${path.sep}locales`)) continue;
          walk(full);
        } else if (entry.name.endsWith('.ts') && entry.name !== 'types.ts') {
          sourceChunks.push(fs.readFileSync(full, 'utf8'));
        }
      }
    };
    walk(clientSrcDir);
    const haystack = sourceChunks.join('\n');
    const unused = Object.keys(en.ui).filter((key) => !new RegExp(`\\b${key}\\b`).test(haystack));
    expect(unused, `unused ui keys: ${unused.join(', ')}`).toEqual([]);
  });
});
