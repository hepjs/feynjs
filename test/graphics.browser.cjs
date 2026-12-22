// Optional portability gate. Only serve the two new ESM artifacts, from memory.
const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { chromium, webkit } = require("playwright");
const assets = {
  "/graphics.mjs": readFileSync("dist/feynjs-graphics.mjs"),
  "/svg.mjs": readFileSync("dist/feynjs-scene-svg.mjs"),
};
const text = path => readFileSync(path,"utf8");
const data = {
  job: text("examples/render-contracts/exchange.job.json"),
  library: text("contracts/render/packs/basic.library.json"),
  theme: text("contracts/render/packs/ink.theme.json"),
  review: text("test/fixtures/render-contracts/review.scene.json"),
};
for (const engine of [chromium,webkit]) test(engine.name()+" · contracts without the main bundle",async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  const requests=[], errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",route=>{
    const url=new URL(route.request().url());
    requests.push(url.pathname);
    if (url.origin!=="https://contracts.test") return route.abort();
    if (url.pathname==="/") return route.fulfill({contentType:"text/html",body:"<!doctype html><body></body>"});
    if (!Object.hasOwn(assets,url.pathname)) return route.abort();
    return route.fulfill({contentType:"text/javascript",body:assets[url.pathname]});
  });
  await page.goto("https://contracts.test/");
  const report=await page.evaluate(async data=>{
    const {compile,indexScene,writeSVG}=await import("/graphics.mjs");
    const scene=await compile(data.job,data.library,data.theme);
    if (scene.kind==="error") throw Error(JSON.stringify(scene));
    const xml=new DOMParser();
    for (const source of [scene,scene,data.review,data.review]) {
      const svg=writeSVG(source,{title:'<script>document.body.remove()</script>'});
      const root=xml.parseFromString(svg,"image/svg+xml");
      if (root.documentElement.localName!=="svg" || root.querySelector("script,parsererror")) throw Error("bad SVG");
      document.body.append(document.importNode(root.documentElement,true));
    }
    return {scene,keys:[...document.querySelectorAll("[id]")].map(e=>e.id),
      count:document.querySelectorAll("svg").length,parts:indexScene(scene).owners.get("p/e1").map(n=>n.part)};
  },data);
  assert.deepEqual(report.parts,["outer/coil","inner/spine"]);
  assert.equal(new Set(report.keys).size,report.keys.length);
  assert.equal(report.count,4);
  const {compile}=await import("feynjs/graphics");
  const expected=await compile(data.job,data.library,data.theme);
  // Compare identity, geometry and paint with the Node engine.
  assert.equal(JSON.stringify(report.scene),JSON.stringify(expected));
  assert.deepEqual(requests,["/","/graphics.mjs"]);
  await page.reload();
  const pixels=await page.evaluate(async scene=>{
    const {writeSVG}=await import("/svg.mjs");
    const img=new Image();
    img.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(writeSVG(scene));
    await img.decode();
    const canvas=document.createElement("canvas");
    canvas.width=376;canvas.height=220;
    const ctx=canvas.getContext("2d");
    ctx.drawImage(img,0,0,376,220);
    return ctx.getImageData(0,0,376,220).data.filter((v,i)=>i%4===3 && v>0).length;
  },JSON.stringify(report.scene));
  assert.ok(pixels>400);
  assert.deepEqual(requests,["/","/graphics.mjs","/","/svg.mjs"]);
  assert.deepEqual(errors,[]);
});
