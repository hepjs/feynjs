import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync,readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { parse } from "../src/parse/parse.ts";
import { fromDiagram, fromDSL, fromPhysics, mapper, prepare, registry, SemanticError, toProblem } from "../src/semantics/index.ts";
import { schemas, type Problem } from "../scripts/layout-contracts/schema.ts";
import { relations } from "../scripts/layout-contracts/protocol.ts";
import { compile } from "../src/graphics/compile.ts";

const json=(path:string)=>JSON.parse(readFileSync(path+".json","utf8"));
const fx=(path:string)=>json("test/fixtures/"+path);
const source=(name:string):string=>fx("baseline/cases").find((c:{id:string})=>c.id===name).source;
const beta=json("contracts/beta-decay");
const cards=readdirSync("contracts/models").filter(f=>f.endsWith(".json")).map(f=>json("contracts/models/"+f.slice(0,-5)));
const catalog={...beta,...json("contracts/quantum-numbers"),models:[...beta.models,...cards],
  particles:[...beta.particles,...json("contracts/particles")]};
const book=registry(catalog);
const context={book,model:"sm",aliases:{gamma:"a"}};
const bindings=fx("render-contracts/bindings"), library=json("contracts/render/packs/basic.library");
const classic={library:fx("layout-contracts/classic.library"),profile:fx("layout-contracts/classic.profile")};
const select=mapper(book,bindings,library);
const query={input:"path",uid:"u000038",model:"sm"} as const;
const error=(code:string)=>(e:unknown)=>e instanceof SemanticError && e.code===code;

test("RC-09 CC03 all-incoming field matches, directed lines and independent charge evidence",()=>{
  for (const [name,mediator,interaction] of [["gamma","a","V_98"],["z","Z","V_107"],["nu","ve","V_113"]]) {
    const g=fromDSL(source("cc03-"+name),context);
    assert.equal(g.edges.length,9);
    assert.equal(g.edges.find(e=>e.from==="a"&&e.to==="b")!.uid,book.scope("sm").resolve(mediator).uid);
    assert.equal(g.edges.find(e=>e.from==="ep")!.flow,-1);
    assert.equal(g.checks.length,4);
    assert.ok(g.checks.every(c=>c.status==="pass"));
    assert.deepEqual(g.checks.find(c=>c.vertex==="a")!.interactions,[interaction]);
    assert.deepEqual(g.findings.map(f=>f.status),Array(4).fill("pass"));
    const t=prepare(toProblem(g),classic,book);
    assert.deepEqual(t.spines.map(p=>p.points),name==="nu"?[["a","b"]]:[]);
    assert.equal(t.select({relation:"branchPair",all:["complete"]}).length,1);
  }
  const bad=fromDSL(source("cc03-z").replace("mu [mu+]","mu [mu-]"),context);
  assert.equal(bad.checks.find(c=>c.vertex==="wp")!.status,"fail");
  assert.ok(bad.findings.some(f=>f.status==="fail"));
});

test("RC-09 MadGraph plugin interchange 1, independent flow, momentum and traversal",()=>{
  const src="% feynjs-interchange 1\nin: i1 i2\ni1 -- [e-, rmomentum=k] v\ni2 -- [e+] v\nv -- [a] f3";
  const g=fromDSL(src,context);
  assert.equal(g.source,"madgraph");
  assert.equal(g.checks[0].status,"pass");
  const e=g.edges.find(e=>e.from==="i1")!;
  assert.deepEqual([e.drawing,e.flow,e.momentum?.direction,e.momentum?.label],[1,1,-1,"k"]);
  const reversed=fromDSL(src.replace("i2 -- [e+] v","v -- [e+] i2"),context);
  assert.equal(reversed.checks[0].status,"pass");
  assert.equal(reversed.edges.find(e=>e.to==="i2")!.flow,1);
  assert.throws(()=>fromDSL(src.replace("interchange 1","interchange 2")),/Unsupported/);
  assert.equal(fromDSL("e+ e- > mu+ mu-").checks[0].status,"unavailable");
  assert.equal(fromDSL("in: i\ni -- v -- f",context).checks[0].status,"undetermined");
});

