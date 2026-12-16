import type { Fn } from './integration';

type Points = 2 | 3 | 4 | 5;

/**
 * Gauss-Legendre nodes (xⱼ) and weights (wⱼ) on [-1, 1], ordered ascending by node.
 * Full double-precision via exact radical expressions.
 *
 * Source: Abramowitz & Stegun 25.3.11; also see https://en.wikipedia.org/wiki/Gauss%E2%80%93Legendre_quadrature
 */
const NODES: Record<Points, readonly number[]> = {
  2: [-1 / Math.sqrt(3), 1 / Math.sqrt(3)],
  3: [-Math.sqrt(3 / 5), 0, Math.sqrt(3 / 5)],
  4: [
    -Math.sqrt((3 + 2 * Math.sqrt(6 / 5)) / 7),
    -Math.sqrt((3 - 2 * Math.sqrt(6 / 5)) / 7),
    Math.sqrt((3 - 2 * Math.sqrt(6 / 5)) / 7),
    Math.sqrt((3 + 2 * Math.sqrt(6 / 5)) / 7),
  ],
  5: [
    -Math.sqrt((35 + 2 * Math.sqrt(70)) / 63),
    -Math.sqrt((35 - 2 * Math.sqrt(70)) / 63),
    0,
    Math.sqrt((35 - 2 * Math.sqrt(70)) / 63),
    Math.sqrt((35 + 2 * Math.sqrt(70)) / 63),
  ],
};

const WEIGHTS: Record<Points, readonly number[]> = {
  2: [1, 1],
  3: [5 / 9, 8 / 9, 5 / 9],
  4: [
    (18 - Math.sqrt(30)) / 36,
    (18 + Math.sqrt(30)) / 36,
    (18 + Math.sqrt(30)) / 36,
    (18 - Math.sqrt(30)) / 36,
  ],
  5: [
    (322 - 13 * Math.sqrt(70)) / 900,
    (322 + 13 * Math.sqrt(70)) / 900,
    128 / 225,
    (322 + 13 * Math.sqrt(70)) / 900,
    (322 - 13 * Math.sqrt(70)) / 900,
  ],
};

/**
 * Composite Gauss-Legendre quadrature on [a, b] with n sub-intervals.
 *
 * ∫ₐᵇ f(x) dx ≈ (b−a)/(2n) · Σᵢ₌₁ⁿ Σⱼ₌₁ᵏ wⱼ · f(mᵢ + (b−a)/(2n) · xⱼ)
 *
 * where mᵢ is the midpoint of sub-interval i and (xⱼ, wⱼ) are the k-point
 * Gauss-Legendre nodes/weights on [−1, 1].
 *
 * @param f      – integrand
 * @param a      – lower bound
 * @param b      – upper bound
 * @param n      – number of sub-intervals (≥ 1; fractional part truncated)
 * @param points – Gauss nodes per sub-interval (2 | 3 | 4 | 5), default 3
 */
export function gaussLegendre(
  f: Fn, a: number, b: number, n: number, points: 2 | 3 | 4 | 5 = 3,
): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
  if (a === b) return 0;
  const nn = Math.max(1, Math.floor(n));
  const sign = a < b ? 1 : -1;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const h = (hi - lo) / nn;
  const halfH = h / 2;
  const nodes = NODES[points];
  const weights = WEIGHTS[points];
  let sum = 0;
  for (let i = 0; i < nn; i++) {
    const mid = lo + (i + 0.5) * h;
    for (let j = 0; j < nodes.length; j++) {
      sum += weights[j]! * f(mid + halfH * nodes[j]!);
    }
  }
  return sign * halfH * sum;
}

/**
 * Richardson extrapolation: given a coarse and a fine approximation whose errors
 * scale as O(n^{-order}), eliminate the leading error term.
 *
 * R = fine + (fine − coarse) / (ratio^order − 1)
 *
 * @param coarse – approximation with n sub-intervals
 * @param fine   – approximation with n·ratio sub-intervals
 * @param order  – convergence order p (error ~ C·n^{-p}); must be > 0
 * @param ratio  – refinement factor (default 2); must be > 1
 * @returns extrapolated value, or `fine` unchanged when order ≤ 0 or ratio ≤ 1
 */
export function richardson(coarse: number, fine: number, order: number, ratio = 2): number {
  if (order <= 0 || ratio <= 1) return fine;
  return fine + (fine - coarse) / (ratio ** order - 1);
}

/**
 * Romberg integration: iterated Richardson extrapolation of the composite trapezoid rule.
 *
 * R(k,0) = T(2^k)   (trapezoid with 2^k sub-intervals, reusing previous nodes)
 * R(k,j) = R(k,j−1) + (R(k,j−1) − R(k−1,j−1)) / (4^j − 1)
 *
 * Convergence criterion: |R(k,k) − R(k−1,k−1)| ≤ tol · max(1, |R(k,k)|), checked only
 * from level MIN_LEVEL on: with few samples a periodic integrand can alias to a flat
 * diagonal (∫₀^2π sin²x sampled at 0, π, 2π gives 0 twice in a row).
 *
 * @see https://en.wikipedia.org/wiki/Romberg%27s_method
 */
/** Lowest level at which Romberg may declare convergence (2^4 + 1 = 17 samples). */
const MIN_LEVEL = 4;

export function romberg(
  f: Fn, a: number, b: number, tol = 1e-12, maxLevel = 20,
): { value: number; table: number[][]; converged: boolean; evaluations: number } {
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    return { value: NaN, table: [], converged: false, evaluations: 0 };
  }
  if (a === b) {
    return { value: 0, table: [[0]], converged: true, evaluations: 0 };
  }

  const sign = a < b ? 1 : -1;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const width = hi - lo;

  let evaluations = 0;
  const table: number[][] = [];

  // R(0,0): trapezoid with 1 sub-interval
  const fa = f(lo); evaluations++;
  const fb = f(hi); evaluations++;
  table.push([(width / 2) * (fa + fb)]);

  for (let k = 1; k <= maxLevel; k++) {
    // R(k,0): trapezoid with 2^k sub-intervals (reuse previous, add new midpoints)
    const h = width / (2 ** k);
    let sum = 0;
    for (let j = 1; j <= 2 ** (k - 1); j++) {
      sum += f(lo + (2 * j - 1) * h);
      evaluations++;
    }
    const row = [table[k - 1]![0]! / 2 + h * sum];

    // R(k,j): Richardson extrapolation with order 2j
    for (let j = 1; j <= k; j++) {
      row.push(richardson(table[k - 1]![j - 1]!, row[j - 1]!, 2 * j));
    }
    table.push(row);

    // Convergence check on the diagonal
    if (k >= Math.min(MIN_LEVEL, maxLevel) && Math.abs(row[k]! - table[k - 1]![k - 1]!) <= tol * Math.max(1, Math.abs(row[k]!))) {
      return { value: sign * row[k]!, table, converged: true, evaluations };
    }
  }

  const last = table[maxLevel]![maxLevel]!;
  return { value: sign * last, table, converged: false, evaluations };
}
