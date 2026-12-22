import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {prepare,solve,compileEnergy,balance,sample,projector} from "../src/layout/index.ts";
import {predict} from "../src/layout/experimental.ts";
import {fromDSL,toProblem} from "../src/semantics/index.ts";
import {schemas} from "../scripts/layout-contracts/schema.ts";
const read=(s:string)=>JSON.parse(readFileSync(s+".json","utf8"));
const cases=read("test/fixtures/baseline/cases");
const problem=(id:string)=>toProblem(fromDSL(cases.find((c:{id:string})=>c.id===id).source));
const library=schemas.library.parse(read("contracts/layout/packs/classic.library"));
const profile=schemas.profile.parse(read("contracts/layout/packs/classic.profile"));
function ok(r:ReturnType<typeof solve>) {
  assert.equal(r.status,"ok",r.status==="error"?r.message:"");
  return schemas.result.parse(r).status==="ok"?r:assert.fail();
}
test("LC-04 analytic and one-sided gradients, exact culling and monotone accepted steps",()=>{
  const s=prepare(problem("annihilation"),{library,profile});
  const ties=projector(s,library,profile,true),q=ties.seed.map((x,i)=>x+(i%5)*.043);
  const terms=compileEnergy(s,library,profile,profile.params);
  const before=q.slice();
  assert.ok(terms.some(t=>t.analytic));
  const a=sample(terms,q,1e-6,ties.locked),b=sample(terms,q,1e-6,ties.locked,true,true);
  assert.deepEqual(a,sample(terms,q,1e-6,ties.locked,true,false,false));
  assert.deepEqual(q,before);
  assert.equal(a.value,b.value);
  assert.ok(a.grad.every((g,i)=>Math.abs(g-b.grad[i])<.001));
  const result=balance(q,terms,profile.solver,{...profile.limits},ties);
  assert.ok(result.energy<a.value);
  assert.equal(result.steps.length,result.iterations);
  assert.ok(result.steps.every(step=>step>0));
  assert.deepEqual(q,before);
});
test("LC-04 incompatible automatic ties, manual placement and budget fail atomically",()=>{
  const p=problem("annihilation");
  p.vertices.find(v=>v.id==="a")!.fixed={x:0,y:0};
  p.vertices.find(v=>v.id==="b")!.fixed={x:40,y:4};
  for (const [result,code] of [
    [solve(p),"PIN_CONFLICT"],
    [solve(p,{mode:"manual"}),"INVALID_INPUT"],
    [solve(problem("box"),{profile:{...profile,limits:{...profile.limits,totalIterations:1}}}),"LIMIT_EXCEEDED"],
    [solve(problem("coincident")),"INFEASIBLE"],
    [solve(p,{mode:"gnn",positions:{}}),"INVALID_INPUT"],
  ] as const) {
    assert.equal(result.status,"error");assert.equal(result.code,code);
    assert.ok(!("points" in result));schemas.result.parse(result);
  }
});
test("LC-05–09 replay, rejection, trace, declared order, cycle and path endpoint identity",()=>{
  const seen=new Set<string>();
  for (const name of ["parallel","self","cc03-z","swap-win","swap-tie","box","triangle","plane","vacuum","hidden","bend","fusion","decay"]) {
    const p=problem(name);
    if (name==="swap-tie") footprints(fromDSL(cases.find((c:{id:string})=>c.id===name).source),p,()=>0);
    if (name==="plane") p.options.planeFirst=true;
    const r=ok(solve(p));
    assert.deepEqual(r,solve({...p,vertices:[...p.vertices].reverse(),edges:[...p.edges].reverse()}));
    for (const record of r.trace) {
      if (record.status==="rejected") assert.deepEqual(record.moved,[]);
      seen.add(record.lid+"."+record.status);
    }
    assert.equal(r.routes.length,p.edges.filter(e=>e.participation==="visible").length);
    for (const {id,geometry:g} of r.routes) {
      const e=p.edges.find(e=>e.id===id)!;
      assert.deepEqual(g.start,r.points.find(v=>v.id===e.from)!.at);
      assert.deepEqual(g.segments[g.segments.length-1]?.to,r.points.find(v=>v.id===e.to)!.at);
    }
  }
  for (const s of ["204.rejected","205.accepted","209.accepted","209.rejected","214.rejected","222.accepted","223.accepted"])
    assert.ok(seen.has("l000"+s),s);
});
test("LC-09 and RC-11–12 pin precision across grid lattices and optional inference",()=>{
  const p=problem("partial-pin"),a=p.vertices.find(v=>v.id==="a")!;
  assert.ok(a.fixed);
  for (const cells of [5,10,20] as const) {
    const r=ok(solve({...p,options:{grid:{kind:"engineering",cells}}}));
    for (const v of r.points) {
      if(v.id==="a") assert.deepEqual(v.at,a.fixed);
      else for (const x of Object.values(v.at)) assert.ok(Math.abs(x*cells/p.pitch-Math.round(x*cells/p.pitch))<1e-8);
    }
  }
  for (const degrees of [22.5,45,60]) for (const forks of ["diagonal","corner"])
    assert.deepEqual(ok(solve({...p,options:{grid:{kind:"direction",degrees,forks}}})).points.find(v=>v.id==="a")!.at,a.fixed);
  for (const mode of ["gnn","voronoi","voronoi-particles"] as const) {
    const e=solve(p,{mode});assert.equal(e.status,"error");assert.equal(e.code,"UNSUPPORTED");
    const result=ok(solve(p,{mode,predict}));
    assert.deepEqual(result.points.find(v=>v.id==="a")!.at,a.fixed);
    assert.deepEqual(result,solve(p,{mode,predict}));
  }
});
test("LC-10 ablations keep primary positions and report bounded ordered shifts",()=>{
  const p=problem("annihilation"),ref=ok(solve(p)),r=ok(solve({...p,options:{why:true}}));
  assert.deepEqual(r.points,ref.points);
  assert.ok(r.why.length>0);
  for (const e of p.edges) {
    const list=r.why.filter(t=>t.edge===e.id);
    assert.ok(list.length<=profile.diagnostics.limit);
    assert.ok(list.every((t,i)=>t.shift>profile.diagnostics.minShift&&(!i||t.shift<=list[i-1].shift)));
  }
});

