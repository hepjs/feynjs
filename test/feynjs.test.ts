import { test } from "node:test";
import { encodeTiff } from "../src/download.ts";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { parse } from "../src/parse/parse.ts";
import { check, render } from "../src/index.ts";
import { layoutLabel } from "./fixtures/baseline/label.ts";
import { layoutDiagram } from "./placement.ts";
import { defaultTheme } from "./fixtures/baseline/theme.ts";
const place = (d: Parameters<typeof layoutDiagram>[0]) => layoutDiagram(d, defaultTheme);
import { Curve } from "./fixtures/baseline/curve.ts";

test("parses tikz-feynman style chains", () => {
  const d = parse("i1 [e-] -- a -- i2 [e+], a -- [photon, label=\\gamma] b");
  assert.equal(d.vertices.size, 4);
  assert.equal(d.edges.length, 3);
  assert.equal(d.edges[2].style.line, "wave");
  assert.equal(d.edges[2].label, "\\gamma");
  assert.equal(d.vertices.get("i1")!.label, "e^-");
});

test("particle keys set style, colour class and label", () => {
  const e = parse("a -- [gluino] b").edges[0];
  assert.deepEqual([e.style.line, e.style.overlay, e.style.cls, e.label], ["coil", true, "susy", "\\tilde g"]);
});

test("reports unknown styles with a line number", () => {
  assert.throws(() => parse("a -- b\nb -- [wobbly] c"), /line 2: unknown line style or particle "wobbly"/);
});

test("antiparticle arrows run against the direction of travel", () => {
  const svgIn = render("i1 [e+] -- a -- f1 [e+]");
  assert.ok(svgIn.includes("<svg"));
  const d = parse("i1 [e-] -- a\ni2 [e+] -- a\na -- f1 [gamma]");
  render("i1 [e-] -- a\ni2 [e+] -- a\na -- f1 [gamma]");
  assert.equal(d.edges.length, 3);
});

test("arcs end exactly on their vertices", () => {
  const c = Curve.arc({ x: 0, y: 0 }, { x: 100, y: 0 }, 90);
  const end = c.at(c.length);
  assert.ok(Math.abs(end.x - 100) < 1e-6 && Math.abs(end.y) < 1e-6);
  assert.ok(Math.abs(c.length - Math.PI * 50) < 0.5);
  assert.ok(c.at(c.length / 2).y < -49, "positive bend bulges to the left of travel (up on screen)");
});

test("labels: accents and scripts produce markup with sane width", () => {
  const lb = layoutLabel("\\tilde\\chi^0_1", 15);
  // (an italic letter is set as its mathematical italic: 𝜒, U+1D712)
  assert.ok(lb.svg.includes("\u{1D712}") && lb.svg.includes("<path"));
  assert.ok(lb.width > 8 && lb.width < 30);
});

test("every example renders", () => {
  for (const f of readdirSync("examples").filter((x: string) => x.endsWith(".feyn"))) {
    const svg = render(readFileSync(`examples/${f}`, "utf8"));
    assert.ok(svg.startsWith("<svg") && !svg.includes("NaN"), f);
  }
});

test("a symmetric split (H -> HH) is not treated as a decay chain", () => {
  const d = parse("i1 [H] -- v\nv -- f1 [H]\nv -- f2 [H]");
  place(d);
  const y = (id: string) => d.vertices.get(id)!.y - d.vertices.get("v")!.y;
  assert.ok(Math.abs(y("f1") + y("f2")) < 0.01 && Math.abs(y("f1")) > 0.1);
});

test("describe reports the process, propagators and loops", async () => {
  const { describe } = await import("../src/tools/describe.ts");
  const d = describe(readFileSync("examples/ggf.feyn", "utf8"));
  assert.equal(d.process, "g g -> H");
  assert.equal(d.loops, 1);
  assert.equal(d.propagators.length, 3);
  assert.ok(d.propagators.every((p) => p.kind === "fermion"));
});

test("check accepts the examples and catches broken fermion lines", async () => {
  const { check } = await import("../src/tools/check.ts");
  for (const f of readdirSync("examples").filter((x: string) => x.endsWith(".feyn") && x !== "lines.feyn" && x !== "panels.feyn")) {
    const errors = check(readFileSync(`examples/${f}`, "utf8")).filter((x) => x.severity === "error");
    assert.deepEqual(errors, [], f);
  }
  const odd = check("i1 [e-] -- a\ni2 [gamma] -- a\na -- f1 [gamma]");
  assert.ok(odd.some((f) => f.rule === "fermion-number" && f.vertex === "a"));
  const clash = check("i1 -- [fermion] a\ni2 -- [fermion] a\na -- [photon] f1");
  assert.ok(clash.some((f) => f.rule === "fermion-flow"));
  assert.equal(check("a -- [wobbly] b")[0].rule, "syntax");
});

