import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { jsonSchema, schemas } from "../scripts/layout-contracts/schema.ts";
import { accepts, checkResult, evaluate, matches, plan } from "../scripts/layout-contracts/check.ts";
import { schemas as render } from "../scripts/render-contracts/schema.ts";
import { defaultTheme } from "./fixtures/baseline/theme.ts";

const read = (path: string) => JSON.parse(readFileSync(path, "utf8"));
const fixture = (name: string) => read("test/fixtures/layout-contracts/" + name + ".json");
const library = () => schemas.library.parse(fixture("classic.library"));
const profile = () => schemas.profile.parse(fixture("classic.profile"));
const decay = () => schemas.problem.parse(fixture("decay.problem"));
const axis = () => schemas.problem.parse(fixture("axis.problem"));
test("Layout v1 schemas are reproducible, and the axis route is a Render Job path", () => {
  for (const k of Object.keys(schemas) as (keyof typeof schemas)[])
    assert.deepEqual(read(`contracts/layout/v1/${k}.schema.json`), jsonSchema(k));
  const input = axis(), result = schemas.result.parse(fixture("axis.result"));
  checkResult(input, result);
  assert.ok(result.status === "ok");
  const job = render.job.parse(read("test/fixtures/render-contracts/axis.job.json"));
  assert.equal(result.routes[0].id, job.calls[0].owner);
  assert.deepEqual(result.routes[0].geometry, job.calls[0].geometry);
  result.points[0].at.x++;
  assert.throws(() => checkResult(input, result), /moved pin/);
  result.points[0].at.x--;
  result.routes[0].geometry.start.y++;
  assert.throws(() => checkResult(input, result), /detached route/);
  assert.throws(() => schemas.result.parse({ ...result, status: "error", code: "LIMIT_EXCEEDED" }));
  assert.throws(() => schemas.problem.parse({ ...input, unit: "px" }));
});

test("Classic has one entry per actual force in source order, all families, settings and neutral values", () => {
  const p = profile(), lib = library(), mapping: Record<string, string> = fixture("coverage");
  const released=schemas.profile.parse(read("contracts/layout/packs/classic.profile.json"));
  assert.deepEqual(released.energy.slice(0,Object.keys(mapping).length),Object.keys(mapping));
  for (const lid of released.energy) assert.ok(lib.energy.find(c=>c.lid===lid)?.terms.length);
  assert.deepEqual(released.params,defaultTheme.forces);
  assert.deepEqual(released.diagnostics,p.diagnostics);
  assert.deepEqual(released.solver,p.solver);
  assert.equal(p.solver.iterations, 1500);
  const steps = plan(lib, p, decay()).steps;
  assert.equal(steps.some(o => o.action.op === "permute" && o.action.replay), false);
  assert.deepEqual(steps.flatMap(o => o.action.op === "solve" ? [o.action.scope] : []), ["all"]);
});

test("all Classic expressions have bounded, valid stacks and known parameters", () => {
  const p = profile(), lib = library();
  const sample = Object.fromEntries(("between box cascade cascadeProduct corner deeper depth emitted fan flexibleLeg " +
    "givenOff heavyAhead heavyInternal idealGap incomingDeg intoHub intoLoop intoRun lean leg light maxDepth " +
    "openingScale outer outside overlap passing population radius remaining rim sameBranch scattered shower " +
    "split startGap stretch strong toward twins virtual wide wideCount lone products").split(" ").map(key => [key, 1]));
  for (const c of lib.energy) for (const t of c.terms) {
    assert.ok(evaluate(t.weight, p.params, sample) >= 0);
    evaluate(t.target, p.params, sample);
    if (typeof t.measure !== "string") {
      const values = { ...sample };
      for (const m of t.measure.samples) {
        assert.ok(m.slots.every(k => t.slots.includes(k)));
        values[m.id] = 0.1;
      }
      evaluate(t.measure.combine, p.params, values);
    }
    assert.ok(t.active?.every(k => t.slots.includes(k)) ?? true);
  }
  for (const { action } of lib.operations) {
    if (action.op === "alignEnds") for (const x of [action.maxStretch, action.steepest, action.level, action.gap])
      evaluate(x, p.params, {});
    if (action.op === "mirror") evaluate(action.gap, p.params, {});
  }
  assert.throws(() => evaluate([1, 0, "/"], {}, {}), /non-finite/);
  assert.throws(() => evaluate(["$missing"], {}, {}), /unknown/);
  assert.throws(() => evaluate(["+"], {}, {}), /underflow/);
  assert.throws(() => evaluate([0, 1], {}, {}), /invalid expression/);
  const bad = fixture("classic.library");
  bad.energy[0].terms[0].target = ["eval()"];
  assert.throws(() => schemas.library.parse(bad));
});

test("conditional stages, variant scaling, guide participation and invalid links", () => {
  const lib = library(), p = profile(), input = decay();
  p.params.finalPlane = 3;
  input.options.planeFirst = true;
  input.options.grid = { kind: "engineering", cells: 10 };
  const { params, steps } = plan(lib, p, input);
  assert.equal(params.finalPlane, 15);
  assert.equal(p.params.finalPlane, 3);
  assert.ok(steps.some(o => o.action.op === "solve" && o.action.scope === "prefix"));
  assert.ok(steps.some(o => o.action.op === "snap" && o.action.grid === "engineering"));
  assert.ok(!steps.some(o => o.action.op === "alignEnds" && o.action.mode === "stretch"));
  input.groups.push({ id: "bundle", members: ["b", "nu"], pad: 1, minRadius: 1 });
  assert.equal(plan(lib, p, input).params.finalPlane, 3);
  const simple = axis();
  simple.edges[0].participation = "excluded";
  assert.equal(plan(lib, p, simple).steps[0].lid, "l000201");
  simple.edges[0].participation = "guide";
  assert.equal(plan(lib, p, simple).steps[0].lid, "l000202");
  simple.edges[0].to = "unknown";
  assert.throws(() => plan(lib, p, simple), /unknown vertex/);
  p.pipeline.push({ lid: "l999999" });
  assert.throws(() => plan(lib, p, input), /unknown operation/);
  lib.hard[0].lid = lib.energy[0].lid;
  assert.throws(() => plan(lib, p, input), /duplicate ID/);
});

test("outward flip uses branch roles, excludes loops and on-shell to virtual decays, requires improvement", () => {
  const c = library().operations.find(o => o.lid === "l000208")!;
  const slots = new Map(decay().edges.map(e => [e.id, e]));
  const tags = new Set(["massiveParent", "internalParent", "binary", "externalLeaf", "internalCarrier", "distinct"]);
  const hit = () => matches(c.select, "fork", tags, slots);
  assert.ok(hit());
  slots.get("parent")!.uid = "anotherMassiveFermion";
  assert.ok(hit());
  for (const excluded of ["loop", "grouped", "realToVirtual", "heavyCarrier"]) {
    tags.add(excluded);
    assert.ok(!hit());
    tags.delete(excluded);
  }
  tags.delete("massiveParent");
  assert.ok(!hit());
  assert.ok(accepts(c.accept, { inside: 1 }, { inside: 0 }));
  assert.ok(!accepts(c.accept, { inside: 1 }, { inside: 1 }));
  assert.ok(!matches({ relation: "fork", where: [{ slot: "leaf", test: { pid: "p001", equals: 0 } }] }, "fork", tags, slots));
  const order = library().operations.find(o => o.lid === "l000207")!.action;
  assert.ok(order.op === "flip");
  assert.deepEqual(order.refine, { add: ["l000027"], omit: ["l000018"] });
});
