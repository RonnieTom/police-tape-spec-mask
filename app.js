(() => {
  'use strict';

  const MESSAGES = window.SPEC_MASK_TRANSLATIONS;
  const MAX_FILE_BYTES = 20 * 1024 * 1024;
  const MAX_PIXELS = 20_000_000;
  const MAX_MASK_WIDTH = 4096;
  const MAX_MASK_HEIGHT = 512;
  const LUMA_FILM = 0.2126 + 0.7152 * (216 / 255);
  const LUMA_INK = 0.2126 * (35 / 255) + 0.7152 * (31 / 255) + 0.0722 * (32 / 255);
  const SUPPORTED = new Set(['image/png', 'image/jpeg', 'image/webp']);
  const THEME_KEY = 'spec-mask-theme';
  const LANGUAGE_KEY = 'spec-mask-language';
  const DEFAULT_LANGUAGE = 'en';

  const byId = (id) => document.getElementById(id);
  const ui = {
    language: byId('language'),
    resolution: byId('ddsResolution'),
    mips: byId('ddsMips'),
    themeSwitch: document.querySelector('.theme-switch'),
    input: byId('fileInput'),
    dropzone: byId('dropzone'),
    error: byId('errorBox'),
    working: byId('working'),
    fileName: byId('fileName'),
    reset: byId('resetButton'),
    again: byId('againButton'),
    progressBlock: byId('progressBlock'),
    stage: byId('stageLabel'),
    percent: byId('progressPercent'),
    track: byId('progressTrack'),
    fill: byId('progressFill'),
    result: byId('result'),
    preview: byId('resultPreview'),
    downloadDds: byId('downloadDds'),
    downloadPng: byId('downloadPng'),
    resultName: byId('resultName'),
  };

  // ---------------------------------------------------------------------------
  // Language: automatic browser detection, English fallback, manual override
  // ---------------------------------------------------------------------------
  let language = DEFAULT_LANGUAGE;
  let strings = MESSAGES[DEFAULT_LANGUAGE];
  let errorState = null;

  function t(key, vars = {}) {
    const value = strings[key] ?? MESSAGES[DEFAULT_LANGUAGE][key] ?? key;
    return String(value).replace(/\{(\w+)\}/g, (match, name) => (
      Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match
    ));
  }

  function normalizeTag(tag) {
    return String(tag || '').trim().replace(/_/g, '-').toLowerCase();
  }

  function matchLanguage(tag) {
    const normalized = normalizeTag(tag);
    if (!normalized) return null;
    const exact = Object.keys(MESSAGES).find((code) => code.toLowerCase() === normalized);
    if (exact) return exact;
    const base = normalized.split('-')[0];
    if (base === 'zh') {
      return /(hant|tw|hk|mo)/.test(normalized) ? 'zh-TW' : 'zh-CN';
    }
    return Object.prototype.hasOwnProperty.call(MESSAGES, base) ? base : null;
  }

  function detectBrowserLanguage() {
    const candidates = Array.isArray(navigator.languages) && navigator.languages.length
      ? navigator.languages
      : [navigator.language];
    for (const candidate of candidates) {
      const supported = matchLanguage(candidate);
      if (supported) return supported;
    }
    return DEFAULT_LANGUAGE;
  }

  function initialLanguage() {
    try {
      const saved = localStorage.getItem(LANGUAGE_KEY);
      if (saved && Object.prototype.hasOwnProperty.call(MESSAGES, saved)) return saved;
    } catch (_) {}
    return detectBrowserLanguage();
  }

  function applyLanguage(next, persist = false) {
    if (!Object.prototype.hasOwnProperty.call(MESSAGES, next)) next = DEFAULT_LANGUAGE;
    language = next;
    strings = MESSAGES[language];
    document.documentElement.lang = language;
    document.documentElement.dir = strings.dir || 'ltr';
    ui.language.value = language;
    if (persist) {
      try {
        localStorage.setItem(LANGUAGE_KEY, language);
      } catch (_) {}
    }
    ui.language.setAttribute('aria-label', t('language'));
    ui.resolution.setAttribute('aria-label', t('ddsResolution'));
    ui.mips.setAttribute('aria-label', t('ddsMips'));
    ui.themeSwitch.setAttribute('aria-label', t('theme'));
    for (const button of themeButtons) {
      const choice = button.dataset.themeChoice === 'light' ? 'light' : 'dark';
      button.setAttribute('aria-label', t(choice));
      button.title = t(choice);
    }
    document.title = t('title');
    for (const element of document.querySelectorAll('[data-i18n]')) {
      element.textContent = t(element.dataset.i18n);
    }
    ui.working.setAttribute('aria-label', t('progress'));
    ui.track.setAttribute('aria-label', t('progress'));
    ui.result.setAttribute('aria-label', t('result'));
    renderProgress();
    if (errorState && !ui.error.hidden) ui.error.textContent = t(errorState.key, errorState.vars);
    ui.preview.alt = ui.result.hidden ? '' : t('previewAlt');
  }

  ui.language.addEventListener('change', () => applyLanguage(ui.language.value, true));

  // ---------------------------------------------------------------------------
  // Theme: sun / moon switch + top-right-to-bottom-left circular reveal
  // ---------------------------------------------------------------------------
  const themeButtons = Array.from(document.querySelectorAll('[data-theme-choice]'));
  let activeTheme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  let themeSwitching = false;

  function updateThemeButtons(theme) {
    for (const button of themeButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.themeChoice === theme));
    }
  }

  function commitTheme(theme) {
    activeTheme = theme;
    document.documentElement.dataset.theme = theme;
    updateThemeButtons(theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch (_) {}
  }

  function reducedMotion() {
    return matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function fallbackWash(theme, apply) {
    const overlay = document.createElement('div');
    overlay.className = 'theme-fallback';
    overlay.style.background = theme === 'dark' ? '#000000' : '#ffffff';
    const x = Math.max(0, window.innerWidth - 16);
    const y = 16;
    const radius = Math.hypot(x, window.innerHeight - y) + 28;
    overlay.style.clipPath = `circle(0px at ${x}px ${y}px)`;
    document.body.appendChild(overlay);
    requestAnimationFrame(() => {
      overlay.style.transition = 'clip-path 620ms cubic-bezier(.22,.8,.25,1)';
      overlay.style.clipPath = `circle(${radius}px at ${x}px ${y}px)`;
    });
    window.setTimeout(() => {
      apply();
      overlay.remove();
    }, 640);
  }

  function chooseTheme(theme) {
    if (theme !== 'light' && theme !== 'dark') return;
    if (document.documentElement.dataset.theme === theme || themeSwitching) return;
    const apply = () => commitTheme(theme);
    if (reducedMotion()) {
      apply();
      return;
    }
    if (typeof document.startViewTransition !== 'function') {
      themeSwitching = true;
      fallbackWash(theme, () => {
        apply();
        themeSwitching = false;
      });
      return;
    }
    themeSwitching = true;
    try {
      const transition = document.startViewTransition(apply);
      transition.ready
        .then(() => {
          const x = Math.max(0, window.innerWidth - 16);
          const y = 16;
          const radius = Math.hypot(x, window.innerHeight - y) + 28;
          document.documentElement.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${radius}px at ${x}px ${y}px)`,
              ],
            },
            {
              duration: 620,
              easing: 'cubic-bezier(.22,.8,.25,1)',
              fill: 'both',
              pseudoElement: '::view-transition-new(root)',
            }
          );
        })
        .catch(() => {});
      transition.finished.finally(() => {
        themeSwitching = false;
      });
    } catch (_) {
      apply();
      themeSwitching = false;
    }
  }

  for (const button of themeButtons) {
    button.addEventListener('click', () => chooseTheme(button.dataset.themeChoice));
  }

  // ---------------------------------------------------------------------------
  // DDS top resolution and mip count are independent choices. Any mip count
  // from 1 up to the full chain length for that top size is valid. Changing
  // mip count never changes the top-level resolution or pixels.
  // ---------------------------------------------------------------------------
  const RESOLUTIONS = Array.from({ length: 13 }, (_, index) => {
    const width = 4096 >> index;
    const height = Math.max(1, 512 >> index);
    return { value: `${width}x${height}`, width, height, maxMips: Math.floor(Math.log2(Math.max(width, height))) + 1 };
  });
  let desiredMips = 13;

  function resolutionSpec(value) {
    return RESOLUTIONS.find((item) => item.value === value) || RESOLUTIONS[0];
  }

  function syncMipOptions() {
    const spec = resolutionSpec(ui.resolution.value);
    for (const option of ui.mips.options) {
      option.disabled = Number(option.value) > spec.maxMips;
    }
    ui.mips.value = String(Math.min(desiredMips, spec.maxMips));
    return { width: spec.width, height: spec.height, mipCount: Number(ui.mips.value) };
  }

  function currentSettings() {
    const spec = resolutionSpec(ui.resolution.value);
    const mipCount = Number.parseInt(ui.mips.value, 10);
    return { width: spec.width, height: spec.height, mipCount: Math.max(1, Math.min(spec.maxMips, mipCount)) };
  }

  ui.resolution.addEventListener('change', () => {
    syncMipOptions();
    if (currentFile) startJob();
  });

  ui.mips.addEventListener('change', () => {
    desiredMips = Number(ui.mips.value);
    if (currentFile) startJob();
  });

  // ---------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------
  function nextFrame() {
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      requestAnimationFrame(finish);
      window.setTimeout(finish, 40);
    });
  }

  function formatBytes(bytes) {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    if (bytes >= 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
    return `${bytes} B`;
  }

  function localError(key, vars = {}) {
    const error = new Error(key);
    error.i18nKey = key;
    error.i18nVars = vars;
    return error;
  }

  function cancelled() {
    const error = new Error('cancelled');
    error.cancelled = true;
    return error;
  }

  function validateFile(file) {
    const extOk = /\.(png|jpe?g|webp)$/i.test(file.name);
    if (!SUPPORTED.has(file.type) && !extOk) return { key: 'errorUnsupported' };
    if (file.size === 0) return { key: 'errorEmpty' };
    if (file.size > MAX_FILE_BYTES) return { key: 'errorTooLarge', vars: { size: formatBytes(file.size) } };
    return null;
  }

  function outputBaseName(file) {
    let base = file.name.replace(/\.[^.]+$/, '').trim();
    base = base.replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '_');
    base = base.replace(/_spec$/i, '');
    return base || 'artwork';
  }

  // ---------------------------------------------------------------------------
  // Upload / progress state
  // ---------------------------------------------------------------------------
  let currentFile = null;
  let currentJob = 0;
  let objectUrls = [];
  let lastProgress = { value: 0, key: 'stageRead', vars: {} };

  function renderProgress() {
    const percent = Math.max(0, Math.min(100, Math.round(lastProgress.value)));
    ui.fill.style.width = `${percent}%`;
    ui.percent.textContent = `${percent}%`;
    ui.track.setAttribute('aria-valuenow', String(percent));
    ui.stage.textContent = t(lastProgress.key, lastProgress.vars);
  }

  function setProgress(value, key, vars = {}) {
    lastProgress = { value, key, vars };
    renderProgress();
  }

  function clearResults() {
    for (const url of objectUrls) URL.revokeObjectURL(url);
    objectUrls = [];
    ui.preview.removeAttribute('src');
    ui.preview.style.aspectRatio = '';
    ui.preview.alt = '';
    ui.downloadDds.removeAttribute('href');
    ui.downloadPng.removeAttribute('href');
  }

  function showError(key, vars = {}) {
    errorState = { key, vars };
    ui.error.textContent = t(key, vars);
    ui.error.hidden = false;
  }

  function resetBoard() {
    currentJob += 1;
    currentFile = null;
    errorState = null;
    clearResults();
    ui.input.value = '';
    ui.error.hidden = true;
    ui.dropzone.hidden = false;
    ui.dropzone.classList.remove('is-dragging');
    ui.working.hidden = true;
    ui.result.hidden = true;
    setProgress(0, 'stageRead');
  }

  function startJob() {
    if (!currentFile) return;
    const token = ++currentJob;
    clearResults();
    errorState = null;
    ui.error.hidden = true;
    ui.result.hidden = true;
    ui.working.hidden = false;
    ui.progressBlock.hidden = false;
    setProgress(0, 'stageRead');
    const file = currentFile;
    const settings = currentSettings();
    runConversion(file, settings, token)
      .then((result) => {
        if (token !== currentJob) return;
        showResult(result);
      })
      .catch((error) => {
        if (error && error.cancelled) return;
        if (token !== currentJob) return;
        setProgress(0, 'stageFailed');
        showError((error && error.i18nKey) || 'errorGeneric', (error && error.i18nVars) || {});
      });
  }

  function acceptNewFile(file) {
    if (!file) return;
    currentJob += 1;
    currentFile = null;
    errorState = null;
    clearResults();
    ui.error.hidden = true;
    ui.result.hidden = true;
    ui.working.hidden = true;
    ui.progressBlock.hidden = false;

    const issue = validateFile(file);
    if (issue) {
      ui.dropzone.hidden = false;
      showError(issue.key, issue.vars);
      return;
    }

    currentFile = file;
    ui.dropzone.hidden = true;
    ui.dropzone.classList.remove('is-dragging');
    ui.working.hidden = false;
    ui.fileName.textContent = file.name;
    startJob();
  }

  ui.dropzone.addEventListener('click', () => ui.input.click());
  ui.input.addEventListener('change', () => {
    const file = ui.input.files && ui.input.files[0];
    ui.input.value = '';
    if (file) acceptNewFile(file);
  });
  ui.reset.addEventListener('click', resetBoard);
  ui.again.addEventListener('click', resetBoard);

  for (const eventName of ['dragenter', 'dragover']) {
    ui.dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      event.stopPropagation();
      ui.dropzone.classList.add('is-dragging');
    });
  }
  for (const eventName of ['dragleave', 'dragend']) {
    ui.dropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      ui.dropzone.classList.remove('is-dragging');
    });
  }
  ui.dropzone.addEventListener('drop', (event) => {
    event.preventDefault();
    event.stopPropagation();
    ui.dropzone.classList.remove('is-dragging');
    const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
    if (file) acceptNewFile(file);
  });

  // ---------------------------------------------------------------------------
  // File reading and image decoding
  // ---------------------------------------------------------------------------
  function readFile(file, token) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onprogress = (event) => {
        if (token === currentJob && event.lengthComputable && event.total > 0) {
          setProgress(3 + (event.loaded / event.total) * 11, 'stageRead');
        }
      };
      reader.onerror = () => reject(localError('errorRead'));
      reader.onabort = () => reject(cancelled());
      reader.onload = () => resolve(reader.result);
      reader.readAsArrayBuffer(file);
    });
  }

  async function decodeImage(blob) {
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
        return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close && bitmap.close() };
      } catch (_) {}
      try {
        const bitmap = await createImageBitmap(blob);
        return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close && bitmap.close() };
      } catch (_) {}
    }
    const url = URL.createObjectURL(blob);
    try {
      const image = new Image();
      image.decoding = 'async';
      image.src = url;
      await image.decode();
      return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) };
    } catch (_) {
      URL.revokeObjectURL(url);
      throw localError('errorDecode');
    }
  }

  function canvasToBlob(canvas, type) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(localError('errorEncode'));
      }, type);
    });
  }

  // ---------------------------------------------------------------------------
  // Master 4096x512 noise plate: R = film gloss field, G = ink gloss field.
  // Lower clarity levels sample the master field at their own dimensions.
  // ---------------------------------------------------------------------------
  let noisePromise = null;

  function loadNoise() {
    if (noisePromise) return noisePromise;
    noisePromise = (async () => {
      const image = new Image();
      image.src = new URL('./assets/noise.png', document.baseURI).href;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = MAX_MASK_WIDTH;
      canvas.height = MAX_MASK_HEIGHT;
      const context = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
      context.drawImage(image, 0, 0);
      return {
        image,
        data: context.getImageData(0, 0, MAX_MASK_WIDTH, MAX_MASK_HEIGHT).data,
        scaled: new Map(),
      };
    })();
    noisePromise.catch(() => {
      noisePromise = null;
    });
    return noisePromise;
  }

  async function noiseAt(width, height) {
    const master = await loadNoise();
    if (width === MAX_MASK_WIDTH && height === MAX_MASK_HEIGHT) return master.data;
    const key = `${width}x${height}`;
    if (!master.scaled.has(key)) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'high';
      context.drawImage(master.image, 0, 0, MAX_MASK_WIDTH, MAX_MASK_HEIGHT, 0, 0, width, height);
      master.scaled.set(key, context.getImageData(0, 0, width, height).data);
    }
    return master.scaled.get(key);
  }

  // ---------------------------------------------------------------------------
  // Conversion: sRGB artwork -> ink coverage c -> film/ink gloss mix
  // ---------------------------------------------------------------------------
  async function runConversion(file, settings, token) {
    const ensureCurrent = () => {
      if (token !== currentJob) throw cancelled();
    };
    const width = settings.width;
    const height = settings.height;

    setProgress(1, 'stageRead');
    const buffer = await readFile(file, token);
    ensureCurrent();
    setProgress(15, 'stageRead');
    await nextFrame();

    const blob = new Blob([buffer], { type: file.type || 'image/png' });
    const decoded = await decodeImage(blob);
    ensureCurrent();
    const sw = decoded.width;
    const sh = decoded.height;
    if (!sw || !sh) {
      decoded.close();
      throw localError('errorDimensions');
    }
    if (sw * sh > MAX_PIXELS) {
      decoded.close();
      throw localError('errorTooManyPixels', { width: sw, height: sh });
    }

    try {
      setProgress(17, 'stageAnalyze');
      await nextFrame();

      const sourceCanvas = document.createElement('canvas');
      sourceCanvas.width = sw;
      sourceCanvas.height = sh;
      const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true, alpha: false });
      sourceContext.imageSmoothingEnabled = true;
      sourceContext.imageSmoothingQuality = 'high';
      sourceContext.fillStyle = '#ffd800';
      sourceContext.fillRect(0, 0, sw, sh);
      sourceContext.drawImage(decoded.source, 0, 0, sw, sh);
      const pixels = sourceContext.getImageData(0, 0, sw, sh).data;
      const count = sw * sh;
      const coverage = new Float32Array(count);
      const rowStep = Math.max(1, Math.ceil(sh / 36));
      const lumaRange = LUMA_FILM - LUMA_INK;

      for (let y0 = 0; y0 < sh; y0 += rowStep) {
        const yEnd = Math.min(sh, y0 + rowStep);
        for (let y = y0; y < yEnd; y += 1) {
          let src = y * sw * 4;
          let dst = y * sw;
          for (let x = 0; x < sw; x += 1, src += 4, dst += 1) {
            const luma = (0.2126 * pixels[src] + 0.7152 * pixels[src + 1] + 0.0722 * pixels[src + 2]) / 255;
            const c = (LUMA_FILM - luma) / lumaRange;
            coverage[dst] = c < 0 ? 0 : (c > 1 ? 1 : c);
          }
        }
        ensureCurrent();
        setProgress(17 + 38 * (yEnd / sh), 'stageAnalyze');
        await nextFrame();
      }
      ensureCurrent();

      setProgress(56, 'stageAnalyze');
      await nextFrame();
      const gray = sourceContext.createImageData(sw, sh);
      const grayPixels = gray.data;
      for (let i = 0, p = 0; i < count; i += 1, p += 4) {
        const v = Math.round(coverage[i] * 255);
        grayPixels[p] = v;
        grayPixels[p + 1] = v;
        grayPixels[p + 2] = v;
        grayPixels[p + 3] = 255;
      }
      sourceContext.putImageData(gray, 0, 0);

      const targetCanvas = document.createElement('canvas');
      targetCanvas.width = width;
      targetCanvas.height = height;
      const targetContext = targetCanvas.getContext('2d', { willReadFrequently: true, alpha: false });
      targetContext.imageSmoothingEnabled = true;
      targetContext.imageSmoothingQuality = 'high';
      targetContext.fillStyle = '#000';
      targetContext.fillRect(0, 0, width, height);
      targetContext.drawImage(sourceCanvas, 0, 0, sw, sh, 0, 0, width, height);
      const scaled = targetContext.getImageData(0, 0, width, height).data;

      setProgress(58, 'stageGenerate');
      const noise = await noiseAt(width, height);
      ensureCurrent();
      setProgress(61, 'stageGenerate');
      await nextFrame();

      const output = targetContext.createImageData(width, height);
      const outPixels = output.data;
      const blendRowStep = Math.max(1, Math.ceil(height / 16));
      for (let y0 = 0; y0 < height; y0 += blendRowStep) {
        const yEnd = Math.min(height, y0 + blendRowStep);
        for (let y = y0; y < yEnd; y += 1) {
          const row = y * width;
          for (let x = 0; x < width; x += 1) {
            const i = row + x;
            const j = i * 4;
            const c = scaled[j] / 255;
            const film = noise[j] / 255;
            const ink = noise[j + 1] / 255;
            const value = Math.round(255 * (film * (1 - c) + ink * c));
            outPixels[j] = value;
            outPixels[j + 1] = value;
            outPixels[j + 2] = value;
            outPixels[j + 3] = 255;
          }
        }
        ensureCurrent();
        setProgress(61 + 25 * (yEnd / height), 'stageGenerate');
        await nextFrame();
      }
      targetContext.putImageData(output, 0, 0);

      setProgress(87, 'stageGenerate');
      await nextFrame();
      const pngBlob = await canvasToBlob(targetCanvas, 'image/png');
      ensureCurrent();
      setProgress(93, 'stagePack');
      await nextFrame();
      const dds = await buildDds(output.data, width, height, settings.mipCount, ensureCurrent);
      ensureCurrent();

      setProgress(100, 'stageDone');
      return {
        base: outputBaseName(file),
        pngBlob,
        ddsBytes: dds,
        width,
        height,
        mipCount: dds.mipCount,
      };
    } finally {
      decoded.close();
    }
  }

  // ---------------------------------------------------------------------------
  // Minimal uncompressed A8R8G8B8 DDS writer with a full box-filtered mip chain.
  // The top mip is the exact grayscale output canvas for the selected clarity.
  // ---------------------------------------------------------------------------
  async function buildDds(rgba, baseWidth, baseHeight, expectedMips, ensureCurrent) {
    const levels = [];
    let width = baseWidth;
    let height = baseHeight;
    let gray = new Uint8Array(width * height);
    for (let i = 0; i < gray.length; i += 1) gray[i] = rgba[i * 4];
    levels.push({ width, height, gray });

    while (levels.length < expectedMips && (width > 1 || height > 1)) {
      const nextWidth = Math.max(1, Math.floor(width / 2));
      const nextHeight = Math.max(1, Math.floor(height / 2));
      const next = new Uint8Array(nextWidth * nextHeight);
      const scaleX = width / nextWidth;
      const scaleY = height / nextHeight;
      for (let y = 0; y < nextHeight; y += 1) {
        const sy0 = Math.floor(y * scaleY);
        const sy1 = Math.max(sy0 + 1, Math.min(height, Math.ceil((y + 1) * scaleY)));
        for (let x = 0; x < nextWidth; x += 1) {
          const sx0 = Math.floor(x * scaleX);
          const sx1 = Math.max(sx0 + 1, Math.min(width, Math.ceil((x + 1) * scaleX)));
          let sum = 0;
          let n = 0;
          for (let sy = sy0; sy < sy1; sy += 1) {
            for (let sx = sx0; sx < sx1; sx += 1) {
              sum += gray[sy * width + sx];
              n += 1;
            }
          }
          next[y * nextWidth + x] = Math.round(sum / n);
        }
      }
      gray = next;
      width = nextWidth;
      height = nextHeight;
      levels.push({ width, height, gray });
      ensureCurrent();
      setProgress(93 + 5 * (levels.length / expectedMips), 'stagePack');
      await nextFrame();
    }
    ensureCurrent();
    if (levels.length !== expectedMips) {
      throw localError('errorGeneric');
    }

    const payloadSize = levels.reduce((sum, level) => sum + level.width * level.height * 4, 0);
    const bytes = new Uint8Array(128 + payloadSize);
    const view = new DataView(bytes.buffer);
    const write = (offset, value) => view.setUint32(offset, value, true);
    bytes[0] = 0x44; bytes[1] = 0x44; bytes[2] = 0x53; bytes[3] = 0x20;
    write(4, 124);
    write(8, 0x1 | 0x2 | 0x4 | 0x8 | 0x1000 | 0x20000);
    write(12, baseHeight);
    write(16, baseWidth);
    write(20, baseWidth * 4);
    write(24, 0);
    write(28, levels.length);
    write(76, 32);
    write(80, 0x41);
    write(84, 0);
    write(88, 32);
    write(92, 0x00ff0000);
    write(96, 0x0000ff00);
    write(100, 0x000000ff);
    write(104, 0xff000000);
    write(108, 0x1000 | 0x8 | 0x400000);
    let offset = 128;
    for (const level of levels) {
      for (let i = 0; i < level.gray.length; i += 1) {
        const value = level.gray[i];
        bytes[offset] = value;
        bytes[offset + 1] = value;
        bytes[offset + 2] = value;
        bytes[offset + 3] = 255;
        offset += 4;
      }
    }
    return { bytes, mipCount: levels.length, byteLength: bytes.length };
  }

  // ---------------------------------------------------------------------------
  // Result + downloads
  // ---------------------------------------------------------------------------
  function showResult(result) {
    clearResults();
    const pngUrl = URL.createObjectURL(result.pngBlob);
    const ddsBlob = new Blob([result.ddsBytes.bytes], { type: 'application/octet-stream' });
    const ddsUrl = URL.createObjectURL(ddsBlob);
    objectUrls.push(pngUrl, ddsUrl);

    const pngName = `${result.base}_spec.png`;
    const ddsName = `${result.base}_spec.dds`;
    ui.preview.src = pngUrl;
    ui.preview.alt = t('previewAlt');
    ui.preview.style.aspectRatio = `${result.width} / ${result.height}`;
    ui.downloadPng.href = pngUrl;
    ui.downloadPng.download = pngName;
    ui.downloadDds.href = ddsUrl;
    ui.downloadDds.download = ddsName;
    ui.resultName.textContent = ddsName;
    ui.working.hidden = true;
    ui.progressBlock.hidden = true;
    ui.result.hidden = false;
    setProgress(100, 'stageDone');
    ui.result.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }

  syncMipOptions();
  applyLanguage(initialLanguage());
  resetBoard();
  // Apply the detected language once more so reset's default stage label is localized.
  applyLanguage(language);
  if (document.readyState === 'complete') loadNoise().catch(() => {});
  else window.addEventListener('load', () => loadNoise().catch(() => {}), { once: true });
})();
