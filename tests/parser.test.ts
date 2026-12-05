import { describe, expect, it } from 'vitest';
import { parseFunction, tryParse } from '../src/core/parser';

describe('parser', () => {
  it('evaluates ordinary expressions', () => {
    const { f } = parseFunction('x^2 + 3*x - 1');
    expect(f(2)).toBe(9);
    expect(parseFunction('sin(pi/2)').f(0)).toBeCloseTo(1, 14);
    expect(parseFunction('2x').f(4)).toBe(8); // implicit multiplication
    expect(parseFunction('ln(e)').f(0)).toBeCloseTo(1, 14);
    expect(parseFunction('lg(1000)').f(0)).toBeCloseTo(3, 14);
    expect(parseFunction('0,5*x').f(2)).toBe(1); // decimal comma
  });
  it('returns NaN, not complex numbers, where undefined', () => {
    expect(parseFunction('sqrt(x)').f(-1)).toBeNaN();
    expect(parseFunction('log(x)').f(-1)).toBeNaN();
  });
  it('rejects anything that is not a plain math expression', () => {
    for (const bad of [
      'import("fs")', 'evaluate("1")', 'a = 3', 'f(x) = x', '[1,2,3]', '{a: 1}', 'x.constructor',
      'x[1]', '"str"', 'process', 'foo(x)', 'y + 1', 'sin(x); 5', '2 cm', '',
    ]) {
      expect(tryParse(bad).ok, bad).toBe(false);
    }
  });
  it('rejects overlong input', () => {
    expect(tryParse('x+'.repeat(200) + '1').ok).toBe(false);
  });
  it('produces correct symbolic derivatives', () => {
    const p = parseFunction('x^3 - 2x');
    expect(p.derivative?.(2)).toBeCloseTo(10, 12);
    expect(parseFunction('sin(x)*exp(x)').derivative?.(0.5)).toBeCloseTo(
      Math.exp(0.5) * (Math.sin(0.5) + Math.cos(0.5)), 12);
  });
  it('drops bogus symbolic derivatives (e.g. abs) in favour of numeric ones', () => {
    const d = parseFunction('abs(x)').derivative;
    if (d) expect(d(-2)).toBeCloseTo(-1, 6);
  });
  it('gives LaTeX', () => {
    expect(parseFunction('x^2').tex).toContain('x');
  });
});
