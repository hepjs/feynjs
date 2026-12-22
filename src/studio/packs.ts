import schema from "../../contracts/render/v1/library.schema.json" with {type:"json"};
import { snapshot,read,type Library,type Source } from "../graphics/document.ts";
import { loadResources } from "../graphics/compile.ts";
import { requireValid } from "../semantics/registry.ts";

// Namespacing happens inside the imported module. Cross-module references
// retain their RID unless that module explicitly defines a local copy.
export async function installPack(base:Source,incoming:Source,theme:Source,rename:Record<string,string>={}) {
  const a=read<Library>(base,"library",schema).value,b=migratePack(incoming);
  const ids=new Set(b.cards.map(c=>c.rid));
  requireValid(ids.size===b.cards.length,"Duplicate module RID","DUPLICATE_ID");
  const map=new Map(Object.entries(rename));
  for (const k of map.keys()) requireValid(ids.has(k),"Unknown local RID "+k);
  const remap=(k:string)=>map.get(k)??k;
  for (const c of b.cards) {
    c.rid=remap(c.rid);
    for (const p of c.parts) if (p.op==="use"||p.op==="place") p.rid=remap(p.rid);
  }
  const library={...a,cards:[...a.cards,...b.cards]};
  const result=await loadResources(library,theme);
  if (result.kind==="error") throw result;
  return {library,manifest:result.manifest,added:b.cards.map(c=>c.rid)};
}

// v0 exchange files used "id" on cards and "ref" on use/place.
// Validate the upgraded copy with exactly the same reader as a native pack.
export function migratePack(input:Source) {
  const {value}=snapshot(input,"library");
  if (value?.schemaVersion===0) {
    const pack=value as {schemaVersion:number;cards?:Record<string,unknown>[]};
    requireValid(Array.isArray(pack.cards),"Expected cards");
    pack.schemaVersion=1;
    const rename=(item:Record<string,unknown>,key:string)=>{
      requireValid(item&&Object.prototype.hasOwnProperty.call(item,key)&&!Object.prototype.hasOwnProperty.call(item,"rid"),"Ambiguous or missing "+key);
      item.rid=item[key];delete item[key];
    };
    for (const card of pack.cards) {
      rename(card,"id");
      requireValid(Array.isArray(card.parts),"Expected parts");
      for (const part of card.parts) if (part?.op==="use"||part?.op==="place") rename(part,"ref");
    }
  }
  return read<Library>(value,"library",schema).value;
}
