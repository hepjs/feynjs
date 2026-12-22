"""Standalone conformance consumer for the print coordinate system, not the shipping backend."""
from pathlib import Path
from xml.etree import ElementTree as ET
import json
import sys

ROOT = Path(__file__).resolve().parents[2]


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def path_data(contour):
    def point(p):
        return f"{p['x']} {p['y']}"

    data = ["M", point(contour["start"])]
    for part in contour["segments"]:
        op = part["op"]
        if op == "line":
            data.append("L")
        elif op == "quad":
            data.extend(["Q", point(part["control"])])
        elif op == "cubic":
            data.extend(["C", point(part["c1"]), point(part["c2"])])
        elif op == "arc":
            data.extend(["A", str(part["rx"]), str(part["ry"]), str(part["angle"]),
                         str(int(part["large"])), str(int(part["ccw"]))])
        else:
            raise ValueError(op)
        data.append(point(part["to"]))
    if contour.get("closed", True):
        data.append("Z")
    return " ".join(data)


def proof(scene):
    # One page transform, even for arcs, clips and glyph outlines.
    frame = scene["frame"]
    width, height = frame["width"], frame["height"]
    root = ET.Element("svg", xmlns="http://www.w3.org/2000/svg", width=f"{width}pt",
                      height=f"{height}pt", viewBox=f"0 0 {width} {height}")
    defs = ET.SubElement(root, "defs")
    page = ET.SubElement(root, "g", transform=f"matrix(1 0 0 -1 {-frame['x']} {frame['y']+height})")
    seen = set()
    for i, node in enumerate(scene["nodes"]):
        key = "/".join(node[k] for k in ("panel", "call", "part"))
        if key in seen:
            raise ValueError("duplicate scene key")
        seen.add(key)
        parent = page
        for j, clip in enumerate(node.get("clips", [])):
            name = f"clip-{i}-{j}"
            mask = ET.SubElement(defs, "clipPath", id=name, clipPathUnits="userSpaceOnUse")
            ET.SubElement(mask, "path", d=path_data(clip))
            parent = ET.SubElement(parent, "g", {"clip-path": f"url(#{name})"})
        ink = node["paint"]
        attrs = {"data-key": key, "fill": ink.get("fill", "none"), "opacity": str(node["opacity"])}
        if "stroke" in ink:
            pen = ink["stroke"]
            attrs.update({"stroke": pen["color"], "stroke-width": str(pen["width"]),
                          "stroke-linecap": pen["cap"], "stroke-linejoin": pen["join"], "stroke-miterlimit": "4"})
        ET.SubElement(parent, "path", attrs, d=" ".join(map(path_data, node["contours"])))
    return root


def verify():
    from jsonschema import Draft202012Validator
    for domain in ("layout", "render"):
        folder = ROOT / "contracts" / domain / "v1"
        validators = {}
        for path in folder.glob("*.schema.json"):
            schema = read(path)
            Draft202012Validator.check_schema(schema)
            validators[path.name.split(".")[0]] = Draft202012Validator(schema)
        for path in (ROOT / "test" / "fixtures" / (domain + "-contracts")).glob("*.json"):
            if path.name == "coverage.json":
                continue
            doc = read(path)
            if path.name == "messages.json":
                for message in doc:
                    validators["interface"].validate(message)
            else:
                validators[doc["kind"]].validate(doc)
                if doc["kind"] == "scene":
                    proof(doc)
    review = read(ROOT / "test/fixtures/render-contracts/review.scene.json")
    root = proof(review)
    assert root.find("g").get("transform") == "matrix(1 0 0 -1 10 65)"
    marks = root.findall(".//path[@data-key]")
    assert [p.get("data-key") for p in marks] == ["left/wire/ticks/0/mark", "right/wire/ticks/0/mark"]
    assert marks[0].get("d") == "M 0 15 Q 10 35 20 15 A 10 10 0 0 0 40 15"
    assert marks[1].get("d") == "M 28 15 L 40 35 C 46 35 52 24 52 15 Z"
    assert root.find("g/g").get("clip-path") == "url(#clip-1-0)"
    assert root.find(".//text") is None
    print("Draft 2020-12 fixtures and independent print proof passed")


if __name__ == "__main__":
    if sys.argv[1:] == ["--verify"]:
        verify()
    elif len(sys.argv) == 2:
        # The standalone probe takes already validated fixtures only.
        print(ET.tostring(proof(read(Path(sys.argv[1]))), encoding="unicode"))
    else:
        sys.exit("usage: review.py --verify | SCENE.json")
