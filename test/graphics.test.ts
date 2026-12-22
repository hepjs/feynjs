import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Resvg } from "@resvg/resvg-js";
import { apply, bounds, compile, indexScene, intersection, loadResources, measure, multiply,
  serializeScene, writeSVG } from "../src/graphics/index.ts";
import type { Curve, Failure, Job, Library, Point, Scene, Source } from "../src/graphics/index.ts";
import { schemas, boundary } from "../scripts/render-contracts/schema.ts";

const read=(name:string)=>readFileSync("test/fixtures/render-contracts/"+name+".json");
const fixture=(name:string)=>JSON.parse(read(name).toString());
const axis=():Job=>fixture("axis.job");
const library=():Library=>fixture("library");
const theme=read("theme");
const pt=(x:number,y:number)=>({x,y});
const near=(a:number,b:number,epsilon=1e-7)=>assert.ok(Math.abs(a-b)<=epsilon,a+" vs "+b);
function point(a:Point,b:Point,eps=1e-6) { near(a.x,b.x,eps);near(a.y,b.y,eps); }
function ok<T extends {kind:string}>(v:T|Failure):T {
  if (v.kind==="error") assert.fail(JSON.stringify(v));
  return v as T;
}
function error(value:unknown,code:string,pointer?:string) {
  const e=boundary.parse(value);
  assert.ok(e.kind==="error");
  assert.equal(e.code,code,JSON.stringify(e));
  if (pointer!==undefined) assert.equal(e.pointer,pointer);
  assert.ok(!("nodes" in e));
}
const setup=async (lib:Source=read("library"))=>ok(await loadResources(lib,theme));
const draw=async (job:Job,lib=library())=>ok(await compile(job,lib,theme));
const curve=(x:number,y:number):Curve=>({start:pt(0,0),segments:[{op:"line",to:pt(x,y)}]});

test("RC-04 exact bytes and pre-parse limits, escaped duplicates, version, strict fields",async()=>{
  const manifest=fixture("messages")[0];
  const engine=ok(await loadResources(read("library"),theme,manifest));
  error(await loadResources(read("library").toString()+" ",theme,manifest),"RESOURCE_MISMATCH","/library");
  error(engine.compile(String.raw`{"x":{"a":1,"\u0061":2}}`),"INVALID_DOCUMENT","/x/a");
  error(engine.compile(new Uint8Array([255])),"INVALID_DOCUMENT");
  error(engine.compile("[".repeat(65)+"]".repeat(65)),"LIMIT_EXCEEDED");
  error(engine.compile(" ".repeat(8*1024*1024+1)),"LIMIT_EXCEEDED");
  error(engine.compile({...axis(),schemaVersion:2}),"UNSUPPORTED_VERSION","/schemaVersion");
  error(engine.compile({...axis(),unknown:true}),"INVALID_DOCUMENT","/unknown");
  error(engine.compile({...axis(),frame:{...axis().frame,width:Infinity}}),"INVALID_DOCUMENT");
  const bad=fixture("axis.job");bad.calls[0].geometry.segments[0].to.x=1e9;
  error(engine.compile(bad),"INVALID_DOCUMENT");
  assert.deepEqual(engine.compile(axis()),fixture("axis.scene"));
});

