import type { Library, Problem, Profile } from "../../scripts/layout-contracts/schema.ts";
import { evaluate, link } from "./link.ts";
type Flags = NonNullable<Profile["pipeline"][number]["require"]>[number];

function requireValid(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

function unique(keys: string[]) {
  requireValid(new Set(keys).size === keys.length, "duplicate ID");
}

export function plan(lib: Library, profile: Profile, input: Problem, linked=false) {
  requireValid(profile.library === lib.id && input.profile === profile.id, "resource mismatch");
  const ops = new Map(lib.operations.map(c => [c.lid, c]));
  link(lib,profile,input,linked);
  if (!linked) {
    const energy = new Set(lib.energy.map(c => c.lid));
    const hard = new Set(lib.hard.map(c => c.lid));
    unique([...lib.energy, ...lib.hard, ...lib.operations].map(c => c.lid));
    unique([...profile.energy, ...profile.hard, ...profile.pipeline.map(c => c.lid)]);
    const checkEnergy = (key: string) => requireValid(energy.has(key), "unknown energy " + key);
    profile.energy.forEach(checkEnergy);
    for (const k of profile.hard) requireValid(hard.has(k), "unknown hard rule " + k);
    for (const { action } of lib.operations) {
      if (action.op === "solve") action.omit.forEach(checkEnergy);
      if (action.op === "flip") {
        const { add, omit } = action.refine;
        unique([...add, ...omit]);
        [...add, ...omit].forEach(checkEnergy);
      }
    }
  }
  const vertices = new Set(input.vertices.map(v => v.id));
  unique([...input.vertices, ...input.edges, ...input.groups].map(v => v.id));
  const vertex = (key: string) => requireValid(vertices.has(key), "unknown vertex " + key);
  for (const e of input.edges) { vertex(e.from); vertex(e.to); }
  for (const g of input.groups) { unique(g.members); g.members.forEach(vertex); }
  const { grid, orient } = input.options;
  if (orient) {
    vertex(orient.from); vertex(orient.to);
    requireValid(orient.from !== orient.to, "coincident orientation IDs");
  }
  const flags = new Set<Flags>();
  if (input.groups.length) flags.add("grouped");
  if (!input.groups.length && (input.options.planeFirst ?? !!profile.params.planeFirst)) flags.add("planeFirst");
  if (input.vertices.some(v => v.fixed)) flags.add("pinned");
  if (input.vertices.some(v => v.order !== undefined)) flags.add("listed");
  if (input.edges.every(e => e.participation === "excluded")) flags.add("empty");
  if (input.edges.some(e => e.tags?.includes("object"))) flags.add("objects");
  if (grid) flags.add(grid.kind === "direction" ? "grid" : "snap");
  if (orient) flags.add("oriented");
  if (profile.params.alignFinalStates) flags.add("alignEnds");
  function enabled(step: Pick<Profile["pipeline"][number], "require" | "unless">) {
    requireValid(!step.require?.some(f => step.unless?.includes(f)), "contradictory guard");
    return !step.require?.some(f => !flags.has(f)) && !step.unless?.some(f => flags.has(f));
  }
  const params = { ...profile.params };
  const written = new Set<string>();
  for (const variant of profile.variants) if (enabled(variant)) {
    for (const [key, expr] of Object.entries(variant.set)) {
      requireValid(Object.prototype.hasOwnProperty.call(params, key) && !written.has(key), "invalid override " + key);
      params[key] = evaluate(expr, profile.params, {});
      requireValid(params[key] >= 0, "negative override");
      written.add(key);
    }
  }
  // Explicit request flags also govern the effective parameter snapshot.
  if (Object.prototype.hasOwnProperty.call(params,"planeFirst")) params.planeFirst = Number(flags.has("planeFirst"));
  const pipeline = profile.pipeline.map(step => {
    const op = ops.get(step.lid);
    requireValid(op, "unknown operation " + step.lid);
    return { step, op };
  });
  requireValid(pipeline.filter(({op:{action:a}}) => a.op==="permute" && a.replay).length <= 1,"replay limit");
  const steps = pipeline.filter(({ step }) => enabled(step)).map(({ op }) => op);
  requireValid(steps[0]?.action.op === "seed" && steps.filter(s => s.action.op === "seed").length === 1,
    "expected one initial placement");
  // A candidate replays only the strict prefix. No replay operation can call itself.
  const index = steps.findIndex(s => s.action.op === "permute" && s.action.replay);
  return { params, steps, replay: index < 0 ? [] : steps.slice(0,index) };
}
