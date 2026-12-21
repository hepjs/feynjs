// Verify that the bundled shortcuts are transparent on the full recorded corpus.
import assert from "node:assert/strict";
import {cases} from "../baseline/inputs.mjs";
import * as source from "../../src/studio/index.ts";
import * as bundle from "feynjs/studio";
import {predict} from "../../src/layout/experimental.ts";
const resources=await bundle.typography(bundle.library,bundle.themes.paper);
assert.equal(resources.kind,"ready");
const outputs=[];
for (const c of cases.filter(c=>c.source)) {
  async function draw(api) {
    try {
      const view=await api.documentView(c.source,{predict});
      const svg=api.writeSVG(view.scene,{prefix:"parity"});
      assert.equal(typeof svg,"string");
      return {status:"ok",svg,view};
    } catch (e) {
      if(e.code!=="INFEASIBLE") throw e;
      return {status:e.code};
    }
  }
  const expected=await draw(source),actual=await draw(bundle);
  assert.equal(actual.status,c.pins||c.id==="coincident"?"INFEASIBLE":"ok",c.id);
  assert.deepEqual(actual,expected,c.id);
  outputs.push({id:c.id,status:actual.status});
}
const probe=await bundle.picture("i -- a -- f");
assert.deepEqual(probe.manifest,resources.manifest);
console.log(JSON.stringify(outputs,null,2));
