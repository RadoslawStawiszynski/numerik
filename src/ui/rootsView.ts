import { fmt, fmtSci, parseNumber } from '../core/format';
import { parseFunction } from '../core/parser';
import type { ParsedFunction } from '../core/parser';
import {
  bisection, linearRate, newton, numericDerivative, observedOrder, ROOT_METHODS, secant,
} from '../core/roots';
import type { BisectionStep, NewtonStep, RootMethod, RootRun, RootStatus, SecantStep } from '../core/roots';
import { Chart } from './chart';
import type { Palette, Scene } from './chart';
import { debounce, esc, qs, reducedMotion } from './dom';
import type { View } from './dom';
import { t } from './i18n';
import type { Key } from './i18n';
import { renderMath, texToHtml } from './katex';
import { autoYRange, sample, withAlpha } from './plotutil';
import { ABOVE_SLOTS, BELOW_SLOTS, layoutLabels } from './labels';
import { pick } from './state';

interface State {
  f: string; m: RootMethod; a: string; b: string; x0: string; x1: string;
  tol: string; it: string; d: 'symbolic' | 'numeric'; xmin: string; xmax: string; k: number | null; z: boolean;
}

interface Preset { id: Key; group: 'ok' | 'fail'; s: Partial<State> & { f: string; a: string; b: string; x0: string; x1: string; m: RootMethod } }

const PRESETS: Preset[] = [
  { id: 'root.preset.cosx', group: 'ok', s: { f: 'cos(x)-x', a: '0', b: '1', x0: '1', x1: '0', m: 'newton' } },
  { id: 'root.preset.sqrt2', group: 'ok', s: { f: 'x^2-2', a: '1', b: '2', x0: '1', x1: '2', m: 'newton' } },
  { id: 'root.preset.cubic', group: 'ok', s: { f: 'x^3-x-2', a: '1', b: '2', x0: '1', x1: '2', m: 'bisection' } },
  { id: 'root.preset.expx', group: 'ok', s: { f: 'exp(x)-3x', a: '0', b: '1', x0: '0', x1: '1', m: 'secant' } },
  { id: 'root.preset.fail.cbrt', group: 'fail', s: { f: 'cbrt(x)', a: '-1', b: '2', x0: '1', x1: '2', m: 'newton' } },
  { id: 'root.preset.fail.atan', group: 'fail', s: { f: 'atan(x)', a: '-1', b: '2', x0: '1.5', x1: '2', m: 'newton' } },
  { id: 'root.preset.fail.cycle', group: 'fail', s: { f: 'x^3-2x+2', a: '-3', b: '-1', x0: '0', x1: '1', m: 'newton' } },
  { id: 'root.preset.fail.zero', group: 'fail', s: { f: 'x^3-3x+1', a: '0', b: '1', x0: '1', x1: '2', m: 'newton' } },
  { id: 'root.preset.fail.double', group: 'fail', s: { f: '(x-1)^2*(x+2)', a: '0', b: '2', x0: '3', x1: '2.5', m: 'bisection' } },
  { id: 'root.preset.fail.pole', group: 'fail', s: { f: '1/x', a: '-1', b: '2', x0: '0.5', x1: '1', m: 'bisection' } },
];

const METHOD_KEY: Record<RootMethod, Key> = {
  newton: 'root.method.newton', bisection: 'root.method.bisection', secant: 'root.method.secant',
};
const METHOD_COLOR: Record<RootMethod, keyof Palette> = { newton: 'c1', bisection: 'c2', secant: 'c3' };
const METHOD_DASH: Record<RootMethod, number[]> = { newton: [], bisection: [7, 4], secant: [2, 3] };
const THEORY_ORDER: Record<RootMethod, string> = { newton: '2', bisection: '1', secant: '1.618' };
const TOL_OPTIONS = ['1e-4', '1e-6', '1e-8', '1e-10', '1e-12', '1e-14'];
const CONV_FLOOR = 1e-17;

const DEFAULTS: State = {
  f: 'cos(x)-x', m: 'newton', a: '0', b: '1', x0: '1', x1: '0', tol: '1e-12', it: '60',
  d: 'symbolic', xmin: '', xmax: '', k: null, z: false,
};

interface Setup {
  fn: ParsedFunction;
  df: (x: number) => number;
  usedFallback: boolean;
  a: number; b: number; x0: number; x1: number;
  tol: number; maxIter: number;
  runs: { newton: RootRun<NewtonStep>; bisection: RootRun<BisectionStep>; secant: RootRun<SecantStep> };
  /** bisection brackets after 0..N steps */
  brackets: [number, number][];
  refRoot: number;
}

export class RootsView implements View {
  private s: State;
  private root!: HTMLElement;
  private plot!: Chart;
  private conv!: Chart;
  private setup: Setup | null = null;
  private playing = false;
  private playTimer = 0;
  onChange: () => void = () => undefined;

  constructor(params: URLSearchParams) {
    const k = params.get('k');
    this.s = {
      f: params.get('f') ?? DEFAULTS.f,
      m: pick(params.get('m'), ROOT_METHODS, DEFAULTS.m),
      a: params.get('a') ?? DEFAULTS.a,
      b: params.get('b') ?? DEFAULTS.b,
      x0: params.get('x0') ?? DEFAULTS.x0,
      x1: params.get('x1') ?? DEFAULTS.x1,
      tol: params.get('tol') ?? DEFAULTS.tol,
      it: params.get('it') ?? DEFAULTS.it,
      d: pick(params.get('d'), ['symbolic', 'numeric'] as const, DEFAULTS.d),
      xmin: params.get('xmin') ?? '',
      xmax: params.get('xmax') ?? '',
      k: k !== null && /^\d{1,3}$/.test(k) ? Number(k) : null,
      z: params.get('z') === '1',
    };
  }

