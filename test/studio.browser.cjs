const test=require("node:test");
const assert=require("node:assert/strict");
const {chromium,webkit}=require("playwright");
const source="i1 [e-] -- a -- i2 [e+]\na -- [photon] b\nf1 [mu-] -- b -- f2 [mu+]";
const url=new URL("/playground/",process.env.FEYNJS_TEST_URL||"http://127.0.0.1:8000").href;
for (const engine of [chromium,webkit]) test(engine.name()+" · Studio, Canvas and export",async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1280,height:920}});
  const errors=[],requests=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",req=>requests.push(req.url()));
  page.setDefaultTimeout(7000);
  await page.goto(url);
  const el=s=>page.locator(s),click=s=>el(s).click();
  await el(".pg-source").fill(source);
  assert.equal(requests.filter(s=>s.includes("studio")).length,0);
  const open=async()=>{await click("[data-do=studio]");await el(".contract-studio canvas").waitFor();};
  await open();
  const pick=s=>el(".contract-studio "+s);
  await pick("[data-id]").selectOption("b");
  const x=()=>pick("[data-x]").inputValue(),original=await x();
  await pick("[data-x]").fill("2.125");
  await pick("[data-y]").fill("0.75");
  await pick("[data-move]").click();
  await pick("canvas").press("ArrowRight");
  assert.equal(await x(),"2.225");
  await pick("[data-undo]").click();
  assert.equal(await x(),"2.125");
  if (process.env.FEYNJS_SCREENSHOTS) await page.screenshot({path:process.env.FEYNJS_SCREENSHOTS+"/"+engine.name()+"-studio.png"});
  const [download]=await Promise.all([page.waitForEvent("download"),pick("[data-file=png]").click()]);
  assert.equal(download.suggestedFilename(),"diagram.png");
  assert.ok(require("node:fs").statSync(await download.path()).size>1024);
  await pick("[data-apply]").click();
  assert.match(await el(".pg-source").inputValue(),/b at \(2\.125, 0\.75\)/);
  await open();await pick("[data-id]").selectOption("b");
  assert.equal(await x(),"2.125");assert.notEqual(await x(),original);
  await pick("[data-close]").click();
  const first="--- left\n"+source+"\n--- right\n";
  await el(".pg-source").fill(first+source);
  await open();
  await pick("[data-panel-id]").selectOption("1");
  await pick("[data-id]").selectOption("b");
  await pick("[data-x]").fill("2.375");
  await pick("[data-move]").click();
  await pick("[data-panel-id]").selectOption("0");
  assert.ok(await pick("[data-undo]").isDisabled());
  await pick("[data-id]").selectOption("b");
  assert.equal(await x(),original);
  const [json]=await Promise.all([page.waitForEvent("download"),pick("[data-file=json]").click()]);
  const scene=JSON.parse(require("node:fs").readFileSync(await json.path(),"utf8"));
  assert.deepEqual([...new Set(scene.nodes.map(n=>n.panel))],["panel1","panel2"]);
  await pick("[data-apply]").click();
  const combined=await el(".pg-source").inputValue();
  assert.ok(combined.startsWith(first));
  assert.match(combined.slice(first.length),/b at \(2\.375,/);
  await open();await pick("[data-panel-id]").selectOption("1");
  await pick("[data-id]").selectOption("b");
  assert.equal(await x(),"2.375");
  await pick("[data-close]").click();
  const result=await page.evaluate(async source=>{
    const api=window.feynjs;
    const {scene,layout}=await api.picture(source);
    const ctx=document.createElement("canvas").getContext("2d"),stats=[];
    for(const scale of [1,2,3]) {
      const times=[];
      for(let i=0;i<12;i++){
        const start=performance.now();
        const r=api.paintCanvas(scene,ctx,{scale});
        if (r.width!==Math.ceil(scale*scene.frame.width)) throw Error("Wrong raster size");
        if (ctx.getImageData(0,0,1,1).data[3]!==0) throw Error("Missing alpha");
        times.push(performance.now()-start);
      }
      api.paintCanvas(scene,ctx,{scale,background:"#ff00ff"});
      if(ctx.getImageData(0,0,1,1).data.join()!=="255,0,255,255") throw Error("Wrong background");
      stats.push({scale,maxMs:Math.max(...times),bytes:ctx.canvas.width*ctx.canvas.height*4});
    }
    return {stats,layout:JSON.stringify(layout),scene:JSON.stringify(scene)};
  },source);
  const reference=await (await import("feynjs/studio")).picture(source);
  assert.ok(result.layout===JSON.stringify(reference.layout),"Layout differs from Node");
  assert.ok(result.scene===JSON.stringify(reference.scene),"Scene differs from Node");
  t.diagnostic(JSON.stringify(result.stats));
  assert.deepEqual(errors,[]);
});

