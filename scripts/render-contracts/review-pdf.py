"""Verify native vector pages and compiled TikZ using an independent PDF reader."""
from pathlib import Path
import json
import sys
import fitz

artifacts = Path(sys.argv[1])
tex = Path(sys.argv[2])
names = ["cc03-gamma", "cc03-z", "cc03-nu", "sm-vertex", "mssm-vertex", "proton-eft", "proton-valence"]
gallery = fitz.open(artifacts / "gallery.pdf")
assert len(gallery) == len(names)
report = []
for index, name in enumerate(names):
    direct = fitz.open(artifacts / (name + ".pdf"))
    compiled = fitz.open(tex / (name + ".pdf"))
    assert len(direct) == len(compiled) == 1
    page = direct[0]
    assert page.rect == gallery[index].rect
    assert not page.get_images() and page.get_drawings()
    assert page.get_pixmap().samples == gallery[index].get_pixmap().samples
    size = max(abs(a - b) for a, b in zip(page.rect, compiled[0].rect))
    def ink_bounds(p):
        box = fitz.Rect()
        for item in p.get_drawings():
            rect = item["rect"]
            pad = (item.get("width") or 0) / 2 + 0.00001
            box.include_rect(rect + (-pad, -pad, pad, pad))
        return box
    ink = max(abs(a-b) for a, b in zip(ink_bounds(page), ink_bounds(compiled[0])))
    report.append(dict(name=name, pageError=size, inkError=ink, paths=len(page.get_drawings())))
print(json.dumps(report, indent=2))
assert all(x["pageError"] <= 0.05 and x["inkError"] <= 0.05 for x in report)
