import data from "../../contracts/render/packs/serif.json" with {type:"json"};
import { fail,here,limits,encode,attempt } from "../graphics/document.ts";
import type { Contour,Node,Source,Resources } from "../graphics/document.ts";
import type { Linked } from "../graphics/resources.ts";
import { ready,loadResources } from "../graphics/compile.ts";
import { digest } from "../graphics/resources.ts";
import { bounds,union } from "../graphics/geometry.ts";

type Label=NonNullable<Node["text"]>["content"];
type Glyph=[number,number[][][]];
type Lookup=(key:string)=>Glyph|undefined;
const entryFor:Lookup=typeof data==="function"?data as Lookup:k=>(data as unknown as Record<string,Glyph>)[k];
const symbols:Record<string,string>={
  alpha:"α",beta:"β",gamma:"γ",delta:"δ",epsilon:"ε",zeta:"ζ",eta:"η",theta:"θ",iota:"ι",kappa:"κ",lambda:"λ",
  mu:"μ",nu:"ν",xi:"ξ",pi:"π",rho:"ρ",sigma:"σ",tau:"τ",upsilon:"υ",phi:"φ",chi:"χ",psi:"ψ",omega:"ω",
  Gamma:"Γ",Delta:"Δ",Theta:"Θ",Lambda:"Λ",Xi:"Ξ",Pi:"Π",Sigma:"Σ",Upsilon:"Υ",Phi:"Φ",varPhi:"Φ",Psi:"Ψ",Omega:"Ω",
  ell:"ℓ",times:"×",pm:"±",mp:"∓",to:"→",rightarrow:"→",leftarrow:"←",infty:"∞",cdot:"·",star:"∗",ast:"∗",prime:"′",
  partial:"∂",leq:"≤",geq:"≥",neq:"≠",approx:"≈",dots:"…",ldots:"…",varepsilon:"ε",varphi:"φ",quad:"  ",
};
type Box={advance:number;contours:Contour[]};
function shift(box:Box,x:number,y:number) {
  const move=(v:{x:number;y:number})=>{v.x+=x;v.y+=y;};
  for (const c of box.contours) {
    move(c.start);
    for (const s of c.segments) { move(s.to);if (s.op==="quad") move(s.control); }
  }
  return box;
}
function extent(b:Box) {
  const box=b.contours.map(c=>bounds(c)).reduce(union,{x:0,y:0,width:0,height:0});
  return {ascent:box.y+box.height,descent:-box.y};
}
function rect(x:number,y:number,w:number,h:number):Contour {
  return {closed:true,start:{x,y},segments:[{op:"line",to:{x:x+w,y}},{op:"line",to:{x:x+w,y:y+h}},{op:"line",to:{x,y:y+h}}]};
}
export function shape(label:Label,size:number,align:"start"|"center"|"end"="start",cap=limits) {
  const loc=here("text"),value=label.value;
  const invalid=(m:string):never=>fail(loc,"INVALID_TEXT",m);
  if (!["math","plain"].includes(label.format)||!value||value.length>4096||/[\u0000-\u001f\u007f-\u009f\uD800-\uDFFF]/u.test(value)||
    !Number.isFinite(size)||size<=0||size>cap.coordinate) invalid("Invalid label or size");
  let glyphs=0,i=0;
  function glyph(ch:string,em:number,italic:boolean):Box {
    if (++glyphs>cap.glyphs) fail(loc,"LIMIT_EXCEEDED","Glyph count");
    const entry=(italic?entryFor("i"+ch):undefined)??entryFor(ch);
    if (!entry) fail(loc,"MISSING_GLYPH","Missing glyph "+ch);
    const s=em/2048,pt=(x:number,y:number)=>({x:x*s,y:y*s});
    return {advance:entry[0]*s,contours:entry[1].map(([start,...path])=>({
      closed:true,start:pt(start[0],start[1]),segments:path.map(([x,y,u,v])=>u===undefined?
        {op:"line" as const,to:pt(x,y)}:{op:"quad" as const,control:pt(x,y),to:pt(u,v)})}))};
  }
  function sequence(em:number,depth:number,italic:boolean,group=false):Box {
    let x=0;
    const contours:Contour[]=[];
    while (i<value.length) {
      if (label.format==="math" && value[i]==="}") {
        if (!group) invalid("Unexpected brace");
        i++;return {advance:x,contours};
      }
      if (label.format==="math" && value[i]===" ") {i++;continue;}
      const prescript=label.format==="math"&&!x&&"^_".includes(value[i]);
      const a=prescript?{contours:[],advance:0}:atom(em,depth,italic);
      contours.push(...shift(a,x,0).contours);x+=a.advance;
      const scripts=new Set<string>();
      let suffix=0;
      while (label.format==="math" && (value[i]==="^"||value[i]==="_")) {
        const op=value[i++];
        if (scripts.has(op)) invalid("Repeated script");
        scripts.add(op);
        const b=atom(em*0.7,depth+1,italic);
        contours.push(...shift(b,x+em*0.05,em*(op==="^"?0.55:-0.27)).contours);
        suffix=Math.max(suffix,b.advance+em*0.05);
      }
      x+=suffix;
    }
    if (group) invalid("Unclosed group");
    return {advance:x,contours};
  }
  function atom(em:number,depth:number,italic:boolean):Box {
    if (depth>cap.mathDepth) fail(loc,"LIMIT_EXCEEDED","Math depth");
    const math=label.format==="math";
    if (math) while (value[i]===" ") i++;
    if (i>=value.length) invalid("Expected argument");
    const ch=String.fromCodePoint(value.codePointAt(i)!);i+=ch.length;
    if (!math) return glyph(ch,em,false);
    if (ch==="{") return sequence(em,depth+1,italic,true);
    if ("^_}".includes(ch)) invalid("Missing base");
    if (ch!=="\\") return glyph(ch==="-"?"−":ch,em,italic);
    const key=value.slice(i).match(/^[a-zA-Z]+|^./)?.[0]??"";
    i+=key.length;
    if (Object.prototype.hasOwnProperty.call(symbols,key)) {
      if (key==="quad") return {advance:em,contours:[]};
      return glyph(symbols[key],em,italic);
    }
    if (["mathrm","text","operatorname","mathsf","textsf","textit","boldsymbol","mathcal","mathit"].includes(key)) return atom(em,depth+1,key==="mathit"||key==="textit"||key==="mathcal");
    if (["{","}","_","%","#","$"].includes(key)) return glyph(key,em,false);
    if ([","," ",";"].includes(key)) return {advance:em*0.22,contours:[]};
    if (key==="slashed") {
      const box=atom(em,depth+1,italic),{ascent,descent}=extent(box);
      const h=ascent+.05*em,y=-descent-.05*em,t=.05*em;
      const pts=[[0,y],[t,y],[box.advance,h],[box.advance-t,h]];
      box.contours.push({closed:true,start:{x:0,y},segments:pts.slice(1).map(([x,y])=>({op:"line",to:{x,y}}))});
      return box;
    }
    if (key==="sqrt") {
      const a=atom(em,depth+1,italic),{ascent,descent}=extent(a);
      const x=.62*em,top=ascent+.1*em;
      const steps=[[.15,.25],[.33,-descent/em],[.58,top/em],[.64,top/em],[.34,-descent/em-.12],[.11,.18],[0,.13]];
      const hook:Contour={closed:true,start:{x:0,y:.17*em},segments:steps.map(([u,v])=>({op:"line",to:{x:u*em,y:v*em}}))};
      return {advance:x+a.advance+.12*em,contours:[hook,rect(x-.04*em,top-.04*em,a.advance+.14*em,.04*em),...shift(a,x+.06*em,0).contours]};
    }
    if (key==="frac") {
      const a=atom(em*0.75,depth+1,italic),b=atom(em*0.75,depth+1,italic);
      const w=Math.max(a.advance,b.advance)+0.18*em;
      return {advance:w,contours:[rect(0,em*0.22,w,em*0.045),...shift(a,(w-a.advance)/2,0.4*em+extent(a).descent).contours,
        ...shift(b,(w-b.advance)/2,0.09*em-extent(b).ascent).contours]};
    }
    if (["bar","overline","tilde","widetilde","hat","vec"].includes(key)) {
      const a=atom(em,depth+1,italic),y=extent(a).ascent+em*0.08;
      if (!a.advance) invalid("Empty accent");
      if (key==="bar"||key==="overline") a.contours.push(rect(0,y,a.advance,em*0.05));
      else {
        const mark=glyph(key==="vec"?"→":key==="hat"?"^":"~",Math.min(em,a.advance*1.15),false);
        const bottom=Math.min(...mark.contours.map(c=>bounds(c).y));
        a.contours.push(...shift(mark,(a.advance-mark.advance)/2,y-bottom).contours);
      }
      return a;
    }
    return invalid("Unsupported command "+key);
  }
  const box=sequence(size,0,label.format==="math");
  const offset=align==="start"?0:-box.advance/(align==="center"?2:1);
  return {...extent(box),...shift(box,offset,0),offset,glyphs};
}
// Use the same supported vocabulary for CLI diagnostics and outlines.
export function unknownCommands(tex:string) {
  const commands=new Set(["mathrm","text","operatorname","mathsf","textsf","textit","boldsymbol","mathcal","mathit",
    "slashed","sqrt","frac","bar","overline","tilde","widetilde","hat","vec"]);
  return [...new Set([...tex.matchAll(/\\([a-zA-Z]+)/g)].filter(([,key])=>
    !commands.has(key)&&!Object.prototype.hasOwnProperty.call(symbols,key)).map(m=>m[0]))];
}

