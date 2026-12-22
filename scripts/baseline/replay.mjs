// No FeynJS imports. Reconstruct an accepted artifact and its trace even after
// removal of the old solver, renderer, physical cards and browser dependencies.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { join } from "node:path";
import assert from "node:assert/strict";

const dir = new URL("../../test/fixtures/baseline/", import.meta.url);
const frames = JSON.parse(readFileSync(new URL("expected.json",dir)));
const pack = JSON.parse(gunzipSync(readFileSync(new URL("classic.json.gz",dir))));
const { version, cases, artwork, traces, ...rules } = pack;
assert.equal(version, 1);
const [which = "all", dest] = process.argv.slice(2);
const selected = cases.filter(f => which === "all" || f.id === which);
assert.ok(selected.length, "Unknown case " + which);
if (dest) {
  mkdirSync(dest);
  writeFileSync(join(dest,"rules.json"), JSON.stringify({version,...rules},null,2));
}
for (const input of selected) {
  const {id} = input;
  assert.match(id,/^[a-z0-9-]+$/);
  const frame = frames[id], trace = traces[id], svg = artwork[id];
  assert.equal(createHash("sha256").update(svg).digest("hex"), frame.svg, id);
  assert.ok(frame.panels.length && frame.frame[2]>0 && frame.frame[3]>0, id);
  // Reconstruct each ordered solve from its binding references. Also check
  // the recorded projected gradient at entry respects every locked coordinate.
  let initial, count = 0;
  for (const [event,a,b,c] of trace.events) {
    if (event === "initial") initial = {values:b, grad:c};
    if (event !== "balance") continue;
    const run = trace.runs[a], solve = run.solves[b];
    let offset = 0;
    for (const [i, [name,n]] of solve.forces.entries()) {
      const terms = run.terms.find(t => t.name === name);
      assert.equal(solve.bindings[i].length,n,id);
      for (const index of solve.bindings[i]) {
        const [points] = terms.rows[index];
        assert.ok(points.every(j => j>=0 && j<run.ids.length), id);
        offset++;
      }
    }
    assert.equal(initial.values.length,offset,id);
    solve.locked.forEach((held,k) => { if (held) assert.equal(initial.grad[k],0,id); });
    initial = undefined;
    count++;
  }
  assert.equal(count, trace.runs.reduce((n,r) => n+r.solves.length,0), id);
  if (dest) {
    writeFileSync(join(dest,id+".svg"),svg);
    writeFileSync(join(dest,id+".json"),JSON.stringify({input,frame,trace},null,2));
  }
  console.log(id, frame.panels.length, "panels,", count, "solves");
}
