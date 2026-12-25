import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const artifacts = path.join(here, 'artifacts');
fs.mkdirSync(artifacts, { recursive: true });
const lapdArt = path.join(here, 'fixtures', 'lapd_art.png');
const lasdArt = path.join(here, 'fixtures', 'lasd_art.png');
const microArt = path.join(here, 'fixtures', 'micro_art.png');
const chrome = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((candidate) => fs.existsSync(candidate));
assert.ok(chrome, 'Set CHROME_PATH to a Chromium-based browser');

const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'translations.js'), 'utf8'), sandbox);
const I18N = sandbox.window.SPEC_MASK_TRANSLATIONS;
const LOCALE_SAMPLES = {
  en: 'en-US', 'zh-CN': 'zh-CN', 'zh-TW': 'zh-TW', ja: 'ja-JP', ko: 'ko-KR', es: 'es-ES', pt: 'pt-BR',
  fr: 'fr-FR', de: 'de-DE', it: 'it-IT', ru: 'ru-RU', ar: 'ar-SA', hi: 'hi-IN', tr: 'tr-TR',
};

const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json',
};
const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    const file = path.resolve(root, `.${rel}`);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      res.writeHead(404); res.end('not found'); return;
    }
    res.writeHead(200, { 'Content-Type': mime[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  } catch (error) {
    res.writeHead(500); res.end(String(error));
  }
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ headless: true, executablePath: chrome, args: ['--force-color-profile=srgb'] });
const errors = [];
const watch = (page, label) => {
  page.on('pageerror', (error) => errors.push(`${label} pageerror: ${error.message}`));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(`${label} console: ${message.text()}`); });
};
const newContext = (options = {}) => browser.newContext({ colorScheme: 'light', acceptDownloads: true, ...options });

const dimsForQuality = (q) => ({ width: 2 ** (q - 1), height: Math.max(1, 2 ** (q - 4)), mips: q });
const expectedDdsBytes = (width, height, mips) => {
  let size = 128;
  for (let i = 0; i < mips; i += 1) size += Math.max(1, width >> i) * Math.max(1, height >> i) * 4;
  return size;
};
const inspectDds = (buf) => {
  assert.equal(buf.toString('ascii', 0, 4), 'DDS ');
  assert.equal(buf.readUInt32LE(4), 124);
  assert.equal(buf.readUInt32LE(76), 32);
  assert.equal(buf.readUInt32LE(80), 0x41);
  assert.equal(buf.readUInt32LE(88), 32);
  assert.deepEqual([92, 96, 100, 104].map((o) => buf.readUInt32LE(o)), [0x00ff0000, 0x0000ff00, 0x000000ff, 0xff000000]);
  return { height: buf.readUInt32LE(12), width: buf.readUInt32LE(16), pitch: buf.readUInt32LE(20), mips: buf.readUInt32LE(28) };
};
const chooseDownload = async (page, selector, target) => {
  const pending = page.waitForEvent('download');
  await page.locator(selector).click();
  const download = await pending;
  await download.saveAs(target);
  return download;
};

