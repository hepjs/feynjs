import type { Diagram, Vertex } from "../model.ts";
import { renderDiagram } from "../render/render.ts";
import { contractSchema, type Catalog, type Example, type Particle, type Rule } from "./schema.ts";
import { evaluate, validateRule, validateValue, type Contribution } from "./rules.ts";
export { contractJSONSchema } from "./schema.ts";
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
  const catalog = contractSchema.parse(input);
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
  // An API consumer can annotate its result without mutating the loaded catalog.
  return { inspect: (model: string, example: string) => structuredClone(resolve(model, example)), render };
}

function makeScope(model: Catalog["models"][number], particles: Map<string, Particle>,
  rules: Map<string, Rule>, examples: Map<string, Example>) {
  const select = <T>(ids: string[], source: Map<string, T>) =>
    new Map([...index(ids, id => id).keys()].map(id => [id, requireRef(source, id, model.uid)]));
  const members = select(model.particles, particles);
  const names = new Map<string, Particle[]>();
  for (const p of members.values()) {
    names.set(p.name, [...(names.get(p.name) ?? []), p]);
    for (const child of p.constituents ?? []) requireRef(members, child, p.uid);
  }
  function resolve(ref: string) {
    const exact = members.get(ref);
    if (exact) return exact;
    const matches = requireRef(names, ref, model.uid);
    if (matches.length !== 1) throw new Error(`${model.uid}: ambiguous ${ref}; use a particle UID`);
    return matches[0];
  }
  return { resolve, rules: [...select(model.rules, rules).values()], examples: select(model.examples, examples) };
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
  if (!example.vertices.some(v => v.role === "in")) throw new Error(`${example.uid}: expected an incoming leg`);
  for (const { id, role } of vertices.values()) {
    const terms = incidence.get(id)!;
    if (role === "interaction") {
      if (terms.length < 2) throw new Error(`${id}: expected at least two incident ends`);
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
    vertices: example.vertices, lines, groups, findings };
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