  getParams(): URLSearchParams {
    const s = this.s;
    const p = new URLSearchParams({ f: s.f, m: s.m, a: s.a, b: s.b, x0: s.x0, x1: s.x1, tol: s.tol, it: s.it, d: s.d });
    if (s.xmin !== '') p.set('xmin', s.xmin);
    if (s.xmax !== '') p.set('xmax', s.xmax);
    if (s.k !== null) p.set('k', String(s.k));
    if (s.z) p.set('z', '1');
    return p;
  }

  mount(root: HTMLElement): void {
    this.root = root;
    this.build();
  }

  relocalize(): void {
    this.pause();
    this.plot.destroy();
    this.conv.destroy();
    this.build();
  }

  destroy(): void {
    this.pause();
    this.plot?.destroy();
    this.conv?.destroy();
  }

  // ---------------------------------------------------------------- DOM

  private build(): void {
    const opt = (g: 'ok' | 'fail') => PRESETS.map((p, i) => ({ p, i })).filter(({ p }) => p.group === g)
      .map(({ p, i }) => `<option value="${i}">${esc(t(p.id))}</option>`).join('');
    const methods = ROOT_METHODS.map((m) => `
      <label class="radio"><input type="radio" name="rmethod" value="${m}" ${m === this.s.m ? 'checked' : ''}>
        <span class="swatch" style="--sw: var(--${METHOD_COLOR[m]})"></span><span>${esc(t(METHOD_KEY[m]))}</span></label>`).join('');
    const tolOpts = [...new Set([...TOL_OPTIONS, this.s.tol])].map((v) => `<option value="${esc(v)}" ${v === this.s.tol ? 'selected' : ''}>${esc(v)}</option>`).join('');
    const field = (id: string, label: string, extra = '') =>
      `<div class="field"><label for="${id}">${esc(label)}</label><input id="${id}" class="mono" type="text" inputmode="decimal" autocomplete="off" ${extra}></div>`;
    this.root.innerHTML = `
    <div class="layout">
      <section class="panel controls" aria-label="${esc(t('common.params'))}">
        <div class="field">
          <label for="rf-input">${esc(t('root.f'))}</label>
          <div class="fx"><span aria-hidden="true">f(x) =</span><input id="rf-input" class="mono" type="text" spellcheck="false" autocomplete="off" autocapitalize="off" aria-describedby="rf-help rf-err"></div>
          <p id="rf-help" class="hint">${esc(t('common.function.hint'))}</p>
          <p id="rf-err" class="err" role="alert" hidden></p>
        </div>
        <div class="field">
          <label for="rpreset">${esc(t('common.presets'))}</label>
          <select id="rpreset"><option value="">${esc(t('common.presets.pick'))}</option>
            <optgroup label="${esc(t('common.presets'))}">${opt('ok')}</optgroup>
            <optgroup label="${esc(t('root.status.diverged.title'))} / ${esc(t('root.status.zero-derivative.title'))}…">${opt('fail')}</optgroup>
          </select>
        </div>
        <fieldset class="field"><legend>${esc(t('common.method'))}</legend><div class="radios">${methods}</div></fieldset>
        <fieldset class="field params">
          <legend>${esc(t('common.params'))}</legend>
          <div class="group" data-for="bisection"><span class="group-title">${esc(t('root.params.bracket'))}</span>
            <div class="row2">${field('ra-input', t('root.params.a'))}${field('rb-input', t('root.params.b'))}</div></div>
          <div class="group" data-for="newton"><span class="group-title">${esc(t('root.params.x0'))}</span>${field('rx0-input', 'x₀')}</div>
          <div class="group" data-for="secant"><span class="group-title">${esc(t('root.params.x1'))}</span>${field('rx1-input', 'x₁')}</div>
          <div class="field"><label for="rd-select">${esc(t('root.params.deriv'))}</label>
            <select id="rd-select"><option value="symbolic">${esc(t('root.params.deriv.symbolic'))}</option><option value="numeric">${esc(t('root.params.deriv.numeric'))}</option></select>
            <p id="rd-note" class="hint"></p></div>
          <div class="row2">
            <div class="field"><label for="rtol">${esc(t('root.params.tol'))}</label><select id="rtol">${tolOpts}</select></div>
            ${field('rit-input', t('root.params.maxIter'))}
          </div>
          <div class="field"><span class="group-title">${esc(t('root.params.view'))}</span>
            <div class="row2">${field('rxmin-input', t('root.params.xmin'), `placeholder="${esc(t('root.params.view.auto'))}"`)}${field('rxmax-input', t('root.params.xmax'), `placeholder="${esc(t('root.params.view.auto'))}"`)}</div></div>
        </fieldset>
        <p id="rparam-err" class="err" role="alert" hidden></p>
      </section>

      <div class="stack">
        <section class="card" aria-labelledby="rplot-h">
          <h2 id="rplot-h">${esc(t('root.plot.title'))}</h2>
          <div class="canvas-wrap plot"><canvas id="rplot" role="img" aria-label=""></canvas><div id="rplot-msg" class="canvas-msg" hidden></div></div>
          <div class="stepper" role="group" aria-label="${esc(t('root.step.legend'))}">
            <button id="s-first" type="button" class="btn icon" aria-label="${esc(t('root.step.reset'))}" title="${esc(t('root.step.reset'))}">⏮</button>
            <button id="s-prev" type="button" class="btn icon" aria-label="${esc(t('root.step.prev'))}" title="${esc(t('root.step.prev'))}">◀</button>
            <button id="s-play" type="button" class="btn primary"></button>
            <button id="s-next" type="button" class="btn icon" aria-label="${esc(t('root.step.next'))}" title="${esc(t('root.step.next'))}">▶</button>
            <button id="s-last" type="button" class="btn icon" aria-label="${esc(t('root.step.end'))}" title="${esc(t('root.step.end'))}">⏭</button>
            <input id="s-range" type="range" min="0" max="0" step="1" aria-label="${esc(t('root.step.label'))}">
            <span id="s-count" class="mono step-count"></span>
          </div>
          <label class="check"><input id="s-zoom" type="checkbox"> <span>${esc(t('root.step.zoom'))}</span></label>
          <p id="step-desc" class="step-desc" aria-live="polite"></p>
        </section>

        <section class="card" aria-labelledby="rstat-h">
          <h2 id="rstat-h">${esc(t('root.result.title'))}</h2>
          <div id="status" class="status" role="status"></div>
          <dl class="stats" id="rstats"></dl>
        </section>

        <section class="card" aria-labelledby="rtab-h">
          <h2 id="rtab-h">${esc(t('root.table.title'))}</h2>
          <div class="table-wrap scroll" id="rtab-wrap"><table id="rtable"></table></div>
        </section>

        <section class="card" aria-labelledby="rconv-h">
          <h2 id="rconv-h">${esc(t('root.compare.title'))}</h2>
          <div class="canvas-wrap conv"><canvas id="rconv" role="img" aria-label="${esc(t('root.compare.alt'))}"></canvas></div>
          <p class="hint">${esc(t('root.compare.hint'))}</p>
          <div class="table-wrap"><table id="rcmp"></table></div>
        </section>

        <section class="card theory" aria-labelledby="rth-h">
          <h2 id="rth-h">${esc(t('common.theory'))}</h2>
          <div id="rtheory"></div>
        </section>
      </div>
    </div>`;

    const v = (id: string, val: string) => { qs<HTMLInputElement>(this.root, id).value = val; };
    v('#rf-input', this.s.f); v('#ra-input', this.s.a); v('#rb-input', this.s.b);
    v('#rx0-input', this.s.x0); v('#rx1-input', this.s.x1); v('#rit-input', this.s.it);
    v('#rxmin-input', this.s.xmin); v('#rxmax-input', this.s.xmax);
    qs<HTMLSelectElement>(this.root, '#rd-select').value = this.s.d;

    const th: [Key, Key][] = [
      ['theory.root.newton.name', 'theory.root.newton.body'],
      ['theory.root.bisect.name', 'theory.root.bisect.body'],
      ['theory.root.secant.name', 'theory.root.secant.body'],
      ['theory.root.fail.name', 'theory.root.fail.body'],
    ];
    qs(this.root, '#rtheory').innerHTML = th.map(([n, b], i) =>
      `<details${i === 0 ? ' open' : ''}><summary>${esc(t(n))}</summary><div class="detail-body">${renderMath(t(b))}</div></details>`).join('');

    this.wire();
    this.plot = new Chart(qs<HTMLCanvasElement>(this.root, '#rplot'), { zeroAxes: true, xLabel: 'x', yLabel: 'f(x)' });
    this.plot.prepare = (a) => this.preparePlot(a);
    this.plot.setScene((sc) => this.drawPlot(sc));
    this.conv = new Chart(qs<HTMLCanvasElement>(this.root, '#rconv'), {
      yScale: 'log', xLabel: t('root.compare.k'), yLabel: t('root.compare.err'), margin: { l: 64, r: 24, t: 12, b: 34 },
    });
    this.conv.prepare = () => this.prepareConv();
    this.conv.setScene((sc) => this.drawConv(sc));
    this.recompute();
  }

