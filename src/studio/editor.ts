import { sceneData } from "../graphics/scene.ts";
import { Budget,close,measure,union,xy } from "../graphics/geometry.ts";
import { hypot } from "../geometry/portable-math.ts";
import { requireValid } from "../semantics/registry.ts";
import type { Source,Scene,Point,Curve } from "../graphics/document.ts";
import type { SemanticGraph } from "../semantics/graph.ts";
import type { picture } from "./index.ts";

type Picture=Awaited<ReturnType<typeof picture>>;
function winding(path:Point[],p:Point) {
  let n=0;
  for (let i=1;i<path.length;i++) {
    const a=path[i-1],b=path[i];
    if ((a.y>p.y)!==(b.y>p.y)&&p.x<a.x+(b.x-a.x)*(p.y-a.y)/(b.y-a.y)) n+=b.y>a.y?1:-1;
  }
  return n;
}
function touches(path:Point[],p:Point,d:number) {
  for (let i=1;i<path.length;i++) {
    const a=path[i-1],b=path[i],x=b.x-a.x,y=b.y-a.y;
    const t=Math.min(1,Math.max(0,((p.x-a.x)*x+(p.y-a.y)*y)/(x*x+y*y||1)));
    if (hypot(p.x-a.x-x*t,p.y-a.y-y*t)<=d) return true;
  }
  return false;
}
export function hitIndex(source:Source) {
  const scene=sceneData(source),budget=new Budget();
  const poly=(c:Curve,closed:boolean)=>measure(closed?close(c):c,.05,budget).points;
  const entries=scene.nodes.reverse().map(node=>({node,clips:node.clips?.map(c=>poly(c,true)),
    paths:node.contours.map(c=>poly(c,c.closed||"fill" in node.paint))}));
  return (p:Point,tolerance=1,panel?:string)=>entries.filter(({node,paths,clips})=>{
    const b=node.bounds;
    if (panel&&panel!==node.panel || p.x<b.x-tolerance||p.y<b.y-tolerance||
        p.x>b.x+b.width+tolerance||p.y>b.y+b.height+tolerance||clips?.some(c=>!winding(c,p))) return false;
    const pen=node.paint.stroke;
    return ("fill" in node.paint && paths.reduce((n,path)=>n+winding(path,p),0)!==0)||
      !!pen&&paths.some(c=>touches(c,p,tolerance+pen.width/2));
  }).map(({node})=>node);
}

type Patch={panel:string;id:string;before:Point|null;after:Point|null};
export function movement(pic:Picture,id:string,at:Point,hold=true,cells?:5|10|20):Patch[] {
  const {panel,pitch}=pic.problem;
  requireValid(pic.layout.points.some(p=>p.id===id),"Unknown point "+id);
  const snap=(v:number)=>cells?Math.round(v*cells/pitch)*pitch/cells:v;
  return pic.layout.points.filter(v=>hold||v.id===id).map(v=>{
    const fixed=pic.graph.vertices.find(x=>x.id===v.id)!.fixed;
    return {panel,id:v.id,before:fixed??null,after:v.id===id?xy(snap(at.x)/pitch,snap(at.y)/pitch):
      fixed??xy(v.at.x/pitch,v.at.y/pitch)};
  });
}
// Source coordinates are unit lengths. Each operation compares its old value
// before making any change and returns a new graph. Inverse patches also unpin.
export function edit(graph:SemanticGraph,panel:string,patches:Patch[],undo=false) {
  const next=structuredClone(graph),map=new Map(next.vertices.map(v=>[v.id,v]));
  for (const p of undo?[...patches].reverse():patches) {
    const v=map.get(p.id),current=v?.fixed,expected=undo?p.after:p.before,to=undo?p.before:p.after;
    requireValid(v&&p.panel===panel&&current?.x===expected?.x&&current?.y===expected?.y,"Stale patch "+p.id);
    requireValid(to===null||Number.isFinite(to.x)&&Number.isFinite(to.y),"Invalid patch");
    v.fixed=to?xy(to.x,to.y):undefined;
  }
  return next;
}

