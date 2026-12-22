import assert from "node:assert/strict";
import type { Job, Library, Theme, Scene, Resources } from "./schema.ts";
import { limits } from "./protocol.ts";

type Curve = Pick<Scene["nodes"][number]["contours"][number], "start" | "segments">;
function checkCurve(c: Curve) {
  let from = c.start, defined = false;
  for (const seg of c.segments) {
    const different = (p: typeof from) => p.x !== from.x || p.y !== from.y;
    if (seg.op === "arc") assert.ok(different(seg.to),"coincident arc endpoints");
    defined ||= different(seg.to) || (seg.op === "quad" && different(seg.control))
      || (seg.op === "cubic" && (different(seg.c1) || different(seg.c2)));
    from = seg.to;
  }
  assert.ok(defined,"degenerate path");
}

// Small conformance oracle for the design fixtures, not a production renderer.
export function checkLibrary(lib: Library, palette: Theme) {
  const cards = new Map(lib.cards.map(c => [c.rid, c]));
  assert.equal(cards.size, lib.cards.length, "duplicate RID");
  type Stats = { count: number; depth: number; label: boolean; direction: boolean };
  const done = new Map<string, Stats>();
  const stack = new Set<string>();
  function tokens(value: unknown) {
    if (!value || typeof value !== "object") return;
    const keys = Object.keys(value);
    if (keys.length === 1 && "color" in value && typeof value.color === "string")
      assert.ok(Object.prototype.hasOwnProperty.call(palette.colors, value.color), "unknown color");
    if (keys.length === 1 && "length" in value && typeof value.length === "string")
      assert.ok(Object.prototype.hasOwnProperty.call(palette.lengths, value.length), "unknown length");
    Object.values(value).forEach(tokens);
  }
  function visit(rid: string, input: string): Stats {
    const card = cards.get(rid);
    assert.ok(card, "unknown RID");
    assert.equal(card.input, input, "input mismatch");
    assert.ok(!stack.has(rid), "cyclic RID");
    const known = done.get(rid);
    if (known) return known;
    stack.add(rid);
    assert.ok(stack.size <= limits.depth, "depth limit");
    const stats = { count: 0, depth: 1, label: false, direction: false };
    assert.equal(new Set(card.parts.map(p => p.key)).size, card.parts.length, "duplicate part");
    for (const p of card.parts) {
      tokens(p);
      for (const m of [p.transform, p.op === "use" ? p.repeat?.step : undefined])
        if (m) assert.ok(m[0]*m[3] !== m[1]*m[2], "singular transform");
      if (p.clip) checkCurve(p.clip);
      if (p.op === "shape") checkCurve(p.contour);
      if (p.op === "stroke") assert.notEqual(input, "point");
      if (p.op === "fill") assert.equal(input, "region");
      if (p.op === "shape" || p.op === "text") assert.equal(input, "point");
      if (p.op === "place") assert.equal(input, "path");
      if (p.op === "place" || p.op === "use") {
        const sub = visit(p.rid, p.op === "place" ? "point" : input);
        stats.count += sub.count * (p.op === "use" ? p.repeat?.count ?? 1 : 1);
        stats.depth = Math.max(stats.depth, 1 + sub.depth);
        stats.label ||= sub.label;
        stats.direction ||= sub.direction || (p.op === "place" && p.orient === "directed");
      } else {
        stats.count++;
        stats.label ||= p.op === "text" && "slot" in p.content;
      }
      assert.ok(stats.depth <= limits.depth && stats.count <= limits.leaves, "expansion limit");
    }
    stack.delete(rid);
    done.set(rid, stats);
    return stats;
  }
  for (const c of lib.cards) visit(c.rid, c.input);
  return visit;
}