test("RC-09 parallel edge identities survive reordering, DSL names round-trip, styles do not assign physics",()=>{
  const a="a1 -- [fermion, momentum=p] v'\na1 -- [gluon, momentum=q] v'";
  const g=fromDSL(a);
  assert.deepEqual(g,fromDSL(a.split("\n").reverse().join("\n")));
  assert.equal(new Set(g.edges.map(e=>e.id)).size,2);
  assert.ok(g.edges.every(e=>!e.tags?.length && !e.uid && e.flow===null));
  assert.deepEqual(g.vertices.map(v=>v.name).sort(),["a1","v'"]);
  assert.deepEqual(toProblem(g),toProblem(fromDSL(a.replace("fermion","scalar"))));
  assert.throws(()=>toProblem(g,{edges:{[g.edges[0].id]:JSON.parse('{"uid":"forged"}')}}),/override/);
});

test("RC-09 both proton definitions retain group evidence without asserting interaction validity",()=>{
  const a=fromPhysics(book,"nucleon-eft",{example:"beta-nucleon"});
  const b=fromPhysics(book,"valence-quarks",{example:"beta-valence"});
  for (const g of [a,b]) {
    assert.ok(g.checks.every(c=>c.status==="unavailable"));
    assert.ok(g.findings.length && g.findings.every(c=>c.status==="pass"));
  }
  assert.ok(a.edges.some(e=>e.uid==="proton-effective"));
  assert.ok(b.groups.some(g=>g.uid==="proton-valence"));
  assert.equal(b.findings.filter(f=>f.boundary.startsWith("group:")).length,2);
  const t=prepare(toProblem(b),classic,book);
  assert.deepEqual(t.rails.map(r=>r.path),[["i3","v","f3"]]);
  assert.equal(t.select({relation:"group",all:["outgoing","adjacent"]}).length,2);
  for (const [model,id] of [["sm","V_108"],["mssm-slha2","V_236"]]) {
    const g=fromPhysics(book,model,{interaction:id});
    assert.ok(g.checks[0].interactions.includes(id));
    assert.equal(g.requestedInteraction,id);
  }
});

test("RC-10 complete reference pack matches the independent all-model inventory",()=>{
  const inventory=JSON.parse(execFileSync(process.execPath,["scripts/baseline/inventory.mjs"],{encoding:"utf8",maxBuffer:8<<20}));
  assert.equal(inventory.cards.length,cards.length);
  for (const c of inventory.cards) for (const l of c.lines) for (const view of ["diagram","flow"]) {
    const match=select({model:c.model,uid:l.uid,input:"path",view});
    assert.equal(match.rule,l[view].rule);
    assert.equal(match.rid,l[view].rid);
    assert.equal(match.fallback,!!l[view].reason);
  }
  assert.equal(select({model:"valence-quarks",uid:"proton-valence",input:"region"}).rid,"r000006");
  assert.equal(select({model:"nucleon-eft",uid:"proton-effective",input:"path"}).rid,"r000005");
});

test("RC-10 exact PID values, sparsity, precedence and stable explanation",()=>{
  const b=structuredClone(bindings);
  b.rules.push({id:"high",priority:999,input:"path",view:"paper",match:{by:"default"},rid:"r000002"},
    {id:"specific",priority:1,input:"path",match:{by:"properties",all:[{pid:"p001",equals:"4/6"}]},rid:"r000003"});
  const u={...query,view:"paper",uid:"u000022"};
  const pick=mapper(book,b,library);
  assert.equal(pick(u).rule,"specific");
  assert.deepEqual(pick(u),mapper(book,{...b,rules:b.rules.reverse()},library)(u));
  assert.equal(pick({...query,view:"paper"}).rule,"electron");
  const fall=pick({input:"path",model:"nucleon-eft",uid:"neutron-effective"});
  assert.deepEqual(fall.missing,["p003"]);
  assert.equal(fall.fallback,true);
  assert.equal(pick({...query,rid:"r000003"}).reason,"explicit");
  assert.throws(()=>pick({...query,rid:"r000004"}),error("INPUT_MISMATCH"));
  assert.throws(()=>pick({...query,rid:"r999999"}),error("MISSING_REF"));
  assert.throws(()=>pick({...query,model:"valence-quarks",rid:"r000001"}),error("INVALID_SELECTOR"));
  assert.throws(()=>pick({...query,input:"point"}),error("MISSING_BINDING"));
  const tie={...b,rules:[...b.rules,{...b.rules.find((r:{id:string})=>r.id==="electron"),id:"dup"}]};
  assert.throws(()=>mapper(book,tie,library)(query),e=>error("AMBIGUOUS_BINDING")(e) && /dup, electron/.test(String(e)));
  for (const all of [[{pid:"p002",equals:"1/3"}],[{pid:"p003",equals:0}],[{pid:"p999",equals:0}],
    [{pid:"p002",equals:0},{pid:"p002",equals:1}]]) {
    assert.throws(()=>mapper(book,{...b,rules:[{...b.rules[0],match:{by:"properties",all}}]},library),error("INVALID_SELECTOR"));
  }
});

