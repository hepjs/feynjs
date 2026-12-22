import {hypot} from "../geometry/portable-math.ts";
import {footprints} from "../semantics/footprints.ts";
import {ink,projection} from "./views.ts";
import {page,crossings} from "./editor.ts";
import resultSchema from "../../contracts/layout/v1/result.schema.json" with {type:"json"};
import {documentOf} from "../semantics/registry.ts";
import symbols from "../../contracts/render/packs/symbols.json" with {type:"json"};
import basic from "../../contracts/render/packs/basic.library.json" with {type:"json"};
import extra from "../../contracts/render/packs/scientific.library.json" with {type:"json"};
import paper from "../../contracts/render/packs/paper.theme.json" with {type:"json"};
import night from "../../contracts/render/packs/night.theme.json" with {type:"json"};
import mono from "../../contracts/render/packs/mono.theme.json" with {type:"json"};
import standard from "../../contracts/render/packs/standard.bindings.json" with {type:"json"};
import nucleon from "../../contracts/render/packs/nucleon.bindings.json" with {type:"json"};
import { sealScene } from "../graphics/snapshot.ts";
import { prepare,fromDSL, mapper, toProblem } from "../semantics/index.ts";
import { requireValid } from "../semantics/registry.ts";
import { solve } from "../layout/index.ts";
import {elementSymbol} from "../particles/nucleus.ts";
import { colours } from "../semantics/appearance.ts";
import { lookupParticle,resolveParticle,registry as particleRegistry } from "../particles/registry.ts";
import { embeddedPaper,shape, typography } from "../typography/index.ts";
import { intersection,measure,union,xy } from "../graphics/geometry.ts";
import type { Curve,Job,Point,Scene,Theme } from "../graphics/document.ts";
import { draftProblem,type SemanticGraph } from "../semantics/graph.ts";
import type { EdgeStyle } from "../model.ts";
export * from "../semantics/index.ts";
export { solve, typography };
export { writeSVG } from "../backends/scene-svg.ts";
export * from "../backends/outputs.ts";


const stock={...extra,cards:[...basic.cards,...extra.cards]};
export const library=JSON.parse(JSON.stringify(stock)) as typeof stock;
export const themes={paper:structuredClone(paper),night,mono} as Record<string,Theme>;
export const bindings={standard,nucleon};
type Layout=Extract<ReturnType<typeof solve>,{status:"ok"}>;
type Call=Job["calls"][number];
type Options=NonNullable<Parameters<typeof solve>[1]>&{
  settings?:Parameters<typeof toProblem>[1]; layout?:Layout; theme?:Theme; bindings?:object; cards?:object;
  view?:string; labels?:Record<string,string>; offsets?:Record<string,Point>; rids?:Record<string,string>;
  hideGroups?:boolean; colorFlow?:string[]; caption?:string; debug?:boolean; reveal?:number; phase?:number;
};
type Line=SemanticGraph["edges"][number];
function colourOf(name?:string):"triplet"|"octet"|undefined {
  if (!name) return;
  if (Object.prototype.hasOwnProperty.call(colours,name)) return colours[name];
  const found=resolveParticle(name);
  return found?.properties?.colour??(found?.key?colours[found.key]:colourOf(found?.antiOf));
}
const mark:Record<string,number>={none:0,dot:11,empty:20,circle:20,square:21,insertion:22,crossed:23,blob:24,
  smallblob:25,hatched:26,smallhatched:27,slashed:28,nucleus:29,bag:24};
