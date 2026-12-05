import { describe, expect, it } from 'vitest';
import {
  bisection, findBrackets, linearRate, newton, numericDerivative, observedOrder, secant,
} from '../src/core/roots';

const f = (x: number) => x * x - 2;
const df = (x: number) => 2 * x;
const SQRT2 = Math.SQRT2;

describe('Newton', () => {
  it('finds sqrt(2) quadratically', () => {
    const r = newton(f, df, 1);
    expect(r.status).toBe('converged');
    expect(r.root).toBeCloseTo(SQRT2, 14);
    expect(r.steps.length).toBeLessThan(8);
    const p = observedOrder(r.iterates, SQRT2);
    expect(p).toBeGreaterThan(1.8);
    expect(p).toBeLessThan(2.3);
  });
  it('first step matches a hand computation (x0=1: 1 - (-1)/2 = 1.5)', () => {
    expect(newton(f, df, 1).steps[0]!.next).toBeCloseTo(1.5, 15);
  });
  it('works with a numeric derivative', () => {
    const r = newton(Math.cos, numericDerivative(Math.cos), 1);
    expect(r.status).toBe('converged');
    expect(r.root).toBeCloseTo(Math.PI / 2, 9);
  });
  it('reports zero derivative', () => {
    const g = (x: number) => x ** 3 - 3 * x + 1;
    const r = newton(g, (x) => 3 * x * x - 3, 1);
    expect(r.status).toBe('zero-derivative');
  });
  it('detects divergence (cbrt: x -> -2x)', () => {
    const r = newton(Math.cbrt, (x) => 1 / (3 * Math.cbrt(x * x)), 1, { tol: 1e-12, maxIter: 200 });
    expect(r.status).toBe('diverged');
  });
  it('detects a 2-cycle (x^3 - 2x + 2 from 0)', () => {
    const g = (x: number) => x ** 3 - 2 * x + 2;
    const r = newton(g, (x) => 3 * x * x - 2, 0);
    expect(r.status).toBe('cycle');
  });
  it('converges only linearly at a double root', () => {
    const r = newton((x) => (x - 1) ** 2, (x) => 2 * (x - 1), 3, { tol: 1e-10, maxIter: 100 });
    expect(r.status).toBe('converged');
    expect(observedOrder(r.iterates, 1)).toBeLessThan(1.2);
  });
  it('reports undefined when f leaves its domain', () => {
    const r = newton(Math.log, (x) => 1 / x, 10); // jumps to negative -> NaN
    expect(['undefined', 'converged', 'diverged']).toContain(r.status);
    expect(newton(() => NaN, () => 1, 0).status).toBe('undefined');
  });
  it('stops at max-iter', () => {
    expect(newton(f, df, 1, { tol: 1e-300, maxIter: 2 }).status).toBe('max-iter');
  });
});

describe('bisection', () => {
  it('finds sqrt(2) and halves the bracket each step', () => {
    const r = bisection(f, 1, 2, { tol: 1e-12, maxIter: 100 });
    expect(r.status).toBe('converged');
    expect(r.root).toBeCloseTo(SQRT2, 11);
    expect(r.steps[1]!.b - r.steps[1]!.a).toBeCloseTo(0.5, 15);
    // ~log2((b-a)/tol) iterations
    expect(r.steps.length).toBeGreaterThan(38);
    expect(r.steps.length).toBeLessThan(45);
    const p = observedOrder(r.iterates, SQRT2);
    expect(p).toBeLessThan(1.5); // linear (noisy median)
  });
  it('rejects a bracket without sign change', () => {
    expect(bisection(f, 2, 3).status).toBe('no-bracket');
  });
  it('accepts reversed bracket and exact endpoint roots', () => {
    expect(bisection(f, 2, 1).root).toBeCloseTo(SQRT2, 10);
    expect(bisection((x) => x - 1, 1, 5).root).toBe(1);
  });
  it('is fooled by a pole (sign change without a root) but reports honestly via f(root)', () => {
    const r = bisection((x) => 1 / x, -1, 2);
    expect(Math.abs(1 / r.root)).toBeGreaterThan(1e6);
  });
  it('undefined at endpoints', () => {
    expect(bisection(Math.sqrt, -1, 4).status).toBe('undefined');
  });
});

describe('secant', () => {
  it('finds sqrt(2) superlinearly (golden ratio order)', () => {
    const r = secant(f, 1, 2);
    expect(r.status).toBe('converged');
    expect(r.root).toBeCloseTo(SQRT2, 13);
    const p = observedOrder(r.iterates, SQRT2);
    expect(p).toBeGreaterThan(1.3);
    expect(p).toBeLessThan(2.0);
  });
  it('reports a flat secant (f(x0) = f(x1))', () => {
    expect(secant((x) => x * x - 2, -1, 1).status).toBe('flat-secant');
  });
  it('may diverge from a bad start', () => {
    const r = secant(Math.atan, 3, 4, { tol: 1e-12, maxIter: 100 });
    expect(['diverged', 'max-iter', 'converged', 'flat-secant']).toContain(r.status);
  });
});

describe('linear rate', () => {
  it('bisection halves the error on average (rho ~ 0.5)', () => {
    const r = bisection((x) => x * x - 2, 1, 2, { tol: 1e-12, maxIter: 100 });
    expect(linearRate(r.iterates, Math.SQRT2)).toBeGreaterThan(0.4);
    expect(linearRate(r.iterates, Math.SQRT2)).toBeLessThan(0.6);
  });
  it('Newton at a double root also has rho ~ 0.5', () => {
    const r = newton((x) => (x - 1) ** 2, (x) => 2 * (x - 1), 3, { tol: 1e-10, maxIter: 100 });
    expect(linearRate(r.iterates, 1)).toBeCloseTo(0.5, 1);
  });
  it('NaN for too few points', () => {
    expect(linearRate([1, 1.5], 1.4142)).toBeNaN();
  });
});

describe('helpers', () => {
  it('numericDerivative is accurate to ~1e-9', () => {
    expect(numericDerivative(Math.sin)(1)).toBeCloseTo(Math.cos(1), 9);
    expect(numericDerivative(Math.exp)(20) / Math.exp(20)).toBeCloseTo(1, 7);
  });
  it('findBrackets locates sign changes', () => {
    const b = findBrackets(Math.sin, 1, 7);
    expect(b).toHaveLength(2);
  });
  it('all three methods agree on a transcendental equation', () => {
    const g = (x: number) => Math.cos(x) - x;
    const root = 0.7390851332151607;
    expect(newton(g, numericDerivative(g), 1).root).toBeCloseTo(root, 10);
    expect(bisection(g, 0, 1).root).toBeCloseTo(root, 10);
    expect(secant(g, 0, 1).root).toBeCloseTo(root, 10);
  });
});
