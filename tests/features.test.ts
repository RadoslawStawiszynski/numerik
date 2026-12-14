import { describe, it, expect } from 'vitest';
import { parseFunction } from '../src/core/parser';
import { gaussLegendre, romberg, richardson } from '../src/core/quadrature';
import { illinois, steffensen } from '../src/core/roots-extra';
import { newton, bisection } from '../src/core/roots';
import { referenceIntegral } from '../src/core/reference';
import type { Fn } from '../src/core/integration';

/** Composite trapezoid rule with n sub-intervals: T = h·(f(a)/2 + Σf(a+ih) + f(b)/2). */
function trapezoid(f: Fn, a: number, b: number, n: number): number {
  const h = (b - a) / n;
  let s = (f(a) + f(b)) / 2;
  for (let i = 1; i < n; i++) s += f(a + i * h);
  return h * s;
}

describe('M07 integration', () => {
  it('all features together', () => {
    // ── (1) Integration: gaussLegendre, romberg, richardson-on-trapezoid vs referenceIntegral ──
    const fSin = parseFunction('sin(x)^2');
    const fExp = parseFunction('exp(-x^2)');

    const a1 = 0, b1 = Math.PI; // ∫₀^π sin²x dx = π/2
    const a2 = 0, b2 = 1;      // ∫₀¹ e^{-x²} dx ≈ 0.7468241328

    const ref1 = referenceIntegral(fSin.f, a1, b1);
    const ref2 = referenceIntegral(fExp.f, a2, b2);

    // Gauss-Legendre (5-point, 20 sub-intervals)
    const gl1 = gaussLegendre(fSin.f, a1, b1, 20, 5);
    const gl2 = gaussLegendre(fExp.f, a2, b2, 20, 5);

    // Romberg (adaptive Richardson on trapezoid)
    const rom1 = romberg(fSin.f, a1, b1, 1e-12);
    const rom2 = romberg(fExp.f, a2, b2, 1e-12);

    // Richardson extrapolation on trapezoid (order 2, ratio 2) ≡ composite Simpson
    const n = 256;
    const r1 = richardson(trapezoid(fSin.f, a1, b1, n), trapezoid(fSin.f, a1, b1, 2 * n), 2);
    const r2 = richardson(trapezoid(fExp.f, a2, b2, n), trapezoid(fExp.f, a2, b2, 2 * n), 2);

    expect(Math.abs(gl1 - ref1.value)).toBeLessThan(1e-9);
    expect(Math.abs(gl2 - ref2.value)).toBeLessThan(1e-9);
    expect(Math.abs(rom1.value - ref1.value)).toBeLessThan(1e-9);
    expect(Math.abs(rom2.value - ref2.value)).toBeLessThan(1e-9);
    expect(Math.abs(r1 - ref1.value)).toBeLessThan(1e-9);
    expect(Math.abs(r2 - ref2.value)).toBeLessThan(1e-9);

    // ── (2) Roots: illinois & steffensen agree with newton (parser derivative) & bisection ──
    const fPoly = parseFunction('x^3 - 2x - 5');
    expect(fPoly.derivative).not.toBeNull();
    const df = fPoly.derivative!;

    const newtonRes = newton(fPoly.f, df, 2);
    const bisRes = bisection(fPoly.f, 2, 3);
    const illRes = illinois(fPoly.f, 2, 3);
    const steffRes = steffensen(fPoly.f, 2);

    expect(newtonRes.status).toBe('converged');
    expect(bisRes.status).toBe('converged');
    expect(illRes.status).toBe('converged');
    expect(steffRes.status).toBe('converged');

    expect(Math.abs(newtonRes.root - bisRes.root)).toBeLessThan(1e-10);
    expect(Math.abs(newtonRes.root - illRes.root)).toBeLessThan(1e-10);
    expect(Math.abs(newtonRes.root - steffRes.root)).toBeLessThan(1e-10);

    // ── (3) sqrt(x) on [0,1]: Romberg must not falsely claim 1e-12 convergence ──
    const fSqrt = parseFunction('sqrt(x)');
    const refSqrt = referenceIntegral(fSqrt.f, 0, 1);
    const romSqrt = romberg(fSqrt.f, 0, 1, 1e-12);

    if (romSqrt.converged) {
      expect(Math.abs(romSqrt.value - refSqrt.value)).toBeLessThan(1e-9);
    }
  });
});
