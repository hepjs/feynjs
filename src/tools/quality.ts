import {stockDocument,crossings} from "../studio/index.ts";
import {measure as path} from "../graphics/geometry.ts";
import {hypot,atan2} from "../geometry/portable-math.ts";

export interface Quality {
  /** pairs of lines that cross where neither shares a vertex with the other */
  crossings: number;
  /** pairs of vertices drawn closer together than a label is tall */
  crowdedVertices: number;
  /** smallest angle, in degrees, between two lines leaving one vertex (180 if none) */
  smallestAngle: number;
  /** labels that sit on a line or on another label */
  crowdedLabels: number;
  /** lines drawn shorter than a quarter of a propagator */
  stubs: number;
  /** drawn width over height */
  aspect: number;
  /** one line per problem, for reading */
  problems: string[];
}

export function measure(source:string):Quality {
  const {panels,scene}=stockDocument(source);
  const result:Quality={crossings:0,crowdedVertices:0,smallestAngle:180,crowdedLabels:0,stubs:0,
    aspect:scene.frame.width/scene.frame.height,problems:[]};
  for (const p of panels) {
    result.crowdedLabels+=p.diagnostics.filter(d=>d.code==="LABEL_OVERLAP").length;
    if (!("layout" in p)) continue;
    const {layout,problem}=p;
    const vertices=new Map(problem.vertices.map(v=>[v.id,v]));
    const routes=new Map(problem.edges.map(e=>[e.id,e]));
    const position=new Map(layout.points.map(v=>[v.id,v.at]));
    function leg(e:typeof problem.edges[number]) {
      const ends=[vertices.get(e.from)!,vertices.get(e.to)!].filter(v=>v.role==="in"||v.role==="out");
      return ends.length===1?ends[0]:undefined;
    }
    for(const {a,b} of crossings(layout)) {
      const e=routes.get(a)!,f=routes.get(b)!;
      if ([e.from,e.to].some(id=>id===f.from||id===f.to)) continue;
      const u=leg(e),v=leg(f);
      if(u?.order!==undefined&&v?.order!==undefined&&u.role===v.role&&
        (u.order-v.order)*(position.get(u.id)!.y-position.get(v.id)!.y)<0) continue;
      result.crossings++;
    }
    const angles=new Map(layout.points.map(v=>[v.id,[] as number[]]));
    for(const [i,{at}] of layout.points.entries()) for(const v of layout.points.slice(i+1))
      if(hypot(at.x-v.at.x,at.y-v.at.y)<11) result.crowdedVertices++;
    for(const {id,geometry} of layout.routes) {
      const e=problem.edges.find(e=>e.id===id)!,track=path(geometry);
      if(track.length<problem.pitch/4) result.stubs++;
      for(const end of [true,false]){
        const {x,y}=track.at(end?track.length:0).tangent;
        const list=angles.get(end?e.to:e.from)!;
        const a=atan2(end?-y:y,end?-x:x)*180/Math.PI;
        for(const b of list) result.smallestAngle=Math.min(result.smallestAngle,Math.abs(a-b),360-Math.abs(a-b));
        list.push(a);
      }
    }
  }
  for(const k of ["crossings","crowdedVertices","crowdedLabels","stubs"] as const)
    if(result[k]) result.problems.push(result[k]+" "+k);
  return result;
}
