# /// script
# requires-python = ">=3.11"
# dependencies = ["fonttools[woff]==4.60.1"]
# ///
"""Turn the site's core web fonts into static TTFs for server-rendered images.

The image renderer reads TTF, OTF or WOFF but not WOFF2, and only static weights.
Run by hand from the repository root after scripts/subset-fonts.py, then commit the output:

    uv run scripts/card-fonts.py

Writes src/assets/fonts/cards/*.ttf.
"""

from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

ROOT = Path(__file__).resolve().parent.parent
FONT_DIR = ROOT / "src/assets/fonts"
OUT_DIR = FONT_DIR / "cards"

FONTS = [
    ("inter-core.woff2", "inter-500.ttf", {"wght": 500}),
    ("inter-core.woff2", "inter-600.ttf", {"wght": 600}),
    ("rubik-marker-hatch-core.woff2", "rubik-marker-hatch.ttf", None),
]


def main() -> None:
    OUT_DIR.mkdir(exist_ok=True)
    for source, target, axes in FONTS:
        font = TTFont(FONT_DIR / source, recalcTimestamp=False)
        if axes:
            font = instancer.instantiateVariableFont(font, axes)
        font.flavor = None
        font.save(OUT_DIR / target)
        print(f"{target}: {(OUT_DIR / target).stat().st_size} bytes")


if __name__ == "__main__":
    main()
