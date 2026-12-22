// Generate a self-contained visual comparison. Both SVGs are inert image
// sources. Geometry and diagnostics remain available independently of pixels.
import {readFileSync,writeFileSync,readdirSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";
import {cases,makeDraw} from "../baseline/inputs.mjs";
import {registry,fromPhysics,picture,documentView,writeSVG,writePDF,crossings} from "feynjs/studio";
import {predict} from "feynjs/experimental";
const out=process.argv[2];
if(!out) throw Error("Pass a report directory");
mkdirSync(out,{recursive:true});
const classic=await makeDraw();
const read=name=>JSON.parse(readFileSync("contracts/"+name+".json"));
const beta=registry(read("beta-decay"));
const book=registry({schemaVersion:1,...read("quantum-numbers"),particles:read("particles"),examples:[],
  models:readdirSync("contracts/models").filter(x=>x.endsWith(".json")).map(x=>read("models/"+x.slice(0,-5)))});
const rows=[],pages=[],blocks=[];
const image=s=>'<img src="data:image/svg+xml;base64,'+Buffer.from(s).toString("base64")+'">';
for(const c of cases) {
  if(c.pins||c.id==="coincident") continue;
  let result;
  if(c.source) result=await documentView(c.source,{predict});
  else {
    const b=c.example?beta:book;
    const p=await picture(fromPhysics(b,c.card,c.example?{example:c.example}:{interaction:c.vertex,incoming:c.slot}),{book:b});
    result={scene:p.scene,panels:[p]};
  }
  const {scene,panels}=result,frame=scene.frame;
  const paths=[];
  for(const p of panels) if(p.layout) {
    const positions=new Map(p.layout.points.map(v=>[v.id,v.at]));
    const edges=p.problem.edges.filter(e=>e.participation==="visible");
    assert.equal(p.layout.routes.length,edges.length);
    for(const e of edges) {
      const path=p.layout.routes.find(r=>r.id===e.id).geometry;
      assert.deepEqual(path.start,positions.get(e.from));
      assert.deepEqual(path.segments.at(-1).to,positions.get(e.to));
    }
    for(const v of p.problem.vertices) if(v.fixed) assert.deepEqual(positions.get(v.id),v.fixed);
    paths.push({panel:p.layout.panel,edges:edges.length,crossings:crossings(p.layout).length});
  }
  for(const {bounds:b} of scene.nodes) assert.ok(b.x>=frame.x-1e-6&&b.y>=frame.y-1e-6&&
    b.x+b.width<=frame.x+frame.width+1e-6&&b.y+b.height<=frame.y+frame.height+1e-6,c.id);
  const count=paths.reduce((total,p)=>total+p.crossings,0);
  assert.equal(count,c.id==="swap-tie"||c.id==="swap-win"?1:0,"Unexpected crossing in "+c.id);
  const svg=writeSVG(scene,{title:c.id});
  assert.equal(typeof svg,"string");
  const diagnostics=panels.flatMap(p=>p.diagnostics);
  const old=classic(c);
  assert.ok(old.includes("<svg"),c.id);
  blocks.push('<section><b>'+c.id+'</b>'+image(old)+image(svg)+'</section>');
  rows.push({id:c.id,paths,frame,diagnostics});
  pages.push(scene);
}
const pdf=writePDF(pages);
if(pdf.kind==="error") throw pdf;
writeFileSync(join(out,"all.pdf"),pdf);
writeFileSync(join(out,"geometry.json"),JSON.stringify(rows,null,2));
writeFileSync(join(out,"comparison.html"),'<!doctype html><meta charset="utf-8"><title>FeynJS · Classic / Studio</title>'+
  '<style>body{margin:14px;font:14px system-ui;color:#162638}section{display:grid;grid-template-columns:120px 1fr 1fr;align-items:center;border-top:1px solid #b2c3d2;break-inside:avoid}img{width:100%;height:245px;object-fit:contain}header{position:sticky;top:0;background:white;padding:12px}</style>'+
  '<header>FeynJS　·　Classic (left) / Studio (right)</header>'+blocks.join(""));
console.log(rows.length,"figures",rows.flatMap(r=>r.paths).length,"layouts",rows.filter(r=>r.diagnostics.length).map(r=>r.id));
