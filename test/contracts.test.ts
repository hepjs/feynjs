import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { contractJSONSchema, loadContracts, type Catalog } from "../src/contracts/index.ts";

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
    assert.equal(svg.includes("feynjs-brace"), model === "valence-quarks");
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
