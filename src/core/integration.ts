export type IntegrationMethod = 'left' | 'right' | 'midpoint' | 'trapezoid' | 'simpson';
export const INTEGRATION_METHODS: readonly IntegrationMethod[] = [
  'left', 'right', 'midpoint', 'trapezoid', 'simpson',
];

/** Theoretical order of convergence p in error ~ C * n^-p (for smooth integrands). */
export const THEORETICAL_ORDER: Record<IntegrationMethod, number> = {
  left: 1, right: 1, midpoint: 2, trapezoid: 2, simpson: 4,
};

export type Fn = (x: number) => number;

/** Geometry of one piece of the approximation, used for drawing. */
export type Shape =
  | { kind: 'rect'; x0: number; x1: number; h: number }
  | { kind: 'trap'; x0: number; x1: number; y0: number; y1: number }
  /** parabola through (x0,y0), (xm,ym), (x2,y2) with xm the midpoint */
  | { kind: 'parab'; x0: number; x2: number; y0: number; ym: number; y2: number };

export interface IntegrationResult {
  method: IntegrationMethod;
  /** Number of sub-intervals actually used (Simpson needs an even count). */
  n: number;
  value: number;
  shapes: Shape[];
  /** True when f returned a non-finite value at some node. */
  nonFinite: boolean;
}

/** Simpson needs an even number of sub-intervals; odd n is rounded up. */
export function effectiveN(method: IntegrationMethod, n: number): number {
  const m = Math.max(1, Math.floor(n));
  return method === 'simpson' && m % 2 === 1 ? m + 1 : m;
}

/**
 * Composite quadrature on [a, b] with n sub-intervals. If a > b the result is the
 * negated integral over [b, a]; if a === b it is exactly 0.
 */
export function integrate(
  f: Fn, a: number, b: number, nRequested: number, method: IntegrationMethod,
  options: { shapes?: boolean } = {},
): IntegrationResult {
  const wantShapes = options.shapes ?? true;
  const n = effectiveN(method, nRequested);
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    return { method, n, value: NaN, shapes: [], nonFinite: true };
  }
  if (a === b) return { method, n, value: 0, shapes: [], nonFinite: false };
  if (a > b) {
    const r = integrate(f, b, a, nRequested, method, options);
    return { ...r, value: -r.value };
  }
  const h = (b - a) / n;
  const shapes: Shape[] = [];
  let nonFinite = false;
  const ev = (x: number): number => {
    const y = f(x);
    if (!Number.isFinite(y)) nonFinite = true;
    return y;
  };
  // x_i computed as a + i*h avoids accumulating rounding error; the last node is b exactly.
  const x = (i: number): number => (i === n ? b : a + i * h);
  let sum = 0;

  switch (method) {
    case 'left':
    case 'right': {
      const off = method === 'left' ? 0 : 1;
      for (let i = 0; i < n; i++) {
        const y = ev(x(i + off));
        sum += y;
        if (wantShapes) shapes.push({ kind: 'rect', x0: x(i), x1: x(i + 1), h: y });
      }
      sum *= h;
      break;
    }
    case 'midpoint': {
      for (let i = 0; i < n; i++) {
        const y = ev(a + (i + 0.5) * h);
        sum += y;
        if (wantShapes) shapes.push({ kind: 'rect', x0: x(i), x1: x(i + 1), h: y });
      }
      sum *= h;
      break;
    }
    case 'trapezoid': {
      let prev = ev(a);
      for (let i = 1; i <= n; i++) {
        const cur = ev(x(i));
        sum += prev + cur;
        if (wantShapes) shapes.push({ kind: 'trap', x0: x(i - 1), x1: x(i), y0: prev, y1: cur });
        prev = cur;
      }
      sum *= h / 2;
      break;
    }
    case 'simpson': {
      let y0 = ev(a);
      for (let i = 0; i < n; i += 2) {
        const ym = ev(x(i + 1));
        const y2 = ev(x(i + 2));
        sum += y0 + 4 * ym + y2;
        if (wantShapes) shapes.push({ kind: 'parab', x0: x(i), x2: x(i + 2), y0, ym, y2 });
        y0 = y2;
      }
      sum *= h / 3;
      break;
    }
  }
  return { method, n, value: nonFinite ? NaN : sum, shapes, nonFinite };
}

export interface ConvergencePoint {
  n: number;
  value: number;
  error: number;
}

/** Absolute errors for a list of n (deduplicated after Simpson's even rounding). */
export function convergenceSeries(
  f: Fn, a: number, b: number, ns: readonly number[], method: IntegrationMethod, reference: number,
): ConvergencePoint[] {
  const seen = new Set<number>();
  const out: ConvergencePoint[] = [];
  for (const nn of ns) {
    const n = effectiveN(method, nn);
    if (seen.has(n)) continue;
    seen.add(n);
    const { value } = integrate(f, a, b, n, method, { shapes: false });
    out.push({ n, value, error: Math.abs(value - reference) });
  }
  return out;
}

/** Roughly geometric sample of n from 1 to max (inclusive), integers, ascending. */
export function geometricNs(max: number, perDecade = 12): number[] {
  const out = new Set<number>([1]);
  const steps = Math.ceil(Math.log10(max) * perDecade);
  for (let i = 1; i <= steps; i++) out.add(Math.round(10 ** (i / perDecade)));
  out.add(max);
  return [...out].filter((v) => v <= max).sort((p, q) => p - q);
}

/**
 * Least-squares slope of log(error) vs log(n) -> observed convergence order p (positive
 * when the error shrinks). Only the last 8 points above the round-off floor are used (the asymptotic
 * regime); points at the floor or with zero error are excluded. Returns NaN if fewer than 3 usable points remain.
 */
export function estimateOrder(points: readonly ConvergencePoint[], floor = 1e-12): number {
  // Only the last few points above the floor: the asymptotic regime, not the pre-asymptotic one.
  const usable = points
    .filter((p) => p.error > floor && Number.isFinite(p.error) && p.n >= 2)
    .slice(-8);
  if (usable.length < 3) return NaN;
  const xs = usable.map((p) => Math.log(p.n));
  const ys = usable.map((p) => Math.log(p.error));
  const mx = xs.reduce((s, v) => s + v, 0) / xs.length;
  const my = ys.reduce((s, v) => s + v, 0) / ys.length;
  let num = 0;
  let den = 0;
  for (let i = 0; i < xs.length; i++) {
    num += (xs[i]! - mx) * (ys[i]! - my);
    den += (xs[i]! - mx) ** 2;
  }
  return -(num / den);
}
