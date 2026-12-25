"""Create tiny synthetic yellow/ink test images (not the user's artwork)."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "tests" / "fixtures"
OUT.mkdir(parents=True, exist_ok=True)
YELLOW = (255, 216, 0, 255)
INK = (35, 31, 32, 255)

for name, title, sub, symbol in [
    ("lapd_art.png", "LOS ANGELES POLICE DEPARTMENT", "Police Line - Do Not Cross", "badge"),
    ("lasd_art.png", "SHERIFF'S LINE / LINEA DE ALGUACIL", "DO NOT CROSS / NO CRUZAR", "star"),
]:
    im = Image.new("RGBA", (4096, 512), YELLOW)
    d = ImageDraw.Draw(im)
    font_path = r"C:\Windows\Fonts\arialbd.ttf"
    big = ImageFont.truetype(font_path, 130)
    small = ImageFont.truetype(Path(r"C:\Windows\Fonts\ariali.ttf"), 116)
    if symbol == "badge":
        d.ellipse((88, 48, 424, 464), fill=INK)
        d.ellipse((111, 74, 389, 438), fill=YELLOW)
        d.text((300, 112), title, font=big, fill=INK)
    else:
        cx, cy, r = 250, 256, 205
        pts = []
        for j in range(12):
            import math
            a = -math.pi / 2 + j * math.pi / 6
            rr = r if j % 2 == 0 else r * 0.48
            pts.append((cx + math.cos(a) * rr, cy + math.sin(a) * rr))
        d.polygon(pts, fill=INK)
        d.ellipse((cx - 94, cy - 94, cx + 94, cy + 94), fill=YELLOW)
        d.text((590, 112), title, font=big, fill=INK)
    d.text((880 if symbol == "badge" else 840, 313), sub, font=small, fill=INK)
    im.save(OUT / name, optimize=True)
    print(name, (OUT / name).stat().st_size)

# Tiny self-contained fixture for checking all DDS clarity levels quickly.
micro = Image.new("RGBA", (512, 64), YELLOW)
md = ImageDraw.Draw(micro)
md.rectangle((36, 15, 112, 49), fill=INK)
md.rectangle((156, 24, 480, 30), fill=INK)
md.rectangle((190, 39, 442, 43), fill=INK)
micro.save(OUT / "micro_art.png", optimize=True)
print("micro_art.png", (OUT / "micro_art.png").stat().st_size)
