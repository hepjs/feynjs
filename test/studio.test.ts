import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {picture,fromDSL,registry,fromPhysics,writeSVG,writeTikZ,writePDF,hitIndex,page,frame,themes,
  movement,edit,installPack,library,bindings,mapper,typography,crossings} from "../src/studio/index.ts";
import {measureLabel} from "../src/typography/index.ts";
import {sceneData} from "../src/graphics/scene.ts";
const read=(s:string)=>JSON.parse(readFileSync(s+".json","utf8"));
const cases=read("test/fixtures/baseline/cases");
const source=(id:string)=>cases.find((c:{id:string})=>c.id===id).source as string;
const fixture=(id:string)=>read("test/fixtures/render-contracts/"+id);
const book=registry({schemaVersion:1,...read("contracts/quantum-numbers"),particles:read("contracts/particles"),
  models:["sm","mssm-slha2"].map(k=>read("contracts/models/"+k)),examples:[]});
const code=(id:string)=>(e:unknown)=>(e as {code?:string}).code===id;
test("RC-11–13 from matched CC03 vertices to SVG, no implicit layout for new theme",async()=>{
  for (const id of ["cc03-gamma","cc03-z","cc03-nu"]) {
    const g=fromDSL(source(id),{book,model:"sm",aliases:{gamma:"a"}});
    const p=await picture(g,{book});
    assert.ok(p.graph.checks.every(c=>c.status==="pass"));
    assert.ok(p.graph.findings.every(c=>c.status==="pass"));
    assert.equal(p.decisions.length,9);
    assert.ok(p.decisions.every(d=>!d.fallback));
    assert.deepEqual(p.diagnostics,[]);
    const q=await picture(g,{book,layout:p.layout,theme:themes.night});
    assert.equal(p.layout,q.layout);
    assert.deepEqual(p.graph,q.graph);
    assert.notDeepEqual(p.scene.nodes[0].paint,q.scene.nodes[0].paint);
    assert.equal(typeof writeSVG(q.scene),"string");
  }
  const pick=mapper(book,bindings.standard,library);
  const query={model:"mssm-slha2",uid:"u000052",input:"path" as const};
  assert.equal(pick(query).rid,"r000012");assert.equal(pick({...query,view:"flow"}).rid,"r000035");
  const g=fromPhysics(book,query.model,{interaction:"V_236",incoming:1});
  assert.ok((await picture(g,{book})).scene.nodes.some(n=>n.text?.content.value==="\\tilde g"));
});
test("RC-14,20,21,29 text outlines, font identity, PDF and TikZ use the same frame",async()=>{
  const engine=await typography(fixture("library"),fixture("theme"));
  assert.equal(engine.kind,"ready");
  const scene=engine.compile(fixture("job"));
  assert.equal(scene.kind,"scene");
  const node=scene.nodes.find(n=>n.text)!;
  assert.equal(node.text!.content.value,"\\tilde g");
  assert.ok(node.bounds.height>0&&Number.isFinite(node.text!.baseline.y));
  assert.match(String(writeSVG(scene)),/<title>\\tilde g<\/title>/);
  const pdf=writePDF([scene,scene]);
  assert.ok(pdf instanceof Uint8Array);
  const raw=new TextDecoder().decode(pdf);
  assert.match(raw,/\/Count 2/);assert.match(raw,/MediaBox \[0 0 240 100\]/);
  assert.doesNotMatch(raw,/\/Image/);assert.match(raw,/\/ActualText/);
  assert.match(String(writeTikZ(scene)),/x=1bp,y=1bp/);
  const bad=structuredClone(engine.manifest);
  bad.math!.font.sha256="0".repeat(64);
  const result=await typography(fixture("library"),fixture("theme"),bad);
  assert.equal(result.kind,"error");assert.equal(result.code,"RESOURCE_MISMATCH");
  for(const value of ["\\ell","{}^{238}\\mathrm{U}","\\frac{p_x}{\\bar{q}}"]) {
    const m=measureLabel({format:"math",value},11);
    assert.ok("advance" in m&&m.advance>0);
  }
  const m=measureLabel({format:"plain",value:"🧪"},11);
  assert.ok("code" in m&&m.code==="MISSING_GLYPH");
});
test("RC-15–17 compositions and special marks produce standalone Scenes",async()=>{
  for(const id of ["styles","decorations","bag","lifetime","detector","reaction","chain","decay","virtual","majorana"]) {
    const p=await picture(source(id),{theme:themes.mono});
    assert.ok(sceneData(p.scene).nodes.length>0,id);
    if(id==="decorations") assert.equal(p.job.calls.filter(c=>c.rid==="r000022").length,2);
    if(id==="lifetime") assert.ok(p.job.calls.some(c=>c.rid==="r000037"));
    if(id==="detector") assert.ok(p.job.calls.some(c=>c.rid==="r000032"));
  }
  const beta=registry(read("contracts/beta-decay"));
  for(const [model,example] of [["nucleon-eft","beta-nucleon"],["valence-quarks","beta-valence"]]) {
    const graph=fromPhysics(beta,model,{example}),p=await picture(graph,{book:beta});
    assert.ok(p.graph.findings.every(r=>r.status==="pass"));
    const q=await picture(graph,{book:beta,layout:p.layout,hideGroups:true,colorFlow:[graph.edges[0].id]});
    assert.deepEqual(p.graph,q.graph);
    assert.equal(p.job.calls.filter(c=>c.geometry.kind==="region").length,graph.groups.length);
    assert.ok(!q.job.calls.some(c=>c.geometry.kind==="region"));
  }
});
test("RC-18–19 multi-panel hit index, clipping, exact inverse and stale-patch rejection",async()=>{
  const input="a [hatched] -- b [dot]";
  const make=(panel:string)=>picture(input,{settings:{panel},caption:"Detector"});
  const a=await make("left"),b=await make("right");
  const both=page([a.scene,b.scene]);
  const hit=hitIndex(both.scene);
  for(const [i,s] of [a,b].entries()){
    const p=s.layout.points.find(v=>v.id==="b")!.at,o=both.offsets[i];
    const matches=hit({x:o.x+p.x,y:o.y+p.y});
    assert.ok(matches.length&&matches.every(n=>n.panel===s.layout.panel));
  }
  assert.throws(()=>page([a.scene,a.scene]));
  assert.deepEqual(frame(both.scene,1),both.scene);
  assert.equal(frame(both.scene,0).nodes.length,0);
  const patches=movement(a,"b",{x:72.102,y:-9.71},true,10);
  const moved=edit(a.graph,"left",patches);
  assert.deepEqual(moved.vertices.find(v=>v.id==="b")!.fixed,{x:1.8,y:-.2});
  assert.deepEqual(edit(moved,"left",patches,true),a.graph);
  assert.throws(()=>edit(moved,"left",patches));
  assert.throws(()=>edit(b.graph,"right",patches));
  assert.equal(movement(a,"a",{x:0,y:0},false).length,1);
});
test("RC-22 route crossings and RC-30 local references survive RID migration",async()=>{
  const p=await picture("a at (0,0)\nb at (1,1)\nc at (0,1)\nd at (1,0)\na -- b\nc -- d");
  assert.equal(crossings(p.layout).length,1);
  const incoming={...library,id:"local",cards:library.cards.filter(c=>["r000001","r000005"].includes(c.rid))};
  await assert.rejects(installPack(library,incoming,themes.paper),code("DUPLICATE_ID"));
  const installed=await installPack(library,incoming,themes.paper,{r000001:"r100001",r000005:"r100005"});
  const parts=installed.library.cards.find(c=>c.rid==="r100005")!.parts;
  assert.ok(parts[0].op==="use"&&parts[0].rid==="r100001");
  assert.ok(parts[1].op==="place"&&parts[1].rid==="r000004");
  await assert.rejects(installPack(library,{...incoming,schemaVersion:2},themes.paper),code("UNSUPPORTED_VERSION"));
});