for (const engine of [chromium,webkit]) test(engine.name()+" · Studio keeps an engineering grid fixed while editing",async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1280,height:920}});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(5500);
  await page.goto(url);
  const input="a at (0,0)\nb at (2,1)\na -- b";
  await page.locator(".pg-source").fill(input);
  await page.locator("[data-do=studio]").click();
  const dialog=page.locator(".contract-studio");
  const pick=s=>dialog.locator("[data-"+s+"]");
  const canvas=dialog.locator("canvas");
  await canvas.waitFor();
  // Measure both axes using actual grid pixels in a clear strip at the edge.
  // A CSS recentering, raster resize or change of grid phase must all fail.
  const grid=()=>canvas.evaluate(c=>{
    const {x,y,width,height}=c.getBoundingClientRect(),ctx=c.getContext("2d");
    const strip=(x,w,h)=>Array.from(ctx.getImageData(x,0,w,h).data).filter((_,i)=>i%4===3).join(",");
    return {x,y,width,height,w:c.width,h:c.height,top:strip(0,c.width,3),right:strip(c.width-3,3,c.height)};
  });
  const same=async expected=>{
    const g=await grid();
    for (const k of Object.keys(g)) assert.ok(g[k]===expected[k],"Grid moved on "+k);
  };
  const move=async(x,y)=>{
    await pick("x").fill(String(x));await pick("y").fill(String(y));
    await pick("move").click();
  };
  const capture=async name=>{
    if(process.env.FEYNJS_SCREENSHOTS)
      await canvas.screenshot({path:process.env.FEYNJS_SCREENSHOTS+"/"+engine.name()+"-grid-"+name+".png"});
  };
  const start=await grid();
  await capture("before");
  assert.match(start.top,/[1-9]/);
  await pick("id").selectOption("a");
  await move(-.2,.3);
  await same(start);
  await canvas.press("ArrowRight");
  await same(start);
  await pick("undo").click();
  await same(start);
  // Find the selected blue ring, rather than duplicating the camera math.
  const ring=()=>canvas.evaluate(c=>{
    const r=c.getBoundingClientRect(),p=c.getContext("2d").getImageData(0,0,c.width,c.height).data;
    let left=c.width,top=c.height,right=0,bottom=0;
    for(let i=0;i<p.length;i+=4) if(p[i]===22&&p[i+1]===138&&p[i+2]===209&&p[i+3]>230) {
      const x=(i/4)%c.width,y=Math.floor(i/4/c.width);
      left=Math.min(x,left);right=Math.max(x,right);top=Math.min(y,top);bottom=Math.max(y,bottom);
    }
    if(!right)throw Error("No selected point");
    return {x:r.left+(left+right+1)*r.width/(2*c.width),y:r.top+(top+bottom+1)*r.height/(2*c.height)};
  });
  const origin=await ring();
  await canvas.press("ArrowRight");
  const cell=(await ring()).x-origin.x;
  assert.ok(cell>5);
  await pick("undo").click();
  const drag=async()=>{
    await page.mouse.move(origin.x,origin.y);
    await page.mouse.down();
    await page.mouse.move(origin.x+cell*3,origin.y-cell*2,{steps:4});
    await dialog.locator(".cs-target").waitFor();
    await same(start);
  };
  await drag();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  assert.ok(await dialog.isVisible());
  assert.equal(await pick("x").inputValue(),"-0.2");
  await drag();
  await page.mouse.up();
  assert.equal(await pick("x").inputValue(),"0.1");
  assert.equal(await pick("y").inputValue(),"0.5");
  await same(start);
  await capture("after");
  await pick("theme").selectOption("night");
  await same(start);
  await pick("snap").click();
  await same(start);
  await move(-6,2);
  await same(start);
  assert.ok(await pick("fit").evaluate(b=>b.classList.contains("cs-clipped")));
  const download=async()=>{
    const [file]=await Promise.all([page.waitForEvent("download"),dialog.locator("[data-file=json]").click()]);
    return require("node:fs").readFileSync(await file.path(),"utf8");
  };
  const before=await download();
  await pick("fit").click();
  assert.ok(!await pick("fit").evaluate(b=>b.classList.contains("cs-clipped")));
  assert.notEqual((await grid()).top,start.top);
  assert.equal(await download(),before);
  await pick("close").click();
  await page.locator(".pg-source").fill("--- A\n"+input+"\n--- B\ni -- a -- b -- f");
  await page.locator("[data-do=studio]").click();
  await canvas.waitFor();
  const first=await grid();
  await pick("panel-id").selectOption("1");
  const second=await grid();
  await pick("hold").uncheck();
  await pick("id").selectOption("b");
  await move(1.7,.4);
  await same(second);
  await pick("panel-id").selectOption("0");
  await same(first);
  await pick("panel-id").selectOption("1");
  await same(second);
  await pick("undo").click();
  await same(second);
  await page.setViewportSize({width:390,height:844});
  await pick("fit").click();
  const narrow=await grid();
  assert.ok(narrow.width<390);
  await canvas.press("ArrowUp");
  await same(narrow);
  await pick("undo").click();
  await same(narrow);
  assert.deepEqual(errors,[]);
});