export function page(inputs:Source[],columns=inputs.length,gap=12) {
  requireValid(Number.isInteger(columns)&&columns>0&&inputs.length>0&&Number.isFinite(gap)&&gap>=0,"Invalid panels");
  const scenes=inputs.map(s=>sceneData(s)),panels=new Set<string>();
  const nodes:Scene["nodes"]=[],offsets:Point[]=[];
  let top=0,left=0,bottom=0;
  for (const [i,s] of scenes.entries()) {
    if (!(i%columns)) {top=bottom;left=0;}
    for (const panel of new Set(s.nodes.map(n=>n.panel))) {
      requireValid(!panels.has(panel),"Duplicate panel "+panel);panels.add(panel);
    }
    const {x,y,width,height}=s.frame,dx=left-x,dy=top-height-y;
    const move=(p:Point)=>{p.x+=dx;p.y+=dy;};
    offsets.push({x:dx,y:dy});
    for (const n of s.nodes) {
      move(n.bounds);
      if (n.text) move(n.text.baseline);
      for (const c of [...n.contours,...n.clips??[]]) {
        move(c.start);
        for (const t of c.segments) {
          move(t.to);
          if (t.op==="quad") move(t.control);
          if (t.op==="cubic") {move(t.c1);move(t.c2);}
        }
      }
      nodes.push(n);
    }
    move(s.frame);left+=width+gap;bottom=Math.min(bottom,top-height-gap);
  }
  const frame=scenes.map(s=>s.frame).reduce(union);
  return {scene:sceneData({...scenes[0],nodes,frame}),offsets,baseline:-frame.y};
}
export function frame(source:Source,progress:number) {
  requireValid(progress>=0&&progress<=1,"Invalid progress");
  const scene=sceneData(source);
  const ids=[...new Set(scene.nodes.map(n=>n.panel+"/"+n.owner))];
  const shown=new Set(ids.slice(0,Math.floor(progress*ids.length)));
  scene.nodes=scene.nodes.filter(n=>shown.has(n.panel+"/"+n.owner));
  return scene;
}

// Test intersections on flattened centre lines, including bends. Ignore shared endpoints.
export function crossings(layout:Picture["layout"]) {
  const budget=new Budget(),hits:{a:string;b:string;at:Point}[]=[];
  const lines=layout.routes.map(r=>({id:r.id,path:measure(r.geometry,.02,budget).points}));
  const cross=(a:Point,b:Point)=>a.x*b.y-a.y*b.x;
  const sub=(a:Point,b:Point)=>xy(a.x-b.x,a.y-b.y);
  let comparisons=0;
  for (let k=0;k<lines.length;k++) for (let l=0;l<k;l++) {
    const {id:a,path:p}=lines[k],{id:b,path:q}=lines[l];
    for (let i=1;i<p.length;i++) for (let j=1;j<q.length;j++) {
      requireValid(++comparisons<1e7,"Intersection budget","LIMIT_EXCEEDED");
      const u=sub(p[i],p[i-1]),v=sub(q[j],q[j-1]),w=sub(q[j-1],p[i-1]);
      const d=cross(u,v);
      if (!d) continue;
      const s=cross(w,v)/d,t=cross(w,u)/d;
      // Shared endpoints are not intersections, even if the division
      // rounds 1 down by one ulp. Keep interior subdivision joins half-open.
      if (s>=0&&s<1&&t>=0&&t<1&&(i>1||s>1e-12)&&(j>1||t>1e-12)&&
          (i<p.length-1||s<1-1e-12)&&(j<q.length-1||t<1-1e-12))
        hits.push({a,b,at:xy(p[i-1].x+u.x*s,p[i-1].y+u.y*s)});
    }
  }
  return hits;
}

// Panel-local owner IDs map directly to structured graph objects, including
// unnamed propagators. Decorations intentionally share their parent's ID.
export function describeGraph(graph:SemanticGraph) {
  const names=new Map(graph.vertices.map(v=>[v.id,v.art.label??v.name]));
  const owners=[
    ...graph.vertices.map(v=>({id:v.id,kind:"vertex",name:v.name,role:v.role,label:names.get(v.id)})),
    ...graph.edges.map(e=>({id:e.id,kind:"edge",from:e.from,to:e.to,uid:e.uid,label:e.art.label??e.particle?.label??e.name})),
    ...graph.groups.map(g=>({id:g.id,kind:"group",members:g.members,label:g.label})),
  ];
  const title=graph.edges.filter(e=>e.participation==="visible").map(e=>
    [names.get(e.from),e.art.label??e.particle?.label??e.name??"line",names.get(e.to)].join(" — ")).join(", ");
  return {owners,title:title||[...names.values()].join(", ")||"Diagram"};
}
