import { attempt, encode, fail, here } from "./document.ts";
import type { Contour, Curve, Job, Location, Matrix, Node, Scene, Source, Failure } from "./document.ts";
import { apply, Budget, checked, close, identity, measure, multiply, scaleBound, translate, uniform } from "./geometry.ts";
import { color, prepare, resolve, size } from "./resources.ts";
import type { Linked } from "./resources.ts";
import { contour, outline, profiles, transform } from "./profiles.ts";
import { nodeBounds, checkCompiled, segmentCount } from "./scene.ts";

type Shaper={shape:typeof import("../typography/index.ts").shape; resource:NonNullable<Linked["manifest"]["math"]>};
function compileLinked(source:Source,env:Linked,font?:Shaper):Scene {
  let glyphs=0;
  const {job,calls}=prepare(source,env);
  const {caps,theme}=env, budget=new Budget(caps);
  const result:Scene={schemaVersion:1,kind:"scene",job:job.id,id:job.id.length<=91?job.id+"Scene":job.id,
    unit:"pt",frame:job.frame,nodes:[]};
  let bytes=encode(JSON.stringify(result)).length;
  for (const {call,path} of calls) expand(call,path);
  // Validate before committing. No cache or public state contains partial nodes.
  checkCompiled(result,caps);
  return result;

  function expand(call:Job["calls"][number],path:string) {
    const geometry=call.geometry;
    const input=geometry.kind==="point"?undefined:contour(geometry,geometry.kind==="region");
    const root=geometry.kind==="point"?translate(geometry.at):identity;
    const paths=new Map<number,ReturnType<typeof measure>>();
    function pathAt(m:Matrix,loc:Location) {
      const scale=Math.max(1,scaleBound(m));
      if (!paths.has(scale)) paths.set(scale,measure(input!.closed?close(input!):input!,scale,budget,loc));
      return paths.get(scale)!;
    }
    function visit(rid:string,parent:Matrix,prefix:string,alpha:number,clips:Curve[]) {
      const card=env.cards.get(rid)!;
      for (const part of card.parts) {
        const address=prefix+part.key;
        const loc=here(job.id,path,[call.panel+"/"+call.id,call.rid,rid,address]);
        const opacity=alpha*(part.opacity??1);
        let base=parent;
        if (part.op==="place") {
          const route=pathAt(parent,loc);
          const {point:p,tangent:t,normal:n}=route.at(part.at*route.length);
          const side=part.normal??0,sign=part.orient==="directed"?call.direction!:part.orient==="reverse"?-1:1;
          const x=part.orient==="fixed"?1:t.x*sign,y=part.orient==="fixed"?0:t.y*sign;
          base=multiply(parent,[x,y,-y,x,p.x+side*n.x,p.y+side*n.y],loc);
        }
        const local=multiply(base,part.transform??identity,loc);
        const repeat=part.op==="use"?part.repeat:undefined;
        let step=identity;
        for (let k=0;k<(repeat?.count??1);k++) {
          if (k) step=multiply(step,repeat!.step,loc);
          const m=multiply(local,step,loc);
          const name=address+(repeat?"/"+k:"");
          let masks=clips;
          if (part.clip) {
            budget.spend(segmentCount(part.clip,true),loc);
            masks=[...clips,transform(part.clip,m,loc)];
          }
          if (part.op==="use" || part.op==="place") {
            visit(part.rid,m,name+"/",opacity,masks);
            continue;
          }
          let metadata:Node["text"];
          if (part.op==="text") {
            const label="slot" in part.content?call.label!:part.content;
            if (!font) fail(loc,env.manifest[label.format]?"UNSUPPORTED_FEATURE":"MISSING_FONT",
              "Text requires a registered "+label.format+" outline shaper");
            const em=size(part.size,theme,loc);
            const shaped=font.shape(label,em,part.align,caps);
            glyphs+=shaped.glyphs;
            if (glyphs>caps.glyphs) fail(loc,"LIMIT_EXCEEDED","Job glyph limit");
            metadata={content:label,size:em,baseline:apply(m,{x:shaped.offset,y:0})};
            emit(shaped.contours,{fill:color(part.color,theme,loc)});
            continue;
          }
          const ink=part.op==="stroke"?part.ink:part.op==="shape"?part.paint.stroke:undefined;
          const pen=ink && {width:size(ink.width,theme,loc),color:call.ink??color(ink.color,theme,loc),
            cap:"round" as const,join:"round" as const};
          let fill=part.op==="fill"?color(part.color,theme,loc)
            :part.op==="shape" && "fill" in part.paint?color(part.paint.fill,theme,loc):undefined;
          if (fill&&call.ink&&fill===theme.colors.ink) fill=call.ink;
          let lines:Contour[];
          if (part.op==="stroke") {
            lines=profiles(input!,part.profile,part.offset??0,pen!.width,m,theme,budget,loc,()=>pathAt(m,loc));
            if (part.profile.kind==="dot") fill=pen!.color;
          } else lines=[part.op==="shape"?part.contour:input!];

          function emit(cs:Contour[],paint:Node["paint"],partKey=name) {
            if (!cs.length) return;
            if (cs.length>65536) fail(loc,"LIMIT_EXCEEDED","Contour count");
            for (const c of cs) budget.spend(segmentCount(c,c.closed),loc);
            for (const c of masks) budget.spend(segmentCount(c,true),loc);
            if (!opacity) return;
            const contours=cs.map(c=>contour(transform(c,m,loc),c.closed));
            const bounds=nodeBounds({contours,paint,clips:masks});
            if (!bounds) return;
            if (result.nodes.length>=caps.leaves) fail(loc,"LIMIT_EXCEEDED","Node count");
            const node:Node={ panel:call.panel,owner:call.owner,call:call.id,rid:call.rid,part:partKey,
              bounds,contours,paint,opacity,...(metadata?{text:metadata}:{}),...(masks.length?{clips:masks}:{}) };
            bytes+=encode(JSON.stringify(node)).length+Number(result.nodes.length>0);
            if (bytes>caps.sceneBytes) fail(loc,"LIMIT_EXCEEDED","Scene byte budget");
            result.nodes.push(node);
          }
          if (!pen || (part.op==="stroke" && part.profile.kind==="dot")) emit(lines,{fill:fill!});
          else {
            const scale=uniform(m);
            if (scale) {
              const stroke={...pen,width:pen.width*scale};
              emit(lines,fill?{fill,stroke}:{stroke});
            } else {
              // Different paints cannot share one nonuniformly stretched scalar pen.
              if (fill) emit(lines,{fill},name+"/fill");
              emit(outline(lines,pen.width,m,budget,loc),{fill:pen.color},fill?name+"/outline":name);
            }
          }
        }
      }
    }
    visit(call.rid,checked(root),"",call.opacity??1,[]);
  }
}

