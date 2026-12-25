"""Build the display mark and favicon from the user-supplied 400x400 logo.

Run from any directory after replacing assets/logo.png with a new source:
    python tools/make_logo_assets.py
Requires Pillow and NumPy.
"""

from pathlib import Path

import numpy as np
from PIL import Image


ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "assets"


def main():
    original = Image.open(ASSETS / "logo.png").convert("RGBA")
    pixels = np.array(original)
    # Ignore barely visible alpha noise around the supplied transparent margins.
    mask = Image.fromarray(((pixels[..., 3] >= 4) * 255).astype("uint8"))
    x0, y0, x1, y1 = mask.getbbox()
    margin = 8
    box = (max(0, x0 - margin), max(0, y0 - margin), min(original.width, x1 + margin), min(original.height, y1 + margin))
    tight = original.crop(box)
    side = max(tight.size)
    mark = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    mark.paste(tight, ((side - tight.width) // 2, (side - tight.height) // 2), tight)
    mark.save(ASSETS / "logo-mark.png", optimize=True)

    # A dark favicon tile keeps the white parts of the mark readable in light tabs.
    icon = Image.new("RGBA", (128, 128), (0, 0, 0, 255))
    icon.alpha_composite(mark.resize((116, 116), Image.Resampling.LANCZOS), (6, 6))
    icon.save(ASSETS / "favicon.png", optimize=True)
    print("logo-mark.png", mark.size, (ASSETS / "logo-mark.png").stat().st_size)
    print("favicon.png", icon.size, (ASSETS / "favicon.png").stat().st_size)


if __name__ == "__main__":
    main()
