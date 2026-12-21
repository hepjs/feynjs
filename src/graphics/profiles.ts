import * as portable from "../geometry/portable-math.ts";
import { fail } from "./document.ts";
import type { Contour, Curve, Library, Location, Matrix, Point, Theme } from "./document.ts";
import { apply, close, measure, same, scaleBound, xy } from "./geometry.ts";
import type { Budget } from "./geometry.ts";
import { size } from "./resources.ts";

type Profile = Extract<Library["cards"][number]["parts"][number],{op:"stroke"}>["profile"];
type Path = ReturnType<typeof measure>;
export const contour = (c:Curve,closed=false):Contour => ({start:c.start,segments:c.segments,closed});

// Transform an ellipse through its two basis vectors. The new principal
// axes come from the eigenvectors of B B^T. A reflection reverses sweep.
export function transform(c:Curve,m:Matrix,loc:Location):Curve {
  const map=(p:Point)=>apply(m,p);
  return {start:map(c.start),segments:c.segments.map(s=>{
    const to=map(s.to);
    if (s.op==="line") return {op:s.op,to};
    if (s.op==="quad") return {op:s.op,to,control:map(s.control)};
    if (s.op==="cubic") return {op:s.op,to,c1:map(s.c1),c2:map(s.c2)};
    const [a,b,u,v]=m, det=a*v-b*u, theta=s.angle*Math.PI/180;
    if (a===1 && b===0 && u===0 && v===1) return {...s,to};
    const co=portable.cos(theta),si=portable.sin(theta);
    const x=s.rx*(a*co+u*si), y=s.rx*(b*co+v*si);
    const z=s.ry*(u*co-a*si), w=s.ry*(v*co-b*si);
    const xx=x*x+z*z, yy=y*y+w*w, cross=2*(x*y+z*w);
    const rx=Math.sqrt((xx+yy+portable.hypot(xx-yy,cross))/2);
    const ry=Math.abs(det)*s.rx*s.ry/rx;
    if (!(ry>0 && Number.isFinite(rx))) fail(loc,"INVALID_GEOMETRY","Collapsed ellipse");
    return {...s,to,rx,ry,angle:portable.atan2(cross,xx-yy)*90/Math.PI,ccw:det<0?!s.ccw:s.ccw};
  })};
}

// Interpolate the two interior thirds, then check independent points. A flat
// segment stays a line. Splitting at knots and quarter periods bounds frequency.
export function fit(point:(s:number)=>Point,a:number,b:number,tol:number,budget:Budget,loc:Location,
  segments:Curve["segments"],depth=0) {
  const start=point(a),to=point(b),delta=b-a;
  const l=point(a+delta/3),r=point(a+2*delta/3);
  const controls=(k:"x"|"y")=>{
    const u=27*l[k]-8*start[k]-to[k],v=27*r[k]-start[k]-8*to[k];
    return [(2*u-v)/18,(2*v-u)/18];
  };
  const [x1,x2]=controls("x"),[y1,y2]=controls("y");
  const c1=xy(x1,y1),c2=xy(x2,y2);
  let linear=true,ok=true;
  for (const t of [.125,.25,.5,.75,.875]) {
    const p=point(a+delta*t),u=1-t;
    const err=(k:"x"|"y")=>p[k]-(u*u*u*start[k]+3*u*t*(u*c1[k]+t*c2[k])+t*t*t*to[k]);
    linear &&= portable.hypot(p.x-u*start.x-t*to.x,p.y-u*start.y-t*to.y)<=tol;
    if (portable.hypot(err("x"),err("y"))>tol) { ok=false; break; }
  }
  if (ok) {
    budget.spend(1,loc);
    segments.push(linear?{op:"line",to}:{op:"cubic",c1,c2,to});
    return;
  }
  if (depth>=budget.cap.subdivisions) fail(loc,"LIMIT_EXCEEDED","Stroke tolerance");
  const mid=(a+b)/2;
  fit(point,a,mid,tol,budget,loc,segments,depth+1);
  fit(point,mid,b,tol,budget,loc,segments,depth+1);
}

