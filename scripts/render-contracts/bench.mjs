// End-to-end comparison of the two isolated browser paths. Each document loads only
// one implementation. No test code or benchmark data belongs to the package.
import {createRequire} from "node:module";
import {readFileSync} from "node:fs";
import {gzipSync} from "node:zlib";
import {source,read,sha} from "../baseline/inputs.mjs";
const {chromium,webkit}=createRequire(import.meta.url)("playwright");
const {profiles,samples,warmup}=read("budget.json"),src=source("annihilation");
const previous=readFileSync(process.argv[2]);
if (sha(previous)!=="20cde4ee53600e137d1592ad91f5b59925a81788a1f9253459b0630b93c83bd7")
  throw Error("Expected the frozen pre-cutover browser bundle");
const report=[];
const summary=v=>{
  const times=v.slice().sort((a,b)=>a-b);
  return {p50:times[Math.ceil(times.length*.5)-1],p95:times[Math.ceil(times.length*.95)-1]};
};
for(const engine of [chromium,webkit]) {
  const browser=await engine.launch();
  try {
    for(const {width,height,touch} of profiles) for(const studio of [false,true]) {
      const file=studio?"feynjs.min.js":"previous.js";
      const js=studio?readFileSync("dist/"+file):previous;
      const cold=[],redraw=[],move=[];
      for (let trial=0;trial<samples;trial++) {
        const page=await browser.newPage({viewport:{width,height},hasTouch:touch});
        await page.route("**/*",route=>{
          const path=new URL(route.request().url()).pathname;
          if(path==="/") return route.fulfill({contentType:"text/html",body:"<!doctype html><div id='figure'></div>"});
          if(path==="/"+file) return route.fulfill({contentType:"text/javascript",body:js});
          return route.abort();
        });
        await page.goto("https://example.test/");
        const data=await page.evaluate(async({file,studio,src,samples,warmup})=>{
          const start=performance.now();
          const api=await new Promise((ok,fail)=>{
            const script=document.createElement("script");script.src="/"+file;
            script.onload=()=>ok(window.feynjs);script.onerror=fail;document.head.append(script);
          });
          const div=document.querySelector("#figure");
          let sequence=0;
          async function render(src) {
            const t=performance.now();
            const prefix="warm"+sequence++;
            const svg=api.render(src,{idPrefix:prefix});
            if(typeof svg!=="string") throw Error("Render failed");
            div.innerHTML=svg;div.querySelector("svg").getBoundingClientRect();
            return performance.now()-t;
          }
          await render(src);
          const first=performance.now()-start,redraw=[],move=[];
          for(let i=0;i<warmup+samples;i++) {
            const a=await render(src),b=await render(src+"\nb at (2,"+((i+1)/100)+")");
            if(i>=warmup){redraw.push(a);move.push(b);}
          }
          return {first,redraw,move};
        },{file,studio,src,samples:trial===0?samples:0,warmup:trial===0?warmup:0});
        cold.push(data.first);redraw.push(...data.redraw);move.push(...data.move);
        await page.close();
      }
      report.push({browser:engine.name(),version:browser.version(),width,file,raw:js.length,gzip6:gzipSync(js,{level:6}).length,
        firstMs:summary(cold),redrawMs:summary(redraw),moveMs:summary(move),samples:{cold,redraw,move}});
    }
  } finally {await browser.close();}
}
console.log(JSON.stringify(report,null,2));