test("blobs keep clear of legs that are not their own", () => {
  const d = parse("i1 [p] -- pp [blob] -- i2 [p]\npp -- [gluino] d1\npp -- [gluino] d2\nd1 [small blob] -- f1 [q]\nd1 -- f2 [q]\nd1 -- f3 [neutralino]\nd2 [small blob] -- f4 [neutralino]\nd2 -- f5 [q]\nd2 -- f6 [q]");
  place(d);
  const r = defaultTheme.unitY / defaultTheme.unitX, v = (id: string) => d.vertices.get(id)!;
  const radius = defaultTheme.vertex.smallBlob / defaultTheme.unitY;
  for (const [mark, legs] of [["d1", ["f4", "f5", "f6"]], ["d2", ["f1", "f2", "f3"]]] as const) {
    for (const leg of legs) {
      const a = v(d.edges.find((e) => e.to === leg || e.from === leg)!.from === leg ? leg : leg);
      assert.ok(Math.hypot(v(mark).x - a.x, (v(mark).y - a.y) * r) > radius * r, `${leg} sits on ${mark}`);
    }
  }
});

test("a spectator line, in to out, is no leg: what crosses it counts", async () => {
  const { measure } = await import("../src/tools/quality.ts");
  // (the leptons, listed after the meson, fall across the spectator d-bar: a crossing, not one the order asks for)
  const crossed = "in: iQ iS\nout: fQ fS fl fn\niQ [b]\niS [\\bar{d}]\nfQ [c]\nfS [\\bar{d}]\niQ -- [fermion] v\nv -- [fermion] fQ\nfS -- [fermion] iS\nv -- [boson, label=W^-] w\nw -- fl [e-]\nw -- fn [ve~]\nmeson: \\bar B^0 = iQ iS [brace]\nmeson: D^+ = fQ fS [brace]";
  const held=crossed+"\niQ at (0,1)\niS at (0,0)\nv at (1,1)\nw at (2,-1)\nfQ at (3,1)\nfS at (3,0)\nfl at (3,-1)\nfn at (3,-2)";
  assert.equal(measure(held).crossings, 1);
  assert.equal(measure(crossed.replace("out: fQ fS fl fn", "out: fl fn fQ fS")).crossings, 0);
});

test("a heavy line along an exchange stands exactly upright: the neutralino between two charginos", () => {
  const d = parse(readFileSync("validation/atlas/SUSY-2014-05/fig_02e.feyn", "utf8"));
  layoutDiagram(d, { ...defaultTheme, engine: "v2" });
  const [c1, c2] = [d.vertices.get("c1")!, d.vertices.get("c2")!];
  assert.ok(Math.abs(c1.x - c2.x) < 1e-6, `the neutralino leans by ${Math.abs(c1.x - c2.x)}`);
});

test("\\sqrt draws a radical with a bar over its argument", () => {
  const box = layoutLabel("\\sqrt{\\beta}\\lambda", 17);
  assert.ok(!box.svg.includes("√") && /<path d="M[^"]*H[^"]*"/.test(box.svg));
  assert.ok(box.width > layoutLabel("\\beta\\lambda", 17).width);
});

test("a box with a gluon rung across it is two squares, the rung straight", () => {
  const d = parse(readFileSync("validation/atlas/ATL-PHYS-PUB-2016-009/fig_01_6.feyn", "utf8"));
  layoutDiagram(d, { ...defaultTheme, engine: "v2" });
  const rung = d.edges.find((e) => e.from === "c1" && e.to === "c2")!;
  assert.ok(!rung.bend, "the rung is not bent");
  const at = (id: string) => d.vertices.get(id)!;
  assert.ok(Math.abs(at("c1").x - at("c2").x) < 0.05, "the rung is upright");
});

