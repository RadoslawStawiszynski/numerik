import type { Fn } from './integration';

export type RootMethod = 'newton' | 'bisection' | 'secant';
export const ROOT_METHODS: readonly RootMethod[] = ['newton', 'bisection', 'secant'];

export type RootStatus =
  | 'converged'
  | 'max-iter'
  | 'zero-derivative'
  | 'diverged'
  | 'cycle'
  | 'no-bracket'
  | 'flat-secant'
  | 'undefined';

export interface RootOptions {
  tol: number;
  maxIter: number;
}
export const DEFAULT_ROOT_OPTIONS: RootOptions = { tol: 1e-12, maxIter: 50 };

/** One iteration. `x` is the current approximation; `next` the one it produces. */
export interface NewtonStep { k: number; x: number; fx: number; dfx: number; next: number }
export interface BisectionStep { k: number; a: number; b: number; c: number; fa: number; fb: number; fc: number }
export interface SecantStep { k: number; x0: number; x1: number; f0: number; f1: number; next: number }

export interface RootRun<S> {
  method: RootMethod;
  status: RootStatus;
  root: number;
  steps: S[];
  /** Approximations x_0, x_1, ... (including the starting values); used for convergence plots. */
  iterates: number[];
}

const DIVERGENCE_LIMIT = 1e12;

/** Central difference with a step near the optimum, cbrt(eps) * scale. */
export function numericDerivative(f: Fn): Fn {
  return (x) => {
    const h = Math.cbrt(Number.EPSILON) * Math.max(1, Math.abs(x));
    return (f(x + h) - f(x - h)) / (2 * h);
  };
}

export function newton(f: Fn, df: Fn, x0: number, opt: RootOptions = DEFAULT_ROOT_OPTIONS): RootRun<NewtonStep> {
  const steps: NewtonStep[] = [];
  const iterates = [x0];
  let x = x0;
  const finish = (status: RootStatus): RootRun<NewtonStep> => ({ method: 'newton', status, root: x, steps, iterates });
  for (let k = 0; k < opt.maxIter; k++) {
    const fx = f(x);
    const dfx = df(x);
    if (!Number.isFinite(fx) || !Number.isFinite(dfx)) {
      steps.push({ k, x, fx, dfx, next: NaN });
      return finish('undefined');
    }
    if (fx === 0) {
      steps.push({ k, x, fx, dfx, next: x });
      return finish('converged');
    }
    if (Math.abs(dfx) < 1e-14) {
      steps.push({ k, x, fx, dfx, next: NaN });
      return finish('zero-derivative');
    }
    const next = x - fx / dfx;
    steps.push({ k, x, fx, dfx, next });
    iterates.push(next);
    if (!Number.isFinite(next) || Math.abs(next) > DIVERGENCE_LIMIT) {
      x = next;
      return finish('diverged');
    }
    const dx = Math.abs(next - x);
    x = next;
    if (dx <= opt.tol * Math.max(1, Math.abs(x))) return finish('converged');
    // 2-cycle: back to (almost) where we were two steps ago while still moving
    if (iterates.length >= 4) {
      const p2 = iterates[iterates.length - 3]!;
      const p1 = iterates[iterates.length - 2]!;
      if (Math.abs(x - p2) < 1e-9 * Math.max(1, Math.abs(x)) && Math.abs(x - p1) > 1e-6 * Math.max(1, Math.abs(x))) {
        return finish('cycle');
      }
    }
  }
  return finish('max-iter');
}

export function bisection(f: Fn, a0: number, b0: number, opt: RootOptions = DEFAULT_ROOT_OPTIONS): RootRun<BisectionStep> {
  const steps: BisectionStep[] = [];
  let a = a0;
  let b = b0;
  if (a > b) [a, b] = [b, a];
  let fa = f(a);
  let fb = f(b);
  const base = { method: 'bisection' as const, steps, iterates: [(a + b) / 2] };
  if (!Number.isFinite(fa) || !Number.isFinite(fb)) return { ...base, status: 'undefined', root: NaN };
  if (fa === 0) return { ...base, status: 'converged', root: a, iterates: [a] };
  if (fb === 0) return { ...base, status: 'converged', root: b, iterates: [b] };
  if (Math.sign(fa) === Math.sign(fb)) return { ...base, status: 'no-bracket', root: NaN };
  const iterates: number[] = [];
  for (let k = 0; k < opt.maxIter; k++) {
    const c = a + (b - a) / 2;
    const fc = f(c);
    steps.push({ k, a, b, c, fa, fb, fc });
    iterates.push(c);
    if (!Number.isFinite(fc)) return { method: 'bisection', status: 'undefined', root: c, steps, iterates };
    if (fc === 0 || (b - a) / 2 <= opt.tol * Math.max(1, Math.abs(c))) {
      return { method: 'bisection', status: 'converged', root: c, steps, iterates };
    }
    if (Math.sign(fc) === Math.sign(fa)) { a = c; fa = fc; } else { b = c; fb = fc; }
  }
  return { method: 'bisection', status: 'max-iter', root: a + (b - a) / 2, steps, iterates };
}

