import { test } from "node:test";
import assert from "node:assert/strict";
import { boxAround, cellAreas } from "../src/engines/voronoi/cells.ts";
import { delaunay, incircle } from "../src/engines/voronoi/delaunay.ts";
test("a triangle is kept exactly when its circumcircle is empty", () => {
  const pts = Float64Array.from([0, 0, 4, 0, 1, 1, 3, 0.5, 2, 3]);
  const mesh = delaunay(pts);
  const n = pts.length >> 1;
  const kept = new Set<string>();
  for (let t = 0; t < mesh.triangles.length; t += 3) {
    const [a, b, c] = [mesh.triangles[t], mesh.triangles[t + 1], mesh.triangles[t + 2]];
    kept.add([a, b, c].sort((u, v) => u - v).join(","));
    for (let d = 0; d < n; d++) if (d !== a && d !== b && d !== c) {
      const inside = incircle(pts[2 * a], pts[2 * a + 1], pts[2 * b], pts[2 * b + 1], pts[2 * c], pts[2 * c + 1], pts[2 * d], pts[2 * d + 1]);
      assert.ok(inside <= 1e-6, `point ${d} sits inside triangle ${a},${b},${c}`);
    }
  }
  const brute = new Set<string>();
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    const turn = (pts[2 * j] - pts[2 * i]) * (pts[2 * k + 1] - pts[2 * i + 1]) - (pts[2 * j + 1] - pts[2 * i + 1]) * (pts[2 * k] - pts[2 * i]);
    if (Math.abs(turn) < 1e-9) continue;
    const [a, b, c] = turn > 0 ? [i, j, k] : [i, k, j];
    let empty = true;
    for (let d = 0; d < n; d++) if (d !== i && d !== j && d !== k) {
      if (incircle(pts[2 * a], pts[2 * a + 1], pts[2 * b], pts[2 * b + 1], pts[2 * c], pts[2 * c + 1], pts[2 * d], pts[2 * d + 1]) > 1e-8) empty = false;
    }
    if (empty) brute.add([i, j, k].sort((u, v) => u - v).join(","));
  }
  assert.deepEqual([...kept].sort(), [...brute].sort());
});

test("collinear sites and coincident sites still produce edges", () => {
  const line = delaunay(Float64Array.from([0, 0, 1, 0, 2, 0]));
  assert.deepEqual(line.edges, [[0, 1], [1, 2]]);
  const piled = delaunay(Float64Array.from([0, 0, 0, 0, 1, 0]));
  assert.ok(piled.edges.some(([a, b]) => a === 0 && b === 1));
});

test("clipped cells of a square partition the box and match", () => {
  const pts = Float64Array.from([0, 0, 1, 0, 1, 1, 0, 1]);
  const box = { minX: -1, minY: -1, maxX: 2, maxY: 2 };
  const areas = cellAreas(pts, delaunay(pts).neighbors, box);
  let sum = 0;
  for (const area of areas) sum += area;
  assert.ok(Math.abs(sum - 9) < 1e-6, `areas sum to ${sum}`);
  for (const area of areas) assert.ok(Math.abs(area - areas[0]) < 1e-6, `area ${area} against ${areas[0]}`);
});

test("an uneven set of cells has more area variance than an even one", () => {
  const box = boxAround(Float64Array.from([0, 0, 1, 0, 1, 1, 0, 1]), 0.5);
  const variance = (pts: Float64Array) => {
    const areas = cellAreas(pts, delaunay(pts).neighbors, box);
    let sum = 0;
    for (const area of areas) sum += area;
    const mean = sum / areas.length;
    let energy = 0;
    for (const area of areas) energy += (area - mean) * (area - mean);
    return energy;
  };
  const even = variance(Float64Array.from([0, 0, 1, 0, 1, 1, 0, 1]));
  const uneven = variance(Float64Array.from([0, 0, 0.15, 0, 1, 0, 1,2, 1]));
  assert.ok(uneven > even + 0.01, `uneven ${uneven} even ${even}`);
});


import {predict} from "../src/layout/experimental.ts";
import {stockDocument} from "../src/page.ts";
for(const mode of ["gnn","voronoi","voronoi-particles"]) {
  test(mode+" is explicit, deterministic and respects pins",()=>{
    const source="layout: "+mode+"\ni1 [e-] -- a -- i2 [e+]\na -- [gamma] b\nf1 [mu-] -- b -- f2 [mu+]\na at (1,2)";
    assert.throws(()=>stockDocument(source),e=>(e as {code:string}).code==="UNSUPPORTED");
    const run=()=>stockDocument(source,{predict}).panels[0];
    const p=run();
    assert.ok("layout" in p);
    assert.deepEqual(p,run());
    assert.deepEqual(p.layout.points.find(v=>v.id==="a")!.at,{x:p.problem.pitch,y:2*p.problem.pitch});
    assert.equal(p.layout.routes.length,5);
  });
}
