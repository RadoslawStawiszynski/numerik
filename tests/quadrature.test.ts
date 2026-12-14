import { expect, it } from 'vitest';
import { gaussLegendre, richardson } from '../src/core/quadrature';
import { integrate } from '../src/core/integration';

it('gaussLegendre: exact for polynomials', () => {
  for (const points of [2, 3, 4, 5] as const) {
    const degree = 2 * points - 1;
    const f = (x: number) => x ** degree;
    const result = gaussLegendre(f, 0, 1, 1, points);
    expect(Math.abs(result - 1 / (degree + 1)), `points=${points}, degree=${degree}`).toBeLessThan(1e-12);
  }
});

it('gaussLegendre: known integrals', () => {
  // ∫₀^π sin(x) dx = 2
  expect(Math.abs(gaussLegendre(Math.sin, 0, Math.PI, 10, 3) - 2)).toBeLessThan(1e-9);
  // ∫₀¹ eˣ dx = e − 1
  expect(Math.abs(gaussLegendre(Math.exp, 0, 1, 10, 3) - (Math.E - 1))).toBeLessThan(1e-9);
  // reversed limits: ∫_π^0 sin(x) dx = −2
  expect(Math.abs(gaussLegendre(Math.sin, Math.PI, 0, 10, 3) - (-2))).toBeLessThan(1e-9);
  // a === b → 0
  expect(gaussLegendre(Math.sin, 1, 1, 10, 3)).toBe(0);
  // non-finite bound → NaN
  expect(gaussLegendre(Math.sin, 0, Infinity, 10, 3)).toBeNaN();
});

it('richardson: trapezoid to Simpson', () => {
  const fns: Array<(x: number) => number> = [Math.sin, Math.exp, (x) => x * x + 1];
  for (const f of fns) {
    for (const [a, b] of [[0, 1], [0, Math.PI]] as const) {
      const n = 10;
      const Tn = integrate(f, a, b, n, 'trapezoid', { shapes: false }).value;
      const T2n = integrate(f, a, b, 2 * n, 'trapezoid', { shapes: false }).value;
      const S2n = integrate(f, a, b, 2 * n, 'simpson', { shapes: false }).value;
      const R = richardson(Tn, T2n, 2);
      expect(Math.abs(R - S2n), `f=${f.toString()}, [${a},${b}]`).toBeLessThan(1e-12);
    }
  }
});

it('richardson: improves midpoint order', () => {
  const f = Math.exp;
  const a = 0, b = 1, n = 8;
  const ref = Math.E - 1;
  const coarse = integrate(f, a, b, n, 'midpoint', { shapes: false }).value;
  const fine = integrate(f, a, b, 2 * n, 'midpoint', { shapes: false }).value;
  const extrapolated = richardson(coarse, fine, 2);
  const errorBefore = Math.abs(fine - ref);
  const errorAfter = Math.abs(extrapolated - ref);
  expect(errorAfter).toBeLessThanOrEqual(errorBefore / 100);
});
