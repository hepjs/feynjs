import { attempt,encode,fail,here,limits,type Curve,type Point,type Source,type Scene,type Node } from "../graphics/document.ts";
import { Budget,param } from "../graphics/geometry.ts";
import { fit } from "../graphics/profiles.ts";
import { sceneData } from "../graphics/scene.ts";

const loc=here("output");
const fmt=(n:number)=>String(+n.toFixed(6));
const pair=(p:Point)=>fmt(p.x)+" "+fmt(p.y);
const rgb=(hex:string)=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
type Pen={move(p:Point):void;line(p:Point):void;curve(a:Point,b:Point,c:Point):void;close():void};
function draw(c:Curve,closed:boolean,pen:Pen,budget:Budget) {
  let from=c.start;
  pen.move(from);
  for (const seg of c.segments) {
    let segments:Curve["segments"]=[seg];
    if (seg.op==="arc") {
      segments=[];
      fit(param(from,seg,loc).point,0,1,0.00025,budget,loc,segments);
    }
    for (const e of segments) {
      if (e.op==="line") pen.line(e.to);
      else if (e.op==="cubic") pen.curve(e.c1,e.c2,e.to);
      else if (e.op==="quad") {
        const cp=(p:Point)=>({x:(p.x+2*e.control.x)/3,y:(p.y+2*e.control.y)/3});
        pen.curve(cp(from),cp(e.to),e.to);
      }
      from=e.to;
    }
  }
  if (closed) pen.close();
}
type Raster={scale?:number;background?:string};
export function paintCanvas(source:Source,ctx:CanvasRenderingContext2D,options:Raster={}) {
  return attempt(()=>{
    const scene=sceneData(source),budget=new Budget(limits),scale=options.scale??1;
    const {x,y,width,height}=scene.frame;
    const w=Math.ceil(width*scale),h=Math.ceil(height*scale);
    if (!(scale>0 && w<=16384 && h<=16384 && w*h<=64000000)) fail(loc,"LIMIT_EXCEEDED","Raster size");
    if (options.background && !/^#[a-fA-F0-9]{6}$/.test(options.background)) fail(loc,"INVALID_DOCUMENT","Invalid background");
    ctx.canvas.width=w;ctx.canvas.height=h;
    if (options.background) {ctx.fillStyle=options.background;ctx.fillRect(0,0,w,h);}
    const pen:Pen={move:p=>ctx.moveTo(p.x,p.y),line:p=>ctx.lineTo(p.x,p.y),close:()=>ctx.closePath(),
      curve:(a,b,c)=>ctx.bezierCurveTo(a.x,a.y,b.x,b.y,c.x,c.y)};
    ctx.save();
    try {
      ctx.setTransform(scale,0,0,-scale,-x*scale,(y+height)*scale);
      for (const n of scene.nodes) {
        ctx.save();
        try {
          for (const c of n.clips??[]) {ctx.beginPath();draw(c,true,pen,budget);ctx.clip();}
          ctx.beginPath();for (const c of n.contours) draw(c,c.closed,pen,budget);
          ctx.globalAlpha=n.opacity;
          if ("fill" in n.paint) {ctx.fillStyle=n.paint.fill;ctx.fill();}
          const s=n.paint.stroke;
          if (s) {
            ctx.strokeStyle=s.color;ctx.lineWidth=s.width;ctx.lineCap=s.cap;ctx.lineJoin=s.join;ctx.miterLimit=4;
            ctx.stroke();
          }
        } finally {ctx.restore();}
      }
    } finally {ctx.restore();}
    return {kind:"canvas" as const,width:w,height:h};
  });
}
export async function png(source:Source,options:Raster={}) {
  if (typeof document==="undefined") throw Error("A Canvas host is required");
  const canvas=document.createElement("canvas"),ctx=canvas.getContext("2d");
  if (!ctx) throw Error("Canvas unavailable");
  const result=paintCanvas(source,ctx,options);
  if (result.kind==="error") return result;
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error("PNG encoding failed")),"image/png"));
}