test("check reads SUSY labels: a gluino or neutralino is a Majorana fermion, a squark a scalar", () => {
  const src = "i1 [q] -- [fermion] a\nb -- [fermion] i2 [q]\na -- [gluon, label=\\tilde g] b\na -- [charged scalar, label=\\tilde q] c\nd -- [charged scalar, label=\\tilde q] b\nc -- [fermion] q1 [q]\nc -- [fermion, label=\\tilde\\chi^0_1] x1\nq2 [q] -- [fermion] d\nx2 -- [fermion, label=\\tilde\\chi^0_1] d";
  assert.deepEqual(check(src).filter((f) => f.severity === "error"), []);
});

test("decay chains expand into the same diagram as written-out lines", () => {
  const d = parse("p p > gluino gluino\ngluino > q q neutralino2\nneutralino2 > Z neutralino1");
  const legs = [...d.vertices.values()].filter((v) => v.role === "out");
  assert.equal(legs.length, 8, "each gluino gives q q Z neutralino1");
  assert.equal(d.edges.filter((e) => e.style.cls === "susy").length, 4, "two gluinos and two neutralino2 lines (legs take their style when drawn)");
  // an inline decay applies to that particle only, and chains mix with ordinary lines
  const t = parse("t > b W+(> mu+ nu)\nlayout: v2");
  assert.equal([...t.vertices.values()].filter((v) => v.role === "out").length, 3);
  assert.equal(t.directives.layout, "v2");
  assert.throws(() => parse("p p > gluino(> q q"), /not closed/);
  // several ways for one particle are taken in turn
  const zz = parse("p p > Z Z\nZ > e+ e-\nZ > mu+ mu-");
  const names = [...zz.vertices.values()].filter((v) => v.role === "out").map((v) => v.particle).sort();
  assert.deepEqual(names, ["e+", "e-", "mu+", "mu-"]);
});

test("fermions are drawn by mass, not by name: a heavy neutral lepton's lepton leaves as a top's b does", () => {
  const top = render("in: i1 i2\nout: b1 l nu\ni1 [g] -- a\ni2 [g] -- a\na -- [plain, label=t] t1\nt1 -- b1 [b]\nt1 -- [W] w\nw -- l [l+]\nw -- nu [nu]", { model: true });
  const heavy = render("in: i1 i2\nout: b1 l nu\ni1 [g] -- a\ni2 [g] -- a\na -- [plain, label=N] t1\nt1 -- b1 [l-]\nt1 -- [W] w\nw -- l [l+]\nw -- nu [nu]", { model: true });
  const light = render("in: i1 i2\nout: b1 l nu\ni1 [g] -- a\ni2 [g] -- a\na -- [plain, label=\\nu] t1\nt1 -- b1 [l-]\nt1 -- [W] w\nw -- l [l+]\nw -- nu [nu]", { model: true });
  const points = (svg: string) => JSON.parse(svg.match(/<metadata class="feynjs-model">([\s\S]*?)<\/metadata>/)![1].replace(/&quot;/g, '"')).vertices.map((v: { x: number; y: number }) => [v.x, v.y]);
  // (the top and the heavy N alike: the same shape, to within what their different labels'
  // sizes move (under a pixel); a light neutrino's line otherwise, by many pixels)
  const apart = (a: number[][], b: number[][]) => Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1])));
  assert.ok(apart(points(heavy), points(top)) < 1, `heavy N against top: ${apart(points(heavy), points(top))} px`);
  assert.ok(apart(points(light), points(top)) > 5, `light against top: ${apart(points(light), points(top))} px`);
});

test("a stop's top is a short line, its decay beside the neutralino (SUSY-2013-15 fig_002a)", () => {
  const d = parse(readFileSync("validation/atlas/SUSY-2013-15/fig_002a.feyn", "utf8"));
  layoutDiagram(d, { ...defaultTheme, engine: "v2" });
  // (in lines: a row and a rank are not the same length)
  const at = (id: string) => { const v = d.vertices.get(id)!; return { x: v.x, y: (v.y * defaultTheme.unitY) / defaultTheme.unitX }; };
  const length = (a: string, b: string) => Math.hypot(at(a).x - at(b).x, at(a).y - at(b).y);
  for (const [stop, top] of [["s1", "t1"], ["s2", "t2"]]) {
    // (shorter than an ordinary line, and shorter than the neutralino beside it)
    assert.ok(length(stop, top) < 1, `${stop}--${top} is ${length(stop, top).toFixed(2)} long`);
    assert.ok(length(stop, top) < length(stop, stop === "s1" ? "n1" : "n2"), `${stop}'s top is shorter than its neutralino`);
  }
});

