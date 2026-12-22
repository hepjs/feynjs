import { square,acos,atan2, cos, sin, hypot } from "../geometry/portable-math.ts";
import { evaluate } from "../topology/link.ts";
import { measurements, protocol } from "../topology/protocol.ts";
import type { Binding } from "../topology/relations.ts";
import type { Library, Profile } from "../../scripts/layout-contracts/schema.ts";
import type { prepare } from "../topology/index.ts";
import { requireValid } from "../semantics/registry.ts";

export type Snapshot=ReturnType<typeof prepare>;
export type Term=Library["energy"][number]["terms"][number];
type Measure=keyof typeof measurements;
export type V=[number,number];
const rad=Math.PI/180;
export const sub=(a:V,b:V):V=>[a[0]-b[0],a[1]-b[1]];
export const add=(a:V,b:V):V=>[a[0]+b[0],a[1]+b[1]];
export const mul=(v:V,s:number):V=>[s*v[0],s*v[1]];
export const dot=(a:V,b:V)=>a[0]*b[0]+a[1]*b[1];
export const cross=(a:V,b:V)=>a[0]*b[1]-a[1]*b[0];
export const norm=(a:V)=>hypot(...a);
export function unit(a:V):V {
  const n=norm(a);
  requireValid(n>0,"Undefined direction","INFEASIBLE");
  return mul(a,1/n);
}
export const mean=(vs:V[])=>mul(vs.reduce(add),1/vs.length);
export function mirror(a:V,origin:V,u:V) {
  const d=sub(a,origin);
  return add(origin,sub(mul(u,2*dot(u,d)),d));
}
function gap(p:V,a:V,b:V) {
  const ab=sub(b,a);
  return norm(sub(p,add(a,mul(ab,Math.max(0,Math.min(1,dot(sub(p,a),ab)/(dot(ab,ab)||1)))))));
}
export function crossing(a:V,b:V,c:V,d:V) {
  const side=(p:V,q:V,r:V)=>cross(sub(q,p),sub(r,p));
  return side(a,b,c)*side(a,b,d)<0 && side(c,d,a)*side(c,d,b)<0;
}
function segmentDistance([a,b=a]:V[],[c,d=c]:V[]) {
  return (crossing(a,b,c,d)?-1:1)*Math.min(gap(a,c,d),gap(b,c,d),gap(c,a,b),gap(d,a,b));
}
export function penalty(kind:Term["loss"],v:number,t:number,w:number,angle:boolean):[number,number] {
  requireValid(w>=0 && Number.isFinite(t) && Number.isFinite(v) && Number.isFinite(w),"Invalid loss parameters");
  const d=angle?(((v-t)%360+540)%360-180)*rad:v-t;
  if (kind==="chord") return [2*w*(1-cos(d)),2*w*sin(d)*rad];
  if (kind==="linear") return [w*d,w];
  if (kind==="saturate") {
    requireValid(t>0 && !angle,"Invalid saturation");
    const k=hypot(1,v/t);
    return [w*v/k,w/(k*k*k)];
  }
  if (kind==="absoluteCeiling") requireValid(t>=0 && !angle,"Invalid ceiling");
  const r=kind==="floor"?Math.min(0,d):kind==="ceiling"?Math.max(0,d):
    kind==="absoluteCeiling"?Math.sign(v)*Math.max(0,Math.abs(v)-t):d;
  return [w*r*r,2*w*r*(angle?rad:1)];
}