test("LC-05,06 beam levels, common decay selection and deterministic order",()=>{
  const s=prepare(problem("annihilation"),{library,profile});
  assert.equal(s.select({relation:"edge",all:["beamLevel"]}).length,0);
  assert.equal(s.select({relation:"pair",all:["incoming"]},["inside","outside"]).length,0);
  assert.equal(s.select({relation:"pair",all:["preferred"]}).length,1);
  assert.equal(s.select({relation:"neighbours",all:["opening"]})[0].facts.openingScale,1.75);
  const single=prepare(toProblem(fromDSL("i -- a -- f\na -- g")));
  assert.equal(single.select({relation:"edge",all:["beamLevel"]}).length,1);
  const scattering=prepare(problem("cc03-nu"));
  assert.equal(scattering.select({relation:"pair",all:["incoming"]},["inside","outside"]).length,1);
  assert.equal(scattering.select({relation:"pair",all:["commonDecay"]}).length,0);
});

test("LC-09 authored angles, looseness and loop reach are preserved in point space",()=>{
  const manual=(edge:string)=>ok(solve(toProblem(fromDSL("a at (0,0)\nb at (2,0)\n"+edge),{pitch:50}),{mode:"manual"})).routes[0].geometry.segments[0];
  const c=manual("a -- [out=90, in=90, looseness=2] b");
  assert.equal(c.op,"cubic");
  assert.ok(Math.abs(c.c1.x)<1e-8&&Math.abs(c.c2.x-100)<1e-8);
  assert.ok(Math.abs(c.c1.y-78.3)<1e-8&&Math.abs(c.c2.y-78.3)<1e-8);
  const loop=manual("a -- [loop, out=135, in=45, min distance=2cm] a");
  assert.equal(loop.op,"cubic");
  assert.ok(loop.c1.x<0&&loop.c2.x>0&&loop.c1.y>0);
  assert.equal(manual("a -- [half left, looseness=1.8] b").op,"cubic");
});
test("LC-05,06 elastic stiffness depends on beam and cascade roles, never pinning or depth alone",()=>{
  const terms=["cc03-gamma","cc03-nu"].flatMap(id=>{
    const p=problem(id);
    p.vertices.find(v=>v.role==="in")!.fixed={x:0,y:0};
    return prepare(p,{library,profile}).select({relation:"edge",all:["elastic"]});
  });
  assert.ok(terms.some(t=>t.facts.depth>0));
  for (const {facts} of terms) {
    assert.equal(facts.cascadeProduct,0);
    assert.equal(facts.between,0);
    assert.equal(facts.flexibleLeg,facts.leg);
  }
});

