import librarySchema from "../../contracts/render/v1/library.schema.json" with { type:"json" };
import themeSchema from "../../contracts/render/v1/theme.schema.json" with { type:"json" };
import interfaceSchema from "../../contracts/render/v1/interface.schema.json" with { type:"json" };
import jobSchema from "../../contracts/render/v1/job.schema.json" with { type:"json" };
import protocol from "../../contracts/render/v1/protocol.json" with { type:"json" };
import { fail, here, limits, own, read } from "./document.ts";
import type { Source, Library, Theme, Job, Resources, Location, Limits } from "./document.ts";
import { checked, validateCurve } from "./geometry.ts";

type Card = Library["cards"][number];
type Stats = { leaves:number; depth:number; clips:number; label:boolean; direction:boolean };
export type Linked = {lib:Library; theme:Theme; caps:Limits; manifest:Resources;
  cards:Map<string,Card>; stats:Map<string,Stats>};
export function color(v:string|{color:string},theme:Theme,loc:Location) {
  if (typeof v==="string") return v;
  if (!own(theme.colors,v.color)) fail(loc,"MISSING_REF","Unknown color "+v.color);
  return theme.colors[v.color];
}
export function size(v:number|{length:string},theme:Theme,loc:Location) {
  if (typeof v==="number") return v;
  if (!own(theme.lengths,v.length)) fail(loc,"MISSING_REF","Unknown length "+v.length);
  return theme.lengths[v.length];
}
function link(lib:Library,theme:Theme,caps:Limits,manifest:Resources):Linked {
  const cards=new Map<string,Card>(), stats=new Map<string,Stats>(), indices=new Map<string,number>();
  lib.cards.forEach((c,i)=>{
    if (cards.has(c.rid)) fail(here(lib.id,"/cards/"+i+"/rid"),"DUPLICATE_ID","Duplicate RID");
    cards.set(c.rid,c); indices.set(c.rid,i);
  });
  const stack=new Set<string>();
  function visit(rid:string,input:Card["input"],ref:Location):Stats {
    const card=cards.get(rid);
    if (!card) fail(ref,"MISSING_REF","Unknown RID "+rid);
    if (card.input!==input) fail(ref,"INPUT_MISMATCH","Card input mismatch");
    if (stack.has(rid)) fail(ref,"CYCLE","Circular RID reference");
    const known=stats.get(rid);
    if (known) return known;
    if (stack.size>=caps.depth) fail(ref,"LIMIT_EXCEEDED","Reference depth");
    stack.add(rid);
    const out:Stats={leaves:0,depth:1,clips:0,label:false,direction:false};
    const keys=new Set<string>();
    for (const [i,p] of card.parts.entries()) {
      const path="/cards/"+indices.get(rid)+"/parts/"+i;
      const at=(key="")=>here(lib.id,path+key,[...stack,p.key]);
      if (keys.has(p.key)) fail(at("/key"),"DUPLICATE_ID","Duplicate part");
      keys.add(p.key);
      if (!protocol.input[p.op].includes(input)) fail(at("/op"),"INPUT_MISMATCH","Operator input mismatch");
      if (p.transform) checked(p.transform,at("/transform"));
      if (p.clip) validateCurve(p.clip,at("/clip"));
      const clips=p.clip?1:0;
      if (p.op==="use" || p.op==="place") {
        const repeat=p.op==="use"?p.repeat:undefined;
        if (repeat) {
          checked(repeat.step,at("/repeat/step"));
          if (repeat.count>caps.repeat) fail(at("/repeat/count"),"LIMIT_EXCEEDED","Repeat count");
        }
        const sub=visit(p.rid,p.op==="place"?"point":input,at("/rid"));
        out.leaves+=sub.leaves*(repeat?.count??1);
        out.depth=Math.max(out.depth,1+sub.depth);
        out.clips=Math.max(out.clips,clips+sub.clips);
        out.label ||= sub.label;
        out.direction ||= sub.direction || (p.op==="place" && p.orient==="directed");
      } else {
        out.leaves++;
        out.clips=Math.max(out.clips,clips);
        const ink=p.op==="stroke"?p.ink:p.op==="shape"?p.paint.stroke:undefined;
        if (ink) {
          const key=p.op==="stroke"?"/ink":"/paint/stroke";
          color(ink.color,theme,at(key+"/color")); size(ink.width,theme,at(key+"/width"));
        }
        if (p.op==="stroke") {
          for (const [key,v] of Object.entries(p.profile))
            if (typeof v!=="string") size(v,theme,at("/profile/"+key));
        } else if (p.op==="shape") {
          validateCurve(p.contour,at("/contour"));
          if ("fill" in p.paint) color(p.paint.fill,theme,at("/paint/fill"));
        } else {
          color(p.color,theme,at("/color"));
          if (p.op==="text") {
            size(p.size,theme,at("/size"));
            out.label ||= "slot" in p.content;
          }
        }
      }
      if (out.leaves>caps.leaves || out.depth>caps.depth || out.clips>caps.clips)
        fail(at(),"LIMIT_EXCEEDED","Card expansion");
    }
    stack.delete(rid);
    stats.set(rid,out);
    return out;
  }
  for (const c of cards.values()) visit(c.rid,c.input,here(lib.id));
  return {lib,theme,manifest,caps,cards,stats};
}