export function checkJob(input: Job, lib: Library, palette: Theme) {
  assert.equal(input.library, lib.id);
  assert.equal(input.theme, palette.id);
  const visit = checkLibrary(lib, palette);
  const keys = new Set<string>();
  let count = 0;
  for (const call of input.calls) {
    const key = call.panel + "/" + call.id;
    assert.ok(!keys.has(key), "duplicate call");
    keys.add(key);
    const stats = visit(call.rid, call.geometry.kind);
    if (call.geometry.kind !== "point") checkCurve(call.geometry);
    if (stats.direction) assert.ok(call.direction, "missing direction");
    if (stats.label) assert.ok(call.label, "missing label");
    count += stats.count;
  }
  assert.ok(count <= limits.leaves, "expansion limit");
}

// Validate a resolved host declaration. Byte verification belongs to the loader.
export function checkResources(job: Job, r: Resources, formats: Iterable<"plain"|"math">) {
  assert.ok(job.library === r.library.id && job.theme === r.theme.id,"RESOURCE_MISMATCH");
  for (const [key,max] of Object.entries(r.limits ?? {}))
    assert.ok(max !== undefined && max <= limits[key as keyof typeof limits],"LIMIT_EXCEEDED");
  for (const format of formats) assert.ok(r[format],"MISSING_FONT");
}

// Editor conformance consumer. A Scene is sufficient for a candidate selection
// and an addressable part list. Bounds are conservative, not exact path hits.
export function inspect(scene: Scene) {
  const parts = new Map<string,Scene["nodes"][number]>();
  let count = 0;
  for (const n of scene.nodes) {
    const key = [n.panel,n.call,n.part].join("/");
    assert.ok(!parts.has(key),"duplicate scene key");
    parts.set(key,n);
    const path = n.part.split("/");
    assert.ok(!/^\d+$/.test(path[path.length-1]),"missing leaf");
    assert.ok(path.filter(s => !/^\d+$/.test(s)).length <= limits.depth,"depth limit");
    for (const c of [...n.clips ?? [], ...n.contours]) {
      checkCurve(c);
      count += c.segments.length;
      assert.ok(count <= limits.segments,"segment limit");
    }
  }
  function candidates(x:number,y:number) {
    return [...parts.values()].reverse().filter(({bounds:b}) =>
      x >= b.x && x <= b.x+b.width && y >= b.y && y <= b.y+b.height)
      .map(n => [n.panel,n.owner,n.call,n.part]);
  }
  return { parts, candidates };
}

// Analytic reference for the placement convention on a polyline. RC-05
// supplies general integration, subdivision and tangent selection on curves.
export function anchor(points: Curve["start"][], at:number, normal:number, direction:1|-1) {
  assert.ok(at >= 0 && at <= 1 && Number.isFinite(normal),"invalid position");
  const lines = points.slice(1).map((to,i) => {
    const from = points[i], dx = to.x-from.x, dy = to.y-from.y;
    return { from, dx, dy, length:Math.hypot(dx,dy) };
  }).filter(l => l.length > 0);
  let s = at * lines.reduce((n,l) => n+l.length,0);
  for (const [i,l] of lines.entries()) {
    if (s < l.length || i === lines.length-1) {
      const x = l.dx/l.length, y = l.dy/l.length;
      return { at:{ x:l.from.x + x*s-y*normal, y:l.from.y+y*s+x*normal },
        tangent:{x:x*direction || 0, y:y*direction || 0} };
    }
    s -= l.length;
  }
  throw Error("degenerate path");
}

export function waveform(length:number, requested:number, at:number, amplitude:number, aspect?:number) {
  assert.ok(length>0 && requested>0 && at>=0 && at<=1 && amplitude>0 && (aspect===undefined || aspect>0));
  const cycles = Math.max(1,Math.floor(length/requested+0.5));
  const phase = 2*Math.PI*cycles*at;
  if (at===0 || at===1) return {cycles,along:0,normal:0};
  return aspect === undefined ? {cycles,along:0,normal:amplitude*Math.sin(phase)}
    : {cycles,along:aspect*amplitude*(1-Math.cos(phase)),normal:amplitude*Math.sin(phase)};
}
