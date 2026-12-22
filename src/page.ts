// Browser and Node use the same contract pipeline. Only the built-in resources
// can be called synchronously. External cards use picture() or documentView().
import {stockDocument,describeGraph,writeSVG,writeTikZ} from "./studio/index.ts";
import {sourceOf,type DiagramInput} from "./tools/interchange.ts";
import {addDownloadButton} from "./download.ts";
import type {Scene} from "./graphics/document.ts";
export * from "./studio/index.ts";
export {parse} from "./parse/parse.ts";
export {FeynError} from "./model.ts";
export {registerParticle,registerLineStyle,lookupParticle,particleNames,STYLES as lineStyles} from "./particles/registry.ts";
export type {DiagramInput,DiagramVertex,DiagramEdge} from "./tools/interchange.ts";
export type {Diagram,Edge,Vertex,EdgeStyle} from "./model.ts";
export type {Particle} from "./particles/registry.ts";

export interface RenderOptions {
  idPrefix?:string; model?:boolean; standalone?:boolean; levels?:boolean; tooltips?:boolean;
  columns?:number; predict?:NonNullable<Parameters<typeof stockDocument>[1]>["predict"];
}

type Panel=ReturnType<typeof stockDocument>["panels"][number];
function metadata(p:Panel,contract?:unknown) {
  const graph=p.graph;
  if (!("layout" in p)) return {vertices:[],edges:[],projection:graph.directives.view};
  const at=new Map(p.layout.points.map(v=>[v.id,v.at]));
  return {unit:{x:p.problem.pitch,y:p.problem.pitch},contract,vertices:graph.vertices.map(v=>{
    const point=at.get(v.id)!;
    return {id:v.id,x:point.x,y:-point.y,at:[point.x/p.problem.pitch,point.y/p.problem.pitch],role:v.role==="internal"?undefined:v.role,label:v.art.label,
      particle:graph.edges.find(e=>e.from===v.id||e.to===v.id)?.name};
  }),edges:graph.edges.map(e=>({id:e.id,from:e.from,to:e.to,line:e.art.style.line,particle:e.name,uid:e.uid})),
    groups:graph.groups,why:p.layout.why};
}

export function renderScene(scene:Scene,panels:Panel[],options:RenderOptions={},contract?:unknown) {
  const title=panels.map(p=>describeGraph(p.graph).title).join(" / ");
  const model=options.model?(panels.length===1?metadata(panels[0],contract):{panels:panels.map(p=>metadata(p))}):undefined;
  const svg=writeSVG(scene,{prefix:options.idPrefix??"feyn",title,world:true,model});
  if(typeof svg!=="string") throw svg;
  return svg;
}
export function render(input:string|DiagramInput,options:RenderOptions={}) {
  const doc=stockDocument(sourceOf(input),{columns:options.columns,predict:options.predict});
  return renderScene(doc.scene,doc.panels,options);
}
export type TikzOptions={standalone?:boolean;unit?:number;predict?:RenderOptions["predict"]};
export function toTikz(input:string|DiagramInput,options:TikzOptions={}) {
  const result=writeTikZ(stockDocument(sourceOf(input),{predict:options.predict}).scene,options.standalone!==false,
    options.unit===undefined?1:options.unit*72/(2.54*40));
  if(typeof result!=="string") throw result;
  return result;
}

export interface RunOptions extends RenderOptions {
  /** elements whose text content is diagram source */
  querySelector?: string;
  root?: ParentNode;
  /** a quiet download button on each diagram, offering it as SVG or PNG */
  download?: boolean;
  /**
   * Draw without holding up the page: the diagrams on screen first, a few at a time with the
   * browser free to respond between them, and the rest as they come within two screens of view
   * (all of them before the page is printed). run() then returns before they are drawn. Off,
   * run() draws every diagram before it returns; on when feynjs draws a page by itself.
   */
  progressive?: boolean;
}

let diagramCounter = 0;

/**
 * Replace every matching element's text with its rendered diagram. Safe to call repeatedly.
 * By default: elements with the class `feynman`, and the ```feynman (or ```feynjs) code blocks Markdown tools
 * write (`<pre><code class="language-feynman">`, from GitHub Pages, Hugo, Jekyll, markdown-it;
 * Sphinx's `<div class="highlight-feynman">` from a reST code-block or a MyST fence).
 */
export function run(options: RunOptions = {}): void {
  const { querySelector, root = document, download, progressive, ...renderOptions } = options;

  // (a Markdown code block becomes a plain element first, in place of the block: plain Markdown
  // writes <pre><code class="language-feynman">; highlighters such as MkDocs's and Zensical's
  // put the class on a wrapper round the <pre>; Sphinx writes <div class="highlight-feynman">
  // <div class="highlight"><pre>, with no <code>, for a reST code-block or a MyST fence)
  const replace = (block: HTMLElement, text: string) => {
    if (!block.isConnected) return;
    const holder = document.createElement("div");
    holder.className = "feynman";
    holder.textContent = text;
    block.replaceWith(holder);
  };
  if (!querySelector) {
    // (```feynjs is the same as ```feynman)
    root.querySelectorAll<HTMLElement>("pre > code.language-feynman, .language-feynman > pre > code, pre > code.language-feynjs, .language-feynjs > pre > code").forEach((code) => {
      const pre = code.parentElement!, wrapper = pre.parentElement;
      const wrapped = wrapper && (wrapper.classList.contains("language-feynman") || wrapper.classList.contains("language-feynjs")) && !wrapper.classList.contains("feynman");
      replace(wrapped ? wrapper! : pre, code.textContent ?? "");
    });
    root.querySelectorAll<HTMLElement>(".highlight-feynman > .highlight > pre, .highlight-feynjs > .highlight > pre").forEach((pre) => {
      replace(pre.parentElement!.parentElement!, pre.textContent ?? "");
    });
  }
  const selector = querySelector ?? ".feynman:not([data-processed])";
  const elements = Array.from(root.querySelectorAll<HTMLElement>(selector)).filter((element) => !element.dataset.processed);
  const draw = (element: HTMLElement) => drawElement(element, renderOptions, download);
  if (progressive) drawProgressively(elements, draw);
  else elements.forEach(draw);
}