export function metrics(s:Snapshot) {
  const {problem:p,points}=s;
  const index=new Map(points.map(({id},i)=>[id,2*i]));
  const axes=(id:string)=>index.get(id)!;
  const point=(q:Float64Array,id:string):V=>[q[axes(id)],q[axes(id)+1]];
  const sources=new Map(points.map(({id})=>[id,[id]]));
  const pad=new Map<string,number>();
  const vertices=new Map(p.vertices.map(v=>[v.id,v]));
  const edges=new Map(p.edges.map(e=>[e.id,e]));
  const attachments=new Map<string,string|null>();
  const attach=(id:string,peer:string)=>attachments.set(id,attachments.has(id)?null:peer);
  const loopCentre=new Map<string,string[]>();
  for (const c of s.cycles) for (const id of c.edges) loopCentre.set(id,c.points);
  for (const e of p.edges) {
    sources.set(e.id,[e.from,e.to]);
    pad.set(e.id,(e.halfWidth??0)/p.pitch);
    if (e.participation==="visible") { attach(e.from,e.to);attach(e.to,e.from); }
  }
  for (const g of p.groups) { sources.set(g.id,g.members); pad.set(g.id,(g.pad+g.minRadius)/p.pitch); }
  const outgoing=(g:typeof p.groups[number])=>vertices.get(g.members[0])!.role==="out";
  const groupIndex=new Map(p.groups.map(g=>[g.members,g]));
  const envelope=(q:Float64Array,ids:string[])=>{
    const g=groupIndex.get(ids);
    requireValid(g,"Unknown group envelope");
    const out=outgoing(g);
    let span=0;
    for (const h of p.groups) if (outgoing(h)===out) {
      const y=h.members.map(k=>q[axes(k)+1]);
      span=Math.max(span,Math.max(...y)-Math.min(...y));
    }
    const ry=Math.max(g.minRadius/p.pitch,span/2+g.pad/p.pitch),rx=Math.max(g.minRadius/p.pitch,.6*ry);
    const xs=ids.map(k=>q[axes(k)]),edge=out?Math.min(...xs):Math.max(...xs);
    const centre:V=[edge+(out?1:-1)*.8*rx,ids.reduce((s,k)=>s+q[axes(k)+1],0)/ids.length];
    return {centre,ry,r:(rx+ry)/2,out};
  };
  const passive=new Set(s.passive);
  const body=p.vertices.filter(x=>x.role==="internal"&&!passive.has(x.id)).map(x=>x.id);
  const dynamicTerms=new Map<Term,boolean>();
  function bind(b:Binding,t:Term,params:Record<string,number>) {
    const paths=new Map(Object.entries(b.slots).map(([name,value])=>[name,typeof value==="string"?sources.get(value)!:value]));
    const offsets=new Map<string,string>();
    const labels=new Map<string,{radius:number;side?:string;loop?:string[]}>();
    if (b.relation==="obstaclePair") for (const name of ["a","b"]) {
      const id=b.slots[name] as string,v=vertices.get(id),edge=edges.get(id);
      const parent=attachments.get(id);
      if (v&&parent&&v.role!=="internal"&&v.labelRadius) offsets.set(name,parent);
      if (edge&&b.features.includes(name==="a"?"labelA":"labelB"))
        labels.set(name,{radius:edge.labelRadius!/p.pitch,side:edge.labelSide,loop:loopCentre.get(id)});
    }
    const deps=(names:string[])=>[...new Set(names.flatMap(n=>{
      const path=paths.get(n)??[],parent=offsets.get(n);
      return parent?[...path,parent]:path;
    }).map(axes))].sort((a,b)=>a-b);
    const active=deps(t.active??t.slots);
    const ref=(name:string)=>{
      const id=b.slots[name] as string,v=vertices.get(id);
      return v?Math.max((v.radius??0)/p.pitch,(v.labelRadius??0)/p.pitch,
        v.radius===undefined?(params.vertexPad??0):0):labels.get(name)?.radius??pad.get(id)??0;
    };
    const obstacle=(q:Float64Array,name:string,vs:V[])=>{
      const parent=offsets.get(name);
      if (parent) {
        const d=sub(vs[0],point(q,parent));
        return [add(vs[0],mul(d,ref(name)/(norm(d)||1)))];
      }
      const label=labels.get(name);
      if (!label) return vs;
      const [a,c]=vs,mid=mean(vs),d=sub(c,a),len=norm(d)||1;
      const n:V=[-d[1]/len,d[0]/len];
      let sign=label.side==="left"?-1:1;
      if (!label.side) {
        const ids=label.loop??body;
        const centre:V=ids.length?mean(ids.map(id=>point(q,id))):[0,0];
        const off=sub(mid,centre),slope=Math.abs(n[0]);
        const facing=label.loop?dot(off,n):slope<.35?(Math.abs(off[1])<.25?-n[1]:-off[1]*n[1]):
          slope>.94?off[0]*n[0]:off[1]*n[1];
        if (facing<0) sign=-1;
      }
      return [add(mid,mul(n,label.radius*sign))];
    };
    let dynamic=dynamicTerms.get(t);
    if (dynamic===undefined) {
      const allTokens=[...t.weight,...t.target,...(typeof t.measure==="string"?[]:t.measure.combine)];
      dynamic=allTokens.some(x=>typeof x==="string"&&protocol.dynamicFacts.includes(x.slice(1)));
      dynamicTerms.set(t,dynamic);
    }
    const facts={...b.facts};
    const weight=dynamic?0:evaluate(t.weight,params,facts);
    const target=dynamic?0:evaluate(t.target,params,facts);
    requireValid(weight>=0,"Negative weight");
    const angle=typeof t.measure==="string" && measurements[t.measure].output==="deg";
    const analytic=b.relation!=="geometry" && !dynamic && !(t.measure==="deltaY"&&t.loss==="floor") && (["distance","deltaX","deltaY"].includes(String(t.measure)) ||
      t.measure==="cosine"&&(t.loss==="linear"||t.loss==="square")&&t.slots.length===2) &&
      t.slots.every(k=>paths.get(k)?.length===1);
    const oneSided=t.loss==="floor"||t.loss==="ceiling"||t.loss==="absoluteCeiling";
    const dependencies=t.active?deps(t.slots):active;
    if (t.measure==="circularGaps") {
      const origin=axes(b.slots.root as string);
      const rays=paths.get("rays")!.map((id,i)=>{
        const e=edges.get(b.ids[i+1])!;
        return {index:axes(id),wide:Number(!!e.halfWidth||e.tags?.includes("wide")===true)};
      });
      const costs=[0,1,2].map(wideCount=>{
        const local={...facts,wideCount};
        return {w:evaluate(t.weight,params,local),goal:evaluate(t.target,params,local)*rad};
      });
      const simple=!paths.has("cluster")&&rays.every(r=>!r.wide);
      const angles=new Float64Array(rays.length);
      function circular(q:Float64Array) {
        if (simple) {
          for (let i=0;i<rays.length;i++) {
            const k=rays[i].index;
            angles[i]=atan2(q[k+1]-q[origin+1],q[k]-q[origin]);
          }
          angles.sort();
          let sum=0;
          const {goal,w}=costs[0];
          for (let i=0;i<angles.length;i++) {
            const gap=(i+1===angles.length?angles[0]+2*Math.PI:angles[i+1])-angles[i];
            sum+=penalty(t.loss,gap,goal,w,false)[0];
          }
          return sum;
        }
        // Sorting anew avoids stale neighbours after a crossing or a drag.
        // A turn spans [0, 2π]. Wrapping the residual at π would erase the
        // distinction between an empty gap and one that spans the full fan.
        const cluster=paths.get("cluster");
        const grouped=cluster?.map(axes);
        const sorted=(grouped?rays.filter(x=>!grouped.includes(x.index)):rays).map(({index,wide})=>({
          angle:atan2(q[index+1]-q[origin+1],q[index]-q[origin]),wide,
        }));
        if (grouped) {
          let x=0,y=0;
          for (const id of grouped) {
            const dx=q[id]-q[origin],dy=q[id+1]-q[origin+1],r=hypot(dx,dy)||1;
            x+=dx/r;y+=dy/r;
          }
          sorted.push({angle:atan2(y,x),wide:0});
        }
        sorted.sort((a,b)=>a.angle-b.angle);
        let sum=0;
        for (let i=0;i<sorted.length;i++) {
          const a=sorted[i],b=sorted[(i+1)%sorted.length];
          const gap=b.angle+(i+1===sorted.length?2*Math.PI:0)-a.angle;
          const {w,goal}=costs[a.wide+b.wide];
          sum+=penalty(t.loss,gap,goal,w,false)[0];
        }
        return sum;
      }
      return {active,analytic:false,oneSided,sample:circular,dependencies};
    }
    if (analytic) {
      const [a,c]=t.slots.map(k=>axes(paths.get(k)![0]));
      const left=active.includes(a),right=active.includes(c);
      function pair(q:Float64Array,grad?:Float64Array) {
        const x=q[c]-q[a],y=q[c+1]-q[a+1];
        const r=t.measure==="cosine"||t.measure==="distance"?hypot(x,y):1;
        const value=t.measure==="distance"?r:t.measure==="cosine"?x/(r||1):t.measure==="deltaX"?x:y;
        const [energy,slope]=penalty(t.loss,value,target,weight,false);
        if (grad&&slope&&r) {
          const dx=t.measure==="distance"?x/r:t.measure==="cosine"?y*y/(r*r*r):Number(t.measure==="deltaX");
          const dy=t.measure==="distance"?y/r:t.measure==="cosine"?-x*y/(r*r*r):Number(t.measure==="deltaY");
          if (left) { grad[a]-=slope*dx;grad[a+1]-=slope*dy; }
          if (right) { grad[c]+=slope*dx;grad[c+1]+=slope*dy; }
        }
        return energy;
      }
      return {active,analytic,oneSided,sample:pair,dependencies};
    }
    // Resolve point indices once. Preserve forward differences for these
    // terms, including the one-sided hinge and its singular-direction error.
    if (!dynamic&&t.slots.length===2&&(t.measure==="sine"||t.measure==="cosine")&&
        t.slots.every(k=>paths.get(k)?.length===1)) {
      const [a,c]=t.slots.map(k=>axes(paths.get(k)![0]));
      const along=t.measure==="cosine";
      function heading(q:Float64Array) {
        if (!weight) return 0;
        const x=q[c]-q[a],y=q[c+1]-q[a+1],r=hypot(x,y);
        requireValid(r>0,"Undefined direction","INFEASIBLE");
        return penalty(t.loss,(along?x:y)*(1/r),target,weight,false)[0];
      }
      return {active,analytic,oneSided,sample:heading,dependencies};
    }
    if (!dynamic&&t.measure==="lengthDiff"&&t.slots.every(k=>paths.get(k)?.length===1)) {
      const [a,c,d]=t.slots.map(k=>axes(paths.get(k)![0]));
      function difference(q:Float64Array) {
        const x=q[a],y=q[a+1];
        return penalty(t.loss,hypot(q[c]-x,q[c+1]-y)-hypot(q[d]-x,q[d+1]-y),target,weight,false)[0];
      }
      return {active,analytic,oneSided,sample:difference,dependencies};
    }
    if (!dynamic&&t.measure==="fanSine"&&paths.get(t.slots[0])!.length===1&&
        (!t.slots[2]||paths.get(t.slots[2])!.length===1)) {
      const [i,j,k]=t.slots,root=axes(paths.get(i)![0]),rays=paths.get(j)!.map(axes);
      const parent=k&&(!params.planeFirst||b.features.includes("terminal")||facts.factor===4)?axes(paths.get(k)![0]):-1;
      function direction(q:Float64Array) {
        if (!weight) return 0;
        const x=q[root],y=q[root+1];
        let u=0,v=0;
        for (const a of rays) {
          const dx=q[a]-x,dy=q[a+1]-y,r=1/(hypot(dx,dy)||1);
          u+=dx*r;v+=dy*r;
        }
        const len=1/(hypot(u,v)||1);
        let value=v*len;
        if (parent>=0) {
          const dx=x-q[parent],dy=y-q[parent+1],r=1/(hypot(dx,dy)||1);
          value=u*len*(dy*r)-v*len*(dx*r);
        }
        return penalty(t.loss,value,target,weight,false)[0];
      }
      return {active,analytic,oneSided,sample:direction,dependencies};
    }
    // A displaced label stays within its radius of the source point or
    // segment. Test the expanded bounds before constructing any geometry.
    if (t.measure==="clearance"&&t.loss==="floor"&&!dynamic&&
        t.slots.every(k=>paths.get(k)!.length<=2)) {
      const [i,j]=t.slots;
      const [a,b=a]=paths.get(i)!.map(axes),[c,d=c]=paths.get(j)!.map(axes);
      const r=ref(i)+ref(j);
      const reach=target+r+(labels.has(i)||offsets.has(i)?ref(i):0)+(labels.has(j)||offsets.has(j)?ref(j):0);
      const separated=(q:Float64Array,k:number)=>Math.min(q[a+k],q[b+k])-Math.max(q[c+k],q[d+k])>reach||
        Math.min(q[c+k],q[d+k])-Math.max(q[a+k],q[b+k])>reach;
      function clearance(q:Float64Array,_grad?:Float64Array,prune=true) {
        if (prune&&reach>=0&&(separated(q,0)||separated(q,1))) return 0;
        const path=(k:string)=>obstacle(q,k,paths.get(k)!.map(id=>point(q,id)));
        return penalty(t.loss,segmentDistance(path(i),path(j))-r,target,weight,false)[0];
      }
      return {active,analytic,oneSided,sample:clearance,dependencies};
    }
    function sample(q:Float64Array,grad?:Float64Array) {
      const path=(k:string)=>paths.get(k)!.map(id=>point(q,id));
      const at=(k:string):V=>mean(path(k));
      const ray=(k:string):V=>{
        const pts=path(k);
        if (b.relation==="fork"&&k==="axis"&&(params.planeFirst||b.features.includes("grouped")||b.features.includes("loop"))) return [1,0];
        if (pts.length<2) return [1,0];
        if (k==="normal") return b.relation==="scatter"?[Math.sign(pts[1][1]-pts[0][1])||1,0]:[0,1];
        const u=unit(sub(pts[pts.length-1],pts[0]));
        if (k==="ray" && b.relation==="spine") return [Math.abs(u[1]),-u[0]*Math.sign(u[1]||1)];
        return u;
      };
      if (dynamic) {
        if (b.relation==="edgePair") {
          const [a,c]=["a","b"].map(k=>path(k));
          const start=Math.max(a[0][0],c[0][0]),end=Math.min(a[1][0],c[1][0]);
          facts.overlap=Math.max(0,end-start);
          if (!facts.overlap) return 0;
          const y=(seg:V[],x:number)=>seg[0][1]+(seg[1][1]-seg[0][1])*(x-seg[0][0])/(seg[1][0]-seg[0][0]);
          facts.startGap=y(a,start)-y(c,start);
          facts.closing=Math.sign(facts.startGap)*(facts.startGap-y(a,end)+y(c,end));
        }
        if (b.relation==="fork" || b.relation==="chain") {
          const root=at(b.relation==="fork"?"root":"pivot");
          const offset=body.length?mean(body.map(id=>point(q,id)))[1]-root[1]:0;
          facts.toward=Math.sign(offset); facts.outside=-facts.toward;
          if (paths.has("start")) {
            const a=sub(root,at("start"));facts.incomingDeg=atan2(a[1],a[0])/rad;
          }
        }
        if (paths.has("centre")) facts.radius=params.lineLength/(2*sin(Math.PI/Math.max(3,paths.get("centre")!.length)));
      }
      function measure(op:Measure,keys:string[]) {
        requireValid(op!=="circularGaps","A circular reduction is not a scalar");
        const [i,j,k,l]=keys;
        if (op==="fanSine"||op==="meanBearing"||op==="angularPitch"||op==="lengthSpread"||op==="orderedAngles") {
          const root=at(op==="orderedAngles"?j:i);
          const vectors=path(op==="orderedAngles"?k:j).map(x=>sub(x,root));
          if (op==="lengthSpread") {
            const lengths=vectors.map(norm),mean=lengths.reduce((a,b)=>a+b,0)/lengths.length;
            return Math.sqrt(lengths.reduce((s,l)=>s+(l-mean)*(l-mean),0));
          }
          const unitOrZero=(v:V)=>mul(v,1/(norm(v)||1));
          if (op==="fanSine") {
            const d=unitOrZero(vectors.map(unitOrZero).reduce(add));
            return k&&(!params.planeFirst||b.features.includes("terminal")||facts.factor===4)?cross(d,unitOrZero(sub(root,at(k)))):d[1];
          }
          const angles=vectors.map(v=>atan2(v[1],v[0])).sort((a,b)=>a-b);
          if (op==="meanBearing") return atan2(angles.reduce((s,a)=>s+sin(a),0),angles.reduce((s,a)=>s+cos(a),0))/rad;
          const d=sub(root,at(i)),base=atan2(d[1],d[0]),spread=target*rad;
          const sum=angles.reduce((s,a,index)=>{
            if (op==="angularPitch"&&!index) return s;
            const diff=op==="angularPitch"?a-angles[index-1]-spread:a-(base-spread+2*spread*index/(angles.length-1));
            return s+diff*diff;
          },0);
          return sum;
        }
        if (op==="spacingError") {
          const ys=path(i).map(x=>x[1]).sort((a,b)=>a-b);
          return Math.sqrt(ys.reduce((s,y,n)=>s+(n?square(y-ys[n-1]-target):0),0))+target;
        }
        if (op==="envelopeGap"||op==="envelopePair"||op==="nearestEnvelope") {
          const g=envelope(q,paths.get(i)!);
          if (op==="nearestEnvelope") {
            let nearest=Infinity;
            for (const h of p.groups) if (h.members!==paths.get(i)&&g.out===outgoing(h)) {
              const other=envelope(q,h.members);
              nearest=Math.min(nearest,Math.abs(g.centre[1]-other.centre[1])-g.ry-other.ry);
            }
            return nearest;
          }
          if (op==="envelopePair") {
            const h=envelope(q,paths.get(j)!);
            return g.out===h.out?Math.abs(g.centre[1]-h.centre[1])-g.ry-h.ry:norm(sub(g.centre,h.centre))-g.r-h.r;
          }
          const vs=path(j),v=vertices.get(paths.get(j)![0])!;
          return (vs.length===2?gap(g.centre,vs[0],vs[1]):norm(sub(g.centre,vs[0]))-
            Math.max(params.vertexPad??0,(v.labelRadius??0)/p.pitch))-g.r;
        }
        if (op==="axisError"||op==="nearestVertical") {
          const ring=path(i),turns=ring.map((x,n)=>{
            const [dx,dy]=sub(ring[(n+1)%ring.length],x);
            return atan2(dy,dx);
          });
          return op==="axisError"?Math.sqrt(turns.reduce((s,a)=>s+square(sin(2*a)),0)):
            Math.min(...turns.map(a=>Math.abs(cos(a))));
        }
        if (op==="arcError"||op==="apexGap") {
          const centre=mean([at(i),at(j)]),u=sub(at(i),centre),n:V=[-u[1],u[0]],vs=path(k);
          if (op==="arcError") {
            const side=vs.reduce((s,x)=>s+dot(n,sub(x,centre)),0)<0?-1:1;
            const sum=vs.reduce((s,x,index)=>{
              const t=Math.PI*(index+1)/(vs.length+1);
              const d=sub(x,add(centre,add(mul(u,cos(t)),mul(n,side*sin(t)))));
              return s+dot(d,d);
            },0);
            return Math.sqrt(sum/(norm(u)||1));
          }
          const sign=facts.position||(path(l).reduce((s,x)=>s+dot(sub(x,centre),n),0)>0?-1:1);
          const top=add(centre,mul(n,sign));
          const id=paths.get(k)![0];
          return vs.length===2?gap(top,vs[0],vs[1]):norm(sub(vs[0],top))-Math.max(params.vertexPad??0,(vertices.get(id)?.labelRadius??0)/p.pitch);
        }
        if (op==="closing") return facts.closing;
        if (op==="clearance") {
          const a=obstacle(q,i,path(i)),c=obstacle(q,j,path(j)),r=ref(i)+ref(j);
          const extent=(vs:V[])=>vs.length<=2?0:Math.max(...vs.map(v=>norm(sub(v,mean(vs)))));
          return segmentDistance(a.length>2?[mean(a)]:a,c.length>2?[mean(c)]:c)-r-extent(a)-extent(c);
        }
        if (op==="tangentError") {
          const a=path(i),c=path(j);
          return norm(sub(unit(sub(a[a.length-1],a[a.length-2])),unit(sub(c[1],c[0]))));
        }
        const a=at(i),c=at(j),d=sub(c,a);
        switch(op) {
          case "orderedGap": return at(k)[1]<at(l)[1]-1e-6?d[1]:target;
          case "meanGap": return d[1];
          case "meanOffset": return mean([a,c])[1]-at(k)[1];
          case "signedOffset": return d[1]*facts.factor*(Math.sign(at(k)[1]-at(l)[1])||1);
          case "endAlong": case "endAcross": {
            const direction=(d:V):V=>{const n=norm(d)||1;return [d[0]/n,d[1]/n];};
            const u=direction(add(direction(d),direction(sub(at(l),at(k))))),e=sub(at(l),c);
            return op==="endAlong"?dot(e,u):Math.abs(cross(e,u));
          }
          case "outerError": case "apexError": case "centreGap": case "radialGap": {
            const mid=mean([c,at(k)]),r=Math.abs(c[1]-at(k)[1])/2;
            if (op==="apexError") return norm(sub(a,add(mid,[-r,0])));
            if (op==="centreGap") return mid[0]-a[0];
            if (op==="radialGap") return Math.abs(a[1]-mid[1])-r;
            const legs=path(l);
            return norm(sub(a,mid))-(legs.length>1?Math.abs(legs[0][1]-legs[1][1])/2:Math.abs(legs[0][1]-mid[1]));
          }
          case "deltaX": return d[0];
          case "deltaY": return d[1];
          case "distance": case "radiusError": case "centroidOffset": return norm(d);
          case "bearing": return atan2(d[1],d[0])/rad;
          case "parallelGap": return dot(d,ray(k));
          case "directionError": return norm(sub(unit(d),ray(k)));
          case "reflection": {
            const axis=paths.get(k)!;
            const across=b.relation==="branchPair"&&axis.length===2&&axis[0]===b.ids[0];
            return norm(sub(mirror(a,l?at(l):across?at(k):point(q,axis[0]),across?[1,0]:ray(k)),c));
          }
          case "lengthDiff": return norm(d)-norm(sub(at(k),a));
          case "cosineSum": return dot(add(unit(d),unit(sub(at(k),c))),unit(sub(at(l),c)));
        }
        // A moving decay points along the bisector of its product directions.
        // A long daughter must not dominate a short one.
        const bisect=b.relation==="fork"&&j==="middle"&&op==="sine";
        const u=bisect?unit(path(j).map(p=>unit(sub(p,a))).reduce(add)):unit(d),v:V=l?unit(sub(at(l),at(k))):!k?[1,0]:
          k==="ray"||k==="axis"||k==="normal"?ray(k):unit(sub(at(k),c));
        const x=dot(u,v),y=cross(u,v);
        switch(op) {
          case "polygonAngle": return acos(Math.max(-1,Math.min(1,-dot(d,sub(at(k),c))/(norm(d)*norm(sub(at(k),c))||1))))/rad;
          case "alignment": return -x;
          case "deflection": return acos(Math.max(-1,Math.min(1,dot(d,sub(at(k),c))/(norm(d)*norm(sub(at(k),c))||1))))/rad;
          case "reflectedTurn": return hypot(v[0]-u[0],v[1]+u[1]);
          case "orientedBearing": return atan2(u[1],u[0])/rad*(at(l)[1]>=at(k)[1]?1:-1);
          case "cosine": return x;
          case "sine": return k?y:u[1];
          case "turn": return atan2(y,x)/rad;
          case "angle": return atan2(Math.abs(y),-x)/rad;
          case "angleGap": return (atan2(-y,-x)/rad+360)%360;
        }
      }
      const w=dynamic?evaluate(t.weight,params,facts):weight;
      if (!w) return 0;
      const goal=dynamic?evaluate(t.target,params,facts):target;
      let value:number;
      if (typeof t.measure==="string") value=measure(t.measure,t.slots);
      else {
        for (const item of t.measure.samples) facts[item.id]=measure(item.measure,item.slots);
        value=evaluate(t.measure.combine,params,facts);
      }
      if (t.measure==="angularPitch"||t.measure==="orderedAngles") return w*value;
      return penalty(t.loss,value,goal,w,angle)[0];
    }
    return {active,analytic,oneSided,sample,dependencies};
  }
  return {point,axes,bind};
}

