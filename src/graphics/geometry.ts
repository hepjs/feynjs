import * as portable from "../geometry/portable-math.ts";
// Page coordinates, in pt, y up. No diagram, viewport or particle types.
import { fail, here, limits } from "./document.ts";
import type { Curve, Matrix, Point, Location, Limits, Scene } from "./document.ts";
type Segment = Curve["segments"][number];
type Box = Scene["frame"];
const TAU = 2*Math.PI;
export const xy = (x:number,y:number):Point => ({x:x===0?0:x,y:y===0?0:y});
const sub = (a:Point,b:Point) => xy(a.x-b.x,a.y-b.y);
const norm = (p:Point) => portable.hypot(p.x,p.y);
export const same = (a:Point,b:Point) => a.x===b.x && a.y===b.y;
const lerp = (a:Point,b:Point,t:number) => xy(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t);
export const identity:Matrix = [1,0,0,1,0,0];
export const translate = (p:Point):Matrix => [1,0,0,1,p.x,p.y];
export function apply([a,b,c,d,e,f]:Matrix,p:Point) {
  return xy(a*p.x+c*p.y+e,b*p.x+d*p.y+f);
}
export function checked(m:Matrix, loc=here("geometry")) {
  const det=m[0]*m[3]-m[1]*m[2];
  if (!m.every(Number.isFinite) || !Number.isFinite(det) || !det)
    fail(loc,"INVALID_GEOMETRY","Singular or non-finite transform");
  return m;
}
export function multiply([a,b,c,d,e,f]:Matrix,[g,h,i,j,k,l]:Matrix,loc?:Location):Matrix {
  return checked([a*g+c*h,b*g+d*h,a*i+c*j,b*i+d*j,a*k+c*l+e,b*k+d*l+f],loc);
}
export const scaleBound = (m:Matrix) => portable.hypot(portable.hypot(m[0],m[1]),portable.hypot(m[2],m[3]));
export function uniform([a,b,c,d]:Matrix) {
  const s=portable.hypot(a,b), t=portable.hypot(c,d);
  return Math.abs(s-t)<=1e-13*s && Math.abs(a*c+b*d)<=1e-13*s*t ? s : 0;
}
export function intersection(a:Box,b:Box) {
  const x=Math.max(a.x,b.x),y=Math.max(a.y,b.y);
  const width=Math.min(a.x+a.width,b.x+b.width)-x, height=Math.min(a.y+a.height,b.y+b.height)-y;
  return width>0 && height>0 ? {x,y,width,height} : null;
}
export function union(a:Box,b:Box):Box {
  const x=Math.min(a.x,b.x),y=Math.min(a.y,b.y);
  return {x,y,width:Math.max(a.x+a.width,b.x+b.width)-x,height:Math.max(a.y+a.height,b.y+b.height)-y};
}

