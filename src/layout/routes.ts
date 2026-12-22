import { atan2, sin, cos, hypot } from "../geometry/portable-math.ts";
import type { Problem,Result } from "../../scripts/layout-contracts/schema.ts";
import { requireValid } from "../semantics/registry.ts";
import { pairKey } from "../topology/structure.ts";
type Success=Extract<Result,{status:"ok"}>;
export function routes(p:Problem,points:Success["points"],bends=new Map<string,number>()) {
  const map=new Map(points.map(v=>[v.id,v.at]));
  const visible=p.edges.filter(e=>e.participation==="visible");
  const parallels=new Map<string,string[]>();
  for (const e of visible) {
    const key=pairKey(e.from,e.to);
    if (!parallels.has(key)) parallels.set(key,[]);
    parallels.get(key)!.push(e.id);
  }
  return visible.map((e):Success["routes"][number]=>{
    const start=map.get(e.from)!,to=map.get(e.to)!;
    const ids=parallels.get(pairKey(e.from,e.to))!,i=ids.indexOf(e.id);
    const {x,y}=start,dx=to.x-x,dy=to.y-y,dist=hypot(dx,dy);
    const geometry:Success["routes"][number]["geometry"]={kind:"path",start,segments:[]};
    const {angles,loopReach}=e;
    const cubic=(out:number,into:number,reach:number)=>{
      const control=(p:typeof start,degrees:number)=>{
        const a=degrees*Math.PI/180;
        return {x:p.x+reach*cos(a),y:p.y+reach*sin(a)};
      };
      geometry.segments.push({op:"cubic",c1:control(start,out),c2:control(to,into),to});
    };
    if (!dist) {
      requireValid(e.from===e.to,"Coincident endpoints "+e.id,"INFEASIBLE");
      const r=p.pitch*(0.65+i*0.28),sign=e.bend!==undefined && e.bend<0?-1:1;
      if (angles||loopReach!==undefined) {
        const out=angles?.out??(angles?.in!==undefined?angles.in+90:sign*135);
        cubic(out,angles?.in??out-90*sign,(loopReach??1.2)*p.pitch);
      } else geometry.segments.push({op:"cubic",c1:{x:x-r,y:y+sign*r},c2:{x:x+r,y:y+sign*r},to});
    } else {
      const theta=e.bend??bends.get(e.id)??((i-(ids.length-1)/2)*Math.min(42,150/ids.length)*(e.from<e.to?1:-1));
      requireValid(Math.abs(theta)<180,"Bend must be within 180 degrees");
      if (angles&&(angles.out!==undefined||angles.in!==undefined||theta&&angles.looseness!==undefined)) {
        const bearing=atan2(dy,dx)*180/Math.PI;
        const offset=angles.out===undefined&&angles.in===undefined?theta:0;
        cubic(angles.out??bearing+offset,angles.in??bearing+180-offset,dist*.3915*(angles.looseness??1));
      } else if (theta) {
        const radius=dist/(2*sin(Math.abs(theta)*Math.PI/180));
        geometry.segments.push({op:"arc",rx:radius,ry:radius,ccw:theta<0,angle:0,large:Math.abs(theta)>90,to});
      } else geometry.segments.push({op:"line",to});
    }
    return {id:e.id,geometry};
  });
}
// Traverse each component from its pins or the first beam junction. The angular
// lattice is in solver units, independent of page pitch and screen resolution.
export function directional(p:Problem,q:Float64Array,length:number) {
  const g=p.options.grid;
  if (g?.kind!=="direction") return;
  const near=new Map(p.vertices.map((v,i)=>[v.id,{i:2*i,neighbours:new Map<string,number>()}]));
  for (const e of p.edges) if (e.from!==e.to&&e.participation!=="excluded") {
    near.get(e.from)!.neighbours.set(e.to,e.stretch??1);
    near.get(e.to)!.neighbours.set(e.from,e.stretch??1);
  }
  const raw=q.slice(),axis=(id:string)=>near.get(id)!.i;
  const unit=g.degrees*Math.PI/180,half=length/2,iso=g.degrees===60;
  function snap(id:string,x:number,y:number) {
    const i=axis(id),h=iso?half*Math.sqrt(3)/2:half;
    const row=Math.round(y/h),offset=iso?row/2:0;
    q[i]=(Math.round(x/half-offset)+offset)*half;q[i+1]=row*h;
  }
  const queue=p.vertices.filter(v=>v.fixed).map(v=>v.id),done=new Set(queue);
  const beam=p.vertices.find(v=>v.role==="in");
  const first=beam&&near.get(beam.id)!.neighbours.keys().next().value;
  let index=0;
  for (const root of [first,...near.keys()]) {
    if (index===queue.length && root&&!done.has(root)) {
      const i=axis(root);snap(root,q[i],q[i+1]);queue.push(root);done.add(root);
    }
    while (index<queue.length) {
      const id=queue[index++],{i,neighbours}=near.get(id)!;
      const angle=(v:string)=>atan2(raw[axis(v)+1]-raw[i+1],raw[axis(v)]-raw[i]);
      const sides=new Map<number,string[]>();
      for (const k of neighbours.keys()) if (!done.has(k)) {
        const side=Math.round(angle(k)/(Math.PI/2));
        const base=Math.abs(side)===2?2:side;
        if (!sides.has(base)) sides.set(base,[]);
        sides.get(base)!.push(k);
      }
      for (const [side,group] of sides) {
        const base=side*Math.PI/2;
        const relative=(id:string)=>atan2(sin(angle(id)-base),cos(angle(id)-base));
        group.sort((a,b)=>relative(a)-relative(b));
        group.forEach((v,k)=>{
          let a=Math.round(angle(v)/unit)*unit;
          if (group.length>1) {
            const n=group.length,offset=k-(n-1)/2;
            const delta=n===2?(g.forks==="corner"&&!iso?k:2*offset):Math.round(offset);
            const sense=relative(group[n-1])+relative(group[0])<0?-1:1;
            a=Math.round(base/unit)*unit+unit*(delta-(n===2&&g.forks==="corner"&&!iso&&sense<0?1:0));
          }
          const d=Math.max(half,length*neighbours.get(v)!);
          snap(v,q[i]+cos(a)*d,q[i+1]+sin(a)*d);
          const j=axis(v);
          if (hypot(q[j]-q[i],q[j+1]-q[i+1])<0.9*d)
            snap(v,q[i]+cos(a)*(d+half),q[i+1]+sin(a)*(d+half));
          // Siblings from distinct forks can snap to the same lattice site.
          // Continue on the same ray until the new site is free.
          for(let k=2;k<=done.size+2&&Array.from(done).some(id=>
            q[axis(id)]===q[j]&&q[axis(id)+1]===q[j+1]);k++)
            snap(v,q[i]+cos(a)*(d+k*half),q[i+1]+sin(a)*(d+k*half));
          done.add(v);queue.push(v);
        });
      }
    }
  }
}
