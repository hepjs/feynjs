import type { Structure } from "./structure.ts";
import { requireValid } from "../semantics/registry.ts";

export type Placement = {method:"layered"|"row"|"given"; untangle:boolean};
export function seed(s:Structure, action:Placement, length:number) {
  const {p,v,rank,ids,near,ordered,listed}=s;
  const layers=new Map<number,string[]>();
  for (const id of ordered) {
    if (!layers.has(rank(id))) layers.set(rank(id),[]);
    layers.get(rank(id))!.push(id);
  }
  const rail=new Map<string,number>();
  for (const group of p.groups) group.members.forEach((id,i)=>rail.set(id,i));
  for (const r of s.rails) for (const id of r.path.slice(1,-1)) rail.set(id,rail.get(r.start)!);
  const row=new Map<string,number>();
  const columns=[...layers.values()];
  function sweep(forward:boolean) {
    for (const column of forward ? columns : [...columns].reverse()) {
      const score=new Map<string,number>();
      for (const id of column) {
        const neighbours=near(id).filter(x=>forward ? rank(x.id)<rank(id) : rank(x.id)>rank(id));
        const mean=neighbours.length ? neighbours.reduce((sum,x)=>sum+row.get(x.id)!,0)/neighbours.length : row.get(id)??0;
        score.set(id,action.untangle ? mean : 0);
      }
      column.sort((a,b)=>score.get(a)!-score.get(b)! || listed(a,b));
      // Reorder only the positions reserved for a declared subsequence.
      function preserve(keys:(id:string)=>number|undefined) {
        const selected=column.filter(id=>keys(id)!==undefined).sort((a,b)=>keys(a)!-keys(b)! || listed(a,b));
        let i=0;
        column.forEach((id,k)=>{ if (keys(id)!==undefined) column[k]=selected[i++]; });
      }
      preserve(id=>rail.get(id));
      preserve(id=>v(id).order);
      let occupied=column.length;
      if (s.passive.size) {
        column.sort((a,b)=>Number(s.passive.has(a))-Number(s.passive.has(b)));
        occupied=column.filter(id=>!s.passive.has(id)).length||column.length;
      }
      column.forEach((id,k)=>{
        const given=v(id).fixed ?? v(id).initial;
        row.set(id,given ? -given.y/p.pitch : (k-(occupied-1)/2)*length);
      });
    }
  }
  sweep(true);
  if (action.untangle) { sweep(false); sweep(true); }
  const horizontal=action.method==="row" || ids.every(id=>!near(id).length);
  const points=ids.map((id,i)=>{
    const given=v(id).fixed ?? v(id).initial;
    requireValid(action.method!=="given" || given,"Missing position for " + id);
    const at=given ?? { x:p.pitch*(horizontal ? i : rank(id))*length, y:horizontal ? 0 : -row.get(id)!*p.pitch };
    const x=at.x===0?0:at.x/p.pitch,y=at.y===0?0:-at.y/p.pitch;
    requireValid([x,y,at.x,at.y].every(Number.isFinite),"Nonfinite initial position","NUMERIC_ERROR");
    return { id, rank:rank(id), depth:s.depth.get(id)!, height:s.height.get(id)!, fixed:!!v(id).fixed, at, x, y };
  });
  return {points,layers:columns};
}
