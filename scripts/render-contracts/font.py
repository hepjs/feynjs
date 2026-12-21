"""Extract the local DejaVu outlines used in the portable scientific text pack."""
import json
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.pens.basePen import BasePen
from matplotlib import get_data_path

class Paths(BasePen):
    def __init__(self, glyphs):
        super().__init__(glyphs)
        self.paths = []

    def _moveTo(self, p):
        self.paths.append([p])

    def _lineTo(self, p):
        self.paths[-1].append(p)

    def _qCurveToOne(self, p, q):
        self.paths[-1].append((*p, *q))

    def _closePath(self):
        pass

folder = Path(get_data_path()) / "fonts/ttf"
out = Path("contracts/render/packs")
chars = [*range(32, 127), *range(160, 256), *range(0x391, 0x3d7)]
chars += list(map(ord, "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻₀₁₂₃₄₅₆₇₈₉−⋅→←↔⇒×±∓∗′″∂∇∞∑∫≡≠≤≥≈∼⊕⊗∧∨√ℏℓℒ⋆…–—"))
data = {}
for key, face in [("", "DejaVuSerif"), ("i", "DejaVuSerif-Italic"), ("", "DejaVuSans")]:
    font = TTFont(folder / (face + ".ttf"))
    glyphs = font.getGlyphSet()
    cmap = font.getBestCmap()
    for cp in sorted(set(chars).intersection(cmap)):
        char = chr(cp)
        if key + char in data or key and not char.isalpha():
            continue
        glyph = glyphs[cmap[cp]]
        pen = Paths(glyphs)
        glyph.draw(pen)
        data[key + char] = [glyph.width, pen.paths]
    assert font["head"].unitsPerEm == 2048
(out / "serif.json").write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False), encoding="utf8")
license_text = (folder / "LICENSE_DEJAVU").read_text(encoding="utf8")
(out / "LICENSE_DEJAVU").write_text("".join(line.rstrip()+"\n" for line in license_text.splitlines()), encoding="utf8")
