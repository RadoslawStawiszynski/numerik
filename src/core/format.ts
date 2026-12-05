/** Number formatting helpers (locale-independent, so the UI looks identical in tests). */

export function fmt(v: number, digits = 6): string {
  if (Number.isNaN(v)) return '—';
  if (!Number.isFinite(v)) return v > 0 ? '∞' : '−∞';
  if (v === 0) return '0';
  const abs = Math.abs(v);
  if (abs >= 1e6 || abs < 1e-4) return fmtSci(v, digits - 1);
  const s = v.toPrecision(digits);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

export function fmtSci(v: number, digits = 3): string {
  if (Number.isNaN(v)) return '—';
  if (!Number.isFinite(v)) return v > 0 ? '∞' : '−∞';
  if (v === 0) return '0';
  const [m, e] = v.toExponential(digits).split('e') as [string, string];
  const mant = m.includes('.') ? m.replace(/0+$/, '').replace(/\.$/, '') : m;
  return `${mant}·10${toSuperscript(String(Number(e)))}`;
}

const SUP: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻',
};
function toSuperscript(s: string): string {
  return [...s].map((c) => SUP[c] ?? c).join('');
}

/** Number as typed in an input: shortest round-trip form. */
export function fmtInput(v: number): string {
  return Number.isFinite(v) ? String(Number(v.toPrecision(12))) : '';
}

/** Parses a user-typed number: accepts decimal comma and the constants pi / e. */
export function parseNumber(s: string): number {
  const t = s.trim().replace(',', '.').toLowerCase();
  if (t === '') return NaN;
  const m = /^(-?)(\d*\.?\d*)\s*\*?\s*(pi|π)$/.exec(t);
  if (m) {
    const k = m[2] === '' ? 1 : Number(m[2]);
    return (m[1] === '-' ? -1 : 1) * k * Math.PI;
  }
  const m2 = /^(-?)(\d*\.?\d*)\s*\*?\s*(pi|π)\s*\/\s*(\d+\.?\d*)$/.exec(t);
  if (m2) {
    const k = m2[2] === '' ? 1 : Number(m2[2]);
    return ((m2[1] === '-' ? -1 : 1) * k * Math.PI) / Number(m2[4]);
  }
  if (t === 'e') return Math.E;
  return /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/.test(t) ? Number(t) : NaN;
}
