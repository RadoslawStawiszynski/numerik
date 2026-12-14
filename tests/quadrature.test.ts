import { expect, it } from 'vitest';
import { gaussLegendre } from '../src/core/quadrature';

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