export function measureLabel(label:Label,size:number) { return attempt(()=>shape(label,size)); }
import linked from "../studio/resources.json" with {type:"json"};
declare const __fontDigest:string,__shaperDigest:string;
async function shaper() {
  const font={id:"FeynSerif",sha256:typeof __fontDigest!=="undefined"?__fontDigest:await digest(encode(JSON.stringify(data)))};
  const shaper={id:"Scientific",sha256:typeof __shaperDigest!=="undefined"?__shaperDigest:await digest(encode("scientific-outline-v1.0.0"))};
  const resource={font,shaper,api:"outline-v1" as const};
  return {shape,resource};
}
export async function typography(library:Source,theme:Source,manifest?:Source) {
  return loadResources(library,theme,manifest,await shaper());
}

// This is an internal adapter, not a public route for importing resources.
export function embeddedPaper(lib:Linked["lib"],theme:Linked["theme"]) {
  const font={shape,resource:{font:{id:"FeynSerif",sha256:linked.font},
    shaper:{id:"Scientific",sha256:linked.shaper},api:"outline-v1" as const}};
  return ready({lib,theme,caps:limits,cards:new Map(lib.cards.map(card=>[card.rid,card])),
    stats:new Map(linked.stats as Parameters<Linked["stats"]["set"]>[]),manifest:{...linked.manifest as Linked["manifest"],theme:theme.id==="mono"?linked.mono:linked.manifest.theme,math:font.resource,plain:font.resource}},font);

}
