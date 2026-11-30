import { describe, expect, it } from 'vitest';
import en from '../src/i18n/en.json';
import hi from '../src/i18n/hi.json';

type Tree = { [k: string]: string | string[] | Tree };
const leaves = (o: Tree, p = ''): [string, string | string[]][] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' && !Array.isArray(v) ? leaves(v, `${p}${k}.`) : [[`${p}${k}`, v] as [string, string | string[]]]));
const vars = (s: string | string[]) => [...(Array.isArray(s) ? s.join(' ') : s).matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]).sort();

describe('translations (P7, knowledge/frontend.md)', () => {
  const E = new Map(leaves(en as Tree));
  const H = new Map(leaves(hi as Tree));

  it('English and Hindi have exactly the same keys', () => {
    expect([...H.keys()].sort()).toEqual([...E.keys()].sort());
  });

  it('no value is empty, and both languages use the same interpolation variables', () => {
    for (const [k, v] of E) {
      const h = H.get(k)!;
      for (const s of [v, h].flat()) expect(s.trim(), k).not.toBe('');
      expect(vars(h), k).toEqual(vars(v));
      if (Array.isArray(v)) expect((h as string[]).length, k).toBe(v.length);
    }
  });

  it('Hindi strings are actually in Devanagari (not English copies), except codes and examples', () => {
    const allowedLatin = /^(audit\.refPlaceholder)$/;
    for (const [k, h] of H) {
      if (allowedLatin.test(k)) continue;
      expect([h].flat().join(' '), k).toMatch(/[ऀ-ॿ]/);
    }
  });

  it('never mentions Aadhaar in any language (P3)', () => {
    expect(JSON.stringify(en) + JSON.stringify(hi)).not.toMatch(/aadhaar|आधार/i);
  });
});
