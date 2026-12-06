import { describe, expect, it } from 'vitest';
import en from '../../src/i18n/en.json';
import hi from '../../src/i18n/hi.json';
import categories from '../../src/config/categories.json';
import { requiredChecklist } from '../../src/shared/safety';

type Tree = { [k: string]: string | Tree };
const keys = (o: Tree, p = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [p + k] : keys(v, `${p}${k}.`)));
const get = (o: Tree, path: string) => path.split('.').reduce<unknown>((n, k) => (n as Tree)?.[k], o);

describe('translations', () => {
  it('English and Hindi have exactly the same keys', () => {
    expect(keys(hi as Tree).sort()).toEqual(keys(en as Tree).sort());
  });

  it('Hindi strings are actually Hindi (contain Devanagari) for worker-facing copy', () => {
    for (const ns of ['sell', 'safety', 'worker']) {
      for (const k of keys((hi as Tree)[ns] as Tree)) {
        expect([ns, k, /[ऀ-ॿ]/.test(String(get(hi as Tree, `${ns}.${k}`)))]).toEqual([ns, k, true]);
      }
    }
  });

  it('every safety checklist item has copy', () => {
    for (const c of categories.categories) {
      for (const item of requiredChecklist(c)) {
        expect(get(en as Tree, `safety.${item}`)).toBeTruthy();
        expect(get(hi as Tree, `safety.${item}`)).toBeTruthy();
      }
    }
  });

  it('never calls the record a "blockchain"', () => {
    expect(JSON.stringify(en).toLowerCase()).not.toContain('blockchain');
    expect(JSON.stringify(hi).toLowerCase()).not.toContain('blockchain');
  });
});