type Param = { point:(t:number)=>Point; velocity:(t:number)=>Point; extrema:number[] };
function ellipse(a:Point,s:Extract<Segment,{op:"arc"}>,loc:Location):Param {
  if (same(a,s.to)) fail(loc,"INVALID_GEOMETRY","Coincident arc endpoints");
  const phi=(s.angle%360)*Math.PI/180, c=portable.cos(phi), d=portable.sin(phi);
  const mid=lerp(a,s.to,.5), dx=a.x-mid.x, dy=a.y-mid.y;
  const u=c*dx+d*dy, v=-d*dx+c*dy;
  const enlarge=Math.max(1,portable.hypot(u/s.rx,v/s.ry));
  const rx=s.rx*enlarge, ry=s.ry*enlarge, x=u/rx,y=v/ry;
  const h=x*x+y*y;
  const factor=(s.large===s.ccw?-1:1)*Math.sqrt(enlarge>1 ? 0 : Math.max(0,1/h-1));
  const cx=factor*y, cy=-factor*x;
  const centre=xy(mid.x+c*rx*cx-d*ry*cy,mid.y+d*rx*cx+c*ry*cy);
  const theta=portable.atan2(y-cy,x-cx);
  let sweep=portable.atan2(-y-cy,-x-cx)-theta;
  if (s.ccw && sweep<0) sweep+=TAU;
  if (!s.ccw && sweep>0) sweep-=TAU;
  if (!Number.isFinite(sweep) || sweep===0) fail(loc,"INVALID_GEOMETRY","Undefined arc");
  const vector=(q:number) => xy(c*rx*portable.cos(q)-d*ry*portable.sin(q),d*rx*portable.cos(q)+c*ry*portable.sin(q));
  const extrema:number[]=[];
  for (const q of [portable.atan2(-d*ry,c*rx),portable.atan2(c*ry,d*rx)]) {
    for (let k=-4;k<=4;k++) extrema.push((q+k*Math.PI-theta)/sweep);
  }
  return { point(t) {
    if (t===0 || t===1) return t===0?a:s.to;
    const w=vector(theta+sweep*t);
    return xy(centre.x+w.x,centre.y+w.y);
  }, velocity(t) {
    const w=vector(theta+sweep*t+Math.PI/2);
    return xy(w.x*sweep,w.y*sweep);
  }, extrema };
}
export function param(a:Point,s:Segment,loc:Location):Param {
  const b=s.to;
  if (s.op==="arc") return ellipse(a,s,loc);
  if (s.op==="line") return {point:t=>lerp(a,b,t),velocity:()=>sub(b,a),extrema:[]};
  // Derivative in Bernstein form. Bound the curve at stationary x and y.
  const ps=s.op==="quad"?[a,s.control,b]:[a,s.c1,s.c2,b];
  const n=ps.length-1;
  const ds=ps.slice(1).map((q,i)=>xy(n*(q.x-ps[i].x),n*(q.y-ps[i].y)));
  const extrema:number[]=[];
  for (const axis of ["x","y"] as const) {
    const z=ds[0][axis], p=ds[1][axis], q=ds[2]?.[axis];
    const A=n===2?0:z-2*p+q, B=(n-1)*(p-z);
    if (A===0) { if (B) extrema.push(-z/B); }
    else {
      const r=Math.sqrt(B*B-4*A*z);
      extrema.push((-B+r)/(2*A),(-B-r)/(2*A));
    }
  }
  return { point(t) {
    const l=lerp(ps[0],ps[1],t), r=lerp(ps[1],ps[2],t);
    return n===2?lerp(l,r,t):lerp(lerp(l,r,t),lerp(r,lerp(ps[2],ps[3],t),t),t);
  }, velocity(t) {
    const l=lerp(ds[0],ds[1],t);
    return n===2?l:lerp(l,lerp(ds[1],ds[2],t),t);
  }, extrema };
}

export function bounds(curve:Curve,pad=0,loc=here("geometry")):Box {
  let start=curve.start, x=start.x, y=start.y, right=x, top=y;
  function add(p:Point) {
    x=Math.min(x,p.x); y=Math.min(y,p.y); right=Math.max(right,p.x); top=Math.max(top,p.y);
  }
  for (const s of curve.segments) {
    if (s.op!=="line") {
      const f=param(start,s,loc);
      for (const t of f.extrema) if (t>0 && t<1) add(f.point(t));
    }
    add(s.to);
    start=s.to;
  }
  return { x:x-pad,y:y-pad,width:right-x+2*pad,height:top-y+2*pad };
}

export function validateCurve(c:Curve,loc:Location) {
  let p=c.start, live=false;
  for (const [i,s] of c.segments.entries()) {
    if (s.op==="arc" && same(p,s.to))
      fail({...loc,pointer:loc.pointer+"/segments/"+i},"INVALID_GEOMETRY","Coincident arc endpoints");
    live ||= !same(p,s.to) || (s.op==="quad" && !same(p,s.control))
      || (s.op==="cubic" && (!same(p,s.c1) || !same(p,s.c2)));
    p=s.to;
  }
  if (!live) fail(loc,"INVALID_GEOMETRY","Zero-length path");
}
export function close(c:Curve):Curve {
  const last=c.segments[c.segments.length-1].to;
  return same(c.start,last)?c:{start:c.start,segments:[...c.segments,{op:"line",to:c.start}]};
}

export class Budget {
  left:number;
  cap:Limits;
  constructor(cap=limits) { this.cap=cap; this.left=cap.segments; }
  spend(n:number,loc:Location) {
    if (!Number.isSafeInteger(n) || n<0 || n>this.left) fail(loc,"LIMIT_EXCEEDED","Segment budget");
    this.left-=n;
  }
}

