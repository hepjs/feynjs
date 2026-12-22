import { z } from "zod";

const uid = z.string().regex(/^[A-Za-z][A-Za-z0-9._-]*$/);
const pid = z.string().regex(/^p[0-9]+$/);
const name = z.string().min(1);
const value = z.union([z.int(), z.string().min(1)]);
const property = z.strictObject({
  pid, name, type: z.enum(["rational", "angular-momentum", "parity", "category"]),
});
const rule = z.strictObject({
  pid, name, type: z.enum(["additive-conservation", "multiplicative-conservation", "su2-coupling"]),
  property: pid,
});
const particle = z.strictObject({
  uid, name, label: name,
  properties: z.record(pid, value),
  line: z.enum(["plain", "triple", "wave", "coil", "dash", "dot"]),
  arrow: z.union([z.literal(-1), z.literal(0), z.literal(1)]),
  antiparticle: uid.optional(),
  constituents: z.array(uid).min(2).optional(),
});
const interaction = z.strictObject({
  id: uid, particles: z.array(uid).min(2), color: z.array(name).min(1), lorentz: z.array(name).min(1),
  // UFO coupling keys index the ordered color and Lorentz bases.
  couplings: z.array(z.tuple([z.int().nonnegative(), z.int().nonnegative(), name])).min(1),
});
const model = z.strictObject({
  source: z.url().optional(), interactions: z.array(interaction).optional(),
  uid, particles: z.array(uid).min(1), rules: z.array(pid), examples: z.array(uid),
});
const example = z.strictObject({
  uid, title: name,
  vertices: z.array(z.strictObject({ id: uid, role: z.enum(["in", "out", "interaction"]) })).min(2),
  lines: z.array(z.strictObject({ from: uid, to: uid, particle: name })).min(1),
  groups: z.array(z.strictObject({ particle: name, legs: z.array(uid).min(2) })).optional(),
});

export const contractSchema = z.strictObject({
  schemaVersion: z.literal(1),
  properties: z.array(property), rules: z.array(rule), particles: z.array(particle),
  models: z.array(model).min(1), examples: z.array(example),
});
export const modelCardJSONSchema = () => z.toJSONSchema(model);
export const contractJSONSchema = () => z.toJSONSchema(contractSchema);
export type Catalog = z.infer<typeof contractSchema>;
export type Property = Catalog["properties"][number];
export type Particle = Catalog["particles"][number];
export type Rule = Catalog["rules"][number];
export type Example = Catalog["examples"][number];
