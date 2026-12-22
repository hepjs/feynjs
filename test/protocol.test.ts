import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { schemas as layout } from "../scripts/layout-contracts/schema.ts";
import { protocol as layoutProtocol, relations } from "../scripts/layout-contracts/protocol.ts";
import { plan, evaluate, matches } from "../scripts/layout-contracts/check.ts";
import { activeAxes, loss } from "../scripts/layout-contracts/link.ts";
import { schemas as render, boundary, interfaceSchema } from "../scripts/render-contracts/schema.ts";
import { protocol as renderProtocol } from "../scripts/render-contracts/protocol.ts";
import { inspect, anchor, waveform, checkJob, checkResources } from "../scripts/render-contracts/check.ts";

const read = (path:string) => JSON.parse(readFileSync(path,"utf8"));
const l = (key:string) => read("test/fixtures/layout-contracts/"+key+".json");
const r = (key:string) => read("test/fixtures/render-contracts/"+key+".json");
const classic = () => layout.library.parse(l("classic.library"));
const profile = () => layout.profile.parse(l("classic.profile"));
const axis = () => layout.problem.parse(l("axis.problem"));
const near = (x:number,y:number) => assert.ok(Math.abs(x-y)<1e-12, x+" != "+y);

test("LC-02 and RC-03 generated signatures and host interface are reproducible", () => {
  assert.deepEqual(read("contracts/layout/v1/protocol.json"),layoutProtocol);
  assert.deepEqual(read("contracts/render/v1/protocol.json"),renderProtocol);
  assert.deepEqual(read("contracts/render/v1/interface.schema.json"),interfaceSchema());
  assert.equal(Object.keys(relations).length,17);
  assert.deepEqual(relations.fan.slots,{root:"point",rays:"set",cluster:"set"});
  assert.deepEqual(layoutProtocol.measurements.circularGaps.inputs,[["point","set"]]);
  const reference = JSON.parse(gunzipSync(readFileSync("test/fixtures/baseline/classic.json.gz")).toString());
  const lib = classic();
  assert.deepEqual(profile().params,reference.defaults);
  assert.deepEqual(lib.energy.map(c => [c.lid,c.family]),
    reference.catalog.map((row:{lid:string,family?:string}) => [row.lid,row.family ?? "order"]));
  assert.deepEqual([...lib.hard,...lib.operations].map(c => c.lid),Object.keys(reference.branches));
  assert.deepEqual(Object.keys(layoutProtocol.parameters).sort(),Object.keys(profile().params).sort());
});

test("LC-02 the entire library links, even if the request only uses two geometric points", () => {
  const lib = classic(), p = profile(), input = axis();
  const result = plan(lib,p,input);
  assert.ok(result.steps.length);
  assert.deepEqual(result.replay,[]);
  const first = lib.energy[0].terms[0];
  const reject = (edit: (term:typeof first) => void, message: RegExp) => {
    const copy = structuredClone(lib);
    edit(copy.energy[0].terms[0]);
    assert.throws(() => plan(copy,p,input),message);
  };
  reject(t => t.select.all=["massiveParent"],/unknown feature/);
  reject(t => t.select.none=["intoHub"],/contradictory/);
  reject(t => t.select.where=[{slot:"start",test:{tag:"forged",present:false}}],/unknown tag/);
  reject(t => t.select.where=[{slot:"bad",test:{uid:"test"}}],/unknown slot/);
  reject(t => t.slots=["start"],/signature/);
  reject(t => t.active=["unknown"],/active/);
  reject(t => t.active=["start","start"],/duplicate/);
  reject(t => t.target=["@stretch"],/unknown scalar/);
  reject(t => t.weight=["$lineLength"],/unit/);
  reject(t => t.target=["$margin","sinDeg"],/unit/);
  reject(t => t.target=[1,0,"/"],/non-finite/);
  reject(t => t.target=[0,1,-1,0.5,"pow","choose"],/non-finite/);
  reject(t => t.target=[2,3,4,"choose"],/condition/);
  reject(t => t.weight=[-1],/negative weight/);
  reject(t => t.weight=[1,2],/invalid expression/);
  reject(t => t.weight=["+"],/underflow/);
  reject(t => t.loss="saturate",/invalid loss/);
  reject(t => t.loss="chord",/angle/);
  const inputWithTag = axis();
  inputWithTag.edges[0].tags=["realToVirtual"];
  assert.throws(() => layout.problem.parse(inputWithTag));
  assert.throws(() => plan(lib,p,inputWithTag),/unknown tag/);
  const bad = classic();
  bad.hard[0].select={relation:"graph"};
  assert.throws(() => plan(bad,p,input),/signature/);
});

