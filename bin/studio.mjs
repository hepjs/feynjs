// Read-only client. Diagnostics go to stderr, binary output never passes through a string.
import { readFileSync } from "node:fs";
import { describeGraph,installPack,library,documentView, picture, fromPhysics, fromDSL, registry, bindings, themes,
  writeSVG, writeTikZ, writePDF, crossings } from "../dist/feynjs.mjs";

export async function studio([format="inspect",file,...rest]) {
  if (rest.length||!["pack","inspect","svg","pdf","tikz","picture","scene","layout","job"].includes(format))
    throw Error("usage: feynjs studio <pack|inspect|svg|pdf|tikz|picture|scene|layout|job> [file]");
  const input=readFileSync(!file||file==="-"?0:file,"utf8");
  if (format==="pack") {
    const {library:merged,manifest,added}=await installPack(library,input,themes.paper);
    process.stdout.write(JSON.stringify({schemaVersion:1,library:merged,manifest,added}));
    return;
  }
  const request=/^\s*\{/.test(input)?JSON.parse(input):{source:input};
  const {source,catalog,model,interaction,example,incoming,aliases,options={}}=request;
  if (request.schemaVersion!==undefined&&request.schemaVersion!==1) throw Error("Unsupported request version");
  if (!options||typeof options!=="object"||Array.isArray(options)) throw Error("Expected options object");
  if (typeof options.theme==="string") {
    if (!Object.hasOwn(themes,options.theme)) throw Error("Unknown theme");
    options.theme=themes[options.theme];
  }
  if (typeof options.bindings==="string") {
    if (!Object.hasOwn(bindings,options.bindings)) throw Error("Unknown bindings");
    options.bindings=bindings[options.bindings];
  }
  if (options.mode==="gnn"||options.mode==="voronoi"||options.mode==="voronoi-particles"||/^\s*layout:\s*(gnn|voronoi|voronoi-particles)\s*$/m.test(source)) options.predict=(await import("../dist/feynjs-experimental.mjs")).predict;
  let result;
  if (catalog||model||interaction||example) {
    if (!catalog||!model||[source,example,interaction].filter(x=>x!==undefined).length!==1)
      throw Error("Supply catalog, model and exactly one of source, example or interaction");
    const book=registry(catalog);
    const graph=source!==undefined?fromDSL(source,{book,model,aliases}):
      fromPhysics(book,model,example!==undefined?{example}:{interaction,incoming});
    const p=await picture(graph,{...options,book});
    result={scene:p.scene,panels:[{...p,crossings:crossings(p.layout)}]};
  } else result=await documentView(source,options);
  const {scene,panels}=result;
  const title=panels.map(p=>describeGraph(p.graph).title).join(" / ");
  let out;
  if (format==="svg") out=writeSVG(scene,{prefix:request.prefix??"diagram",title:title||"Diagram"});
  else if (format==="pdf") out=writePDF(scene);
  else if (format==="tikz"||format==="picture") out=writeTikZ(scene,format==="tikz");
  else if (format==="scene") out=JSON.stringify(scene);
  else if (format==="inspect") out=JSON.stringify({schemaVersion:1,title,baseline:result.baseline??-scene.frame.y,frame:scene.frame,
    panels:panels.map(({scene,...rest})=>({...rest,...describeGraph(rest.graph),parts:scene.nodes.map(({panel,owner,call,rid,part,bounds})=>
      ({panel,owner,call,rid,part,bounds}))}))});
  else {
    if (panels.some(p=>!p[format])) throw Error("Projection has no "+format);
    out=JSON.stringify(panels.length===1?panels[0][format]:panels.map(p=>p[format]));
  }
  if (out.kind==="error") throw out;
  if (format!=="inspect") for (const p of panels) for (const diagnostic of p.diagnostics)
    process.stderr.write(JSON.stringify(diagnostic)+"\n");
  process.stdout.write(out);
}
