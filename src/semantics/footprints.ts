import type { SemanticGraph,toProblem } from "./graph.ts";
import { appearance } from "./appearance.ts";
import { nucleusRadius } from "../particles/nucleus.ts";
import { lookupParticle } from "../particles/registry.ts";

// A typography adapter supplies radii in points. Keep font code and physical
// identities outside the solver, and respect explicit zero-size overrides.
export function footprints(graph:SemanticGraph,problem:ReturnType<typeof toProblem>,
  reach:(id:string,text:string|undefined,edge:boolean)=>number) {
  if (problem.options.planeFirst===undefined&&graph.directives["final plane"]!==undefined)
    problem.options.planeFirst=/^(on|yes|true)$/i.test(graph.directives["final plane"]);
  const vertices=new Map(graph.vertices.map(v=>[v.id,v]));
  const edges=new Map(graph.edges.map(e=>[e.id,e]));
  // Equality classes are local presentation hints, never particle IDs.
  const keys=new Map<string,string>();
  function token(text:string) {
    if (!keys.has(text)) keys.set(text,"k"+keys.size);
    return keys.get(text)!;
  }
  for (const v of problem.vertices) {
    const {shape,nucleus}=vertices.get(v.id)!.art;
    if (["blob","hatched","nucleus"].includes(shape)) {
      if (!v.tags?.includes("hub")) v.tags=[...v.tags??[],"hub"];
      v.mark=problem.pitch*(shape==="nucleus"?nucleusRadius(nucleus?.A??1,7):11)/52;
    }
  }
  // A guide through a terminal continues the path for layout only.
  const guides=new Set(problem.edges.filter(e=>e.participation==="guide").flatMap(e=>[e.from,e.to]));
  for (const e of problem.edges) if (e.participation==="guide"&&!e.tags?.includes("bridge")) e.tags=[...e.tags??[],"bridge"];
  for (const v of problem.vertices) if (guides.has(v.id)&&v.order===undefined) v.role="internal";
  const grouped=new Set(problem.groups.flatMap(g=>g.members));
  const external=new Set(problem.vertices.filter(v=>v.role!=="internal").map(v=>v.id));
  const fallback=new Map<string,string>();
  for (const e of graph.edges) if (e.participation==="visible") {
    if (e.particle) for (const id of [e.from,e.to]) if (external.has(id)) fallback.set(id,e.particle.label);
    if (!external.has(e.from)&&!external.has(e.to)) {
      const name=e.particle?.label;
      if (name) fallback.set(e.id,name);
    }
  }
  for (const v of problem.vertices) if (v.role!=="internal"&&!grouped.has(v.id)&&v.labelRadius===undefined) {
    const r=reach(v.id,vertices.get(v.id)!.art.label??fallback.get(v.id),false);
    if (r>0) v.labelRadius=r;
  }
  for (const e of problem.edges) if (e.participation==="visible") {
    const line=edges.get(e.id)!,art=line.art;
    const leaf=[e.from,e.to].find(k=>external.has(k));
    const key=line.name??art.label;
    const text=(leaf&&vertices.get(leaf)?.art.label)??key;
    if (text) {
      e.appearance=token(text);
      e.pairKey=token(text.replace(/\s/g,"").replace(/\^\{?([+-]|\\pm|\\mp)\}?/g,"^*").replace(/\\(?:bar|overline)\{?([A-Za-z])\}?/g,"$1").replace(/(bar|[+-])$/,""));
    }
    const style=art.styled?art.style:(line.name&&lookupParticle(line.name)?.style)||art.style;
    // A Classic DSL line can carry only a drawing style. Use its geometric
    // family for layout without assigning a UID, spin or a particle flow.
    if (!e.uid&&!e.tags?.length&&problem.profile==="classic") {
      e.tags=style.cls==="susy"?["heavy"]:style.line==="plain"?["fermion"]:
        style.line==="wave"||style.line==="coil"?["boson"]:[];
      if (style.line==="dash"&&style.cls!=="susy") e.tags.push("dashed");
      // Only the legacy presentation class uses the named catalogue. No
      // inferred particle is ever made available to the physics checker.
      if (e.tags.includes("fermion")&&key) {
        const base=key.replace(/~$/,"bar");
        if (Object.prototype.hasOwnProperty.call(appearance,base)) e.tags.push(appearance[base]);
        else if (/^(q|l|f|j)(bar|[+-])?'?$/.test(base)) e.tags.push("light");
      }
      const name=(line.name??"")+" "+(art.label??"");
      if (name.includes("*")&&!name.includes("(*)")) e.tags.push("virtual");
    }
    if (style.line==="coil"&&!e.tags?.includes("coil")) e.tags=[...e.tags??[],"coil"];
    if ((art.radiation||style.line==="coil"&&[e.from,e.to].some(id=>vertices.get(id)?.role==="out"))&&
        !e.tags?.includes("radiation")) e.tags=[...e.tags??[],"radiation"];
    if (e.halfWidth===undefined&&(style.line==="wave"||style.line==="coil")&&!e.tags?.includes("wide"))
      e.tags=[...e.tags??[],"wide"];
    if (e.labelRadius===undefined) {
      const r=reach(e.id,art.label??fallback.get(e.id),true);
      if (r>0) e.labelRadius=r;
    }
    if (e.labelRadius&&!e.labelSide) {
      if (art.labelSide===-1) e.labelSide="right";
      else if (art.labelSide===1&&/^left$/i.test(graph.directives["edge labels"]?.trim()??"")) e.labelSide="left";
    }
  }
}
