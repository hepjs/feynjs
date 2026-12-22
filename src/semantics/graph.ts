import type { Diagram, Vertex as AuthorVertex } from "../model.ts";
import type { Particle } from "../contracts/schema.ts";
import { evaluate, type Contribution } from "../contracts/rules.ts";
import type { Problem } from "../../scripts/layout-contracts/schema.ts";
import problemSchema from "../../contracts/layout/v1/problem.schema.json" with { type:"json" };
import { documentOf, requireValid, type Registry } from "./registry.ts";

type Direction = 1 | -1;
type Edge = Problem["edges"][number];
type Vertex = Problem["vertices"][number];
type Group = Problem["groups"][number];
// Importers with persistent line IDs can supply them even for indistinguishable copies.
type Input = Omit<Diagram,"edges"> & { edges:(Diagram["edges"][number] & {
  id?:string; flow?:Direction|null; drawing?:Direction; transfer?:Direction;
})[] };
type Context = { book:Registry; model:string; aliases?:Record<string,string>; spinPid?:string };
type Line = Edge & {
  art:Pick<Diagram["edges"][number],"style"|"styled"|"label"|"labelSide"|"insertions"|"lifetime"|"radiation"|"pulse">;
  name?:string; particle?:Particle; drawing:Direction; transfer:Direction;
  momentum?: { label:string; direction:Direction; otherSide:boolean };
  flow: Direction | null;
};
type Graph = {
  vertices:(Vertex & { name:string; art:Pick<AuthorVertex,"shape"|"label"|"coupling"|"bag"|"circleLabel"|"kinematics"|"nucleus"|"recoil"|"pulse"> })[]; edges:Line[]; groups:(Group & { label:string; shape:Diagram["hadrons"][number]["shape"]; hatched?:boolean })[];
  nuclear?:boolean; decayChain?:Diagram["decayChain"];
  directives:Diagram["directives"]; model?:string; source:string; id:string;
};
type Resolved = ReturnType<Registry["resolve"]>;
export type SemanticGraph = ReturnType<typeof finish>;
export const byId = (a:{id:string}, b:{id:string}) => a.id < b.id ? -1 : Number(a.id > b.id);

// Preserve legal author IDs verbatim. Generated names never use an array position.
// Only indistinguishable copies need occurrence suffixes, assigned after canonical sorting.
function names(vertices:string[], edges:Input["edges"]) {
  const used = new Set<string>();
  function allocate(prefix:string,key:string) {
    let hash = 2166136261;
    for (let i=0; i<key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i),16777619);
    const base = prefix + (hash >>> 0).toString(36);
    let id = base, n = 0;
    while (used.has(id)) id = base + "." + (++n);
    used.add(id);
    return id;
  }
  const ids = new Map<string,string>();
  for (const v of vertices) if (/^[a-zA-Z][a-zA-Z0-9._-]{0,95}$/.test(v)) {
    used.add(v); ids.set(v,v);
  }
  for (const {id} of edges) if (id!==undefined) {
    requireValid(/^[a-zA-Z][a-zA-Z0-9._-]{0,95}$/.test(id) && !used.has(id),"Invalid or duplicate edge ID " + id);
    used.add(id);
  }
  for (const v of [...vertices].sort()) if (!ids.has(v)) ids.set(v,allocate("v",v));
  function get(v:string) {
    const id = ids.get(v);
    requireValid(id, "Unknown vertex " + v);
    return id;
  }
  return { get, allocate };
}

function finish(graph:Graph, context?:Context) {
  const {vertices,edges,groups} = graph;
  vertices.sort(byId); groups.sort(byId); edges.sort(byId);
  const scope = context?.book.scope(context.model);
  const incidence = new Map(vertices.map(v => [v.id, [] as {edge:string; term?:Contribution}[]]));
  for (const e of edges) {
    if (e.participation !== "visible") continue;
    for (const [id,sign] of [[e.from,-e.transfer],[e.to,e.transfer]] as const)
      incidence.get(id)!.push({edge:e.id,term:e.particle && {particle:e.particle,sign:sign as Direction}});
  }
  const findings:ReturnType<typeof evaluate>[] = [];
  const checks = vertices.filter(v => v.role==="internal").map(v => {
    const ends = incidence.get(v.id)!;
    const terms = ends.flatMap(t => t.term ? [t.term] : []);
    const complete = terms.length >= 2 && ends.length === terms.length;
    if (scope && complete) for (const r of scope.rules) findings.push(evaluate(r,v.id,terms));
    const fields = terms.map(t => t.sign === 1 ? t.particle.uid : t.particle.antiparticle);
    const known = complete && fields.every(Boolean);
    const matches = !known ? [] : [...scope?.byFields?.get(fields.sort().join(",")) ?? []].sort();
    const status = !scope?.byFields ? "unavailable" : !known ? "undetermined" : matches.length ? "pass" : "fail";
    return { vertex:v.id, ends:ends.map(t=>t.edge), status, interactions:matches };
  });
  return { ...graph, checks, findings };
}

