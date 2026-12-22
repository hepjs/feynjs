import { sin } from "../geometry/portable-math.ts";
import type { Library, Profile } from "../../scripts/layout-contracts/schema.ts";
import { requireValid, SemanticError } from "../semantics/registry.ts";
import { metrics, sample, type Snapshot, type Energy } from "./energy.ts";

export type Budget=Profile["limits"];
export function charge(limit:Budget,field:keyof Budget,n=1) {
  requireValid((limit[field]-=n)>=0,"Exceeded "+field,"LIMIT_EXCEEDED");
}

// Disjoint sets of scalar axes. A pin fixes its whole equality class, not the other axis.
export function projector(s:Snapshot,library:Library,profile:Profile,columns:boolean,geometry=metrics(s)) {
  const {axes}=geometry;
  const seed=new Float64Array(s.points.flatMap(v=>[v.x,v.y]));
  const parent=seed.map((_,i)=>i),starts=new Map<number,string>();
  function root(i:number) {
    while (parent[i]!==i) { parent[i]=parent[parent[i]];i=parent[i]; }
    return i;
  }
  for (const lid of profile.hard) {
    const card=library.hard.find(c=>c.lid===lid)!;
    const tie=card.constraint;
    if (tie.op==="pin" || (!columns && tie.axis==="x")) continue;
    for (const b of s.select(card.select)) {
      const [a,c]=b.relation==="chain"?["start","end"]:["a","b"];
      const pair=[b.slots[a],b.slots[c]];
      requireValid(pair.every(id=>typeof id==="string"),"Missing tie endpoints");
      const [i,j]=pair.map(id=>root(axes(String(id))+Number(tie.axis==="y")));
      if (i===j) continue;
      parent[j]=i;
      starts.set(i,tie.start);
    }
  }
  const groups=new Map<number,number[]>();
  for (let i=0;i<seed.length;i++) {
    const id=root(i);
    if (!groups.has(id)) groups.set(id,[]);
    groups.get(id)!.push(i);
  }
  const locked=s.points.flatMap(v=>[v.fixed,v.fixed]);
  const sets=[...groups].map(([key,members])=>{
    const fixed=members.filter(i=>locked[i]);
    if (fixed.some(i=>seed[i]!==seed[fixed[0]]))
      throw new SemanticError("PIN_CONFLICT","Conflicting fixed coordinates",fixed.map(i=>s.points[i>>1].id));
    if (fixed.length) for (const i of members) locked[i]=true;
    return {members,fixed:fixed.length?seed[fixed[0]]:undefined,start:starts.get(key)};
  }).filter(g=>g.fixed!==undefined||g.members.length>1);
  function project(q:Float64Array,initial=false,extra?:boolean[],base:Float64Array=seed) {
    for (const {members,fixed,start} of sets) {
      const anchor=extra && members.find(i=>extra[i]);
      const values=members.map(i=>q[i]);
      const value=fixed??(anchor!==undefined?base[anchor]:initial && start==="min"?Math.min(...values):
        initial && start==="max"?Math.max(...values):values.reduce((a,b)=>a+b,0)/values.length);
      for (const i of members) q[i]=value;
    }
    requireValid(q.every(Number.isFinite),"Invalid coordinates","NUMERIC_ERROR");
  }
  return {locked,project,seed};
}
export function balance(start:Float64Array,terms:Energy,solver:Profile["solver"],limit:Budget,
  constraints:ReturnType<typeof projector>,extra?:boolean[],custom?:(q:Float64Array)=>void) {
  charge(limit,"solves");
  const locked=constraints.locked.map((v,i)=>v||!!extra?.[i]);
  const project=(q:Float64Array,first=false)=>{
    custom?.(q);constraints.project(q,first,extra,start);
    for (let i=0;i<q.length;i++) if (extra?.[i]) q[i]=start[i];
  };
  const q=start.slice(),trial=q.slice();
  const probe=(a:Float64Array,g=true)=>sample(terms,a,solver.difference,locked,g);
  project(q,true);
  const steps:number[]=[];
  let step=solver.initialStep, nudge=false, it=0;
  function disturb() {
    nudge=true;
    for (let i=0;i<q.length;i++) if (!locked[i]) q[i]+=solver.retryNudge*sin(1.7*i+0.3);
    project(q);
    step=solver.initialStep;
  }
  let current:ReturnType<typeof probe>;
  try {current=probe(q);}
  catch(e) {
    if (!(e instanceof SemanticError && e.code==="INFEASIBLE")) throw e;
    disturb();current=probe(q);
  }
  const done=(reason:string)=>({q,steps,iterations:it,reason,energy:current.value});
  while (it<solver.iterations) {
    charge(limit,"totalIterations");
    let next=Infinity;
    // A full first step usually succeeds. Reuse its gradient, and only
    // probe energies on backtracking. A singular derivative must never
    // change which step is accepted.
    let candidate:ReturnType<typeof probe>|undefined;
    for (let j=0;j<solver.backtracks;j++) {
      for (let i=0;i<q.length;i++) trial[i]=q[i]-step*current.grad[i];
      project(trial);
      if (j===0) {
        try { candidate=probe(trial); }
        catch (error) { if (!(error instanceof SemanticError)) throw error; }
      } else candidate=undefined;
      try { next=candidate?.value??probe(trial,false).value; }
      catch(e) { if (!(e instanceof SemanticError && e.code==="INFEASIBLE")) throw e;next=Infinity; }
      if (next<=current.value) break;
      step*=0.5;
    }
    if (next>current.value) {
      if (!it&&!nudge) { disturb();current=probe(q);continue; }
      return done("stalled");
    }
    steps.push(step); it++;
    const prior=current;
    current=candidate??probe(trial);
    let ss=0,sy=0;
    for (let i=0;i<q.length;i++) {
      const d=trial[i]-q[i];
      ss+=d*d;sy+=d*(current.grad[i]-prior.grad[i]);
    }
    q.set(trial);
    if (prior.value-next<solver.tolerance*Math.max(1,prior.value)) return done("converged");
    step=sy>solver.curvatureFloor?Math.min(1,ss/sy):step*2;
  }
  return done("iterationLimit");
}