/** One element's source drawn in its place (or the error, with the source, where it cannot be). */
function drawElement(element: HTMLElement, renderOptions: RenderOptions, download: boolean | undefined): void {
  if (element.dataset.processed === "true") return;
  const source = element.textContent ?? "";
  const n = diagramCounter++;
  element.dataset.processed = "true";
  try {
    const svg = render(source, { ...renderOptions, idPrefix: `feyn${n}` });
    element.classList.add("feynjs-rendered");
    if (!download) { element.innerHTML = svg; return; }
    element.innerHTML = `<span class="feynjs-figure">${svg}</span>`;
    const standalone = () => render(source, { ...renderOptions, idPrefix: `feyn${n}x`, standalone: true });
    addDownloadButton(element.firstElementChild as HTMLElement, standalone,  `feynman-diagram-${n + 1}`, element.querySelector('title')?.textContent??undefined, () => toTikz(source, { standalone: true }));
  } catch (error) {
    const message = document.createElement("pre");
    message.className = "feynjs-error";
    message.textContent = `feynjs: ${(error as Error).message}\n\n${source.trim()}`;
    element.replaceChildren(message);
  }
}

/** How long one turn of progressive drawing may hold the page before the browser gets it back. */
const SLICE_MS = 8;

/**
 * Draws `elements` without holding up the page (run's `progressive`): those on screen at once,
 * the rest as they come within two screens of view, in order, in turns of about SLICE_MS, each
 * giving the page back to the browser (to paint, scroll and answer input) before the next. A diagram takes a few
 * milliseconds; a page of hundreds drawn at once would freeze a slow phone for seconds.
 */
function drawProgressively(elements: HTMLElement[], draw: (element: HTMLElement) => void): void {
  const queue: HTMLElement[] = [];
  let waiting = false;
  // (a message, not setTimeout: nested timeouts wait at least 4 ms each, a turn's worth)
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    waiting = false;
    const start = performance.now();
    while (queue.length) {
      draw(queue.shift()!);
      if (performance.now() - start > SLICE_MS) break;
    }
    if (queue.length) next();
  };
  const next = () => { if (!waiting) { waiting = true; channel.port2.postMessage(0); } };
  const add = (element: HTMLElement) => { queue.push(element); next(); };
  // (marked at once, so a second run() leaves them to this one)
  for (const element of elements) element.dataset.processed = "pending";
  if (typeof IntersectionObserver !== "function") { elements.forEach(add); return; }
  // (those on screen now, at once, before the browser paints: drawn later, each would push the
  // text below it as it replaced its source; there are only ever a few)
  const height = innerHeight;
  const onScreen = elements.filter((element) => { const r = element.getBoundingClientRect(); return r.bottom > 0 && r.top < height; });
  onScreen.forEach(draw);
  elements = elements.filter((element) => element.dataset.processed === "pending");
  // (two screens' height ahead, above and below, so a reader scrolling, even a screen at a flick,
  // meets diagrams already drawn rather than watching them replace their source)
  const near = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      near.unobserve(entry.target);
      add(entry.target as HTMLElement);
    }
  }, { rootMargin: "200% 0px" });
  elements.forEach((element) => near.observe(element));
  // (a printed page has no screen to come near: everything, before it prints)
  addEventListener("beforeprint", () => {
    for (const element of elements) if (element.dataset.processed === "pending") { near.unobserve(element); draw(element); }
  }, { once: true });
}

// On a page, feynjs draws every diagram once the page has loaded, as Mermaid does, so a script
// tag is all a site needs. A site that calls run() itself (with its own options) does so first,
// and what it has drawn is left alone; startOnLoad(false) turns this off.
let drawOnLoad = true;
/** Whether feynjs draws a page's diagrams by itself once the page has loaded (it does unless told not to). */
export function startOnLoad(on: boolean): void { drawOnLoad = on; }
/**
 * Draw the page's diagrams once it has loaded, and again on each page a site swaps in without
 * reloading (Zensical and MkDocs Material say so through document$). The browser file calls this,
 * so the script tag alone is enough there; a program that imports feynjs draws when it asks to.
 */
export function drawPageOnLoad(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const go = () => setTimeout(() => { if (drawOnLoad) run({ progressive: true }); }, 0);
  if (document.readyState === "complete") go();
  else window.addEventListener("load", go, { once: true });
  // Zensical and MkDocs Material swap pages in without reloading ("instant navigation") and say
  // so through document$; drawing again on each is what makes the script tag alone enough there
  // (a site's own document$ handler, subscribed earlier, still runs first)
  const instant = () => {
    const pages = (window as unknown as { document$?: { subscribe(next: () => void): unknown } }).document$;
    if (pages && typeof pages.subscribe === "function") pages.subscribe(go);
  };
  if (document.readyState === "complete") instant();
  else window.addEventListener("load", instant, { once: true });
}