function adapt(d:Input, source:string, id:string, context?:Context, resolved?:Resolved) {
  const map = names([...d.vertices.keys()],d.edges);
  const degree = new Map<string,number>();
  for (const e of d.edges) if (e.style.line !== "none")
    for (const k of [e.from,e.to]) degree.set(k,(degree.get(k) ?? 0)+1);
  const marked = [...d.vertices.values()].some(v => v.role === "in");
  function role(id:string):Vertex["role"] {
    if (degree.get(id)!==1) return "internal";
    if (marked || /^(f|o|out)\d*$/i.test(id)) return "out";
    if (/^(i|in|p)\d*$/i.test(id)) return "in";
    return d.edges.some(e => e.from===id && e.style.line!=="none") ? "in" : "out";
  }
  const vertices:Graph["vertices"] = [...d.vertices.values()].map(v => {
    const target = v.target || (v.nucleus && !v.role && !/^(i|in|p|f|o|out)\d*$/i.test(v.id));
    return {
      id:map.get(v.id), name:v.id, art:{shape:v.shape,label:v.label,coupling:v.coupling,bag:v.bag,circleLabel:v.circleLabel,kinematics:v.kinematics,nucleus:v.nucleus,recoil:v.recoil,pulse:v.pulse}, order:v.declaredOrder, fixed:v.fixed && {...v.fixed},
      role:v.role ?? (target ? "internal" : role(v.id)),
      tags:[...(target ? ["target","field"] : []),...(v.nucleus ? ["nucleus"] : [])],
    };
  });
  const roles = new Map(vertices.map(v => [v.id,v.role]));
  const scope = context?.book.scope(context.model);
  const spin = context?.spinPid ?? "p002";
  const entries = d.edges.map((e,i) => {
    const from = map.get(e.from), to = map.get(e.to);
    const end = [e.from,e.to].find(v => degree.get(v)===1 && d.vertices.get(v)?.particle);
    const key = e.particle ?? (end && d.vertices.get(end)?.particle);
    const alias = context?.aliases;
    const p = resolved?.lines[i].particle ?? (key && scope ?
      scope.resolve(alias && Object.prototype.hasOwnProperty.call(alias,key) ? alias[key] : key) : undefined);
    const transfer:Direction = e.transfer ?? (roles.get(from)==="out" || roles.get(to)==="in" ? -1 : 1);
    for (const dir of [transfer,e.drawing,e.flow]) requireValid(dir==null || dir===1 || dir===-1,"Invalid direction");
    const tags:string[] = [];
    if (p && context?.book.propertyIndex.get(spin)?.type === "angular-momentum" && p.properties[spin] !== undefined)
      tags.push(typeof p.properties[spin] === "number" ? "boson" : "fermion");
    const flow = tags.includes("fermion") && p?.arrow && p.antiparticle !== p.uid ? p.arrow * transfer as Direction : null;
    const line:Omit<Line,"id"> = {
      art:{style:e.style,styled:e.styled,label:e.label,labelSide:e.labelSide,insertions:e.insertions,lifetime:e.lifetime,radiation:e.radiation,pulse:e.pulse},
      from,to,name:key,uid:p?.uid,properties:p?.properties,particle:p,tags,transfer,
      flow:e.flow===undefined ? flow : e.flow,drawing:e.drawing??1,
      participation:e.style.guide ? "guide" : e.style.line==="none" ? "excluded" : "visible",
      bend:e.bendIsAutomatic ? undefined : e.bend,stretch:e.length,angles:e.angles,loopReach:e.loopReach,
      momentum:e.momentum === undefined ? undefined : { label:e.momentum,direction:e.momentumReversed ? -1 : 1,
        otherSide:!!e.momentumOtherSide },
    };
    return { line, id:e.id, key:JSON.stringify([from,to,p?.uid ?? key]), tie:JSON.stringify([line.momentum,line.bend,line.angles,line.loopReach,line.stretch,line.participation,line.flow,line.drawing,line.transfer,line.art]) };
  });
  entries.sort((a,b)=>byId({id:a.key},{id:b.key}) || byId({id:a.tie},{id:b.tie}));
  const edges = entries.map(({line,key,id})=>({id:id??map.allocate("e",key),...line}));
  const groups = d.hadrons.map((g,i) => {
    const p = resolved?.groups[i].particle;
    const members = g.legs.map(map.get);
    return { id:map.allocate("g",JSON.stringify(members)),members,label:g.label,shape:g.shape,hatched:g.hatched,
      tags:g.shape==="brace" ? [] : [g.shape],uid:p?.uid,properties:p?.properties,pad:0,minRadius:0 };
  });
  const result = finish({source,id,nuclear:d.nuclear,decayChain:d.decayChain,directives:d.directives,model:context?.model,vertices,edges,groups},context);
  if (resolved) result.findings.push(...resolved.findings.filter(f=>f.boundary.startsWith("group:")));
  return structuredClone(result);
}

