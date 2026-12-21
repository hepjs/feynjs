import test from "node:test";
import assert from "node:assert/strict";
import {render,stockDocument,writeSVG} from "../src/page.ts";
import cases from "./fixtures/migration.json" with {type:"json"};

// Old manuscripts spanning particle aliases, reactions, detector glyphs,
// labels, groups, projections and panels. Counts are per authored panel.
for (const [index,{source,panels}] of cases.entries()) {
  test("RC-27 manuscript "+index+" · "+source.split("\n")[0].slice(0,68),()=>{
    const doc=stockDocument(source);
    assert.deepEqual(doc.panels.map(({graph,scene})=>
      [graph.vertices.length,graph.edges.length,graph.groups.length,scene.nodes.length]),panels);
    const svg=render(source,{model:true});
    assert.doesNotMatch(svg,/NaN|Infinity/);
    assert.equal(svg.split("data-owner=").length-1,doc.scene.nodes.length);
    for(const p of doc.panels) if("layout" in p) {
      assert.equal(p.layout.routes.length,p.problem.edges.filter(e=>e.participation==="visible").length);
      for (const v of p.problem.vertices) if (v.fixed)
        assert.deepEqual(p.layout.points.find(point=>point.id===v.id)?.at,v.fixed);
      assert.equal(typeof writeSVG(p.scene),"string");
    }
  });
}

test("RC-27 invalid old input is diagnosed, never drawn using another engine",()=>{
  for (const source of ["a -- [gluonn] b","a -- [neutralno] b","a [dot, label=g, label side=up] -- b",
    "a [bag=xyz] -- b","i -- b [nucleus, A=4, Z=6] -- o","i -- b [nucleus] -- o",
    "b [right=of a]\na -- b","view: lattice\nlink: (1,1) to (3,1)"])
    assert.throws(()=>render(source),source);
});
