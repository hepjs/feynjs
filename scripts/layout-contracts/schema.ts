// Authoring only. A path returned by layout has the same geometry as a Render Job.
import { z } from "zod";
import { tags } from "./protocol.ts";
import { curve } from "../render-contracts/schema.ts";

const obj = z.strictObject;
const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_.-]{0,95}$/);
const lid = z.string().regex(/^l[0-9]{6}$/);
const pid = z.string().regex(/^p[0-9]+$/);
const value = z.number().min(-1e7).max(1e7);
const size = value.nonnegative();
const positive = value.positive();
const count = z.int().min(1).max(1000000);
const xy = obj({ x: value, y: value });
const axis = z.enum(["x", "y"]);
const ids = z.array(id).max(4096);
const lids = z.array(lid).max(4096);
const header = <K extends string>(kind: K) => ({ schemaVersion: z.literal(1), kind: z.literal(kind), id });
const scalar = z.union([z.int(), z.string().min(1).max(160)]);
const select = obj({
  relation: z.enum(["graph", "vertex", "edge", "fork", "branchPair", "edgePair", "geometry", "fan", "neighbours",
    "obstaclePair", "chain", "spine", "cycle", "group", "pair", "layer", "scatter"]),
  all: ids.optional(), none: ids.optional(),
  where: z.array(obj({ slot: id, test: z.union([
    obj({ uid: id }), obj({ pid, equals: scalar }), obj({ tag: id, present: z.boolean() }),
  ]) })).min(1).max(32).optional(),
});

// Finite postfix arithmetic over constants, profile parameters and local scalar facts.
// No strings are interpreted as JavaScript. Arity, units and variable scope are link checks.
export const token = z.union([value, z.string().regex(/^[$@][A-Za-z][A-Za-z0-9_.-]{0,95}$/),
  z.enum(["+", "-", "*", "/", "min", "max", "pow", "abs", "sinDeg", "cosDeg", "tanDeg", "deg", "lu", "choose"])]);
const expr = z.array(token).min(1).max(128);
const measurement = z.enum(["distance", "deltaX", "deltaY", "angle", "bearing", "cosine", "sine",
    "angleGap", "alignment","deflection","reflectedTurn","orientedBearing", "fanSine","orderedAngles","lengthSpread","angularPitch","meanBearing", "polygonAngle","axisError","nearestVertical","arcError","apexGap", "spacingError","orderedGap","meanGap","envelopeGap","envelopePair","endAlong","endAcross","signedOffset","apexError","outerError","centreGap","meanOffset","radialGap","nearestEnvelope", "circularGaps", "lengthDiff", "clearance", "reflection", "parallelGap", "tangentError",
    "centroidOffset", "radiusError", "closing", "turn", "directionError", "cosineSum"]);
const slots = z.array(id).min(1).max(16);
const term = obj({
  select, measure: z.union([measurement, obj({
    samples: z.array(obj({ id, measure: measurement, slots })).min(1).max(32), combine: expr,
  })]),
  slots, active: z.array(id).min(1).max(16).optional(),
  loss: z.enum(["chord","square", "floor", "ceiling", "absoluteCeiling", "saturate", "linear"]),
  weight: expr, target: expr,
});
const energy = obj({ lid, family: id, terms: z.array(term).min(1).max(256) });
const hard = obj({ lid, select, constraint: z.discriminatedUnion("op", [
  obj({ op: z.literal("pin") }),
  obj({ op: z.literal("tie"), axis, start: z.enum(["mean", "max", "min"]) }),
]) });
const metric = z.enum(["faults", "crossings", "inversions", "inside", "boxError", "gap", "energy"]);
const guard = obj({ metric, test: z.enum(["decrease", "nonIncrease", "increase"]) });
const refine = obj({ add: lids, omit: lids });
const operation = obj({
  lid, select, accept: z.array(guard).max(8),
  action: z.discriminatedUnion("op", [
    obj({ op: z.literal("seed"), method: z.enum(["layered", "given", "row"]), untangle: z.boolean() }),
    obj({ op: z.literal("solve"), scope: z.enum(["all", "prefix"]), omit: lids }),
    obj({ op: z.literal("restart"), straighten: z.boolean().optional(), maxVertices: count, lifts: z.array(value).min(1).max(8), threshold: size }),
    obj({ op: z.literal("regularize"), sides: z.int().min(3).max(128), thresholdDeg: size }),
    obj({ op: z.literal("flip"), axis: z.enum(["incoming", "bisector"]), carry: z.enum(["translate", "reflect"]),
      goal: z.enum(["inversions", "inside"]), refine, slope: size, deadBand: size }),
    obj({ op: z.literal("mirror"), candidates: z.array(z.enum(["average", "upper", "lower"])).min(1).max(3), gap: expr }),
    obj({ op: z.literal("separate"), gap: size.positive(), attempts: z.int().min(1).max(128) }),
    obj({ op: z.literal("squarePair") }),
    obj({ op: z.literal("alignEnds"), mode: z.enum(["tree", "stretch"]),
      maxStretch: expr, steepest: expr, level: expr, gap: expr }),
    obj({ op: z.literal("permute"), side: z.enum(["incoming", "outgoing"]), replay: z.boolean() }),
    obj({ op: z.literal("route"), mode: z.enum(["circumcircle", "semicircle", "parallel", "self", "hidden"]) }),
    obj({ op: z.literal("snap"), grid: z.enum(["direction", "engineering"]) }),
    obj({ op: z.literal("extend"), factor: positive }),
    obj({ op: z.literal("orient") }),
  ]),
});
const library = obj({ ...header("library"), energy: z.array(energy).max(4096),
  hard: z.array(hard).max(4096), operations: z.array(operation).max(4096) });

