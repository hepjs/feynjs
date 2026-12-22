// Authoring definitions only. Keep validators and fixtures out of browser entry points.
import { z } from "zod";
import { errors, limits, protocol } from "./protocol.ts";

const object = z.strictObject;
const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_.-]{0,95}$/);
const rid = z.string().regex(/^r[0-9]{6}$/);
const pid = z.string().regex(/^p[0-9]+$/);
const name = z.string().min(1).max(160);
const text = z.string().min(1).max(4096);
const number = z.number().min(-1e7).max(1e7);
const positive = z.number().positive().max(1e7);
const fraction = z.number().min(0).max(1);
const direction = z.union([z.literal(1), z.literal(-1)]);
const xy = object({ x: number, y: number });
const box = object({ x: number, y: number, width: positive, height: positive });
const matrix = z.tuple([number, number, number, number, number, number]);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const color = z.union([hex, object({ color: id })]);
const length = z.union([positive, object({ length: id })]);
const ink = object({ color, width: length });
const kind = z.enum(["point", "path", "region"]);
const header = <K extends string>(type: K) => ({
  schemaVersion: z.literal(1), kind: z.literal(type), id,
});

// Absolute Cartesian coordinates. A contour has one start, no implicit moves.
const segment = z.discriminatedUnion("op", [
  object({ op: z.literal("line"), to: xy }),
  object({ op: z.literal("quad"), control: xy, to: xy }),
  object({ op: z.literal("cubic"), c1: xy, c2: xy, to: xy }),
  object({ op: z.literal("arc"), rx: positive, ry: positive, angle: number,
    large: z.boolean(), ccw: z.boolean(), to: xy }),
]);
export const curve = { start: xy, segments: z.array(segment).min(1).max(65536) };
const contour = object({ ...curve, closed: z.boolean() });
const geometry = z.discriminatedUnion("kind", [
  object({ kind: z.literal("point"), at: xy }),
  object({ kind: z.literal("path"), ...curve }),
  object({ kind: z.literal("region"), ...curve }),
]);
const profile = z.discriminatedUnion("kind", [
  object({ kind: z.literal("solid") }),
  object({ kind: z.literal("dash"), on: length, off: length }),
  object({ kind: z.literal("dot"), pitch: length }),
  object({ kind: z.literal("wave"), amplitude: length, wavelength: length }),
  object({ kind: z.literal("coil"), radius: length, pitch: length, aspect: positive }),
]);
const clip = object(curve); // implicitly closed
const label = object({ format: z.enum(["plain", "math"]), value: text });
const part = { key: id, transform: matrix.optional(), opacity: fraction.optional(), clip: clip.optional() };
const operator = z.discriminatedUnion("op", [
  object({ ...part, op: z.literal("stroke"), profile, ink, offset: number.optional() }),
  object({ ...part, op: z.literal("fill"), color }),
  object({ ...part, op: z.literal("shape"), contour, paint: z.union([
    object({ fill: color, stroke: ink.optional() }), object({ stroke: ink }),
  ]) }),
  object({ ...part, op: z.literal("text"), content: z.union([object({ slot: z.literal("label") }), label]),
    size: length, color, align: z.enum(["start", "center", "end"]) }),
  object({ ...part, op: z.literal("use"), rid,
    repeat: object({ count: z.int().min(1).max(limits.repeat), step: matrix }).optional() }),
  object({ ...part, op: z.literal("place"), rid, at: fraction, normal: number.optional(),
    orient: z.enum(["fixed", "tangent", "reverse", "directed"]) }),
]);
const library = object({ ...header("library"), cards: z.array(object({
  rid, name, input: kind, parts: z.array(operator).min(1).max(128),
})).min(1).max(4096) });
const theme = object({ ...header("theme"), colors: z.record(id, hex), lengths: z.record(id, positive) });

