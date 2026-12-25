(() => {
  'use strict';

  const MASK_WIDTH = 2048;
  const MASK_HEIGHT = 256;
  const MAX_FILE_BYTES = 20 * 1024 * 1024;
  const MAX_PIXELS = 20_000_000;
  const LUMA_FILM = 0.2126 + 0.7152 * (216 / 255);
  const LUMA_INK = 0.2126 * (35 / 255) + 0.7152 * (31 / 255) + 0.0722 * (32 / 255);
  const SUPPORTED = new Set(['image/png', 'image/jpeg', 'image/webp']);
  const THEME_KEY = 'spec-mask-theme';
  const noiseCache = new Map();

  const byId = (id) => document.getElementById(id);
  const ui = {
    preset: byId('preset'),
    input: byId('fileInput'),
    dropzone: byId('dropzone'),
    error: byId('errorBox'),
    fileStrip: byId('fileStrip'),
    fileBadge: byId('fileBadge'),
    fileName: byId('fileName'),
    fileFacts: byId('fileFacts'),
    reset: byId('resetButton'),
    progressBlock: byId('progressBlock'),
    stage: byId('stageLabel'),
    percent: byId('progressPercent'),
    track: byId('progressTrack'),
    fill: byId('progressFill'),
    result: byId('result'),
    format: byId('resultFormat'),
    preview: byId('resultPreview'),
    facts: byId('resultFacts'),
    downloadDds: byId('downloadDds'),
    downloadPng: byId('downloadPng'),
  };

  // ---------------------------------------------------------------------------
  // Theme: sun / moon switch + top-right-to-bottom-left circular reveal
  // ---------------------------------------------------------------------------
  const themeButtons = Array.from(document.querySelectorAll('[data-theme-choice]'));
  let themeSwitching = false;

  function updateThemeButtons(theme) {
    for (const button of themeButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.themeChoice === theme));
    }
  }

  function commitTheme(theme) {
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
    // Browsers without View Transitions still get the same directional sweep.
    const overlay = document.createElement('div');
    overlay.className = 'theme-fallback';
    overlay.style.background = theme === 'dark' ? '#101210' : '#f3f3ee';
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
    const root = document.documentElement;
    if (root.dataset.theme === theme || themeSwitching) return;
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

  updateThemeButtons(document.documentElement.dataset.theme);
  for (const button of themeButtons) {
    button.addEventListener('click', () => chooseTheme(button.dataset.themeChoice));
  }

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

  function formatType(file) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (file.type === 'image/jpeg' || ext === 'jpg' || ext === 'jpeg') return 'JPG';
    if (file.type === 'image/webp' || ext === 'webp') return 'WEBP';
    return 'PNG';
  }

  function validateFile(file) {
    const extOk = /\.(png|jpe?g|webp)$/i.test(file.name);
    if (!SUPPORTED.has(file.type) && !extOk) return '只支持 PNG、JPG 或 WebP 图稿。';
    if (file.size === 0) return '这个文件是空的，请换一张图稿。';
    if (file.size > MAX_FILE_BYTES) return `图稿太大（${formatBytes(file.size)}），最大支持 20 MB。`;
    return '';
  }

  function outputBaseName(file) {
    let base = file.name.replace(/\.[^.]+$/, '').trim();
    base = base.replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, '_');
    base = base.replace(/_spec$/i, '');
    return base || 'artwork';
  }

  function cancelled() {
    const error = new Error('已取消');
    error.cancelled = true;
    return error;
  }

  // ---------------------------------------------------------------------------
  // Upload / progress state
  // ---------------------------------------------------------------------------
  let currentFile = null;
  let currentJob = 0;
  let objectUrls = [];
  let lastDimensions = null;

  function setProgress(value, label) {
    const percent = Math.max(0, Math.min(100, Math.round(value)));
    ui.fill.style.width = `${percent}%`;
    ui.percent.textContent = `${percent}%`;
    ui.track.setAttribute('aria-valuenow', String(percent));
    if (label) ui.stage.textContent = label;
  }

  function clearResults() {
    for (const url of objectUrls) URL.revokeObjectURL(url);
    objectUrls = [];
    ui.preview.removeAttribute('src');
    ui.downloadDds.removeAttribute('href');
    ui.downloadPng.removeAttribute('href');
  }

  function showError(message) {
    ui.error.textContent = message;
    ui.error.hidden = false;
  }

  function resetBoard() {
    currentJob += 1;
    currentFile = null;
    lastDimensions = null;
    clearResults();
    ui.input.value = '';
    ui.error.hidden = true;
    ui.dropzone.hidden = false;
    ui.dropzone.classList.remove('is-dragging');
    ui.fileStrip.hidden = true;
    ui.progressBlock.hidden = true;
    ui.result.hidden = true;
    setProgress(0, '准备中…');
  }

  function startJob() {
    if (!currentFile) return;
    const token = ++currentJob;
    clearResults();
    lastDimensions = null;
    ui.error.hidden = true;
    ui.result.hidden = true;
    ui.progressBlock.hidden = false;
    setProgress(0, '读取图稿…');
    const file = currentFile;
    const presetName = ui.preset.value === 'lasd' ? 'lasd' : 'lapd';
    ui.fileFacts.textContent = `${formatBytes(file.size)} · 正在处理`;
    runConversion(file, presetName, token)
      .then((result) => {
        if (token !== currentJob) return;
        showResult(result, file, presetName);
      })
      .catch((error) => {
        if (error && error.cancelled) return;
        if (token !== currentJob) return;
        setProgress(0, '转换失败');
        ui.fileFacts.textContent = `${formatBytes(file.size)} · 未生成贴图`;
        showError((error && error.message) || '转换时发生错误，请换一张 PNG 图稿重试。');
      });
  }

  function acceptNewFile(file) {
    if (!file) return;
    currentJob += 1;
    currentFile = null;
    lastDimensions = null;
    clearResults();
    ui.error.hidden = true;
    ui.result.hidden = true;
    ui.progressBlock.hidden = true;

    const issue = validateFile(file);
    if (issue) {
      ui.dropzone.hidden = false;
      ui.fileStrip.hidden = true;
      showError(issue);
      return;
    }

    currentFile = file;
    ui.dropzone.hidden = true;
    ui.dropzone.classList.remove('is-dragging');
    ui.fileStrip.hidden = false;
    ui.fileBadge.textContent = formatType(file);
    ui.fileName.textContent = file.name;
    ui.fileFacts.textContent = `${formatBytes(file.size)} · 准备中`;

    if (/lasd/i.test(file.name)) ui.preset.value = 'lasd';
    else if (/lapd/i.test(file.name)) ui.preset.value = 'lapd';

    startJob();
  }

  ui.dropzone.addEventListener('click', () => ui.input.click());
  ui.input.addEventListener('change', () => {
    const file = ui.input.files && ui.input.files[0];
    ui.input.value = '';
    if (file) acceptNewFile(file);
  });
  ui.reset.addEventListener('click', resetBoard);
  ui.preset.addEventListener('change', () => {
    if (currentFile) startJob();
  });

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
          setProgress(3 + (event.loaded / event.total) * 11, '读取图稿…');
        }
      };
      reader.onerror = () => reject(new Error('读取文件失败，请重试。'));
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
      throw new Error('无法解码这张图稿，请确认它是有效的 PNG、JPG 或 WebP 文件。');
    }
  }

  function canvasToBlob(canvas, type) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('PNG 编码失败，请重试。'));
      }, type);
    });
  }

  // ---------------------------------------------------------------------------
  // Noise plates: film field in R, ink field in G. Both are 2048x256 RGBA.
  // ---------------------------------------------------------------------------
  function loadNoise(name) {
    if (noiseCache.has(name)) return noiseCache.get(name);
    const promise = (async () => {
      const image = new Image();
      image.src = new URL(`./assets/noise-${name}.png`, document.baseURI).href;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = MASK_WIDTH;
      canvas.height = MASK_HEIGHT;
      const context = canvas.getContext('2d', { willReadFrequently: true, alpha: false });
      context.drawImage(image, 0, 0);
      return context.getImageData(0, 0, MASK_WIDTH, MASK_HEIGHT).data;
    })();
    noiseCache.set(name, promise);
    promise.catch(() => noiseCache.delete(name));
    return promise;
  }

  function preloadNoise() {
    loadNoise('lapd').catch(() => {});
    loadNoise('lasd').catch(() => {});
  }

  // ---------------------------------------------------------------------------
  // Conversion: sRGB artwork -> ink coverage c -> film/ink gloss mix
  // ---------------------------------------------------------------------------
  async function runConversion(file, presetName, token) {
    const ensureCurrent = () => {
      if (token !== currentJob) throw cancelled();
    };

    setProgress(1, '读取图稿…');
    const buffer = await readFile(file, token);
    ensureCurrent();
    setProgress(15, '解码图稿…');
    await nextFrame();

    const blob = new Blob([buffer], { type: file.type || 'image/png' });
    const decoded = await decodeImage(blob);
    ensureCurrent();
    const sw = decoded.width;
    const sh = decoded.height;
    if (!sw || !sh) {
      decoded.close();
      throw new Error('无法读取图稿尺寸。');
    }
    if (sw * sh > MAX_PIXELS) {
      decoded.close();
      throw new Error(`图稿分辨率太大（${sw} × ${sh}），请先缩到 2000 万像素以内。`);
    }

    try {
      lastDimensions = { width: sw, height: sh };
      ui.fileFacts.textContent = `${sw} × ${sh} px · ${formatBytes(file.size)} · ${presetName.toUpperCase()} 配方`;

      setProgress(17, '分析图稿中的油墨范围…');
      await nextFrame();

      // Read the source at native resolution. Transparent pixels count as bare yellow film.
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
        setProgress(17 + 38 * (yEnd / sh), '分析图稿中的油墨范围…');
        await nextFrame();
      }
      ensureCurrent();

      // Resample the anti-aliased coverage mask (not the color) to the GTA mask size.
      setProgress(56, '重采样到 2048 × 256…');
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
      targetCanvas.width = MASK_WIDTH;
      targetCanvas.height = MASK_HEIGHT;
      const targetContext = targetCanvas.getContext('2d', { willReadFrequently: true, alpha: false });
      targetContext.imageSmoothingEnabled = true;
      targetContext.imageSmoothingQuality = 'high';
      targetContext.fillStyle = '#000';
      targetContext.fillRect(0, 0, MASK_WIDTH, MASK_HEIGHT);
      targetContext.drawImage(sourceCanvas, 0, 0, sw, sh, 0, 0, MASK_WIDTH, MASK_HEIGHT);
      const scaled = targetContext.getImageData(0, 0, MASK_WIDTH, MASK_HEIGHT).data;

      setProgress(58, '载入膜面与油墨的光泽场…');
      const noise = await loadNoise(presetName);
      ensureCurrent();
      setProgress(61, '生成膜面与油墨的高光差异…');
      await nextFrame();

      const output = targetContext.createImageData(MASK_WIDTH, MASK_HEIGHT);
      const outPixels = output.data;
      const blendRowStep = 16;
      for (let y0 = 0; y0 < MASK_HEIGHT; y0 += blendRowStep) {
        const yEnd = Math.min(MASK_HEIGHT, y0 + blendRowStep);
        for (let y = y0; y < yEnd; y += 1) {
          const row = y * MASK_WIDTH;
          for (let x = 0; x < MASK_WIDTH; x += 1) {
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
        setProgress(61 + 25 * (yEnd / MASK_HEIGHT), '生成膜面与油墨的高光差异…');
        await nextFrame();
      }
      targetContext.putImageData(output, 0, 0);

      setProgress(87, '编码 PNG…');
      await nextFrame();
      const pngBlob = await canvasToBlob(targetCanvas, 'image/png');
      ensureCurrent();
      setProgress(93, '打包 DDS 与 mipmap…');
      await nextFrame();
      const dds = await buildDds(output.data, token, ensureCurrent);
      ensureCurrent();

      const base = outputBaseName(file);
      setProgress(100, '转换完成');
      return {
        base,
        pngBlob,
        ddsBytes: dds,
        width: MASK_WIDTH,
        height: MASK_HEIGHT,
        mipCount: dds.mipCount,
        presetName,
        sourceWidth: sw,
        sourceHeight: sh,
      };
    } finally {
      decoded.close();
    }
  }

  // ---------------------------------------------------------------------------
  // Minimal uncompressed A8R8G8B8 DDS writer with a full box-filtered mip chain.
  // The top mip is the exact grayscale output canvas.
  // ---------------------------------------------------------------------------
  async function buildDds(rgba, token, ensureCurrent) {
    const levels = [];
    let width = MASK_WIDTH;
    let height = MASK_HEIGHT;
    let gray = new Uint8Array(width * height);
    for (let i = 0; i < gray.length; i += 1) gray[i] = rgba[i * 4];
    levels.push({ width, height, gray });

    while (width > 1 || height > 1) {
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
      setProgress(93 + 5 * (levels.length / 12), '打包 DDS 与 mipmap…');
      await nextFrame();
    }
    ensureCurrent();

    const payloadSize = levels.reduce((sum, level) => sum + level.width * level.height * 4, 0);
    const bytes = new Uint8Array(128 + payloadSize);
    const view = new DataView(bytes.buffer);
    const write = (offset, value) => view.setUint32(offset, value, true);
    bytes[0] = 0x44; bytes[1] = 0x44; bytes[2] = 0x53; bytes[3] = 0x20; // DDS␠
    write(4, 124);
    write(8, 0x1 | 0x2 | 0x4 | 0x8 | 0x1000 | 0x20000);
    write(12, MASK_HEIGHT);
    write(16, MASK_WIDTH);
    write(20, MASK_WIDTH * 4);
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
        bytes[offset] = value;       // B
        bytes[offset + 1] = value;   // G
        bytes[offset + 2] = value;   // R
        bytes[offset + 3] = 255;     // A
        offset += 4;
      }
    }
    return { bytes, mipCount: levels.length, byteLength: bytes.length };
  }

  // ---------------------------------------------------------------------------
  // Result panel + downloads
  // ---------------------------------------------------------------------------
  function showResult(result, file, presetName) {
    clearResults();
    const pngUrl = URL.createObjectURL(result.pngBlob);
    const ddsBlob = new Blob([result.ddsBytes.bytes], { type: 'application/octet-stream' });
    const ddsUrl = URL.createObjectURL(ddsBlob);
    objectUrls.push(pngUrl, ddsUrl);

    const pngName = `${result.base}_spec.png`;
    const ddsName = `${result.base}_spec.dds`;
    ui.preview.src = pngUrl;
    ui.preview.alt = `${ddsName} 高光遮罩预览`;
    ui.downloadPng.href = pngUrl;
    ui.downloadPng.download = pngName;
    ui.downloadDds.href = ddsUrl;
    ui.downloadDds.download = ddsName;
    ui.format.textContent = `${result.width} × ${result.height}`;
    ui.facts.textContent = `${ddsName}  /  ${result.mipCount} 级 mipmap  /  ${formatBytes(result.ddsBytes.byteLength)} DDS  /  ${result.presetName.toUpperCase()} 配方  /  alpha 255`;
    ui.fileFacts.textContent = `${result.sourceWidth} × ${result.sourceHeight} px · ${formatBytes(file.size)} · ${presetName.toUpperCase()} 配方`;
    ui.result.hidden = false;
    setProgress(100, '转换完成');
    ui.result.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
  }

  resetBoard();
  if (document.readyState === 'complete') preloadNoise();
  else window.addEventListener('load', preloadNoise, { once: true });
})();
