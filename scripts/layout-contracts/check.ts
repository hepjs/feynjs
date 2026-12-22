// Reference checks for card authors. This module never moves a vertex.
import type { Library, Problem, Result } from "./schema.ts";

import { selector } from "./link.ts";
export { evaluate } from "./link.ts";
type Selector = Library["operations"][number]["select"];
type Edge = Problem["edges"][number];

function requireValid(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

function unique(keys: string[]) {
  requireValid(new Set(keys).size === keys.length, "duplicate ID");
}

export function matches(s: Selector, relation: Selector["relation"], tags: Set<string>, slots: Map<string, Edge>) {
  selector(s);
  return s.relation === relation && !s.all?.some(t => !tags.has(t)) && !s.none?.some(t => tags.has(t))
    && (s.where ?? []).every(({ slot, test }) => {
      const value = slots.get(slot);
      if (!value) return false;
      if ("tag" in test) return !!value.tags?.includes(test.tag) === test.present;
      if ("uid" in test) return value.uid === test.uid;
      return value.properties?.[test.pid] === test.equals;
    });
}

export function accepts(guards: Library["operations"][number]["accept"],
  before: Record<string, number>, after: Record<string, number>) {
  return guards.every(({ metric, test }) => {
    const a = before[metric], b = after[metric];
    requireValid(Number.isFinite(a) && Number.isFinite(b), "missing metric " + metric);
    return test === "decrease" ? b < a : test === "increase" ? b > a : b <= a;
  });
}

export { plan } from "../../src/topology/plan.ts";

export function checkResult(input: Problem, result: Result) {
  requireValid(input.id === result.problem && input.profile === result.profile && input.panel === result.panel,
    "result identity");
  if (result.status !== "ok") return;
  const same = (p: { x: number; y: number } | undefined, q: { x: number; y: number }) =>
    p && p.x === q.x && p.y === q.y;
  const points = new Map(result.points.map(p => [p.id, p.at]));
  const routes = new Map(result.routes.map(r => [r.id, r.geometry]));
  unique(result.points.map(p => p.id));
  unique(result.routes.map(r => r.id));
  requireValid(points.size === input.vertices.length, "vertex count");
  for (const v of input.vertices) {
    requireValid(points.has(v.id), "missing vertex " + v.id);
    if (v.fixed) requireValid(same(points.get(v.id), v.fixed), "moved pin " + v.id);
  }
  const visible = input.edges.filter(e => e.participation === "visible");
  requireValid(routes.size === visible.length, "route count");
  for (const edge of visible) {
    const route = routes.get(edge.id);
    requireValid(route && same(points.get(edge.from), route.start) &&
      same(points.get(edge.to), route.segments[route.segments.length - 1].to), "detached route " + edge.id);
  }
}