const rid=(n:number)=>"r"+String(n).padStart(6,"0");
function style(s:EdgeStyle) {
  if (s.doubled) return s.line==="wave"?41:s.line==="dash"?42:s.line==="coil"?43:13;
  switch(s.line) {
    case "wave":return s.overlay?34:s.arrow?17:2;
    case "coil":return s.overlay?12:3;
    case "dash":return s.arrow?16:9;
    case "dot":return 10;
    case "double":return 13;
    case "triple":return 14;
    case "ellipsis":return 19;
    default:return s.heavy?15:s.arrow===2?s.arrowsApart?18:8:s.arrow?5:1;
  }
}
const shift=(a:Point,d:Point,r:number)=>xy(a.x+d.x*r,a.y+d.y*r);
const pt=(at:Point)=>({kind:"point" as const,at});
const line=(start:Point,to:Point)=>({kind:"path" as const,start,segments:[{op:"line" as const,to}]});
const key=<T>(a:Record<string,T>|undefined,k:string)=>a&&Object.prototype.hasOwnProperty.call(a,k)?a[k]:undefined;
type Engine=ReturnType<typeof embeddedPaper>;
let builtIn:Engine|undefined;
let black:Engine|undefined;
function stockEngine(graph:SemanticGraph) {
  if (graph.directives.colours!=="bw") return defaultEngine();
  return black??=embeddedPaper(stock as import("../graphics/document.ts").Library,mono as Theme);
}
function defaultEngine() {
  return builtIn??=embeddedPaper(stock as import("../graphics/document.ts").Library,paper as Theme);
}
// Keep the last few small, validated layout inputs for repeated label,
// theme and panel edits. No registry, supplied solver or caller-owned
// object may be retained. A changed pin always runs the solver.
const layouts=new Map<string,string>();
function place(problem:ReturnType<typeof toProblem>,options:Options) {
  if (options.book!==undefined||options.library!==undefined||options.profile!==undefined||
      options.mode!==undefined||options.positions!==undefined||options.predict!==undefined||
      problem.vertices.length>64||problem.options.why) return solve(problem,options);
  const key=JSON.stringify(problem);
  if (key.length>32768) return solve(problem,options);
  const cached=layouts.get(key);
  if (cached) return JSON.parse(cached) as Layout;
  const result=solve(problem,options);
  if (result.status==="ok") {
    const snapshot=JSON.stringify(result);
    if (snapshot.length<=131072) {
      if (layouts.size>=4) layouts.delete(layouts.keys().next().value!);
      layouts.set(key,snapshot);
    }
  }
  return result;
}

type Picture=Awaited<ReturnType<typeof compose>>;
type Template={snapshot:string;scene:Scene;drawing:string};
const pictures=new Map<string,Template>();

// A single pin on a connected free drawing fixes its origin. Solve it
// at the layered seed, then apply the rigid translation to every output.
// Multiple pins, grids, caller resources and explicit options bypass this path.
export async function picture(input:SemanticGraph|string,options?:Options):Promise<Picture> {
  if (options!==undefined||typeof input!=="string"||input.length>8192) return compose(input,options);
  return cachedPicture(input);
}
function cachedPicture(input:string):Picture {
  let key="source:"+particleRegistry.version+":"+input,entry=pictures.get(key);
  let graph:SemanticGraph|undefined,anchor:SemanticGraph["vertices"][number]|undefined;
  if (!entry) {
    graph=fromDSL(input);
    const fixed=graph.vertices.filter(v=>v.fixed);
    if (graph.vertices.length>64||graph.edges.length>96||fixed.length>1||Object.keys(graph.directives).length)
      return draw(graph,{},stockEngine(graph));
    if (fixed.length) {
      anchor=fixed[0];
      if (graph.groups.length||graph.vertices.length===1) return draw(graph,{},stockEngine(graph));
      const target=anchor.fixed!;
      anchor.fixed={x:0,y:0};
      key="anchor:"+particleRegistry.version+":"+JSON.stringify(graph);
      entry=pictures.get(key);
      anchor.fixed=target;
      if (!entry) {
        const trial=toProblem(graph);
        delete trial.vertices.find(v=>v.id===anchor!.id)!.fixed;
        const seed=prepare(trial);
        if (seed.activeComponents.length!==1||seed.passive.length) return draw(graph,{},stockEngine(graph));
        const a=seed.points.find(v=>v.id===anchor!.id)!;
        anchor.fixed={x:a.x,y:-a.y};
      }
      graph={...graph,vertices:graph.vertices.map(v=>v===anchor?{...v,fixed:target}:v)};
    }
    if (!entry) {
      const g=anchor?{...graph,vertices:graph.vertices.map(v=>v.id===anchor!.id?anchor!:v)}:graph;
      const {scene,...result}=draw(g,{},defaultEngine(),true);
      const snapshot=JSON.stringify(result);
      const drawing=anchor?JSON.stringify(scene):"";
      if (snapshot.length>65536||scene.nodes.length>128||drawing.length>131072||
          !anchor&&scene.nodes.reduce((sum,n)=>sum+n.contours.reduce((k,c)=>k+c.segments.length,0),0)>1024)
        return anchor?draw(graph,{},stockEngine(graph)):{scene,...result};
      entry={snapshot,scene:sealScene(scene),drawing};
      if (pictures.size>=4) pictures.delete(pictures.keys().next().value!);
      pictures.set(key,entry);
      // The cache owns the serialized copy. Only the frozen scene is shared.
      if (!anchor) return {...result,scene:entry.scene};
    }
  }
  const result=JSON.parse(entry.snapshot) as Omit<Picture,"scene">;
  if (!anchor || !graph) return {...result,scene:entry.scene};
  const pin=result.problem.vertices.find(v=>v.id===anchor!.id)!.fixed!;
  const requested=graph.vertices.find(v=>v.id===anchor!.id)!.fixed!;
  const x=requested.x*result.problem.pitch,y=requested.y*result.problem.pitch;
  const dx=x-pin.x,dy=y-pin.y;
  if (![dx,dy].every(v=>Number.isFinite(v)&&Math.abs(v)<100000)) return draw(graph,{},stockEngine(graph));
  const move=(p:Point)=>{
    p.x=p.x===pin.x?x:p.x+dx;
    p.y=p.y===pin.y?y:p.y+dy;
  };
  const curve=(c:Curve)=>{
    move(c.start);
    for (const s of c.segments) {
      move(s.to);
      if (s.op==="quad") move(s.control);
      if (s.op==="cubic") {move(s.c1);move(s.c2);}
    }
  };
  for (const p of result.layout.points) move(p.at);
  for (const r of result.layout.routes) curve(r.geometry);
  for (const {geometry:g} of result.job.calls) g.kind==="point"?move(g.at):curve(g);
  move(result.job.frame);
  const scene=JSON.parse(entry.drawing) as Scene;
  move(scene.frame);
  for (const node of scene.nodes) {
    move(node.bounds);
    if (node.text) move(node.text.baseline);
    node.contours.forEach(curve);
    node.clips?.forEach(curve);
  }
  pin.x=x;pin.y=y;
  return {...result,graph,scene:sealScene(scene)};
}

