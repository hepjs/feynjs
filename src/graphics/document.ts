// Only trusted, local v1 schemas are interpreted. The authoring library is type-only.
import protocol from "../../contracts/render/v1/protocol.json" with { type: "json" };
import type { Message, Scene } from "../../scripts/render-contracts/schema.ts";
export type { Library, Theme, Job, Resources, Scene } from "../../scripts/render-contracts/schema.ts";

export type Failure = Extract<Message,{kind:"error"}>;
export type Source = string | Uint8Array | object;
export type Limits = typeof protocol.limits;
export const limits = protocol.limits;
export type Node = Scene["nodes"][number];
export type Contour = Node["contours"][number];
export type Curve = Pick<Contour,"start"|"segments">;
export type Point = Curve["start"];
export type Matrix = [number,number,number,number,number,number];
export type Location = { document:string; pointer:string; related?:string[] };
export const own = (obj:object, key:string) => Object.prototype.hasOwnProperty.call(obj,key);
export const child = (p:string, key:string|number) => p+"/"+(typeof key==="number"||!/[~\/]/.test(key)?
  key:key.replace(/~/g,"~0").replace(/\//g,"~1"));
export const here = (document:string, pointer="", related:string[]=[]): Location => ({ document,pointer,related });
export function fail(where:Location, code:Failure["code"], message:string): never {
  const pointer = where.pointer.length <= 4096 ? where.pointer : "";
  throw { schemaVersion:1, kind:"error", code, document:where.document, pointer,
    related:where.related ?? [], message:message.slice(0,4096) } satisfies Failure;
}
export function attempt<T>(work:()=>T): T|Failure {
  try { return work(); } catch (e) {
    if (e && typeof e === "object" && "kind" in e && e.kind === "error") return e as Failure;
    throw e;
  }
}
export const encode = (s:string) => new TextEncoder().encode(s);

// Parse member names before inserting them. A reviver would only see the last
// occurrence, and escaped names must compare equal to their literal spelling.
function parse(s:string, doc:string, maxDepth:number): unknown {
  let i=0;
  const whitespace = /[\t\r\n ]*/y;
  const token = /"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[Ee][+-]?\d+)?|null|true|false/y;
  function skip() { whitespace.lastIndex=i; whitespace.exec(s); i=whitespace.lastIndex; }
  const bad = (p:string):never => fail(here(doc,p),"INVALID_DOCUMENT","Invalid JSON at character "+i);
  function atom(p:string) {
    token.lastIndex=i;
    const text=token.exec(s)?.[0];
    if (!text) return bad(p);
    i=token.lastIndex;
    const v=JSON.parse(text);
    if (typeof v==="number" && !Number.isFinite(v)) bad(p);
    if (typeof v==="string" && /[\uD800-\uDFFF]/u.test(v)) bad(p);
    return v;
  }
  function value(p:string, depth:number):unknown {
    skip();
    const array=s[i]==="[";
    if (!array && s[i]!=="{") return atom(p);
    if (depth>=maxDepth) fail(here(doc,p),"LIMIT_EXCEEDED","JSON depth");
    const end=array?"]":"}";
    const list:unknown[]=[], obj:Record<string,unknown>=Object.create(null);
    i++; skip();
    if (s[i]!==end) for (;;) {
      if (array) list.push(value(child(p,list.length),depth+1));
      else {
        if (s[i]!=='"') bad(p);
        const k=atom(p), path=child(p,k);
        if (own(obj,k)) fail(here(doc,path),"INVALID_DOCUMENT","Duplicate member");
        skip();
        if (s[i++]!==":") bad(path);
        obj[k]=value(path,depth+1);
      }
      skip();
      if (s[i]!==",") break;
      i++; skip();
    }
    if (s[i++]!==end) bad(p);
    return array ? list : Object.fromEntries(Object.entries(obj));
  }
  const result=value("",0);
  skip();
  if (i!==s.length) bad("");
  return result;
}

function objectText(obj:object, doc:string, max:number, depth:number) {
  // The object API accepts JSON data, never getters, hooks, or class instances.
  let size=0;
  const seen=new Set<object>();
  function walk(v:unknown,p:string,d:number) {
    if (++size>max || d>depth) fail(here(doc,p),"LIMIT_EXCEEDED","Document budget");
    if (v===null || typeof v==="boolean" || typeof v==="number" && Number.isFinite(v)) return;
    if (typeof v==="string") {
      if (/[\uD800-\uDFFF]/u.test(v)) fail(here(doc,p),"INVALID_DOCUMENT","Unpaired surrogate");
      size+=v.length; return;
    }
    if (d>=depth) fail(here(doc,p),"LIMIT_EXCEEDED","JSON depth");
    if (typeof v!=="object" || seen.has(v) ||
        ![null,Array.prototype,Object.prototype].includes(Object.getPrototypeOf(v)))
      fail(here(doc,p),"INVALID_DOCUMENT","Expected acyclic JSON data");
    if ("toJSON" in v || (Array.isArray(v) && v.length>max-size))
      fail(here(doc,p),"INVALID_DOCUMENT","Unexpected custom serialization or oversized array");
    seen.add(v);
    const keys=Object.keys(v);
    // JSON.stringify reads every array index, including non-enumerable ones.
    if (Array.isArray(v)&&keys.length!==v.length)
      fail(here(doc,p),"INVALID_DOCUMENT","Expected dense array");
    let index=0;
    for (const k of keys) {
      if (Array.isArray(v)&&k!==String(index++)||/[\uD800-\uDFFF]/u.test(k))
        fail(here(doc,p),"INVALID_DOCUMENT","Invalid JSON member");
      size+=k.length;
      const field=Object.getOwnPropertyDescriptor(v,k)!;
      if (!("value" in field)) fail(here(doc,p),"INVALID_DOCUMENT","Unexpected accessor");
      walk(field.value,child(p,k),d+1);
    }
    seen.delete(v);
  }
  walk(obj,"",0);
  if (size>max) fail(here(doc),"LIMIT_EXCEEDED","Document size");
  return JSON.stringify(obj);
}

type Schema = { type?:string; $ref?:string; $defs?:Record<string,Schema>; const?:unknown; enum?:unknown[];
  anyOf?:Schema[]; oneOf?:Schema[]; minimum?:number; maximum?:number; exclusiveMinimum?:number;
  minItems?:number; maxItems?:number; prefixItems?:Schema[]; items?:Schema;
  pattern?:string; minLength?:number; maxLength?:number; properties?:Record<string,Schema>;
  required?:string[]; propertyNames?:Schema; additionalProperties?:Schema|boolean };
const patterns=new Map<string,RegExp>();
// A required literal tag makes distinct alternatives mutually exclusive.
// Untagged unions still need the full oneOf / anyOf check and diagnostics.
const variants=new WeakMap<Schema,Map<string,Schema>|null>();
function taggedVariant(schema:Schema,options:Schema[],value:object) {
  if (!variants.has(schema)) {
    const tags=new Map<string,Schema>();
    for (const option of options) {
      const tag=option.properties?.op?.const;
      if (option.type!=="object"||!option.required?.includes("op")||typeof tag!=="string"||tags.has(tag)) break;
      tags.set(tag,option);
    }
    variants.set(schema,tags.size===options.length?tags:null);
  }
  return variants.get(schema)?.get((value as {op:string}).op);
}
// The closed subset emitted by scripts/render-contracts/generate.ts. No codegen,
// remote refs, coercion, default filling or interpretation of a user schema.
function mismatch(root:Schema, data:unknown):string|undefined {
  function check(s:Schema,v:unknown,p:string,report=false):string|undefined {
    if (s.$ref) return check(root.$defs![s.$ref.slice(8)],v,p,report);
    if (s.const!==undefined && v!==s.const || s.enum && !s.enum.includes(v)) return p;
    const alternatives=s.anyOf ?? s.oneOf;
    if (alternatives) {
      const variant=v&&typeof v==="object"&&own(v,"op")?taggedVariant(s,alternatives,v):undefined;
      if (variant) return check(variant,v,p,report);
      let best=p, hits=0;
      for (const option of alternatives) {
        const issue=check(option,v,p,report);
        if (issue===undefined) { if (s.anyOf) return; hits++; }
        else if (issue.length>best.length) best=issue;
      }
      return hits===1 ? undefined : best;
    }
    if (s.type==="array") {
      if (!Array.isArray(v) || v.length<(s.minItems??0) || v.length>(s.maxItems??Infinity)) return p;
      for (let i=0;i<v.length;i++) {
        const err=check(s.prefixItems?.[i] ?? s.items!,v[i],report?child(p,i):p,report);
        if (err!==undefined) return err;
      }
    } else if (s.type==="object") {
      if (!v || typeof v!=="object" || Array.isArray(v)) return p;
      for (const key of s.required??[]) if (!own(v,key)) return child(p,key);
      for (const key in v) if (own(v,key)) {
        const item=(v as Record<string,unknown>)[key];
        const path=report?child(p,key):p, a=s.additionalProperties;
        if (s.propertyNames && check(s.propertyNames,key,path,report)!==undefined) return path;
        const prop=s.properties && own(s.properties,key) ? s.properties[key] : a;
        if (!prop || typeof prop!=="object") return path;
        const err=check(prop,item,path,report);
        if (err!==undefined) return err;
      }
    } else if (s.type==="string") {
      if (typeof v!=="string" || v.length<(s.minLength??0) || v.length>(s.maxLength??Infinity)) return p;
      if (s.pattern) {
        if (!patterns.has(s.pattern)) patterns.set(s.pattern,new RegExp(s.pattern,"u"));
        if (!patterns.get(s.pattern)!.test(v)) return p;
      }
    } else if (s.type==="number" || s.type==="integer") {
      if (typeof v!=="number" || !Number.isFinite(v) || s.type==="integer" && !Number.isSafeInteger(v) ||
          v<(s.minimum??-Infinity) || v>(s.maximum??Infinity) || v<=(s.exclusiveMinimum??-Infinity)) return p;
    } else if (s.type!=="boolean" || typeof v!=="boolean") return p;
  }
  // Construct JSON pointers only on the diagnostic pass.
  if (check(root,data,"")!==undefined) return check(root,data,"",true);
}

export function snapshot(input:Source, kind:string, cap=limits) {
  const max=kind==="scene"?cap.sceneBytes:cap.documentBytes;
  const limit=()=>fail(here(kind),"LIMIT_EXCEEDED","Document size");
  let text:string, bytes:Uint8Array;
  if (input instanceof Uint8Array) {
    if (input.length>max) return limit();
    bytes=new Uint8Array(input);
    try { text=new TextDecoder("utf-8",{fatal:true}).decode(bytes); }
    catch { return fail(here(kind),"INVALID_DOCUMENT","Invalid UTF-8"); }
  } else {
    text=typeof input==="string"?input:objectText(input,kind,max,cap.jsonDepth);
    if (text.length>max) return limit();
    bytes=encode(text);
    if (bytes.length>max) return limit();
  }
  // Objects passed the descriptor, Unicode and depth checks above. Their
  // locally encoded keys are unique. External text still needs duplicate
  // detection before inserting any key into the snapshot.
  const value=(typeof input==="string"||input instanceof Uint8Array?
    parse(text,kind,cap.jsonDepth):JSON.parse(text)) as {schemaVersion?:number;id?:string;kind?:string};
  return {value,bytes};
}

export function read<T>(input:Source, kind:string, schema:object, cap=limits, tagged=true) {
  const {value,bytes}=snapshot(input,kind,cap);
  const doc=typeof value?.id==="string" && /^[A-Za-z][\w.-]{0,95}$/.test(value.id)?value.id:kind;
  if (value?.schemaVersion!==undefined && value.schemaVersion!==1)
    fail(here(doc,"/schemaVersion"),"UNSUPPORTED_VERSION","Expected v1");
  if (tagged && value?.kind!==kind) fail(here(doc,"/kind"),"INVALID_DOCUMENT","Expected "+kind);
  if (cap.coordinate < limits.coordinate) {
    const checkPosition=(item:unknown,path:string) => {
      if (!item || typeof item!=="object") return;
      for (const [key,v] of Object.entries(item)) {
        const p=child(path,key);
        if ((key==="x" || key==="y" || key==="rx" || key==="ry" || key==="width" || key==="height")
            && typeof v==="number" && Math.abs(v)>cap.coordinate)
          fail(here(doc,p),"LIMIT_EXCEEDED","Coordinate budget");
        checkPosition(v,p);
      }
    };
    if (kind!=="theme") checkPosition(value,"");
  }
  validateShape(schema,value,kind,doc);
  return {value:value as T,bytes};
}
export function validateShape(schema:object,value:unknown,kind:string,doc:string) {
  const issue=mismatch(schema as Schema,value);
  if (issue!==undefined) fail(here(doc,issue),kind==="scene"?"INVALID_SCENE":"INVALID_DOCUMENT","Schema mismatch");
}