export function secant(f: Fn, x0: number, x1: number, opt: RootOptions = DEFAULT_ROOT_OPTIONS): RootRun<SecantStep> {
  const steps: SecantStep[] = [];
  const iterates = [x0, x1];
  let p = x0;
  let q = x1;
  let fp = f(p);
  let fq = f(q);
  const finish = (status: RootStatus, root: number): RootRun<SecantStep> => ({ method: 'secant', status, root, steps, iterates });
  for (let k = 0; k < opt.maxIter; k++) {
    if (!Number.isFinite(fp) || !Number.isFinite(fq)) {
      steps.push({ k, x0: p, x1: q, f0: fp, f1: fq, next: NaN });
      return finish('undefined', q);
    }
    if (fq === 0) return finish('converged', q);
    if (fp === fq) {
      steps.push({ k, x0: p, x1: q, f0: fp, f1: fq, next: NaN });
      return finish('flat-secant', q);
    }
    const next = q - (fq * (q - p)) / (fq - fp);
    steps.push({ k, x0: p, x1: q, f0: fp, f1: fq, next });
    iterates.push(next);
    if (!Number.isFinite(next) || Math.abs(next) > DIVERGENCE_LIMIT) return finish('diverged', next);
    const dx = Math.abs(next - q);
    p = q; fp = fq;
    q = next; fq = f(q);
    if (dx <= opt.tol * Math.max(1, Math.abs(q))) return finish('converged', q);
  }
  return finish('max-iter', q);
}

/**
 * Observed order of convergence from successive errors e_k = |x_k - root|:
 * p_k = ln(e_{k+1}/e_k) / ln(e_k/e_{k-1}). Returns the median over the usable tail
 * (errors well above round-off), or NaN.
 */
export function observedOrder(iterates: readonly number[], root: number): number {
  const e = iterates.map((x) => Math.abs(x - root)).filter((v) => v > 1e-13 && Number.isFinite(v));
  const ps: number[] = [];
  for (let k = 1; k + 1 < e.length; k++) {
    const a = Math.log(e[k + 1]! / e[k]!);
    const b = Math.log(e[k]! / e[k - 1]!);
    if (b !== 0 && Number.isFinite(a / b)) ps.push(a / b);
  }
  if (ps.length === 0) return NaN;
  ps.sort((u, v) => u - v);
  return ps[Math.floor(ps.length / 2)]!;
}

/**
 * Asymptotic linear rate rho in e_{k+1} ~ rho * e_k, from a least-squares fit of ln(e_k) against k.
 * Meaningful for linearly convergent methods (bisection, Newton at a multiple root); NaN if < 3 usable points.
 */
export function linearRate(iterates: readonly number[], root: number): number {
  const pts: [number, number][] = [];
  iterates.forEach((x, k) => {
    const e = Math.abs(x - root);
    if (e > 1e-13 && Number.isFinite(e)) pts.push([k, Math.log(e)]);
  });
  if (pts.length < 3) return NaN;
  const mx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
  const my = pts.reduce((a, p) => a + p[1], 0) / pts.length;
  let num = 0;
  let den = 0;
  for (const [x, y] of pts) { num += (x - mx) * (y - my); den += (x - mx) ** 2; }
  return Math.exp(num / den);
}

/** Scans [a,b] for sign changes and returns small brackets (useful for suggestions in the UI). */
export function findBrackets(f: Fn, a: number, b: number, samples = 400): [number, number][] {
  const out: [number, number][] = [];
  let px = a;
  let py = f(a);
  for (let i = 1; i <= samples; i++) {
    const x = a + ((b - a) * i) / samples;
    const y = f(x);
    if (Number.isFinite(py) && Number.isFinite(y) && py * y < 0) out.push([px, x]);
    px = x; py = y;
  }
  return out;
}
