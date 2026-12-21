import bindingsSchema from "../../contracts/render/v1/bindings.schema.json" with { type:"json" };
import librarySchema from "../../contracts/render/v1/library.schema.json" with { type:"json" };
import type { Library, Bindings } from "../../scripts/render-contracts/schema.ts";
import { documentOf, normalize, requireValid, SemanticError, type Registry } from "./registry.ts";

type Rule = Bindings["rules"][number];
type Query = { input: Rule["input"]; model?: string; uid?: string; view?: string; rid?: string };
const levels = { model: 3, uid: 2, properties: 1, default: 0 };
type Candidate = { id: string; rid: string; by: keyof typeof levels; rank: number[] };

export function mapper(book: Registry | undefined, bindings: unknown, library: unknown) {
  const { rules, library: expected } = documentOf<Bindings>(bindings,"bindings",bindingsSchema);
  const lib = documentOf<Library>(library,"library",librarySchema);
  requireValid(lib.id === expected, "Bindings library mismatch", "RESOURCE_MISMATCH");
  const cards = new Map(lib.cards.map(c => [c.rid, c.input]));
  requireValid(cards.size === lib.cards.length, "Duplicate RID", "DUPLICATE_ID");
  function signature(rid: string, input: string) {
    requireValid(cards.has(rid), "Unknown RID " + rid, "MISSING_REF");
    requireValid(cards.get(rid) === input, "Wrong input for " + rid, "INPUT_MISMATCH");
  }
  const check = (ok: unknown, msg: string) => requireValid(ok, msg, "INVALID_SELECTOR");
  check(new Set(rules.map(r => r.id)).size === rules.length, "Duplicate rule ID");
  rules.sort((a,b) => a.id < b.id ? -1 : 1);
  for (const { match:m, rid, input } of rules) {
    signature(rid, input);
    if ("uid" in m) check(book?.particleIndex.has(m.uid), "Unknown UID " + m.uid);
    if (m.by === "model") book!.member(m.model, m.uid);
    if (m.by === "properties") {
      check(new Set(m.all.map(t => t.pid)).size === m.all.length, "Repeated PID");
      for (const t of m.all) t.equals = normalize(book?.propertyIndex.get(t.pid), t.equals);
    }
  }
  return function select({ model, uid, input, view, rid }: Query) {
    if (model !== undefined) {
      check(book?.scopes.has(model), "Unknown model " + model);
    }
    if (uid !== undefined) check(model !== undefined && book, "UID needs a model");
    const p = uid === undefined ? undefined : book!.member(model!,uid);
    const candidates: Candidate[] = [], missing = new Set<string>();
    if (rid !== undefined) {
      signature(rid,input);
      return { rid, rule: null, reason: "explicit", candidates, missing: [] as string[], fallback: false };
    }
    for (const r of rules) {
      if (r.input !== input || (r.view !== undefined && r.view !== view)) continue;
      const m = r.match;
      if (m.by === "model" && m.model !== model) continue;
      if ("uid" in m && m.uid !== uid) continue;
      if (m.by === "properties") {
        for (const t of m.all) if (p?.properties[t.pid] === undefined) missing.add(t.pid);
        if (!m.all.every(t => p?.properties[t.pid] === t.equals)) continue;
      }
      candidates.push({ id:r.id, rid:r.rid, by:m.by, rank:[levels[m.by], Number(r.view !== undefined), r.priority] });
    }
    candidates.sort((a,b) => b.rank[0]-a.rank[0] || b.rank[1]-a.rank[1] || b.rank[2]-a.rank[2]);
    const best = candidates[0], diagnostics = { candidates, missing:[...missing].sort() };
    if (!best) throw new SemanticError("MISSING_BINDING", "No matching rule", diagnostics);
    const tied = candidates.filter(c => c.rank.every((n,i) => n === best.rank[i])).map(c => c.id);
    if (tied.length > 1) throw new SemanticError("AMBIGUOUS_BINDING", tied.join(", "), { ...diagnostics, tied });
    return { rid:best.rid, rule:best.id, reason:best.by, fallback:best.by === "default", ...diagnostics };
  };
}
