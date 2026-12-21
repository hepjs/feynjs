import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import test from "node:test";
import {render,stockDocument,registerParticle,lineStyles} from "../src/page.ts";
import {predict} from "../src/layout/experimental.ts";

test("RC-27 shipped documentation renders with the public contract path",()=>{
  for(const name of readdirSync("docs",{recursive:true,encoding:"utf8"})) {
    if (!name.endsWith(".md")) continue;
    const doc=readFileSync("docs/"+name,"utf8");
    for (const match of doc.matchAll(/^```(?:feynman|feynjs)\s*\n([\s\S]*?)^```/gm)) {
      const svg=render(match[1],{predict});
      assert.match(svg,/data-owner=/,name);
      assert.doesNotMatch(svg,/NaN|Infinity/,name);
    }
  }
});

test("RC-27 the two default exports share one runtime and one registry",async()=>{
  const load=(name:string)=>import(name);
  const api=await load("feynjs");
  assert.equal(api,await load("feynjs/studio"));
  const source="i -- a\na -- [registered] v -- f";
  registerParticle("registered",{style:lineStyles.photon,label:"L"});
  const first=render(source);
  registerParticle("registered",{style:lineStyles.scalar,label:"S"});
  assert.notEqual(render(source),first);
  assert.equal(api.render("i -- v -- f"),render("i -- v -- f"));
});

test("RC-27 rotation acts on solved axes and cannot collapse a propagator",()=>{
  const p=stockDocument("vertical: a to b\ni1 -- a -- i2\na -- [photon, momentum=k] b\nf1 -- b -- f2").panels[0];
  assert.ok("layout" in p);
  const at=(id:string)=>p.layout.points.find(v=>v.id===id)!.at;
  assert.ok(Math.abs(at("a").x-at("b").x)<1e-6);
  assert.ok(Math.abs(at("a").y-at("b").y)>p.problem.pitch*.5);
});

test("RC-27 lattice attributes survive the Job and SVG output",()=>{
  const source="view: lattice\nlattice: 4x4\nplaquette: (0,0) [color=orange, label=U]";
  assert.match(render(source),/stroke="#ffa500"/);
  assert.match(render(source),/<title>U<\/title>/);
  assert.throws(()=>render(source.replace("orange","url(external)")));
});
