import type { Library, Problem, Profile } from "../../scripts/layout-contracts/schema.ts";
import problemSchema from "../../contracts/layout/v1/problem.schema.json" with { type:"json" };
import librarySchema from "../../contracts/layout/v1/library.schema.json" with { type:"json" };
import profileSchema from "../../contracts/layout/v1/profile.schema.json" with { type:"json" };
import { plan } from "./plan.ts";
import { byId } from "../semantics/graph.ts";
import { documentOf, normalize, requireValid, type Registry } from "../semantics/registry.ts";
import { structure } from "./structure.ts";
import { seed } from "./seed.ts";
import { bind } from "./relations.ts";

type Resources = { library:unknown; profile:unknown };
type Query = Library["operations"][number]["select"];

// The output is a binding snapshot, not a solved Layout Result.
export function prepare(input:unknown, resources?:Resources, book?:Registry) {
  const library=resources && documentOf<Library>(resources.library,"library",librarySchema);
  const profile=resources && documentOf<Profile>(resources.profile,"profile",profileSchema);
  return bindProblem(input,library,profile,book).snapshot;
}

// Internal solver entry. The resource inputs here are private validated snapshots.
// The user-supplied Problem is always checked, including its tags and geometry.
export function bindProblem(input:unknown,library?:Library,profile?:Profile,book?:Registry,linked=false) {
  const p=documentOf<Problem>(input,"problem",problemSchema);
  for (const list of [p.vertices,p.edges,p.groups]) {
    list.sort(byId);
    for (const obj of list) {
      obj.tags?.sort();
      if (book && obj.uid) {
        requireValid(p.model,"Missing model");
        book.member(p.model,obj.uid);
      }
      if (book && obj.properties) for (const [pid,v] of Object.entries(obj.properties))
        obj.properties[pid]=normalize(book.propertyIndex.get(pid),v);
    }
  }
  if (book && p.model) book.scope(p.model);
  const planOf=library && profile && plan(library,profile,p,linked);
  const action=planOf?.steps[0].action ?? {op:"seed", method:"layered", untangle:true} as const;
  requireValid(action.op==="seed","Missing seed");
  const limit=profile?.limits.terms??250000;
  const s=structure(p,limit);
  const initial=seed(s,action,planOf?.params.lineLength??1);
  const antiparticles=new Map<string,string>();
  if (book) for (const edge of p.edges) if (edge.uid) {
    const anti=book.particleIndex.get(edge.uid)?.antiparticle;
    if (anti) antiparticles.set(edge.uid,anti);
  }
  const {bindings,select:match}=bind(s,initial,limit,book && antiparticles);
  // Only private solver snapshots can reuse a previous selection. Public
  // prepare() callers may change the same selector object between calls.
  const selections=new Map<Query,{slots?:string[];rows:typeof bindings}>();
  function select(query:Query, required?:string[]) {
    const cached=selections.get(query);
    if (cached&&cached.slots===required) return cached.rows;
    const where=query.where?.map(({slot,test})=>({slot,test:book && "pid" in test ?
      {pid:test.pid,equals:normalize(book.propertyIndex.get(test.pid),test.equals)} : test}));
    const rows=match(where?{...query,where}:query,required);
    if (linked) selections.set(query,{slots:required,rows});
    return rows;
  }
  const rules:{lid:string;term?:number;matches:number[];reason?:string}[]=[];
  if (library && profile && planOf) {
    // Only prepare() exposes a rule report. Keep the same selectors and
    // term budget for the prelinked internal solver without indexing each row.
    const index=linked?undefined:new Map(bindings.map((b,i)=>[b,i]));
    let count=0;
    function collect(lid:string,query:Query,term?:number,slots?:string[]) {
      const rows=select(query,slots);
      if (lid===planOf!.steps[0].lid) requireValid(rows.length,"Seed selector does not match");
      count+=rows.length;
      requireValid(count<=limit,"Term limit","LIMIT_EXCEEDED");
      if (index) rules.push({lid,term,matches:rows.map(b=>index.get(b)!),reason:rows.length?undefined:"no-match"});
    }
    for (const lid of profile.energy) library.energy.find(c=>c.lid===lid)!.terms.forEach((t,i)=>collect(lid,t.select,i,t.slots));
    for (const lid of profile.hard) collect(lid,library.hard.find(c=>c.lid===lid)!.select);
    for (const op of planOf.steps) collect(op.lid,op.select);
  }
  return {planOf,snapshot:{problem:p,...initial,passive:[...s.passive],components:s.components,activeComponents:s.activeComponents,
    cycles:s.cycles,spines:s.spines,rails:s.rails,bindings,rules,select}};
}
