import { describe, expect, it } from 'vitest';
import { readInitialLang } from './LanguageContext';
import { TRANSLATIONS } from './translations';

function collectLeafPaths(obj: unknown, prefix = ''): Map<string, unknown> {
  const leaves = new Map<string, unknown>();
  if (Array.isArray(obj)) {
    obj.forEach((item, index) => {
      const next = collectLeafPaths(item, `${prefix}[${index}]`);
      next.forEach((v, k) => leaves.set(k, v));
    });
    return leaves;
  }
  if (obj && typeof obj === 'object') {
    for (const [key, value] of Object.entries(obj)) {
      const path = prefix ? `${prefix}.${key}` : key;
      const next = collectLeafPaths(value, path);
      next.forEach((v, k) => leaves.set(k, v));
    }
    return leaves;
  }
  leaves.set(prefix, obj);
  return leaves;
}

describe('translations & LanguageContext', () => {
  it('maintains 100% recursive key parity and non-empty strings between RU and EN', () => {
    const ruLeaves = collectLeafPaths(TRANSLATIONS.ru);
    const enLeaves = collectLeafPaths(TRANSLATIONS.en);

    expect([...ruLeaves.keys()].sort()).toEqual([...enLeaves.keys()].sort());

    for (const [key, val] of ruLeaves.entries()) {
      expect(typeof val, `RU leaf ${key} should be string`).toBe('string');
      expect((val as string).trim().length, `RU leaf ${key} should be non-empty`).toBeGreaterThan(0);
    }
    for (const [key, val] of enLeaves.entries()) {
      expect(typeof val, `EN leaf ${key} should be string`).toBe('string');
      expect((val as string).trim().length, `EN leaf ${key} should be non-empty`).toBeGreaterThan(0);
    }
  });

  it('includes real MiMiSmart brand facts, warranty, and contacts verbatim in RU dictionary', () => {
    const serializedRu = JSON.stringify(TRANSLATIONS.ru);

    expect(serializedRu).toContain('MiMiSmart');
    expect(serializedRu).toContain('5 лет гарантии на оборудование + бессрочная поддержка ПО');
    expect(serializedRu).toContain('+7 (903) 968-59-11');
    expect(serializedRu).toContain('8 (800) 505-20-53');
    expect(serializedRu).toContain('call@mmsmart.ru');
    expect(serializedRu).toContain('b2b@mmsmart.ru');
    expect(serializedRu).toContain('CM9');
    expect(serializedRu).toContain('WLS4');
    expect(serializedRu).toContain('Новоданиловская');
    expect(serializedRu).toContain('СмартБрик');
  });

  it('readInitialLang falls back to ru on throwing or unknown localStorage and honors en', () => {
    const throwingStorage = {
      getItem: () => {
        throw new Error('SecurityError');
      },
    };
    expect(readInitialLang(throwingStorage)).toBe('ru');

    const unknownStorage = { getItem: () => 'fr' };
    expect(readInitialLang(unknownStorage)).toBe('ru');

    const enStorage = { getItem: () => 'en' };
    expect(readInitialLang(enStorage)).toBe('en');

    const ruStorage = { getItem: () => 'ru' };
    expect(readInitialLang(ruStorage)).toBe('ru');

    expect(readInitialLang(null)).toBe('ru');
  });
});