async function compose(input:SemanticGraph|string,options:Options={},internalDSL=false) {
  const graph=typeof input==="string"?fromDSL(input):input;
  const {theme=graph.directives.colours==="bw"?themes.mono:themes.paper,cards=library}=options;
  const engine=cards===library&&theme===themes.paper?defaultEngine():await typography(cards,theme);
  if (engine.kind==="error") throw engine;
  return draw(graph,{...options,cards,theme},engine,internalDSL);
}

function draw(graph:SemanticGraph,options:Options,engine:Engine,internalDSL=false) {
  const {book,theme=graph.directives.colours==="bw"?themes.mono:themes.paper,cards=library}=options;
  const debug=options.debug??/^(on|yes|true)$/i.test(graph.directives.debug);
  const settings={...options.settings},directives=graph.directives;
  if (directives.layout==="grid"&&!options.mode&&!settings.options?.grid)
    settings.options={...settings.options,grid:{kind:"direction",degrees:directives.grid==="iso"?60:45,forks:"corner"}};
  if (directives["final plane"]!==undefined&&settings.options?.planeFirst===undefined)
    settings.options={...settings.options,planeFirst:/^(on|yes|true)$/i.test(directives["final plane"])};
  for (const axis of ["x","y"] as const) {
    const direction=directives[axis==="x"?"horizontal":"vertical"];
    if (!direction||settings.options?.orient) continue;
    const [a,b]=direction.trim().split(/\s+to\s+/);
    const id=(name:string)=>graph.vertices.find(v=>v.name===name)?.id;
    const from=id(a),to=id(b);
    requireValid(from&&to&&from!==to,"Invalid orientation endpoints");
    settings.options={...settings.options,orient:{from,to,axis,mirror:false}};
  }
  const requested=directives.layout==="voronoi"&&/^particles?$/i.test(directives.voronoi)?"voronoi-particles":directives.layout;
  const mode=options.mode??(requested==="gnn"||requested==="voronoi"||requested==="voronoi-particles"?requested:undefined);
  if (!options.mode&&requested&&!["gnn","voronoi","voronoi-particles","v2","default","forces","force","grid","manual"].includes(requested))
    requireValid(false,"Unsupported layout "+requested,"UNSUPPORTED");
  if (settings.options?.why===undefined&&/^(on|yes|true)$/i.test(directives.debug))
    settings.options={...settings.options,why:true};
  const problem=internalDSL?draftProblem(graph,settings):toProblem(graph,settings);
  if (graph.decayChain&&directives.chain==="curve") {
    const inner=new Set(graph.vertices.filter(v=>v.role==="internal").map(v=>v.id));
    let turn=1;
    for (const e of problem.edges) if (inner.has(e.from)&&inner.has(e.to)&&e.bend===undefined)
      e.bend=22*(turn*=-1);
  }
  if (!options.layout && !problem.vertices.every(v=>v.fixed)) {
    footprints(graph,problem,(id,text)=>{
      const value=key(options.labels,id)??text;
      if (!value) return 0;
      const box=shape({value,format:"math"},paper.lengths.type);
      return hypot(box.advance,box.ascent+box.descent)/2+4;
    });
  }
  // Reserve the envelope around a group before solving. Theme changes never
  // resize this layout footprint. Explicit zero remains a valid override.
  for (const g of problem.groups) if (settings?.groups?.[g.id]?.pad===undefined) g.pad=16;
  const manual=problem.vertices.every(v=>v.fixed);
  const owners=new Set([...problem.vertices,...problem.edges,...problem.groups].map(e=>e.id));
  for (const id of [...Object.keys(options.labels??{}),...Object.keys(options.offsets??{}),...Object.keys(options.rids??{}),
    ...options.colorFlow??[]]) requireValid(owners.has(id),"Unknown owner "+id);
  const layout=options.layout??place(problem,{...options,mode:mode??(manual?"manual":undefined)});
  if (layout.status==="error") throw layout;
  const {panel}=problem;
  requireValid(layout.problem===problem.id&&layout.panel===panel&&layout.profile===problem.profile,"Layout identity mismatch");
  if (options.layout) {
    documentOf<Layout>(layout,"result",resultSchema);
    requireValid(layout.points.length===problem.vertices.length,"Unexpected point count");
  }
  const pos=new Map(layout.points.map(p=>[p.id,p.at]));
  const routes=new Map(layout.routes.map(r=>[r.id,r.geometry]));
  const show=new Set(problem.edges.filter(e=>e.participation==="visible").map(e=>e.id));
  const visible=graph.edges.filter(e=>show.has(e.id));
  requireValid(layout.routes.length===visible.length&&problem.vertices.every(v=>!v.fixed||
    pos.get(v.id)?.x===v.fixed.x&&pos.get(v.id)?.y===v.fixed.y),"Stale route or fixed point");
  requireValid(pos.size===graph.vertices.length&&routes.size===visible.length&&graph.vertices.every(v=>pos.has(v.id)),"Layout membership mismatch");
  const defaults=book?.propertyIndex.has("p005")?standard:nucleon;
  const pick=book?mapper(book,options.bindings??defaults,cards):undefined;
  const phase=options.phase??0;
  requireValid(Number.isFinite(phase)&&phase>=0&&phase<=1,"Invalid phase");
  const glow=.2+.6*(1-Math.abs(2*phase-1));
  const calls:Call[]=[],diagnostics:{owner:string;code:string}[]=[];
  const decisions:({owner:string}&ReturnType<ReturnType<typeof mapper>>)[]=[];
  function add(owner:string,card:number|string,geometry:Call["geometry"],z:number,extra:Partial<Call>={}) {
    calls.push({panel,owner,id:"c"+calls.length,rid:typeof card==="number"?rid(card):card,z,geometry,...extra});
  }
  const taken:Scene["frame"][]=layout.points.map(({at:{x,y}})=>({x:x-3,y:y-3,width:6,height:6}));
  const tracks=visible.map(e=>{
    const g=routes.get(e.id),end=g?.segments[g.segments.length-1].to;
    const a=pos.get(e.from)!,b=pos.get(e.to)!;
    requireValid(g&&end&&a.x===g.start.x&&a.y===g.start.y&&b.x===end.x&&b.y===end.y,"Route mismatch "+e.id);
    return measure(g);
  });
  for (const t of tracks) for (let i=0;i<=16;i++) {
    const {x,y}=t.at(i*t.length/16).point;
    taken.push({x:x-2,y:y-2,width:4,height:4});
  }
  function label(owner:string,text:string|undefined,anchor:Point,d:Point,format:"plain"|"math"="math",override=true) {
    const value=override?key(options.labels,owner)??text:text;
    if (!value) return;
    const content={value,format},box=shape(content,theme.lengths.type);
    const w=box.advance+3,h=box.ascent+box.descent+3,off=override&&key(options.offsets,owner);
    const bounds=(v:Point)=>({x:anchor.x+v.x-w/2,y:anchor.y+v.y-h/2,width:w,height:h});
    const clear=(b:Scene["frame"])=>!taken.some(a=>intersection(a,b));
    const offset=(v:Point,scale:number)=>shift(xy(0,0),v,scale*(4+(w*Math.abs(v.x)+h*Math.abs(v.y))/2));
    function search(u:Point) {
      const directions=[u,xy(-u.x,-u.y),xy(u.y,-u.x),xy(-u.y,u.x)];
      for (const scale of [1,1.45,2]) for (const v of directions) {
        const b=bounds(offset(v,scale));
        if (clear(b)) return b;
      }
    }
    // At a crossing both normal and tangential positions can be blocked.
    // Try the intervening quadrants before declaring an overlap. An explicit
    // offset always wins, even if the author placed the label on a line.
    const fallback=bounds(off||offset(d,1));
    const free=off?(clear(fallback)?fallback:undefined):search(d)??
      search(xy((d.x-d.y)*Math.SQRT1_2,(d.y+d.x)*Math.SQRT1_2));
    const b=free??fallback;
    if (!free) diagnostics.push({owner,code:"LABEL_OVERLAP"});
    taken.push(b);
    add(owner,7,pt(xy(b.x+w/2,b.y+1.5+box.descent)),5,{label:content});
  }
  for (const g of graph.groups) if (!options.hideGroups) {
    const members=g.members.map(id=>pos.get(id)!);
    const box=members.map(p=>({...p,width:0,height:0})).reduce(union);
    const x=box.x+box.width/2,y=box.y+box.height/2,rx=box.width*0.72+9,ry=box.height*(box.width<1e-6?0.5:0.72)+9;
    let geometry:Call["geometry"]={kind:"region" as const,start:xy(x+rx,y),segments:[-rx,rx].map(dx=>({
      op:"arc" as const,rx,ry,angle:0,large:false,ccw:true,to:xy(x+dx,y)}))};
    let card:string|number|undefined=key(options.rids,g.id);
    if (pick&&g.uid) {
      const choice=pick({model:graph.model,uid:g.uid,input:"region",view:options.view,rid:card});
      decisions.push({owner:g.id,...choice});card=choice.rid;
    }
    if (!card&&g.shape==="brace") {
      const side=graph.vertices.find(v=>v.id===g.members[0])?.role==="in"?-1:1;
      const p=(u:number,v:number)=>xy(x+side*(rx+u),y+ry*v);
      // The two halves form one pickable, filled ribbon.
      const pts=[[0,-1],[3,-.88],[3,-.14],[6,0],[3,.14],[3,.88],[0,1],
        [2,.84],[2,.1],[4,0],[2,-.1],[2,-.84]];
      geometry={kind:"region",start:p(0,-1),segments:pts.slice(1).map(([u,v])=>({op:"line",to:p(u,v)}))};
      card=44;
    } else if (!card&&g.shape==="cap") {
      const left=graph.vertices.find(v=>v.id===g.members[0])?.role==="in";
      geometry={kind:"region",start:xy(x,y-ry),segments:[{op:"arc",rx,ry,angle:0,large:false,ccw:!left,to:xy(x,y+ry)}]};
      card=31;
    } else if (g.hatched&&g.shape==="ellipse") {
      for (let k=-.9;k<1;k+=.24) {
        const d=Math.sqrt(1-k*k);
        const end=(t:number)=>xy(x+rx*(t-k)*Math.SQRT1_2,y+ry*(t+k)*Math.SQRT1_2);
        add(g.id,46,line(end(-d),end(d)),-2);
      }
      card??=45;
    }
    add(g.id,card??6,geometry,-3);
    taken.push({x:x-rx,y:y-ry,width:2*rx,height:2*ry});
    label(g.id,g.label,xy(x,y+ry),xy(0,1));
  }
  const anchors=new Map<string,{owner:string;point:Point}[]>();
  function anchor(name:string,owner:string,point:Point) {
    const list=anchors.get(name)??[];
    list.push({owner,point});anchors.set(name,list);
  }
  const flowMode=(directives["colour flow"]??"").toLowerCase().trim();
  const ports=new Map<string,{edge:string;point:Point;arriving:boolean}[]>();
  const autoFlow=options.colorFlow===undefined&&/^(on|true|yes|only)$/.test(flowMode);
  const ends=new Map<string,Line>();
  const symbol=(e:Line)=>e.particle&&(key(symbols,e.particle.uid)??e.particle.label);
  for (const [i,e] of visible.entries()) {
    const g=routes.get(e.id)!,track=tracks[i],mid=track.at(track.length/2);
    ends.set(e.from,e);ends.set(e.to,e);
    anchor(e.from+"--"+e.to,e.id,mid.point);
    if (e.from!==e.to) anchor(e.to+"--"+e.from,e.id,mid.point);
    if (e.name) anchor(e.name,e.id,mid.point);
    const named=e.name?lookupParticle(e.name):undefined;
    const tint=ink(e.art.style.color);
    const s=e.art.styled?e.art.style:named?.style??e.art.style;
    let card=key(options.rids,e.id);
    if (e.uid) {
      requireValid(pick,"Physical graph requires a registry");
      const choice=pick({model:graph.model,uid:e.uid,input:"path",view:options.view,rid:card});
      decisions.push({owner:e.id,...choice});card=choice.rid;
    }
    const direction=e.flow??(e.uid?e.drawing:(s.arrow===-1?-1:1)*(e.art.styled?e.drawing:e.transfer*(named?.anti?-1:1)) as 1|-1);
    const tip=track.at(track.length),object=s.object;
    if (e.art.pulse!==undefined) add(e.id,37,g,-1,{opacity:glow});
    if ((s.line==="jet"||s.jetCone)&&object!=="met"&&e.name!=="met") {
      const radius=object==="large"||object==="top"?14:8;
      const displaced=object==="displaced"||object==="emerging"||s.adjectives?.includes("displaced");
      const start=displaced?track.at(.42*track.length).point:g.start;
      add(e.id,32,{kind:"region",start,segments:[-radius,radius].map(r=>({op:"line",to:shift(tip.point,tip.normal,r)}))},-1);
      if (displaced||object==="ctag") add(e.id,11,pt(displaced?start:mid.point),3);
      const n=s.prongs??(object==="top"?3:object==="tau"?1:object==="leptonjet"?2:0);
      if (n) {
        for (let j=0;j<n;j++) add(e.id,1,line(start,shift(tip.point,tip.normal,5*(j-(n-1)/2))),1);
        // The central prong already supplies the axis for an odd count.
      }
      if (s.impact) {
        const end=shift(mid.point,mid.normal,13);
        add(e.id,9,line(mid.point,end),2);
        label(e.id,"d_0",end,mid.normal,"math",false);
        label(e.id,"z_0",g.start,xy(-mid.normal.x,-mid.normal.y),"math",false);
      }
    }
    if (s.object==="btag") {
      // The two visible marks are diagram annotations. No particle or
      // secondary vertex is inserted into the physical graph.
      for (const [name,f] of [["B",.38],["D",.68]] as const) {
        const p=track.at(f*track.length).point;
        add(e.id,11,pt(p),3);
        anchor(name,e.id,p);
        for (const id of [e.from,e.to]) anchor(id+"."+name,e.id,p);
      }
    }
    const colour=autoFlow?(s.line==="coil"?"octet":colourOf(e.name)):undefined;
    if (colour||options.colorFlow?.includes(e.id)) {
      add(e.id,33,g,1,{direction});
      if (colour==="octet") add(e.id,40,g,1,{direction:direction===1?-1:1});
      if (autoFlow) {
        for (const side of colour==="octet"?[1,-1]:[1]) for (const end of [false,true]) {
          const k=end?e.to:e.from,a=track.at(end?track.length:0);
          const list=ports.get(k)??[];
          list.push({edge:e.id,point:shift(a.point,a.normal,3*side),arriving:end===(direction*side>0)});
          ports.set(k,list);
        }
      }
      if (autoFlow&&flowMode==="only") continue;
    }
    if (s.converted&&!card) {
      add(e.id,2,line(g.start,mid.point),0);
      add(e.id,11,pt(mid.point),2);
      for (const dir of [-1,1] as const)
        add(e.id,5,line(mid.point,shift(tip.point,tip.normal,dir*6)),1,{direction:dir});
    } else if (card||!(s.line==="jet"&&(s.prongs||["top","tau","leptonjet"].includes(object??""))))
      add(e.id,card??(e.name==="met"||object==="met"||object==="disappearing"?9:style(s)),g,0,{direction,...(tint?{ink:tint}:{})});
    for (const arrow of s.arrowsAt??[]) {
      const {point,tangent}=track.at(track.length*arrow.at);
      add(e.id,36,line(shift(point,tangent,-1),shift(point,tangent,1)),2,{direction:arrow.dir});
    }
    if (e.art.lifetime!==undefined) {
      add(e.id,37,g,-1);
      label(e.id,e.art.lifetime,mid.point,xy(-mid.normal.x,-mid.normal.y),"math",false);
    }
    for (const t of e.art.insertions??[]) add(e.id,22,pt(track.at(t*track.length).point),3);
    const internal=graph.vertices.every(v=>v.id!==e.from&&v.id!==e.to||v.role==="internal");
    const text=e.art.label??(internal?(symbol(e)??named?.label):undefined);
    label(e.id,text,mid.point,shift(xy(0,0),mid.normal,e.art.labelSide??1));
    if (e.momentum) {
      const m=e.momentum,side=m.otherSide?-1:1;
      const a=shift(mid.point,mid.normal,side*9),r=Math.min(track.length*.34,18);
      add(e.id,30,line(shift(a,mid.tangent,-r),shift(a,mid.tangent,r)),2,{direction:m.direction});
      label(e.id,m.label,a,shift(xy(0,0),mid.normal,side),"math",false);
    }
  }
  for (const v of graph.vertices) {
    const strands=ports.get(v.id);
    if (strands&&v.role==="internal") {
      const outgoing=strands.filter(x=>!x.arriving);
      for (const {edge,point} of strands.filter(x=>x.arriving)) {
        const i=outgoing.findIndex(x=>x.edge!==edge);
        if (i<0) {diagnostics.push({owner:v.id,code:"UNPAIRED_FLOW"});continue;}
        const [{point:to}]=outgoing.splice(i,1);
        if (hypot(point.x-to.x,point.y-to.y)>1e-6)
          add(v.id,47,{kind:"path",start:point,segments:[{op:"quad",control:pos.get(v.id)!,to}]},1);
      }
      if (outgoing.length) diagnostics.push({owner:v.id,code:"UNPAIRED_FLOW"});
    }
    const p=pos.get(v.id)!,e=ends.get(v.id),card=key(options.rids,v.id)??mark[v.art.shape];
    if (v.art.pulse!==undefined) add(v.id,24,pt(p),-1,{opacity:glow});
    if (v.art.recoil!==undefined&&e) {
      const other=pos.get(e.from===v.id?e.to:e.from)!;
      const axis=v.art.recoil==="down"?xy(0,-1):v.art.recoil==="up"?xy(0,1):
        xy((p.x-other.x)/(hypot(p.x-other.x,p.y-other.y)||1),(p.y-other.y)/(hypot(p.x-other.x,p.y-other.y)||1));
      for (const n of [2,1]) add(v.id,29,pt(shift(p,axis,-5*n)),2,{opacity:.32/n});
    }
    if (card||debug) add(v.id,card||11,pt(p),4);
    if (v.art.bag || v.art.circleLabel) {
      const text=v.art.circleLabel??v.art.bag!.quarks.map(q=>q.anti?"\\bar{"+q.flavour+"}":q.flavour).join("");
      add(v.id,38,pt(xy(p.x,p.y-1.6)),5,{label:{value:text,format:"math"}});
    }
    const external=v.role!=="internal";
    const isotope=v.art.nucleus;
    const text=v.art.label??v.art.coupling??(isotope&&isotope.Z!==undefined?`^{${isotope.A}}_{${isotope.Z}}\\mathrm{${elementSymbol(isotope.Z)}}`:external&&e?symbol(e):undefined);
    const d=external?xy(v.role==="in"?-1:1,0):xy(0,1);
    const grouped=graph.groups.some(g=>g.members.includes(v.id));
    label(v.id,debug?v.name:text,shift(p,d,grouped?11:card?7:0),d,debug?"plain":"math");
  }
  if (graph.vertices.some(v=>v.art.nucleus)) for (const v of graph.vertices)
    if (v.art.shape==="blob") anchor("burst",v.id,pos.get(v.id)!);
  for (const note of graph.directives.note?.split("\n")??[]) {
    const m=note.match(/^([^\s]+)\s+(?:"([^"]+)"|\{(.+)\})(?:\s+(left|right|above|below))?$/);
    const v=graph.vertices.find(v=>v.name===m?.[1]);
    const name=m?.[1]??"",numbered=/^(.+?)([1-9]\d*)$/.exec(name);
    const target=v?{owner:v.id,point:pos.get(v.id)!}:anchors.get(name)?.[0]??
      (numbered?anchors.get(numbered[1])?.[Number(numbered[2])-1]:undefined);
    if (!m||!target) {diagnostics.push({owner:graph.id,code:"UNRESOLVED_NOTE"});continue;}
    const side=m[4]==="left"?xy(-1,0):m[4]==="above"?xy(0,1):m[4]==="below"?xy(0,-1):xy(1,0);
    const text=m[2]??m[3],tip=shift(target.point,side,5),tail=shift(target.point,side,17);
    add(target.owner,30,line(tail,tip),4,{direction:1});
    label(target.owner,text,tail,side,/[\\^_$]/.test(text)?"math":"plain",false);
  }
  if (options.caption) {
    const b=taken.reduce(union);
    label(graph.id,options.caption,xy(b.x+b.width/2,b.y-6),xy(0,-1),"plain",false);
  }
  // Record the reveal in the Job itself so every backend sees the same
  // opacity. Layout, draw order, clipping and text bounds stay fixed.
  const reveal=options.reveal??(directives.reveal===undefined?undefined:Number(directives.reveal));
  if (reveal!==undefined) {
    requireValid(Number.isSafeInteger(reveal)&&reveal>=0,"Invalid reveal step");
    const adj=new Map(problem.vertices.map(v=>[v.id,[] as string[]]));
    for (const e of visible) {adj.get(e.from)!.push(e.to);adj.get(e.to)!.push(e.from);}
    const queue=problem.vertices.filter(v=>v.role==="in").map(v=>v.id);
    if (!queue.length) queue.push(problem.vertices.find(v=>adj.get(v.id)!.length===1)?.id??problem.vertices[0].id);
    const levels=new Map(queue.map(id=>[id,0]));
    for (const id of queue) for (const other of adj.get(id)!) if (!levels.has(other)) {
      levels.set(other,levels.get(id)!+1);queue.push(other);
    }
    for (const e of visible) levels.set(e.id,Math.max(levels.get(e.from)??0,levels.get(e.to)??0));
    for (const g of graph.groups) levels.set(g.id,Math.max(...g.members.map(id=>levels.get(id)??0)));
    for (const call of calls) if ((levels.get(call.owner)??0)>reveal) call.opacity=.16;
  }
  const job:Job={schemaVersion:1,kind:"job",id:graph.id,unit:"pt",library:(cards as {id:string}).id,theme:theme.id,
    frame:{x:0,y:0,width:1,height:1},calls};
  const scene=engine.compile(job);
  if (scene.kind==="error") throw scene;
  requireValid(scene.nodes.length,"Empty Scene");
  const box=scene.nodes.map(n=>n.bounds).reduce(union);
  job.frame=scene.frame={x:box.x-9,y:box.y-9,width:box.width+18,height:box.height+18};
  return {graph,problem,layout,decisions,job,scene,diagnostics,manifest:engine.manifest};
}

