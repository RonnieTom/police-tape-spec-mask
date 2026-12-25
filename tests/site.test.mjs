import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const artifacts = path.join(here, 'artifacts');
fs.mkdirSync(artifacts, { recursive: true });
const lapdArt = path.join(here, 'fixtures', 'lapd_art.png');
const lasdArt = path.join(here, 'fixtures', 'lasd_art.png');
const chrome = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((candidate) => fs.existsSync(candidate));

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
const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 1, colorScheme: 'light', acceptDownloads: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
page.on('console', (message) => { if (message.type() === 'error') errors.push(`console: ${message.text()}`); });

try {
  await page.goto(url, { waitUntil: 'networkidle' });
  assert.equal(await page.title(), '高光遮罩生成器');
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'light');
  assert.equal(await page.locator('[data-theme-choice="light"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#dropzone').isVisible(), true);
  assert.equal(await page.locator('#dropzone').textContent(), '点击或拖入图稿');
  assert.equal(await page.locator('#preset').count(), 0, 'no texture-version selector');
  const minimalText = await page.locator('body').innerText();
  for (const forbidden of ['贴图版本', 'LAPD', 'LASD', '配方', '仅在', '本地浏览器', 'GitHub', 'normal_spec', 'mipmap', '说明']) {
    assert.equal(minimalText.includes(forbidden), false, `unnecessary visible copy: ${forbidden}`);
  }
  assert.deepEqual(await page.evaluate(() => ({
    bg: getComputedStyle(document.body).backgroundColor,
    ink: getComputedStyle(document.body).color,
  })), { bg: 'rgb(255, 255, 255)', ink: 'rgb(0, 0, 0)' });
  await page.screenshot({ path: path.join(artifacts, '01-light-desktop.png'), fullPage: true });

  // View Transitions API is used for the top-right -> bottom-left circular reveal.
  await page.evaluate(() => {
    window.__vtCalls = 0;
    const original = document.startViewTransition.bind(document);
    document.startViewTransition = (callback) => { window.__vtCalls += 1; return original(callback); };
  });
  await page.locator('[data-theme-choice="dark"]').click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  const during = await page.evaluate(() => ({
    vtCalls: window.__vtCalls,
    animations: document.getAnimations({ subtree: true }).length,
    stored: localStorage.getItem('spec-mask-theme'),
    darkPressed: document.querySelector('[data-theme-choice="dark"]').getAttribute('aria-pressed'),
  }));
  assert.equal(during.vtCalls, 1, 'theme click should invoke document.startViewTransition');
  assert.ok(during.animations >= 1, 'theme reveal animation should be running');
  assert.equal(during.stored, 'dark');
  assert.equal(during.darkPressed, 'true');
  assert.deepEqual(await page.evaluate(() => ({
    bg: getComputedStyle(document.body).backgroundColor,
    ink: getComputedStyle(document.body).color,
  })), { bg: 'rgb(0, 0, 0)', ink: 'rgb(255, 255, 255)' });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(artifacts, '02a-theme-reveal-mid.png'), fullPage: false });
  await page.waitForTimeout(650);
  const afterReveal = await page.evaluate(() => document.getAnimations({ subtree: true }).map((animation) => ({ state: animation.playState, endTime: animation.effect.getComputedTiming().endTime })));
  assert.ok(afterReveal.every((animation) => animation.state === 'finished' || animation.state === 'idle'), 'reveal should finish');
  assert.ok(afterReveal.every((animation) => animation.endTime <= 620), 'reveal duration should stay short');
  await page.screenshot({ path: path.join(artifacts, '02-dark-desktop.png'), fullPage: true });

  // Upload a real artwork: progress -> preview -> PNG/DDS downloads.
  const seen = new Set();
  await page.locator('#fileInput').setInputFiles(lapdArt);
  await page.waitForFunction(() => !document.querySelector('#working').hidden);
  const deadline = Date.now() + 20000;
  let progressShot = false;
  while (Date.now() < deadline && await page.locator('#result').evaluate((el) => el.hidden)) {
    const state = await page.evaluate(() => ({ p: document.querySelector('#progressPercent').textContent, s: document.querySelector('#stageLabel').textContent }));
    seen.add(`${state.p} ${state.s}`);
    if (!progressShot && Number.parseInt(state.p, 10) >= 25) {
      progressShot = true;
      await page.screenshot({ path: path.join(artifacts, '03a-dark-progress.png'), fullPage: true });
    }
    await page.waitForTimeout(15);
  }
  await page.locator('#result').waitFor({ state: 'visible', timeout: 20000 });
  assert.equal(progressShot, true, 'progress state should be observable');
  assert.equal(await page.locator('#working').isVisible(), false);
  assert.ok(seen.size >= 4, `should expose intermediate progress, saw ${JSON.stringify([...seen])}`);
  assert.equal(await page.locator('#resultName').textContent(), 'lapd_art_spec.dds');
  assert.equal(await page.locator('#resultPreview').evaluate((img) => img.complete && img.naturalWidth), 2048);
  await page.screenshot({ path: path.join(artifacts, '03-dark-result-lapd.png'), fullPage: true });
  console.log('progress samples:', [...seen]);

  let transfer = page.waitForEvent('download');
  await page.locator('#downloadDds').click();
  let download = await transfer;
  assert.match(download.suggestedFilename(), /_spec\.dds$/);
  await download.saveAs(path.join(artifacts, 'lapd_site_spec.dds'));
  transfer = page.waitForEvent('download');
  await page.locator('#downloadPng').click();
  download = await transfer;
  assert.match(download.suggestedFilename(), /_spec\.png$/);
  await download.saveAs(path.join(artifacts, 'lapd_site_spec.png'));

  // Any second artwork uses the same single conversion path; no version UI.
  await page.locator('#fileInput').setInputFiles(lasdArt);
  await page.waitForFunction(() => {
    const r = document.querySelector('#result');
    return !r.hidden && document.querySelector('#resultName').textContent === 'lasd_art_spec.dds';
  }, null, { timeout: 20000 });
  assert.equal(await page.locator('#preset').count(), 0);
  transfer = page.waitForEvent('download');
  await page.locator('#downloadDds').click();
  download = await transfer;
  await download.saveAs(path.join(artifacts, 'lasd_site_spec.dds'));
  transfer = page.waitForEvent('download');
  await page.locator('#downloadPng').click();
  download = await transfer;
  await download.saveAs(path.join(artifacts, 'lasd_site_spec.png'));

  // File validation + reset.
  const bad = path.join(artifacts, 'not-an-artwork.txt');
  fs.writeFileSync(bad, 'not an image');
  await page.locator('#fileInput').setInputFiles(bad);
  await page.locator('#errorBox').waitFor({ state: 'visible' });
  assert.match(await page.locator('#errorBox').textContent(), /只支持 PNG、JPG 或 WebP/);
  assert.equal(await page.locator('#dropzone').isVisible(), true);
  await page.locator('#fileInput').setInputFiles(lapdArt);
  await page.locator('#result').waitFor({ state: 'visible', timeout: 20000 });
  await page.locator('#againButton').click();
  assert.equal(await page.locator('#dropzone').isVisible(), true);
  assert.equal(await page.locator('#result').isVisible(), false);
  assert.equal(await page.locator('#working').isVisible(), false);

  // Light mobile layout and persisted theme behavior.
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'light' });
  const mobilePage = await mobile.newPage();
  mobilePage.on('pageerror', (error) => errors.push(`mobile pageerror: ${error.message}`));
  await mobilePage.goto(url, { waitUntil: 'networkidle' });
  assert.equal(await mobilePage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), true);
  assert.equal(await mobilePage.locator('[data-theme-choice="light"]').isVisible(), true);
  await mobilePage.screenshot({ path: path.join(artifacts, '04-light-mobile.png'), fullPage: true });
  await mobilePage.locator('[data-theme-choice="dark"]').click();
  await mobilePage.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
  await mobilePage.waitForTimeout(800);
  await mobilePage.screenshot({ path: path.join(artifacts, '05-dark-mobile.png'), fullPage: true });
  await mobilePage.locator('#fileInput').setInputFiles(lapdArt);
  await mobilePage.locator('#result').waitFor({ state: 'visible', timeout: 20000 });
  await mobilePage.screenshot({ path: path.join(artifacts, '06-dark-mobile-result.png'), fullPage: true });
  await mobile.close();

  assert.deepEqual(errors, []);
  console.log('SITE TEST PASSED', JSON.stringify({ seenProgressStates: seen.size, consoleErrors: errors.length, screenshots: fs.readdirSync(artifacts).filter((x) => x.endsWith('.png')).length }));
} finally {
  await context.close();
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