// Absolute bp keeps PDF points distinct from the smaller TeX point.
export function writeTikZ(source:Source,standalone=true,scale=1) {
  return attempt(()=>{
    const s=sceneData(source),budget=new Budget(limits);
    const {x,y,width,height}=s.frame;
    if (!(scale>0&&Number.isFinite(scale))) fail(here(s.id),"INVALID_DOCUMENT","Invalid drawing scale");
    const pt=(p:Point)=>"("+fmt(p.x-x)+","+fmt(p.y-y)+")";
    const out=standalone?["\\documentclass[tikz,border=0pt]{standalone}","\\begin{document}"]:[];
    out.push("\\begin{tikzpicture}[x="+fmt(scale)+"bp,y="+fmt(scale)+"bp]","\\path[use as bounding box] (0,0) rectangle ("+fmt(width)+","+fmt(height)+");",
      "\\clip (0,0) rectangle ("+fmt(width)+","+fmt(height)+");");
    const color=(c:string)=>"{rgb,255:red,"+rgb(c)[0]+";green,"+rgb(c)[1]+";blue,"+rgb(c)[2]+"}";
    const pen:Pen={move:p=>out.push(pt(p)),line:p=>out.push("--"+pt(p)),
      curve:(a,b,c)=>out.push(".. controls "+pt(a)+" and "+pt(b)+" .."+pt(c)),close:()=>out.push("--cycle")};
    for (const n of s.nodes) {
      out.push("\\begin{scope}");
      for (const clip of n.clips??[]) {out.push("\\clip");draw(clip,true,pen,budget);out.push(";");}
      const options=["opacity="+fmt(n.opacity)],stroke=n.paint.stroke;
      if ("fill" in n.paint) options.push("fill="+color(n.paint.fill));
      if (stroke) options.push("draw="+color(stroke.color),"line width="+fmt(scale*stroke.width)+"bp",
        "line cap="+(stroke.cap==="square"?"rect":stroke.cap),"line join="+stroke.join,"miter limit=4");
      out.push("\\path["+options.join(",")+"]");
      for (const c of n.contours) draw(c,c.closed,pen,budget);
      out.push(";","\\end{scope}");
    }
    out.push("\\end{tikzpicture}");
    if (standalone) out.push("\\end{document}");
    return out.join("\n");
  });
}

export function writePDF(source:Source|Source[]) {
  return attempt(()=>{
    const pages=Array.isArray(source)?source:[source],budget=new Budget(limits);
    if (!pages.length||pages.length>256) fail(loc,"LIMIT_EXCEEDED","Page count");
    const objects=["<< /Type /Catalog /Pages 2 0 R >>",""];
    const add=(body:string)=>{objects.push(body);return objects.length+" 0 R";};
    const refs:string[]=[],states=new Map<number,string>();
    for (const input of pages) {
      const s=sceneData(input),{x,y,width,height}=s.frame;
      const out=["q 1 0 0 1 "+fmt(-x)+" "+fmt(-y)+" cm"],gs=new Map<number,string>();
      const pen:Pen={move:p=>out.push(pair(p)+" m"),line:p=>out.push(pair(p)+" l"),close:()=>out.push("h"),
        curve:(a,b,c)=>out.push(pair(a)+" "+pair(b)+" "+pair(c)+" c")};
      const color=(hex:string)=>rgb(hex).map(v=>fmt(v/255)).join(" ");
      for (const n of s.nodes) {
        if (!states.has(n.opacity)) states.set(n.opacity,add("<< /Type /ExtGState /ca "+fmt(n.opacity)+" /CA "+fmt(n.opacity)+" >>"));
        if (!gs.has(n.opacity)) gs.set(n.opacity,"/A"+gs.size);
        out.push("q "+gs.get(n.opacity)+" gs");
        for (const c of n.clips??[]) {draw(c,true,pen,budget);out.push("W n");}
        const stroke=n.paint.stroke;
        if ("fill" in n.paint) out.push(color(n.paint.fill)+" rg");
        if (stroke) out.push(color(stroke.color)+" RG "+fmt(stroke.width)+" w "+["butt","round","square"].indexOf(stroke.cap)+
          " J "+["miter","round","bevel"].indexOf(stroke.join)+" j 4 M");
        if (n.text) out.push("/Span << /ActualText <FEFF"+n.text.content.value.split("").map(c=>c.charCodeAt(0).toString(16).padStart(4,"0")).join("")+"> >> BDC");
        for (const c of n.contours) draw(c,c.closed,pen,budget);
        out.push(stroke?"fill" in n.paint?"B":"S":"f");
        if (n.text) out.push("EMC");
        out.push("Q");
      }
      const stream=out.join("\n")+"\nQ\n";
      const contents=add("<< /Length "+stream.length+" >>\nstream\n"+stream+"endstream");
      const resources=[...gs].map(([alpha,key])=>key+" "+states.get(alpha)).join(" ");
      refs.push(add("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 "+fmt(width)+" "+fmt(height)+
        "] /Resources << /ExtGState << "+resources+" >> >> /Contents "+contents+" >>"));
    }
    objects[1]="<< /Type /Pages /Count "+refs.length+" /Kids ["+refs.join(" ")+"] >>";
    let pdf="%PDF-1.7\n";
    const offsets=objects.map((o,i)=>{
      const offset=String(pdf.length).padStart(10,"0")+" 00000 n \n";
      pdf+=(i+1)+" 0 obj\n"+o+"\nendobj\n";
      if (pdf.length>limits.sceneBytes) fail(loc,"LIMIT_EXCEEDED","PDF byte limit");
      return offset;
    });
    const start=pdf.length,n=objects.length+1;
    pdf+="xref\n0 "+n+"\n0000000000 65535 f \n"+offsets.join("")+
      "trailer\n<< /Size "+n+" /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF\n";
    return encode(pdf);
  });
}
