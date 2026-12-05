/** A small canvas plotting engine: linear/log axes, curves, polygons, markers, hover crosshair. */

export type Scale = 'lin' | 'log';

export interface Palette {
  bg: string; grid: string; gridStrong: string; axis: string; text: string; muted: string;
  curve: string; c1: string; c2: string; c3: string; c4: string; c5: string; fill: string;
}

export function readPalette(): Palette {
  const cs = getComputedStyle(document.documentElement);
  const g = (n: string) => cs.getPropertyValue(n).trim();
  return {
    bg: g('--plot-bg'), grid: g('--plot-grid'), gridStrong: g('--plot-grid-strong'), axis: g('--plot-axis'),
    text: g('--plot-text'), muted: g('--muted'), curve: g('--plot-curve'),
    c1: g('--c1'), c2: g('--c2'), c3: g('--c3'), c4: g('--c4'), c5: g('--c5'), fill: g('--plot-fill'),
  };
}

export interface View { xmin: number; xmax: number; ymin: number; ymax: number }

export interface Scene {
  ctx: CanvasRenderingContext2D;
  pal: Palette;
  /** plot rectangle in CSS pixels */
  area: { l: number; t: number; w: number; h: number };
  X(x: number): number;
  Y(y: number): number;
  invX(px: number): number;
  invY(py: number): number;
  /** polyline through data points, breaking at non-finite values */
  line(xs: ArrayLike<number>, ys: ArrayLike<number>, color: string, width?: number, dash?: number[]): void;
  /** straight segment between data points */
  seg(x0: number, y0: number, x1: number, y1: number, color: string, width?: number, dash?: number[]): void;
  dot(x: number, y: number, color: string, r?: number, ring?: boolean): void;
  label(text: string, x: number, y: number, color: string, opts?: { dx?: number; dy?: number; align?: CanvasTextAlign; bold?: boolean }): void;
  /** fill a polygon given in data coordinates */
  poly(pts: [number, number][], fill: string, stroke?: string, strokeWidth?: number): void;
  /** vertical band between data x values */
  band(x0: number, x1: number, fill: string): void;
}

export interface ChartOptions {
  xScale?: Scale;
  yScale?: Scale;
  xLabel?: string;
  yLabel?: string;
  /** draw coordinate axes through zero (math plot) */
  zeroAxes?: boolean;
  /** format for tick labels, optional */
  xTick?: (v: number) => string;
  yTick?: (v: number) => string;
  margin?: { l: number; r: number; t: number; b: number };
}

/** "Nice" tick positions covering [lo, hi]. */
export function niceTicks(lo: number, hi: number, target = 7): number[] {
  const span = hi - lo;
  if (!(span > 0) || !Number.isFinite(span)) return [lo];
  const raw = span / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const out: number[] = [];
  const start = Math.ceil(lo / step - 1e-9) * step;
  for (let v = start; v <= hi + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : Number(v.toPrecision(12)));
  return out;
}

function defaultTick(v: number): string {
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e5 || a < 1e-3) return v.toExponential(0).replace('e+', 'e');
  return String(Number(v.toPrecision(6)));
}

export class Chart {
  private static instances = new Set<Chart>();
  /** Redraws every live chart (e.g. after a theme change). */
  static redrawAll(): void { for (const c of Chart.instances) c.requestDraw(); }

  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private view: View = { xmin: -1, xmax: 1, ymin: -1, ymax: 1 };
  private scene: ((s: Scene) => void) | null = null;
  private opts: Required<Omit<ChartOptions, 'margin' | 'xTick' | 'yTick'>> & Pick<ChartOptions, 'xTick' | 'yTick'> & { margin: { l: number; r: number; t: number; b: number } };
  private w = 0;
  private h = 0;
  private dpr = 1;
  /** pointer position (CSS px) while hovering, else null */
  hover: { px: number; py: number } | null = null;
  onHover: (() => void) | null = null;
  /** called before each draw with the plot size; may call setView() so axes match the scene */
  prepare: ((area: { w: number; h: number }) => void) | null = null;
  private raf = 0;
  private ro: ResizeObserver;

