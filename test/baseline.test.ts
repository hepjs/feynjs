import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { gunzipSync, gzipSync } from "node:zlib";
import { Resvg } from "@resvg/resvg-js";
// @ts-expect-error JS helpers are also used by the standalone acquisition commands.
import { cases, read, makeDraw, sha, panels, source } from "../scripts/baseline/inputs.mjs";
import { render } from "../src/page.ts";
import { toTikz } from "../src/page.ts";

const base = "test/fixtures/baseline";
const run = (tool: string, ...args: string[]) =>
  execFileSync(process.execPath, ["scripts/baseline/" + tool + ".mjs", ...args], { encoding: "utf8", stdio: "pipe", maxBuffer: 8 << 20 });
const unpack = (dir: string) => JSON.parse(gunzipSync(readFileSync(join(dir, "classic.json.gz"))).toString());
const pack = unpack(base), frames = read("expected.json");
type Edge = [string, string, string, string, number, number, number[]];
const edges = (id: string): Edge[] => frames[id].panels[0].edges;
const digest = (data: unknown) => sha(JSON.stringify(data));

test("RC-01 default browser entry stays within both budgets on the pinned toolchain", () => {
  const budget = read("budget.json");
  const js = readFileSync("dist/" + budget.bundle);
  assert.ok(js.equals(readFileSync("docs/javascripts/" + budget.bundle)));
  assert.ok(js.length <= budget.raw);
  // Other Node versions may use a different deflate implementation.
  if (process.version === budget.node) assert.ok(gzipSync(js, {level: 6}).length <= budget.gzip6);
});

test("RC-02 every matrix case renders identically without hooks, including the card examples", async () => {
  const draw = await makeDraw();
  const ids = Object.keys(frames);
  assert.equal(new Set(ids).size, cases.length);
  assert.equal(Object.keys(pack.matrix).length, 12);
  assert.deepEqual(new Set(Object.values(pack.matrix).flat()), new Set(ids));
  assert.deepEqual(pack.matrix, read("matrix.json"));
  for (const input of cases) {
    if (input.pins) {
      const r = runs(input.id)[0];
      assert.ok(r.pinned.every(Boolean) && r.probes[0].every(n => n===0),input.id);
      assert.deepEqual(r.ids,runs(input.base)[0].ids,input.id);
    }
    const svg = draw(input);
    assert.equal(sha(svg), frames[input.id].svg, input.id);
    assert.ok(!/NaN|Infinity/.test(svg));
    const png = new Resvg(svg, {font:{loadSystemFonts:false}, fitTo:{mode:"width", value:320}}).render().asPng();
    assert.equal(png.toString("ascii",1,4), "PNG", input.id);
  }
  assert.equal(toTikz(panels).match(/\\begin\{tikzpicture\}/g)?.length, 1);
});

test("RC-02 zero length, self loop, parallel routes, direction, pins and non-physics views", () => {
  assert.equal(edges("axis")[0][6][0],104);
  assert.equal(edges("coincident")[0][6][0],0);
  const loop = edges("self").find(([a,b]) => a === b)!;
  assert.ok(loop[6][0] > 0);
  const pair = edges("parallel").filter(([a,b]) => a === "a" && b === "b");
  assert.equal(pair.length,2);
  assert.notEqual(pair[0][6][0],pair[1][6][0]);
  const a = edges("bend")[0], b = edges("reverse")[0];
  assert.equal(a[4], -b[4]);
  for (const [i,j] of [0,5,6,3,4,1,2].entries()) assert.ok(Math.abs(a[6][i]-b[6][j]) < 1e-8);
  assert.deepEqual(frames["partial-pin"].panels[0].vertices[0].slice(3), [1.234567,0.123456]);
  assert.deepEqual(edges("styles").map(e => e[3]),["plain","dash","dot","double","triple","ellipsis","none"]);
  assert.equal(edges("lattice").length,0);
  assert.equal(frames.axis.contract,undefined);
});

