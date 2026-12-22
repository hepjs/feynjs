// Loaded only by hosts requesting an experimental seed. No dependency on the old Force renderer.
import { gnnPositions,shippedWeights } from "../engines/gnn/net.ts";
import { GNN_FEATURES,GNN_EDGE } from "../engines/gnn/spec.ts";
import { delaunay } from "../engines/voronoi/delaunay.ts";
import { boxAround,cellAreas } from "../engines/voronoi/cells.ts";
import { hypot } from "../geometry/portable-math.ts";
import type { Snapshot } from "./energy.ts";
import { has } from "../topology/structure.ts";

export function predict(s:Snapshot,method:"gnn"|"voronoi"|"voronoi-particles") {
  const p=s.problem,ids=s.points.map(v=>v.id),n=ids.length;
  const init=new Float64Array(s.points.flatMap(v=>[v.x,v.y]));
  if (method==="voronoi-particles") {
    const index=new Map(ids.map((id,i)=>[id,i]));
    const endpoints=p.edges.filter(e=>e.participation!=="excluded").map(e=>[index.get(e.from)!,index.get(e.to)!]);
    const q=init.slice(),sites=new Float64Array(2*endpoints.length),box=boxAround(q,2);
    if (endpoints.length<2) return q;
    const target=(box.maxX-box.minX)*(box.maxY-box.minY)/endpoints.length;
    const incidence=ids.map(()=>[] as number[]);
    endpoints.forEach(([a,b],j)=>{incidence[a].push(j);if (a!==b) incidence[b].push(j);});
    // Each site is constrained to its propagator. Transfer cell area pressure
    // back through the midpoint and equalise incident distances at a junction.
    for (let pass=0;pass<24;pass++) {
      endpoints.forEach(([a,b],j)=>{
        sites[2*j]=(q[2*a]+q[2*b])/2;
        sites[2*j+1]=(q[2*a+1]+q[2*b+1])/2+(a===b ? .4 : 0);
      });
      const {neighbors}=delaunay(sites),areas=cellAreas(sites,neighbors,box);
      const next=q.slice();
      for (const [i,links] of incidence.entries()) {
        if (s.points[i].fixed||!links.length) continue;
        const distance=(j:number)=>hypot(q[2*i]-sites[2*j],q[2*i+1]-sites[2*j+1]);
        const mean=links.reduce((v,j)=>v+distance(j),0)/links.length;
        for (const j of links) {
          const d=distance(j);
          for (const axis of [0,1]) {
            const k=2*i+axis;
            next[k]+=.2*(mean-d)*(q[k]-sites[2*j+axis])/(d||1)/links.length;
            for (const other of neighbors[j]) {
              const pressure=Math.max(-1,Math.min(1,(areas[other]-areas[j])/target));
              next[k]+=.035*pressure*(sites[2*j+axis]-sites[2*other+axis])/links.length;
            }
          }
        }
      }
      q.set(next);
    }
    return q;
  }
  if (method==="voronoi") {
    const q=init.slice(),box=boxAround(q,1);
    const target=(box.maxX-box.minX)*(box.maxY-box.minY)/n;
    for (let round=0;round<16;round++) {
      const {neighbors}=delaunay(q),areas=cellAreas(q,neighbors,box),next=q.slice();
      for (let i=0;i<n;i++) if (!s.points[i].fixed) {
        for (const j of neighbors[i]) {
          const x=q[i*2]-q[j*2],y=q[i*2+1]-q[j*2+1],d=hypot(x,y);
          if (!d) continue;
          const pressure=Math.max(-1,Math.min(1,(areas[j]-areas[i])/target))*0.05;
          next[i*2]+=pressure*x/d;next[i*2+1]+=pressure*y/d;
        }
      }
      q.set(next);
    }
    return q;
  }
  if (method!=="gnn") throw Error("Unknown inference engine");
  const features=new Float64Array(n*GNN_FEATURES),degree=new Int32Array(n);
  const edges=p.edges.filter(e=>e.participation!=="excluded"),edgeFeat=new Float64Array(edges.length*GNN_EDGE);
  const send:number[]=[],recv:number[]=[],dir:number[]=[],msgEdge:number[]=[];
  const max=Math.max(1,...s.points.map(v=>v.rank));
  const listed=p.vertices.filter(v=>v.order!==undefined).sort((a,b)=>a.order!-b.order!);
  const spine=new Set(s.spines.flatMap(v=>v.points)),loop=new Set(s.cycles.flatMap(c=>c.points));
  const index=new Map(ids.map((id,i)=>[id,i]));
  for (const [i,v] of p.vertices.entries()) {
    const links=edges.flatMap(e=>[e.from,e.to].filter(id=>id===v.id).map(()=>e));
    const part=(tag:string)=>links.filter(e=>has(e,tag)).length/(links.length||1);
    const order=listed.indexOf(v);
    features.set([s.points[i].rank/max,+(v.role!=="internal"),+has(v,"hub"),+has(v,"field"),+has(v,"nucleus"),
      links.length/4,part("fermion"),part("boson"),part("heavy"),0,+spine.has(v.id),+loop.has(v.id),
      p.groups.some(g=>g.members.includes(v.id))?(v.role==="out"?1:-1):0,
      listed.length>1&&order>=0?order/(listed.length-1)-0.5:0,part("massive"),part("virtual"),
      init[2*i]/4,init[2*i+1]/4],i*GNN_FEATURES);
  }
  edges.forEach((e,i)=>{
    const a=index.get(e.from)!,b=index.get(e.to)!;
    edgeFeat.set([+has(e,"fermion"),+has(e,"boson"),+has(e,"heavy"),0,
      +(p.vertices[a].role!=="internal"||p.vertices[b].role!=="internal"),+has(e,"virtual")],i*GNN_EDGE);
    function message(u:number,v:number,d:number) {send.push(u);recv.push(v);dir.push(d);msgEdge.push(i);degree[v]++;}
    message(a,b,a===b?0:1);
    if (a!==b) message(b,a,-1);
  });
  return gnnPositions({n,ids,init,features,edgeFeat,degree,send:Int32Array.from(send),recv:Int32Array.from(recv),
    dir:Float64Array.from(dir),msgEdge:Int32Array.from(msgEdge)},shippedWeights());
}
