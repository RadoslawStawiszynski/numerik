import { describe, expect, it } from 'vitest';
import { buildHash, parseHash, pick, pickInt } from '../src/ui/state';
import { autoYRange, parabola, withAlpha } from '../src/ui/plotutil';
import { fmt, fmtSci, parseNumber } from '../src/core/format';

describe('URL state', () => {
  it('round-trips route and params, including special characters', () => {
    const p = new URLSearchParams({ f: 'sin(x)/x + 2^x', a: '-pi', n: '8' });
    const h = buildHash('roots', p);
    const back = parseHash(h);
    expect(back.route).toBe('roots');
    expect(back.params.get('f')).toBe('sin(x)/x + 2^x');
    expect(back.params.get('a')).toBe('-pi');
  });
  it('falls back to defaults for junk', () => {
    expect(parseHash('').route).toBe('int');
    expect(parseHash('#/nonsense?x=1').route).toBe('int');
    expect(pick('bogus', ['a', 'b'] as const, 'a')).toBe('a');
    expect(pickInt('abc', 1, 10, 4)).toBe(4);
    expect(pickInt('99', 1, 10, 4)).toBe(4);
    expect(pickInt('7', 1, 10, 4)).toBe(7);
  });
});

describe('number parsing and formatting', () => {
  it('parses pi expressions and decimal commas', () => {
    expect(parseNumber('pi')).toBeCloseTo(Math.PI, 15);
    expect(parseNumber('-pi/2')).toBeCloseTo(-Math.PI / 2, 15);
    expect(parseNumber('2pi')).toBeCloseTo(2 * Math.PI, 15);
    expect(parseNumber('2*pi')).toBeCloseTo(2 * Math.PI, 15);
    expect(parseNumber('0,5')).toBe(0.5);
    expect(parseNumber('1e-3')).toBe(0.001);
    expect(parseNumber('abc')).toBeNaN();
    expect(parseNumber('')).toBeNaN();
    expect(parseNumber('1;2')).toBeNaN();
  });
  it('formats numbers compactly', () => {
    expect(fmt(0)).toBe('0');
    expect(fmt(1.5)).toBe('1.5');
    expect(fmt(NaN)).toBe('—');
    expect(fmtSci(1.2345e-7, 3)).toBe('1.235·10⁻⁷');
    expect(fmt(Math.PI, 8)).toBe('3.1415927');
  });
});

describe('plot helpers', () => {
  it('autoYRange ignores poles and includes zero', () => {
    const ys = Array.from({ length: 400 }, (_, i) => 1 / (i - 199.5) / 10);
    ys[200] = 1e12;
    const r = autoYRange(ys, [0])!;
    expect(r[1]).toBeLessThan(1e6);
    expect(r[0]).toBeLessThanOrEqual(0);
    expect(autoYRange([NaN, Infinity])).toBeNull();
  });
  it('parabola passes through its three points', () => {
    const p = parabola(0, 1, 1, 3, 2, 2);
    expect(p(0)).toBeCloseTo(1, 12);
    expect(p(1)).toBeCloseTo(3, 12);
    expect(p(2)).toBeCloseTo(2, 12);
  });
  it('withAlpha handles hex', () => {
    expect(withAlpha('#ff0000', 0.5)).toBe('rgba(255, 0, 0, 0.5)');
    expect(withAlpha('#f00', 1)).toBe('rgba(255, 0, 0, 1)');
  });
});