test("RC-02 CC03 has four SM vertices per channel, with charge, flavour and panel identity", () => {
  const sm = read("../../../contracts/models/sm.json");
  type Particle = {uid:string, properties:{p004:number,p001:number}};
  const byUid = new Map<string,Particle>();
  const byPdg = new Map<number,Particle>();
  for (const p of read("../../../contracts/particles.json")) if (sm.particles.includes(p.uid)) {
    byUid.set(p.uid,p);
    byPdg.set(p.properties.p004,p);
  }
  const pdg: Record<string,number> = {"e-":11,"e+":-11,"mu+":-13,"W-":-24,"W+":24,gamma:22,Z:23,ve:12,"ve~":-12,vm:14};
  const interactions = new Map<string,string>();
  for (const v of sm.interactions) interactions.set(v.particles.map((uid:string) => byUid.get(uid)!.properties.p004).sort().join(), v.id);
  const channels = [
    ["gamma","V_98","V_43"], ["z","V_107","V_54"], ["nu","V_113","V_148"],
  ];
  for (const [i,[channel,left,right]] of channels.entries()) {
    const id = "cc03-" + channel;
    assert.deepEqual(frames.cc03.panels[i], frames[id].panels[0]);
    const lines = edges(id);
    assert.equal(lines.length,9);
    assert.deepEqual(lines.slice(-4).map(e => [e[0],e[2]]), [["wm","e-"],["wm","ve~"],["wp","mu+"],["wp","vm"]]);
    for (const [at,vertex] of Object.entries({a:left,b:right,wm:"V_148",wp:"V_114"})) {
      // UFO uses all-incoming fields. Conjugate only outgoing non-self-conjugate legs.
      const legs = lines.filter(([a,b]) => a===at || b===at).map(([from,,name]) => {
        const n = pdg[name];
        return from === at && n !== 22 && n !== 23 ? -n : n;
      });
      assert.equal(legs.reduce((q,n) => q + byPdg.get(n)!.properties.p001,0),0,id+"/"+at);
      assert.equal(interactions.get(legs.sort().join()),vertex,id+"/"+at);
    }
  }
  const changed = render(panels.replace(source("cc03-z"),source("cc03-z")+"\nwm at (3, 1)"), {model:true});
  const models=(svg:string)=>JSON.parse(svg.match(/<metadata class="feynjs-model">([^<]+)/)![1].replace(/&quot;/g,'"')).panels;
  const before=models(render(panels,{model:true})),after=models(changed);
  assert.equal(after.length,3);
  assert.deepEqual(after.map((m:unknown,i:number)=>digest(m)!==digest(before[i])),[false,true,false]);
});

test("RC-02 distinct protons, charge evidence and model-wide reference binding inventory", () => {
  assert.ok(frames["proton-eft"].contract.uids.includes("proton-effective"));
  assert.ok(frames["proton-valence"].contract.groups.includes("proton-valence"));
  for (const id of ["sm-vertex","mssm-vertex","proton-eft","proton-valence"]) {
    const {findings} = frames[id].contract;
    assert.ok(findings.length);
    for (const f of findings) assert.deepEqual([f.rulePid,f.propertyPid,f.status],["p101","p001","pass"]);
  }
  const inventory = JSON.parse(run("inventory"));
  assert.deepEqual(inventory.unreferenced,[]);
  assert.ok(inventory.cards.length >= 23);
  for (const card of inventory.cards) for (const line of card.lines) {
    assert.ok(line.pids.length);
    if (line.diagram.rule === "fallback") assert.ok(line.diagram.reason);
    if (card.model === "mssm-slha2" && line.uid === "u000052") assert.notEqual(line.diagram.rid,line.flow.rid);
  }
});

test("LC-01 replay works offline, frozen trace and frame digests remain intact", t => {
  const tmp = mkdtempSync(join(tmpdir(),"feynjs-classic-"));
  t.after(() => rmSync(tmp,{recursive:true,force:true}));
  assert.equal(run("replay").trim().split("\n").length,cases.length);
  assert.throws(() => run("replay","../invalid"), /Unknown case/);
  run("replay","self",join(tmp,"example"));
  assert.equal(sha(readFileSync(join(tmp,"example","self.svg"))),frames.self.svg);
  assert.equal(sha(readFileSync(join(base,"classic.json.gz"))),"c86e8af2197c3e539b64dccbdc8e9ab68ff05d673bd3cf513f5c00729b92341d");
});

type Binding = [number[],boolean,boolean,...[number,boolean,...number[]][]];
type Run = {
  ids:string[], pinned:boolean[], probes:number[][], terms:{name:string,rows:Binding[]}[],
  ties:{axis:number,start?:string}[], structure:{pairs:{curved:boolean}[],loops:{run?:number[]}[]},
  solves:{projection:boolean,forces:[string,number,number,number][],locked:boolean[]}[]
};
const runs = (id:string): Run[] => pack.traces[id].runs;
const events = (id:string,name:string): [string,number,number,number,boolean][] =>
  pack.traces[id].events.filter(([e]:string[]) => e === name);