test("LC-05 excluded-only endpoints retain identity without changing the active layout",()=>{
  const p=problem("hidden"),s=prepare(p,{library,profile});
  assert.deepEqual(s.passive,["x"]);
  const x=s.points.findIndex(v=>v.id==="x");
  assert.ok(compileEnergy(s,library,profile,profile.params).every(t=>!t.dependencies.includes(2*x)));
  const bare=ok(solve(toProblem(fromDSL("i -- a -- f"))));
  const full=ok(solve(p));
  assert.deepEqual(full.points.filter(v=>v.id!=="x"),bare.points);
  assert.deepEqual(full.routes,bare.routes);
  p.vertices.find(v=>v.id==="x")!.fixed={x:18,y:20};
  assert.deepEqual(ok(solve(p)).points.find(v=>v.id==="x")!.at,{x:18,y:20});
  p.vertices.find(v=>v.id==="x")!.radius=5;
  assert.deepEqual(prepare(p).passive,[]);
});

test("LC-05 time flow distinguishes intermediate lines, explicit virtuality and chain depth",()=>{
  const p=toProblem(fromDSL("i -- a -- b -- c -- d -- f1\na -- f2\nb -- f3\nc -- f4"));
  const flow=()=>prepare(p,{library,profile}).select({relation:"edge",all:["timed"]});
  const middle=flow().find(t=>t.slots.late==="b")!;
  assert.equal(middle.facts.intermediate,1);
  assert.equal(middle.facts.virtual,0);
  assert.equal(middle.facts.deeper,1);
  assert.equal(flow().find(t=>t.slots.late==="c")!.facts.emitted,1);
  for(const e of p.edges) if(!e.to.startsWith("f")) e.tags=["heavy"];
  const chain=flow();
  assert.equal(chain.find(t=>t.slots.late==="b")!.facts.heavyAhead,2);
  assert.equal(chain.find(t=>t.slots.late==="b")!.facts.intermediate,0);
  assert.equal(chain.find(t=>t.slots.late==="d")!.facts.heavyAhead,0);
});

test("LC-05 angular clearance follows a moving fan and counts both self-loop ends",()=>{
  const p=problem("self");
  const loop=p.edges.find(e=>e.from===e.to)!;
  loop.tags=["wide"];
  const s=prepare(p,{library,profile});
  const [fan]=compileEnergy(s,library,profile,profile.params).filter(t=>t.lid==="l000010"&&t.binding.relation==="fan");
  assert.equal((fan.binding.slots.rays as string[]).filter(id=>id===loop.from).length,2);
  const q=new Float64Array(s.points.flatMap(({id})=>[id==="i"?-1:id==="f"?1:0,0]));
  const energy=(...angles:number[])=>4*profile.params.clearance*angles.reduce((sum,x)=>sum+(x*Math.PI/180)**2,0);
  assert.ok(Math.abs(fan.sample(q)-energy(40,32.5))<1e-9);
  const f=s.points.findIndex(x=>x.id==="f")*2;
  q[f]=0;q[f+1]=1;
  assert.ok(Math.abs(fan.sample(q)-energy(40))<1e-9);
  q[f+1]=-1;
  assert.ok(Math.abs(fan.sample(q)-energy(40))<1e-9);
});

test("LC-05 line labels have their own clearance, side and external support axes",()=>{
  const p=problem("annihilation");
  const edge=p.edges.find(e=>e.from==="a"&&e.to==="b")!;
  edge.labelRadius=12;
  const leg=p.vertices.find(v=>v.id==="i1")!;
  leg.labelRadius=8;
  function cost(side:"left"|"right") {
    edge.labelSide=side;
    const s=prepare(p,{library,profile});
    const terms=compileEnergy(s,library,profile,profile.params).filter(t=>t.lid==="l000010"&&
      t.binding.features.includes("labelA")&&t.binding.slots.b===leg.id);
    assert.equal(terms.length,1);
    assert.equal(terms[0].active.length,3);
    const q=new Float64Array(s.points.flatMap(({id})=>id==="i1"?[.5,.5]:id==="b"?[1,0]:[0,0]));
    const locked=Array.from(q,()=>false);
    const run=(prune:boolean)=>sample(terms,q,1e-6,locked,true,true,prune);
    assert.deepEqual(run(true),run(false));
    return run(true).value;
  }
  assert.ok(cost("right")>cost("left"));
});

