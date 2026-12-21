import type { Problem } from "../../scripts/layout-contracts/schema.ts";
import { byId } from "../semantics/graph.ts";
import { requireValid } from "../semantics/registry.ts";

export type Edge = Problem["edges"][number];
export type Vertex = Problem["vertices"][number];
export type Step = { id:string; edge:Edge };
type Path = { points:string[]; edges:string[] };
export type Structure = ReturnType<typeof structure>;
export const has = (o:{tags?:string[]} | undefined, tag:string) => !!o?.tags?.includes(tag);
export const pairKey = (a:string,b:string) => a<b ? a+":"+b : b+":"+a;
export function* pairs<T>(list:T[]) {
  for (let i=0;i<list.length;i++) for (let j=i+1;j<list.length;j++) yield [list[i],list[j]] as const;
}

export function structure(p:Problem, budget:number) {
  const vertices = new Map(p.vertices.map(v=>[v.id,v]));
  const ids = [...vertices.keys()];
  const all = [...p.vertices,...p.edges,...p.groups];
  requireValid(new Set(all.map(v=>v.id)).size===all.length,"Duplicate object ID");
  for (const item of all) requireValid(new Set(item.tags).size===(item.tags?.length ?? 0),"Duplicate tag");
  const valid = (id:string)=>requireValid(vertices.has(id),"Unknown vertex " + id);
  const orient = p.options.orient;
  if (orient) { valid(orient.from); valid(orient.to); requireValid(orient.from!==orient.to,"Invalid orientation"); }
  const membership = new Map<string,string[]>();
  for (const g of p.groups) {
    requireValid(new Set(g.members).size===g.members.length,"Duplicate group member");
    for (const id of g.members) { valid(id); membership.set(id,[...membership.get(id)??[],g.id]); }
  }
  const adj = new Map(ids.map(id=>[id,[] as Step[]]));
  const parallel = new Map<string,Edge[]>();
  const visible = p.edges.filter(e=>e.participation==="visible");
  for (const e of p.edges) {
    valid(e.from); valid(e.to);
    requireValid(!(["fermion boson","light heavy","light massive","particle antiparticle"].some(
      pair=>pair.split(" ").every(t=>has(e,t)))),"Contradictory tags on "+e.id);
    if (e.participation==="excluded") continue;
    adj.get(e.from)!.push({edge:e,id:e.to});
    if (e.from!==e.to) adj.get(e.to)!.push({edge:e,id:e.from});
    if (e.participation==="visible") {
      const key=pairKey(e.from,e.to);
      if (!parallel.has(key)) parallel.set(key,[]);
      parallel.get(key)!.push(e);
    }
  }
  const near = (id:string) => adj.get(id)!;
  const links = new Map(ids.map(id=>[id,near(id).filter(s=>s.id!==id&&(s.edge.participation==="visible"||has(s.edge,"bridge")))]));
  const around = (id:string)=>links.get(id)!;
  const v = (id:string)=>vertices.get(id)!;
  const internal = (id:string)=>v(id).role==="internal";
  const listed = (a:string,b:string)=>(v(a).order??Infinity)-(v(b).order??Infinity) || byId(v(a),v(b));
  // Keep author IDs and coordinates for ends referenced solely by excluded
  // lines. Bare ends have no drawn footprint and must not repel the diagram.
  const excludedEnds=new Set(p.edges.filter(e=>e.participation==="excluded").flatMap(e=>[e.from,e.to]));
  const passive=new Set(ids.filter(id=>excludedEnds.has(id)&&!near(id).length&&internal(id)&&
    !membership.has(id)&&!v(id).radius&&!v(id).labelRadius&&!v(id).tags?.length&&v(id).order===undefined));
  function components(adjacency:(id:string)=>Step[]) {
    const seen = new Set<string>(), result:string[][]=[];
    for (const id of ids) if (!seen.has(id)) {
      const queue=[id]; seen.add(id);
      for (const k of queue) for (const s of adjacency(k)) if (!seen.has(s.id)) {
        queue.push(s.id); seen.add(s.id);
      }
      result.push(queue.sort());
    }
    return result;
  }
  // Traversal is bounded independently of the size of the returned tuple set.
  let work=Math.max(65536,32*budget);
  function spend(n=1) { requireValid((work-=n)>=0,"Topology budget","LIMIT_EXCEEDED"); }
  function shortest(start:string[], end:Set<string>, skip?:Edge):Path|undefined {
    const queue=[...start], parent=new Map<string,{id:string;edge:string}>();
    const seen=new Set(queue);
    for (let i=0;i<queue.length;i++) {
      let at=queue[i];
      if (end.has(at)) {
        const points=[at],edges:string[]=[];
        while (parent.has(at)) {
          const prev=parent.get(at)!;
          edges.push(prev.edge); points.push(at=prev.id);
        }
        return {points:points.reverse(),edges:edges.reverse()};
      }
      // Prefer a path approaching the target without crossing a different beam entry.
      const steps=around(at);
      for (const {edge,id} of skip?steps:[...steps].sort((a,b)=>Number(entries.has(a.id))-Number(entries.has(b.id)))) {
        spend();
        if (edge===skip || seen.has(id) || (!skip && !internal(id))) continue;
        queue.push(id); seen.add(id); parent.set(id,{id:at,edge:edge.id});
      }
    }
  }
  const cycles:Path[]=[], ringKeys=new Set<string>();
  for (const e of p.edges) {
    if (e.participation==="excluded"||e.participation==="guide"&&!has(e,"bridge")) continue;
    const path=shortest([e.from],new Set([e.to]),e);
    if (!path) continue;
    path.edges.push(e.id);
    const key=[...path.edges].sort().join(":");
    if (!ringKeys.has(key)) { cycles.push(path); ringKeys.add(key); }
  }
  const onLoop=new Set(cycles.flatMap(c=>c.points));
  const beams=ids.filter(id=>v(id).role==="in" && around(id).length===1).sort(listed);
  const entries=new Set(beams.map(id=>around(id)[0].id));
  function follow(first:string, beam:boolean) {
    const path=[first],seen=new Set(path);
    let prev="",at=first;
    for (;;) {
      const next=around(at).filter(s=>s.id!==prev && has(s.edge,"fermion"));
      spend(around(at).length);
      if (next.length!==1 || seen.has(next[0].id)) break;
      prev=at; at=next[0].id;
      if (beam && path.length>1 && entries.has(at) && !has(v(at),"hub")) return path.slice(0,2);
      path.push(at); seen.add(at);
      if (!internal(at)) break;
    }
    return path;
  }
  const spines:Path[]=[],spineKeys=new Set<string>();
  const trunks=beams.map(id=>{
    const path=follow(id,true).slice(1).filter(internal);
    return path.length ? path : [around(id)[0].id].filter(internal);
  }).filter(path=>path.length);
  for (const [a,b] of pairs(trunks)) {
    spend();
    if (a.some(id=>b.includes(id))) continue;
    const path=shortest(a,new Set(b));
    if (!path || !path.edges.length) continue;
    const key=path.edges.slice().sort().join(":");
    if (!spineKeys.has(key)) { spines.push(path); spineKeys.add(key); }
  }
  const exits=new Set(p.groups.filter(g=>v(g.members[0]).role==="out").flatMap(g=>g.members));
  const columns=new Map(p.groups.filter(g=>v(g.members[0]).role==="out").flatMap(g=>g.members.map(k=>[k,g] as const)));
  const nests=ids.flatMap(root=>{
    const fs=around(root).filter(x=>has(x.edge,"fermion")),makers=around(root).filter(x=>!has(x.edge,"fermion"));
    if (!internal(root)||fs.length!==2||makers.length>1||makers.some(x=>!has(x.edge,"coil"))) return [];
    const ends=fs.map(x=>x.id),[a,b]=ends.map(k=>columns.get(k));
    if (!a||!b) return [];
    const partners=a===b?[]:ends.flatMap(id=>{
      const g=columns.get(id)!;
      const leg=g.members.find(k=>k!==id);
      return g.members.length===2&&leg&&around(leg).length?[{leg,id,start:around(leg)[0].id}]:[];
    });
    return [{root,ends,partners,marked:fs.some(x=>x.edge.labelRadius)}];
  });
  const nested=new Set(nests.flatMap(x=>[...x.ends,...x.partners.map(y=>y.leg)]));
  const rails=p.groups.filter(g=>v(g.members[0]).role==="in").flatMap(g=>g.members.map(start=>({
    group:g.id,start,path:follow(start,false),others:g.members.filter(id=>id!==start),
  }))).filter(r=>r.path.length>=3 && exits.has(r.path[r.path.length-1])&&!nested.has(r.path[r.path.length-1]));
  const ranks=new Map<string,number>();
  const rank=(id:string)=>ranks.get(id)!;
  const activeComponents=components(near);
  for (const component of activeComponents) {
    const roots=component.filter(id=>v(id).role==="in");
    if (!roots.length) roots.push(component.find(internal)??component[0]);
    function layer(fixed:Map<string,number>) {
      const queue:string[]=[];
      for (const id of component) {
        const r=v(id).rank ?? fixed.get(id);
        if (r!==undefined) { ranks.set(id,r); queue.push(id); }
        else ranks.delete(id);
      }
      for (const id of roots) if (!ranks.has(id)) { ranks.set(id,0); queue.push(id); }
      queue.sort((a,b)=>rank(a)-rank(b));
      for (const id of queue) for (const step of near(id)) {
        spend();
        const k=step.id;
        if (v(k).rank!==undefined || fixed.has(k)) continue;
        const next=rank(id)+(has(v(k),"field") ? 0 : 1);
        requireValid(Number.isSafeInteger(next),"Rank overflow");
        if (!ranks.has(k) || rank(k)>next) { ranks.set(k,next); queue.push(k); }
      }
    }
    layer(new Map());
    const members=new Set(component);
    const fixed=new Map<string,number>();
    for (const {points} of spines) if (members.has(points[0])) {
      const latest=Math.max(...points.map(rank));
      for (const id of points) fixed.set(id,Math.max(latest,fixed.get(id)??0));
    }
    if (fixed.size) layer(fixed);
  }
  const before = new Map(ids.map(id=>[id,around(id).filter(s=>rank(s.id)<rank(id))]));
  const after = new Map(ids.map(id=>[id,around(id).filter(s=>rank(s.id)>rank(id))]));
  const parents=(id:string)=>before.get(id)!;
  const children=(id:string)=>after.get(id)!;
  const ordered=ids.slice().sort((a,b)=>rank(a)-rank(b)||listed(a,b));
  const depth=new Map<string,number>(), height=new Map<string,number>(), shape=new Map<string,number>();
  const shapes=new Map<string,number>(), tree=new Set<string>();
  for (const id of ordered) {
    const ps=parents(id), parent=ps[0]?.id;
    const decay=internal(id) && ps.length===1 && internal(parent) &&
      !(rank(parent)===1 && parents(parent).every(s=>!internal(s.id)));
    depth.set(id,Math.max(0,...ps.map(s=>depth.get(s.id)!))+Number(decay));
  }
  // Intern child signatures bottom-up. A diamond must never expand to an exponential tree.
  for (const id of [...ordered].reverse()) {
    const cs=children(id);
    height.set(id,Math.max(0,...cs.map(s=>1+height.get(s.id)!)));
    const key=cs.map(s=>shape.get(s.id)!).sort((a,b)=>a-b).join(",");
    if (!shapes.has(key)) shapes.set(key,shapes.size);
    shape.set(id,shapes.get(key)!);
    if (!onLoop.has(id) && parents(id).length<=1 && cs.every(s=>tree.has(s.id))) tree.add(id);
  }
  return {p,ids,v,near,around,internal,listed,visible,parallel,passive,components:components(id=>around(id).filter(x=>x.edge.participation==="visible")),activeComponents,
    membership,cycles,onLoop,beams,spines,rails,nests,rank,ordered,parents,children,depth,height,shape,tree,spend};
}
