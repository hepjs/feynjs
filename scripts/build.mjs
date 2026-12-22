import { createHash } from "node:crypto";
import { build } from "esbuild";
import { readFileSync, writeFileSync, rmSync } from "node:fs";
// (charset ascii: every non-ASCII character escaped, so the bundle works whatever charset the page
// that loads it declares, or none)
// Remove only retired generated artifacts from previous builds.
for(const name of ["dist/feynjs-full.min.js","dist/feynjs-studio.mjs","docs/javascripts/feynjs-studio.mjs"])
  rmSync(name,{force:true});
const common = { entryPoints: ["src/index.ts"], bundle: true, target: "es2020", logLevel: "info", charset: "ascii" };
const outputs = ["dist/feynjs.mjs", "dist/feynjs.min.js", "docs/javascripts/feynjs.min.js"];
// (the TikZ-Feynman reader, feynjs/tikz, built on its own: a page drawing diagrams does not load it;
// the playground and a program that converts pictures load it when they need it)
const tikz = { ...common, entryPoints: ["src/tikz.ts"] };
outputs.push("dist/feynjs-tikz.mjs", "dist/feynjs-tikz.min.js");
await build({ ...tikz, format: "esm", outfile: outputs[3] });
await build({ ...tikz, format: "iife", globalName: "feynjsTikz", minify: true, outfile: outputs[4] });
// Model cards are optional. Keep their validator out of the drawing bundles.
await build({ ...common, entryPoints: ["src/contracts/index.ts"], format: "esm",
  plugins:[{name:"shared-api",setup(b){
    b.onResolve({filter:/^\.\.\/page\.ts$/},()=>({path:"./feynjs.mjs",external:true}));
  }}],external: ["zod", "feynjs/contracts/particles", "feynjs/contracts/quantum-numbers"],
  supported: { "import-attributes": true }, outfile: "dist/feynjs-contracts.mjs" });
// Opt-in semantic adapters include the DSL reader and validators, never the renderer or model data.
const semanticFile = "dist/feynjs-semantics.mjs";
const semantic = await build({ ...common, entryPoints:["src/semantics/index.ts"], format:"esm",
  minify:true, metafile:true, outfile:semanticFile });