  private wire(): void {
    const r = this.root;
    const recompute = debounce(() => { this.s.k = null; this.recompute(); }, 140);
    const bind = (id: string, key: keyof State) => {
      const el = qs<HTMLInputElement>(r, id);
      el.addEventListener('input', () => { (this.s[key] as string) = el.value; recompute(); });
    };
    bind('#rf-input', 'f'); bind('#ra-input', 'a'); bind('#rb-input', 'b'); bind('#rx0-input', 'x0');
    bind('#rx1-input', 'x1'); bind('#rit-input', 'it'); bind('#rxmin-input', 'xmin'); bind('#rxmax-input', 'xmax');
    qs<HTMLSelectElement>(r, '#rtol').addEventListener('change', (e) => { this.s.tol = (e.target as HTMLSelectElement).value; this.s.k = null; this.recompute(); });
    qs<HTMLSelectElement>(r, '#rd-select').addEventListener('change', (e) => { this.s.d = (e.target as HTMLSelectElement).value as State['d']; this.s.k = null; this.recompute(); });
    r.querySelectorAll<HTMLInputElement>('input[name=rmethod]').forEach((i) => i.addEventListener('change', () => {
      if (!i.checked) return;
      this.pause();
      this.s.m = i.value as RootMethod;
      this.s.k = null;
      this.recompute();
    }));
    qs<HTMLSelectElement>(r, '#rpreset').addEventListener('change', (e) => {
      const sel = e.target as HTMLSelectElement;
      const p = PRESETS[Number(sel.value)];
      if (!p) return;
      this.pause();
      this.s = { ...DEFAULTS, ...p.s, k: null };
      const v = (id: string, val: string) => { qs<HTMLInputElement>(r, id).value = val; };
      v('#rf-input', this.s.f); v('#ra-input', this.s.a); v('#rb-input', this.s.b);
      v('#rx0-input', this.s.x0); v('#rx1-input', this.s.x1); v('#rit-input', this.s.it);
      v('#rxmin-input', ''); v('#rxmax-input', '');
      qs<HTMLSelectElement>(r, '#rtol').value = this.s.tol;
      qs<HTMLSelectElement>(r, '#rd-select').value = this.s.d;
      r.querySelectorAll<HTMLInputElement>('input[name=rmethod]').forEach((i) => { i.checked = i.value === this.s.m; });
      sel.value = '';
      this.recompute();
    });
    const go = (k: number) => { this.pause(); this.setK(k); };
    qs(r, '#s-first').addEventListener('click', () => go(0));
    qs(r, '#s-prev').addEventListener('click', () => go(this.currentK() - 1));
    qs(r, '#s-next').addEventListener('click', () => go(this.currentK() + 1));
    qs(r, '#s-last').addEventListener('click', () => go(this.totalSteps()));
    qs<HTMLInputElement>(r, '#s-range').addEventListener('input', (e) => go(Number((e.target as HTMLInputElement).value)));
    qs(r, '#s-play').addEventListener('click', () => (this.playing ? this.pause() : this.play()));
    const zoom = qs<HTMLInputElement>(r, '#s-zoom');
    zoom.checked = this.s.z;
    zoom.addEventListener('change', () => { this.s.z = zoom.checked; this.plot.requestDraw(); this.onChange(); });
  }

