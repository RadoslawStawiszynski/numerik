import { describe, expect, it } from 'vitest';
import {
  convergenceSeries, effectiveN, estimateOrder, geometricNs, integrate, INTEGRATION_METHODS,
  THEORETICAL_ORDER,
} from '../src/core/integration';
import { referenceIntegral } from '../src/core/reference';

describe('single-n results (hand-checkable)', () => {
  it('integrates x^2 on [0,1] with n=2 exactly as computed by hand', () => {
    const f = (x: number) => x * x;
    expect(integrate(f, 0, 1, 2, 'left').value).toBeCloseTo(0.5 * (0 + 0.25), 14); // 0.125
    expect(integrate(f, 0, 1, 2, 'right').value).toBeCloseTo(0.5 * (0.25 + 1), 14); // 0.625
    expect(integrate(f, 0, 1, 2, 'midpoint').value).toBeCloseTo(0.5 * (1 / 16 + 9 / 16), 14);
    expect(integrate(f, 0, 1, 2, 'trapezoid').value).toBeCloseTo(0.25 * (0 + 2 * 0.25 + 1), 14);
    expect(integrate(f, 0, 1, 2, 'simpson').value).toBeCloseTo(1 / 3, 14);
  });
  it('Simpson is exact for cubics', () => {
    const f = (x: number) => 2 * x ** 3 - x ** 2 + 4;
    const exact = 0.5 * 3 ** 4 - 3 ** 3 / 3 + 12;
    expect(integrate(f, 0, 3, 2, 'simpson').value).toBeCloseTo(exact, 12);
  });
  it('trapezoid is exact for linear functions, with n=1', () => {
    expect(integrate((x) => 3 * x + 1, 0, 2, 1, 'trapezoid').value).toBeCloseTo(8, 14);
  });
  it('left/right rectangles bracket a monotone function', () => {
    const f = Math.exp;
    const ex = Math.E - 1;
    expect(integrate(f, 0, 1, 10, 'left').value).toBeLessThan(ex);
    expect(integrate(f, 0, 1, 10, 'right').value).toBeGreaterThan(ex);
  });
  it('handles reversed and empty intervals', () => {
    const f = (x: number) => x;
    expect(integrate(f, 2, 0, 4, 'trapezoid').value).toBeCloseTo(-2, 14);
    expect(integrate(f, 1, 1, 4, 'simpson').value).toBe(0);
  });
  it('n=1 works for every method (Simpson rounds up to 2)', () => {
    for (const m of INTEGRATION_METHODS) {
      const r = integrate(Math.sin, 0, Math.PI, 1, m);
      expect(Number.isFinite(r.value)).toBe(true);
    }
    expect(effectiveN('simpson', 1)).toBe(2);
    expect(effectiveN('simpson', 7)).toBe(8);
    expect(effectiveN('left', 0)).toBe(1);
  });
  it('flags non-finite values instead of returning garbage', () => {
    const r = integrate((x) => 1 / x, 0, 1, 10, 'left');
    expect(r.nonFinite).toBe(true);
    expect(r.value).toBeNaN();
    // midpoint never touches the endpoint singularity
    expect(integrate((x) => 1 / Math.sqrt(x), 0, 1, 1000, 'midpoint').value).toBeGreaterThan(1.9);
  });
  it('shapes: one per panel (Simpson: one per pair)', () => {
    expect(integrate(Math.sin, 0, 1, 6, 'left').shapes).toHaveLength(6);
    expect(integrate(Math.sin, 0, 1, 6, 'simpson').shapes).toHaveLength(3);
  });
});

describe('adaptive reference', () => {
  it('matches known integrals to ~1e-13', () => {
    expect(referenceIntegral(Math.sin, 0, Math.PI).value).toBeCloseTo(2, 12);
    expect(referenceIntegral(Math.exp, 0, 1).value).toBeCloseTo(Math.E - 1, 12);
    expect(referenceIntegral((x) => 1 / (1 + x * x), -1, 1).value).toBeCloseTo(Math.PI / 2, 12);
    expect(referenceIntegral((x) => Math.exp(-x * x), -8, 8).value).toBeCloseTo(Math.sqrt(Math.PI), 12);
  });
  it('copes with endpoint singularity and kinks', () => {
    const r = referenceIntegral((x) => 1 / Math.sqrt(x), 0, 1, 1e-10);
    expect(r.value).toBeCloseTo(2, 7);
    expect(referenceIntegral(Math.abs, -1, 2).value).toBeCloseTo(2.5, 12);
    expect(referenceIntegral((x) => (x < 0.3 ? 0 : 1), 0, 1, 1e-10).value).toBeCloseTo(0.7, 8);
  });
  it('reversed interval and NaN input', () => {
    expect(referenceIntegral(Math.sin, Math.PI, 0).value).toBeCloseTo(-2, 12);
    expect(referenceIntegral(() => NaN, 0, 1).value).toBeNaN();
  });
});

describe('convergence orders', () => {
  const ns = geometricNs(512);
  const cases: [string, (x: number) => number, number, number][] = [
    ['exp on [0,1]', Math.exp, 0, 1],
    ['x*sin(x) on [0,3]', (x) => x * Math.sin(x), 0, 3],
    ['1/(1+x^2) on [0,2]', (x) => 1 / (1 + x * x), 0, 2],
  ];
  for (const [name, f, a, b] of cases) {
    for (const m of INTEGRATION_METHODS) {
      // trapezoid on a smooth function that is not periodic still has order 2
      it(`${m} has order ~${THEORETICAL_ORDER[m]} for ${name}`, () => {
        const ref = referenceIntegral(f, a, b).value;
        const series = convergenceSeries(f, a, b, ns, m, ref);
        const p = estimateOrder(series);
        expect(Math.abs(p - THEORETICAL_ORDER[m])).toBeLessThan(0.3);
      });
    }
  }
  it('Simpson degrades to order 1.5 on the sqrt(x) endpoint singularity', () => {
    const f = Math.sqrt;
    const ref = 2 / 3;
    const p = estimateOrder(convergenceSeries(f, 0, 1, ns, 'simpson', ref));
    expect(p).toBeGreaterThan(1.2);
    expect(p).toBeLessThan(1.8);
  });
  it('trapezoid is spectrally accurate for a periodic function over a full period', () => {
    const series = convergenceSeries(Math.sin, 0, 2 * Math.PI, [4, 8, 16], 'trapezoid', 0);
    expect(series[2]!.error).toBeLessThan(1e-14);
  });
  it('estimateOrder returns NaN with too few usable points', () => {
    expect(estimateOrder([{ n: 2, value: 0, error: 1e-2 }])).toBeNaN();
  });
  it('geometricNs is ascending, unique, starts at 1 and ends at max', () => {
    const g = geometricNs(1000);
    expect(g[0]).toBe(1);
    expect(g.at(-1)).toBe(1000);
    expect(new Set(g).size).toBe(g.length);
  });
});

describe('discontinuities', () => {
  it('step function: error only shrinks as O(1/n) for all methods', () => {
    const f = (x: number) => (x < 1 / 3 ? 0 : 1);
    const ref = 2 / 3;
    for (const m of ['midpoint', 'trapezoid', 'simpson'] as const) {
      const p = estimateOrder(convergenceSeries(f, 0, 1, geometricNs(2000), m, ref), 1e-9);
      expect(p).toBeLessThan(1.5);
    }
  });
});