export function ready(env:Linked,font?:Shaper) {
  return {kind:"ready" as const,manifest:JSON.parse(JSON.stringify(env.manifest)) as typeof env.manifest,
    compile:(job:Source)=>attempt(()=>compileLinked(job,env,font))};
}

// Resource identity is verified once asynchronously. Every later job is
// synchronous and sees the same private snapshot, even if its caller edits data.
export async function loadResources(library:Source,theme:Source,manifest?:Source,font?:Shaper) {
  try {
    const env=await resolve(library,theme,manifest);
    if (font) for (const format of ["math","plain"] as const) {
      const pin=env.manifest[format],used=font.resource;
      if (manifest && (!pin || pin.font.id!==used.font.id || pin.font.sha256!==used.font.sha256 ||
          pin.shaper.id!==used.shaper.id || pin.shaper.sha256!==used.shaper.sha256))
        fail(here(env.manifest.id,"/"+format),"RESOURCE_MISMATCH","Unverified font or shaper");
      env.manifest[format]=used;
    }
    return ready(env,font);
  } catch (e) {
    if (e && typeof e==="object" && "kind" in e && e.kind==="error") return e as Failure;
    throw e;
  }
}
export async function compile(job:Source,library:Source,theme:Source,manifest?:Source) {
  const linked=await loadResources(library,theme,manifest);
  return linked.kind==="error"?linked:linked.compile(job);
}