test("RC-10 decisions feed RC-04 without passing physics to the graphics compiler",async()=>{
  const job=fx("render-contracts/axis.job");
  job.calls[0].rid=select({...query,uid:"u000001"}).rid;
  const scene=await compile(job,library,json("contracts/render/packs/ink.theme"));
  assert.equal(scene.kind,"scene");
  assert.equal(scene.nodes[0].rid,"r000002");
});

test("LC-03 stable classic selector bindings, ranks, depth, active slots and explicit semantics",()=>{
  const p:Problem=fx("layout-contracts/decay.problem");
  const a=prepare(p,classic);
  assert.equal(a.rules.find(r=>r.lid==="l000208")!.matches.length,1);
  assert.equal(a.points.find(v=>v.id==="w")!.depth,1);
  assert.deepEqual(a.select({relation:"fork",where:[{slot:"parent",test:{pid:"p004",equals:6}}]}).map(b=>b.slots.root),["v"]);
  assert.equal(a.select({relation:"fork",where:[{slot:"parent",test:{pid:"p001",equals:0}}]}).length,0);
  for (const b of a.bindings) {
    const r=relations[b.relation];
    assert.ok(b.features.every(k=>r.features.includes(k)));
    assert.ok(Object.keys(b.slots).every(k=>k in r.slots));
    assert.ok(Object.keys(b.facts).every(k=>k in r.facts));
  }
  const b=prepare({...p,vertices:p.vertices.reverse(),edges:p.edges.reverse()},classic);
  assert.equal(JSON.stringify(a),JSON.stringify(b));
  assert.throws(()=>a.select({relation:"edge",all:["bogus"]}),/unknown feature/);
});

test("LC-03 disconnected, fixed and isolated points, pitch applied once, hidden vs guide",()=>{
  const p=toProblem(fromDSL(source("partial-pin")),{pitch:32,rowOverRank:2});
  const pt=prepare(p).points.find(x=>x.id==="a")!;
  assert.equal(pt.at.y,-0.123456*64);
  assert.deepEqual([pt.x,pt.y],[1.234567,0.123456*2]);
  const row=prepare(toProblem(fromDSL(source("isolated"))),classic);
  assert.deepEqual(row.points.map(v=>[v.x,v.y]),[[0,0],[1,0]]);
  const q=toProblem(fromDSL("a -- [hidden] b"));
  const h=prepare(q,classic);
  assert.equal(h.select({relation:"edge",all:["elastic"]}).length,0);
  assert.equal(h.activeComponents.length,2);
  q.edges[0].participation="guide";
  const g=prepare(q,classic);
  assert.equal(g.components.length,2);
  assert.equal(g.activeComponents.length,1);
  assert.equal(g.select({relation:"edge",all:["guide","elastic"]}).length,1);
  q.vertices[0].fixed={x:7,y:8};q.vertices[0].initial={x:9,y:10};
  assert.deepEqual(prepare(q).points[0].at,{x:7,y:8});
  assert.throws(()=>prepare({...q,edges:[{...q.edges[0],to:"missing"}]}),/Unknown vertex/);
  assert.throws(()=>prepare({...q,groups:[{id:"a",members:["a","b"],pad:0,minRadius:0}]}),/Duplicate/);
  assert.throws(()=>prepare(q,{...classic,profile:{...classic.profile,limits:{...classic.profile.limits,terms:1}}}),error("LIMIT_EXCEEDED"));
});

