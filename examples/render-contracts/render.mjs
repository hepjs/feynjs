// After pixi run build, run from the repository root. Output goes to a new directory.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadResources, serializeScene } from "feynjs/graphics";
import { writeSVG } from "feynjs/scene-svg";

const dir = process.argv[2];
if (!dir) throw Error("Specify a new output directory");
const read = name => readFileSync(new URL(name,import.meta.url));
const pack = "../../contracts/render/packs/";
const engine = await loadResources(read(pack+"basic.library.json"),read(pack+"ink.theme.json"));
if (engine.kind==="error") throw Error(JSON.stringify(engine));
const artifacts = new Map([["resources.json",JSON.stringify(engine.manifest,null,2)]]);
for (const id of ["axis","exchange"]) {
  const scene = engine.compile(read(id+".job.json"));
  if (scene.kind==="error") throw Error(JSON.stringify(scene));
  const json = serializeScene(scene);
  if (typeof json!=="string") throw Error(JSON.stringify(json));
  const svg = writeSVG(json,{prefix:id,title:id==="axis"?"Reference axis":"Curved gluino exchange"});
  if (typeof svg!=="string") throw Error(JSON.stringify(svg));
  artifacts.set(id+".scene.json",json);
  artifacts.set(id+".svg",svg);
}
mkdirSync(dir);
for (const [name,content] of artifacts) writeFileSync(join(dir,name),content);