for (const path of Object.keys(semantic.metafile.inputs)) {
  if (/^(node_modules\/|scripts\/|src\/(engines|backends)\/|src\/render\/render|contracts\/(models|particles|quantum-numbers))/.test(path) ||
      path.startsWith("src/graphics/") && path !== "src/graphics/document.ts")
    throw Error("Unexpected semantic dependency: " + path);
}
outputs.push(semanticFile);
// Separate contract entry points. No imports from the default or full browser graph.
for (const [name, entry] of [["graphics","src/graphics/index.ts"],["scene-svg","src/backends/scene-svg.ts"]]) {
  const file = "dist/feynjs-" + name + ".mjs";
  const result = await build({ ...common, entryPoints:[entry], format:"esm", minify:true,
    metafile:true, outfile:file });
  for (const path of Object.keys(result.metafile.inputs)) {
    if (path !== "src/geometry/portable-math.ts" && !/^(src\/(graphics|backends)\/|contracts\/render\/v1\/)/.test(path))
      throw Error("Unexpected dependency in " + name + ": " + path);
  }
  outputs.push(file);
}
// Encode the bundled outlines only. External resources still use the public
// JSON format and its byte identity. Coordinates are exact half font units.
function packedFont(data) {
  const glyphs={};
  for (const [name,[advance,paths]] of Object.entries(data)) {
    const bytes=[];
    function put(n) {
      if (!Number.isSafeInteger(n)||n<0||n>0xffff) throw Error("Unsupported font value");
      while(n>127) {bytes.push(128|(n&127));n>>=7;}
      bytes.push(n);
    }
    put(advance);
    for (const path of paths) {
      put(path.length);
      const prev=[0,0];
      for (const point of path) {
        if (![2,4].includes(point.length)) throw Error("Unsupported outline");
        point.forEach((v,i)=>{
          const k=i%2,delta=2*v-prev[k];
          prev[k]=2*v;
          if(!Number.isInteger(delta)) throw Error("Inexact outline");
          const code=delta<0?-2*delta-1:2*delta;
          put(i===0?2*code+Number(point.length===4):code);
        });
      }
    }
    glyphs[name]=Buffer.from(bytes).toString("base64");
  }
  return glyphs;
}
function decode(text) {
  const bytes=atob(text);
  let i=0;
  function take() {
    let n=0,b=0;
    for (;;) {
      const v=bytes.charCodeAt(i++);
      n|=(v&127)<<b;
      if(v<128) return n;
      b+=7;
    }
  }
  const advance=take(),paths=[];
  while(i<bytes.length) {
    const count=take(),path=[],prev=[0,0];
    for(let j=0;j<count;j++) {
      const flag=take(),point=[];
      for(let k=0;k<(flag&1?4:2);k++) {
        const v=k?take():flag>>1;
        prev[k%2]+=(v>>1)^-(v&1);
        point.push(prev[k%2]/2);
      }
      path.push(point);
    }
    paths.push(path);
  }
  return [advance,paths];
}
function embeddedResources() {
  const data=JSON.parse(readFileSync("contracts/render/packs/serif.json","utf8"));
  const packed=packedFont(data);
  for(const key of Object.keys(data)) if(JSON.stringify(data[key])!==JSON.stringify(decode(packed[key])))
    throw Error("Outline round trip failed: "+key);
  const hash=text=>JSON.stringify(createHash("sha256").update(text).digest("hex"));
  return {define:{__fontDigest:hash(JSON.stringify(data)),__shaperDigest:hash("scientific-outline-v1.0.0")},
    plugins:[{name:"outlines",setup(b){
      // esbuild passes native absolute paths to plugin hooks, including backslashes on Windows.
      // The name registry needs just the drawing record, not a startup
      // expansion of every quark family. Unlisted names still resolve normally.
      b.onResolve({filter:/^\.\/hadrons\.ts$/},args=>/[\\/]particles[\\/]registry\.ts$/.test(args.importer)?
        {path:"stock",namespace:"hadron-art"}:undefined);
      b.onLoad({filter:/.*/,namespace:"hadron-art"},()=>({loader:"js",resolveDir:process.cwd(),
        contents:'export {hadronNamed} from "./src/particles/hadrons.ts";export const namedHadrons=()=>('+JSON.stringify(hadrons)+')'}));
      b.onLoad({filter:/[\\/]semantics[\\/]appearance\.ts$/},()=>({
        loader:"js",contents:"export const appearance="+JSON.stringify(appearance)+",colours="+JSON.stringify(colours)
      }));
      // Parse static data with the JSON reader, avoiding thousands of
      // object literal initializers in the browser's script compiler.
      b.onLoad({filter:/[\\/](?:[^\\/]+\.schema|classic\.(?:library|profile)|scientific\.library|basic\.library)\.json$/},({path})=>({
        loader:"js",contents:"export default JSON.parse("+JSON.stringify(JSON.stringify(JSON.parse(readFileSync(path,"utf8"))))+")"
      }));
      b.onLoad({filter:/[\\/]serif\.json$/},()=>({loader:"js",contents:
        `const decode=${decode.toString()},packed=${JSON.stringify(packed)},table=Object.create(null);
          export default k=>table[k]??(packed[k]?(table[k]=decode(packed[k])):undefined);`}));
    }}]};
}
// Run the same schema readers and linkers on the exact private packs shipped
// in Studio. Bundle this small build-time verifier so Node 20 can run it too.
const verifier=await build({stdin:{resolveDir:process.cwd(),contents:`
  import {namedHadrons} from "./src/particles/hadrons.ts";
  export const hadrons=Object.fromEntries(Object.entries(namedHadrons()).map(([k,{particle}])=>[k,{particle}]));
  export {appearance,colours} from "./src/semantics/appearance.ts";
  import {prepare,fromDSL,toProblem} from "./src/semantics/index.ts";
  import library from "./contracts/layout/packs/classic.library.json";
  import profile from "./contracts/layout/packs/classic.profile.json";
  import basic from "./contracts/render/packs/basic.library.json";
  import extra from "./contracts/render/packs/scientific.library.json";
  import paper from "./contracts/render/packs/paper.theme.json";
  import mono from "./contracts/render/packs/mono.theme.json";
  import {resolve} from "./src/graphics/resources.ts";
  prepare(toProblem(fromDSL("i -- f")),{library,profile});
  const env=await resolve({...extra,cards:[...basic.cards,...extra.cards]},paper);
  const bw=await resolve({...extra,cards:[...basic.cards,...extra.cards]},mono);
  export default {mono:bw.manifest.theme,manifest:env.manifest,stats:[...env.stats]};
`},platform:"node",format:"esm",bundle:true,write:false});
const {default:verified,appearance,colours,hadrons}=await import("data:text/javascript;base64,"+
  Buffer.from(verifier.outputFiles[0].contents).toString("base64"));
