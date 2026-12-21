import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import {gunzipSync} from "node:zlib";

test("LC-05 replay all Classic energies and unlocked gradients on every nonsingular run",()=>{
  const file="test/fixtures/baseline/classic.json.gz";
  const baseline=JSON.parse(gunzipSync(readFileSync(file)).toString());
  const expected=baseline.cases.flatMap(({id}:{id:string})=>
    baseline.traces[id].runs.map((_:unknown,index:number)=>[id,index]));
  const rows=JSON.parse(execFileSync(process.execPath,["scripts/layout-contracts/differential.mjs"],
    {encoding:"utf8",maxBuffer:8<<20}));
  assert.deepEqual(rows.map((r:{id:string;index:number})=>[r.id,r.index]),expected);
  for (const row of rows) {
    const name=row.id+" panel "+row.index;
    if (row.id==="coincident"||row.id.endsWith("-collapsed")) {
      assert.equal(row.code,"INFEASIBLE",name);
      continue;
    }
    assert.equal(row.status,"ok",name);
    assert.equal(row.reason,undefined,name);
    assert.equal(row.order.invoked,row.order.temporary,name);
    assert.deepEqual(row.rules.map((r:{lid:string})=>r.lid),baseline.catalog.map((c:{lid:string})=>c.lid));
    for (const rule of row.rules) {
      for (const samples of [rule.probes,...(rule.guard?[rule.guard]:[])]) {
        assert.equal(samples.length,3,name);
        for (const [i,p] of samples.slice(0,2).entries()) {
          const probe=name+" "+rule.lid+(i?" displaced":" initial");
          assert.ok(Math.abs(p.expected-p.actual)<=1e-8*(1+Math.abs(p.expected)),probe+" energy");
          assert.ok(p.gradient<=1e-5,probe+" gradient");
          if (rule.lid==="l000010") assert.equal(p.finite,0,probe+" fast path");
        }
      }
    }
  }
});