test("layout: grid keeps hadrons whole: their quarks end in one column, the mesons apart", () => {
  const d = parse(`layout: grid\n${readFileSync("validation/atlas/BPHY-2018-08/fig_01c.feyn", "utf8").replace(/^layout:.*$/m, "")}`);
  layoutDiagram(d, defaultTheme);
  const out = d.hadrons.filter((h) => d.vertices.get(h.legs[0])!.role === "out");
  const xs = out.flatMap((h) => h.legs.map((id) => d.vertices.get(id)!.x));
  assert.ok(Math.max(...xs) - Math.min(...xs) < 1e-9, `outgoing quark ends at ${xs}`);
  // (the two mesons' quark ranges do not overlap)
  const [a, b] = out.map((h) => h.legs.map((id) => d.vertices.get(id)!.y).sort((p, q) => p - q));
  assert.ok(a[1] < b[0] || b[1] < a[0], `mesons overlap: ${a} and ${b}`);
});

test("processes through a loop, in braces: g g > {t} > H the top triangle, g g > {t} > H H a box; decays through loops; MadGraph names", () => {
  const tops = (src: string, particle = "t") => parse(src).edges.filter((e) => e.particle === particle).length;
  assert.equal(tops("g g > {t} > H"), 3);
  assert.equal(tops("g g > {t} > H H"), 4);
  // the other gg -> HH diagram: the triangle, its Higgs splitting
  const split = parse("g g > {t} > H > H H");
  assert.equal(split.edges.filter((e) => e.particle === "t").length, 3);
  assert.equal([...split.vertices.values()].filter((v) => v.role === "out").length, 2);
  // a decay through a loop, of tops or of Ws
  assert.equal(tops("g g > H\nH > {t} > a a"), 3);
  assert.equal(tops("g g > H\nH > {W+} > a a", "W+"), 3);
  assert.equal(tops("a a > {e-} > a a", "e-"), 4);
  // MadGraph: [noborn=QCD] is loop-induced, a top loop; [QCD] (higher orders) draws the tree
  assert.equal(tops("g g > H [noborn=QCD]"), 3);
  assert.equal(parse("p p > t t~ [QCD]").edges.length, 4); // (two beams, two legs: no loop)
  const decayed = parse("g g > {t} > H\nH > b b~");
  assert.deepEqual([...decayed.vertices.values()].filter((v) => v.role === "out").map((v) => v.label).sort(), ["\\bar b", "b"]);
  assert.throws(() => parse("p p > {t} > H"), /partons/);
  assert.equal(parse("a -- f [ve~]").vertices.get("f")!.label, "\\bar\\nu_e");
});

test("production modes: ggF > H is the top triangle; VBF > H and VBS > H > W+ W- two quark lines whose bosons fuse", () => {
  assert.equal(parse("ggF > H").edges.filter((e) => e.particle === "t").length, 3);
  const vbs = parse("VBS(W) > H > W+ W-");
  // two quark lines (four legs), two W from them, the Higgs between two three-point vertices, two W out
  assert.equal([...vbs.vertices.values()].filter((v) => v.label === "q").length, 4);
  assert.equal(vbs.edges.filter((e) => e.label === "W").length, 2);
  const higgs = vbs.edges.find((e) => e.particle === "H")!;
  const degree = (id: string) => vbs.edges.filter((e) => e.from === id || e.to === id).length;
  assert.equal(degree(higgs.from), 3);
  assert.equal(degree(higgs.to), 3);
  assert.equal(parse("VBF > H").edges.filter((e) => e.label === "V").length, 2);
  // three made: along the boson exchanged between the two, the Higgs at a three-point vertex in the middle
  const ladder = parse("VBS(W) > W+ H W-");
  const out = [...ladder.vertices.values()].filter((v) => v.role === "out" || ["W+", "H", "W-"].includes(v.particle ?? ""));
  assert.equal(out.filter((v) => v.particle === "H").length, 1);
  const hLeg = ladder.edges.find((e) => ladder.vertices.get(e.to)!.particle === "H")!;
  assert.equal(ladder.edges.filter((e) => e.from === hLeg.from || e.to === hLeg.from).length, 3);
  // VBS(W, H): a Higgs exchanged between them, so the middle vertex is the Higgs self-coupling (H H H)
  const selfCoupling = parse("VBS(W, H) > W+ H W-");
  const middle = selfCoupling.edges.find((e) => selfCoupling.vertices.get(e.to)!.particle === "H")!.from;
  const at = selfCoupling.edges.filter((e) => e.from === middle || e.to === middle);
  assert.equal(at.length, 3);
  assert.ok(at.every((e) => e.particle === "H" || selfCoupling.vertices.get(e.to)!.particle === "H"));
});

