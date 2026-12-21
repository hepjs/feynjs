import catalogSchema from "../../contracts/schema.json" with { type:"json" };
import { read, type Source, type Failure } from "../graphics/document.ts";
import type { Catalog } from "../contracts/schema.ts";
import { catalogOf } from "../contracts/catalog.ts";
import { validateValue } from "../contracts/rules.ts";
import type { Property } from "../contracts/schema.ts";

export class SemanticError extends Error {
  code: string;
  details: unknown;
  constructor(code: string, message: string, details?: unknown) {
    super(message);
    this.code = code;
    this.details = details;
  }
}
export function requireValid(condition: unknown, message: string, code = "INVALID_INPUT"): asserts condition {
  if (!condition) throw new SemanticError(code, message);
}
// Use only schemas bundled at build time. As in the graphics entry, duplicate JSON
// keys and accessors are rejected before interpreting field values.
export function documentOf<T>(input:unknown, kind:string, schema:object):T {
  try { return read<T>(input as Source,kind,schema,undefined,kind!=="catalog").value; }
  catch (err) {
    const failure=err as Failure;
    if (failure?.kind!=="error") throw err;
    const code=kind==="bindings" && failure.code==="INVALID_DOCUMENT" ? "INVALID_SELECTOR" : failure.code;
    throw new SemanticError(code,kind+failure.pointer+": "+failure.message,failure);
  }
}
export function normalize(def: Property | undefined, value: string | number) {
  requireValid(def, "Unregistered property", "INVALID_SELECTOR");
  try { validateValue(def, value); }
  catch { throw new SemanticError("INVALID_SELECTOR", "Invalid value for " + def.pid); }
  if (def.type === "category" || def.type === "parity") return value;
  const [n, d = 1n] = String(value).split("/").map(BigInt);
  let a = n < 0n ? -n : n, b = d;
  while (b) [a,b] = [b,a%b];
  if (a !== d) return String(n/a) + "/" + String(d/a);
  requireValid(Number.isSafeInteger(Number(n/d)), "Unsafe integer for " + def.pid, "INVALID_SELECTOR");
  return Number(n/d);
}

// Only explicitly supplied definitions are in scope, including for distributed model cards.
export function registry(input: unknown) {
  const book = catalogOf(documentOf<Catalog>(input,"catalog",catalogSchema));
  for (const model of book.catalog.models) if (model.source!==undefined) {
    try { new URL(model.source); } catch { throw new SemanticError("INVALID_INPUT","Invalid model source"); }
  }
  const members = new Map(book.catalog.models.map(m => [m.uid, new Set(m.particles)]));
  for (const p of book.catalog.particles) for (const [pid,v] of Object.entries(p.properties))
    p.properties[pid] = normalize(book.propertyIndex.get(pid), v);
  function member(model: string, uid: string) {
    requireValid(members.get(model)?.has(uid), model + ": not a member " + uid, "INVALID_SELECTOR");
    return book.particleIndex.get(uid)!;
  }
  function scope(model: string) {
    const s = book.scopes.get(model);
    requireValid(s, "Unknown model " + model, "INVALID_SELECTOR");
    return s;
  }
  return { ...book, member, scope };
}
export type Registry = ReturnType<typeof registry>;
