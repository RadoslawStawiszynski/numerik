import type { Fn } from './integration';
import type { RootStatus, RootOptions } from './roots';
import { DEFAULT_ROOT_OPTIONS } from './roots';

export interface ExtraRun {
  status: RootStatus;
  root: number;
  iterates: number[];
}

/**
 * Illinois (modified regula falsi): c = (a·fb − b·fa) / (fb − fa).
 * When the same endpoint is retained two consecutive iterations its |f| is halved
 * to accelerate convergence (Kuncir, 1967).
 */
export function illinois(f: Fn, a: number, b: number, opt: RootOptions = DEFAULT_ROOT_OPTIONS): ExtraRun {
  const iterates: number[] = [];
  let fa = f(a);
  let fb = f(b);

  if (!Number.isFinite(fa) || !Number.isFinite(fb)) {
    return { status: 'undefined', root: NaN, iterates };
  }
  if (fa === 0) return { status: 'converged', root: a, iterates: [a] };
  if (fb === 0) return { status: 'converged', root: b, iterates: [b] };
  if (Math.sign(fa) === Math.sign(fb)) {
    return { status: 'no-bracket', root: NaN, iterates };
  }

  let lastKept: 'a' | 'b' | null = null;

  for (let k = 0; k < opt.maxIter; k++) {
    const c = (a * fb - b * fa) / (fb - fa);
    iterates.push(c);
    const fc = f(c);

    if (!Number.isFinite(fc)) {
      return { status: 'undefined', root: c, iterates };
    }
    if (fc === 0) {
      return { status: 'converged', root: c, iterates };
    }
    if (Math.abs(b - a) <= opt.tol * Math.max(1, Math.abs(c))) {
      return { status: 'converged', root: c, iterates };
    }

    let kept: 'a' | 'b';
    if (Math.sign(fc) === Math.sign(fa)) {
      a = c; fa = fc;
      kept = 'b';
    } else {
      b = c; fb = fc;
      kept = 'a';
    }

    if (kept === lastKept) {
      if (kept === 'a') fa /= 2;
      else fb /= 2;
    }
    lastKept = kept;
  }

  return { status: 'max-iter', root: (a + b) / 2, iterates };
}

/**
 * Steffensen's method: x_{k+1} = x_k − f(x_k)² / (f(x_k + f(x_k)) − f(x_k)).
 * Derivative-free, quadratically convergent (Steffensen, 1973).
 */
export function steffensen(f: Fn, x0: number, opt: RootOptions = DEFAULT_ROOT_OPTIONS): ExtraRun {
  const iterates: number[] = [x0];
  let x = x0;
  const finish = (status: RootStatus, root: number): ExtraRun => ({ status, root, iterates });

  for (let k = 0; k < opt.maxIter; k++) {
    const fx = f(x);
    if (!Number.isFinite(fx)) return finish('undefined', x);
    if (fx === 0) return finish('converged', x);
    const fxfx = f(x + fx);
    if (!Number.isFinite(fxfx)) return finish('undefined', x);
    const denom = fxfx - fx;
    if (denom === 0) return finish('flat-secant', x);
    const next = x - (fx * fx) / denom;
    iterates.push(next);
    if (!Number.isFinite(next)) return finish('undefined', next);
    if (Math.abs(next) > 1e12) return finish('diverged', next);
    if (Math.abs(next - x) <= opt.tol * Math.max(1, Math.abs(next))) return finish('converged', next);
    x = next;
  }

  return finish('max-iter', x);
}
