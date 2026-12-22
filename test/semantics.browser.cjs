// Run with an external Playwright installation against the published ESM file.
const test=require("node:test");
const assert=require("node:assert/strict");
const { chromium, webkit }=require("playwright");
const { readFileSync }=require("node:fs");
const read=name=>JSON.parse(readFileSync(name+".json","utf8"));
const data={
  source:read("test/fixtures/baseline/cases").find(c=>c.id==="cc03-nu").source,
  catalog:{schemaVersion:1,...read("contracts/quantum-numbers"),particles:read("contracts/particles"),
    models:[read("contracts/models/sm")],examples:[]},
  library:read("contracts/render/packs/basic.library"),bindings:read("contracts/render/packs/cc03.bindings"),
  classic:{library:read("test/fixtures/layout-contracts/classic.library"),profile:read("test/fixtures/layout-contracts/classic.profile")},
};
async function run({source,catalog,library,bindings,classic,entry}) {
  const {registry,fromDSL,mapper,prepare,toProblem}=await import(entry);
  const book=registry(catalog);
  const graph=fromDSL(source,{book,model:"sm"});
  const layout=prepare(toProblem(graph),classic,book);
  const pick=mapper(book,bindings,library);
  return JSON.stringify({graph,layout,decisions:graph.edges.map(e=>pick({model:graph.model,uid:e.uid,input:"path"}))});
}
for (const engine of [chromium,webkit]) test(engine.name()+" · isolated semantics and topology",async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  const requests=[];
  await page.route("**/*",route=>{
    const url=new URL(route.request().url());
    requests.push(url.pathname);
    if (url.pathname==="/") return route.fulfill({body:"<!doctype html><body></body>",contentType:"text/html"});
    if (url.pathname!=="/semantic.mjs") return route.abort();
    return route.fulfill({body:readFileSync("dist/feynjs-semantics.mjs"),contentType:"text/javascript"});
  });
  await page.goto("https://example.test/");
  assert.equal(await page.evaluate(run,{...data,entry:"/semantic.mjs"}),await run({...data,entry:"feynjs/semantics"}));
  assert.deepEqual(requests,["/","/semantic.mjs"]);
});
