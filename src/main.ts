import './style.css';
import { detectLang, getLang, setLang, t } from './ui/i18n';
import type { Lang } from './ui/i18n';
import { IntegrationView } from './ui/integrationView';
import { RootsView } from './ui/rootsView';
import type { View } from './ui/dom';
import { buildHash, parseHash } from './ui/state';
import type { Route } from './ui/state';
import { qs } from './ui/dom';
import { Chart } from './ui/chart';

const viewHost = qs(document, '#view');
let route: Route = 'int';
let view: (View & { onChange: () => void }) | null = null;
let syncing = false;
let applied = '';

function storedLang(): Lang | null {
  try {
    const v = localStorage.getItem('numerik-lang');
    return v === 'pl' || v === 'en' ? v : null;
  } catch { return null; }
}

function currentTheme(): 'dark' | 'light' {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

function chrome(): void {
  document.documentElement.lang = getLang();
  document.title = t('app.title');
  qs(document, '#tagline').textContent = t('app.tagline');
  qs(document, '#skip').textContent = t('skip');
  qs(document, '#footer').textContent = t('footer');
  const nav = qs(document, '#nav');
  nav.setAttribute('aria-label', t('nav.label'));
  nav.innerHTML = (['int', 'roots'] as const).map((r) =>
    `<a role="tab" href="${buildHash(r, new URLSearchParams())}" data-route="${r}" aria-selected="${r === route}" class="${r === route ? 'active' : ''}">${t(r === 'int' ? 'nav.integration' : 'nav.roots')}</a>`).join('');
  const share = qs<HTMLButtonElement>(document, '#share');
  share.textContent = `🔗 ${t('share')}`;
  share.title = t('share.hint');
  qs(document, '#lang-group').setAttribute('aria-label', t('lang.toggle'));
  document.querySelectorAll<HTMLButtonElement>('#lang-group button').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.lang === getLang()));
  });
  const theme = qs(document, '#theme');
  theme.setAttribute('aria-label', t('theme.toggle'));
  theme.title = `${t('theme.toggle')} (${currentTheme() === 'dark' ? t('theme.dark') : t('theme.light')})`;
  qs(document, '#theme-icon').textContent = currentTheme() === 'dark' ? '☾' : '☀';
}

function pushState(): void {
  if (!view || syncing) return;
  const params = view.getParams();
  params.set('lang', getLang());
  const hash = buildHash(route, params);
  if (location.hash !== hash) history.replaceState(null, '', hash);
  applied = location.hash;
}

function mountRoute(r: Route, params: URLSearchParams): void {
  view?.destroy();
  route = r;
  viewHost.textContent = '';
  const v = r === 'roots' ? new RootsView(params) : new IntegrationView(params);
  v.onChange = pushState;
  view = v;
  chrome();
  v.mount(viewHost);
  pushState();
}

function fromLocation(): void {
  const { route: r, params } = parseHash(location.hash);
  const l = params.get('lang');
  if (l === 'pl' || l === 'en') setLang(l);
  syncing = true;
  try { mountRoute(r, params); } finally { syncing = false; }
  pushState();
}

function changeLang(l: Lang): void {
  if (l === getLang()) return;
  setLang(l);
  try { localStorage.setItem('numerik-lang', l); } catch { /* storage may be unavailable */ }
  chrome();
  view?.relocalize();
  pushState();
}

setLang(storedLang() ?? detectLang());

document.querySelectorAll<HTMLButtonElement>('#lang-group button').forEach((b) =>
  b.addEventListener('click', () => changeLang(b.dataset.lang as Lang)));

qs(document, '#theme').addEventListener('click', () => {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('numerik-theme', next); } catch { /* ignore */ }
  chrome();
  Chart.redrawAll(); // canvases read their colors from CSS variables at draw time
});

qs(document, '#share').addEventListener('click', async () => {
  pushState();
  const btn = qs<HTMLButtonElement>(document, '#share');
  try {
    await navigator.clipboard.writeText(location.href);
    btn.textContent = `✓ ${t('share.done')}`;
  } catch {
    btn.textContent = `✓ ${t('share.done')}`;
    const ta = document.createElement('textarea');
    ta.value = location.href; document.body.append(ta); ta.select();
    document.execCommand('copy'); ta.remove();
  }
  setTimeout(() => { btn.textContent = `🔗 ${t('share')}`; }, 1600);
});

qs(document, '#nav').addEventListener('click', (e) => {
  const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[data-route]');
  if (!a) return;
  e.preventDefault();
  const r = a.dataset.route as Route;
  if (r === route) return;
  const params = new URLSearchParams();
  params.set('lang', getLang());
  history.pushState(null, '', buildHash(r, params));
  fromLocation();
});

// popstate and hashchange both fire on manual hash edits / history traversal: apply once
const onNavigate = () => { if (location.hash !== applied) fromLocation(); };
window.addEventListener('popstate', onNavigate);
window.addEventListener('hashchange', onNavigate);

fromLocation();
