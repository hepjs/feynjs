// Standalone replay. The only geometry here is serialization of absolute contours.
// The single page transform also flips arc orientation and clip coordinates.
import { attempt, encode, fail, here, limits } from "../graphics/document.ts";
import type { Scene,Curve, Source, Point } from "../graphics/document.ts";
import { sceneData } from "../graphics/scene.ts";

const pair = (p:Point)=>p.x+" "+p.y;
function d(c:Curve,closed:boolean) {
  let path="M"+pair(c.start);
  for (const s of c.segments) {
    switch (s.op) {
      case "line": path+="L"; break;
      case "quad": path+="Q"+pair(s.control)+" "; break;
      case "cubic": path+="C"+pair(s.c1)+" "+pair(s.c2)+" "; break;
      case "arc": path+="A"+[s.rx,s.ry,s.angle,+s.large,+s.ccw].join(" ")+" "; break;
    }
    path+=pair(s.to);
  }
  return closed?path+"Z":path;
}
import { sealed } from "../graphics/snapshot.ts";
let next=0;
export function writeSVG(input:Source,options:{prefix?:string;title?:string;world?:boolean;model?:unknown}={}) {
  return attempt(()=>{
    const scene=sealed.has(input as Scene)?input as Scene:sceneData(input);
    const loc=here(scene.id);
    const {prefix="fjs"+(++next),title=scene.id}=options;
    if (typeof prefix!=="string" || !/^[A-Za-z][A-Za-z0-9_.-]{0,95}$/.test(prefix))
      fail(loc,"INVALID_DOCUMENT","Invalid SVG prefix");
    if (typeof title!=="string" || title.length>4096 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/u.test(title))
      fail(loc,"INVALID_TEXT","Invalid SVG title");
    const text=title.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
    const {x,y,width:w,height:h}=scene.frame;
    const world=!!options.world;
    const position=world?x+" "+(-y-h):"0 0";
    const translation=world?"0 0":(-x)+" "+(y+h);
    const metadata=options.model===undefined?"":'<metadata class="feynjs-model">'+
      JSON.stringify(options.model).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")+'</metadata>';
    const defs:string[]=[], paths:string[]=[];
    for (const [i,n] of scene.nodes.entries()) {
      const paint=n.paint, pen=paint.stroke;
      const fill="fill" in paint?paint.fill:"none";
      const stroke=pen?' stroke="'+pen.color+'" stroke-width="'+pen.width+'" stroke-linejoin="'+pen.join+'" stroke-linecap="'+pen.cap+'" stroke-miterlimit="4"':"";
      for (const [j,c] of (n.clips??[]).entries()) {
        const id=prefix+"-c"+i+"-"+j;
        defs.push('<clipPath id="'+id+'" clipPathUnits="userSpaceOnUse"><path d="'+d(c,true)+'"/></clipPath>');
        paths.push('<g clip-path="url(#'+id+')">');
      }
      if (n.text) paths.push("<g><title>"+n.text.content.value.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;")+"</title>");
      paths.push('<path data-panel="'+n.panel+'" data-owner="'+n.owner+'" data-call="'+n.call+'" data-part="'+n.part+
        '" fill="'+fill+'"'+stroke+' opacity="'+n.opacity+'" d="'+n.contours.map(c=>d(c,c.closed)).join("")+'"/>');
      if (n.text) paths.push("</g>");
      if (n.clips) paths.push("</g>".repeat(n.clips.length));
    }
    const svg='<svg xmlns="http://www.w3.org/2000/svg" class="feynjs" width="'+w+'pt" height="'+h+'pt" viewBox="'+position+" "+w+" "+h+
      '" role="img" aria-labelledby="'+prefix+'-title"><title id="'+prefix+'-title">'+text+'</title>'+metadata+
      (defs.length?"<defs>"+defs.join("")+"</defs>":"")+'<g transform="matrix(1 0 0 -1 '+translation+')">'+paths.join("")+'</g></svg>';
    if (encode(svg).length>limits.sceneBytes) fail(loc,"LIMIT_EXCEEDED","SVG byte budget");
    return svg;
  });
}