export * from "./editor.ts";
export * from "./packs.ts";

// Portable document entry for command line, notebooks and static site generators.
type DocumentOptions=Options&{columns?:number;projection?:string};
function sectionsOf(source:string,options:DocumentOptions) {
  requireValid(typeof source==="string"&&source.length>0&&source.length<=1000000,"Invalid source");
  const chunks=source.split(/(^---[^\n]*(?:\n|$))/m);
  const sections=chunks.flatMap((text,i)=>i%2||!text.trim()?[]:[{text,title:chunks[i-1]?.slice(3).trim()}]);
  requireValid(sections.length>0&&sections.length<=128,"Invalid panel count");
  return sections.map((section,i)=>{
    const graph=fromDSL(section.text),d=graph.directives;
    const panel=sections.length>1?"panel"+(i+1):options.settings?.panel??"figure";
    const view=options.projection??(d.view==="kinematic"?d.projection??"transverse":d.view);
    const settings={...options.settings,panel};
    return {graph,view,settings,caption:options.caption??section.title};
  });
}
type Section=ReturnType<typeof sectionsOf>[number];
function projected({graph,view,settings}:Section,engine:Engine,theme:Theme) {
      const {panel}=settings;
      const {calls,diagnostics}=projection(graph,view,panel,settings.pitch??40);
      const job:Job={schemaVersion:1,kind:"job",id:panel,library:library.id,theme:theme.id,unit:"pt",
        frame:{x:0,y:0,width:1,height:1},calls};
      const scene=engine.compile(job);
      if (scene.kind==="error") throw scene;
      const b=scene.nodes.map(n=>n.bounds).reduce(union);
      job.frame=scene.frame={x:b.x-12,y:b.y-12,width:b.width+24,height:b.height+24};
      return {graph,job,scene,diagnostics,manifest:engine.manifest};
}
function joinPanels<T extends {scene:Scene}>(panels:T[],options:DocumentOptions) {
  if (panels.length===1) return {scene:panels[0].scene,baseline:-panels[0].scene.frame.y,panels};
  return {...page(panels.map(p=>p.scene),options.columns),panels};
}

