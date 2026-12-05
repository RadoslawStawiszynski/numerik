// Browser smoke test + screenshots. Usage: node scripts/smoke.mjs [baseUrl] [--shots]
import { chromium } from 'playwright-core';

const base = process.argv[2] ?? 'http://127.0.0.1:4173/';
const shots = process.argv.includes('--shots');
const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errors = [];
const results = [];
const ok = (name, cond, extra = '') => { results.push([cond, name, extra]); };

async function newPage(opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1, ...opts });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return page;
}
const shot = async (page, name) => { if (shots) await page.screenshot({ path: `docs/screenshots/${name}.png` }); };
const wait = (page, ms = 700) => page.waitForTimeout(ms);

// --- integration
let page = await newPage({ locale: 'pl-PL', colorScheme: 'dark' });
await page.goto(base);
await wait(page, 900);
ok('title PL', (await page.title()).includes('Numerik'));
ok('integration tab active', (await page.locator('#nav a.active').innerText()) === 'Całkowanie');
const stats1 = await page.locator('#stats').innerText();
ok('stats rendered', /Przybliżenie/i.test(stats1), stats1.replace(/\n/g, ' '));
ok('cmp table has 5 rows', (await page.locator('#cmp-table tbody tr').count()) === 5);
ok('ord table has 5 rows', (await page.locator('#ord-table tbody tr').count()) === 5);
const ordTxt = await page.locator('#ord-table').innerText();
ok('orders rendered', /Simpson/.test(ordTxt), ordTxt.replace(/\s+/g, ' '));
// canvas actually painted (non-background pixels)
const painted = await page.evaluate(() => {
  const c = document.querySelector('#plot'); const x = c.getContext('2d');
  const d = x.getImageData(0, 0, c.width, c.height).data; let n = 0;
  for (let i = 0; i < d.length; i += 4 * 17) if (d[i] > 120 || d[i + 1] > 120) n++;
  return n;
});
ok('plot canvas painted', painted > 100, String(painted));
await shot(page, 'integration-dark');
if (shots) await page.locator('section[aria-labelledby=conv-h]').screenshot({ path: 'docs/screenshots/integration-convergence.png' });
if (shots) await page.locator('section[aria-labelledby=th-h]').screenshot({ path: 'docs/screenshots/theory-katex.png' });
// change function
await page.fill('#f-input', 'x^2');
await page.fill('#b-input', '1');
await page.fill('#a-input', '0');
await wait(page, 500);
const ex = await page.locator('#stats').innerText();
ok('x^2 reference 1/3', /0\.3333333333/.test(ex), ex.replace(/\n/g, ' '));
// bad input
await page.fill('#f-input', 'foo(x)');
await wait(page, 400);
ok('error shown for bad f', await page.locator('#f-err').isVisible());
await page.fill('#f-input', 'process.exit(1)');
await wait(page, 300);
ok('error shown for unsafe f', await page.locator('#f-err').isVisible());
// URL state
await page.fill('#f-input', 'sin(x)'); await page.fill('#a-input', '0'); await page.fill('#b-input', 'pi');
await page.click('input[name=method][value=simpson]');
await wait(page, 400);
const url = page.url();
ok('URL carries state', /f=sin%28x%29/.test(url) && /m=simpson/.test(url), url);
const p2 = await newPage({ colorScheme: 'dark' });
await p2.goto(url);
await wait(p2, 700);
ok('state restored from URL', (await p2.inputValue('#f-input')) === 'sin(x)' && (await p2.locator('input[name=method][value=simpson]').isChecked()));
// n=1 and odd simpson
await p2.fill('#n-input', '1'); await wait(p2, 300);
ok('n=1 simpson works', /Simpson wymaga parzystego/.test(await p2.locator('#notes').innerText()));
// preset with singularity
await p2.selectOption('#preset', { label: '√x — osobliwa pochodna w 0' }); await wait(p2, 500);
ok('preset applied', (await p2.inputValue('#f-input')) === 'sqrt(x)');
// animation
await p2.click('#anim'); await wait(p2, 1500);
const nAnim = Number(await p2.inputValue('#n-input'));
ok('animation advances n', nAnim > 1, String(nAnim));
await p2.click('#anim');
// EN toggle
await p2.click('#lang-group button[data-lang=en]'); await wait(p2, 500);
ok('EN labels', /Absolute error/i.test(await p2.locator('#stats').innerText()));
ok('URL has lang=en', /lang=en/.test(p2.url()));
await shot(p2, 'integration-en');
// theme toggle
await p2.click('#theme'); await wait(p2, 400);
ok('light theme', (await p2.evaluate(() => document.documentElement.dataset.theme)) === 'light');
await shot(p2, 'integration-light');
await p2.close();