for(const engine of [chromium,webkit]) test(engine.name()+" · shared Studio draft and large canvas",async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  const p=await browser.newPage();
  await p.goto(url);
  const sourceBox=p.locator(".pg-source");
  await sourceBox.fill(source);
  await p.locator("[data-do=studio]").click();
  const item=s=>p.locator(".contract-studio [data-"+s+"]");
  await item("id").selectOption("b");
  await item("x").fill("2.25");
  await item("move").click();
  await p.waitForSelector(".contract-studio [data-undo]:enabled");
  await item("share").click();
  await item("link").waitFor();
  const href=await item("link").getAttribute("href");
  assert.match(href,/&studio=1$/);
  assert.equal(await sourceBox.inputValue(),source);
  const reopened=await browser.newPage();
  await reopened.goto(href);
  await reopened.locator(".contract-studio [data-id]").selectOption("b");
  assert.equal(await reopened.locator(".contract-studio [data-x]").inputValue(),"2.25");
  assert.ok((await reopened.locator(".contract-studio canvas").getAttribute("aria-label")).includes("a"));
  const stats=await p.evaluate(async source=>{
    const api=window.feynjs;
    const {scene}=await api.documentView(Array.from({length:16},(_,i)=>"--- Run "+i+"\n"+source).join("\n"),{columns:4});
    const index=api.hitIndex(scene);
    const panels=new Set(scene.nodes.map(n=>n.panel));
    if(panels.size!==16) throw Error("Lost panel");
    const ctx=document.createElement("canvas").getContext("2d");
    const sizes=[];
    for(const scale of [1,2,3]) {
      const times=[];
      for(let frame=0;frame<10;frame++) {
        const start=performance.now();
        api.paintCanvas(scene,ctx,{scale});
        ctx.getImageData(0,0,1,1);
        times.push(performance.now()-start);
      }
      const {width,height}=ctx.canvas;
      if(width!==Math.ceil(scale*scene.frame.width)||height!==Math.ceil(scale*scene.frame.height)) throw Error("Bad raster");
      for (const id of panels) {
        const n=scene.nodes.find(n=>n.panel===id&&n.contours.length);
        if(!index(n.contours[0].start,2,id).some(hit=>hit.panel===id)) throw Error("Hit identity "+id);
      }
      sizes.push({scale,rgbaBytes:width*height*4,medianMs:times.sort((a,b)=>a-b)[5],maxMs:times[9]});
    }
    return {nodes:scene.nodes.length,sceneBytes:new TextEncoder().encode(JSON.stringify(scene)).length,sizes};
  },source);
  t.diagnostic(JSON.stringify(stats));
  assert.ok(stats.nodes>100&&stats.sizes[2].rgbaBytes>8*stats.sizes[0].rgbaBytes);
});

for(const engine of [chromium,webkit]) test(engine.name()+" · complete DSL corpus against installed Node module",async t=>{
  const browser=await engine.launch();
  t.after(()=>browser.close());
  const p=await browser.newPage();
  await p.goto(url);
  const {cases}=await import("../scripts/baseline/inputs.mjs");
  const api=await import("feynjs/studio"),{predict}=await import("feynjs/experimental");
  const inputs=cases.filter(c=>c.source&&!c.pins&&c.id!=="coincident");
  const results=await p.evaluate(async inputs=>{
    const api=window.feynjs;
    const {predict}=await import("/javascripts/feynjs-experimental.mjs");
    const all=[];
    for(const {source} of inputs) {
      const v=await api.documentView(source,{predict});
      all.push([JSON.stringify(v.panels.map(p=>p.layout?.points)),api.writeSVG(v.scene,{prefix:"parity"})]);
    }
    return all;
  },inputs);
  const errors=[];
  for(const [i,{id,source}] of inputs.entries()){
    const v=await api.documentView(source,{predict});
    if(results[i][0]!==JSON.stringify(v.panels.map(p=>p.layout?.points))) errors.push(id+" positions");
    if(results[i][1]!==api.writeSVG(v.scene,{prefix:"parity"})) errors.push(id+" SVG");
  }
  assert.deepEqual(errors,[]);
});