test("LC-02 scoped parameters, samples, dormant variants, finite one-shot replay", () => {
  const lib = classic(), p = profile(), input = axis();
  for (const name of ["lone","lineLength","inner","inward"]) {
    const copy = classic(), m = copy.energy[17].terms[0].measure;
    assert.ok(typeof m !== "string");
    m.samples[1].id = name;
    assert.throws(() => plan(copy,p,input),/shadowed/);
  }
  p.params.custom=1;
  assert.throws(() => plan(lib,p,input),/undeclared/);
  p.parameterUnits={custom:"lu"};
  assert.ok(plan(lib,p,input));
  p.parameterUnits.lineLength="scalar";
  assert.throws(() => plan(lib,p,input),/shadowed/);
  const variant = profile();
  variant.variants[0].set.finalPlane=["@fake"];
  assert.throws(() => plan(lib,variant,input),/unknown scalar/);
  const preset = profile();
  preset.params.planeFirst=1;
  input.options.planeFirst=false;
  assert.equal(plan(lib,preset,input).params.planeFirst,0);
  assert.equal(preset.params.planeFirst,1);
  const conflict = profile();
  conflict.variants.push(structuredClone(conflict.variants[0]));
  input.options.planeFirst=true;
  assert.throws(() => plan(lib,conflict,input),/invalid override/);
  input.vertices.forEach(v => delete v.fixed);
  const q = plan(lib,profile(),input);
  assert.equal(q.replay[0].action.op,"seed");
  assert.ok(!q.replay.some(op => op.action.op==="permute" && op.action.replay));
  const op = lib.operations.find(x => x.lid==="l000214")!;
  lib.operations.push({...op,lid:"l100000"});
  const again = profile();
  again.pipeline.push({lid:"l100000",require:["empty"]});
  assert.throws(() => plan(lib,again,input),/replay limit/);
});

test("LC-02 deg to rad only on residuals, one-sided losses, missing facts and free axes", () => {
  near(loss("square",179,-179,1,"deg"),(2*Math.PI/180)**2);
  near(loss("chord",270,0,3,"deg"),6);
  assert.throws(()=>loss("chord",1,0,1,"lu"));
  near(loss("linear",180,0,1,"deg"),-Math.PI);
  near(loss("ceiling",359,0,1,"deg"),0);
  near(loss("floor",-1,0,3,"lu"),3);
  near(loss("absoluteCeiling",-2,1,4,"scalar"),4);
  near(loss("saturate",1,1,1,"lu"),1/Math.sqrt(2));
  assert.throws(() => loss("saturate",1,0,1,"lu"));
  assert.throws(() => evaluate(["@missing"],{},{}));
  assert.throws(() => evaluate([90,"tanDeg"],{},{}));
  assert.throws(() => evaluate([0,0,"pow"],{},{}));
  assert.throws(() => evaluate(["$constructor"],{},{}));
  assert.equal(matches({relation:"edge",where:[{slot:"a",test:{pid:"p001",equals:0}}]},
    "edge",new Set(),new Map([["a",axis().edges[0]]])),false);
  const term = classic().energy[19].terms[0];
  const deps = new Map([["parent",[0]],["root",[1]],["leaf",[2,1]]]);
  assert.deepEqual(activeAxes(term,deps,[false,false,true,false,false,false]),[3,4,5]);
  delete term.active;
  assert.deepEqual(activeAxes(term,deps,[false,false,true,false,false,false]),[0,1,3,4,5]);
  deps.delete("parent");
  assert.throws(() => activeAxes(term,deps,[]));
});