// --- roots
page = await newPage({ locale: 'pl-PL', colorScheme: 'dark' });
await page.goto(base + '#/roots');
await wait(page, 900);
ok('roots tab', (await page.locator('#nav a.active').innerText()) === 'Miejsca zerowe');
ok('root found', /1\.4142|0\.7390/.test(await page.locator('#rstats').innerText()), (await page.locator('#rstats').innerText()).replace(/\n/g, ' '));
ok('status converged', /Zbieżność/.test(await page.locator('#status').innerText()));
// step controls
await page.click('#s-first'); await wait(page, 300);
ok('step 0 shows start text', /Start/.test(await page.locator('#step-desc').innerText()));
await page.click('#s-next'); await page.click('#s-next'); await wait(page, 300);
ok('step 2 text', /Krok 2/.test(await page.locator('#step-desc').innerText()));
await shot(page, 'roots-newton-dark');
await page.check('#s-zoom'); await wait(page, 300);
ok('zoom param in URL', /z=1/.test(page.url()));
await shot(page, 'roots-newton-zoom');
await page.uncheck('#s-zoom');
// failure presets
for (const [label, expect, name] of [
  ['Awaria: ∛x — Newton rozbiega się', /Rozbieżność/, 'diverge'],
  ['Awaria: x³ − 3x + 1 z x₀ = 1 — f′ = 0', /Pochodna równa zero/, 'zeroderiv'],
  ['Awaria: x³ − 2x + 2 z x₀ = 0 — cykl', /Cykl/, 'cycle'],
  ['Pierwiastek podwójny (x−1)²(x+2) — wolny Newton, bisekcja nie działa', /Brak przedziału/, 'double'],
  ['Pułapka: 1/x — bisekcja znajduje biegun', /To nie jest pierwiastek/, 'pole'],
]) {
  await page.selectOption('#rpreset', { label }); await wait(page, 500);
  const st = await page.locator('#status').innerText();
  ok(`failure preset: ${name}`, expect.test(st), st.replace(/\n/g, ' ').slice(0, 90));
  if (name === 'cycle') await shot(page, 'roots-failure-cycle');
}
await page.selectOption('#rpreset', { label: 'x² − 2 — √2' }); await wait(page, 500);
await page.click('input[name=rmethod][value=bisection]'); await wait(page, 500);
await page.click('#s-first'); for (let i = 0; i < 4; i++) await page.click('#s-next');
await wait(page, 400);
await shot(page, 'roots-bisection-dark');
if (shots) await page.locator('section[aria-labelledby=rconv-h]').screenshot({ path: 'docs/screenshots/roots-convergence.png' });
await page.click('#s-last'); await wait(page, 400);
ok('bisection converged to sqrt2', /1\.41421356/.test(await page.locator('#rstats').innerText()));
await page.click('input[name=rmethod][value=secant]'); await wait(page, 400);
await page.click('#s-play'); await wait(page, 2500);
ok('play advances', Number((await page.locator('#s-range').inputValue())) >= 2);
await page.click('#s-play');
ok('compare table 3 rows', (await page.locator('#rcmp tbody tr').count()) === 3);
const cmp = await page.locator('#rcmp').innerText();
ok('observed orders present', /\d\.\d\d/.test(cmp), cmp.replace(/\s+/g, ' '));
// bad input
await page.fill('#rf-input', 'sin(');
await wait(page, 400);
ok('roots: error shown', await page.locator('#rf-err').isVisible());
await page.close();

// --- mobile
page = await newPage({ viewport: { width: 390, height: 844 }, locale: 'pl-PL', colorScheme: 'light' });
await page.goto(base);
await wait(page, 900);
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
ok('mobile: no horizontal overflow', overflow <= 1, String(overflow));
await shot(page, 'mobile-light');
await page.goto(base + '#/roots'); await wait(page, 800);
const overflow2 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
ok('mobile roots: no horizontal overflow', overflow2 <= 1, String(overflow2));
await page.close();

await browser.close();
let bad = 0;
for (const [c, n, e] of results) { console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${e && !c ? '  -> ' + e : ''}`); if (!c) bad++; }
console.log(errors.length ? `\nBROWSER ERRORS:\n${errors.join('\n')}` : '\nno console/page errors');
process.exit(bad || errors.length ? 1 : 0);