// Optional adapter data. A job and scene never require a physics registry.
const selector = z.discriminatedUnion("by", [
  object({ by: z.literal("model"), model: id, uid: id }),
  object({ by: z.literal("uid"), uid: id }),
  object({ by: z.literal("properties"), all: z.array(object({
    pid, equals: z.union([z.int(), name]),
  })).min(1).max(64) }),
  object({ by: z.literal("default") }),
]);
const bindings = object({ ...header("bindings"), library: id,
  rules: z.array(object({ id, input: kind, view: id.optional(), match: selector,
    priority: z.int().min(0).max(999), rid })).max(16384),
});

const owner = { panel: id, owner: id };
const job = object({ ...header("job"), library: id, theme: id, unit: z.literal("pt"),
  frame: box, calls: z.array(object({ ...owner, id, rid, geometry,
    direction: direction.optional(), ink: hex.optional(), label: label.optional(), opacity: fraction.positive().optional(), z: z.int() })).min(1).max(65536),
});

// A flattened display list. No theme, library, layout or text measurement needed to replay.
const stroke = object({ color: hex, width: positive, cap: z.enum(["round", "butt", "square"]),
  join: z.enum(["round", "bevel", "miter"]) });
const paint = z.union([object({ fill: hex, stroke: stroke.optional() }), object({ stroke })]);
const scene = object({ ...header("scene"), job: id, unit: z.literal("pt"), frame: box,
  nodes: z.array(object({ ...owner, call: id, rid, part: z.string().max(4096)
    .regex(/^[A-Za-z][A-Za-z0-9_.-]{0,95}(?:\/(?:(?:[0-9]|[1-5][0-9]|6[0-3])\/)?[A-Za-z][A-Za-z0-9_.-]{0,95})*$/),
    bounds: box, clips: z.array(clip).max(limits.clips).optional(), contours: z.array(contour).min(1).max(65536), paint, opacity: fraction.positive(),
    text: object({ content: label, baseline: xy, size: positive }).optional(),
  })).max(limits.leaves),
});

export const schemas = { library, theme, bindings, job, scene };
export type Library = z.infer<typeof library>;
export type Bindings = z.infer<typeof bindings>;
export type Job = z.infer<typeof job>;
export type Theme = z.infer<typeof theme>;
export type Scene = z.infer<typeof scene>;
export function jsonSchema(key: keyof typeof schemas) {
  return { ...z.toJSONSchema(schemas[key], { target: "draft-2020-12", reused: "ref" }),
    $id: "urn:feynjs:render:1:" + key, title: "FeynJS Render Contracts v1 · " + key };
}

// Host messages are separate from the five portable document kinds.
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const resource = object({ id, sha256:digest });
const font = object({ font:resource, shaper:resource, api:z.literal(protocol.resources.shaper) });
const resources = object({ ...header("resources"), operators:z.literal(protocol.operators), library:resource,
  theme:resource, plain:font.optional(), math:font.optional(),
  limits: object(Object.fromEntries(Object.entries(limits).map(([key,max]) =>
    [key,z.int().positive().max(max).optional()]))).optional() });
const shapeRequest = object({ ...header("shapeRequest"), ...font.shape, unit:z.literal("pt"), content:label, size:positive });
const shapeResult = object({ ...header("shapeResult"), request:id, unit:z.literal("pt"),
  advance:number.nonnegative(), ascent:number.nonnegative(), descent:number.nonnegative(),
  glyphs:z.int().min(0).max(limits.glyphs), contours:z.array(contour).max(limits.glyphs) });
const failure = object({ kind:z.literal("error"), schemaVersion:z.literal(1), code:z.enum(errors),
  document:id, pointer:z.string().max(4096).regex(/^(?:\/(?:[^~\/]|~[01])*)*$/),
  related:z.array(z.string().min(1).max(4096)).max(4096), message:text });
export const boundary = z.discriminatedUnion("kind",[resources,shapeRequest,shapeResult,failure]);
export type Resources = z.infer<typeof resources>;
export type Message = z.infer<typeof boundary>;
export function interfaceSchema() {
  return { ...z.toJSONSchema(boundary,{target:"draft-2020-12",reused:"ref"}),
    $id:"urn:feynjs:render:1:interface", title:"FeynJS Render Contracts v1 · host messages" };
}