export function compileEnergy(s:Snapshot,lib:Library,profile:Profile,params:Profile["params"],extra:string[]=[],geometry=metrics(s)) {
  const {bind}=geometry;
  const cards=new Map(lib.energy.map(c=>[c.lid,c]));
  const terms=[];
  for (const lid of [...new Set([...profile.energy,...extra])]) {
    const card=cards.get(lid)!;
    for (const t of card.terms) for (const binding of s.select(t.select,t.slots)) {
      requireValid(terms.length<profile.limits.terms,"Term budget","LIMIT_EXCEEDED");
      terms.push({lid,family:card.family,binding,...bind(binding,t,params)});
    }
  }
  return terms;
}
export type Energy=ReturnType<typeof compileEnergy>;
export function sample(terms:Energy,q:Float64Array,delta:number,locked:boolean[],gradient=true,finite=false,prune=true) {
  let value=0;
  const grad=new Float64Array(q.length);
  for (const term of terms) {
    const analytic=term.analytic&&!finite;
    const e=term.sample(q,gradient && analytic?grad:undefined,prune);
    value+=e;
    // At the boundary a squared hinge has zero derivative. Perturbing only
    // into the active half would otherwise create a spurious restoring force.
    if (!gradient || analytic || term.oneSided&&e===0) continue;
    for (const i of term.active) for (let k=i;k<=i+1;k++) if (!locked[k]) {
      const old=q[k];
      try { q[k]+=delta; grad[k]+=(term.sample(q,undefined,prune)-e)/delta; }
      finally { q[k]=old; }
    }
  }
  for (let i=0;i<q.length;i++) if (locked[i]) grad[i]=0;
  requireValid(Number.isFinite(value)&&grad.every(Number.isFinite),"Non-finite energy","NUMERIC_ERROR");
  return {value,grad};
}
