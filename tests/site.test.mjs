import assert from 'node:assert/strict';
import crypto from 'node:crypto';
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
const RESOLUTIONS = Array.from({ length: 13 }, (_, index) => {
  const width = 4096 >> index;
  const height = Math.max(1, 512 >> index);
  return { value: `${width}x${height}`, width, height, maxMips: Math.floor(Math.log2(Math.max(width, height))) + 1 };
});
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

const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  try {
    let rel = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (rel === '/') rel = '/index.html';
    const file = path.resolve(root, `.${rel}`);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': mime[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  } catch (error) { res.writeHead(500); res.end(String(error)); }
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

async function changeSettingAndWait(page, selector, value, width, height) {
  const oldHref = await page.locator('#downloadDds').getAttribute('href');
  await page.locator(selector).selectOption(String(value));
  await page.waitForFunction(({ oldHref: old, width: w, height: h }) => {
    const r = document.querySelector('#result'); const img = document.querySelector('#resultPreview'); const a = document.querySelector('#downloadDds');
    return !r.hidden && a.href && a.href !== old && img.complete && img.naturalWidth === w && img.naturalHeight === h;
  }, { oldHref, width, height }, { timeout: 60000 });
}

try {
  // -------------------------------------------------------------------------
  // English default, minimal pure monochrome UI, theme reveal, real upload.
  // -------------------------------------------------------------------------
  const ctx = await newContext({ viewport: { width: 1280, height: 1000 }, locale: 'en-US' });
  const page = await ctx.newPage(); watch(page, 'main');
  await page.goto(url, { waitUntil: 'networkidle' });
  assert.equal(await page.title(), 'Spec Mask Generator');
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.equal(await page.locator('html').getAttribute('dir'), 'ltr');
  assert.equal(await page.locator('h1').textContent(), 'Spec Mask Generator');
  assert.equal(await page.locator('#dropzone').textContent(), 'Click or drop artwork');
  assert.equal(await page.locator('#brandLogo').count(), 0, 'no logo in the converter body');
  assert.equal(await page.locator('.brand-mark').count(), 0, 'no logo tile in the converter body');
  assert.equal(await page.locator('main img:visible').count(), 0, 'no visible image before upload');
  assert.equal(await page.locator('link[rel="icon"]').getAttribute('href'), './assets/favicon.png?v=6');
  const faviconInfo = await page.evaluate(() => new Promise((resolve) => {
    const icon = new Image();
    icon.onload = () => {
      const canvas = document.createElement('canvas'); canvas.width = icon.naturalWidth; canvas.height = icon.naturalHeight;
      const context = canvas.getContext('2d'); context.drawImage(icon, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      let transparent = 0; let ink = 0;
      for (let i = 3; i < pixels.length; i += 4) { if (pixels[i] === 0) transparent += 1; else if (pixels[i] > 0) ink += 1; }
      resolve({ width: canvas.width, height: canvas.height, cornerAlpha: pixels[3], transparent, ink });
    };
    icon.onerror = () => resolve(null);
    icon.src = document.querySelector('link[rel="icon"]').href;
  }));
  assert.equal(faviconInfo.width, 323); assert.equal(faviconInfo.height, 323); assert.equal(faviconInfo.cornerAlpha, 0);
  assert.ok(faviconInfo.transparent > 50000, 'favicon background must stay transparent');
  assert.ok(faviconInfo.ink > 10000, 'favicon must contain the visible logo');
  assert.equal(await page.locator('#language option').count(), 14);
  assert.equal(await page.locator('#language').inputValue(), 'en');
  assert.equal(await page.locator('#ddsResolution').inputValue(), '4096x512');
  assert.equal(await page.locator('#ddsMips').inputValue(), '13');
  assert.equal(await page.locator('#ddsResolution option').count(), 13);
  assert.equal(await page.locator('#ddsMips option').count(), 13);
  assert.deepEqual(await page.locator('#ddsMips option').evaluateAll((els) => els.map((e) => [e.value, e.disabled])), Array.from({ length: 13 }, (_, i) => [String(13 - i), false]));
  assert.equal(await page.locator('#preset').count(), 0);
  assert.equal(await page.locator('#ddsQuality').count(), 0);
  assert.deepEqual(await page.evaluate(() => ({ bg: getComputedStyle(document.body).backgroundColor, ink: getComputedStyle(document.body).color })), { bg: 'rgb(255, 255, 255)', ink: 'rgb(0, 0, 0)' });
  await page.screenshot({ path: path.join(artifacts, 'v6-01-light-desktop.png'), fullPage: true });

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
  await page.screenshot({ path: path.join(artifacts, 'v6-02-theme-reveal-mid.png'), fullPage: false });
  await page.waitForTimeout(650);
  const afterReveal = await page.evaluate(() => document.getAnimations({ subtree: true }).map((a) => ({ state: a.playState, endTime: a.effect.getComputedTiming().endTime })));
  assert.ok(afterReveal.every((a) => (a.state === 'finished' || a.state === 'idle') && a.endTime <= 620));

  const seen = new Set();
  await page.locator('#fileInput').setInputFiles(lapdArt);
  await page.locator('#working').waitFor({ state: 'visible' });
  let progressShot = false;
  for (let i = 0; i < 2400; i += 1) {
    if (!await page.locator('#result').evaluate((el) => el.hidden)) break;
    const state = await page.evaluate(() => ({ p: document.querySelector('#progressPercent').textContent, s: document.querySelector('#stageLabel').textContent }));
    seen.add(`${state.p} ${state.s}`);
    if (!progressShot && Number.parseInt(state.p, 10) >= 25) { progressShot = true; await page.screenshot({ path: path.join(artifacts, 'v6-03-dark-progress.png'), fullPage: true }); }
    await page.waitForTimeout(15);
  }
  await page.locator('#result').waitFor({ state: 'visible', timeout: 60000 });
  assert.ok(seen.size >= 4 && progressShot);
  assert.equal(await page.locator('#working').isVisible(), false);
  assert.equal(await page.locator('#resultName').textContent(), 'lapd_art_spec.dds');
  assert.deepEqual(await page.locator('#resultPreview').evaluate((img) => [img.complete, img.naturalWidth, img.naturalHeight]), [true, 4096, 512]);
  await page.screenshot({ path: path.join(artifacts, 'v6-04-dark-result-4096x512-mip13.png'), fullPage: true });
  let download = await chooseDownload(page, '#downloadDds', path.join(artifacts, 'v4_4096x512_mip13.dds'));
  assert.equal(download.suggestedFilename(), 'lapd_art_spec.dds');
  let raw = fs.readFileSync(path.join(artifacts, 'v4_4096x512_mip13.dds'));
  assert.deepEqual(inspectDds(raw), { height: 512, width: 4096, pitch: 16384, mips: 13 });
  assert.equal(raw.length, expectedDdsBytes(4096, 512, 13));
  const top13 = crypto.createHash('sha256').update(raw.subarray(128, 128 + 4096 * 512 * 4)).digest('hex');
  download = await chooseDownload(page, '#downloadPng', path.join(artifacts, 'v4_4096x512_mip13.png'));
  assert.equal(download.suggestedFilename(), 'lapd_art_spec.png');
  assert.deepEqual([fs.readFileSync(path.join(artifacts, 'v4_4096x512_mip13.png')).readUInt32BE(16), fs.readFileSync(path.join(artifacts, 'v4_4096x512_mip13.png')).readUInt32BE(20)], [4096, 512]);

  // Independent mip count at the SAME top resolution.
  await changeSettingAndWait(page, '#ddsMips', '1', 4096, 512);
  assert.equal(await page.locator('#ddsResolution').inputValue(), '4096x512');
  await chooseDownload(page, '#downloadDds', path.join(artifacts, 'v4_4096x512_mip01.dds'));
  raw = fs.readFileSync(path.join(artifacts, 'v4_4096x512_mip01.dds'));
  assert.deepEqual(inspectDds(raw), { height: 512, width: 4096, pitch: 16384, mips: 1 });
  assert.equal(raw.length, expectedDdsBytes(4096, 512, 1));
  assert.equal(crypto.createHash('sha256').update(raw.subarray(128, 128 + 4096 * 512 * 4)).digest('hex'), top13, 'mip1 and mip13 must have identical top pixels');

  await changeSettingAndWait(page, '#ddsMips', '13', 4096, 512);
  await changeSettingAndWait(page, '#ddsResolution', '2048x256', 2048, 256);
  assert.equal(await page.locator('#ddsMips').inputValue(), '12', 'mip list automatically caps at technical full-chain length');
  await chooseDownload(page, '#downloadDds', path.join(artifacts, 'v4_2048x256_mip12.dds'));
  assert.deepEqual(inspectDds(fs.readFileSync(path.join(artifacts, 'v4_2048x256_mip12.dds'))), { height: 256, width: 2048, pitch: 8192, mips: 12 });
  await changeSettingAndWait(page, '#ddsMips', '7', 2048, 256);
  await chooseDownload(page, '#downloadDds', path.join(artifacts, 'v4_2048x256_mip07.dds'));
  raw = fs.readFileSync(path.join(artifacts, 'v4_2048x256_mip07.dds'));
  assert.deepEqual(inspectDds(raw), { height: 256, width: 2048, pitch: 8192, mips: 7 });
  assert.equal(raw.length, expectedDdsBytes(2048, 256, 7));
  await page.screenshot({ path: path.join(artifacts, 'v6-05-2048x256-mip07.png'), fullPage: true });

  await changeSettingAndWait(page, '#ddsResolution', '1x1', 1, 1);
  assert.equal(await page.locator('#ddsMips').inputValue(), '1');
  assert.equal(await page.locator('#ddsMips option').evaluateAll((els) => els.filter((e) => !e.disabled).length), 1);
  await chooseDownload(page, '#downloadDds', path.join(artifacts, 'v4_1x1_mip01.dds'));
  raw = fs.readFileSync(path.join(artifacts, 'v4_1x1_mip01.dds'));
  assert.deepEqual(inspectDds(raw), { height: 1, width: 1, pitch: 4, mips: 1 });
  assert.equal(raw.length, 132);
  await page.locator('#againButton').click();
  assert.equal(await page.locator('#dropzone').isVisible(), true);
  assert.equal(await page.locator('#working').isVisible(), false);
  await ctx.close();
  console.log('Independent resolution/mip selection + real upload passed');

  // -------------------------------------------------------------------------
  // MIP count 1..13 at a FIXED 4096×512 top: top pixels must stay identical.
  // -------------------------------------------------------------------------
  const qctx = await newContext({ viewport: { width: 1100, height: 900 }, locale: 'en-US' });
  const qp = await qctx.newPage(); watch(qp, 'matrix');
  await qp.goto(url, { waitUntil: 'networkidle' });
  await qp.locator('#ddsMips').selectOption('1');
  await qp.locator('#fileInput').setInputFiles(microArt);
  await qp.waitForFunction(() => { const r = document.querySelector('#result'); const i = document.querySelector('#resultPreview'); return !r.hidden && i.complete && i.naturalWidth === 4096 && i.naturalHeight === 512; }, null, { timeout: 60000 });
  const topHashes = new Set();
  let topDarkMinX = Infinity; let topDarkMaxX = -1;
  for (let m = 1; m <= 13; m += 1) {
    if (m > 1) await changeSettingAndWait(qp, '#ddsMips', String(m), 4096, 512);
    assert.equal(await qp.locator('#ddsResolution').inputValue(), '4096x512');
    assert.equal(await qp.locator('#ddsMips').inputValue(), String(m));
    const file = path.join(artifacts, `v4_mip_${String(m).padStart(2, '0')}_top4096.dds`);
    await chooseDownload(qp, '#downloadDds', file);
    const bytes = fs.readFileSync(file);
    assert.deepEqual(inspectDds(bytes), { height: 512, width: 4096, pitch: 16384, mips: m });
    assert.equal(bytes.length, expectedDdsBytes(4096, 512, m));
    const topBytes = bytes.subarray(128, 128 + 4096 * 512 * 4);
    topHashes.add(crypto.createHash('sha256').update(topBytes).digest('hex'));
    if (m === 1) {
      for (let y = 0; y < 512; y += 1) {
        for (let x = 0; x < 4096; x += 1) {
          const px = topBytes[(y * 4096 + x) * 4];
          if (px < 128) { if (x < topDarkMinX) topDarkMinX = x; if (x > topDarkMaxX) topDarkMaxX = x; }
        }
      }
    }
  }
  assert.equal(topHashes.size, 1, 'changing mip count must never alter top-level pixels');
  assert.ok(topDarkMinX < 600 && topDarkMaxX > 3000, `whole artwork must reach both far sides, dark x range ${topDarkMinX}..${topDarkMaxX}`);
  console.log(`Mip independence passed: 1..13 at 4096×512, identical top SHA; artwork spans x=${topDarkMinX}..${topDarkMaxX}`);

  // All 13 top resolutions: each exposes its full valid mip range; default desired mip restored.
  for (const spec of RESOLUTIONS.slice(1)) {
    await changeSettingAndWait(qp, '#ddsResolution', spec.value, spec.width, spec.height);
    assert.equal(await qp.locator('#ddsMips').inputValue(), String(spec.maxMips));
    const file = path.join(artifacts, `v4_res_${spec.width}x${spec.height}_fullmip.dds`);
    await chooseDownload(qp, '#downloadDds', file);
    const bytes = fs.readFileSync(file);
    assert.deepEqual(inspectDds(bytes), { height: spec.height, width: spec.width, pitch: spec.width * 4, mips: spec.maxMips });
    assert.equal(bytes.length, expectedDdsBytes(spec.width, spec.height, spec.maxMips));
  }
  await changeSettingAndWait(qp, '#ddsResolution', '4096x512', 4096, 512);
  assert.equal(await qp.locator('#ddsMips').inputValue(), '13');
  await qctx.close();
  console.log('All 13 top resolutions passed with full valid mip chains');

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
    assert.equal(await lp.locator('#ddsResolution').getAttribute('aria-label'), expected.ddsResolution);
    assert.equal(await lp.locator('#ddsMips').getAttribute('aria-label'), expected.ddsMips);
    assert.equal(await lp.locator('[data-theme-choice="light"]').getAttribute('aria-label'), expected.light);
    assert.equal(await lp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
    if (['zh-CN', 'ar', 'de'].includes(code)) await lp.screenshot({ path: path.join(artifacts, `v6-locale-${code}.png`), fullPage: true });
    await lctx.close();
  }
  console.log('14 browser-language locales passed');

  // Unsupported -> English; manual choice localizes error and persists.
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
  // Mobile Chinese UI: controls fit, light/dark, real LASD artwork.
  // -------------------------------------------------------------------------
  const mctx = await newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'zh-CN' });
  const mp = await mctx.newPage(); watch(mp, 'mobile');
  await mp.goto(url, { waitUntil: 'networkidle' });
  assert.equal(await mp.locator('h1').textContent(), I18N['zh-CN'].title);
  assert.equal(await mp.locator('#dropzone').textContent(), I18N['zh-CN'].dropzone);
  assert.equal(await mp.locator('#ddsResolution').inputValue(), '4096x512');
  assert.equal(await mp.locator('#ddsMips').inputValue(), '13');
  assert.equal(await mp.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
  await mp.screenshot({ path: path.join(artifacts, 'v6-mobile-light-zh.png'), fullPage: true });
  await mp.locator('[data-theme-choice="dark"]').click();
  await mp.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await mp.waitForTimeout(750);
  await mp.locator('#fileInput').setInputFiles(lasdArt);
  await mp.locator('#result').waitFor({ state: 'visible', timeout: 60000 });
  assert.equal(await mp.locator('#stageLabel').textContent(), I18N['zh-CN'].stageDone);
  assert.equal(await mp.locator('#againButton').textContent(), I18N['zh-CN'].again);
  await mp.screenshot({ path: path.join(artifacts, 'v6-mobile-dark-result-zh.png'), fullPage: true });
  await mctx.close();

  assert.deepEqual(errors, []);
  console.log('SITE V6 TEST PASSED', JSON.stringify({ seenProgressStates: seen.size, languages: Object.keys(LOCALE_SAMPLES).length, independentMipCounts: 13, topResolutions: 13, consoleErrors: 0 }));
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
