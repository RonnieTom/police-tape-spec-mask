"""Precompute the single fixed noise plate used by the browser converter.

The browser only needs the uploaded artwork's ink coverage plus these fixed
film/ink fields. Each PNG is RGBA8 at 4096x512:
  R = bare-film gloss field (includes base 0.842 and film-only noise)
  G = ink gloss field       (includes base 0.300 and ink-only noise)
  B = 0, A = 255
The seed and noise sequence match the PYTHON reference generator exactly.
"""
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
W, H = 4096, 512
# Scale the pixel-domain sigmas with the higher-resolution master field.
SCALE = W / 2048.0
SEED = 0x1A9D7001


def noise(rng, sy, sx):
    white = rng.standard_normal((H, W))
    fy = np.fft.fftfreq(H)[:, None]
    fx = np.fft.rfftfreq(W)[None, :]
    transfer = np.exp(-2.0 * np.pi ** 2 * ((sy * fy) ** 2 + (sx * fx) ** 2))
    field = np.fft.irfft2(np.fft.rfft2(white) * transfer, s=(H, W))
    field -= field.mean()
    field /= max(float(field.std()), 1e-12)
    return field.astype(np.float32)


rng = np.random.default_rng(SEED)
slow = noise(rng, 20.0 * SCALE, 150.0 * SCALE)
mid = noise(rng, 4.0 * SCALE, 36.0 * SCALE)
streak = noise(rng, 0.8 * SCALE, 42.0 * SCALE)
film = 0.842 + 0.020 * slow + 0.010 * mid + 0.008 * streak
ink = 0.300 + 0.018 * noise(rng, 7.0 * SCALE, 45.0 * SCALE) + 0.010 * noise(rng, 1.0 * SCALE, 5.0 * SCALE)
rgba = np.empty((H, W, 4), dtype=np.uint8)
rgba[..., 0] = np.rint(np.clip(film, 0.0, 1.0) * 255.0).astype(np.uint8)
rgba[..., 1] = np.rint(np.clip(ink, 0.0, 1.0) * 255.0).astype(np.uint8)
rgba[..., 2] = 0
rgba[..., 3] = 255
path = ASSETS / "noise.png"
Image.fromarray(rgba, "RGBA").save(path, optimize=True)
print(path.name, path.stat().st_size, "film range", (int(rgba[..., 0].min()), int(rgba[..., 0].max())),
      "ink range", (int(rgba[..., 1].min()), int(rgba[..., 1].max())))
