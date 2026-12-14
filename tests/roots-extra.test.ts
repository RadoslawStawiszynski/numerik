import { describe, it, expect } from 'vitest';
import { illinois } from '../src/core/roots-extra';
import { bisection } from '../src/core/roots';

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