test("LC-06 the live solver refines a reflected branch only for inverted declarations",()=>{
  for (const sign of [-1,1]) {
    const problem=toProblem(fromDSL("in: i\nout: f1 f2\ni -- a\na -- f1\na -- f2"),{vertices:{
      f1:{initial:{x:80,y:sign*30}},f2:{initial:{x:80,y:-sign*30}},
    }});
    const result=ok(solve(problem)),turn=result.trace.find(t=>t.lid==="l000207")!;
    assert.equal(turn.status,sign<0?"accepted":"skipped");
    if (sign<0) {
      assert.equal(turn.before.inversions,1);
      assert.equal(turn.after.inversions,0);
      assert.ok(turn.iterations>0);
    }
    const y=(id:string)=>result.points.find(p=>p.id===id)!.at.y;
    assert.ok(y("f1")>y("f2"));
  }
});

import {footprints} from "../src/semantics/footprints.ts";
test("LC-08 each discrete operation commits and rolls back, including a single incoming replay",()=>{
  // A stricter card can veto any candidate. Requiring a better score can
  // exercise rollback even when the default heuristic always improves.
  for (const [n,name] of ["swap-win","annihilation","oblique-box","ordered","outward","cc03-z","arcs","annihilation","annihilation","swap-tie","swap-win"].entries()) {
    const lid="l000"+(204+n);
    const graph=fromDSL(name==="ordered"?"in: i\nout: f1 f2\ni -- a\na -- f1\na -- f2":cases.find((c:{id:string})=>c.id===name).source);
    const p=toProblem(graph,name==="ordered"?{vertices:{f1:{initial:{x:80,y:-30}},f2:{initial:{x:80,y:30}}}}:{});
    footprints(graph,p,()=>0);
    p.options.planeFirst=lid==="l000211"||lid==="l000205";
    const active=profile.pipeline.filter(x=>lid!=="l000214"||x.lid!=="l000204");
    const solveWith=(pipeline:typeof active,lib=library)=>ok(solve(p,{profile:{...profile,pipeline},library:lib}));
    const yes=solveWith(active);
    const won=yes.trace.find(t=>t.lid===lid&&t.status==="accepted");
    assert.ok(won,lid);
    assert.ok(won.moved.length&&Number.isFinite(won.before.crossings)&&Number.isFinite(won.after.crossings),lid);
    if (lid==="l000214") assert.ok(won.after.crossings!<won.before.crossings!);
    const strict=structuredClone(library);
    strict.operations.find(o=>o.lid===lid)!.accept.push({metric:lid==="l000208"?"inversions":"inside",test:"decrease"});
    const no=solveWith(active,strict),without=solveWith(active.filter(x=>x.lid!==lid));
    assert.ok(no.trace.some(t=>t.lid===lid&&t.status==="rejected"&&!t.moved.length),lid);
    assert.deepEqual(no.points,without.points,lid);
    assert.deepEqual(no.routes,without.routes,lid);
    assert.ok(no.trace.filter(t=>t.lid==="l000214").length<=1);
  }
});
test("LC-09 vacuum arcs include partners and retain an explicit bend",()=>{
  const g=fromDSL(cases.find((c:{id:string})=>c.id==="arcs").source);
  const p=toProblem(g);footprints(g,p,()=>0);
  const result=ok(solve(p));
  assert.equal(result.routes.filter(r=>r.geometry.segments[0].op==="arc").length,4);
  const authored=p.edges.find(e=>e.bend)!;
  const path=result.routes.find(r=>r.id===authored.id)!.geometry;
  const seg=path.segments[0];assert.ok(seg.op==="arc");
  assert.ok(Math.abs(seg.rx-Math.hypot(seg.to.x-path.start.x,seg.to.y-path.start.y)/2)<1e-7);
});