export function fromPhysics(book:Registry, model:string, request:{example:string}|{interaction:string; incoming?:number|number[]}) {
  const r = "example" in request ? book.resolve(model,request.example) :
    book.vertex(model,request.interaction,request.incoming);
  const diagram:Diagram = {
    vertices:new Map(r.vertices.map(v=>[v.id,{id:v.id, role:v.role==="interaction"?undefined:v.role,
      shape:"none",x:0,y:0}])),
    edges:r.lines.map(l=>({from:l.from,to:l.to,particle:l.particle.name,styled:false,style:{line:"plain",arrow:0}})),
    hadrons:r.groups.map(g=>({legs:g.legs,label:g.particle.label,shape:"brace"})),directives:{},
  };
  const graph = adapt(diagram,"physics",r.exampleUid,{book,model},r);
  return { ...graph, requestedInteraction:"interaction" in request ? request.interaction : undefined };
}

export function fromDiagram(d:Input, context?:Context, source="dsl") {
  return adapt(d,source,"diagram",context);
}

// DSL positions are in line lengths, Y up. Occupancy overrides are already in pt.
export function toProblem(graph:SemanticGraph, settings:Parameters<typeof draftProblem>[1]={}) {
  return documentOf<Problem>(draftProblem(graph,settings),"problem",problemSchema);
}

// Internal staging only. solve() validates and snapshots the completed
// problem after all footprint adapters have contributed their measurements.
export function draftProblem(graph:SemanticGraph, settings:{
  panel?:string; pitch?:number; profile?:string; options?:Problem["options"]; rowOverRank?:number;
  vertices?: Record<string,Partial<Pick<Vertex,"radius"|"labelRadius"|"rank"|"initial"|"tags">>>;
  edges?: Record<string,Partial<Pick<Edge,"tags"|"halfWidth"|"labelRadius"|"labelSide"|"participation">>>;
  groups?: Record<string,Partial<Pick<Group,"pad"|"minRadius"|"tags">>>;
}={}) {
  const {pitch=40,profile="classic",panel="figure",rowOverRank=1,options={}}=settings;
  requireValid(Number.isFinite(rowOverRank) && rowOverRank>0,"Invalid row pitch");
  for (const kind of ["vertices","edges","groups"] as const) {
    const ids = new Set(graph[kind].map(x=>x.id));
    const allowed = {vertices:["radius","labelRadius","rank","initial","tags"],
      edges:["tags","halfWidth","labelRadius","labelSide","participation"],groups:["pad","minRadius","tags"]};
    for (const [id, override] of Object.entries(settings[kind] ?? {})) {
      requireValid(ids.has(id),"Unknown override " + id);
      for (const key of Object.keys(override)) requireValid(allowed[kind].includes(key),"Invalid layout override " + key);
    }
  }
  const defined = (item:object)=>Object.fromEntries(Object.entries(item).filter(([,value])=>value!==undefined));
  return defined({
    schemaVersion:1,kind:"problem",id:graph.id,model:graph.model,unit:"pt",pitch,profile,panel,options,
    vertices:graph.vertices.map(({name,art,fixed,...v})=>defined({...v,...settings.vertices?.[v.id],
      fixed:fixed && {x:fixed.x*pitch,y:fixed.y*pitch*rowOverRank}})),
    edges:graph.edges.map(({name,art,particle,transfer,flow,momentum,drawing,...e})=>defined({...e,...settings.edges?.[e.id]})),
    groups:graph.groups.map(({label,shape,hatched,...g})=>defined({...g,...settings.groups?.[g.id]})),
  }) as Problem;
}