test("RC-03 editor indexes an independent Scene by panel, call and repeated part in paint order", () => {
  const scene = render.scene.parse(r("review.scene"));
  const {parts,candidates} = inspect(scene);
  assert.equal(parts.size,2);
  assert.deepEqual(candidates(35,20),[
    ["right","e1","wire","ticks/0/mark"],["left","e1","wire","ticks/0/mark"],
  ]);
  assert.deepEqual(candidates(100,20),[]);
  const node = scene.nodes[1];
  assert.equal(node.text?.content.value,"A");
  node.panel="left";
  assert.throws(() => inspect(scene),/duplicate/);
  for (const part of ["ticks/00/mark","ticks/64/mark","ticks/1/2/mark","x/../y"]) {
    node.part=part;
    assert.throws(() => render.scene.parse(scene));
  }
  node.part="ticks/1";
  assert.throws(() => inspect(scene),/missing leaf/);
  node.opacity=0;
  assert.throws(() => render.scene.parse(scene));
});

test("RC-03 resource caps, font identity, shape origin and closed error responses", () => {
  const [manifest,request,result,error] = r("messages").map((d:unknown) => boundary.parse(d));
  const job = render.job.parse(r("job"));
  assert.equal(result.request,request.id);
  assert.equal(manifest.kind,"resources");
  for (const key of ["library","theme"]) assert.equal(manifest[key].sha256,
    createHash("sha256").update(readFileSync("test/fixtures/render-contracts/"+key+".json")).digest("hex"));
  checkResources(job,manifest,["plain"]);
  assert.throws(() => checkResources(job,manifest,["math"]),/MISSING_FONT/);
  assert.equal(error.code,"MISSING_FONT");
  assert.throws(() => boundary.parse({...error,pointer:"/bad~2key"}));
  assert.throws(() => boundary.parse({...error,nodes:[]}));
  assert.throws(() => boundary.parse({...request,url:"font.woff2"}));
  assert.throws(() => boundary.parse({...request,api:"outline-v2"}));
  assert.throws(() => boundary.parse({...manifest,extensions:["external"]}));
  assert.throws(() => boundary.parse({...manifest,limits:{leaves:100001}}));
  assert.throws(() => boundary.parse({...manifest,limits:{unknown:1}}));
  assert.throws(() => boundary.parse({...manifest,operators:"2.0.0"}));
  const leaf = r("review.scene").nodes[1];
  const translated = structuredClone(result.contours);
  for (const c of translated) for (const point of [c.start,...c.segments.flatMap((s: Record<string,unknown>) =>
    Object.values(s).filter(v=>typeof v==="object"))]) {
    point.x+=leaf.text.baseline.x;
    point.y+=leaf.text.baseline.y;
  }
  assert.deepEqual(translated,leaf.contours);
});

test("RC-03 path placement uses accumulated distance, outgoing knots and the original left normal", () => {
  const p = [{x:0,y:0},{x:1,y:0},{x:1,y:0},{x:1,y:3}];
  assert.deepEqual(anchor(p,.25,1,-1),{at:{x:0,y:0},tangent:{x:0,y:-1}});
  assert.deepEqual(anchor(p,.5,0,1).at,{x:1,y:1});
  assert.deepEqual(anchor(p,1,0,1).at,{x:1,y:3});
  assert.throws(() => anchor(p.slice(1,3),0,0,1),/degenerate/);
  for (const aspect of [undefined,.7]) {
    for (const t of [0,1]) assert.deepEqual(waveform(.01,3,t,2,aspect),{cycles:1,along:0,normal:0});
    assert.equal(waveform(5,2,.3,1,aspect).cycles,3);
  }
  const job = render.job.parse(r("axis.job")), lib = render.library.parse(r("library")), theme = render.theme.parse(r("theme"));
  const geometry = job.calls[0].geometry;
  assert.ok(geometry.kind==="path");
  geometry.segments[0]={op:"arc",to:geometry.start,rx:1,ry:1,large:false,ccw:true,angle:0};
  assert.throws(() => checkJob(job,lib,theme),/coincident arc/);
  lib.cards[0].parts[0].transform=[1,1,2,2,0,0];
  assert.throws(() => checkJob(job,lib,theme),/singular/);
});