const embedded=embeddedResources();
writeFileSync("src/studio/resources.json",JSON.stringify({...verified,
  font:JSON.parse(embedded.define.__fontDigest),shaper:JSON.parse(embedded.define.__shaperDigest)},null,2)+"\n");
// Both public entry points share one compiler, solver and SVG backend.
for(const browser of [true,false]) {
  const result=await build({...common,...embedded,entryPoints:[browser?"src/browser.ts":"src/index.ts"],
    define:{...embedded.define,__classicLinked:"true"},minify:true,metafile:true,
    ...(browser?{format:"iife",globalName:"feynjs"}:{format:"esm"}),outfile:outputs[+browser]});
  const files=Object.keys(result.metafile.inputs);
  if(files.some(p=>/^src\/(render|views|engines\/(forces|gnn|voronoi))\//.test(p)) ||
    !["src/studio/index.ts","src/layout/index.ts","src/backends/scene-svg.ts"].every(p=>files.includes(p)))
    throw Error("Invalid dependency graph for "+outputs[+browser]);
}
writeFileSync(outputs[2],readFileSync(outputs[1]));
// Independently usable low-level APIs.
for (const [name, entry] of Object.entries({
  layout:"layout/index", experimental:"layout/experimental", outputs:"backends/outputs",
  typography:"typography/public",
})) {
  const file="dist/feynjs-"+name+".mjs";
  const result=await build({...common,...(name==="typography"?embedded:{}),
    define:{...embedded.define,__classicLinked:"true"},entryPoints:["src/"+entry+".ts"],format:"esm",minify:true,metafile:true,outfile:file});
  for (const path of Object.keys(result.metafile.inputs)) {
    if (/^(scripts|node_modules|contracts\/models)\//.test(path) ||
        path.startsWith("src/render/") ||
        path.startsWith("src/engines/") && (name!=="experimental" || !/^src\/engines\/(gnn|voronoi)\//.test(path)))
      throw Error("Unexpected dependency in "+name+": "+path);
  }
  outputs.push(file);
}
// (esbuild leaves the letters inside regular expressions as they are: escaped here too, \uXXXX
// meaning the same in a regular expression as in a string)
for (const file of outputs) {
  const text = readFileSync(file, "utf8");
  writeFileSync(file, text.replace(/[\u0080-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`));
}
for (const name of ["experimental"])
  writeFileSync("docs/javascripts/feynjs-"+name+".mjs",readFileSync("dist/feynjs-"+name+".mjs"));
writeFileSync("docs/javascripts/LICENSE_DEJAVU.txt",readFileSync("contracts/render/packs/LICENSE_DEJAVU"));
