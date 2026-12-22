// Offline, single-renderer rehearsal. Never mutate the source package,
// publish a version, or run lifecycle scripts from either archive.
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {resolve,join} from "node:path";
import {tmpdir} from "node:os";
import {execFileSync} from "node:child_process";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {source} from "../baseline/inputs.mjs";
const [dir,archive]=process.argv.slice(2);
if(!dir||!archive) throw Error("Pass report directory and npm pack feynjs@0.10.3 archive");
const out=resolve(dir),stable=resolve(archive);
const sha=(file,alg="sha256")=>createHash(alg).update(readFileSync(file)).digest("hex");
assert.equal(sha(stable),"3b1c3a36109dcb8a4f747ecd847bd1d4858efdbfe74b4d207b7bd933dca76928");
mkdirSync(out,{recursive:true});
const work=mkdtempSync(join(tmpdir(),"feynjs-release-"));
const npm=(cwd,...args)=>execFileSync("npm",[...args,"--ignore-scripts","--offline","--no-audit","--no-fund"],{
  cwd,encoding:"utf8",env:{...process.env,npm_config_cache:join(work,"cache")}});
const {version,exports:entries}=JSON.parse(readFileSync("package.json"));
assert.equal(entries["."],entries["./studio"]);
const [info]=JSON.parse(npm(process.cwd(),"pack","--json","--pack-destination",out));
const candidate=join(out,info.filename);
const paths=info.files.map(f=>f.path);
assert.ok(paths.includes("dist/feynjs.min.js")&&paths.includes("dist/feynjs.mjs"));
assert.ok(!paths.some(p=>/feynjs-(studio|full)[.]/.test(p)));
assert.ok(paths.includes("contracts/render/packs/LICENSE_DEJAVU"));
const manuscript=join(work,"original.feynjs");
writeFileSync(manuscript,source("cc03-z"));
const initial=sha(manuscript);
const results=[];
for (const [name,tarball,cmd] of [["previous",stable,"render"],["migrated",candidate,"render"],["new",candidate,"render"],["rollback",stable,"render"]]) {
  const cwd=join(work,name);
  mkdirSync(cwd);
  npm(cwd,"install",tarball,...(tarball===candidate?[resolve("node_modules/zod")]:[]));
  const bin=join(cwd,"node_modules/.bin/feynjs");
  const svg=execFileSync(bin,[cmd,manuscript]);
  assert.match(svg.toString(),/<svg/);
  if(tarball===candidate) {
    assert.match(svg.toString(),/data-owner/);
    execFileSync(process.execPath,["--input-type=module","-e",
      'import * as a from "feynjs";import * as b from "feynjs/studio";if(a!==b||typeof a.writeSVG((await a.documentView("i -- a -- f")).scene)!=="string")process.exit(1);'],{cwd});
    const inspect=JSON.parse(execFileSync(bin,["studio","inspect",manuscript]));
    assert.ok(inspect.panels[0].owners.length);
  }
  assert.equal(sha(manuscript),initial);
  results.push({name,package:sha(tarball),svg:createHash("sha256").update(svg).digest("hex")});
}
assert.equal(results[0].svg,results[3].svg);
assert.equal(results[1].svg,results[2].svg);
writeFileSync(join(out,"rollback.json"),JSON.stringify({version,initial,results},null,2));
console.log(candidate);
