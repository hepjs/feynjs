import type { Snapshot } from "./energy.ts";
import { hypot } from "../geometry/portable-math.ts";

// Search in rank order so an outer reflection carries each nested fork.
// The callback charges each mask to the caller's shared candidate budget.
export function orderedReflection(s:Snapshot,q:Float64Array,locked:boolean[],epsilon:number,charge:()=>void) {
  const {points,problem}=s, index=new Map(points.map(({id},i)=>[id,i]));
  const pairs=s.select({relation:"pair",all:["listed"]}).map(({ids})=>ids.map(id=>2*index.get(id)!+1));
  const wrong=(a:Float64Array)=>pairs.reduce((n,[i,j])=>n+Number(a[i]>a[j]+epsilon),0);
  let best=q,count=wrong(q);
  if (!count) return best;
  const children=points.map(()=>[] as number[]);
  for (const e of problem.edges) if (e.participation==="visible") {
    const i=index.get(e.from)!,j=index.get(e.to)!;
    if (points[i].rank<points[j].rank) children[i].push(j);
    if (points[j].rank<points[i].rank) children[j].push(i);
  }
  const roots=points.map((_,i)=>i).filter(i=>problem.vertices[i].role==="internal"&&children[i].length>=2)
    .sort((i,j)=>points[i].rank-points[j].rank);
  if (roots.length>10) return best;
  const flips=roots.map(i=>{
    const descendants=new Set(children[i]);
    for (const j of descendants) for (const k of children[j]) descendants.add(k);
    return (a:Float64Array)=>{
      const cx=a[2*i],cy=a[2*i+1];
      let u=0,v=0;
      for (const j of children[i]) {
        const x=a[2*j]-cx,y=a[2*j+1]-cy,n=hypot(x,y)||1;
        u+=x/n;v+=y/n;
      }
      const length=hypot(u,v);
      if (length<1e-6) {u=1;v=0;} else {u/=length;v/=length;}
      for (const j of descendants) {
        const x=a[2*j]-cx,y=a[2*j+1]-cy,t=x*u+y*v;
        if (!locked[2*j]) a[2*j]=cx+2*t*u-x;
        if (!locked[2*j+1]) a[2*j+1]=cy+2*t*v-y;
      }
    };
  });
  for (let mask=1;count&&mask<(1<<roots.length);mask++) {
    charge();
    const trial=q.slice();
    flips.forEach((flip,i)=>{if(mask & (1<<i)) flip(trial);});
    const next=wrong(trial);
    if (next<count) {count=next;best=trial;}
  }
  return best;
}
