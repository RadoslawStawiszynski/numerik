import type { Fn } from '../core/integration';

/** Samples f on [x0, x1] at `count` points. */
export function sample(f: Fn, x0: number, x1: number, count: number): { xs: Float64Array; ys: Float64Array } {
  const xs = new Float64Array(count);
  const ys = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    const x = x0 + ((x1 - x0) * i) / (count - 1);
    xs[i] = x;
    ys[i] = f(x);
  }
  return { xs, ys };
}

/**
 * Robust vertical range: covers the finite samples, but ignores extreme outliers
 * (poles, 1/x near 0) so the interesting part stays visible. Always includes `include`.
 * Returns null if no finite sample exists.
 */
export function autoYRange(ys: ArrayLike<number>, include: number[] = [], pad = 0.08): [number, number] | null {
  const v: number[] = [];
  for (let i = 0; i < ys.length; i++) if (Number.isFinite(ys[i]!)) v.push(ys[i]!);
  if (v.length === 0) return null;
  v.sort((p, q) => p - q);
  const q = (p: number) => v[Math.min(v.length - 1, Math.max(0, Math.floor(p * (v.length - 1))))]!;
  const lo = q(0.01);
  const hi = q(0.99);
  const spread = hi - lo || Math.abs(hi) || 1;
  let min = v[0]!;
  let max = v[v.length - 1]!;
  if (min < lo - 3 * spread) min = lo - 0.5 * spread;
  if (max > hi + 3 * spread) max = hi + 0.5 * spread;
  for (const k of include) { min = Math.min(min, k); max = Math.max(max, k); }
  if (min === max) { min -= 1; max += 1; }
  const p = (max - min) * pad;
  return [min - p, max + p];
}

/** "#rrggbb" or "#rgb" to an rgba() string. Other formats are returned unchanged. */
export function withAlpha(color: string, alpha: number): string {
  let c = color.trim();
  if (!c.startsWith('#')) return c;
  c = c.slice(1);
  if (c.length === 3) c = [...c].map((ch) => ch + ch).join('');
  if (c.length !== 6) return color;
  const n = parseInt(c, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Evaluates the parabola through three points (Lagrange form). */
export function parabola(x0: number, y0: number, xm: number, ym: number, x2: number, y2: number): Fn {
  return (x) =>
    (y0 * (x - xm) * (x - x2)) / ((x0 - xm) * (x0 - x2)) +
    (ym * (x - x0) * (x - x2)) / ((xm - x0) * (xm - x2)) +
    (y2 * (x - x0) * (x - xm)) / ((x2 - x0) * (x2 - xm));
}