  // ---------------------------------------------------------------- stepping

  private activeRun(): RootRun<unknown> | null {
    return this.setup ? this.setup.runs[this.s.m] : null;
  }
  private totalSteps(): number { return this.activeRun()?.steps.length ?? 0; }
  private currentK(): number { return Math.min(this.s.k ?? this.totalSteps(), this.totalSteps()); }

  private setK(k: number): void {
    const n = this.totalSteps();
    const clamped = Math.max(0, Math.min(n, k));
    this.s.k = clamped === n ? null : clamped;
    this.renderStepUi();
    this.plot.requestDraw();
    this.onChange();
  }

  private play(): void {
    const n = this.totalSteps();
    if (n === 0) return;
    this.playing = true;
    if (this.currentK() >= n) this.s.k = 0;
    this.updatePlayButton();
    const delay = reducedMotion() ? 1400 : 850;
    const tick = () => {
      if (!this.playing) return;
      const k = this.currentK() + 1;
      this.setK(k);
      if (k >= n) { this.pause(); return; }
      this.playTimer = window.setTimeout(tick, delay);
    };
    this.setK(this.currentK());
    this.playTimer = window.setTimeout(tick, 350);
  }

  private pause(): void {
    this.playing = false;
    window.clearTimeout(this.playTimer);
    if (this.root?.isConnected && this.root.querySelector('#s-play')) this.updatePlayButton();
  }

  private updatePlayButton(): void {
    const b = qs<HTMLButtonElement>(this.root, '#s-play');
    b.textContent = this.playing ? `⏸ ${t('root.step.pause')}` : `▶ ${t('root.step.play')}`;
    b.setAttribute('aria-pressed', String(this.playing));
  }

  // ---------------------------------------------------------------- compute

  private recompute(): void {
    const r = this.root;
    const err = qs(r, '#rf-err');
    const perr = qs(r, '#rparam-err');
    err.hidden = true; perr.hidden = true;
    this.setup = null;
    let fn: ParsedFunction | null = null;
    try { fn = parseFunction(this.s.f); } catch (e) {
      err.hidden = false; err.textContent = e instanceof Error ? e.message : String(e);
    }
    const nums = {
      a: parseNumber(this.s.a), b: parseNumber(this.s.b), x0: parseNumber(this.s.x0), x1: parseNumber(this.s.x1),
      tol: parseNumber(this.s.tol), maxIter: parseNumber(this.s.it),
    };
    const bad = (Object.entries(nums) as [string, number][]).find(([, v]) => !Number.isFinite(v));
    const maxIter = Math.round(nums.maxIter);
    if (bad || maxIter < 1 || maxIter > 500 || !(nums.tol > 0)) {
      perr.hidden = false;
      perr.textContent = t('root.error.param', { name: bad ? bad[0] : 'it / tol' });
    } else if (fn) {
      const opt = { tol: nums.tol, maxIter };
      const useSym = this.s.d === 'symbolic' && fn.derivative !== null;
      const df = useSym && fn.derivative ? fn.derivative : numericDerivative(fn.f);
      const runs = {
        newton: newton(fn.f, df, nums.x0, opt),
        bisection: bisection(fn.f, nums.a, nums.b, opt),
        secant: secant(fn.f, nums.x0, nums.x1, opt),
      };
      const brackets: [number, number][] = [];
      if (runs.bisection.steps.length > 0 || runs.bisection.status === 'converged') {
        let lo = Math.min(nums.a, nums.b); let hi = Math.max(nums.a, nums.b);
        brackets.push([lo, hi]);
        for (const st of runs.bisection.steps) {
          if (Math.sign(st.fc) === Math.sign(st.fa)) lo = st.c; else hi = st.c;
          brackets.push([lo, hi]);
        }
      }
      // reference root: bisection to machine precision if possible, else best converged method
      let refRoot = NaN;
      const tight = { tol: 1e-15, maxIter: 200 };
      const bt = bisection(fn.f, nums.a, nums.b, tight);
      if (bt.status === 'converged' && Math.abs(fn.f(bt.root)) < 1e-6) refRoot = bt.root;
      else {
        const nt = newton(fn.f, df, nums.x0, tight);
        const st = secant(fn.f, nums.x0, nums.x1, tight);
        const cand = [nt, st].find((q) => q.status === 'converged' && Math.abs(fn.f(q.root)) < 1e-6);
        if (cand) refRoot = cand.root;
      }
      this.setup = { fn, df, usedFallback: this.s.d === 'symbolic' && !useSym, ...nums, maxIter, runs, brackets, refRoot };
    }
    const note = qs(r, '#rd-note');
    note.textContent = '';
    if (this.setup?.usedFallback) note.textContent = t('root.params.deriv.fallback');
    else if (this.setup && this.s.d === 'symbolic' && this.setup.fn.derivativeTex) {
      note.innerHTML = texToHtml(`f'(x)=${this.setup.fn.derivativeTex}`);
    }
    r.querySelectorAll<HTMLElement>('.group[data-for]').forEach((g) => {
      const m = g.dataset.for as RootMethod;
      g.classList.toggle('inactive', m !== this.s.m && !(this.s.m === 'secant' && m === 'newton'));
    });
    this.renderStepUi();
    this.renderStatic();
    this.plot.requestDraw();
    this.conv.requestDraw();
    this.onChange();
  }