import {documentView} from "../src/studio/index.ts";
import {spawnSync} from "node:child_process";
test("RC-17/18 projections share physical identities, Wilson loops and page geometry",async()=>{
  const lattice=await documentView(source("lattice"));
  assert.ok(lattice.scene.nodes.some(n=>n.owner.startsWith("wilsonloop")));
  assert.equal(lattice.scene.nodes.filter(n=>n.owner.startsWith("site")&&n.rid==="r000011").length,48);
  await assert.rejects(documentView(source("lattice").replace("8x6","3x2")),/outside lattice/);
  const a=await documentView(source("kinematic"));
  const b=await documentView(source("kinematic"),{projection:"transverse"});
  assert.deepEqual(a.panels[0].graph,b.panels[0].graph);
  assert.notDeepEqual(a.scene.nodes,b.scene.nodes);
  assert.ok(a.panels[0].diagnostics.some(d=>d.code==="SCHEMATIC_DIRECTION"));
  const panel=await documentView("--- first\na -- b\n--- second\na -- b",{columns:1});
  assert.deepEqual([...new Set(panel.scene.nodes.map(n=>n.panel))],["panel1","panel2"]);
});
test("RC-22 packaged CLI accepts JSON without a DOM and returns atomic diagnostics",()=>{
  function cli(format:string,input:string) {
    return spawnSync(process.execPath,["bin/feynjs.mjs","studio",format],{input,maxBuffer:8<<20});
  }
  const result=cli("inspect",JSON.stringify({source:source("annihilation"),options:{theme:"mono"}}));
  assert.equal(result.status,0);
  const data=JSON.parse(result.stdout.toString()).panels[0];
  assert.equal(data.job.theme,"mono");
  assert.ok(data.parts.every((n:{owner:string})=>data.job.calls.some((c:{owner:string})=>c.owner===n.owner)));
  const request=JSON.stringify({catalog:read("contracts/beta-decay"),model:"nucleon-eft",example:"beta-nucleon"});
  assert.match(cli("pdf",request).stdout.toString("ascii",0,8),/^%PDF-1.7/);
  const bad=cli("svg",'{"schemaVersion":2}');
  assert.equal(bad.status,1);assert.equal(bad.stdout.length,0);
  assert.equal(JSON.parse(bad.stderr.toString()).kind,"error");
});

