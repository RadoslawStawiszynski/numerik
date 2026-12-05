import { describe, expect, it } from 'vitest';
import katex from 'katex';
import { dicts } from '../src/ui/i18n';

const keys = Object.keys(dicts.pl);

describe('i18n', () => {
  it('PL and EN have identical keys and no empty strings', () => {
    expect(Object.keys(dicts.en).sort()).toEqual([...keys].sort());
    for (const lang of ['pl', 'en'] as const) {
      for (const [k, v] of Object.entries(dicts[lang])) expect(v.trim(), `${lang}:${k}`).not.toBe('');
    }
  });
  it('has every dynamically built key', () => {
    const statuses = ['converged', 'max-iter', 'zero-derivative', 'diverged', 'cycle', 'no-bracket', 'flat-secant', 'undefined', 'pole'];
    for (const s of statuses) {
      expect(keys).toContain(`root.status.${s}.title`);
      expect(keys).toContain(`root.status.${s}.body`);
    }
    for (const c of ['k', 'x', 'fx', 'dfx', 'next', 'a', 'b', 'c', 'fc', 'width', 'x0', 'x1', 'f0', 'f1']) {
      expect(keys).toContain(`root.table.${c}`);
    }
  });
  it('uses the same placeholders in both languages', () => {
    const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    for (const k of keys.filter((q) => !q.startsWith('theory.'))) {
      expect(ph(dicts.en[k as keyof typeof dicts.en]), k).toEqual(ph(dicts.pl[k as keyof typeof dicts.pl]));
    }
  });
  it('every KaTeX formula in the theory texts renders without errors', () => {
    let count = 0;
    for (const lang of ['pl', 'en'] as const) {
      for (const [k, v] of Object.entries(dicts[lang])) {
        if (!k.startsWith('theory.')) continue;
        for (const m of v.matchAll(/\$\$([\s\S]+?)\$\$/g)) { katex.renderToString(m[1]!, { displayMode: true, throwOnError: true }); count++; }
        const rest = v.replace(/\$\$[\s\S]+?\$\$/g, '');
        for (const m of rest.matchAll(/\$([^$]+?)\$/g)) { katex.renderToString(m[1]!, { throwOnError: true }); count++; }
      }
    }
    expect(count).toBeGreaterThan(40);
  });
});