test("LC-01 every LID has a positive, exemption and degeneracy witness", () => {
  const lib = read("../layout-contracts/classic.library.json");
  assert.equal(pack.families.length,7);
  assert.deepEqual(pack.catalog.map((c:{lid:string}) => c.lid),lib.energy.map((c:{lid:string}) => c.lid));
  assert.deepEqual(Object.keys(pack.branches),[...lib.hard,...lib.operations].map(c => c.lid));
  for (const {name,positive,exempt,degenerate} of pack.catalog) {
    const rows = (id:string) => runs(id).flatMap(r => r.terms.find(t => t.name === name)?.rows ?? []);
    assert.ok(positive.length && exempt.length,name);
    for (const id of positive) assert.ok(rows(id).length,name+"/"+id);
    for (const id of exempt) assert.equal(rows(id).length,0,name+"/"+id);
    assert.ok(positive.includes(degenerate.case));
    for (const run of runs(degenerate.case)) assert.ok(run.probes[degenerate.probe].every(n => n===0));
    for (const [points,oneSided,,...samples] of rows(degenerate.case)) {
      assert.equal(samples.length,3);
      for (const [energy,active,...grad] of samples) {
        assert.equal(active,!oneSided || energy!==0);
        assert.equal(grad.length,2*points.length);
        assert.ok([energy,...grad].every(Number.isFinite));
      }
    }
  }
  for (const triple of Object.values(pack.branches) as string[][]) {
    assert.equal(new Set(triple).size,3);
    for (const key of triple) assert.ok(frames[key] && pack.traces[key]);
  }
  const tie = (id:string,axis:number,start?:string) => runs(id)[0].ties.some(t => t.axis===axis && t.start===start);
  for (const id of ["annihilation","triangle","fusion","proton-valence"]) assert.ok(tie(id,1),id);
  for (const id of ["heavy-spine","triangle"]) assert.ok(tie(id,0),id);
  for (const start of ["min","max"]) {
    assert.ok(tie("proton-valence",0,start));
    assert.ok(!tie("cap",0,start));
  }
  assert.ok(!tie("exchange-fan",1));
  assert.ok(runs("partial-pin")[0].pinned.some(Boolean));
  assert.equal(runs("isolated").length,0);
});

test("LC-01 conditional solves, candidate decisions, postprocessing and diagnostic ablations", () => {
  assert.equal(events("oversize","faults").length,0);
  assert.ok(events("oversize","solver")[0][3]);
  assert.ok(events("styles","restart").some(e => e[4]));
  assert.ok(events("short","restart").every(e => !e[4]));
  const plane = runs("plane")[0].solves;
  assert.ok(plane.slice(1).some(s => s.locked.some(Boolean) && !s.forces.some(f => f[0]==="tilt")));
  assert.ok(runs("oblique-box")[0].solves.some(s => s.projection));
  assert.ok(!runs("box")[0].solves.some(s => s.projection));
  for (const [key,kind,win] of [["decay","order",true],["vacuum","order",false],["outward","outward",true],
      ["swap-win","swap",true],["swap-tie","swap",false]] as const) {
    const [,before,after] = events(key,kind)[0];
    assert.equal(after<before,win,key);
  }
  assert.equal(events("virtual","outward").length,0);
  assert.ok(events("cc03-nu","mirror").length);
  assert.ok(runs("decay")[0].solves.some(s =>
    s.forces.some(f => f[0]==="listed order") && !s.forces.some(f => f[0]==="light outside")));
  const changed = (id:string, label:string) => pack.traces[id].events.some(([kind,text,a,b]:[string,string,unknown,unknown]) =>
    (kind==="step" || kind==="post") && text.startsWith(label) && digest(a)!==digest(b));
  for (const [id,label] of [["vacuum","squared"],["plane","laid"],["annihilation","final"],["swap-tie","legs crossed"],
    ["grid","turned onto"],["detector","drawn longer"],["rotate","turned with"]]) assert.ok(changed(id,label),id);
  assert.ok(pack.traces.hidden.events[0][1].includes(false));
  assert.ok(!pack.traces.styles.events[0][1].includes(false));
  assert.ok(runs("arcs")[0].structure.pairs.some(p => p.curved));
  assert.ok(runs("loop-arc")[0].structure.loops.some(l => l.run));
  const grid = pack.traces["partial-pin"].events.filter(([k]:string[]) => k==="engineering");
  assert.equal(grid.length,3);
  for (const [,,step,points] of grid) for (const [,fixed,x,y,u,v] of points) {
    if (fixed) assert.deepEqual([x,y],[u,v]);
    else for (const r of [u/step,v/step]) assert.ok(Math.abs(r-Math.round(r))<1e-8);
  }
  assert.ok(events("why","ablation").length && events("why","why").length);
});
