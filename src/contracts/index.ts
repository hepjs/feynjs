import libraryParticles from "feynjs/contracts/particles" with { type: "json" };
import quantumNumbers from "feynjs/contracts/quantum-numbers" with { type: "json" };
import type { Diagram, Vertex } from "../model.ts";
import { renderDiagram } from "../render/render.ts";
import { contractSchema, type Catalog, type Example, type Particle, type Rule } from "./schema.ts";
import { evaluate, validateRule, validateValue, type Contribution } from "./rules.ts";
export { contractJSONSchema, modelCardJSONSchema } from "./schema.ts";
export type { Catalog } from "./schema.ts";

function index<T>(items: T[], key: (item: T) => string) {
  const map = new Map<string, T>();
  for (const item of items) {
    const id = key(item);
    if (map.has(id)) throw new Error(`Duplicate identifier: ${id}`);
    map.set(id, item);
  }
  return map;
}

function requireRef<T>(map: Map<string, T>, key: string, context: string): T {
  const item = map.get(key);
  if (!item) throw new Error(`${context}: unknown reference ${key}`);
  return item;
}

/** Parse the complete catalog once. The returned operations only see the selected model. */
export function loadContracts(input: unknown) {
  // A distributed model card references the built-in registry. Standalone
  // catalogs carry their own definitions, including historical particle UIDs.
  const isCard = input !== null && typeof input === "object" && "uid" in input;
  const catalog = contractSchema.parse(isCard ? {
    schemaVersion: 1, ...quantumNumbers, particles: libraryParticles, models: [input], examples: [],
  } : input);
  const { particles, properties, rules, models, examples } = catalog;
  index([...particles, ...models, ...examples], item => item.uid);
  index([...properties, ...rules], item => item.pid);
  const propertyIndex = index(properties, p => p.pid);
  const particleIndex = index(particles, p => p.uid);
  const ruleIndex = index(rules, r => r.pid);
  const exampleIndex = index(examples, e => e.uid);
  for (const rule of rules) validateRule(rule, propertyIndex.get(rule.property));
  for (const particle of particles) {
    for (const [pid, value] of Object.entries(particle.properties)) {
      validateValue(requireRef(propertyIndex, pid, particle.uid), value);
    }
    for (const uid of particle.constituents ?? []) requireRef(particleIndex, uid, particle.uid);
  }

  const scopes = new Map<string, ReturnType<typeof makeScope>>();
  for (const model of models) {
    const scope = makeScope(model, particleIndex, ruleIndex, exampleIndex);
    scopes.set(model.uid, scope);
  }
  function resolve(modelUid: string, exampleUid: string) {
    const scope = requireRef(scopes, modelUid, "model");
    return resolveExample(modelUid, requireRef(scope.examples, exampleUid, modelUid), scope);
  }
  function render(modelUid: string, exampleUid: string) {
    return draw(resolve(modelUid, exampleUid));
  }
  function vertex(modelUid: string, id: string, incomingSlots: number | number[] = 0) {
    const scope = requireRef(scopes, modelUid, "model");
    const interaction = requireRef(scope.interactions, id, modelUid);
    const slots = Array.isArray(incomingSlots) ? incomingSlots : [incomingSlots];
    const incomingSet = new Set(slots);
    if (!slots.length || slots.length === interaction.particles.length || slots.length !== incomingSet.size ||
        slots.some(i => !Number.isInteger(i) || i < 0 || i >= interaction.particles.length)) {
      throw new Error(`${id}: invalid incoming slots ${slots.join(",")}`);
    }
    const example: Example = { uid: id, title: `${modelUid} / ${id}`, vertices: [{ id: "v", role: "interaction" }], lines: [] };
    interaction.particles.forEach((uid, i) => {
      const incoming = incomingSet.has(i);
      const leg = `leg${i}`;
      example.vertices.push({ id: leg, role: incoming ? "in" : "out" });
      const field = scope.resolve(uid);
      example.lines.push({ from: incoming ? leg : "v", to: incoming ? "v" : leg,
        particle: incoming ? uid : field.antiparticle! });
    });
    return { ...resolveExample(modelUid, example, scope), interaction, source: scope.source, incomingSlots: slots };
  }
  // An API consumer can annotate its result without mutating the loaded catalog.
  return { inspect: (model: string, example: string) => structuredClone(resolve(model, example)), render,
    listVertices(modelUid: string) {
      const scope = requireRef(scopes, modelUid, "model");
      return [...scope.interactions.values()].map(v => ({
        id: v.id, fields: v.particles.map(uid => scope.resolve(uid).name),
      }));
    },
    inspectVertex: (model: string, id: string, incomingSlots: number | number[] = 0) => structuredClone(vertex(model, id, incomingSlots)),
    renderVertex: (model: string, id: string, incomingSlots: number | number[] = 0) => draw(vertex(model, id, incomingSlots)) };
}

// Sort a copy. UFO field order still indexes the color and Lorentz tensors.
const fieldKey = (fields: string[]) => [...fields].sort().join(",");

