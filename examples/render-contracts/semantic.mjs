// These panels have author-supplied positions and straight centre lines.
// No optimizer, routing or text shaping is required for the example.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { registry, fromDSL, toProblem, prepare, mapper } from "feynjs/semantics";
import { loadResources, writeSVG } from "feynjs/graphics";

const out=process.argv[2];
if (!out) throw Error("Expected an output directory");
mkdirSync(out,{recursive:true});
const read=file=>readFileSync(new URL(file,import.meta.url),"utf8");
const card=name=>JSON.parse(read("../../contracts/"+name+".json"));
const book=registry({schemaVersion:1,...card("quantum-numbers"),particles:card("particles"),
  models:[card("models/sm")],examples:[]});
const library=card("render/packs/basic.library"),theme=card("render/packs/ink.theme");
const engine=await loadResources(library,theme);
if (engine.kind!=="ready") throw Error(JSON.stringify(engine));
const pick=mapper(book,card("render/packs/cc03.bindings"),library);
const panels=read("../ee-ww-cc03/cc03.feyn").split(/^--- .*$/m).slice(1);
for (const [i,panel] of ["gamma","z","nu"].entries()) {
  // The legacy photon keyword specifies a style. Explicitly supply the SM field in this example.
  const text=panels[i].replace("[photon, label=\\gamma]","[a]");
  const graph=fromDSL(text,{book,model:"sm"});
  const problem=toProblem(graph,{pitch:48,panel});
  const layout=prepare(problem,undefined,book);
  if (!graph.checks.every(c=>c.status==="pass") || !graph.findings.every(f=>f.status==="pass"))
    throw Error("Failed physical checks for "+panel);
  const points=new Map(layout.points.map(p=>[p.id,p.at]));
  const decisions=graph.edges.map(e=>({edge:e.id,...pick({input:"path",model:graph.model,uid:e.uid})}));
  const job={schemaVersion:1,kind:"job",id:panel,library:library.id,theme:theme.id,unit:"pt",
    frame:{x:-66,y:-86,width:248,height:172},calls:graph.edges.map((e,k)=>({
      id:e.id,panel,owner:e.id,rid:decisions[k].rid,direction:e.flow??e.drawing,z:0,
      geometry:{kind:"path",start:points.get(e.from),segments:[{op:"line",to:points.get(e.to)}]},
    }))};
  const scene=engine.compile(job);
  if (scene.kind!=="scene") throw Error(JSON.stringify(scene));
  const svg=writeSVG(scene,{prefix:panel,title:panel+" exchange"});
  if (typeof svg!=="string") throw Error(JSON.stringify(svg));
  for (const [kind,value] of Object.entries({graph,problem,decisions,job,scene}))
    writeFileSync(join(out,panel+"."+kind+".json"),JSON.stringify(value,null,2)+"\n");
  writeFileSync(join(out,panel+".svg"),svg);
}