  // ---------------------------------------------------------------- rendering of text parts

  private renderStepUi(): void {
    const r = this.root;
    const n = this.totalSteps();
    const k = this.currentK();
    const range = qs<HTMLInputElement>(r, '#s-range');
    range.max = String(n);
    range.value = String(k);
    range.disabled = n === 0;
    for (const id of ['#s-first', '#s-prev']) qs<HTMLButtonElement>(r, id).disabled = k <= 0;
    for (const id of ['#s-next', '#s-last']) qs<HTMLButtonElement>(r, id).disabled = k >= n;
    qs<HTMLButtonElement>(r, '#s-play').disabled = n === 0;
    qs(r, '#s-count').textContent = `${k} ${t('root.step.of', { n })}`;
    this.updatePlayButton();
    qs(r, '#step-desc').textContent = this.describeStep(k);
    this.renderTable();
    this.renderStatus();
    this.renderPlotAria();
  }

  private describeStep(k: number): string {
    const S = this.setup;
    if (!S) return '';
    const f = (v: number) => fmt(v, 7);
    switch (this.s.m) {
      case 'newton': {
        if (k === 0) return t('root.desc.newton.start', { x: f(S.x0), fx: f(S.fn.f(S.x0)) });
        const st = S.runs.newton.steps[k - 1];
        return st ? t('root.desc.newton.step', { k, x: f(st.x), fx: fmt(st.fx, 5), dfx: fmt(st.dfx, 5), next: f(st.next) }) : '';
      }
      case 'bisection': {
        if (k === 0) return S.runs.bisection.status === 'no-bracket' ? '' : t('root.desc.bisection.start', { a: f(S.a), b: f(S.b), fa: fmt(S.fn.f(S.a), 5), fb: fmt(S.fn.f(S.b), 5) });
        const st = S.runs.bisection.steps[k - 1];
        const nb = S.brackets[k];
        return st && nb ? t('root.desc.bisection.step', { k, c: f(st.c), fc: fmt(st.fc, 5), na: f(nb[0]), nb: f(nb[1]) }) : '';
      }
      case 'secant': {
        if (k === 0) return t('root.desc.secant.start', { x0: f(S.x0), x1: f(S.x1) });
        const st = S.runs.secant.steps[k - 1];
        return st ? t('root.desc.secant.step', { k, x0: f(st.x0), x1: f(st.x1), next: f(st.next) }) : '';
      }
    }
  }

  private renderTable(): void {
    const table = qs(this.root, '#rtable');
    const S = this.setup;
    if (!S) { table.innerHTML = ''; return; }
    const k = this.currentK();
    const m = this.s.m;
    const run = S.runs[m];
    const cell = (v: number, sci = false) => `<td class="mono">${esc(sci ? fmtSci(v, 3) : fmt(v, 12))}</td>`;
    let head: string;
    let rows: string;
    const cls = (i: number) => (i === k - 1 ? 'current' : i >= k ? 'future' : '');
    if (m === 'newton') {
      head = ['k', 'x', 'fx', 'dfx', 'next'].map((c) => `<th scope="col">${esc(t(`root.table.${c}` as Key))}</th>`).join('');
      rows = (run.steps as NewtonStep[]).map((s, i) => `<tr class="${cls(i)}"><th scope="row">${s.k}</th>${cell(s.x)}${cell(s.fx, true)}${cell(s.dfx)}${cell(s.next)}</tr>`).join('');
    } else if (m === 'bisection') {
      head = ['k', 'a', 'b', 'c', 'fc', 'width'].map((c) => `<th scope="col">${esc(t(`root.table.${c}` as Key))}</th>`).join('');
      rows = (run.steps as BisectionStep[]).map((s, i) => `<tr class="${cls(i)}"><th scope="row">${s.k}</th>${cell(s.a)}${cell(s.b)}${cell(s.c)}${cell(s.fc, true)}${cell(s.b - s.a, true)}</tr>`).join('');
    } else {
      head = ['k', 'x0', 'x1', 'f0', 'f1', 'next'].map((c) => `<th scope="col">${esc(t(`root.table.${c}` as Key))}</th>`).join('');
      rows = (run.steps as SecantStep[]).map((s, i) => `<tr class="${cls(i)}"><th scope="row">${s.k}</th>${cell(s.x0)}${cell(s.x1)}${cell(s.f0, true)}${cell(s.f1, true)}${cell(s.next)}</tr>`).join('');
    }
    table.innerHTML = rows
      ? `<thead><tr>${head}</tr></thead><tbody>${rows}</tbody>`
      : `<tbody><tr><td>${esc(t('root.table.empty'))}</td></tr></tbody>`;
    // keep the current row visible inside the scroll container only (never scroll the page)
    const wrap = qs(this.root, '#rtab-wrap');
    const row = table.querySelector<HTMLElement>('tr.current');
    if (row) {
      const top = row.offsetTop;
      if (top < wrap.scrollTop + 30 || top > wrap.scrollTop + wrap.clientHeight - 30) wrap.scrollTop = Math.max(0, top - wrap.clientHeight / 2);
    } else wrap.scrollTop = 0;
  }

