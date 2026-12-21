// Run from the package root after build. Never edit the reference data or baseline.
import {readFileSync,writeFileSync,readdirSync,mkdirSync} from "node:fs";
import assert from "node:assert/strict";
import {join} from "node:path";
import {picture,registry,fromDSL,fromPhysics,mapper,library,bindings,writePDF,writeSVG,writeTikZ} from "feynjs/studio";
const out=process.argv[2];
if (!out) throw Error("Expected output directory");
mkdirSync(out,{recursive:true});
const json=p=>JSON.parse(readFileSync(p,"utf8"));
const save=(p,obj)=>{if (obj?.kind==="error") throw obj;writeFileSync(join(out,p),obj);};
const models=readdirSync("contracts/models").sort().filter(n=>n.endsWith(".json")).map(n=>json("contracts/models/"+n));
const particles=json("contracts/particles.json");
const book=registry({schemaVersion:1,...json("contracts/quantum-numbers.json"),models,particles,examples:[]});
const pick=mapper(book,bindings.standard,library);
const rows=models.flatMap(({uid:model,particles})=>particles.map(uid=>{
  const p=book.member(model,uid),query={model,uid,input:"path"};
  const {rule,rid,fallback,missing,reason}=pick(query);
  assert.equal(fallback,false);
  const expected=uid==="u000052"?"r000012":p.arrow?"r000005":
    {plain:"r000001",dash:"r000009",dot:"r000010",coil:"r000003",wave:"r000002"}[p.line];
  assert.equal(rid,expected,model+"/"+uid);
  const flow=pick({...query,view:"flow"});
  return {model,uid,name:p.name,properties:p.properties,rule,rid,fallback,missing,reason,
    flow:flow.rid,flowRule:flow.rule,flowFallback:flow.fallback,flowReason:flow.reason};
}));
assert.deepEqual(new Set(rows.map(r=>r.uid)),new Set(particles.map(p=>p.uid)));
save("inventory.json",JSON.stringify(rows,null,2));
const beta=registry(json("contracts/beta-decay.json"));
const cases=json("test/fixtures/baseline/cases.json");
const pages=[];
for (const c of cases.filter(c=>c.card||c.source&&c.id.startsWith("cc03-"))) {
  const active=c.example?beta:book;
  const g=c.card?fromPhysics(active,c.card,c.example?{example:c.example}:{interaction:c.vertex,incoming:c.slot}):
    fromDSL(c.source,{book,model:"sm",aliases:{gamma:"a"}});
  const {scene,layout,diagnostics,decisions}=await picture(g,{book:active,settings:{pitch:56,panel:c.id}});
  assert.ok(g.findings.every(r=>r.status!=="fail"));
  if (c.id.startsWith("cc03-")) assert.ok(g.checks.length===4&&g.checks.every(x=>x.status==="pass"));
  pages.push(scene);
  console.log(c.id,scene.nodes.length,diagnostics);
  save(c.id+".svg",writeSVG(scene,{prefix:c.id,title:c.id}));
  save(c.id+".pdf",writePDF(scene));
  save(c.id+".tex",writeTikZ(scene));
  save(c.id+".json",JSON.stringify({layout,decisions,diagnostics,checks:g.checks,findings:g.findings}));
}
save("gallery.pdf",writePDF(pages));
console.log({models:models.length,particles:particles.length,memberships:rows.length});
