// End-to-end DSL transport check. A nonempty scene is not visual approval.
import {cases} from "../baseline/inputs.mjs";
import {documentView,writeSVG} from "feynjs/studio";
import {predict} from "feynjs/experimental";
const results=[];
for(const {id,source,pins} of cases) {
  if (!source) continue; // Physics cards are checked by inventory.mjs.
  const expected=pins||id==="coincident"?"INFEASIBLE":"ok";
  try {
    const {scene,panels}=await documentView(source,{predict});
    const svg=writeSVG(scene);
    if (typeof svg!=="string"||!scene.nodes.length||/NaN|Infinity/.test(svg)) throw Error("Invalid SVG");
    results.push({id,expected,status:"ok",panels:panels.length,nodes:scene.nodes.length,
      diagnostics:panels.flatMap(p=>p.diagnostics)});
  } catch(e) {
    results.push({id,expected,status:e.code??"error",message:e.message});
  }
}
console.log(JSON.stringify(results,null,2));
if (results.some(r=>r.expected!==r.status)) process.exitCode=1;