function makeScope(model: Catalog["models"][number], particles: Map<string, Particle>,
  rules: Map<string, Rule>, examples: Map<string, Example>) {
  const select = <T>(ids: string[], source: Map<string, T>) =>
    new Map([...index(ids, id => id).keys()].map(id => [id, requireRef(source, id, model.uid)]));
  const members = select(model.particles, particles);
  const names = new Map<string, Particle[]>();
  for (const p of members.values()) {
    names.set(p.name, [...(names.get(p.name) ?? []), p]);
    if (p.antiparticle && requireRef(members, p.antiparticle, p.uid).antiparticle !== p.uid) {
      throw new Error(`${p.uid}: antiparticle link must be reciprocal`);
    }
    for (const child of p.constituents ?? []) requireRef(members, child, p.uid);
  }
  function resolve(ref: string) {
    const exact = members.get(ref);
    if (exact) return exact;
    const matches = requireRef(names, ref, model.uid);
    if (matches.length !== 1) throw new Error(`${model.uid}: ambiguous ${ref}; use a particle UID`);
    return matches[0];
  }
  const interactions = index(model.interactions ?? [], item => item.id);
  const byFields = new Map<string, string[]>();
  for (const item of interactions.values()) {
    const key = fieldKey(item.particles);
    byFields.set(key, [...(byFields.get(key) ?? []), item.id]);
    for (const uid of item.particles) {
      if (!requireRef(members, uid, item.id).antiparticle) throw new Error(`${uid}: missing antiparticle link`);
    }
    const slots = new Set<string>();
    for (const [c, l] of item.couplings) {
      if (c >= item.color.length || l >= item.lorentz.length || slots.has(`${c},${l}`)) {
        throw new Error(`${item.id}: invalid or duplicate coupling slot (${c},${l})`);
      }
      slots.add(`${c},${l}`);
    }
  }
  return { resolve, interactions, byFields: model.interactions ? byFields : undefined, source: model.source, rules: [...select(model.rules, rules).values()], examples: select(model.examples, examples) };
}

function resolveExample(modelUid: string, example: Example, scope: ReturnType<typeof makeScope>) {
  const vertices = index(example.vertices, v => v.id);
  const incidence = new Map<string, Contribution[]>(example.vertices.map(v => [v.id, []]));
  const lines = example.lines.map(({ from, to, particle }) => {
    const definition = scope.resolve(particle);
    requireRef(incidence, from, example.uid).push({ particle: definition, sign: -1 });
    requireRef(incidence, to, example.uid).push({ particle: definition, sign: 1 });
    return { from, to, particle: definition };
  });
  const findings: ReturnType<typeof evaluate>[] = [];
  const matches: { vertex: string; interactions: string[] }[] = [];
  if (!example.vertices.some(v => v.role === "in")) throw new Error(`${example.uid}: expected an incoming leg`);
  for (const { id, role } of vertices.values()) {
    const terms = incidence.get(id)!;
    if (role === "interaction") {
      if (terms.length < 2) throw new Error(`${id}: expected at least two incident ends`);
      if (scope.byFields) {
        const fields = terms.map(t => t.sign === 1 ? t.particle.uid : t.particle.antiparticle);
        const candidates = fields.every((f): f is string => f !== undefined) && scope.byFields.get(fieldKey(fields));
        if (!candidates) throw new Error(`${modelUid} / ${id}: no registered interaction for ${fields.join(", ")}`);
        matches.push({ vertex: id, interactions: candidates });
      }
      for (const rule of scope.rules) findings.push(evaluate(rule, id, terms));
    } else if (terms.length !== 1 || terms[0].sign !== (role === "in" ? -1 : 1)) {
      throw new Error(`${id}: external leg must have one line in its physical direction`);
    }
  }

  const used = new Set<string>();
  const groups = (example.groups ?? []).map(({ particle, legs }) => {
    const definition = scope.resolve(particle);
    const ends = legs.map(id => requireRef(vertices, id, example.uid));
    const terms = ends.map(({ id, role }) => {
      if (role === "interaction" || role !== ends[0].role || used.has(id)) throw new Error(`Invalid grouped leg: ${id}`);
      used.add(id);
      return incidence.get(id)![0];
    });
    const sorted = (ids: string[]) => [...ids].sort().join(",");
    if (sorted(definition.constituents ?? []) !== sorted(terms.map(t => t.particle.uid))) {
      throw new Error(`${definition.uid}: legs do not match its constituents`);
    }
    // Compare one composite boundary with its resolved legs, once per group.
    for (const rule of scope.rules.filter(r => r.type === "additive-conservation")) {
      findings.push(evaluate(rule, `group:${legs.join(",")}`, [
        { particle: definition, sign: 1 }, ...terms.map(t => ({ particle: t.particle, sign: -1 as const })),
      ]));
    }
    return { particle: definition, legs };
  });
  return { schemaVersion: 1, modelUid, exampleUid: example.uid, title: example.title,
    vertices: example.vertices, lines, groups, findings, ...(scope.byFields ? { matches } : {}) };
}

function draw(result: ReturnType<typeof resolveExample>) {
  const vertices = new Map<string, Vertex>(result.vertices.map(({ id, role }) =>
    [id, { id, role: role === "interaction" ? undefined : role, shape: "none", x: 0, y: 0 }]));
  const diagram: Diagram = {
    vertices, directives: { title: result.title }, contract: result,
    hadrons: result.groups.map(g => ({ legs: g.legs, label: g.particle.label, shape: "brace" })),
    edges: result.lines.map(({ from, to, particle }) => {
      const a = vertices.get(from)!, b = vertices.get(to)!;
      for (const v of [a, b]) if (v.role) v.label = particle.label;
      return { from, to, styled: true, particle: particle.uid, label: a.role || b.role ? undefined : particle.label,
        style: { line: particle.line, arrow: particle.arrow } };
    }),
  };
  return renderDiagram(diagram, { model: true });
}