  constructor(canvas: HTMLCanvasElement, options: ChartOptions = {}) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D unavailable');
    this.ctx = ctx;
    this.opts = {
      xScale: options.xScale ?? 'lin', yScale: options.yScale ?? 'lin',
      xLabel: options.xLabel ?? '', yLabel: options.yLabel ?? '',
      zeroAxes: options.zeroAxes ?? false, xTick: options.xTick, yTick: options.yTick,
      margin: options.margin ?? { l: 52, r: 14, t: 12, b: 34 },
    };
    Chart.instances.add(this);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    canvas.addEventListener('pointermove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.hover = { px: e.clientX - r.left, py: e.clientY - r.top };
      this.onHover?.();
      this.requestDraw();
    });
    canvas.addEventListener('pointerleave', () => {
      this.hover = null;
      this.onHover?.();
      this.requestDraw();
    });
    this.resize();
  }

  setLabels(xLabel: string, yLabel: string): void {
    this.opts.xLabel = xLabel;
    this.opts.yLabel = yLabel;
  }

  setView(v: View): void { this.view = v; }
  getView(): View { return this.view; }
  setScene(s: (sc: Scene) => void): void { this.scene = s; }

  destroy(): void { Chart.instances.delete(this); this.ro.disconnect(); cancelAnimationFrame(this.raf); }

  private resize(): void {
    const r = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.w = Math.max(10, Math.round(r.width));
    this.h = Math.max(10, Math.round(r.height));
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.requestDraw();
  }

  requestDraw(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => { this.raf = 0; this.draw(); });
  }

  private tx(v: number, lo: number, hi: number, scale: Scale): number {
    if (scale === 'log') return (Math.log10(v) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo));
    return (v - lo) / (hi - lo);
  }
  private itx(t: number, lo: number, hi: number, scale: Scale): number {
    if (scale === 'log') return 10 ** (Math.log10(lo) + t * (Math.log10(hi) - Math.log10(lo)));
    return lo + t * (hi - lo);
  }

  draw(): void {
    const { ctx, w, h, dpr, opts } = this;
    const pal = readPalette();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const m = opts.margin;
    const area = { l: m.l, t: m.t, w: Math.max(10, w - m.l - m.r), h: Math.max(10, h - m.t - m.b) };
    this.prepare?.({ w: area.w, h: area.h });
    const view = this.view;
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);

    const X = (x: number) => area.l + this.tx(x, view.xmin, view.xmax, opts.xScale) * area.w;
    const Y = (y: number) => area.t + (1 - this.tx(y, view.ymin, view.ymax, opts.yScale)) * area.h;
    const invX = (px: number) => this.itx((px - area.l) / area.w, view.xmin, view.xmax, opts.xScale);
    const invY = (py: number) => this.itx(1 - (py - area.t) / area.h, view.ymin, view.ymax, opts.yScale);

    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.lineWidth = 1;

    // grid + ticks
    const xt = opts.xScale === 'log' ? logTicks(view.xmin, view.xmax) : niceTicks(view.xmin, view.xmax, Math.max(3, area.w / 90));
    const yt = opts.yScale === 'log' ? logTicks(view.ymin, view.ymax) : niceTicks(view.ymin, view.ymax, Math.max(3, area.h / 50));
    const xf = opts.xTick ?? defaultTick;
    const yf = opts.yTick ?? defaultTick;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'center';
    for (const t of xt) {
      const px = Math.round(X(t)) + 0.5;
      if (px < area.l - 1 || px > area.l + area.w + 1) continue;
      ctx.strokeStyle = t === 0 && opts.zeroAxes ? pal.axis : pal.grid;
      ctx.beginPath(); ctx.moveTo(px, area.t); ctx.lineTo(px, area.t + area.h); ctx.stroke();
      ctx.fillStyle = pal.muted;
      ctx.fillText(xf(t), px, area.t + area.h + 6);
    }
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const t of yt) {
      const py = Math.round(Y(t)) + 0.5;
      if (py < area.t - 1 || py > area.t + area.h + 1) continue;
      ctx.strokeStyle = t === 0 && opts.zeroAxes ? pal.axis : pal.grid;
      ctx.beginPath(); ctx.moveTo(area.l, py); ctx.lineTo(area.l + area.w, py); ctx.stroke();
      ctx.fillStyle = pal.muted;
      ctx.fillText(yf(t), area.l - 6, py);
    }
    // frame
    ctx.strokeStyle = pal.gridStrong;
    ctx.strokeRect(area.l + 0.5, area.t + 0.5, area.w, area.h);
    // axis labels
    ctx.fillStyle = pal.text;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'right';
    if (opts.xLabel) ctx.fillText(opts.xLabel, area.l + area.w, h - 4);
    if (opts.yLabel) {
      ctx.save();
      ctx.translate(12, area.t + 2);
      ctx.rotate(-Math.PI / 2);
      ctx.textAlign = 'right';
      ctx.fillText(opts.yLabel, 0, 0);
      ctx.restore();
    }

    // clipped scene
    ctx.save();
    ctx.beginPath();
    ctx.rect(area.l, area.t, area.w, area.h);
    ctx.clip();
    const clampY = (py: number) => Math.max(-1e5, Math.min(1e5, py));
    const sc: Scene = {
      ctx, pal, area, X, Y, invX, invY,
      line: (xs, ys, color, width = 2, dash = []) => {
        ctx.beginPath();
        ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash);
        ctx.lineJoin = 'round';
        let pen = false;
        for (let i = 0; i < xs.length; i++) {
          const x = xs[i]!; const y = ys[i]!;
          if (!Number.isFinite(x) || !Number.isFinite(y) || (opts.yScale === 'log' && y <= 0) || (opts.xScale === 'log' && x <= 0)) { pen = false; continue; }
          const px = X(x); const py = clampY(Y(y));
          if (pen) ctx.lineTo(px, py); else { ctx.moveTo(px, py); pen = true; }
        }
        ctx.stroke(); ctx.setLineDash([]);
      },
      seg: (x0, y0, x1, y1, color, width = 1.5, dash = []) => {
        if (![x0, y0, x1, y1].every(Number.isFinite)) return;
        ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash);
        ctx.moveTo(X(x0), clampY(Y(y0))); ctx.lineTo(X(x1), clampY(Y(y1))); ctx.stroke(); ctx.setLineDash([]);
      },
      dot: (x, y, color, r = 4.5, ring = false) => {
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        ctx.beginPath(); ctx.arc(X(x), clampY(Y(y)), r, 0, Math.PI * 2);
        if (ring) { ctx.fillStyle = pal.bg; ctx.fill(); ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.stroke(); }
        else { ctx.fillStyle = color; ctx.fill(); }
      },
      label: (text, x, y, color, o = {}) => {
        ctx.fillStyle = color;
        ctx.font = `${o.bold ? '600 ' : ''}12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
        ctx.textAlign = o.align ?? 'left'; ctx.textBaseline = 'alphabetic';
        ctx.fillText(text, X(x) + (o.dx ?? 0), clampY(Y(y)) + (o.dy ?? 0));
      },
      poly: (pts, fill, stroke, strokeWidth = 1) => {
        if (pts.length < 3 || pts.some(([x, y]) => !Number.isFinite(x) || !Number.isFinite(y))) return;
        ctx.beginPath();
        pts.forEach(([x, y], i) => { const px = X(x); const py = clampY(Y(y)); if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
        ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
        if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = strokeWidth; ctx.stroke(); }
      },
      band: (x0, x1, fill) => {
        ctx.fillStyle = fill;
        const a = X(x0); const b = X(x1);
        ctx.fillRect(Math.min(a, b), area.t, Math.abs(b - a), area.h);
      },
    };
    this.scene?.(sc);
    ctx.restore();
  }
}

function logTicks(lo: number, hi: number): number[] {
  const out: number[] = [];
  const e0 = Math.floor(Math.log10(lo));
  const e1 = Math.ceil(Math.log10(hi));
  const step = e1 - e0 > 14 ? 2 : 1;
  for (let e = e0; e <= e1; e += step) out.push(10 ** e);
  return out;
}
