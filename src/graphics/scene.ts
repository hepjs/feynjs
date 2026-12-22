import schema from "../../contracts/render/v1/scene.schema.json" with { type:"json" };
import { attempt, child, fail, here, limits, validateShape, read } from "./document.ts";
import type { Scene, Source, Node, Curve } from "./document.ts";
import { Budget, bounds, intersection, same, union, validateCurve } from "./geometry.ts";

export function key(n:Node) { return n.panel+"/"+n.call+"/"+n.part; }
export const segmentCount = (c:Curve,closed:boolean) =>
  c.segments.length+Number(closed && !same(c.start,c.segments[c.segments.length-1].to));
export function nodeBounds(n:Pick<Node,"contours"|"paint"|"clips">) {
  const pen=n.paint.stroke;
  const padding=pen ? pen.width/2*(pen.join==="miter"?4:pen.cap==="square"?Math.SQRT2:1) : 0;
  let box:Scene["frame"]|null=n.contours.map(c=>bounds(c,padding)).reduce(union);
  for (const clip of n.clips??[]) if (box) box=intersection(box,bounds(clip));
  return box && box.width>0 && box.height>0?box:null;
}

// Scene consumers can run without the compiler, the source job or any fonts.
export function sceneData(input:Source,cap=limits) {
  const scene=read<Scene>(input,"scene",schema,cap).value;
  return checkScene(scene,cap);
}
// Called only on compiler-created records. Input documents have already
// passed read(), and emit accounts for segment, leaf and byte budgets.
export function checkCompiled(scene:Scene,cap=limits) {
  if (cap.coordinate!==limits.coordinate||cap.jsonDepth!==limits.jsonDepth) return sceneData(scene,cap);
  validateShape(schema,scene,"scene",scene.id);
  return checkScene(scene,cap);
}
function checkScene(scene:Scene,cap:typeof limits) {
  const keys=new Set<string>(), budget=new Budget(cap);
  if (scene.nodes.length>cap.leaves) fail(here(scene.id,"/nodes"),"LIMIT_EXCEEDED","Node count");
  for (const [i,n] of scene.nodes.entries()) {
    const id=key(n),loc=here(scene.id,child("/nodes",i),[id]);
    if (keys.has(id)) fail(loc,"DUPLICATE_ID","Duplicate Scene address");
    keys.add(id);
    if (n.part.split("/").filter(s=>!/^\d+$/.test(s)).length>cap.depth || (n.clips?.length??0)>cap.clips)
      fail(loc,"LIMIT_EXCEEDED","Node depth");
    for (const c of n.clips??[]) { budget.spend(segmentCount(c,true),loc); validateCurve(c,loc); }
    for (const c of n.contours) { budget.spend(segmentCount(c,c.closed),loc); validateCurve(c,loc); }
  }
  return scene;
}
export function indexScene(input:Source) {
  return attempt(()=>{
    const scene=sceneData(input), parts=new Map<string,Node>(),owners=new Map<string,Node[]>();
    for (const n of scene.nodes) {
      parts.set(key(n),n);
      const id=n.panel+"/"+n.owner;
      if (!owners.has(id)) owners.set(id,[]);
      owners.get(id)!.push(n);
    }
    return {kind:"index" as const, parts,owners, candidates(x:number,y:number) {
      return scene.nodes.filter(({bounds:b})=>x>=b.x && x<=b.x+b.width && y>=b.y && y<=b.y+b.height).reverse();
    }};
  });
}
export function serializeScene(input:Source) {
  return attempt(()=>JSON.stringify(sceneData(input)));
}
