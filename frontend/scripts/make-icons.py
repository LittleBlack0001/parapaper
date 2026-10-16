"""Rasterises public/icon.svg into the PNGs and the .ico the app needs.

Run after changing icon.svg:

    python frontend/scripts/make-icons.py

The .ico is what Windows shows on paper.exe, so it is built from the same
source as the in-app mark — one drawing, one identity, no chance of the two
drifting apart.

Uses PyMuPDF, which the backend already depends on, rather than adding Pillow
or a build-time toolchain just for this.
"""

from __future__ import annotations

import struct
import sys
from pathlib import Path

import fitz  # PyMuPDF

HERE = Path(__file__).resolve().parent
PUBLIC = HERE.parent / "public"
SVG = PUBLIC / "icon.svg"

#: The sizes Windows actually picks between: 16 and 32 in Explorer lists, 48
#: on the desktop, 256 for the large-icon view and the properties dialog.
ICO_SIZES = (16, 32, 48, 64, 128, 256)

#: No PNGs are needed by the app itself — the favicon is the SVG — but a 512
#: render is handy for anywhere that will not take vector art.
PNG_TARGETS: dict[str, int] = {}


def render(size: int) -> bytes:
    """One square PNG of the mark, `size` pixels a side."""
    doc = fitz.open(str(SVG))
    page = doc[0]
    # The SVG's own box is 512; scale from that rather than assuming a DPI.
    zoom = size / page.rect.width
    pix = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), alpha=True)
    return pix.tobytes("png")


def write_ico(path: Path, images: dict[int, bytes]) -> None:
    """Pack PNGs into an .ico.

    Windows has accepted PNG-compressed entries since Vista, so there is no
    need to emit legacy BMP+mask data — which is where hand-written .ico
    writers usually go wrong.
    """
    count = len(images)
    # 6-byte header, then one 16-byte directory entry per image.
    offset = 6 + 16 * count
    header = struct.pack("<HHH", 0, 1, count)  # reserved, type 1 = icon, count
    entries = bytearray()
    body = bytearray()

    for size in sorted(images):
        data = images[size]
        # 256 is stored as 0 — the field is a single byte.
        dim = 0 if size >= 256 else size
        entries += struct.pack(
            "<BBBBHHII",
            dim, dim,  # width, height
            0,         # palette size (0 = no palette)
            0,         # reserved
            1,         # colour planes
            32,        # bits per pixel
            len(data),
            offset,
        )
        body += data
        offset += len(data)

    path.write_bytes(header + bytes(entries) + bytes(body))


def main() -> int:
    if not SVG.exists():
        print(f"Missing {SVG}", file=sys.stderr)
        return 1

    for name, size in PNG_TARGETS.items():
        (PUBLIC / name).write_bytes(render(size))
        print(f"  {name}  ({size}x{size})")

    ico = PUBLIC / "icon.ico"
    write_ico(ico, {s: render(s) for s in ICO_SIZES})
    print(f"  icon.ico  ({', '.join(str(s) for s in ICO_SIZES)})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