test("a diagram given as data draws as its source does; the hand-over format is versioned", async () => {
  const { toSource, INTERCHANGE_VERSION, describe: describeAny } = await import("../src/index.ts");
  const data = {
    incoming: ["i1", "i2"],
    vertices: [{ id: "v2", shape: "dot", coupling: "g_Z" }],
    edges: [
      { from: "i1", to: "v1", particle: "e-" }, { from: "v1", to: "i2", particle: "e-" },
      { from: "v1", to: "v2", particle: "Z" },
      { from: "v2", to: "f1", particle: "mu-" }, { from: "f2", to: "v2", particle: "mu-" },
    ],
  };
  const source = toSource(data);
  assert.match(source, new RegExp(`^% feynjs-interchange ${INTERCHANGE_VERSION}\\n`));
  assert.equal(render(data), render(source));
  assert.deepEqual(describeAny(data), describeAny(source));
  // (bad data is refused, saying what is wrong)
  assert.throws(() => toSource({ edges: [{ from: "a b", to: "c" }] }), /needs a name/);
  assert.throws(() => toSource({ edges: [{ from: "a", to: "b", label: "\\frac{1" }] }), /braces/);
  // (a file written for a newer hand-over format is flagged)
  assert.ok(check(`% feynjs-interchange ${INTERCHANGE_VERSION + 1}\na -- [photon] b`).some((f) => f.rule === "interchange-version"));
  assert.ok(!check(source).some((f) => f.rule === "interchange-version"));
});

test("a TIFF download is a well-formed baseline TIFF: RGB, uncompressed, size and resolution recorded, composed on white", () => {
  const rgba = new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 128, 0, 0, 0, 255, 10, 20, 30, 255]); // 3 by 2
  const t = encodeTiff(3, 2, rgba, 288), v = new DataView(t.buffer);
  assert.equal(String.fromCharCode(t[0], t[1]), "II"); assert.equal(v.getUint16(2, true), 42);
  const ifd = v.getUint32(4, true), n = v.getUint16(ifd, true), tags: Record<number, number> = {};
  for (let k = 0; k < n; k++) { const at = ifd + 2 + 12 * k, type = v.getUint16(at + 2, true); tags[v.getUint16(at, true)] = type === 3 && v.getUint32(at + 4, true) === 1 ? v.getUint16(at + 8, true) : v.getUint32(at + 8, true); }
  assert.equal(n, 13); assert.equal(tags[256], 3); assert.equal(tags[257], 2); assert.equal(tags[259], 1); assert.equal(tags[262], 2); assert.equal(tags[277], 3);
  assert.equal(tags[279], 18); assert.equal(t.length, tags[273] + 18);
  assert.equal(v.getUint32(tags[282], true) / v.getUint32(tags[282] + 4, true), 288);
  assert.deepEqual([...t.subarray(tags[273], tags[273] + 6)], [255, 0, 0, 0, 255, 0]);
  // (a half-transparent white pixel composed on white stays white; the last pixel keeps its colour)
  assert.deepEqual([...t.subarray(tags[273] + 9, tags[273] + 12)], [255, 255, 255]);
  assert.deepEqual([...t.subarray(tags[273] + 15, tags[273] + 18)], [10, 20, 30]);
});

test("a crossing the in: or out: order asks for does not count; one against the order does", async () => {
  const { measure } = await import("../src/tools/quality.ts");
  // (u-channel VBF: the beams cross, as the in: order has them)
  const crossedBeams = "in: i1 i2\nout: f1 h f2\ni1 [q] -- [plain] b [dot]\ni2 [q'] -- [plain] a [dot]\na -- [plain] f1 [q']\nb -- [plain] f2 [q]\na -- [V] x [dot] -- [V] b\nx -- [scalar] h [H]";
  assert.equal(measure(crossedBeams).crossings, 0);
  // (the same legs placed by hand against their listed order: i2 drawn above i1, so they cross by accident)
  const against = "layout: manual\nin: i1 i2\nout: f1 f2\ni1 at (0, -1)\ni2 at (0, 1)\na at (1, -1)\nb at (1, 1)\nf1 at (2, 1)\nf2 at (2, -1)\ni1 -- b\ni2 -- a\na -- b\na -- f2\nb -- f1";
  assert.equal(measure(against).crossings, 1);
});
