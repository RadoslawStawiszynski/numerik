import {
  convergenceSeries, effectiveN, estimateOrder, geometricNs, integrate, INTEGRATION_METHODS,
  THEORETICAL_ORDER,
} from '../core/integration';
import type { ConvergencePoint, IntegrationMethod, Shape } from '../core/integration';
import { referenceIntegral } from '../core/reference';
import type { ReferenceResult } from '../core/reference';
import { fmt, fmtSci, parseNumber } from '../core/format';
import { parseFunction } from '../core/parser';
import type { ParsedFunction } from '../core/parser';
import { Chart } from './chart';
import type { Palette, Scene } from './chart';
import { debounce, esc, qs, reducedMotion, tween } from './dom';
import type { View } from './dom';
import { t } from './i18n';
import type { Key } from './i18n';
import { renderMath } from './katex';
import { autoYRange, parabola, sample, withAlpha } from './plotutil';
import { pick, pickInt } from './state';

interface Preset { id: Key; f: string; a: string; b: string; n: number; m: IntegrationMethod }

const PRESETS: Preset[] = [
  { id: 'int.preset.x2', f: 'x^2', a: '0', b: '3', n: 6, m: 'left' },
  { id: 'int.preset.sin', f: 'sin(x)', a: '0', b: 'pi', n: 6, m: 'trapezoid' },
  { id: 'int.preset.sinper', f: 'sin(x)', a: '0', b: '2pi', n: 8, m: 'trapezoid' },
  { id: 'int.preset.gauss', f: 'exp(-x^2)', a: '-2', b: '2', n: 8, m: 'simpson' },
  { id: 'int.preset.pi', f: '4/(1+x^2)', a: '0', b: '1', n: 8, m: 'midpoint' },
  { id: 'int.preset.sqrt', f: 'sqrt(x)', a: '0', b: '1', n: 8, m: 'simpson' },
  { id: 'int.preset.abs', f: 'abs(x-0.4)', a: '0', b: '1', n: 8, m: 'trapezoid' },
  { id: 'int.preset.step', f: 'floor(3x)', a: '0', b: '2', n: 10, m: 'midpoint' },
  { id: 'int.preset.osc', f: 'sin(1/x)', a: '0.05', b: '1', n: 20, m: 'simpson' },
];

const METHOD_KEY: Record<IntegrationMethod, Key> = {
  left: 'int.method.left', right: 'int.method.right', midpoint: 'int.method.midpoint',
  trapezoid: 'int.method.trapezoid', simpson: 'int.method.simpson',
};
const METHOD_COLOR: Record<IntegrationMethod, keyof Palette> = {
  left: 'c2', right: 'c3', midpoint: 'c1', trapezoid: 'c5', simpson: 'c4',
};
const METHOD_DASH: Record<IntegrationMethod, number[]> = {
  left: [], right: [7, 4], midpoint: [2, 3], trapezoid: [10, 3, 2, 3], simpson: [],
};
const EVALS: Record<IntegrationMethod, (n: number) => number> = {
  left: (n) => n, right: (n) => n, midpoint: (n) => n, trapezoid: (n) => n + 1, simpson: (n) => n + 1,
};

const N_MAX = 100000;
const N_SLIDER_MAX = 200;
const SHAPES_MAX_N = 1500;
const CONV_N_MAX = 2048;
const CONV_FLOOR = 1e-17;

interface State { f: string; a: string; b: string; n: number; m: IntegrationMethod }

interface Computed {
  fn: ParsedFunction;
  a: number;
  b: number;
  ref: ReferenceResult;
}

export class IntegrationView implements View {
  private s: State;
  private root!: HTMLElement;
  private plot!: Chart;
  private conv!: Chart;
  private comp: Computed | null = null;
  private error: string | null = null;
  private convCache = new Map<IntegrationMethod, ConvergencePoint[]>();
  private cache: { key: string; comp: Computed } | null = null;
  private grow = 1;
  private cancelGrow: (() => void) | null = null;
  private animRaf = 0;
  private animating = false;
  onChange: () => void = () => undefined;

