// Offline migration review. Old row indices have meaning only inside their recorded run.
// Compare identities before comparing counts: LC-03 binds structural tuples, not energies.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { fromDSL, fromPhysics, registry, prepare, toProblem } from "../../src/semantics/index.ts";
import { read, root } from "../baseline/inputs.mjs";

const old=JSON.parse(gunzipSync(readFileSync(new URL("classic.json.gz",root))));
const data=file=>read("../../../contracts/"+file+".json");
const resources={library:data("layout/packs/classic.library"),profile:data("layout/packs/classic.profile")};
const beta=registry(data("beta-decay"));
const book=registry({schemaVersion:1,...data("quantum-numbers"),particles:data("particles"),
  models:["sm","mssm-slha2"].map(id=>data("models/"+id)),examples:[]});
function adapt(c) {
  if (c.example) return fromPhysics(beta,c.card,{example:c.example});
  if (c.vertex) return fromPhysics(book,c.card,{interaction:c.vertex,incoming:c.slot});
  return fromDSL(c.source);
}
const canonical=rows=>rows.map(x=>x.join(":")).sort();
const undirected=points=>[points.join(":"),[...points].reverse().join(":")].sort()[0];
const reports=[];
for (const c of old.cases) {
  const runs=old.traces[c.id].runs;
  for (const [index,run] of runs.entries()) {
    const panel=c.id==="cc03" ? old.cases.filter(x=>x.id.startsWith("cc03-")&&!x.id.endsWith("collapsed"))[index] : c;
    const graph=adapt(panel);
    const result=prepare(toProblem(graph),resources);
    const {structure:s,ids}=run;
    const names=indices=>indices.map(i=>ids[i]);
    const entries={
      vertices:[ids.slice().sort(),result.points.map(p=>p.id)],
      edges:[canonical(s.lines.map(l=>[ids[l.a],ids[l.b]].sort())),
        canonical(result.problem.edges.filter(e=>e.participation!=="excluded").map(e=>[e.from,e.to].sort()))],
      external:[ids.filter((_,i)=>s.external[i]).sort(),graph.vertices.filter(v=>v.role!=="internal").map(v=>v.id)],
      ranks:[canonical(ids.map((id,i)=>[id,run.ranks[i]])),canonical(result.points.map(p=>[p.id,p.rank]))],
      spines:[s.spines.map(p=>undirected(names(p))).sort(),result.spines.map(p=>undirected(p.points)).sort()],
      cycles:[canonical(s.loops.map(l=>names(l.points).sort())),canonical(result.cycles.map(c=>[...c.points].sort()))],
      groups:[canonical(s.hadrons.map(g=>names(g.legs))),canonical(graph.groups.map(g=>g.members))],
      pins:[ids.filter((_,i)=>run.pinned[2*i]).sort(),result.points.filter(p=>p.fixed).map(p=>p.id)],
    };
    const delta=Object.fromEntries(Object.entries(entries).filter(([,values])=>JSON.stringify(values[0])!==JSON.stringify(values[1])));
    const terms=run.terms.map(({name,rows})=>{
      const lid=old.catalog.find(c=>c.name===name)?.lid;
      if (!lid) throw Error("Unmapped classic rule "+name);
      const tuples=result.rules.filter(r=>r.lid===lid).map(r=>({
        term:r.term,bindings:r.matches.map(i=>result.bindings[i].ids),reason:r.reason,
      }));
      return {name,lid,legacy:rows.map(row=>names(row[0])),tuples};
    });
    reports.push({id:c.id,index,delta,terms});
  }
}
console.log(JSON.stringify(reports));
