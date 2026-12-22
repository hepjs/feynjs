import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { jsonSchema, schemas } from "../scripts/render-contracts/schema.ts";
import { checkJob, checkLibrary } from "../scripts/render-contracts/check.ts";
import type { Bindings } from "../scripts/render-contracts/schema.ts";

const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const fixture = (file: string) => read("test/fixtures/render-contracts/" + file + ".json");
const library = () => schemas.library.parse(fixture("library"));
const rules = () => schemas.bindings.parse(fixture("bindings"));
const job = () => schemas.job.parse(fixture("job"));
const theme = () => schemas.theme.parse(fixture("theme"));

test("the published v1 schemas agree with the authoring definitions", () => {
  for (const key of Object.keys(schemas) as (keyof typeof schemas)[])
    assert.deepEqual(read(`contracts/render/v1/${key}.schema.json`), jsonSchema(key));
});

test("geometry, owner, theme and slots link without a particle registry", () => {
  const lib = library(), palette = theme(), input = job();
  checkJob(input, lib, palette);
  const axis = schemas.job.parse(fixture("axis.job"));
  checkJob(axis, lib, palette);
  const scene = schemas.scene.parse(fixture("axis.scene"));
  const [node] = scene.nodes, [call] = axis.calls;
  assert.equal(scene.job, axis.id);
  assert.deepEqual(scene.frame, axis.frame);
  assert.deepEqual([node.panel, node.owner, node.call, node.rid], [call.panel, call.owner, call.id, call.rid]);
  assert.equal(node.part, lib.cards.find(c => c.rid === call.rid)!.parts[0].key);
  assert.equal(node.paint.stroke?.color, palette.colors.ink);
  assert.equal(node.paint.stroke?.width, palette.lengths.pen);
  assert.deepEqual({ kind: "path", start: node.contours[0].start, segments: node.contours[0].segments }, call.geometry);
  assert.equal(checkLibrary(lib, palette)("r000012", "path").count, 2);
});

test("reject opaque backend code, unrecognised versions, bad units and invalid geometry", () => {
  const bad = (key: keyof typeof schemas, change: (obj: any) => void, file: string = key) => {
    const data = fixture(file);
    change(data);
    assert.equal(schemas[key].safeParse(data).success, false);
  };
  bad("library", d => d.cards[0].parts[0].svg = "<path/>");
  bad("library", d => d.cards[0].parts[0].op = "eval");
  bad("library", d => d.cards[1].parts[0].profile.amplitude = -1);
  bad("library", d => d.cards[4].parts[1].at = 1.1);
  bad("job", d => d.unit = "px");
  bad("job", d => d.calls[0].geometry.start.x = Infinity);
  bad("theme", d => d.colors.ink = "url(example)");
  bad("scene", d => d.nodes[0].paint.stroke.color = { color: "ink" }, "axis.scene");
  bad("bindings", d => d.schemaVersion = 2);
  bad("bindings", d => d.rules[0].rid = "u000001");
});

test("bad links fail before expansion, including indirect cycles and explosive repeats", () => {
  const a = library();
  a.cards[0].parts = [{ key: "again", op: "use", rid: "r000012" }];
  assert.throws(() => checkLibrary(a, theme()), /cyclic RID/);
  const b = library();
  b.cards.push(b.cards[0]);
  assert.throws(() => checkLibrary(b, theme()), /duplicate RID/);
  const c = library();
  for (let n = 1; n <= 3; n++) c.cards.push({
    rid: "r00010" + n, input: "path", name: "Many", parts: [{
      key: "many", op: "use", rid: n === 1 ? "r000001" : "r00010" + (n - 1),
      repeat: { count: 64, step: [1, 0, 0, 1, 0, 1] },
    }],
  });
  assert.throws(() => checkLibrary(c, theme()), /expansion limit/);
  assert.throws(() => checkLibrary(library(), { ...theme(), colors: {} }), /unknown color/);
  const d = job();
  d.calls[0].rid = "r999999";
  assert.throws(() => checkJob(d, library(), theme()), /unknown RID/);
  d.calls[0].rid = "r000004";
  assert.throws(() => checkJob(d, library(), theme()), /input mismatch/);
  d.calls[0].rid = "r000005";
  assert.throws(() => checkJob(d, library(), theme()), /missing direction/);
  d.calls[0].direction = 1;
  delete d.calls[1].label;
  assert.throws(() => checkJob(d, library(), theme()), /missing label/);
});

// Physics records in these fixtures already carry canonical PID values.
type Particle = { uid: string; properties: Record<string, string | number> };
function choose(b: Bindings, model: string, particle: Particle, input: string, view = "diagram") {
  const rank = { model: 3, uid: 2, properties: 1, default: 0 };
  const matches = b.rules.filter(r => {
    if (r.input !== input || (r.view && r.view !== view)) return false;
    const m = r.match;
    switch (m.by) {
      case "model": return m.model === model && m.uid === particle.uid;
      case "uid": return m.uid === particle.uid;
      case "properties": return m.all.every(t => particle.properties[t.pid] === t.equals);
      case "default": return true;
    }
  });
  const compare = (a: typeof matches[number], b: typeof matches[number]) =>
    rank[b.match.by] - rank[a.match.by] || Number(!!b.view) - Number(!!a.view) || b.priority - a.priority;
  matches.sort(compare);
  assert.ok(matches.length, "missing binding");
  assert.ok(matches.length === 1 || compare(matches[0], matches[1]) !== 0, "ambiguous binding");
  return matches[0].rid;
}

test("model, view, UID, sparse PIDs and defaults resolve independently of file order", () => {
  const b = rules(), lib = library(), visit = checkLibrary(lib, theme());
  assert.equal(b.library, lib.id);
  const beta = read("contracts/beta-decay.json");
  const all: Particle[] = [...read("contracts/particles.json"), ...beta.particles];
  const models = [read("contracts/models/mssm-slha2.json"), read("contracts/models/sm.json"), ...beta.models];
  const get = (uid: string) => all.find(p => p.uid === uid)!;
  const pids = new Set(read("contracts/quantum-numbers.json").properties.map((p: {pid: string}) => p.pid));
  for (const rule of b.rules) {
    visit(rule.rid, rule.input);
    const m = rule.match;
    if ("uid" in m) assert.ok(get(m.uid));
    if (m.by === "model") assert.ok(models.find(model => model.uid === m.model)?.particles.includes(m.uid));
    if (m.by === "properties") for (const term of m.all) assert.ok(pids.has(term.pid));
  }
  assert.equal(choose(b, "mssm-slha2", get("u000052"), "path"), "r000012");
  assert.equal(choose(b, "mssm-slha2", get("u000052"), "path", "flow"), "r000008");
  assert.equal(choose(b, "sm", get("u000001"), "path"), "r000002");
  assert.equal(choose(b, "sm", get("u000038"), "path"), "r000005");
  assert.equal(choose(b, "nucleon-eft", get("proton-effective"), "path"), "r000005");
  assert.equal(choose(b, "valence-quarks", get("proton-valence"), "region"), "r000006");
  b.rules.reverse();
  const fallback = b.rules.find(r => r.match.by === "default")!;
  fallback.rid = "r000002"; // distinguish a missing PID from an actual match
  assert.equal(choose(b, "nucleon-eft", get("neutron-effective"), "path"), "r000002");
  assert.equal(choose(b, "valence-quarks", get("up"), "path"), "r000001");
  b.rules.push({ ...fallback, id: "tie" });
  assert.throws(() => choose(b, "nucleon-eft", get("neutron-effective"), "path"), /ambiguous binding/);
});
