// A necessary check for replacement, not approval of visual changes or release.
import {readFileSync,readdirSync} from "node:fs";
import {join} from "node:path";
import {gzipSync,gunzipSync} from "node:zlib";
import {cases,read,root} from "../baseline/inputs.mjs";
import assert from "node:assert/strict";

const out=process.argv[2];
if (!out) throw Error("Pass the directory with the corpus, PDF, performance and differential reports");
const load=name=>JSON.parse(readFileSync(join(out,name+".json"),"utf8"));
const baseline=JSON.parse(gunzipSync(readFileSync(new URL("classic.json.gz",root))));
const budget=read("budget.json");
const runs=load("differential"), differences=[], excluded=[], errors=[];
const expected=baseline.cases.flatMap(c=>baseline.traces[c.id].runs.map((_,i)=>[c.id,i]));
assert.deepEqual(runs.map(r=>[r.id,r.index]),expected,"Incomplete LC-01 replay");
let checked=0,applicable=0,guardChecks=0;
for (const {id,index,status,code,reason,rules,order} of runs) {
  if (status!=="ok") {
    const expected=id==="coincident"||id.endsWith("-collapsed");
    (expected&&code==="INFEASIBLE"?excluded:errors).push({id,index,code});
    continue;
  }
  if (reason||!rules?.length) { errors.push({id,index,reason:reason??"missing rules"});continue; }
  assert.deepEqual(rules.map(c=>c.lid),baseline.catalog.map(c=>c.lid),"Missing or reordered LID");
  const run=baseline.traces[id].runs[index];
  const invoked=run.solves.some(step=>step.forces.some(([key])=>key==="listed order"));
  assert.equal(order.temporary,invoked,"Temporary guard activation");
  assert.ok(order.turns.every(t=>t===invoked),"Ambiguous guard replay");
  for (const {lid,active,old,probes,guard} of rules) {
    const name=baseline.catalog.find(c=>c.lid===lid).name;
    assert.equal(old,run.terms.find(t=>t.name===name)?.rows.length??0);
    if (active||old) applicable++;
    if (lid==="l000027"&&!invoked) {
      assert.equal(active,0);
      assert.equal(guard?.length,3);
      guardChecks++;
    }
    checked++;
    assert.equal(probes.length,3,"Expected initial, displaced and singular coordinates");
    const failures=[];
    // The third vector is collapsed by construction. It stays in differential.json
    // for singularity diagnosis and is never used for the smooth derivative test.
    for (const [scope,samples] of Object.entries(guard?{effective:probes,standalone:guard}:{effective:probes}))
      for (const [i,p] of samples.slice(0,2).entries()) {
        const numbers=[p.actual,p.expected,p.gradient].every(Number.isFinite);
        if (!numbers||Math.abs(p.actual-p.expected)>1e-8*(1+Math.abs(p.expected))||p.gradient>1e-5)
          failures.push({scope,probe:i?"displaced":"initial",...p});
      }
    if (failures.length) differences.push({id,index,lid,active,old,failures});
  }
}
assert.ok(checked);
const corpus=load("corpus");
assert.deepEqual(corpus.map(c=>c.id),cases.filter(c=>c.source).map(c=>c.id));
const expectedStatus=new Map(cases.map(c=>[c.id,c.pins||c.id==="coincident"?"INFEASIBLE":"ok"]));
const unexpected=corpus.filter(c=>c.status!==expectedStatus.get(c.id)||c.status==="ok"&&
  (!(c.nodes>0)||c.panels!==(c.id==="cc03"?3:1)));
const inventory=load("inventory");
const registered=new Set(read("../../../contracts/particles.json").map(x=>x.uid));
assert.deepEqual(new Set(inventory.map(r=>r.uid)),registered);
const models=new Set(inventory.map(r=>r.model));
assert.deepEqual(models,new Set(readdirSync("contracts/models").filter(f=>f.endsWith(".json")).map(f=>read("../../../contracts/models/"+f).uid)));
assert.equal(new Set(inventory.map(r=>r.model+"/"+r.uid)).size,inventory.length);
for (const model of models) {
  const card=read("../../../contracts/models/"+model+".json");
  assert.deepEqual(new Set(inventory.filter(x=>x.model===model).map(x=>x.uid)),new Set(card.particles));
}
const mappings={models:models.size,particles:registered.size,memberships:inventory.length,
  fallbacks:inventory.filter(x=>x.fallback||x.flowFallback||!x.rid||!x.flow).map(x=>[x.model,x.uid])};