test("RC-04 validates unreachable cards, transitive slots, DAG depth and multiplicative budgets",async()=>{
  const lib=library();
  lib.cards[0].parts=[{op:"use",key:"outer",rid:"r000012"}];
  error(await loadResources(lib,theme),"CYCLE");
  lib.cards[0].parts=[{op:"use",key:"outer",rid:"r000004"}];
  error(await loadResources(lib,theme),"INPUT_MISMATCH");
  lib.cards[0].parts=[{op:"use",key:"outer",rid:"r000099"}];
  error(await loadResources(lib,theme),"MISSING_REF");
  const a=library();
  a.cards[1].parts[0].transform=[1,1,1,1,0,0];
  error(await loadResources(a,theme),"INVALID_GEOMETRY","/cards/1/parts/0/transform");
  const b=library();
  for (let i=0;i<3;i++) b.cards.push({rid:"r00010"+i,input:"path",name:"repeat",parts:[
    {op:"use",key:"many",rid:i?"r00010"+(i-1):"r000001",repeat:{count:64,step:[1,0,0,1,0,1]}}]});
  error(await loadResources(b,theme),"LIMIT_EXCEEDED");
  const manifest=fixture("messages")[0];
  for (const limit of [{depth:1},{leaves:1}])
    error(await loadResources(read("library"),theme,{...manifest,limits:limit}),"LIMIT_EXCEEDED");
  error(await loadResources(library(),{...fixture("theme"),colors:{}}),"MISSING_REF");
  const ctx=await setup(), job=axis();
  job.calls[0].rid="r000005";
  error(ctx.compile(job),"MISSING_SLOT","/calls/0/direction");
  job.calls[0].direction=1;
  job.calls.push(job.calls[0]);
  error(ctx.compile(job),"DUPLICATE_ID","/calls/1/id");
});

test("RC-05 analytic lines, quadratic, circular arcs, full loops and affine composition",()=>{
  const path=measure({start:pt(1,1),segments:[{op:"line",to:pt(4,1)},{op:"line",to:pt(4,1)},{op:"line",to:pt(4,5)}]});
  assert.equal(path.length,7);
  point(path.at(3).tangent,pt(0,1));point(path.at(7).normal,pt(-1,0));
  const quad=measure({start:pt(0,0),segments:[{op:"quad",control:pt(.5,0),to:pt(1,1)}]});
  near(quad.length,Math.sqrt(5)/2+Math.asinh(2)/4);
  point(quad.at(Math.sqrt(2)/4+Math.asinh(1)/4).point,pt(.5,.25));
  const arc={op:"arc" as const,angle:0,large:false,ccw:true,rx:1,ry:1};
  const circle={start:pt(3,0),segments:[{...arc,to:pt(-3,0)},{...arc,to:pt(3,0)}]};
  const round=measure(circle);
  near(round.length,6*Math.PI);
  point(round.at(round.length/4).point,pt(0,3));
  assert.deepEqual(bounds(circle),{x:-3,y:-3,width:6,height:6});
  const long=measure({start:pt(1,0),segments:[{...arc,large:true,to:pt(0,1)}]});
  near(long.length,1.5*Math.PI);
  point(apply(multiply([1,0,0,1,10,5],[0,2,-3,0,0,0]),pt(2,3)),pt(1,9));
  assert.equal(intersection({x:1,y:1,width:4,height:4},{x:7,y:2,width:1,height:1}),null);
  assert.throws(()=>measure(curve(0,0)));
  assert.throws(()=>measure({start:pt(1,1),segments:[{...arc,to:pt(1,1)}]}));
});

test("RC-05 independent dense reference for a reversed cubic loop and a rotated ellipse",()=>{
  function compare(c:Curve,f:(t:number)=>Point) {
    const path=measure(c),box=bounds(c);
    let p=f(0),distance=0;
    for (let i=1;i<=60000;i++) {
      const q=f(i/60000);
      distance+=Math.hypot(q.x-p.x,q.y-p.y);
      if (i%1000===0) {
        point(path.at(Math.min(distance,path.length)).point,q,.0001);
        assert.ok(q.x>=box.x-1e-8 && q.x<=box.x+box.width+1e-8 && q.y>=box.y-1e-8 && q.y<=box.y+box.height+1e-8);
      }
      p=q;
    }
    near(distance,path.length,.0001);
  }
  const a=pt(35,65),b=pt(-40,55);
  const loop=(c1:Point,c2:Point):Curve=>({start:pt(0,0),segments:[{op:"cubic",c1,c2,to:pt(0,0)}]});
  const xy=(t:number)=>pt(3*t*(1-t)*(35-75*t),3*t*(1-t)*(65-10*t));
  compare(loop(a,b),xy);compare(loop(b,a),t=>xy(1-t));
  const ellipse=(t:number)=>{
    const x=21*Math.cos(t*Math.PI/2),y=5*Math.sin(t*Math.PI/2);
    return pt(.8*x-.6*y,.6*x+.8*y);
  };
  compare({start:ellipse(0),segments:[{op:"arc",to:ellipse(1),angle:Math.atan2(.6,.8)*180/Math.PI,
    rx:21,ry:5,large:false,ccw:true}]},ellipse);
});

