import { describe, it, expect } from 'vitest';
import { illinois, steffensen } from '../src/core/roots-extra';
import { bisection, observedOrder } from '../src/core/roots';

describe('illinois', () => {
  it('converges', () => {
    const f = (x: number): number => x ** 3 - 2 * x - 5;
    const root = 2.0945514815423265;
    const result = illinois(f, 2, 3);
    expect(result.status).toBe('converged');
    expect(Math.abs(result.root - root)).toBeLessThan(1e-12);

    const bis = bisection(f, 2, 3);
    expect(bis.status).toBe('converged');
    expect(result.iterates.length).toBeLessThan(bis.iterates.length);
  });

  it('failure statuses', () => {
    // no sign change → 'no-bracket'
    const f1 = (x: number): number => x * x + 1;
    const r1 = illinois(f1, -1, 1);
    expect(r1.status).toBe('no-bracket');

    // pole 1/x on [−1, 1]: must NOT return 'converged' with |f| > 1
    const f2 = (x: number): number => 1 / x;
    const r2 = illinois(f2, -1, 1);
    if (r2.status === 'converged') {
      expect(Math.abs(f2(r2.root))).toBeLessThanOrEqual(1);
    }
  });
});

describe('steffensen', () => {
  it('steffensen: quadratic convergence', () => {
    const f = (x: number): number => Math.cos(x) - x;
    const root = 0.7390851332151607;
    const result = steffensen(f, 0.5);
    expect(result.status).toBe('converged');
    expect(Math.abs(result.root - root)).toBeLessThan(1e-12);
    const order = observedOrder(result.iterates, root);
    expect(order).toBeGreaterThan(1.8);
  });

  it('steffensen: failure statuses', () => {
    // constant function → 'flat-secant'
    const f1 = (_x: number): number => 1;
    const r1 = steffensen(f1, 0);
    expect(r1.status).toBe('flat-secant');

    // 1/x from 1: must NOT be 'converged'
    const f2 = (x: number): number => 1 / x;
    const r2 = steffensen(f2, 1);
    expect(r2.status).not.toBe('converged');
  });
});