test("Exchange endpoints stay separated and the outgoing beams scatter in opposite directions",async()=>{
  const result=await picture(fromDSL(source("cc03-nu"),{book,model:"sm"}),{book});
  const positions=new Map(result.layout.points.map(v=>[v.id,v.at]));
  const a=positions.get("a")!,b=positions.get("b")!;
  assert.ok(a.y-b.y>result.problem.pitch*.35);
  assert.ok(Math.abs(a.x-b.x)<Math.abs(a.y-b.y));
  assert.ok(positions.get("wm")!.y>a.y&&positions.get("wp")!.y<b.y);
  const changed=structuredClone(result.graph);
  changed.vertices.find(v=>v.id==="a")!.fixed={x:80,y:100};
  await assert.rejects(picture(changed,{book,layout:result.layout}),/Stale route/);
});

test("Studio preserves DSL orientation, plane selection and explicit overrides",async()=>{
  const r=await picture(source("rotate"));
  const at=(id:string)=>r.layout.points.find(p=>p.id===id)!.at;
  assert.ok(Math.abs(at("a").x-at("b").x)<1e-8&&at("a").y<at("b").y);
  const p=await picture("layout: v2\nfinal plane: on\ni -- a -- f");
  assert.equal(p.problem.options.planeFirst,true);
  assert.equal((await picture("colours: bw\ni -- a -- f")).job.theme,themes.mono.id);
  assert.equal((await picture("colours: bw\ni -- a -- f",{theme:themes.night})).job.theme,themes.night.id);
});