test("RC-06 all profiles, short strokes, clipped dash at the end and repeat ordering",async()=>{
  const lib=library();
  const first=lib.cards[0].parts[0];
  assert.ok(first.op==="stroke");
  for (const profile of [{kind:"solid"},{kind:"dash",on:3,off:1},{kind:"dot",pitch:2},
    {kind:"wave",amplitude:1,wavelength:10},{kind:"coil",radius:1,pitch:10,aspect:.75}] as const) {
    first.profile=profile;
    const job=axis();
    job.calls[0].geometry={kind:"path",...curve(profile.kind==="dot"?4:.125,0)};
    const n=(await draw(job,lib)).nodes[0];
    if (profile.kind==="dot") {
      assert.equal(n.contours.length,3);
      assert.ok("fill" in n.paint);
    } else {
      const c=n.contours[0];
      point(c.start,pt(0,0));
      point(c.segments[c.segments.length-1].to,pt(.125,0));
      if (profile.kind==="wave" || profile.kind==="coil") {
        near(n.bounds.y,-1.5,.001);near(n.bounds.height,3,.001);
      }
    }
  }
  const l=library();
  l.cards.push({rid:"r000015",name:"Ticks",input:"path",parts:[{op:"use",key:"ticks",rid:"r000001",
    opacity:.5,transform:[2,0,0,2,10,0],repeat:{count:3,step:[1,0,0,1,0,4]}}]});
  const job=axis(); job.calls[0].rid="r000015";
  const nodes=(await draw(job,l)).nodes;
  assert.deepEqual(nodes.map(n=>n.part),["ticks/0/spine","ticks/1/spine","ticks/2/spine"]);
  assert.deepEqual(nodes.map(n=>n.contours[0].start.y),[20,28,36]);
  assert.ok(nodes.every(n=>n.opacity===.5 && n.paint.stroke?.width===2));
});

test("RC-06 directed place follows arclength, corner normal and reverse flow",async()=>{
  const job=axis(),call=job.calls[0];
  call.rid="r000005";call.direction=-1;
  call.geometry={kind:"path",start:pt(0,0),segments:[{op:"line",to:pt(1,0)},{op:"line",to:pt(1,3)}]};
  const lib=library(),part=lib.cards[4].parts[1];
  assert.ok(part.op==="place");
  part.normal=2;
  const scene=await draw(job,lib);
  point(scene.nodes[1].contours[0].start,pt(-1,-3));
  assert.equal(scene.nodes[1].part,"head/triangle");
});

test("RC-06 anisotropic stroke is an outline, clip stacks use absolute coordinates",async()=>{
  const lib=library(),part=lib.cards[0].parts[0];
  part.transform=[2,0,0,3,0,0];
  const n=(await draw(axis(),lib)).nodes[0];
  assert.equal(n.paint.stroke,undefined);
  near(n.bounds.x,19); near(n.bounds.y,28.5);near(n.bounds.height,3);near(n.bounds.width,162);
  part.clip={start:pt(30,0),segments:[{op:"line",to:pt(40,0)},{op:"line",to:pt(40,20)},{op:"line",to:pt(30,20)}]};
  const clipped=(await draw(axis(),lib)).nodes[0];
  near(clipped.bounds.x,60);near(clipped.bounds.width,20);
  point(clipped.clips![0].start,pt(60,0));
  part.transform=[2,0,0,3,0,20];
  assert.equal((await draw(axis(),lib)).nodes[0].bounds.y,48.5);
  part.opacity=0;
  assert.equal((await draw(axis(),lib)).nodes.length,0);
});