export async function digest(bytes:Uint8Array) {
  if (!globalThis.crypto?.subtle) fail(here("resources"),"UNSUPPORTED_FEATURE","Web Crypto required for resource identity");
  const hash=await globalThis.crypto.subtle.digest("SHA-256",new Uint8Array(bytes));
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,"0")).join("");
}
export async function resolve(library:Source,theme:Source,manifest?:Source) {
  const m=manifest===undefined?undefined:read<Resources>(manifest,"resources",interfaceSchema).value;
  const caps={...limits,...m?.limits};
  const lib=read<Library>(library,"library",librarySchema,caps);
  const palette=read<Theme>(theme,"theme",themeSchema,caps);
  const [libHash,themeHash]=await Promise.all([digest(lib.bytes),digest(palette.bytes)]);
  const computed:Resources={kind:"resources",schemaVersion:1,id:"local",operators:"1.0.0",
    library:{id:lib.value.id,sha256:libHash},theme:{id:palette.value.id,sha256:themeHash}};
  if (m) for (const key of ["library","theme"] as const) {
    if (m[key].id!==computed[key].id || m[key].sha256!==computed[key].sha256)
      fail(here(m.id,"/"+key),"RESOURCE_MISMATCH","Mismatched "+key+" identity or bytes");
  }
  return link(lib.value,palette.value,caps,m??computed);
}
export function prepare(source:Source,env:Linked) {
  const job=read<Job>(source,"job",jobSchema,env.caps).value;
  for (const key of ["library","theme"] as const) if (job[key]!==env.manifest[key].id)
    fail(here(job.id,"/"+key),"RESOURCE_MISMATCH","Unlinked resource");
  const seen=new Set<string>();
  let leaves=0;
  const calls=job.calls.map((call,i)=>{
    const path="/calls/"+i, id=call.panel+"/"+call.id;
    const loc=(suffix:string)=>here(job.id,path+suffix,[id,call.rid]);
    if (seen.has(id)) fail(loc("/id"),"DUPLICATE_ID","Duplicate call");
    seen.add(id);
    const card=env.cards.get(call.rid);
    if (!card) fail(loc("/rid"),"MISSING_REF","Unknown card");
    if (card.input!==call.geometry.kind) fail(loc("/geometry/kind"),"INPUT_MISMATCH","Call input mismatch");
    if (call.geometry.kind!=="point") validateCurve(call.geometry,loc("/geometry"));
    const info=env.stats.get(call.rid)!;
    if (info.label && !call.label) fail(loc("/label"),"MISSING_SLOT","Missing label");
    if (info.direction && !call.direction) fail(loc("/direction"),"MISSING_SLOT","Missing direction");
    leaves+=info.leaves;
    if (leaves>env.caps.leaves) fail(loc("/rid"),"LIMIT_EXCEEDED","Job expansion");
    return {call,path};
  });
  calls.sort((a,b)=>a.call.z-b.call.z);
  return {job,calls};
}