  private renderStatus(): void {
    const box = qs(this.root, '#status');
    const stats = qs(this.root, '#rstats');
    const S = this.setup;
    if (!S) { box.innerHTML = ''; stats.innerHTML = ''; return; }
    const run = S.runs[this.s.m];
    const atEnd = this.currentK() >= run.steps.length;
    if (!atEnd) { box.className = 'status pending'; box.textContent = t('root.result.pending'); stats.innerHTML = ''; return; }
    let status: RootStatus | 'pole' = run.status;
    const fRoot = Number.isFinite(run.root) ? S.fn.f(run.root) : NaN;
    const scale = Math.max(1, Math.abs(S.fn.f(S.x0)) || 0);
    if (status === 'converged' && !(Math.abs(fRoot) <= 1e-6 * scale)) status = 'pole';
    const last = run.steps[run.steps.length - 1] as { x?: number } | undefined;
    const body = t(`root.status.${status}.body` as Key, {
      n: S.maxIter, x: fmt(last?.x ?? run.root, 8),
      a: fmt(S.a, 6), b: fmt(S.b, 6), fa: fmt(S.fn.f(S.a), 5), fb: fmt(S.fn.f(S.b), 5), fx: fmtSci(fRoot, 3),
    });
    const ok = status === 'converged';
    box.className = `status ${ok ? 'ok' : 'fail'}`;
    box.innerHTML = `<span class="status-icon" aria-hidden="true">${ok ? '✓' : '!'}</span><div><strong>${esc(t(`root.status.${status}.title` as Key))}</strong><p>${esc(body)}</p></div>`;
    const stat = (label: string, value: string, c = '') => `<div class="stat ${c}"><dt>${esc(label)}</dt><dd class="mono">${esc(value)}</dd></div>`;
    stats.innerHTML = Number.isFinite(run.root) && status !== 'no-bracket'
      ? stat(t('root.result.root'), fmt(run.root, 14), 'primary') +
        stat(t('root.result.residual'), fmtSci(fRoot, 3)) +
        stat(t('root.result.iters'), String(run.steps.length)) +
        stat(t('root.result.order'), ok ? orderText(this.s.m, run.iterates, S.refRoot) : '—')
      : '';
  }

  private renderStatic(): void {
    const S = this.setup;
    const table = qs(this.root, '#rcmp');
    if (!S) { table.innerHTML = ''; return; }
    const rows = ROOT_METHODS.map((m) => {
      const run = S.runs[m];
      const ok = run.status === 'converged' && Math.abs(S.fn.f(run.root)) <= 1e-6 * Math.max(1, Math.abs(S.fn.f(S.x0)) || 0);
      const order = ok ? orderText(m, run.iterates, S.refRoot) : '—';
      const label = ok ? t('root.status.converged.title') : run.status === 'converged' ? t('root.status.pole.title') : t(`root.status.${run.status}.title` as Key);
      return `<tr class="${m === this.s.m ? 'current' : ''}"><th scope="row"><span class="swatch" style="--sw: var(--${METHOD_COLOR[m]})"></span>${esc(t(METHOD_KEY[m]))}</th>
        <td><span class="pill ${ok ? 'ok' : 'fail'}">${esc(label)}</span></td><td class="mono">${run.steps.length}</td>
        <td class="mono">${esc(Number.isFinite(run.root) ? fmt(run.root, 12) : '—')}</td>
        <td class="mono">${esc(order)}</td><td class="mono">${THEORY_ORDER[m]}</td></tr>`;
    }).join('');
    table.innerHTML = `<thead><tr><th scope="col">${esc(t('root.compare.method'))}</th><th scope="col">${esc(t('root.compare.status'))}</th><th scope="col">${esc(t('root.compare.iters'))}</th><th scope="col">${esc(t('root.compare.root'))}</th><th scope="col">${esc(t('root.compare.order'))}</th><th scope="col">${esc(t('root.compare.theory'))}</th></tr></thead><tbody>${rows}</tbody>`;
  }

  private renderPlotAria(): void {
    const S = this.setup;
    const c = this.plot.canvas;
    const msg = qs(this.root, '#rplot-msg');
    if (!S) {
      c.setAttribute('aria-label', t('common.empty'));
      const e = qs(this.root, '#rf-err');
      const p = qs(this.root, '#rparam-err');
      const text = !e.hidden ? e.textContent : !p.hidden ? p.textContent : '';
      msg.hidden = !text; msg.textContent = text;
      return;
    }
    c.setAttribute('aria-label', t('root.plot.alt', { f: S.fn.source, m: t(METHOD_KEY[this.s.m]) }) + ' ' + this.describeStep(this.currentK()));
  }

  // ---------------------------------------------------------------- plot

  private samples: { xs: Float64Array; ys: Float64Array } | null = null;