test("RC-07 hand-authored axis, stable z-order, two-layer owner, font errors and independent jobs",async()=>{
  const ctx=await setup();
  const first=ok(ctx.compile(axis()));
  assert.deepEqual(first,fixture("axis.scene"));
  assert.deepEqual(schemas.scene.parse(first),first);
  const job=fixture("job");
  error(ctx.compile(job),"MISSING_FONT","/calls/1");
  job.calls.splice(1,1);
  const scene=ok(ctx.compile(job)), idx=ok(indexScene(scene));
  assert.deepEqual(idx.owners.get("susy/e1")?.map(n=>n.part),["outer/coil","inner/spine"]);
  assert.deepEqual(idx.parts.get("susy/exchange/inner/spine")?.contours[0].segments,job.calls[0].geometry.segments);
  assert.equal(scene.nodes[0].part,"wash");
  assert.deepEqual(ok(indexScene(first)).candidates(10,10),first.nodes);
  const json=serializeScene(scene);
  assert.ok(typeof json==="string");assert.deepEqual(JSON.parse(json),scene);
  const changed=library();changed.cards.reverse();
  const other=await setup(changed);
  assert.deepEqual(other.compile(axis()),first);
  const blue=fixture("theme");blue.colors.ink="#0000FF";
  const themeChange=ok(await loadResources(library(),blue));
  assert.equal(ok(themeChange.compile(axis())).nodes[0].paint.stroke?.color,"#0000FF");
  const fresh=library();fresh.cards[0].parts[0].opacity=.2;
  const second=await setup(fresh);
  assert.equal(ok(second.compile(axis())).nodes[0].opacity,.2);
  first.nodes[0].paint.stroke!.width=99;
  assert.deepEqual(ctx.compile(axis()),fixture("axis.scene"));
});

test("RC-08 standalone replay escapes text, rejects untrusted markup and isolates clips",()=>{
  const data=fixture("review.scene");
  const svg=writeSVG(data,{title:'<script> & </title>'});
  assert.ok(typeof svg==="string");
  assert.match(svg,/&lt;script&gt; &amp; &lt;\/title&gt;/);
  assert.doesNotMatch(svg,/<script|<text|<foreignObject/);
  const other=writeSVG(data);
  assert.ok(typeof other==="string");
  assert.notEqual(svg.match(/clipPath id="([^"]+)/)?.[1],other.match(/clipPath id="([^"]+)/)?.[1]);
  const raster=new Resvg(svg,{fitTo:{mode:"width",value:480},font:{loadSystemFonts:false}}).render();
  assert.equal(raster.height,240);
  const image=raster.pixels;
  const alpha=(x:number,y:number)=>image[(y*480+x)*4+3];
  assert.ok(alpha(80,160)>245 && alpha(200,164)>185 && alpha(244,193)===0);
  error(writeSVG(data,{prefix:'x" onload="alert(1)'}),"INVALID_DOCUMENT");
  data.nodes[0].paint.stroke.color="url(https://example.org)";
  error(writeSVG(data),"INVALID_SCENE");
  data.nodes[0].paint.stroke.color="#000000";
  data.nodes[0].owner='x" onclick="bad';
  error(writeSVG(data),"INVALID_SCENE");
});