// Partition by parameter error, not just distance from the chord. This also
// resolves collinear control points that reverse direction or vary in speed.
export function subdivide(point:(t:number)=>Point, a:number,b:number,tolerance:number,
  budget:Budget,loc:Location,emit:(t:number,p:Point)=>void) {
  function split(t:number,u:number,p:Point,q:Point,depth:number) {
    const mid=(t+u)/2, m=point(mid);
    const near=(v:Point,f:number)=>norm(sub(v,lerp(p,q,f)))<=tolerance;
    if (near(m,.5) && near(point((t+mid)/2),.25) && near(point((mid+u)/2),.75)) {
      budget.spend(1,loc); emit(u,q); return;
    }
    if (depth>=budget.cap.subdivisions || mid===t || mid===u)
      fail(loc,"LIMIT_EXCEEDED","Subdivision tolerance");
    split(t,mid,p,m,depth+1); split(mid,u,m,q,depth+1);
  }
  split(a,b,point(a),point(b),0);
}

// Five-point Gauss-Legendre integration on each short, monotone interval.
function integrate(f:Param,a:number,b:number) {
  const h=(b-a)/2, m=(a+b)/2;
  const sum=(q:number)=>norm(f.velocity(m-h*q))+norm(f.velocity(m+h*q));
  return h*(.5688888888888889*norm(f.velocity(m))+.4786286704993665*sum(.5384693101056831)+.2369268850561891*sum(.906179845938664));
}
type Span = { from:number; end:number; f:Param; a:number; b:number; line:boolean };
export function measure(curve:Curve,scale=1,budget=new Budget(),loc=here("geometry")) {
  if (!(Number.isFinite(scale) && scale>0)) fail(loc,"INVALID_GEOMETRY","Undefined scale");
  validateCurve(curve,loc);
  const spans:Span[]=[], points=[curve.start], knots:number[]=[];
  let length=0,start=curve.start;
  for (const s of curve.segments) {
    const f=param(start,s,loc);
    let a=0;
    function append(b:number,q:Point) {
      const len=s.op==="line"?norm(sub(s.to,start)):integrate(f,a,b);
      if (len>0) {
        spans.push({from:length,end:length+len,f,a,b,line:s.op==="line"});
        points.push(q); length+=len;
      }
      a=b;
    }
    if (s.op==="line") { budget.spend(1,loc); append(1,s.to); }
    else {
      const cuts=[...new Set(f.extrema.filter(t=>t>0 && t<1))].sort((x,y)=>x-y);
      for (const t of [...cuts,1]) subdivide(f.point,a,t,.00025/scale,budget,loc,append);
    }
    if (length>0 && length!==knots[knots.length-1]) knots.push(length);
    start=s.to;
  }
  if (!(length>0 && Number.isFinite(length))) fail(loc,"INVALID_GEOMETRY","Undefined length");
  function at(s:number,incoming=false) {
    if (!(s>=0 && s<=length)) fail(loc,"INVALID_GEOMETRY","Distance outside path");
    let lo=0,hi=spans.length-1;
    while (lo<hi) {
      const mid=(lo+hi)>>>1;
      if (spans[mid].end<s || (!incoming && spans[mid].end===s)) lo=mid+1;
      else hi=mid;
    }
    const {from,end,f,a,b,line}=spans[lo];
    let t=a+(b-a)*((s-from)/(end-from));
    if (!line && s!==from && s!==end) {
      let left=a,right=b;
      for (let i=0;i<20;i++) {
        const delta=integrate(f,a,t)-(s-from);
        if (Math.abs(delta)<1e-10/scale) break;
        if (delta<0) left=t; else right=t;
        const next=t-delta/norm(f.velocity(t));
        t=next>left && next<right?next:(left+right)/2;
      }
    }
    let v=f.velocity(t);
    if (!norm(v)) v=f.velocity(t+(incoming || s===length?-1:1)*(b-a)*1e-6);
    const n=norm(v);
    if (!n) fail(loc,"INVALID_GEOMETRY","Undefined tangent");
    const tangent=xy(v.x/n,v.y/n);
    return {point:f.point(t),tangent,normal:xy(-tangent.y,tangent.x)};
  }
  return {length,at,points,knots};
}