const special=(view:string)=>["lattice","longitudinal","transverse"].includes(view);
export async function documentView(source:string,options:DocumentOptions={}) {
  const panels=[];
  for (const section of sectionsOf(source,options)) {
    const {graph,view,settings,caption}=section;
    if (special(view)) {
      const theme=options.theme??themes.paper;
      const engine=theme===themes.paper?defaultEngine():await typography(library,theme);
      if (engine.kind==="error") throw engine;
      panels.push(projected(section,engine,theme));
    } else {
      const p=await picture(graph,{...options,settings,caption});
      panels.push({...p,crossings:crossings(p.layout)});
    }
  }
  return joinPanels(panels,options);
}

// Synchronous entry for the shipped, build-verified library. External cards
// and themes go through the asynchronous reader above.
export function stockPicture(graph:SemanticGraph,options:Pick<Options,"book"|"settings"|"predict">={}) {
  return draw(graph,options,stockEngine(graph));
}
export function stockDocument(source:string,options:Pick<DocumentOptions,"columns"|"settings"|"predict">={}) {
  if (!options.settings&&!options.predict&&source.length<=8192&&!/^---|^\s*(view|projection)\s*:/mi.test(source))
    return joinPanels([cachedPicture(source)],options);
  return joinPanels(sectionsOf(source,options).map<ReturnType<typeof projected>|ReturnType<typeof draw>>(s=>special(s.view)?
    projected(s,defaultEngine(),themes.paper):
    draw(s.graph,{...options,settings:s.settings,caption:s.caption},stockEngine(s.graph))),options);
}