  private viewX(): [number, number] | null {
    const S = this.setup;
    if (!S) return null;
    const xmin = this.s.xmin === '' ? NaN : parseNumber(this.s.xmin);
    const xmax = this.s.xmax === '' ? NaN : parseNumber(this.s.xmax);
    if (Number.isFinite(xmin) && Number.isFinite(xmax) && xmin < xmax) return [xmin, xmax];
    const run = S.runs[this.s.m];
    const k = this.currentK();
    const sane = (v: number) => Number.isFinite(v) && Math.abs(v) < 1e9;
    let pts: number[];
    let minSpan: number;
    if (this.s.z) {
      // follow the current step
      if (this.s.m === 'bisection') {
        const br = S.brackets[Math.min(k, S.brackets.length - 1)];
        pts = br ? [...br] : [S.a, S.b];
      } else if (this.s.m === 'newton') {
        pts = run.iterates.slice(Math.max(0, k - 1), k + 2);
      } else {
        pts = run.iterates.slice(k, k + 3);
      }
      pts = pts.filter(sane);
      minSpan = 1e-12;
    } else {
      const origin = this.s.m === 'bisection' ? (S.a + S.b) / 2 : S.x0;
      const base = Math.max(1, Math.abs(origin));
      pts = this.s.m === 'bisection' ? [S.a, S.b] : [S.x0, ...(this.s.m === 'secant' ? [S.x1] : [])];
      if (this.s.m !== 'bisection') {
        for (const v of run.iterates) if (sane(v) && Math.abs(v - origin) < 4 * base) pts.push(v);
        if (Number.isFinite(run.root) && Math.abs(run.root - origin) < 4 * base) pts.push(run.root);
      }
      minSpan = 1;
    }
    if (pts.length === 0) pts = [S.x0];
    const lo = Math.min(...pts);
    const hi = Math.max(...pts);
    const mid = (lo + hi) / 2;
    const span = Math.max(hi - lo, minSpan);
    const half = (span * (this.s.z ? 1.3 : 1.2)) / 2;
    return [mid - half, mid + half];
  }

  private preparePlot(area: { w: number; h: number }): void {
    const S = this.setup;
    this.samples = null;
    const vx = this.viewX();
    if (!S || !vx) { this.plot.setView({ xmin: -1, xmax: 1, ymin: -1, ymax: 1 }); return; }
    const { xs, ys } = sample(S.fn.f, vx[0], vx[1], Math.max(240, Math.round(area.w * 1.5)));
    const yr = autoYRange(ys, [0], 0.12);
    qs(this.root, '#rplot-msg').hidden = yr !== null || !!qs(this.root, '#rf-err').textContent;
    if (!yr) { this.plot.setView({ xmin: vx[0], xmax: vx[1], ymin: -1, ymax: 1 }); qs(this.root, '#rplot-msg').textContent = t('common.empty'); return; }
    this.samples = { xs, ys };
    this.plot.setView({ xmin: vx[0], xmax: vx[1], ymin: yr[0], ymax: yr[1] });
  }

  private drawPlot(sc: Scene): void {
    const S = this.setup;
    const smp = this.samples;
    if (!S || !smp) return;
    const { pal } = sc;
    const view = this.plot.getView();
    const color = pal[METHOD_COLOR[this.s.m]];
    const k = this.currentK();
    const f = S.fn.f;
    const run = S.runs[this.s.m];
    const faint = withAlpha(color, 0.35);
    // Labels are collected and laid out together so close iterates never overprint.
    // Earlier calls have priority (the current step's labels are queued first).
    const pending: { txt: string; x: number; slots: number[] }[] = [];
    const label = (txt: string, x: number, slots = BELOW_SLOTS) => { if (Number.isFinite(x)) pending.push({ txt, x, slots }); };

    if (this.s.m === 'bisection') {
      const br = S.brackets;
      if (br.length > 0) {
        for (let i = 0; i <= k && i < br.length; i++) {
          const [lo, hi] = br[i]!;
          sc.band(lo, hi, withAlpha(color, i === k ? 0.2 : 0.07));
        }
        const cur = br[Math.min(k, br.length - 1)]!;
        for (const e of cur) sc.seg(e, 0, e, f(e), color, 1.6, [4, 3]);
      }
    }
    sc.line(smp.xs, smp.ys, pal.curve, 2.4);

    const steps = run.steps;
    if (this.s.m === 'newton') {
      const st = steps as NewtonStep[];
      for (let i = 0; i < k && i < st.length; i++) {
        const s = st[i]!;
        const cur = i === k - 1;
        const c = cur ? color : faint;
        sc.seg(s.x, 0, s.x, s.fx, c, 1.3, [3, 3]);
        sc.seg(s.x, s.fx, s.next, 0, c, cur ? 2.6 : 1.6);
        sc.dot(s.x, s.fx, c, cur ? 5 : 3.5);
        if (Number.isFinite(s.next)) sc.dot(s.next, 0, cur ? color : faint, cur ? 5 : 3.5, true);
        if (cur) { label(`x${sub(s.k)}`, s.x); label(`x${sub(s.k + 1)}`, s.next); }
      }
      if (k === 0) { sc.seg(S.x0, 0, S.x0, f(S.x0), color, 1.3, [3, 3]); sc.dot(S.x0, f(S.x0), color, 5); sc.dot(S.x0, 0, color, 5, true); label('x₀', S.x0); }
    } else if (this.s.m === 'secant') {
      const st = steps as SecantStep[];
      for (let i = 0; i < k && i < st.length; i++) {
        const s = st[i]!;
        const cur = i === k - 1;
        const c = cur ? color : faint;
        // extend the line a little past both ends so the secant reads as a line
        sc.seg(s.x0, s.f0, s.next, 0, c, cur ? 2.6 : 1.6);
        sc.dot(s.x0, s.f0, c, cur ? 5 : 3.5); sc.dot(s.x1, s.f1, c, cur ? 5 : 3.5);
        if (Number.isFinite(s.next)) {
          sc.dot(s.next, 0, c, cur ? 5 : 3.5, true);
          if (cur) { sc.seg(s.next, 0, s.next, f(s.next), color, 1.3, [3, 3]); label(`x${sub(s.k + 2)}`, s.next); }
        }
      }
      if (k === 0) {
        for (const [x, n] of [[S.x0, '₀'], [S.x1, '₁']] as const) { sc.seg(x, 0, x, f(x), color, 1.3, [3, 3]); sc.dot(x, f(x), color, 5); sc.dot(x, 0, color, 5, true); label(`x${n}`, x); }
      }
    } else {
      const st = steps as BisectionStep[];
      const br = S.brackets;
      const cur = br[Math.min(k, br.length - 1)];
      if (cur) {
        sc.dot(cur[0], f(cur[0]), color, 5); sc.dot(cur[1], f(cur[1]), color, 5);
        sc.dot(cur[0], 0, color, 4, true); sc.dot(cur[1], 0, color, 4, true);
        label('a', cur[0]); label('b', cur[1]);
      }
      const nextStep = st[k];
      if (nextStep) { sc.seg(nextStep.c, 0, nextStep.c, nextStep.fc, color, 1.4, [3, 3]); sc.dot(nextStep.c, nextStep.fc, color, 4.5, true); label('c', nextStep.c); }
      for (let i = 0; i < k && i < st.length; i++) sc.dot(st[i]!.c, 0, i === k - 1 ? color : faint, 3.5);
    }
    // final root marker
    const showRoot = k >= steps.length && run.status === 'converged' && Number.isFinite(run.root);
    if (showRoot) sc.dot(run.root, 0, pal.text, 6, true);
    sc.ctx.font = "600 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    const reqs = pending.map((p) => ({ px: sc.X(p.x), w: sc.ctx.measureText(p.txt).width, slots: p.slots }));
    const rootTxt = showRoot ? `x* ≈ ${fmt(run.root, 8)}` : '';
    if (showRoot) reqs.push({ px: sc.X(run.root), w: sc.ctx.measureText(rootTxt).width, slots: ABOVE_SLOTS });
    const place = layoutLabels(reqs);
    pending.forEach((p, i) => sc.label(p.txt, p.x, 0, color, { ...place[i]!, align: 'center', bold: true }));
    if (showRoot) sc.label(rootTxt, run.root, 0, pal.text, { ...place[pending.length]!, align: 'center', bold: true });
    const h = this.plot.hover;
    if (h && h.px >= sc.area.l && h.px <= sc.area.l + sc.area.w) {
      const x = sc.invX(h.px);
      const y = f(x);
      sc.seg(x, view.ymin, x, view.ymax, pal.muted, 1, [3, 3]);
      if (Number.isFinite(y)) {
        sc.dot(x, y, pal.curve, 4, true);
        sc.label(`f(${fmt(x, 4)}) = ${fmt(y, 4)}`, x, y, pal.text, { dx: 8, dy: -8 });
      }
    }
  }