  constructor(params: URLSearchParams) {
    this.s = {
      f: params.get('f') ?? 'sin(x)',
      a: params.get('a') ?? '0',
      b: params.get('b') ?? 'pi',
      n: pickInt(params.get('n'), 1, N_MAX, 6),
      m: pick(params.get('m'), INTEGRATION_METHODS, 'trapezoid'),
    };
  }

  getParams(): URLSearchParams {
    return new URLSearchParams({ f: this.s.f, a: this.s.a, b: this.s.b, n: String(this.s.n), m: this.s.m });
  }

  mount(root: HTMLElement): void {
    this.root = root;
    this.build();
  }

  relocalize(): void {
    this.stopAnimation();
    this.destroyCharts();
    this.build();
  }

  destroy(): void {
    this.stopAnimation();
    this.cancelGrow?.();
    this.destroyCharts();
  }

  private destroyCharts(): void {
    this.plot?.destroy();
    this.conv?.destroy();
  }

  // ---------------------------------------------------------------- DOM

  private build(): void {
    const presetOpts = PRESETS.map((p, i) => `<option value="${i}">${esc(t(p.id))}</option>`).join('');
    const methodRadios = INTEGRATION_METHODS.map((m) => `
      <label class="radio"><input type="radio" name="method" value="${m}" ${m === this.s.m ? 'checked' : ''}>
        <span class="swatch" style="--sw: var(--${METHOD_COLOR[m]})"></span><span>${esc(t(METHOD_KEY[m]))}</span></label>`).join('');
    this.root.innerHTML = `
    <div class="layout">
      <section class="panel controls" aria-label="${esc(t('common.params'))}">
        <div class="field">
          <label for="f-input">${esc(t('common.function'))}</label>
          <div class="fx"><span aria-hidden="true">f(x) =</span><input id="f-input" class="mono" type="text" spellcheck="false" autocomplete="off" autocapitalize="off" aria-describedby="f-help f-err"></div>
          <p id="f-help" class="hint">${esc(t('common.function.hint'))}</p>
          <p id="f-err" class="err" role="alert" hidden></p>
        </div>
        <div class="field">
          <label for="preset">${esc(t('common.presets'))}</label>
          <select id="preset"><option value="">${esc(t('common.presets.pick'))}</option>${presetOpts}</select>
        </div>
        <div class="row2">
          <div class="field"><label for="a-input">${esc(t('int.a'))}</label><input id="a-input" class="mono" type="text" inputmode="decimal" autocomplete="off"></div>
          <div class="field"><label for="b-input">${esc(t('int.b'))}</label><input id="b-input" class="mono" type="text" inputmode="decimal" autocomplete="off"></div>
        </div>
        <p id="range-err" class="err" role="alert" hidden></p>
        <fieldset class="field">
          <legend>${esc(t('common.method'))}</legend>
          <div class="radios">${methodRadios}</div>
        </fieldset>
        <div class="field">
          <label for="n-input">${esc(t('int.n'))}</label>
          <div class="row-n">
            <input id="n-slider" type="range" min="1" max="${N_SLIDER_MAX}" step="1" aria-label="${esc(t('int.n.slider'))}">
            <input id="n-input" class="mono n-num" type="number" min="1" max="${N_MAX}" step="1" inputmode="numeric">
          </div>
          <p id="n-err" class="err" role="alert" hidden></p>
          <button id="anim" type="button" class="btn primary"></button>
        </div>
      </section>

      <div class="stack">
        <section class="card" aria-labelledby="plot-h">
          <h2 id="plot-h">${esc(t('int.plot.title'))}</h2>
          <div class="canvas-wrap plot"><canvas id="plot" role="img" aria-label=""></canvas><div id="plot-msg" class="canvas-msg" hidden></div></div>
          <p id="hover-readout" class="hint mono" aria-hidden="true">&nbsp;</p>
        </section>

        <section class="card" aria-labelledby="res-h">
          <h2 id="res-h">${esc(t('int.result.title'))}</h2>
          <dl class="stats" id="stats"></dl>
          <p id="notes" class="notes"></p>
        </section>

        <section class="card" aria-labelledby="cmp-h">
          <h2 id="cmp-h">${esc(t('int.compare.title'))}</h2>
          <div class="table-wrap"><table id="cmp-table"></table></div>
        </section>

        <section class="card" aria-labelledby="conv-h">
          <h2 id="conv-h">${esc(t('int.conv.title'))}</h2>
          <div class="canvas-wrap conv"><canvas id="conv" role="img" aria-label="${esc(t('int.conv.alt'))}"></canvas></div>
          <p class="hint">${esc(t('int.conv.hint'))}</p>
          <div class="table-wrap"><table id="ord-table"></table></div>
          <p class="hint">${esc(t('int.conv.note.sing'))}</p>
        </section>

        <section class="card theory" aria-labelledby="th-h">
          <h2 id="th-h">${esc(t('common.theory'))}</h2>
          <div id="theory"></div>
        </section>
      </div>
    </div>`;

    qs<HTMLInputElement>(this.root, '#f-input').value = this.s.f;
    qs<HTMLInputElement>(this.root, '#a-input').value = this.s.a;
    qs<HTMLInputElement>(this.root, '#b-input').value = this.s.b;
    this.syncN();
    this.buildTheory();
    this.wire();

    this.plot = new Chart(qs<HTMLCanvasElement>(this.root, '#plot'), { zeroAxes: true, xLabel: 'x', yLabel: 'f(x)' });
    this.plot.prepare = (a) => this.preparePlot(a);
    this.plot.setScene((sc) => this.drawPlot(sc));
    this.plot.onHover = () => { if (!this.plot.hover) this.setReadout(''); };
    this.conv = new Chart(qs<HTMLCanvasElement>(this.root, '#conv'), {
      xScale: 'log', yScale: 'log', xLabel: t('int.conv.n'), yLabel: t('int.conv.err'),
      margin: { l: 64, r: 24, t: 12, b: 34 },
    });
    this.conv.prepare = () => this.prepareConv();
    this.conv.setScene((sc) => this.drawConv(sc));
    this.compute(true);
    this.updateAnimButton();
  }