const solver = obj({ method: z.literal("projectedBB"), iterations: count,
  tolerance: positive, difference: positive, initialStep: positive, backtracks: count,
  retryNudge: size, curvatureFloor: positive });
const flags = z.enum(["planeFirst", "alignEnds", "grouped", "pinned", "listed", "empty",
  "grid", "snap", "oriented", "objects"]);
const step = obj({ lid, require: z.array(flags).max(10).optional(), unless: z.array(flags).max(10).optional() });
const params = z.record(id, size);
const profile = obj({ ...header("profile"), library: id, params,
  parameterUnits: z.record(id, z.enum(["bool","scalar","deg","lu"])).optional(),
  solver, energy: lids, hard: lids, pipeline: z.array(step).min(1).max(128),
  variants: z.array(obj({ require: z.array(flags).min(1), unless: z.array(flags), set: z.record(id, expr) })).max(32),
  diagnostics: obj({ neutral: z.record(id, params), minShift: size, limit: count }),
  faults: obj({ stub: size, separation: size, order: size, inverseTolerance: size,
    boxDegrees: size, boxAspect: size, triangleDegrees: size, gapSpread: size }),
  limits: obj({ terms: count, solves: count, candidates: count, totalIterations: count }),
});

const facts = (kind: keyof typeof tags) => ({
  uid: id.optional(), properties: z.record(pid, scalar).optional(), tags: z.array(z.enum(tags[kind])).max(tags[kind].length).optional(),
});
const vertex = obj({ id, ...facts("vertex"), role: z.enum(["in", "out", "internal"]),
  rank: z.int().nonnegative().optional(), order: z.int().nonnegative().optional(),
  mark: size.optional(), initial: xy.optional(), fixed: xy.optional(), radius: size.optional(), labelRadius: size.optional() });
const edge = obj({ id, from: id, to: id, ...facts("edge"), participation: z.enum(["visible", "guide", "excluded"]),
  appearance: id.optional(), pairKey: id.optional(), stretch: positive.optional(), bend: value.optional(),
  angles: obj({out:value.optional(), in:value.optional(), looseness:size.optional()}).optional(),
  loopReach: positive.optional(), labelRadius: size.optional(),
  labelSide: z.enum(["left", "right"]).optional(), halfWidth: size.optional() });
const problem = obj({ ...header("problem"), profile: id, panel: id, unit: z.literal("pt"),
  pitch: positive, model: id.optional(), vertices: z.array(vertex).min(1).max(4096),
  edges: z.array(edge).max(16384), groups: z.array(obj({ id, ...facts("group"), members: ids.min(2),
    pad: size, minRadius: size })).max(4096),
  options: obj({ planeFirst: z.boolean().optional(), why: z.boolean().optional(),
    grid: z.discriminatedUnion("kind", [
      obj({ kind: z.literal("direction"), degrees: z.union([z.literal(22.5), z.literal(45), z.literal(60)]),
        forks: z.enum(["corner", "diagonal"]) }),
      obj({ kind: z.literal("engineering"), cells: z.union([z.literal(5), z.literal(10), z.literal(20)]) }),
    ]).optional(),
    orient: obj({ from: id, to: id, axis, mirror: z.boolean() }).optional(),
  }) });
const trace = obj({ lid, attempt: count, status: z.enum(["accepted", "rejected", "skipped"]),
  reason: id, before: z.partialRecord(metric, value), after: z.partialRecord(metric, value),
  moved: ids, iterations: z.int().nonnegative() });
const identity = { ...header("result"), problem: id, profile: id, panel: id, unit: z.literal("pt"),
  trace: z.array(trace).max(65536) };
const result = z.discriminatedUnion("status", [
  obj({ ...identity, status: z.literal("ok"),
    points: z.array(obj({ id, at: xy })).min(1).max(4096),
    routes: z.array(obj({ id, geometry: obj({ kind: z.literal("path"), ...curve }) })).max(16384),
    why: z.array(obj({ edge: id, family: id, shift: size })).max(65536) }),
  obj({ ...identity, status: z.literal("error"), code: z.enum(["INVALID_INPUT", "UNKNOWN_REFERENCE",
    "PIN_CONFLICT", "INFEASIBLE", "LIMIT_EXCEEDED", "NUMERIC_ERROR", "UNSUPPORTED"]),
    pointer: z.string().max(2048).regex(/^(?:\/(?:[^~\/]|~[01])*)*$/), related: ids, message: z.string().min(1).max(2048) }),
]);

export const schemas = { library, profile, problem, result };
export type Library = z.infer<typeof library>;
export type Profile = z.infer<typeof profile>;
export type Problem = z.infer<typeof problem>;
export type Result = z.infer<typeof result>;
export function jsonSchema(key: keyof typeof schemas) {
  return { ...z.toJSONSchema(schemas[key], { target: "draft-2020-12", reused: "ref" }),
    $id: "urn:feynjs:layout:1:" + key, title: "FeynJS Layout Contracts v1 · " + key };
}
