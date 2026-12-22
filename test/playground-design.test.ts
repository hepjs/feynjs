import test from "node:test";
import assert from "node:assert/strict";
import { parse, render } from "../src/page.ts";
// @ts-expect-error The docs ship this plain browser module without declarations.
import { arrange, decimal, engineeringGrid, gridPaths, inspect, patch, snap, toSource, toSvg, validate } from "../docs/javascripts/design-geometry.js";

const processDiagram = "i1 [e-] -- a -- i2 [e+]\na -- [photon] b\nf1 [mu-] -- b -- f2 [mu+]";
const moveB = new Map([["b", [2, 0.5]]]);
const box = { x: -30, y: -50, width: 170, height: 100 };
function metadata(src: string) {
  const json = /<metadata class="feynjs-model">(.+?)<\/metadata>/.exec(render(src, { model: true }));
  assert.ok(json);
  return JSON.parse(json[1].replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
}
const read = (src: string) => inspect(src, metadata(src), parse);
function near(a: number, b: number) { assert.ok(Math.abs(a - b) < 1e-8, `${a} differs from ${b}`); }

test("engineering grid is square and anchored at zero regardless of frame and scale", () => {
  for (const density of [5, 10, 20]) for (const unit of [52, 67.3]) {
    const g = engineeringGrid(box, unit, density);
    near(g.step, unit / density);
    const p = { x: 1.1 * g.step, y: -0.9 * g.step };
    assert.deepEqual(snap(g, p), { x: g.step, y: -g.step });
    const shifted = engineeringGrid({ ...box, x: -11.1, width: 299 }, unit, density);
    assert.deepEqual(snap(shifted, p), snap(g, p));
  }
  for (const n of [0, -1, Infinity, NaN]) {
    assert.throws(() => engineeringGrid({ ...box, width: n }));
    assert.throws(() => engineeringGrid(box, n));
  }
  assert.throws(() => engineeringGrid(box, 52, 7));
});

test("every fifth line is heavy in both directions, with four fine lines between", () => {
  const grid = engineeringGrid({ x: -11, y: -12, width: 23, height: 23 }, 20);
  const { major, minor } = gridPaths(grid);
  assert.equal(major, "M-10 -12v23M0 -12v23M10 -12v23M-11 -10h23M-11 0h23M-11 10h23");
  const fine = [-8, -6, -4, -2, 2, 4, 6, 8, 12];
  assert.equal(minor, fine.map(u => `M${u} -12v23`).join("") +
    [-12, ...fine.slice(0, -1)].map(v => `M-11 ${v}h23`).join(""));
  const huge = gridPaths({ ...grid, width: 1e9 });
  assert.ok(huge.major.split("M").length < 2010);
});

test("snap handles ties and adjacent stops across major lines and saved pins", () => {
  const g = engineeringGrid(box, 20);
  assert.deepEqual(snap(g, { x: 1, y: -1 }), { x: 0, y: -2 });
  assert.deepEqual(snap(g, { x: 8, y: -21 }, 1, 0), { x: 10, y: -21 });
  assert.deepEqual(snap(g, { x: 10, y: -21 }, 1, 0), { x: 12, y: -21 });
  assert.deepEqual(snap(g, { x: 10, y: -21 }, -1, 0), { x: 8, y: -21 });
  const fine = engineeringGrid(box, 52, 20);
  const saved = toSvg([1, +decimal(fine.step / 34)], { x: 52, y: 34 });
  near(snap(fine, saved, 0, 1).y, 0);
  near(snap(fine, saved, 0, -1).y, -2 * fine.step);
});

test("non-square units round-trip with y up and no negative zero or exponents", () => {
  const unit = { x: 52, y: 34 };
  assert.deepEqual(toSource({ x: -52, y: -17 }, unit), [-1,0.5]);
  assert.deepEqual(toSource(toSvg([1.75, -2], unit), unit), [1.75, -2]);
  assert.equal(decimal(-1e-10), "0");
  assert.equal(decimal(1e-6), "0.000001");
  assert.throws(() => decimal(Infinity));
});

test("a single edit either holds all five other points or lets Force settle them", () => {
  const base = read(processDiagram);
  for (const hold of [false, true]) {
    const draft = patch(base, moveB, hold);
    assert.equal(draft.added, hold ? 6 : 1);
    if (!hold) assert.equal(draft.src, processDiagram + "\nb at (2, 0.5)");
    const result = metadata(draft.src);
    validate(base, result, draft.targets);
    const after = read(draft.src);
    assert.deepEqual(after.start.get("b"), [2, 0.5]);
    assert.equal(Math.abs(after.start.get("a")[1]-base.start.get("a")[1])<1e-6,hold);
    assert.equal(after.pins.size, draft.added);
    assert.doesNotMatch(render(draft.src, { standalone: true }), /dm-grid|dm-points|pg-handle/);
  }
  assert.equal(patch(base, new Map(), true).src, processDiagram);
  assert.equal(patch(base, new Map([["b", base.start.get("b")]]), true).src, processDiagram);
});

test("minimal numeric edits preserve styles, precision, CRLF, comments and existing pins", () => {
  for (const comment of ["# local", "// note", "% tag"]) {
    const src = "layout: manual\r\n  b [dot] at ( 2.00000000,  -0.25 )   " + comment + "\r\na at (0.000, .25)\r\na -- [photon] b\r\n";
    const base = read(src);
    const draft = patch(base, moveB, true);
    assert.equal(draft.src, src.replace("-0.25", "0.5"));
    assert.equal(draft.added, 0);
    validate(base, metadata(draft.src), draft.targets);
  }
  const src = processDiagram + "\na at (1.250000001, 0)\n";
  const base = read(src);
  const changed = patch(base, moveB, true);
  assert.equal(changed.added, 5);
  assert.ok(changed.src.startsWith(src));
  validate(base, metadata(changed.src), changed.targets);
});

test("a Grid proposal projects free points back through Force, preserving directives and authors' pins", () => {
  for (const src of [processDiagram, "layout: default\nbackground: grid\n" + processDiagram + "\na at (1, 0)"]) {
    const base = read(src);
    for (const kind of ["square", "iso"]) {
      const moves = arrange(base, kind, metadata);
      assert.equal(moves.size, 6 - base.pins.size);
      const draft = patch(base, moves, true);
      assert.ok(draft.src.startsWith(src));
      assert.doesNotMatch(draft.src, /^layout: grid/m);
      validate(base, metadata(draft.src), draft.targets);
      const result = metadata(draft.src);
      assert.notDeepEqual(result.vertices, base.model.vertices);
    }
  }
});

test("unsupported sources never guess placement lines", () => {
  for (const src of [
    "layout: grid\na -- b", "a at (0, 1)\nb at (a)\na -- b", "a at (1cm, 2cm)", "a at (30:1)",
    "a at (1,0)\na at (2,0)", "a at (0,0)\nb [right=of a]\na -- b",
    "a -- b; b -- c", "a -- b, b -- c", "horizontal: a to b\na -- b", "e+ e- > mu+ mu-",
    "--- A\na -- b\n--- B\na -- b", "view: lattice\nlattice: 3x3",
  ]) assert.throws(() => inspect(src, metadata(src), parse), src);
  assert.throws(() => inspect("", null, parse));
  const m = metadata(processDiagram);
  delete m.vertices[0].x;
  assert.throws(() => inspect(processDiagram, m, parse));
});

test("re-render verification rejects wrong particle identity, edge direction, multiplicity and drift", () => {
  const base = read(processDiagram);
  const draft = patch(base, moveB, true);
  const result = () => metadata(draft.src);
  const reversed = result();
  const edge = reversed.edges[0];
  [edge.from, edge.to] = [edge.to, edge.from];
  const duplicate = result();
  duplicate.edges.push(duplicate.edges[0]);
  const changed = result();
  changed.vertices[0].particle = "mu-";
  const drift = result();
  drift.vertices[0].x += 1;
  for (const data of [reversed, duplicate, changed, drift]) assert.throws(() => validate(base, data, draft.targets));
});
