import type { Job,Point } from "../graphics/document.ts";
import type { SemanticGraph } from "../semantics/graph.ts";
import { requireValid } from "../semantics/registry.ts";
import { xy } from "../graphics/geometry.ts";
import { cos,sin,tanh,cosh,hypot } from "../geometry/portable-math.ts";

type Call=Job["calls"][number];
const colors:Record<string,string>={blue:"#0000ff",red:"#ff0000",green:"#008000",black:"#000000",white:"#ffffff",
  orange:"#ffa500",magenta:"#ff00ff",gray:"#808080",grey:"#808080",navy:"#000080",pink:"#ffc0cb",teal:"#008080",
  purple:"#800080",yellow:"#ffff00",cyan:"#00ffff",brown:"#a52a2a"};
export function ink(value?:string) {
  if (!value) return;
  const key=value.toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(key)) return key;
  if (/^#[0-9a-f]{3}$/.test(key)) return "#"+key.slice(1).replace(/./g,s=>s+s);
  if (Object.hasOwnProperty.call(colors,key)) return colors[key];
}

// A projection is another producer of generic calls. It cannot modify the input graph.
export function projection(graph:SemanticGraph,view:string,panel:string,pitch:number) {
  const calls:Call[]=[],diagnostics:{code:string;owner:string}[]=[];
  let tint:string|undefined;
  function add(owner:string,rid:string,geometry:Call["geometry"],z=0,label?:Call["label"]) {
    calls.push({panel,id:"v"+calls.length,owner,rid,geometry,z,direction:1,...(tint?{ink:tint}:{}),...(label?{label}:{})});
  }
  const segment=(owner:string,a:Point,b:Point,rid="r000039")=>
    add(owner,rid,{kind:"path",start:a,segments:[{op:"line",to:b}]});
  const mark=(owner:string,at:Point)=>add(owner,"r000011",{kind:"point",at},1);
  const label=(owner:string,at:Point,value:string)=>add(owner,"r000007",{kind:"point",at},2,{format:"math",value});
  const dirs=graph.directives;
  if (view==="lattice") {
    const size=/^(\d+)\s*x\s*(\d+)$/i.exec(dirs.lattice??"7x5");
    requireValid(size,"Invalid lattice size");
    const nx=Number(size[1]),ny=Number(size[2]);
    requireValid(nx>=2&&ny>=2&&nx<=40&&ny<=40,"Lattice outside 2 to 40");
    const step=pitch/2;
    const at=(x:number,y:number)=>{
      requireValid(x>=0&&y>=0&&x<nx&&y<ny,"Site outside lattice");
      return xy(x*step,y*step);
    };
    for (let x=0;x<nx;x++) segment("col"+x,at(x,0),at(x,ny-1));
    for (let y=0;y<ny;y++) segment("row"+y,at(0,y),at(nx-1,y));
    for (let x=0;x<nx;x++) for (let y=0;y<ny;y++) mark("site"+x+"."+y,at(x,y));
    for (const kind of ["wilson loop","plaquette","link","site"]) {
      for (const spec of dirs[kind]?.split("\n")??[]) {
        const match=/^\s*\((\d+),\s*(\d+)\)(?:\s+to\s+\((\d+),\s*(\d+)\))?\s*(?:\[(.+)\])?\s*$/.exec(spec);
        requireValid(match,"Invalid "+kind+" specification");
        const [,x,y,a,b,attributes=""]=match;
        const value=attributes.match(/(?:^|,\s*)colou?r=([^,]+)/)?.[1];
        tint=ink(value);
        requireValid(!value||tint,"Invalid lattice ink");
        const text=attributes.replace(/(?:^|,\s*)colou?r=[^,]+,?\s*/,"").trim();
        requireValid(!text||text.startsWith("label="),"Invalid lattice option");
        const caption=text.slice(6);
        const first=at(+x,+y),id=kind.replace(" ","")+calls.length;
        if (kind==="site") {
          requireValid(!a,"Single site required");
          add(id,"r000020",{kind:"point",at:first},2);
          if (caption) label(id,xy(first.x,first.y+6),caption);
          continue;
        }
        const last=kind==="plaquette"?at(+x+1,+y+1):at(+a,+b);
        if (caption) label(id,xy((first.x+last.x)/2,(first.y+last.y)/2+6),caption);
        if (kind==="link") {
          requireValid(Math.abs(last.x-first.x)+Math.abs(last.y-first.y)===step,"Link must join neighbours");
          segment(id,first,last,"r000005");continue;
        }
        requireValid(first.x!==last.x&&first.y!==last.y,"Empty lattice loop");
        const u=xy(Math.min(first.x,last.x),Math.min(first.y,last.y)),v=xy(Math.max(first.x,last.x),Math.max(first.y,last.y));
        const box=[u,xy(v.x,u.y),v,xy(u.x,v.y),u];
        for (let i=1;i<box.length;i++) segment(id,box[i-1],box[i],"r000005");
      }
    }
    tint=undefined;
    if (dirs.boundary==="periodic") {
      for (let x=0;x<nx;x++) for (const y of [0,ny-1])
        segment("col"+x,at(x,y),xy(x*step,(y+(y ? .45 : -.45))*step),"r000009");
      for (let y=0;y<ny;y++) for (const x of [0,nx-1])
        segment("row"+y,at(x,y),xy((x+(x ? .45 : -.45))*step,y*step),"r000009");
    }
  } else {
    requireValid(view==="transverse"||view==="longitudinal","Unsupported projection "+view,"UNSUPPORTED");
    const origin=xy(0,0),r=2*pitch;
    if (view==="transverse") for (const f of [.35,.75,1.05]) {
      const radius=f*r;
      add("detector","r000039",{kind:"path",start:xy(radius,0),segments:[-radius,radius].map(x=>({
        op:"arc",rx:radius,ry:radius,angle:0,ccw:true,large:false,to:xy(x,0)}))});
    } else {
      segment("beam",xy(-1.3*r,0),xy(1.3*r,0));
      for (const k of [-r,r]) {
        segment("detector",xy(-r,k),xy(r,k));segment("detector",xy(k,-r),xy(k,r));
      }
    }
    mark("collision",origin);
    const finals=graph.vertices.filter(v=>v.role==="out").sort((a,b)=>(a.order??0)-(b.order??0));
    requireValid(finals.length,"No final states");
    for (const [i,v] of finals.entries()) {
      const k=v.art.kinematics??{},phi=((k.phi??(30+360*i/finals.length))+(k.dphi??0))*Math.PI/180;
      const eta=(k.eta??0)+(k.deta??0);
      if (k.eta===undefined||k.phi===undefined) diagnostics.push({code:"SCHEMATIC_DIRECTION",owner:v.id});
      const x=view==="transverse"?cos(phi)/cosh(eta):tanh(eta),y=(view==="transverse"?sin(phi):cos(phi))/cosh(eta);
      if (hypot(x,y)<1e-7) {diagnostics.push({owner:v.id,code:"END_ON"});continue;}
      const edge=graph.edges.find(e=>e.from===v.id||e.to===v.id);
      segment(edge?.id??v.id,origin,xy(x*r,y*r),"r000005");
      label(v.id,xy(x*r+14*x/hypot(x,y),y*r+14*y/hypot(x,y)-3),v.art.label??edge?.particle?.label??v.name);
    }
  }
  return {calls,diagnostics};
}
