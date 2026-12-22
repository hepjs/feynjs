import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { check, render } from "../src/index.ts";
import { contractJSONSchema, loadContracts, modelCardJSONSchema, type Catalog } from "../src/contracts/index.ts";

const file = "contracts/beta-decay.json";
const fresh = (): Catalog => JSON.parse(readFileSync(file, "utf8"));
const example = (data: Catalog) => loadContracts(data).inspect("nucleon-eft", "beta-nucleon");
const cli = (...args: string[]) => spawnSync(process.execPath, ["bin/feynjs.mjs", "contract", ...args], { encoding: "utf8" });

test("one title and particle name resolve to two model-specific beta decays", () => {
  const book = loadContracts(fresh());
  const low = book.inspect("nucleon-eft", "beta-nucleon");
  const high = book.inspect("valence-quarks", "beta-valence");
  assert.equal(low.title, high.title);
  assert.deepEqual(low.lines.map(e => e.particle.uid), ["neutron-effective", "proton-effective", "electron", "antinu"]);
  assert.equal(low.lines[1].particle.properties.p003, undefined);
  assert.deepEqual(high.groups[1].particle.constituents, ["up", "up", "down"]);
  assert.equal(high.groups[1].particle.properties.p003, "singlet");
  assert.deepEqual(high.findings.map(f => f.boundary), ["v", "w", "group:i1,i2,i3", "group:f1,f2,f3"]);
  assert.ok([...low.findings, ...high.findings].every(f => f.status === "pass" && f.rulePid === "p101"));
  assert.throws(() => book.inspect("valence-quarks", "beta-nucleon"), /unknown reference/);
  low.lines[1].particle.properties.p001 = 99;
  assert.equal(book.inspect("nucleon-eft", "beta-nucleon").findings[0].status, "pass");
});