  // ---------------------------------------------------------------- convergence chart

  private convSeries(): { m: RootMethod; ys: number[] }[] {
    const S = this.setup;
    if (!S || !Number.isFinite(S.refRoot)) return [];
    return ROOT_METHODS.map((m) => ({
      m,
      ys: S.runs[m].iterates.map((x) => Math.max(Math.abs(x - S.refRoot), CONV_FLOOR)).filter((v) => Number.isFinite(v)),
    }));
  }

  private prepareConv(): void {
    const series = this.convSeries();
    const maxK = Math.max(5, ...series.map((s) => s.ys.length - 1));
    const all = series.flatMap((s) => s.ys).filter((v) => v < 1e6);
    const top = all.length ? Math.max(...all) : 1;
    const bot = all.length ? Math.min(...all) : 1e-16;
    this.conv.setView({ xmin: 0, xmax: maxK, ymin: Math.max(CONV_FLOOR, 10 ** Math.floor(Math.log10(bot))), ymax: 10 ** Math.ceil(Math.log10(Math.max(top, 1e-12) * 2)) });
  }

  private drawConv(sc: Scene): void {
    const { pal } = sc;
    const series = this.convSeries();
    const view = this.conv.getView();
    if (series.length === 0) {
      sc.label(t('root.compare.noref'), view.xmin, view.ymax, pal.muted, { dx: 12, dy: 24 });
      return;
    }
    sc.seg(view.xmin, 1e-15, view.xmax, 1e-15, pal.muted, 1, [1, 4]);
    const order = ROOT_METHODS.slice().sort((p, q) => (p === this.s.m ? 1 : q === this.s.m ? -1 : 0));
    for (const m of order) {
      const s = series.find((q) => q.m === m)!;
      const xs = s.ys.map((_, i) => i);
      sc.line(xs, s.ys, pal[METHOD_COLOR[m]], m === this.s.m ? 3.2 : 1.8, METHOD_DASH[m]);
      s.ys.forEach((y, i) => sc.dot(i, y, pal[METHOD_COLOR[m]], m === this.s.m ? 3.2 : 2.2));
    }
  }
}

function orderText(m: RootMethod, iterates: readonly number[], root: number): string {
  if (m === 'bisection') {
    const r = linearRate(iterates, root);
    return Number.isFinite(r) ? t('root.order.linear', { r: r.toFixed(2) }) : '—';
  }
  const p = observedOrder(iterates, root);
  return Number.isFinite(p) ? p.toFixed(2) : '—';
}

const SUBS = '₀₁₂₃₄₅₆₇₈₉';
function sub(n: number): string {
  return [...String(n)].map((c) => SUBS[Number(c)] ?? c).join('');
}