test("LC-03 self, parallel, split/rejoin, group rails and explicit arc",()=>{
  const solve=(text:string)=>prepare(toProblem(fromDSL(text)),classic);
  assert.equal(solve(source("self")).select({relation:"edge",all:["self"],none:["elastic"]}).length,1);
  assert.equal(solve(source("parallel")).select({relation:"edge",all:["parallel"]}).length,2);
  const joined=solve("in: i\ni -- v -- a -- z -- f\nv -- b -- z");
  assert.equal(joined.select({relation:"branchPair",all:["complete"]}).length,0);
  assert.equal(joined.cycles.length,1);
  const p=toProblem(fromDSL(source("loop-arc")));
  for (const e of p.edges) e.tags=[e.from==="c"||e.to==="c"?"boson":"fermion"];
  const arcs=prepare(schemas.problem.parse(p)).select({relation:"cycle",all:["arc"]});
  assert.deepEqual(arcs[0].slots.run,["a","b"]);
});

test("LC-03 replay every frozen Force run, reject unreviewed structural changes",()=>{
  const report=JSON.parse(execFileSync(process.execPath,["scripts/layout-contracts/compare.mjs"],{encoding:"utf8",maxBuffer:8<<20}));
  assert.equal(report.length,74);
  const deviations:Record<string,string[]>={self:["cycles"],styles:["external","cycles"],radiation:["spines"],
    nucleus:["external"],hidden:["vertices","ranks"]};
  for (const r of report) {
    const name=r.id.replace(/-collapsed$/,"");
    assert.deepEqual(Object.keys(r.delta),r.id==="hidden-collapsed"?["vertices","ranks","pins"]:deviations[name]??[],r.id);
    assert.ok(r.terms.length && r.terms.every((t:{lid:string})=>!!t.lid));
  }
});

test("RC-09 importer-supplied edge IDs, independent directions, and registry-confirmed conjugacy",()=>{
  const d=parse("in: i\ni -- [Z] v\nv -- [e-] l\nv -- [e+] r");
  const lines=d.edges.map((e,i)=>({...e,id:"line"+i,drawing:-1 as const,flow:null}));
  const g=fromDiagram({...d,edges:lines},context);
  assert.deepEqual(g,fromDiagram({...d,edges:[...lines].reverse()},context));
  assert.equal(g.edges[1].flow,null);
  assert.equal(g.edges[1].drawing,-1);
  assert.throws(()=>fromDiagram({...d,edges:[lines[0],lines[0]]},context),/duplicate/);
  const p=toProblem(g);
  assert.equal(prepare(p,classic,book).select({relation:"pair",all:["conjugate"]}).length,1);
  assert.equal(prepare(p,classic).select({relation:"pair",all:["conjugate"]}).length,0);
  const line=p.edges.find(e=>e.id==="line2")!;
  line.uid="u000041";
  assert.equal(prepare(p,classic,book).select({relation:"pair",all:["conjugate"]}).length,0);
});

test("Runtime contracts accept UTF-8 inputs and reject duplicate keys, invalid sources, and unknown fields",()=>{
  const p=fx("layout-contracts/axis.problem");
  assert.deepEqual(prepare(Buffer.from(JSON.stringify(p))).points,prepare(p).points);
  assert.throws(()=>prepare(JSON.stringify(p).replace('"pitch":','"pitch":22,"pitch":')),error("INVALID_DOCUMENT"));
  assert.throws(()=>prepare({...p,extra:1}),error("INVALID_DOCUMENT"));
  assert.throws(()=>mapper(book,{...bindings,extra:true},library),error("INVALID_SELECTOR"));
  assert.throws(()=>registry({...beta,models:[{...beta.models[0],source:"wrong"}]}),/Invalid model source/);
});