const matrix={};
const transport=new Map(corpus.map(c=>[c.id,c.status]));
for (const c of cases.filter(c=>c.card||!c.pins&&c.id.startsWith("cc03-"))) {
  const graph=load(c.id);
  assert.ok(graph.findings.every(x=>x.status!=="fail")&&graph.layout.status==="ok");
  if (c.id.startsWith("cc03-")) assert.ok(graph.checks.length===4&&graph.checks.every(x=>x.status==="pass"));
  if (c.card) transport.set(c.id,"ok");
}
for (const [group,ids] of Object.entries(read("matrix.json"))) {
  assert.ok(ids.length>0&&ids.every(id=>transport.has(id)),"Uncovered matrix group "+group);
  matrix[group]={total:ids.length,rendered:ids.filter(id=>transport.get(id)==="ok").length,
    expectedErrors:ids.filter(id=>expectedStatus.get(id)!=="ok"&&expectedStatus.get(id)===transport.get(id)).length};
}
const pdf=load("pdf-check");
assert.deepEqual(pdf.map(p=>p.name).sort(),cases.filter(c=>c.card||!c.pins&&c.id.startsWith("cc03-")).map(c=>c.id).sort());
const print=pdf.every(p=>p.paths>0&&p.pageError<=.05&&p.inkError<=.05);
const bytes=file=>{
  const b=readFileSync("dist/"+file);
  return {raw:b.length,gzip6:gzipSync(b,{level:6}).length};
};
const core=bytes(budget.bundle);
const size=core.raw<=budget.raw&&core.gzip6<=budget.gzip6;
const bench=load("studio-bench");
const performance=[];
for (const browser of ["chromium","webkit"]) for (const {width} of budget.profiles) {
  const entries=bench.filter(r=>r.browser===browser&&r.width===width);
  assert.equal(entries.length,2);
  const [a,b]=["previous.js",budget.bundle].map(file=>entries.find(r=>r.file===file));
  assert.equal(a.version,b.version);
  for (const item of [a,b]) assert.deepEqual({raw:item.raw,gzip6:item.gzip6},item===a?{raw:budget.raw,gzip6:budget.gzip6}:core,"Re-run bench.mjs after build");
  for (const r of [a,b]) for (const name of ["cold","redraw","move"]) {
    const values=r.samples[name].slice().sort((u,v)=>u-v);
    assert.equal(values.length,budget.samples);
    assert.ok(values.every(v=>Number.isFinite(v)&&v>=0));
    assert.equal(r[name==="cold"?"firstMs":name+"Ms"].p95,values[Math.ceil(.95*values.length)-1]);
  }
  const metrics=r=>[r.firstMs.p95,r.redrawMs.p95,r.moveMs.p95];
  assert.ok([...metrics(a),...metrics(b)].every(x=>Number.isFinite(x)&&x>=0));
  performance.push({browser,width,version:a.version,baseline:metrics(a),studio:metrics(b),
    withinBaseline:metrics(b).every((v,i)=>v<=metrics(a)[i])});
}
const passed=!mappings.fallbacks.length&&print&&size&&!unexpected.length&&!differences.length&&!errors.length&&performance.every(p=>p.withinBaseline);
console.log(JSON.stringify({passed,core,size,print,mappings,transportByGroup:matrix,corpus:corpus.length,unexpected,
  diagnostics:corpus.filter(c=>c.diagnostics?.length).map(({id,diagnostics})=>({id,diagnostics})),
  extraPassivePoints:runs.filter(r=>r.passive).map(({id,index,passive})=>({id,index,passive})),
  metrics:["firstP95","redrawP95","moveP95"],performance,checked,applicable,guardChecks,matched:checked-differences.length,
  mismatched:differences.length,excluded,errors,differences},null,2));
if (!passed) process.exitCode=1;