test("rendered model metadata identifies each definition and its checks", () => {
  const book = loadContracts(fresh());
  for (const [model, uid, expected] of [
    ["nucleon-eft", "beta-nucleon", "proton-effective"], ["valence-quarks", "beta-valence", "proton-valence"],
  ]) {
    const svg = book.render(model, uid);
    assert.doesNotMatch(svg, /NaN|Infinity/);
    const raw = svg.match(/<metadata class="feynjs-model">([^<]*)<\/metadata>/)![1];
    const record = JSON.parse(raw.replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
    assert.equal(record.contract.modelUid, model);
    assert.equal(record.contract.exampleUid, uid);
    assert.equal(record.contract.findings[0].rulePid, "p101");
    assert.ok(raw.includes(expected));
    assert.equal(record.edges.length, book.inspect(model, uid).lines.length);
    assert.equal(record.groups.length>0, model === "valence-quarks");
    for (const group of record.groups) assert.ok(svg.includes('data-owner="'+group.id+'"'));
  }
});

test("sparse, zero and failed charge give distinct results; disabled rules do not execute", () => {
  const data = fresh(), neutron = data.particles[1];
  assert.equal(example(data).findings[0].terms[0].value, 0);
  neutron.properties.p001 = -1;
  assert.equal(example(data).findings[0].status, "fail");
  delete neutron.properties.p001;
  const finding = example(data).findings[0];
  assert.equal(finding.status, "undetermined");
  assert.equal(finding.propertyPid, "p001");
  assert.deepEqual(finding.terms[0], { uid: neutron.uid, sign: 1, value: null });
  data.models[0].rules = [];
  assert.deepEqual(example(data).findings, []);
});

test("new PIDs share JS operators, including exact fractions and independent additive quantities", () => {
  const data = fresh();
  data.properties.push({ pid: "p099", type: "rational", name: "test charge" });
  data.rules.push({ pid: "p199", type: "additive-conservation", name: "check", property: "p099" });
  data.models[0].rules.push("p199");
  const values = ["1/3", 1, "9007199254740994/3", "-9007199254740992/3"];
  data.particles.slice(0, 4).forEach((p, k) => { p.properties.p099 = values[k]; });
  assert.deepEqual(example(data).findings.map(f => f.status), ["pass", "pass"]);
  data.particles[2].properties.p099 = "9007199254740995/3";
  assert.equal(example(data).findings[1].status, "fail");
});

test("multiplicative eigenvalues and SU(2) coupling dispatch by type", () => {
  const data = fresh();
  data.properties.push({ pid: "p006", type: "parity", name: "multiplicative quantum number" });
  data.rules.push({ pid: "p106", type: "multiplicative-conservation", name: "product", property: "p006" },
    { pid: "p107", type: "su2-coupling", name: "spin coupling in an S wave", property: "p002" });
  data.models[0].rules = ["p106", "p107"];
  for (const p of data.particles.slice(0, 4)) p.properties.p006 = -1;
  assert.deepEqual(example(data).findings.map(f => f.status), ["pass", "pass"]);
  data.particles[0].properties.p006 = 1;
  data.particles[0].properties.p002 = "5/2";
  assert.deepEqual(example(data).findings.map(f => f.status), ["fail", "fail"]);
});

test("invalid identifiers, cross-references, values, incidence and group membership are rejected", () => {
  const invalid: Array<(d: Catalog) => void> = [
    d => { d.rules[0].pid = "charge"; }, d => { d.rules[0].pid = "p001"; },
    d => { d.particles[0].uid = d.examples[0].uid; }, d => { d.rules[0].property = "p003"; },
    d => { d.particles[0].properties.p001 = "1/0"; }, d => { d.particles[0].properties.p002 = "1/3"; },
    d => { d.particles[0].properties.p999 = 1; }, d => { d.models[0].rules.push("p999"); },
    d => { d.examples[0].lines[0].particle = "proton-valence"; },
    d => { d.examples[0].lines[0].to = "typo"; }, d => { d.examples[0].vertices[0].role = "out"; },
    d => { d.examples[1].groups![1].legs = ["f1", "f1", "f3"]; },
    d => { d.examples[1].groups![1].legs = ["f1", "f2", "f4"]; },
  ];
  for (const change of invalid) {
    const data = fresh(); change(data);
    assert.throws(() => {
      const book = loadContracts(data);
      for (const m of data.models) for (const id of m.examples) book.inspect(m.uid, id);
    });
  }
});

test("ambiguous local names require a UID", () => {
  const data = fresh();
  data.particles.push({ ...data.particles[0], uid: "alternate-proton" });
  data.models[0].particles.push("alternate-proton");
  assert.throws(() => example(data), /ambiguous proton/);
  data.examples[0].lines[1].particle = "alternate-proton";
  assert.equal(example(data).lines[1].particle.uid, "alternate-proton");
});

test("published JSON Schema matches runtime definitions and CLI inspects and renders the fixture", () => {
  assert.deepEqual(contractJSONSchema(), JSON.parse(readFileSync("contracts/schema.json", "utf8")));
  const inspected = cli("inspect", "nucleon-eft", "beta-nucleon", file);
  assert.equal(inspected.status, 0, inspected.stderr);
  assert.equal(JSON.parse(inspected.stdout).findings[0].status, "pass");
  const rendered = cli("render", "valence-quarks", "beta-valence", file);
  assert.equal(rendered.status, 0, rendered.stderr);
  assert.match(rendered.stdout, /<svg /);
  assert.notEqual(cli("inspect", "nucleon-eft", "beta-valence", file).status, 0);
});

const library: Catalog["particles"] = JSON.parse(readFileSync("contracts/particles.json", "utf8"));
const imported = (id: string): Catalog["models"][number] => JSON.parse(readFileSync(`contracts/models/${id}.json`, "utf8"));

test("ordinary drawings remain independent of a loaded physics model", () => {
  // This flavor combination is absent from the SM tree-level vertex table.
  const drawing = "Z > e- mu+";
  const svg = render(drawing);
  assert.match(svg, /<svg /);
  loadContracts(imported("sm")).inspectVertex("sm", "V_108", 2);
  assert.deepEqual(check(drawing), []);
  assert.equal(render(drawing), svg);
});

test("omitting the interaction table preserves legacy inspection and rendering", () => {
  const data = fresh();
  assert.equal(data.models[0].interactions, undefined);
  const result = example(data);
  assert.equal("matches" in result, false);
  assert.equal(result.findings[0].status, "pass");
  const book = loadContracts(data);
  assert.match(book.render("nucleon-eft", "beta-nucleon"), /<svg /);

  // An explicitly empty table declares zero allowed interactions in this model.
  data.models[0].interactions = [];
  assert.throws(() => example(data), /no registered interaction/);
  assert.equal(loadContracts(data).inspect("valence-quarks", "beta-valence").findings[0].status, "pass");
});

test("all shipped UFO vertices resolve, conserve charge and retain their tensor slots", () => {
  const sources = JSON.parse(readFileSync("contracts/sources.json", "utf8"));
  let fields = 0, vertices = 0;
  const allUids = new Set<string>();
  for (const [uid, [repo, path]] of Object.entries(sources.models) as [string, string[]][]) {
    const model = imported(uid), book = loadContracts(model);
    assert.equal(model.uid, uid);
    assert.equal(model.source, sources.repositories[repo] + "/" + path);
    for (const id of model.particles) allUids.add(id);
    fields += model.particles.length;
    for (const v of model.interactions!) {
      const result = book.inspectVertex(uid, v.id);
      assert.deepEqual(result.interaction, v);
      assert.ok(result.matches![0].interactions.includes(v.id));
      assert.equal(result.findings[0].status, "pass", uid + "/" + v.id);
      vertices++;
    }
  }
  assert.deepEqual(allUids, new Set(library.map(p => p.uid)));
  assert.equal(library.length, 220);
  assert.ok(library.every(p => /^u[0-9]{6,}$/.test(p.uid)));
  assert.equal(fields, 1109);
  assert.equal(vertices, 23320);
});

test("shared field definitions keep their global UID and distinct physics retains distinct UIDs", () => {
  const member = (model: string, name: string) => {
    const ids = new Set(imported(model).particles);
    return library.find(p => p.name === name && ids.has(p.uid))!;
  };
  const electron = member("sm", "e-");
  assert.equal(electron.uid, "u000038");
  assert.equal(member("thdm-a-ii", "e-").uid, electron.uid);
  const massless = member("mssm-slha2", "e-");
  assert.equal(massless.properties.p006, "ZERO");
  assert.notEqual(massless.uid, electron.uid);
  assert.notEqual(massless.antiparticle, electron.antiparticle);
  const mssm = member("mssm-slha2", "n1"), nmssm = member("nmssm-p1", "n1");
  assert.equal(mssm.properties.p004, nmssm.properties.p004);
  assert.notEqual(mssm.properties.p009, nmssm.properties.p009);
  assert.notEqual(mssm.uid, nmssm.uid);
  const sm = imported("sm");
  sm.interactions![0].particles[0] = nmssm.uid;
  assert.throws(() => loadContracts(sm), /unknown reference/);
  assert.deepEqual(modelCardJSONSchema(), JSON.parse(readFileSync("contracts/model-schema.json", "utf8")));
});

test("crossing a UFO field conjugates outgoing legs and rejects unregistered field combinations", () => {
  const m = imported("sm"), book = loadContracts(m);
  const data: Catalog = { schemaVersion: 1, ...JSON.parse(readFileSync("contracts/quantum-numbers.json", "utf8")),
    models: [m], particles: library, examples: [] };
  const z = book.inspectVertex("sm", "V_108", 2);
  assert.deepEqual(z.lines.map(l => l.particle.properties.p004), [13, -13, 23]);
  assert.deepEqual(z.interaction.lorentz, ["FFV2", "FFV4"]);
  assert.throws(() => book.inspectVertex("sm", "V_108", 3), /invalid incoming slot/);
  const example: Catalog["examples"][number] = { uid: "test-decay", title: "Z decay", vertices: z.vertices,
    lines: z.lines.map(l => ({ ...l, particle: l.particle.uid })) };
  m.examples.push(example.uid);
  data.examples.push(example);
  assert.deepEqual(loadContracts(data).inspect("sm", example.uid).matches, [{ vertex: "v", interactions: ["V_108"] }]);
  example.lines[0].particle = "e-";
  assert.throws(() => loadContracts(data).inspect("sm", example.uid), /no registered interaction/);
  m.interactions![0].couplings[0][0] = 100;
  assert.throws(() => loadContracts(data), /coupling slot/);
});

test("the installed CLI lists real models and draws SM, SUSY and dark-sector interactions", () => {
  assert.equal(JSON.parse(cli("models").stdout).length, 23);
  assert.ok(JSON.parse(cli("vertices", "sm").stdout).some((v: { id: string }) => v.id === "V_108"));
  for (const [model, vertex, slot] of [["sm", "V_108", "2"], ["mssm-slha2", "V_236", "1"], ["thdm-a-ii", "V_238", "2"],
    ["smeftsim-u35-mw", "V_1125", "0,1"]]) {
    const info = cli("inspect-vertex", model, vertex, slot);
    assert.equal(info.status, 0, info.stderr);
    assert.equal(JSON.parse(info.stdout).findings[0].status, "pass");
    const svg = cli("render-vertex", model, vertex, slot);
    assert.equal(svg.status, 0, svg.stderr);
    assert.match(svg.stdout, /<svg /);
    assert.ok(svg.stdout.includes(vertex));
    assert.doesNotMatch(svg.stdout, /NaN|Infinity/);
  }
});