test("RC-17/18 secondary markers, edge notes, and time steps survive scene replay",async()=>{
  for (const input of [source("detector"),source("reaction"),'i -- a -- f\nnote: i--a "beam" above']) {
    const p=await picture(input);
    assert.ok(!p.diagnostics.some(x=>x.code==="UNRESOLVED_NOTE"),input);
    assert.ok(p.job.calls.some(c=>c.rid==="r000030"));
  }
  const early=await picture(source("steps")),late=await picture(early.graph,{layout:early.layout,reveal:100});
  assert.deepEqual(early.scene.frame,late.scene.frame);
  assert.ok(early.job.calls.some(c=>c.opacity===.16));
  assert.ok(early.scene.nodes.some(n=>n.opacity===.16));
  assert.ok(!late.job.calls.some(c=>c.opacity===.16));
  assert.ok(writeSVG(early.scene).toString().includes('opacity="0.16"'));
  await assert.rejects(picture("reveal: -1\ni -- a -- f"));
});

test("RC-24 repeated redraw keeps isolated snapshots and a new pin invalidates geometry",async()=>{
  const input="i -- a -- z -- f";
  const a=await picture(input),snapshot=structuredClone(a.layout);
  a.layout.points[0].at.x=1e6;
  a.layout.routes.length=0;
  const b=await picture(input,{theme:themes.night});
  assert.deepEqual(b.layout,snapshot);
  const c=await picture(input+"\nz at (2.25,1.75)");
  assert.deepEqual(c.layout.points.find(p=>p.id==="z")!.at,{x:90,y:70});
  await assert.rejects(picture(input,{profile:{}}));
});

test("RC-14 diagonal placement clears a crowded exchange and preserves explicit offsets",async()=>{
  const p=await picture(source("swap-win"));
  assert.ok(!p.diagnostics.some(d=>d.code==="LABEL_OVERLAP"));
  const owner=p.job.calls.find(c=>c.label?.value==="V")!.owner;
  const forced=await picture(p.graph,{layout:p.layout,offsets:{[owner]:{x:0,y:0}}});
  assert.ok(forced.diagnostics.some(d=>d.owner===owner&&d.code==="LABEL_OVERLAP"));
});

test("RC-24 cached scenes retain exact anchors and untrusted copies are checked",async()=>{
  const input=source("annihilation");
  const first=await picture(input);
  const p=await picture(input+"\nb at (2.3,-0.25)");
  const q=await picture(input+"\nb at (-1.1,3.25)");
  assert.deepEqual(q.problem.vertices.find(x=>x.id==="b")!.fixed,{x:-44,y:130});
  assert.deepEqual(q.layout.points.find(x=>x.id==="b")!.at,{x:-44,y:130});
  assert.deepEqual(q.job.frame,q.scene.frame);
  assert.ok(Object.isFrozen(q.scene.nodes[0].contours[0].segments));
  assert.ok(Object.isFrozen(first.scene.nodes));
  const near=(x:number,y:number)=>assert.ok(Math.abs(x-y)<1e-9);
  for (const [i,node] of p.scene.nodes.entries()) {
    const moved=q.scene.nodes[i];
    assert.equal(node.owner,moved.owner);
    near(node.bounds.x-moved.bounds.x,136);
    near(node.bounds.y-moved.bounds.y,-140);
    for (const [j,c] of node.contours.entries()) {
      near(c.start.x-moved.contours[j].start.x,136);
      near(c.start.y-moved.contours[j].start.y,-140);
    }
  }
  const copy=structuredClone(q.scene);
  assert.equal(writeSVG(copy,{prefix:"check"}),writeSVG(q.scene,{prefix:"check"}));
  copy.nodes[0].owner='" onclick="alert(1)';
  assert.equal(typeof writeSVG(copy),"object");
  q.job.calls.length=0;
  const next=await picture(input+"\nb at (2.3,-0.25)");
  assert.deepEqual(next.scene,p.scene);
  assert.deepEqual(next.job,p.job);
  assert.notEqual(writeSVG(first.scene,{prefix:"first"}),writeSVG(first.scene,{prefix:"second"}));
});

