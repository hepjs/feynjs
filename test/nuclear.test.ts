import { test } from "node:test";
import assert from "node:assert/strict";
import { check, parse, render } from "../src/index.ts";
import type { Diagram } from "../src/index.ts";
import { layoutDiagram } from "./placement.ts";

/** The reactions every nuclear feature is tried on: fusion, the pp chain's first step, triple alpha, fission. */
const REACTIONS = ["H H > He", "2H 3H > 4He n", "2H 2H > 3He n", "p p > 2H e+ ve", "4He 4He 4He > 12C", "235U n > 141Ba 92Kr n n n"];
const URANIUM = "238U > 234Th 4He\n234Th > 234Pa e- ve~\n234Pa > 234U e- ve~";
const DARK_MATTER = "i1 [chi] -- a -- f1 [chi]\na -- [scalar, label=\\phi, length=1.5] n [nucleus=Xe, recoil]";

/** The legs of a parsed diagram, in and out, each as its nucleus (A, Z) or its particle. */
function legs(d: Diagram, role: "in" | "out"): string[] {
  return [...d.vertices.values()].filter((v) => v.role === role).map((v) => (v.shape === "nucleus" ? `${v.nucleus!.A},${v.nucleus!.Z}` : v.particle ?? v.label ?? ""));
}

const count = (svg: string, what: string) => svg.split(what).length - 1;

/** A diagram laid out, its points where the layout put them. */
function laidOut(source: string): Diagram {
  const d = parse(source);
  layoutDiagram(d);
  return d;
}

test("in a nuclear process line, element symbols and isotopes are nuclei, and H is hydrogen", () => {
  const fusion = parse("H H > He");
  assert.equal(fusion.nuclear, true);
  assert.deepEqual(legs(fusion, "in"), ["1,1", "1,1"]);
  assert.deepEqual(legs(fusion, "out"), ["4,2"]);
  // (where they meet is a blob, and the legs are a nucleus's plain lines, with no arrow)
  assert.equal([...fusion.vertices.values()].filter((v) => v.shape === "blob").length, 1);
  assert.ok(fusion.edges.every((e) => e.style.cls === "ion" && e.style.arrow === 0));
  assert.deepEqual(legs(parse("2H 3H > 4He n"), "out"), ["4,2", "1,0"]);
  assert.deepEqual(legs(parse("235U n > 141Ba 92Kr n n n"), "out"), ["141,56", "92,36", "1,0", "1,0", "1,0"]);
  // (what is no nucleus stays a particle)
  assert.deepEqual(legs(parse("p p > 2H e+ ve"), "out"), ["2,1", "e+", "ve"]);
  // (labelled with the isotope, upright; a bare symbol as its most common one)
  const labels = [...parse("2H 3H > 4He n").vertices.values()].map((v) => v.label).filter(Boolean);
  assert.deepEqual(labels, ["^{2}\\mathrm{H}", "^{3}\\mathrm{H}", "^{4}\\mathrm{He}", "\\mathrm{n}"]);
  assert.equal([...parse("H H > He").vertices.values()].find((v) => v.role === "in")!.label, "^{1}\\mathrm{H}");
});

test("process lines with no nucleus in them are read as before: H is the Higgs", () => {
  assert.deepEqual(legs(parse("g g > H"), "out"), ["H"]);
  assert.deepEqual(legs(parse("H > b b~"), "in"), ["H"]);
  assert.deepEqual(legs(parse("p p > t t~"), "in"), ["p", "p"]);
  assert.deepEqual(legs(parse("e+ e- > mu+ mu-"), "out"), ["mu+", "mu-"]);
  for (const source of ["g g > H", "H > b b~", "p p > t t~", "e+ e- > mu+ mu-", "psi(2S) > J/psi pi+ pi-", "p p > X(ucd) j"]) {
    const d = parse(source);
    assert.ok([...d.vertices.values()].every((v) => v.shape !== "nucleus") && !d.nuclear, source);
    assert.ok(!render(source).includes("feynjs-reaction"), source);
  }
  // (Y, a name new particles often take, makes no line nuclear by itself)
  assert.ok(!parse("e+ e- > Y").nuclear);
});

test("nucleons in brackets: He(2p 2n), C(6p 8n), X(3p 4n); a hadron's state or quarks stay as they were", () => {
  const d = parse("He(2p 2n) > X(3p 4n) gamma");
  assert.ok(d.nuclear);
  assert.deepEqual(legs(d, "in"), ["4,2"]);
  assert.deepEqual(legs(d, "out"), ["7,3", "gamma"]);
  assert.equal([...d.vertices.values()].find((v) => v.nucleus?.A === 7)!.label, "\\mathrm{X}");
  assert.deepEqual(legs(parse("C(6p 8n) > 14N e- ve~"), "in"), ["14,6"]);
  // (check() says when the protons are another element's)
  const wrong = check("He(3p 2n) > p 4He");
  assert.ok(wrong.some((f) => f.rule === "nucleus-nucleons" && /Li/.test(f.message)));
  assert.deepEqual(check("He(2p 2n) > X(3p 4n) gamma"), []);
  // (and as a point's options, N= with Z= or a symbol)
  const carbon = parse("a [nucleus=C, N=8]").vertices.get("a")!;
  assert.deepEqual(carbon.nucleus, { A: 14, Z: 6 });
  assert.equal(parse("a [nucleus, Z=6, N=6]").vertices.get("a")!.nucleus!.A, 12);
});

test("length= makes a line longer, in line lengths or in cm", () => {
  const plain = laidOut("i1 [chi] -- a -- f1 [chi]\na -- [scalar] n [nucleus=Xe]"), long = laidOut(DARK_MATTER);
  const span = (d: Diagram) => Math.hypot(d.vertices.get("n")!.x - d.vertices.get("a")!.x, d.vertices.get("n")!.y - d.vertices.get("a")!.y);
  assert.ok(span(long) > span(plain) * 1.25, `${span(long)} against ${span(plain)}`);
  assert.equal(parse("a -- [length=2cm] b").edges[0].length, 1.25);
  assert.throws(() => parse("a -- [length=0] b"), /length/);
});