test("RC-04 limits apply before expanding repeated jobs, before subdivision and on output",async()=>{
  const resources=fixture("messages")[0];
  const engine=async (limits:Record<string,number>)=>
    ok(await loadResources(read("library"),theme,{...resources,limits}));
  const job=axis();
  job.calls[0].rid="r000012";
  job.calls.push({...job.calls[0],id:"also"});
  error((await engine({leaves:3})).compile(job),"LIMIT_EXCEEDED","/calls/1/rid");
  error((await engine({segments:4})).compile(job),"LIMIT_EXCEEDED");
  error((await engine({sceneBytes:140})).compile(axis()),"LIMIT_EXCEEDED");
  error((await engine({coordinate:95})).compile(axis()),"LIMIT_EXCEEDED");
  const malformed=axis();
  let called=false;
  Object.defineProperty(malformed,"toJSON",{value:()=>{called=true;return {};}});
  error((await setup()).compile(malformed),"INVALID_DOCUMENT");
  assert.ok(!called);
  const never=library();
  never.cards[0].parts[0]={op:"stroke",key:"dots",profile:{kind:"dot",pitch:1e-30},ink:{color:"#ffffff",width:1}};
  error(await compile(axis(),never,theme),"LIMIT_EXCEEDED");
});

test("RC-06 stroke phase and normal offsets are measured in the local frame",async()=>{
  const l=library(),job=axis();
  const p=l.cards[0].parts[0];
  assert.ok(p.op==="stroke");
  p.offset=2;
  p.profile={kind:"dash",on:3,off:1};
  job.calls[0].geometry={kind:"path",...curve(10,0)};
  const {contours}=(await draw(job,l)).nodes[0];
  assert.deepEqual(contours.map(c=>[c.start,c.segments[0].to]),
    [[pt(0,2),pt(3,2)],[pt(4,2),pt(7,2)],[pt(8,2),pt(10,2)]]);
  p.profile={kind:"wave",amplitude:2,wavelength:5};
  const wave=(await draw(job,l)).nodes[0].contours[0];
  let start=wave.start;
  for (const s of wave.segments) {
    assert.ok(s.op==="cubic");
    for (let k=0;k<=32;k++) {
      const t=k/32,u=1-t;
      const at=(axis:"x"|"y")=>u**3*start[axis]+3*u*t*(u*s.c1[axis]+t*s.c2[axis])+t**3*s.to[axis];
      near(at("y"),2+2*Math.sin(2*Math.PI*at("x")/5),.00025);
    }
    start=s.to;
  }
  p.profile={kind:"coil",radius:2,aspect:.5,pitch:4};
  const line=(await draw(job,l)).nodes[0].contours[0];
  point(line.segments[line.segments.length-1].to,pt(10,2));
  assert.ok(line.segments.some(s=>Math.abs(s.to.x-(10/12+1))<.001 && Math.abs(s.to.y-4)<.001));
});

test("RC-08 packaged demo, cold replay and standalone schema match",async()=>{
  const data=readFileSync("examples/render-contracts/exchange.job.json");
  const scene=ok(await compile(data,readFileSync("contracts/render/packs/basic.library.json"),readFileSync("contracts/render/packs/ink.theme.json")));
  const n=scene.nodes.filter(n=>n.owner==="e1");
  assert.deepEqual(n.map(n=>n.part),["outer/coil","inner/spine"]);
  const svg=writeSVG(JSON.stringify(scene));
  assert.ok(typeof svg==="string");
  assert.match(svg,/data-part="outer\/coil"/);
  const raster=new Resvg(svg,{fitTo:{mode:"width",value:376},font:{loadSystemFonts:false}}).render();
  assert.equal(raster.height,220);
  assert.ok(raster.pixels.some(v=>v>0));
  const other=structuredClone(scene);
  other.nodes.push(other.nodes[0]);
  error(writeSVG(other),"DUPLICATE_ID");
});

test("RC-04 object snapshots reject hidden array accessors and malformed UTF-16 before cloning",async()=>{
  const engine=ok(await loadResources(read("library"),theme));
  const job=axis();
  let accessed=false;
  Object.defineProperty(job.calls,0,{enumerable:false,get(){accessed=true;return null;}});
  error(engine.compile(job),"INVALID_DOCUMENT");
  assert.equal(accessed,false);
  error(engine.compile({...axis(),id:"\ud800"}),"INVALID_DOCUMENT");
  error(engine.compile({...axis(),["\udfff"]:1}),"INVALID_DOCUMENT");
});
