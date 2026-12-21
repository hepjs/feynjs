// Replay immutable LC-01 coordinates. Report differences without re-recording or
// silently aligning incompatible row orders. Energies and gradients add per LID.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fromDSL,fromPhysics,registry,prepare,toProblem } from "../../src/semantics/index.ts";
import { compileEnergy,sample,solve } from "../../src/layout/index.ts";
import { orderedReflection } from "../../src/layout/order.ts";
import { footprints } from "../../src/semantics/footprints.ts";
import { layoutLabel } from "../../test/fixtures/baseline/label.ts";
import { defaultTheme as theme } from "../../test/fixtures/baseline/theme.ts";
import { hypot } from "../../src/geometry/portable-math.ts";
import { plan } from "../../src/topology/plan.ts";
import { root,read } from "../baseline/inputs.mjs";
const baseline=JSON.parse(gunzipSync(readFileSync(new URL("classic.json.gz",root))));
const load=k=>read("../../../contracts/"+k+".json");
const library=load("layout/packs/classic.library"),profile=load("layout/packs/classic.profile");
const beta=registry(load("beta-decay"));
const sm=registry({schemaVersion:1,...load("quantum-numbers"),particles:load("particles"),
  models:["sm","mssm-slha2"].map(k=>load("models/"+k)),examples:[]});
const records=[];
for (const c of baseline.cases) for (const [index,r] of baseline.traces[c.id].runs.entries()) {
  const panel=c.id==="cc03"?baseline.cases.find(x=>x.id==="cc03-"+["gamma","z","nu"][index]):c;
  const book=c.example?beta:c.vertex?sm:undefined;
  const graph=c.card?fromPhysics(book,c.card,c.example?{example:c.example}:{interaction:c.vertex,incoming:c.slot}):fromDSL(panel.source);
  const problem=toProblem(graph,{rowOverRank:r.rowOverRank});
  // Recompute input geometry from source using the original font metrics.
  // No pad, label side, line order or energy is copied from the trace.
  footprints(graph,problem,(_,text,edge)=>{
    if (!text) return 0;
    const box=layoutLabel(text,theme.fontSize*(edge ? .9 : 1),theme.wordLabelScale);
    return (hypot(box.width,box.ascent+box.descent)/2+theme.labelGap+theme.labelMargin/3)*problem.pitch/theme.unitX;
  });
  for (const g of problem.groups) {
    g.pad=theme.fontSize*.55/theme.unitX*problem.pitch;
    g.minRadius=theme.fontSize*1.1/theme.unitX*problem.pitch;
  }
  const s=prepare(problem,{library,profile},book),map=s.points.map(p=>r.ids.indexOf(p.id));
  const result=solve(problem,{book});
  const row={id:c.id,index,status:result.status,code:result.code,trace:result.trace.map(t=>[t.lid,t.status,t.iterations])};
  records.push(row);
  const terms=compileEnergy(s,library,profile,plan(library,profile,problem).params,library.energy.map(e=>e.lid));
  // Never drop an original coordinate. The new graph can retain extra bare
  // endpoints of excluded lines only if no measured term depends on them.
  const extra=s.points.filter((_,i)=>map[i]<0);
  if (map.filter(i=>i>=0).length!==r.ids.length||extra.some(p=>!s.passive.includes(p.id))||
      terms.some(t=>t.dependencies.some(i=>map[i/2]<0))) {
    row.reason="different vertex domain";continue;
  }
  if (extra.length) row.passive=extra.map(p=>p.id);
  const reorder=(q,missing)=>map.flatMap((i,k)=>i<0?missing(s.points[k]):[q[2*i],q[2*i+1]]);
  // Temporary refinement is not a base energy. Replay the decision on the
  // frozen settle endpoints (all restarts, independent of which one won).
  const locked=reorder(r.pinned,()=>[true,true]);
  const boundary=r.solves.findIndex(step=>step.forces.some(([name])=>name==="listed order"));
  const turns=r.solves.slice(0,boundary<0?r.solves.length:boundary).map(step=>{
    const q=Float64Array.from(reorder(step.end,()=>[0,0]));
    return orderedReflection(s,q,locked,profile.faults.order,()=>{})!==q;
  });
  const invoked=boundary>=0;
  const temporary=turns.some(Boolean);
  row.order={invoked,temporary,turns};
  if (invoked!==temporary||turns.some(t=>t!==temporary)) row.reason="listed order activation";
  row.rules=library.energy.map(({lid})=>{
    const active=terms.filter(t=>t.lid===lid);
    const name=baseline.catalog.find(c=>c.lid===lid).name;
    const old=r.terms.find(t=>t.name===name)?.rows??[];
    // Even dormant guards get independent numerical probes. Reconstruct
    // Classic's one-sided forward difference from the declared leg order,
    // never from the selected term bindings or the solver's own scores.
    const dormant=lid==="l000027"&&!temporary;
    const evaluateProbes=(selected,standalone)=>r.probes.map((probe,k)=>{
      const q=Float64Array.from(reorder(probe,p=>[p.x,p.y]));
      let expected=0;
      const g=new Float64Array(q.length);
      for (const data of old) {
        const [e,,...grad]=data[3+k];expected+=e;
        data[0].forEach((i,j)=>{g[2*i]+=grad[2*j];g[2*i+1]+=grad[2*j+1];});
      }
      if (standalone) for (const role of ["in","out"]) {
        const legs=graph.vertices.filter(v=>v.role===role&&v.order!==undefined&&r.ids.includes(v.id))
          .sort((a,b)=>a.order-b.order).map(v=>2*r.ids.indexOf(v.id)+1);
        for (const [j,a] of legs.entries()) for (const b of legs.slice(j+1)) {
          const score=(y,z)=>40*Math.max(0,y-z+.15*profile.params.lineLength)**2;
          const y=probe[a],z=probe[b],base=score(y,z);
          expected+=base;
          if (base&&!r.pinned[a]) g[a]+=(score(y+1e-6,z)-base)/1e-6;
          if (base&&!r.pinned[b]) g[b]+=(score(y,z+1e-6)-base)/1e-6;
        }
      }
      try {
        const actual=sample(selected,q,1e-6,locked),finite=sample(selected,q,1e-6,locked,true,true);
        const error=values=>Math.max(0,...values.map((n,i)=>Math.abs(actual.grad[i]-n)));
        return {expected,actual:actual.value,gradient:error(reorder(g,()=>[0,0])),finite:error(finite.grad)};
      } catch(e) {
        if(e.code!=="INFEASIBLE") throw e;
        return {expected,code:e.code};
      }
    });
    // Report both the effective old/new energy and a separate, nonzero
    // counterfactual where the uninvoked guard is deliberately turned on.
    const selected=dormant?[]:active;
    return {lid,old:old.length,active:selected.length,probes:evaluateProbes(selected,false),
      ...(dormant?{available:active.length,guard:evaluateProbes(active,true)}:{})};
  });
}
console.log(JSON.stringify(records));
