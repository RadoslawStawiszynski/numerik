export function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

export function qs<T extends HTMLElement>(root: ParentNode, sel: string): T {
  const e = root.querySelector<T>(sel);
  if (!e) throw new Error(`Missing element: ${sel}`);
  return e;
}

export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number): (...a: A) => void {
  let id: ReturnType<typeof setTimeout> | undefined;
  return (...a: A) => {
    clearTimeout(id);
    id = setTimeout(() => fn(...a), ms);
  };
}

export const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Runs `tick(progress 0..1)` over `ms` with easing; returns a cancel function. */
export function tween(ms: number, tick: (p: number) => void, done?: () => void): () => void {
  if (reducedMotion()) { tick(1); done?.(); return () => undefined; }
  const start = performance.now();
  let raf = 0;
  const step = (now: number) => {
    const p = Math.min(1, (now - start) / ms);
    tick(1 - (1 - p) ** 3);
    if (p < 1) raf = requestAnimationFrame(step); else done?.();
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

export interface View {
  mount(root: HTMLElement): void;
  destroy(): void;
  getParams(): URLSearchParams;
  /** re-render texts after a language change (state is kept) */
  relocalize(): void;
}
