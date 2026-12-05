import type { Fn } from './integration';

// Gauss-Kronrod G7/K15 nodes and weights (QUADPACK).
const XGK = [
  0.991455371120812639206854697526329, 0.949107912342758524526189684047851,
  0.864864423359769072789712788640926, 0.741531185599394439863864773280788,
  0.586087235467691130294144838258730, 0.405845151377397166906606412076961,
  0.207784955007898467600689403773245, 0,
];
const WGK = [
  0.022935322010529224963732008058970, 0.063092092629978553290700663189204,
  0.104790010322250183839876322541518, 0.140653259715525918745189590510238,
  0.169004726639267902826583426598550, 0.190350578064785409913256402421014,
  0.204432940075298892414161999234649, 0.209482141084727828012999174891714,
];
const WG = [
  0.129484966168869693270611432679082, 0.279705391489276667901467771423780,
  0.381830050505118944950369775488975, 0.417959183673469387755102040816327,
];

interface Segment { a: number; b: number; integral: number; err: number }

function gk15(f: Fn, a: number, b: number): Segment {
  const c = 0.5 * (a + b);
  const hl = 0.5 * (b - a);
  const fc = f(c);
  let resK = fc * WGK[7]!;
  let resG = fc * WG[3]!;
  for (let j = 0; j < 7; j++) {
    const dx = hl * XGK[j]!;
    const s = f(c - dx) + f(c + dx);
    resK += WGK[j]! * s;
    if (j % 2 === 1) resG += WG[(j - 1) / 2]! * s;
  }
  return { a, b, integral: resK * hl, err: Math.abs((resK - resG) * hl) };
}

export interface ReferenceResult {
  value: number;
  /** Estimated absolute error of the reference value. */
  errorEstimate: number;
  converged: boolean;
  evaluations: number;
}

/**
 * High-precision reference by globally adaptive Gauss-Kronrod (G7K15), bisecting the
 * segment with the largest error estimate until the tolerance is met. The endpoints are
 * never evaluated, so integrable endpoint singularities such as 1/sqrt(x) work.
 * The initial interval is split into 8 pieces so that a narrow feature cannot be missed.
 */
export function referenceIntegral(
  f: Fn, a: number, b: number, relTol = 1e-13, maxSegments = 2000,
): ReferenceResult {
  if (a === b) return { value: 0, errorEstimate: 0, converged: true, evaluations: 0 };
  if (a > b) {
    const r = referenceIntegral(f, b, a, relTol, maxSegments);
    return { ...r, value: -r.value };
  }
  let evaluations = 0;
  const g: Fn = (x) => { evaluations++; return f(x); };
  const segs: Segment[] = [];
  const initial = 8;
  for (let i = 0; i < initial; i++) {
    segs.push(gk15(g, a + ((b - a) * i) / initial, a + ((b - a) * (i + 1)) / initial));
  }
  const total = () => segs.reduce((s, q) => ({ i: s.i + q.integral, e: s.e + q.err }), { i: 0, e: 0 });
  for (;;) {
    const { i, e } = total();
    if (!Number.isFinite(i) || !Number.isFinite(e)) {
      return { value: NaN, errorEstimate: NaN, converged: false, evaluations };
    }
    const tol = Math.max(relTol * Math.abs(i), 1e-15);
    if (e <= tol) return { value: i, errorEstimate: e, converged: true, evaluations };
    if (segs.length >= maxSegments) return { value: i, errorEstimate: e, converged: false, evaluations };
    let worst = 0;
    for (let k = 1; k < segs.length; k++) if (segs[k]!.err > segs[worst]!.err) worst = k;
    const s = segs[worst]!;
    const m = 0.5 * (s.a + s.b);
    if (m <= s.a || m >= s.b) return { value: i, errorEstimate: e, converged: false, evaluations };
    segs.splice(worst, 1, gk15(g, s.a, m), gk15(g, m, s.b));
  }
}
