"""Compile declarative UFO particle and tree vertex tables without importing Python modules."""
import argparse
import ast
from fractions import Fraction
import json
from pathlib import Path

CONTRACTS = Path(__file__).resolve().parents[1] / "contracts"
COLORS = {1: "singlet", 3: "triplet", -3: "antitriplet", 6: "sextet", -6: "antisextet", 8: "octet"}


def declarations(path):
    for node in ast.parse(path.read_bytes(), filename=str(path)).body:
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            continue
        if isinstance(node, ast.Expr) and isinstance(node.value, ast.Constant) and isinstance(node.value.value, str):
            continue
        if not (isinstance(node, ast.Assign) and len(node.targets) == 1 and
                isinstance(node.targets[0], ast.Name) and isinstance(node.value, ast.Call)):
            raise ValueError(f"{path}:{node.lineno}: expected a declarative UFO assignment")
        call = node.value
        if call.args or any(k.arg is None for k in call.keywords):
            raise ValueError(f"{path}:{node.lineno}: unsupported constructor arguments")
        yield node.targets[0].id, call.func, {k.arg: k.value for k in call.keywords}


def number(node):
    if isinstance(node, ast.BinOp) and isinstance(node.op, ast.Div):
        return number(node.left) / number(node.right)
    value = ast.literal_eval(node)
    if type(value) not in (int, float):
        raise ValueError(f"Expected a numeric literal, got {value!r}")
    return Fraction(str(value))


def exact(value):
    return int(value) if value.denominator == 1 else str(value)


def symbol(node, module):
    if not (isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and node.value.id == module):
        raise ValueError(f"Expected a reference to {module}, got {ast.dump(node)}")
    return node.attr


def particles(path, model):
    records, conjugates = {}, {}
    for key, func, args in declarations(path):
        if isinstance(func, ast.Attribute) and func.attr == "anti" and isinstance(func.value, ast.Name):
            original = func.value.id
            records[key] = dict(records[original])
            records[key]["anti"] = True
            conjugates[original], conjugates[key] = key, original
        elif isinstance(func, ast.Name) and func.id == "Particle":
            records[key] = {"args": args, "anti": False}
            if ast.literal_eval(args["name"]) == ast.literal_eval(args["antiname"]):
                conjugates[key] = key
        else:
            raise ValueError(f"{path}: unsupported particle declaration {key}")
    cards = {}
    for key, record in records.items():
        args, anti = record["args"], record["anti"]
        pdg = ast.literal_eval(args["pdg_code"]) * (-1 if anti else 1)
        color, spin_code = ast.literal_eval(args["color"]), ast.literal_eval(args["spin"])
        if anti and color not in (1, 8):
            color = -color
        spin = Fraction(abs(spin_code) - 1, 2)
        ghost = spin_code == -1
        goldstone = any(ast.literal_eval(args[k]) for k in ("goldstone", "goldstoneboson", "GoldstoneBoson") if k in args)
        line = {-1: "dot", 1: "dash", 2: "plain", 3: "coil" if color == 8 else "wave"}[spin_code]
        arrow = (-1 if anti else 1) if spin_code == 2 and conjugates[key] != key else 0
        name = ast.literal_eval(args["antiname" if anti else "name"])
        cards[key] = dict(uid=f"{model}.pdg{pdg}", name=name, label=name, line=line, arrow=arrow,
                          properties={"p001": exact(number(args["charge"]) * (-1 if anti else 1)),
                                      "p002": exact(spin), "p003": COLORS[color], "p004": pdg,
                                      "p005": "ghost" if ghost else "goldstone" if goldstone else "field",
                                      "p006": symbol(args["mass"], "Param"), "p007": symbol(args["width"], "Param")})
        if "propagator" in args:
            cards[key]["properties"]["p008"] = symbol(args["propagator"], "Prop")
    for key, card in cards.items():
        card["antiparticle"] = cards[conjugates[key]]["uid"]
    return cards


def vertices(path, fields):
    for key, func, args in declarations(path):
        if not isinstance(func, ast.Name) or func.id != "Vertex":
            raise ValueError(f"{path}: unsupported vertex {key}")
        refs = [fields[symbol(p, "P")]["uid"] for p in args["particles"].elts]
        couplings = args["couplings"]
        yield dict(id=ast.literal_eval(args["name"]), particles=refs, color=ast.literal_eval(args["color"]),
                   lorentz=[symbol(l, "L") for l in args["lorentz"].elts],
                   couplings=[[*ast.literal_eval(slot), symbol(value, "C")]
                              for slot, value in zip(couplings.keys, couplings.values)])


def write_catalog(directory, model, source, output):
    registry = json.loads((CONTRACTS / "quantum-numbers.json").read_text())
    props, rules = registry["properties"], registry["rules"]
    fields = particles(directory / "particles.py", model)
    interactions = list(vertices(directory / "vertices.py", fields))
    particle_cards = list(fields.values())
    head = dict(uid=model, particles=[c["uid"] for c in particle_cards], rules=["p101"], examples=[], source=source)
    # One record per line keeps upstream diffs reviewable even for the MSSM.
    def rows(items):
        return "[\n" + ",\n".join("    " + json.dumps(item, ensure_ascii=False) for item in items) + "\n  ]"
    output.write_text('{\n  "schemaVersion": 1,\n  "properties": ' + rows(props) +
                      ',\n  "rules": ' + rows(rules) + ',\n  "particles": ' + rows(particle_cards) +
                      ',\n  "models": [' + json.dumps(head)[:-1] + ', "interactions": ' + rows(interactions) +
                      '}],\n  "examples": []\n}\n', encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path, help="UFO directory containing particles.py and vertices.py")
    parser.add_argument("model", help="Model UID")
    parser.add_argument("source", help="Pinned upstream source URL")
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    write_catalog(args.directory, args.model, args.source, args.output)