  private buildTheory(): void {
    const sections: [Key, Key][] = [
      ['theory.int.left.name', 'theory.int.left.body'],
      ['theory.int.mid.name', 'theory.int.mid.body'],
      ['theory.int.trap.name', 'theory.int.trap.body'],
      ['theory.int.simp.name', 'theory.int.simp.body'],
      ['theory.int.order.name', 'theory.int.order.body'],
    ];
    const open = (i: number) => (i === 0 ? ' open' : '');
    qs(this.root, '#theory').innerHTML =
      `<p>${renderMath(t('theory.int.intro'))}</p>` +
      sections.map(([n, b], i) => `<details${open(i)}><summary>${esc(t(n))}</summary><div class="detail-body">${renderMath(t(b))}</div></details>`).join('');
  }

  private syncN(): void {
    qs<HTMLInputElement>(this.root, '#n-input').value = String(this.s.n);
    qs<HTMLInputElement>(this.root, '#n-slider').value = String(Math.min(this.s.n, N_SLIDER_MAX));
  }

  private wire(): void {
    const r = this.root;
    const fIn = qs<HTMLInputElement>(r, '#f-input');
    const recompute = debounce(() => this.compute(false, true), 140);
    fIn.addEventListener('input', () => { this.s.f = fIn.value; recompute(); });
    qs<HTMLInputElement>(r, '#a-input').addEventListener('input', (e) => { this.s.a = (e.target as HTMLInputElement).value; recompute(); });
    qs<HTMLInputElement>(r, '#b-input').addEventListener('input', (e) => { this.s.b = (e.target as HTMLInputElement).value; recompute(); });
    qs<HTMLSelectElement>(r, '#preset').addEventListener('change', (e) => {
      const sel = e.target as HTMLSelectElement;
      const p = PRESETS[Number(sel.value)];
      if (!p) return;
      this.stopAnimation();
      this.s = { f: p.f, a: p.a, b: p.b, n: p.n, m: p.m };
      fIn.value = p.f;
      qs<HTMLInputElement>(r, '#a-input').value = p.a;
      qs<HTMLInputElement>(r, '#b-input').value = p.b;
      r.querySelectorAll<HTMLInputElement>('input[name=method]').forEach((i) => { i.checked = i.value === p.m; });
      this.syncN();
      this.compute(false, true, true);
      sel.value = '';
    });
    r.querySelectorAll<HTMLInputElement>('input[name=method]').forEach((i) =>
      i.addEventListener('change', () => {
        if (!i.checked) return;
        this.s.m = i.value as IntegrationMethod;
        this.compute(false, false, true);
      }));
    const slider = qs<HTMLInputElement>(r, '#n-slider');
    slider.addEventListener('input', () => {
      this.stopAnimation();
      this.s.n = Number(slider.value);
      this.syncN();
      this.compute();
    });
    const nIn = qs<HTMLInputElement>(r, '#n-input');
    nIn.addEventListener('input', () => {
      this.stopAnimation();
      const v = Number(nIn.value);
      const err = qs(r, '#n-err');
      if (Number.isInteger(v) && v >= 1 && v <= N_MAX) {
        err.hidden = true;
        this.s.n = v;
        qs<HTMLInputElement>(r, '#n-slider').value = String(Math.min(v, N_SLIDER_MAX));
        this.compute();
      } else {
        err.hidden = false;
        err.textContent = t('int.error.n');
      }
    });
    qs<HTMLButtonElement>(r, '#anim').addEventListener('click', () => {
      if (this.animating) this.stopAnimation(); else this.startAnimation();
    });
  }