import {migratePack,describeGraph} from "../src/studio/index.ts";
test("RC-30 offline pack upgrade, private references and atomic CLI errors",async()=>{
  const card={id:"r100040",name:"Visitor",input:"path",parts:[{op:"use",key:"body",ref:"r000001"}]};
  const pack={schemaVersion:0,kind:"library",id:"guest",cards:[card]};
  const upgraded=migratePack(JSON.stringify(pack));
  assert.equal(upgraded.schemaVersion,1);
  assert.equal(pack.cards[0].parts[0].ref,"r000001");
  assert.deepEqual((await installPack(library,pack,themes.paper)).added,["r100040"]);
  const cli=(input:string)=>spawnSync(process.execPath,["bin/feynjs.mjs","studio","pack"],{input,encoding:"utf8"});
  const result=cli(JSON.stringify(pack));
  assert.equal(result.status,0,result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).added,["r100040"]);
  for(const text of [JSON.stringify({...pack,cards:[card,card]}),JSON.stringify({...pack,script:"alert(1)"}),
    JSON.stringify(pack).replace('"id":"guest"','"id":"guest","id":"spoof"')]) {
    const bad=cli(text);assert.equal(bad.status,1);assert.equal(bad.stdout,"");
    assert.equal(JSON.parse(bad.stderr).kind,"error");
  }
  let called=false;
  assert.throws(()=>migratePack({...pack,get cards(){called=true;return [card];}}));
  assert.equal(called,false);
});
test("RC-15–18 color strands, envelope roles, detector annotations, captions and animation",async()=>{
  for (const theme of [themes.mono,themes.night,themes.paper]) {
    const p=await picture(source("flow"),{theme});
    const plain=await picture(p.graph,{layout:p.layout,theme,colorFlow:[]});
    assert.deepEqual(p.graph,plain.graph);
    assert.equal(p.job.calls.filter(c=>c.rid==="r000033").length,5);
    const backwards=p.job.calls.find(c=>c.rid==="r000040")!;
    assert.ok(p.job.calls.some(c=>c.owner===backwards.owner&&c.direction===-backwards.direction!));
    assert.ok(!p.job.calls.some(c=>c.rid==="r000003"));
    assert.equal(typeof writeSVG(p.scene),"string");
  }
  const cap=await picture(source("cap")),braces=await picture(source("arcs"));
  assert.ok(cap.job.calls.some(c=>c.rid==="r000031"));
  assert.equal(braces.job.calls.filter(c=>c.rid==="r000044").length,3);
  assert.ok((await picture(source("chain"))).layout.routes.some(r=>r.geometry.segments[0].op==="arc"));
  assert.equal((await picture(source("nucleus"))).job.calls.filter(c=>c.rid==="r000029").length,3);
  const text="--- Initial\ni -- [photon, converted] a [dot, pulse] -- f";
  const draw=(phase:number)=>documentView(text,{phase});
  const a=await draw(.2),b=await draw(.6);
  assert.deepEqual(a,await draw(.2));assert.notDeepEqual(a.scene,b.scene);
  assert.ok(Number.isFinite(a.baseline)&&a.scene.nodes.some(n=>n.text?.content.value==="Initial"));
  assert.equal(a.panels[0].job.calls.filter(c=>c.rid==="r000005").length,2);
  const description=describeGraph(a.panels[0].graph);
  assert.equal(description.owners.filter(o=>o.kind==="edge").length,2);
});

test("LC-10 completed figures keep exchanges and vacuum partners clear, but preserve deliberate crossing",async()=>{
  for(const id of ["arcs","vacuum","loop-arc","parallel","oblique-box","exchange-fan","swap-tie"]) {
    const p=await picture(source(id));
    assert.equal(crossings(p.layout).length,id==="swap-tie"?1:0,id);
    if(id==="parallel") assert.equal(p.layout.routes.filter(r=>r.geometry.segments[0].op==="arc").length,1);
  }
  assert.ok((await picture(source("why"))).layout.why.length);
  const flow=await picture(source("flow"));
  assert.equal(flow.job.calls.filter(c=>c.rid==="r000047").length,4);
  assert.deepEqual(flow.diagnostics,[]);
});