try {
  // -------------------------------------------------------------------------
  // English default, theme reveal, real upload, default DDS 13 (4096×512).
  // -------------------------------------------------------------------------
  const ctx = await newContext({ viewport: { width: 1280, height: 1000 }, locale: 'en-US' });
  const page = await ctx.newPage();
  watch(page, 'main');
  await page.goto(url, { waitUntil: 'networkidle' });
  assert.equal(await page.title(), 'Spec Mask Generator');
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.equal(await page.locator('html').getAttribute('dir'), 'ltr');
  assert.equal(await page.locator('h1').textContent(), 'Spec Mask Generator');
  assert.equal(await page.locator('#dropzone').textContent(), 'Click or drop artwork');
  assert.equal(await page.locator('#language').inputValue(), 'en');
  assert.equal(await page.locator('#language option').count(), 14);
  assert.equal(await page.locator('#ddsQuality').inputValue(), '13');
  assert.equal(await page.locator('#ddsQuality option').count(), 13);
  assert.deepEqual(await page.locator('#ddsQuality option').allTextContents(), ['13', '12', '11', '10', '9', '8', '7', '6', '5', '4', '3', '2', '1']);
  assert.equal(await page.locator('#resolution').textContent(), '4096 × 512');
  assert.equal(await page.locator('#preset').count(), 0);
  assert.deepEqual(await page.evaluate(() => ({ bg: getComputedStyle(document.body).backgroundColor, ink: getComputedStyle(document.body).color })), { bg: 'rgb(255, 255, 255)', ink: 'rgb(0, 0, 0)' });
  await page.screenshot({ path: path.join(artifacts, 'v3-01-light-desktop.png'), fullPage: true });

  await page.evaluate(() => {
    window.__vtCalls = 0;
    const original = document.startViewTransition.bind(document);
    document.startViewTransition = (callback) => { window.__vtCalls += 1; return original(callback); };
  });
  await page.locator('[data-theme-choice="dark"]').click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  const during = await page.evaluate(() => ({ vtCalls: window.__vtCalls, animations: document.getAnimations({ subtree: true }).length, stored: localStorage.getItem('spec-mask-theme'), darkPressed: document.querySelector('[data-theme-choice="dark"]').getAttribute('aria-pressed'), label: document.querySelector('[data-theme-choice="dark"]').getAttribute('aria-label') }));
  assert.deepEqual({ vtCalls: during.vtCalls, stored: during.stored, darkPressed: during.darkPressed, label: during.label }, { vtCalls: 1, stored: 'dark', darkPressed: 'true', label: 'Dark' });
  assert.ok(during.animations >= 1);
  assert.deepEqual(await page.evaluate(() => ({ bg: getComputedStyle(document.body).backgroundColor, ink: getComputedStyle(document.body).color })), { bg: 'rgb(0, 0, 0)', ink: 'rgb(255, 255, 255)' });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(artifacts, 'v3-02-theme-reveal-mid.png'), fullPage: false });
  await page.waitForTimeout(650);
  const afterReveal = await page.evaluate(() => document.getAnimations({ subtree: true }).map((animation) => ({ state: animation.playState, endTime: animation.effect.getComputedTiming().endTime })));
  assert.ok(afterReveal.every((animation) => (animation.state === 'finished' || animation.state === 'idle') && animation.endTime <= 620));
  await page.screenshot({ path: path.join(artifacts, 'v3-03-dark-desktop.png'), fullPage: true });

  const seen = new Set();
  await page.locator('#fileInput').setInputFiles(lapdArt);
  await page.locator('#working').waitFor({ state: 'visible' });
  let progressShot = false;
  for (let i = 0; i < 2400; i += 1) {
    if (!await page.locator('#result').evaluate((el) => el.hidden)) break;
    const state = await page.evaluate(() => ({ p: document.querySelector('#progressPercent').textContent, s: document.querySelector('#stageLabel').textContent }));
    seen.add(`${state.p} ${state.s}`);
    if (!progressShot && Number.parseInt(state.p, 10) >= 25) {
      progressShot = true;
      await page.screenshot({ path: path.join(artifacts, 'v3-04-dark-progress.png'), fullPage: true });
    }
    await page.waitForTimeout(15);
  }
  await page.locator('#result').waitFor({ state: 'visible', timeout: 60000 });
  assert.ok(seen.size >= 4);
  assert.equal(progressShot, true);
  assert.equal(await page.locator('#working').isVisible(), false);
  assert.equal(await page.locator('#resultName').textContent(), 'lapd_art_spec.dds');
  assert.deepEqual(await page.locator('#resultPreview').evaluate((img) => [img.complete, img.naturalWidth, img.naturalHeight]), [true, 4096, 512]);
  await page.screenshot({ path: path.join(artifacts, 'v3-05-dark-result-q13.png'), fullPage: true });

  let download = await chooseDownload(page, '#downloadDds', path.join(artifacts, 'v3_q13_lapd.dds'));
  assert.equal(download.suggestedFilename(), 'lapd_art_spec.dds');
  let raw = fs.readFileSync(path.join(artifacts, 'v3_q13_lapd.dds'));
  assert.deepEqual(inspectDds(raw), { height: 512, width: 4096, pitch: 16384, mips: 13 });
  assert.equal(raw.length, expectedDdsBytes(4096, 512, 13));
  assert.deepEqual([...raw.subarray(128, 132)].slice(0, 3), [raw[128], raw[128], raw[128]]);
  assert.equal(raw[131], 255);
  download = await chooseDownload(page, '#downloadPng', path.join(artifacts, 'v3_q13_lapd.png'));
  assert.equal(download.suggestedFilename(), 'lapd_art_spec.png');
  const pngTop = fs.readFileSync(path.join(artifacts, 'v3_q13_lapd.png'));
  assert.equal(pngTop.readUInt32BE(16), 4096);
  assert.equal(pngTop.readUInt32BE(20), 512);

  // Changing clarity reprocesses the held file automatically.
  await page.locator('#ddsQuality').selectOption('1');
  assert.equal(await page.locator('#resolution').textContent(), '1 × 1');
  await page.waitForFunction(() => {
    const r = document.querySelector('#result'); const img = document.querySelector('#resultPreview');
    return !r.hidden && img.complete && img.naturalWidth === 1 && img.naturalHeight === 1;
  }, null, { timeout: 30000 });
  await page.screenshot({ path: path.join(artifacts, 'v3-06-dark-result-q1.png'), fullPage: true });
  await chooseDownload(page, '#downloadDds', path.join(artifacts, 'v3_q01_lapd.dds'));
  raw = fs.readFileSync(path.join(artifacts, 'v3_q01_lapd.dds'));
  assert.deepEqual(inspectDds(raw), { height: 1, width: 1, pitch: 4, mips: 1 });
  assert.equal(raw.length, 132);
  assert.deepEqual([...raw.subarray(128, 132)], [raw[128], raw[128], raw[128], 255]);

  await page.locator('#ddsQuality').selectOption('12');
  assert.equal(await page.locator('#resolution').textContent(), '2048 × 256');
  await page.waitForFunction(() => {
    const r = document.querySelector('#result'); const img = document.querySelector('#resultPreview');
    return !r.hidden && img.complete && img.naturalWidth === 2048 && img.naturalHeight === 256;
  }, null, { timeout: 30000 });
  await chooseDownload(page, '#downloadDds', path.join(artifacts, 'v3_q12_lapd.dds'));
  assert.deepEqual(inspectDds(fs.readFileSync(path.join(artifacts, 'v3_q12_lapd.dds'))), { height: 256, width: 2048, pitch: 8192, mips: 12 });
  await page.locator('#againButton').click();
  assert.equal(await page.locator('#dropzone').isVisible(), true);
  assert.equal(await page.locator('#working').isVisible(), false);
  await ctx.close();

  // -------------------------------------------------------------------------
  // All thirteen DDS levels on a small fixture: dimensions, mip count, size.
  // -------------------------------------------------------------------------
  const qctx = await newContext({ viewport: { width: 1100, height: 900 }, locale: 'en-US' });
  const qp = await qctx.newPage(); watch(qp, 'quality');
  await qp.goto(url, { waitUntil: 'networkidle' });
  await qp.locator('#ddsQuality').selectOption('1');
  await qp.locator('#fileInput').setInputFiles(microArt);
  for (let q = 1; q <= 13; q += 1) {
    const dims = dimsForQuality(q);
    if (q > 1) await qp.locator('#ddsQuality').selectOption(String(q));
    assert.equal(await qp.locator('#resolution').textContent(), `${dims.width} × ${dims.height}`);
    await qp.waitForFunction(({ width, height, label }) => {
      const r = document.querySelector('#result'); const img = document.querySelector('#resultPreview');
      return !r.hidden && document.documentElement.lang === 'en' && document.querySelector('#stageLabel').textContent === label && img.complete && img.naturalWidth === width && img.naturalHeight === height;
    }, { ...dims, label: I18N.en.stageDone }, { timeout: 60000 });
    const file = path.join(artifacts, `v3_quality_${String(q).padStart(2, '0')}.dds`);
    await chooseDownload(qp, '#downloadDds', file);
    const bytes = fs.readFileSync(file);
    assert.deepEqual(inspectDds(bytes), { height: dims.height, width: dims.width, pitch: dims.width * 4, mips: dims.mips });
    assert.equal(bytes.length, expectedDdsBytes(dims.width, dims.height, dims.mips), `DDS byte size at clarity ${q}`);
    const topPixel = bytes.subarray(128, 132);
    assert.ok(topPixel[0] === topPixel[1] && topPixel[1] === topPixel[2], 'DDS BGR is grayscale');
    assert.equal(topPixel[3], 255, 'DDS alpha is 255');
  }
  await qctx.close();
  console.log('DDS clarity matrix passed: 1..13');

  // -------------------------------------------------------------------------
  // All 14 browser languages auto-load their own UI.
  // -------------------------------------------------------------------------
  for (const [code, locale] of Object.entries(LOCALE_SAMPLES)) {
    const lctx = await newContext({ locale, viewport: { width: 1280, height: 900 } });
    const lp = await lctx.newPage(); watch(lp, `lang-${code}`);
    await lp.goto(url, { waitUntil: 'networkidle' });
    const expected = I18N[code];
    assert.equal(await lp.locator('html').getAttribute('lang'), code, `html lang for ${locale}`);
    assert.equal(await lp.locator('html').getAttribute('dir'), expected.dir || 'ltr');
    assert.equal(await lp.title(), expected.title);
    assert.equal(await lp.locator('h1').textContent(), expected.title);
    assert.equal(await lp.locator('#dropzone').textContent(), expected.dropzone);
    assert.equal(await lp.locator('#downloadDds').textContent(), expected.downloadTexture);
    assert.equal(await lp.locator('#downloadPng').textContent(), expected.downloadPng);
    assert.equal(await lp.locator('#againButton').textContent(), expected.again);
    assert.equal(await lp.locator('#language').inputValue(), code);
    assert.equal(await lp.locator('#language').getAttribute('aria-label'), expected.language);
    assert.equal(await lp.locator('#ddsQuality').getAttribute('aria-label'), expected.ddsQuality);
    assert.equal(await lp.locator('[data-theme-choice="light"]').getAttribute('aria-label'), expected.light);
    assert.equal(await lp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    if (['zh-CN', 'ar', 'de'].includes(code)) await lp.screenshot({ path: path.join(artifacts, `v3-locale-${code}.png`), fullPage: true });
    await lctx.close();
  }
  console.log('14 browser-language locales passed');

  // Unsupported browser language -> English. Manual choice overrides + persists.
  const fctx = await newContext({ locale: 'sv-SE', viewport: { width: 1280, height: 900 } });
  const fp = await fctx.newPage(); watch(fp, 'fallback');
  await fp.goto(url, { waitUntil: 'networkidle' });
  assert.equal(await fp.locator('html').getAttribute('lang'), 'en');
  assert.equal(await fp.locator('h1').textContent(), 'Spec Mask Generator');
  assert.equal(await fp.locator('#language').inputValue(), 'en');
  const bad = path.join(artifacts, 'not-an-artwork.txt'); fs.writeFileSync(bad, 'not an image');
  await fp.locator('#fileInput').setInputFiles(bad);
  await fp.locator('#errorBox').waitFor({ state: 'visible' });
  assert.equal(await fp.locator('#errorBox').textContent(), I18N.en.errorUnsupported);
  await fp.locator('#language').selectOption('fr');
  await fp.waitForFunction(() => document.documentElement.lang === 'fr');
  assert.equal(await fp.locator('h1').textContent(), I18N.fr.title);
  assert.equal(await fp.locator('#errorBox').textContent(), I18N.fr.errorUnsupported);
  assert.equal(await fp.evaluate(() => localStorage.getItem('spec-mask-language')), 'fr');
  await fp.reload({ waitUntil: 'networkidle' });
  assert.equal(await fp.locator('html').getAttribute('lang'), 'fr');
  assert.equal(await fp.locator('h1').textContent(), I18N.fr.title);
  await fctx.close();
  const hkctx = await newContext({ locale: 'zh-HK' });
  const hkp = await hkctx.newPage(); watch(hkp, 'zh-HK');
  await hkp.goto(url, { waitUntil: 'networkidle' });
  assert.equal(await hkp.locator('html').getAttribute('lang'), 'zh-TW');
  await hkctx.close();
  console.log('Unsupported fallback + manual override persistence + zh-HK mapping passed');

  // -------------------------------------------------------------------------
  // Mobile Chinese UI: light/dark + upload at default clarity.
  // -------------------------------------------------------------------------
  const mctx = await newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'zh-CN' });
  const mp = await mctx.newPage(); watch(mp, 'mobile');
  await mp.goto(url, { waitUntil: 'networkidle' });
  assert.equal(await mp.locator('h1').textContent(), I18N['zh-CN'].title);
  assert.equal(await mp.locator('#dropzone').textContent(), I18N['zh-CN'].dropzone);
  assert.equal(await mp.locator('#resolution').textContent(), '4096 × 512');
  assert.equal(await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
  await mp.screenshot({ path: path.join(artifacts, 'v3-mobile-light-zh.png'), fullPage: true });
  await mp.locator('[data-theme-choice="dark"]').click();
  await mp.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await mp.waitForTimeout(750);
  await mp.screenshot({ path: path.join(artifacts, 'v3-mobile-dark-zh.png'), fullPage: true });
  await mp.locator('#fileInput').setInputFiles(lasdArt);
  await mp.locator('#result').waitFor({ state: 'visible', timeout: 60000 });
  assert.equal(await mp.locator('#stageLabel').textContent(), I18N['zh-CN'].stageDone);
  assert.equal(await mp.locator('#againButton').textContent(), I18N['zh-CN'].again);
  await mp.screenshot({ path: path.join(artifacts, 'v3-mobile-dark-result-zh.png'), fullPage: true });
  await mctx.close();

  assert.deepEqual(errors, []);
  console.log('SITE V3 TEST PASSED', JSON.stringify({ seenProgressStates: seen.size, languages: Object.keys(LOCALE_SAMPLES).length, ddsLevels: 13, consoleErrors: errors.length }));
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