  // ---------------------------------------------------------------- animation of n

  private startAnimation(): void {
    this.animating = true;
    this.updateAnimButton();
    const nEnd = 96;
    const duration = reducedMotion() ? 12000 : 7000;
    const t0 = performance.now();
    const step = (now: number) => {
      if (!this.animating) return;
      const p = Math.min(1, (now - t0) / duration);
      const n = Math.max(1, Math.round(nEnd ** p));
      if (n !== this.s.n) {
        this.s.n = n;
        this.syncN();
        this.compute();
      }
      if (p < 1) this.animRaf = requestAnimationFrame(step);
      else this.stopAnimation();
    };
    this.s.n = 1;
    this.syncN();
    this.compute();
    this.animRaf = requestAnimationFrame(step);
  }

  private stopAnimation(): void {
    this.animating = false;
    cancelAnimationFrame(this.animRaf);
    if (this.root?.isConnected) this.updateAnimButton();
  }

  private updateAnimButton(): void {
    const b = qs<HTMLButtonElement>(this.root, '#anim');
    b.textContent = this.animating ? `⏸ ${t('int.stop')}` : `▶ ${t('int.animate')}`;
    b.setAttribute('aria-pressed', String(this.animating));
  }

  // ---------------------------------------------------------------- compute

  private compute(first = false, structural = false, regrow = false): void {
    const r = this.root;
    const fErr = qs(r, '#f-err');
    const rErr = qs(r, '#range-err');
    this.error = null;
    this.comp = null;
    fErr.hidden = true;
    rErr.hidden = true;

    let fn: ParsedFunction | null = null;
    try {
      fn = parseFunction(this.s.f);
    } catch (e) {
      fErr.hidden = false;
      fErr.textContent = e instanceof Error ? e.message : String(e);
      this.error = 'f';
    }
    const a = parseNumber(this.s.a);
    const b = parseNumber(this.s.b);
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
      rErr.hidden = false;
      rErr.textContent = t('int.error.range');
      this.error = this.error ?? 'range';
    }
    if (fn && !this.error) {
      const key = `${fn.source}|${a}|${b}`;
      if (this.cache?.key !== key) {
        const ref = referenceIntegral(fn.f, a, b);
        this.cache = { key, comp: { fn, a, b, ref } };
        this.comp = this.cache.comp;
        this.computeConvergence();
      }
      this.comp = this.cache.comp;
    }