export function profiles(c:Contour,profile:Profile,offset:number,width:number,m:Matrix,theme:Theme,
  budget:Budget,loc:Location,getPath:()=>Path) {
  if (profile.kind==="solid" && !offset) return [c];
  const path=getPath(), L=path.length;
  const results:Contour[]=[];
  const len=(v:number|{length:string})=>size(v,theme,loc);
  const wave=profile.kind==="wave" || profile.kind==="coil";
  const period=profile.kind==="wave"?len(profile.wavelength):profile.kind==="coil"?len(profile.pitch):L;
  const amplitude=profile.kind==="wave"?len(profile.amplitude):profile.kind==="coil"?len(profile.radius):0;
  const cycles=Math.max(1,Math.floor(L/period+.5));
  const tol=.00025/Math.max(1,scaleBound(m));
  function sample(s:number,incoming=false):Point {
    const {point:p,tangent:t,normal:n}=path.at(s,incoming);
    let along=0,across=offset;
    if (wave && s!==0 && s!==L) {
      const q=2*Math.PI*cycles*(s/L);
      across+=amplitude*portable.sin(q);
      if (profile.kind==="coil") along=amplitude*profile.aspect*(1-portable.cos(q));
    }
    return xy(p.x+t.x*along+n.x*across,p.y+t.y*along+n.y*across);
  }
  if (profile.kind==="wave"&&!c.closed&&c.segments.length===1&&c.segments[0].op==="line") {
    // On a straight carrier the sine is the only nonlinear coordinate.
    // Interpolation at 0, 1/3, 2/3, 1 has max |product(t-t_i)|=1/81.
    // The fourth derivative in phase is bounded by the amplitude.
    const per=4*Math.ceil(Math.PI/2*Math.sqrt(Math.sqrt(amplitude/(24*81*tol))));
    const steps=cycles*per;
    budget.spend(steps,loc);
    const segments:Curve["segments"]=[];
    const {tangent:t,normal:n}=path.at(0);
    const at=(s:number,y:number)=>xy(c.start.x+t.x*s+n.x*(offset+y),c.start.y+t.y*s+n.y*(offset+y));
    const rise=(i:number)=>amplitude*portable.sin((i%per)*2*Math.PI/per);
    const h=L/steps;
    let prev=0;
    for (let i=0;i<steps;i++) {
      const y=rise(i+1),u=27*rise(i+1/3)-8*prev-y,v=27*rise(i+2/3)-prev-8*y;
      segments.push({op:"cubic",c1:at((i+1/3)*h,(2*u-v)/18),c2:at((i+2/3)*h,(2*v-u)/18),
        to:i===steps-1?sample(L):at((i+1)*h,y)});
      prev=y;
    }
    return [{start:sample(0),segments,closed:false}];
  }
  if (profile.kind==="dot") {
    const step=len(profile.pitch), r=width/2;
    const count=c.closed?Math.ceil(L/step):Math.floor(L/step)+1;
    if (count>65536) fail(loc,"LIMIT_EXCEEDED","Dot count");
    budget.spend(2*count,loc);
    for (let i=0;i<count;i++) {
      const p=sample(Math.min(i*step,L)),start=xy(p.x+r,p.y);
      const arc={op:"arc" as const,rx:r,ry:r,angle:0,large:false,ccw:true};
      results.push({start,closed:true,segments:[{...arc,to:xy(p.x-r,p.y)},{...arc,to:start}]});
    }
    return results;
  }
  // Split at every original knot, and at quarter periods to prevent aliasing.
  // Each knot uses the incoming tangent up to the join and outgoing thereafter.
  let knot=0;
  function interval(from:number,end:number) {
    const start=sample(from),segments:Curve["segments"]=[];
    while (path.knots[knot]<=from) knot++;
    while (from<end) {
      const to=Math.min(end,path.knots[knot]??end);
      const steps=wave?Math.max(1,Math.ceil(4*cycles*((to-from)/L))):1;
      if (steps>budget.left) fail(loc,"LIMIT_EXCEEDED","Profile period count");
      const point=(s:number)=>sample(s,s===to);
      const first=point(from);
      if (!same(segments[segments.length-1]?.to??start,first)) segments.push({op:"line",to:first});
      let a=from;
      for (let j=1;j<=steps;j++) {
        const b=j===steps?to:from+(to-from)*j/steps;
        fit(point,a,b,tol,budget,loc,segments);
        a=b;
      }
      if (to===path.knots[knot]) knot++;
      from=to;
    }
    if (segments.length) results.push({start,segments,closed:c.closed && profile.kind!=="dash"});
  }
  if (profile.kind==="dash") {
    const on=len(profile.on),step=on+len(profile.off);
    const count=Math.ceil(L/step);
    if (count>65536 || count>budget.left) fail(loc,"LIMIT_EXCEEDED","Dash count");
    for (let k=0;k<count;k++) interval(k*step,Math.min(k*step+on,L));
  } else interval(0,L);
  return results;
}

// A round stroke is the union of swept disks. Equal-winding capsules in one
// nonzero fill preserve round joins and opacity, even at a self-intersection.
export function outline(lines:Contour[],width:number,m:Matrix,budget:Budget,loc:Location) {
  const r=width/2, result:Contour[]=[];
  const arc={op:"arc" as const,rx:r,ry:r,angle:0,ccw:true,large:false};
  for (const c of lines) {
    const ps=measure(c.closed?close(c):c,Math.max(1,scaleBound(m)),budget,loc).points;
    for (let i=1;i<ps.length;i++) {
      const a=ps[i-1],b=ps[i];
      if (same(a,b)) continue;
      if (result.length>=65536) fail(loc,"LIMIT_EXCEEDED","Outline count");
      budget.spend(4,loc);
      const k=r/portable.hypot(b.x-a.x,b.y-a.y), dx=k*(a.y-b.y),dy=k*(b.x-a.x);
      const start=xy(a.x-dx,a.y-dy);
      result.push({start,closed:true,segments:[
        {op:"line",to:xy(b.x-dx,b.y-dy)}, {...arc,to:xy(b.x+dx,b.y+dy)},
        {op:"line",to:xy(a.x+dx,a.y+dy)}, {...arc,to:start},
      ]});
    }
  }
  return result;
}