    this.renderResults();
    this.renderPlotAria();
    if (regrow || first || structural) this.startGrow();
    this.plot.requestDraw();
    this.conv.requestDraw();
    this.onChange();
  }

  private computeConvergence(): void {
    const c = this.comp;
    if (!c) return;
    this.convCache.clear();
    const ns = geometricNs(CONV_N_MAX, 10);
    for (const m of INTEGRATION_METHODS) {
      this.convCache.set(m, convergenceSeries(c.fn.f, c.a, c.b, ns, m, c.ref.value));
    }
  }

  private startGrow(): void {
    this.cancelGrow?.();
    this.grow = 0;
    this.cancelGrow = tween(420, (p) => { this.grow = p; this.plot.requestDraw(); });
  }

  // ---------------------------------------------------------------- results

  private renderResults(): void {
    const stats = qs(this.root, '#stats');
    const notes = qs(this.root, '#notes');
    const cmp = qs(this.root, '#cmp-table');
    const ord = qs(this.root, '#ord-table');
    const c = this.comp;
    if (!c) {
      stats.innerHTML = '';
      notes.textContent = '';
      cmp.innerHTML = '';
      ord.innerHTML = '';
      return;
    }
    const res = integrate(c.fn.f, c.a, c.b, this.s.n, this.s.m, { shapes: false });
    const ref = c.ref.value;
    const absErr = Math.abs(res.value - ref);
    const refTiny = Math.abs(ref) < 1e-12;
    const rel = refTiny ? NaN : absErr / Math.abs(ref);
    const stat = (label: string, value: string, cls = '') =>
      `<div class="stat ${cls}"><dt>${esc(label)}</dt><dd class="mono">${esc(value)}</dd></div>`;
    stats.innerHTML =
      stat(t('int.result.approx'), fmt(res.value, 12), 'primary') +
      stat(t('int.result.exact'), fmt(ref, 12)) +
      stat(t('int.result.abs'), fmtSci(absErr, 3)) +
      stat(t('int.result.rel'), refTiny ? '—' : fmtSci(rel, 3)) +
      stat(t('int.result.n'), String(res.n));
    const msgs: string[] = [];
    if (res.n !== this.s.n) msgs.push(t('int.result.simpson.even', { n: res.n }));
    if (res.nonFinite) msgs.push(`<strong>${esc(t('int.result.nonfinite'))}</strong>`);
    if (refTiny && Number.isFinite(ref)) msgs.push(esc(t('int.result.rel.na')));
    msgs.push(esc(t(c.ref.converged ? 'int.result.ref.info' : 'int.result.ref.warn', { err: fmtSci(c.ref.errorEstimate, 1) })));
    notes.innerHTML = msgs.map((m) => (m.startsWith('<') ? m : esc(m).replace(/&amp;/g, '&'))).join('<br>');

    const rows = INTEGRATION_METHODS.map((m) => {
      const r = integrate(c.fn.f, c.a, c.b, this.s.n, m, { shapes: false });
      const e = Math.abs(r.value - ref);
      const n = effectiveN(m, this.s.n);
      return `<tr class="${m === this.s.m ? 'current' : ''}"><th scope="row"><span class="swatch" style="--sw: var(--${METHOD_COLOR[m]})"></span>${esc(t(METHOD_KEY[m]))}</th>
        <td class="mono">${esc(fmt(r.value, 10))}</td><td class="mono">${esc(fmtSci(e, 3))}</td><td class="mono">${EVALS[m](n)}</td></tr>`;
    }).join('');
    cmp.innerHTML = `<thead><tr><th scope="col">${esc(t('int.compare.method'))}</th><th scope="col">${esc(t('int.compare.value'))}</th><th scope="col">${esc(t('int.compare.err'))}</th><th scope="col">${esc(t('int.compare.evals'))}</th></tr></thead><tbody>${rows}</tbody>`;

    const orows = INTEGRATION_METHODS.map((m) => {
      const p = estimateOrder(this.convCache.get(m) ?? []);
      return `<tr><th scope="row"><span class="swatch" style="--sw: var(--${METHOD_COLOR[m]})"></span>${esc(t(METHOD_KEY[m]))}</th>
        <td class="mono">${THEORETICAL_ORDER[m]}</td><td class="mono">${Number.isFinite(p) ? p.toFixed(2) : '—'}</td></tr>`;
    }).join('');
    ord.innerHTML = `<thead><tr><th scope="col">${esc(t('int.conv.table.method'))}</th><th scope="col">${esc(t('int.conv.table.theory'))}</th><th scope="col">${esc(t('int.conv.table.observed'))}</th></tr></thead><tbody>${orows}</tbody>`;
  }

  private renderPlotAria(): void {
    const canvas = this.plot.canvas;
    const msg = qs(this.root, '#plot-msg');
    if (!this.comp) {
      canvas.setAttribute('aria-label', t('common.empty'));
      msg.hidden = this.error === null;
      msg.textContent = this.error === 'f' ? qs(this.root, '#f-err').textContent : qs(this.root, '#range-err').textContent;
      return;
    }
    const res = integrate(this.comp.fn.f, this.comp.a, this.comp.b, this.s.n, this.s.m, { shapes: false });
    canvas.setAttribute('aria-label', t('int.plot.alt', {
      f: this.comp.fn.source, a: fmt(this.comp.a, 5), b: fmt(this.comp.b, 5), m: t(METHOD_KEY[this.s.m]), n: res.n,
    }));
    msg.hidden = true;
  }

  // ---------------------------------------------------------------- drawing

  private setReadout(text: string): void {
    const el = this.root.querySelector('#hover-readout');
    if (el) el.textContent = text === '' ? '\u00a0' : text;
  }

  private samples: { xs: Float64Array; ys: Float64Array; lo: number; hi: number } | null = null;

  /** Computes samples and the view before axes are drawn. */
  private preparePlot(area: { w: number; h: number }): void {
    const c = this.comp;
    this.samples = null;
    const msg = qs(this.root, '#plot-msg');
    if (!c) {
      this.plot.setView({ xmin: -1, xmax: 1, ymin: -1, ymax: 1 });
      return;
    }
    const lo = Math.min(c.a, c.b);
    const hi = Math.max(c.a, c.b);
    const span = hi - lo || 1;
    const x0 = lo - 0.05 * span;
    const x1 = hi + 0.05 * span;
    const { xs, ys } = sample(c.fn.f, x0, x1, Math.max(240, Math.round(area.w * 1.5)));
    // y-range from the integration interval only, so the part that matters stays readable
    const inside: number[] = [];
    for (let i = 0; i < xs.length; i++) if (xs[i]! >= lo && xs[i]! <= hi) inside.push(ys[i]!);
    const yr = autoYRange(inside, [0]);
    if (!yr) {
      msg.hidden = false;
      msg.textContent = t('common.empty');
      this.plot.setView({ xmin: x0, xmax: x1, ymin: -1, ymax: 1 });
      return;
    }
    msg.hidden = true;
    this.samples = { xs, ys, lo, hi };
    this.plot.setView({ xmin: x0, xmax: x1, ymin: yr[0], ymax: yr[1] });
  }

  private drawPlot(sc: Scene): void {
    const { pal, area } = sc;
    const c = this.comp;
    const smp = this.samples;
    if (!c || !smp) return;
    const { xs, ys, lo, hi } = smp;
    const view = this.plot.getView();

    const color = pal[METHOD_COLOR[this.s.m]];
    const fill = withAlpha(color, 0.3);
    const g = this.grow;
    // beyond this many panels the shapes are sub-pixel anyway; skip them to keep redraws fast
    const res = integrate(c.fn.f, c.a, c.b, this.s.n, this.s.m, { shapes: this.s.n <= SHAPES_MAX_N });
    const outline = res.shapes.length <= 120;
    const drawShape = (s: Shape) => {
      switch (s.kind) {
        case 'rect':
          sc.poly([[s.x0, 0], [s.x0, s.h * g], [s.x1, s.h * g], [s.x1, 0]], fill, outline ? color : undefined, 1.2);
          break;
        case 'trap':
          sc.poly([[s.x0, 0], [s.x0, s.y0 * g], [s.x1, s.y1 * g], [s.x1, 0]], fill, outline ? color : undefined, 1.2);
          break;
        case 'parab': {
          const p = parabola(s.x0, s.y0, (s.x0 + s.x2) / 2, s.ym, s.x2, s.y2);
          const pts: [number, number][] = [[s.x0, 0]];
          const m = 20;
          for (let i = 0; i <= m; i++) { const x = s.x0 + ((s.x2 - s.x0) * i) / m; pts.push([x, p(x) * g]); }
          pts.push([s.x2, 0]);
          sc.poly(pts, fill, outline ? color : undefined, 1.2);
          break;
        }
      }
    };
    res.shapes.forEach(drawShape);
    // nodes
    if (res.shapes.length <= 40) {
      for (const s of res.shapes) {
        if (s.kind === 'rect') {
          const xm = this.s.m === 'midpoint' ? (s.x0 + s.x1) / 2 : this.s.m === 'left' ? s.x0 : s.x1;
          sc.dot(xm, s.h * g, color, 3);
        } else if (s.kind === 'trap') {
          sc.dot(s.x0, s.y0 * g, color, 3); sc.dot(s.x1, s.y1 * g, color, 3);
        } else {
          sc.dot(s.x0, s.y0 * g, color, 3); sc.dot((s.x0 + s.x2) / 2, s.ym * g, color, 3); sc.dot(s.x2, s.y2 * g, color, 3);
        }
      }
    }
    // interval markers
    sc.seg(lo, view.ymin, lo, view.ymax, pal.muted, 1, [4, 4]);
    sc.seg(hi, view.ymin, hi, view.ymax, pal.muted, 1, [4, 4]);
    sc.line(xs, ys, pal.curve, 2.4);

    // hover crosshair
    const h = this.plot.hover;
    if (h && h.px >= area.l && h.px <= area.l + area.w) {
      const x = sc.invX(h.px);
      const y = c.fn.f(x);
      sc.seg(x, view.ymin, x, view.ymax, pal.muted, 1, [3, 3]);
      if (Number.isFinite(y)) sc.dot(x, y, pal.curve, 4.5, true);
      this.setReadout(t('int.hover.value', { x: fmt(x, 5), y: fmt(y, 6) }));
    }
  }

  private convView = { xmin: 1, xmax: CONV_N_MAX, ymin: 1e-16, ymax: 1 };

  private prepareConv(): void {
    const all = INTEGRATION_METHODS.flatMap((m) => (this.convCache.get(m) ?? []).map((p) => p.error))
      .filter((e) => e > 0 && Number.isFinite(e));
    if (all.length === 0) {
      this.convView = { xmin: 1, xmax: CONV_N_MAX, ymin: 1e-16, ymax: 1 };
    } else {
      const top = Math.max(...all);
      const ymax = 10 ** Math.ceil(Math.log10(top * 3));
      const ymin = Math.max(CONV_FLOOR, 10 ** Math.floor(Math.log10(Math.max(Math.min(...all), CONV_FLOOR))));
      this.convView = { xmin: 1, xmax: CONV_N_MAX, ymin: Math.min(ymin, ymax / 1e3), ymax };
    }
    this.conv.setView(this.convView);
  }

  private drawConv(sc: Scene): void {
    const { pal } = sc;
    const FLOOR = CONV_FLOOR;
    const view = this.convView;
    const ymax = view.ymax;
    // noise floor
    sc.seg(1, 1e-15, CONV_N_MAX, 1e-15, pal.muted, 1, [1, 4]);
    // guide lines n^-p
    const y0 = ymax / 2;
    for (const p of [1, 2, 4]) {
      const xEnd = Math.min(CONV_N_MAX, (y0 / view.ymin) ** (1 / p));
      sc.seg(1, y0, xEnd, y0 * xEnd ** -p, pal.gridStrong, 1.5, [5, 4]);
      sc.label(`n${p === 1 ? '⁻¹' : p === 2 ? '⁻²' : '⁻⁴'}`, xEnd, y0 * xEnd ** -p, pal.muted, { dx: -4, dy: -6, align: 'right' });
    }
    const order = INTEGRATION_METHODS.slice().sort((p, q) => (p === this.s.m ? 1 : q === this.s.m ? -1 : 0));
    for (const m of order) {
      const pts = this.convCache.get(m) ?? [];
      const xs = pts.map((p) => p.n);
      const ys = pts.map((p) => Math.max(p.error, FLOOR));
      sc.line(xs, ys, pal[METHOD_COLOR[m]], m === this.s.m ? 3.2 : 1.8, METHOD_DASH[m]);
    }
    // current n
    const n = effectiveN(this.s.m, this.s.n);
    if (n <= CONV_N_MAX && this.comp) {
      sc.seg(n, view.ymin, n, view.ymax, pal.text, 1, [2, 3]);
      const r = integrate(this.comp.fn.f, this.comp.a, this.comp.b, n, this.s.m, { shapes: false });
      const e = Math.max(Math.abs(r.value - this.comp.ref.value), FLOOR);
      sc.dot(n, e, pal[METHOD_COLOR[this.s.m]], 5.5, true);
    }
  }
}
