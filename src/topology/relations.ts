import { atan2,sin } from "../geometry/portable-math.ts";
import { requireValid } from "../semantics/registry.ts";
import type { Library } from "../../scripts/layout-contracts/schema.ts";
import { selector } from "./link.ts";
import { has, pairKey, pairs, type Structure, type Step } from "./structure.ts";
import type { seed } from "./seed.ts";

type Select = Library["operations"][number]["select"];
type Slots = Record<string,string|string[]>;
export type Binding = { relation:Select["relation"]; slots:Slots; records:Record<string,string>;
  features:string[]; facts:Record<string,number>; ids:string[] };
type Flags = Record<string,unknown>;

export function bind(s:Structure, initial:ReturnType<typeof seed>, limit:number, antiparticles?:Map<string,string>) {
  const {p,ids,v,internal,listed,around,rank,parents,children,membership,spines,cycles,onLoop,rails}=s;
  const objects = new Map([...p.vertices,...p.edges,...p.groups].map(o=>[o.id,o]));
  const xy = new Map(initial.points.map(pt=>[pt.id,pt]));
  const bindings:Binding[]=[];
  const grouped=p.groups.length>0;
  const railIds=new Set(rails.flatMap(r=>r.path));
  const loopEdges=new Set(cycles.flatMap(c=>c.edges));
  const spineEdges=new Set(spines.flatMap(c=>c.edges));
  const flags=(f:Flags)=>Object.keys(f).filter(k=>f[k]).sort();
  function add(relation:Binding["relation"], ids:string[], slots:Slots, features:Flags,
    facts:Record<string,number>={},records:Record<string,string>={}) {
    requireValid(bindings.length<limit,"Binding limit","LIMIT_EXCEEDED");
    bindings.push({relation,ids,slots,features:flags(features),facts,records});
  }
  function geometry(kind:string,points:string[],facts:Record<string,number>={},members?:string[],others?:string[]) {
    const slots:Slots={};
    points.forEach((id,i)=>slots["abcdef"[i]]=id);
    if (members) slots.members=members;
    if (others) slots.others=others;
    add("geometry",points,slots,{[kind]:true},facts);
  }
  add("graph",[],{vertices:ids},{empty:!p.edges.some(e=>e.participation!=="excluded"),grouped,pinned:p.vertices.some(v=>v.fixed)});
  for (const members of initial.layers) add("layer",members,{members},{
    incoming:members.some(id=>v(id).role==="in"),outgoing:members.some(id=>v(id).role==="out"),
    listed:members.some(id=>v(id).order!==undefined),
  });
  const links = new Map(p.edges.map(e=>[e.id,e]));
  const outside=(id:string)=>!internal(id);
  // A spine only shortens around consecutive emission points. An isolated
  // exchange (including a t-channel neutrino) keeps its nominal length.
  const level=new Set<string>();
  const ahead=new Set<string>(),runs=new Set<string>();
  for (const {points} of spines) {
    const axis=new Set(points);
    const middle=points.slice(1,-1).filter(k=>children(k).some(x=>!axis.has(x.id)));
    for (const k of middle) if (!onLoop.has(k)) {
      const off=children(k).filter(x=>!axis.has(x.id));
      if (off.length===1) level.add(off[0].edge.id);
    }
    const isolated=middle.length===1&&!points.some(k=>onLoop.has(k));
    const emitted=middle.filter(k=>isolated||around(k).every(x=>!axis.has(x.id)||!has(x.edge,"fermion")));
    for (const k of emitted) ahead.add(k);
    if (emitted.length>=2&&!emitted.some(k=>around(k).some(x=>has(x.edge,"heavy"))))
      for (const k of emitted) runs.add(k);
  }
  // A loop arc has no straight chord in the drawing. Keep the cycle for
  // routing, but omit the chord from linear and angular clearance.
  const curved=new Set<string>(),runOf=new Map<string,string[]>(),starts=new Map<string[],number>();
  for (const {points,edges} of cycles) {
    if (points.length<2) continue;
    const f=edges.map(e=>has(links.get(e),"fermion"));
    const start=f.findIndex((flag,i)=>flag&&!f[(i+f.length-1)%f.length]);
    const arc=start>=0 && f.filter((flag,i)=>flag&&!f[(i+f.length-1)%f.length]).length===1 &&
      edges.every((e,i)=>f[i]||has(links.get(e),"boson")) &&
      !cycles.some(c=>c.edges!==edges && c.edges.some(e=>edges.includes(e)));
    if (!arc) continue;
    starts.set(edges,start);
    for (const [i,e] of edges.entries()) {
      if (!f[i]) curved.add(e);
      else { runOf.set(points[i],points);runOf.set(points[(i+1)%points.length],points); }
    }
  }
  const stages=new Map<string,number>(),corners=new Set<string>();
  for (const {points,edges} of cycles) if (points.length>=3) {
    const heavy=points.some(k=>around(k).some(x=>!edges.includes(x.edge.id)&&has(x.edge,"heavy")));
    const stage=heavy?Math.min(...points.map(k=>s.depth.get(k)!))+1:0;
    for (const k of points) corners.add(k);
    for (const id of edges) stages.set(id,stage);
  }
  // A mixing or an insertion preserves the heading of the parent. Limit
  // continuation to a single unambiguous chain, including a final leg only
  // when it leaves the original collision.
  for (const k of ids) if (internal(k)&&!onLoop.has(k)&&parents(k).length>=2&&children(k).length===1) {
    let step=children(k)[0];
    level.add(step.edge.id);
    for (let n=0;n<8&&internal(step.id)&&!onLoop.has(step.id)&&parents(step.id).length===1;n++) {
      const out=children(step.id);
      if (out.length===1&&around(step.id).length===2) step=out[0];
      else if (out.length===2&&step.edge.uid&&out.some(t=>outside(t.id)&&has(t.edge,"boson"))) {
        const next=out.find(t=>internal(t.id)&&has(t.edge,"fermion")&&t.edge.uid===step.edge.uid);
        if (!next) break;
        step=next;
      } else break;
      if (outside(step.id)) break;
      level.add(step.edge.id);
    }
  }
  for (const {points} of cycles) {
    const ring=new Set(points);
    const exits=points.flatMap(k=>children(k).filter(t=>!ring.has(t.id)));
    if (exits.length===1&&points.flatMap(k=>parents(k).filter(t=>!ring.has(t.id))).length>=2) level.add(exits[0].edge.id);
  }
  const showerAt=(k:string)=>internal(k)&&parents(k).length===1&&children(k).length>=4&&children(k).every(x=>internal(x.id));
  const split=(k:string)=>internal(k)&&around(k).length===2&&!s.parallel.has(pairKey(k,k));
  const sourcesOfCap=new Set(p.groups.filter(g=>g.members.length===2&&has(g,"cap")).map(g=>g.id));
  const heavyAt=(x:Step)=>has(x.edge,"heavy");
  const beamCount=new Map<string,number>();
  for (const component of s.activeComponents) {
    const n=component.filter(id=>v(id).role==="in").length;
    for (const id of component) beamCount.set(id,n);
  }
  // Facts shared by length, time flow and the angular terms. Walk the
  // ranked DAG backwards once. Only an unbroken heavy chain contributes
  // to the depth, and equal maxima get no preferred direction.
  const heavyAhead=new Map<string,number>(),deeper=new Set<string>();
  const emittedLegs=new Set<string>();
  const irradiated=new Set<string>();
  const radiativeMakers=new Set<string>();
  for (const k of ids) {
    const rays=around(k);
    if (rays.length!==3||!rays.some(x=>has(x.edge,"radiation"))||
        !rays.some(x=>v(x.id).role==="in"&&has(x.edge,"fermion"))) continue;
    const next=rays.find(x=>internal(x.id)&&has(x.edge,"fermion")&&!has(x.edge,"radiation"));
    if (!next) continue;
    const at=around(next.id);
    if (at.length===3&&at.some(x=>v(x.id).role==="in"&&has(x.edge,"fermion"))&&
        at.some(x=>internal(x.id)&&!has(x.edge,"fermion"))) {
      radiativeMakers.add(next.id);
      for (const x of rays) if (has(x.edge,"fermion")) irradiated.add(x.edge.id);
      for (const x of at) if (internal(x.id)&&!has(x.edge,"fermion")) level.add(x.edge.id);
    }
  }
  const stationary=new Set<string>();
  for (const k of s.ordered) if (internal(k)) {
    const ps=parents(k),cs=children(k);
    const carries=ps.length===1&&internal(ps[0].id)&&stationary.has(ps[0].id)&&
      (cs.length===1&&around(k).length===2||cs.length===2&&cs.some(x=>internal(x.id)&&has(x.edge,"fermion")&&
        x.edge.appearance&&x.edge.appearance===ps[0].edge.appearance)&&cs.some(x=>outside(x.id)&&!has(x.edge,"fermion")));
    if (carries||radiativeMakers.has(k)||cs.length===1&&ps.filter(x=>outside(x.id)).length===beamCount.get(k)) stationary.add(k);
  }
  const resonanceAt=new Set<string>(),movingAt=new Set<string>();
  for (const id of [...s.ordered].reverse()) {
    if (outside(id)) continue;
    const ps=parents(id),cs=children(id);
    if (ps.length===1&&internal(ps[0].id)) {
      const maker=ps[0].id,inputs=parents(maker);
      if (radiativeMakers.has(maker)||children(maker).length===1&&inputs.length===beamCount.get(id)&&
          inputs.every(x=>v(x.id).role==="in")) resonanceAt.add(id);
      else if (cs.length>=2) movingAt.add(id);
    }
    if (ps.length===1&&heavyAt(ps[0])) {
      const next=cs.filter(heavyAt);
      if (next.length===1) heavyAhead.set(id,1+(heavyAhead.get(next[0].id)??0));
    }
    if (cs.length>=2) {
      const max=Math.max(...cs.map(x=>s.height.get(x.id)!));
      const longest=cs.filter(x=>s.height.get(x.id)===max);
      if (max>0&&longest.length===1) deeper.add(longest[0].id);
    }
  }
  for (const e of p.edges) {
    const {from:a,to:b}=e;
    const [early,late]=rank(a)<rank(b) || (rank(a)===rank(b) && a<b) ? [a,b] : [b,a];
    const leg=outside(a)||outside(b),self=a===b,excluded=e.participation==="excluded",guide=e.participation==="guide";
    const active=!excluded && !self,visible=active && !guide;
    const beam=visible && v(early).role==="in",hub=has(v(early),"hub")||has(v(late),"hub");
    const field=visible && (has(v(a),"field")||has(v(b),"field"));
    const root=has(v(a),"field") ? b : a,end=root===a?b:a;
    const produced=visible && internal(early) && rank(early)===1 && parents(early).length>1 && children(early).length===1;
    const loop=loopEdges.has(e.id),spine=spineEdges.has(e.id);
    const timed=active&&!field&&rank(early)<rank(late)&&(!loop||runOf.has(a)&&runOf.get(a)===runOf.get(b)&&!curved.has(e.id));
    const wideDecay=!has(e,"heavy")&&internal(early)&&around(early).filter(heavyAt).length>=2;
    const cap=leg&&[a,b].some(k=>membership.get(k)?.some(id=>sourcesOfCap.has(id)));
    const intoHub=beam&&hub&&(!has(e,"fermion")||!e.appearance);
    const polygon=corners.has(a)||corners.has(b);
    const between=ahead.has(a)&&ahead.has(b)&&!has(e,"heavy");
    const before=parents(early);
    const products=children(early);
    // This is a geometric role only. A missing spin or virtuality is
    // never written back as a particle property or a physics finding.
    const intermediate=!leg&&!has(e,"heavy")&&!has(e,"fermion");
    const cascadeProduct=!leg&&!has(e,"heavy")&&has(e,"fermion")&&has(e,"massive")&&
      before.some(heavyAt)&&products.some(heavyAt);
    const parent=before[0]?.edge;
    const givenOff=!grouped&&!onLoop.has(early)&&outside(late)&&has(e,"fermion")&&!has(e,"heavy")&&
      before.length===1&&internal(before[0].id)&&has(parent,"fermion")&&has(parent,"massive")&&!has(parent,"heavy")&&
      (!parent.uid||parent.uid!==e.uid)&&products.length===2&&products.some(x=>internal(x.id)&&!heavyAt(x)&&
        !has(x.edge,"fermion")&&(!has(x.edge,"virtual")||has(parent,"virtual")));
    if (givenOff) emittedLegs.add(e.id);
    add("edge",[e.id],{a,b,early,late,root,end},{
      self,excluded,guide,parallel:visible && s.parallel.get(pairKey(a,b))!.length>1,
      elastic:active&&!(grouped&&((outside(a)&&outside(b))||(polygon&&v(late).role==="out"))),field,cap,hub,grouped,atRest:visible&&(level.has(e.id)||outside(a)&&outside(b)),produced,object:visible && has(e,"object"),
      timed,ordered:timed,beamLevel:beam && s.beams.length===1,reversedBeam:beam && early!==a,
    },{
      leg:+leg,flexibleLeg:+(leg&&!intoHub),depth:stages.get(e.id)??s.depth.get(early)!,
      stretch:e.stretch??1,rim:[a,b].reduce((n,k)=>n+(v(k).radius??Math.max(0,(v(k).mark??0)-(intoHub?p.pitch*11/52:0))),0)/p.pitch,products:products.length,
      intoLoop:+(leg&&polygon),intoHub:+intoHub,between:+between,intoRun:+(!leg&&!between&&(runs.has(a)||runs.has(b))),
      heavyInternal:+(!leg && has(e,"heavy")),virtual:+has(e,"virtual"),light:+has(e,"light"),wide:+(!!e.halfWidth||has(e,"wide")),
      deeper:+deeper.has(late),intermediate:+intermediate,
      cascadeProduct:+cascadeProduct,shower:+showerAt(early),
      split:+(!self&&(split(a)||split(b)||irradiated.has(e.id))),emitted:+(intermediate&&movingAt.has(early)),
      givenOff:+givenOff,freeLeg:+(givenOff&&movingAt.has(early)),beamHub:+(rank(early)===0&&has(v(late),"hub")),
      wideDecay:+(wideDecay&&!has(e,"fermion")),fermionDecay:+(wideDecay&&has(e,"fermion")),
      heavyAhead:heavyAhead.get(late)??0,
    });
  }
  function natural(a:string,b:string) {
    const x=/(\d+)$/.exec(a),y=/(\d+)$/.exec(b);
    return x&&y&&a.slice(0,x.index)===b.slice(0,y.index)?Number(x[1])-Number(y[1]):a<b?-1:Number(a>b);
  }
  function branches(root:string,left:Step,right:Step,axis:string[]) {
    const across=axis.length===2&&axis[0]===root;
    if (left.id===right.id||s.shape.get(left.id)!==s.shape.get(right.id)||internal(left.id)!==internal(right.id)) return;
    if (!internal(left.id)&&(!across||!left.edge.appearance||left.edge.appearance!==right.edge.appearance||
        axis.some(k=>children(k).filter(x=>outside(x.id)).length!==1))) return;
    const queue=[[left.id,right.id]];
    const used=new Set<string>();
    const sorted=(id:string,sign:number)=>[...children(id)].sort((a,b)=>
      s.shape.get(a.id)!-s.shape.get(b.id)! || sign*((v(a.id).order??Infinity)-(v(b.id).order??Infinity)) ||
      natural(a.id,b.id));
    for (const [a,b] of queue) {
      s.spend();
      if (used.has(a)||used.has(b)||a===b) return;
      used.add(a);used.add(b);
      const l=sorted(a,1),r=sorted(b,-1);
      l.forEach((x,i)=>queue.push([x.id,r[i].id]));
    }
    const twins=!across&&!!left.edge.appearance&&left.edge.appearance===right.edge.appearance;
    for (const [i,[a,b]] of queue.entries()) add("branchPair",[root,left.edge.id,right.edge.id,a,b],{left:a,right:b,axis},
      {mirrored:true,complete:i===0,listed:i===0 && queue.some(row=>row.some(k=>v(k).order!==undefined)),hub:has(v(root),"hub")},{strong:+(i===0||twins)});
  }
  const exchange=new Set(spines.flatMap(path=>path.points));
  const body=ids.filter(k=>internal(k)&&!s.passive.has(k));
  const scattered=new Set<string>();
  const cascade=p.edges.some(e=>has(e,"heavy"));
  const selfEnds=new Map<string,Step[]>();
  for (const edge of s.visible) if (edge.from===edge.to) {
    const end={edge,id:edge.from};
    if (!selfEnds.has(edge.from)) selfEnds.set(edge.from,[]);
    selfEnds.get(edge.from)!.push(end,end);
  }
  for (const root of ids) {
    const vertex=v(root),pt=xy.get(root)!,ps=parents(root),cs=children(root);
    add("vertex",[root],{vertex:root},{fixed:vertex.fixed,internal:internal(root),incoming:vertex.role==="in",outgoing:vertex.role==="out"});
    const resonance=resonanceAt.has(root),moving=movingAt.has(root);
    const parentAtRest=ps.length===1&&stationary.has(ps[0].id);
    const incident=[...around(root),...selfEnds.get(root)??[]];
    const heavy=incident.filter(heavyAt).length;
    const boosted=moving&&(heavy<2||incident.some(x=>!heavyAt(x)&&has(x.edge,"fermion")))||
      ps.length===1&&heavyAt(ps[0])&&cs.length>=2&&!cs.some(heavyAt);
    const radial=!(onLoop.has(root)&&cycles.some(c=>c.points.length>1&&c.points.includes(root)))&&!boosted&&!(incident.length===2&&incident.every(x=>outside(x.id)));
    const fs=incident.filter(x=>has(x.edge,"fermion")).sort((a,b)=>rank(a.id)-rank(b.id));
    const enters=fs.length===2&&rank(fs[0].id)<rank(root)&&rank(fs[1].id)===rank(root)&&
      (has(v(fs[1].id),"hub")||radiativeMakers.has(fs[1].id))&&!corners.has(root);
    const passing=ps.length===1&&fs.length===2&&rank(fs[0].id)<rank(root)&&
      (rank(fs[1].id)>rank(root)||enters)&&!parentAtRest;
    const hub=has(vertex,"hub");
    if (!corners.has(root)&&internal(root)&&!hub&&incident.length===2&&!incident.every(x=>outside(x.id)))
      geometry("continuation",[incident[0].id,root,incident[1].id],{factor:5});
    const dashed=incident.filter(x=>has(x.edge,"dashed")&&internal(x.id));
    if (dashed.length===2&&incident.length===3&&!corners.has(root)&&
        (rank(dashed[0].id)-rank(root))*(rank(dashed[1].id)-rank(root))<0)
      geometry("continuation",[dashed[0].id,root,dashed[1].id],{factor:.5});
    if (passing) {
      const [inlet,outlet]=fs,triple=[inlet.id,root,outlet.id];
      const both=fs.every(x=>outside(x.id));
      if (enters||hub&&both) geometry("continuation",triple,{factor:1});
      if (both&&spines.some(x=>x.points[0]===root||x.points[x.points.length-1]===root)) geometry("deflection",triple);
      if (internal(inlet.id)&&outside(outlet.id)&&!membership.get(outlet.id)?.some(k=>sourcesOfCap.has(k))&&
          cs.some(x=>!has(x.edge,"fermion"))&&(!inlet.edge.appearance||inlet.edge.appearance===outlet.edge.appearance))
        geometry("continuation",triple,{factor:.5});
    }
    if (passing&&outside(ps[0].id)) scattered.add(ps[0].id);
    // Bind the full fan once. The solver sorts its rays at the current
    // coordinates, including both half-edges of a self-loop.
    const plain=cs.filter(x=>outside(x.id)&&has(x.edge,"fermion"));
    const groupedEnds=cs.filter(x=>outside(x.id)&&(hub||has(x.edge,"fermion")));
    let pair:typeof groupedEnds|undefined;
    if (incident.length>=4&&incident.some(x=>internal(x.id))) for (const [a,b] of pairs(groupedEnds)) {
      s.spend();
      if (a.edge.appearance!==b.edge.appearance&&a.edge.pairKey&&a.edge.pairKey===b.edge.pairKey||
          a.edge.uid&&b.edge.uid&&a.edge.uid!==b.edge.uid&&antiparticles?.get(a.edge.uid)===b.edge.uid) {
        pair=[a,b];break;
      }
    }
    const cluster=plain.length>=3&&plain.filter(x=>x.edge.appearance).length<=1?plain:pair;
    if (cluster) geometry("bundle",[root],{},cluster.map(x=>x.id));
    const fan=incident.filter(x=>!curved.has(x.edge.id));
    if (fan.length>=2) {
      const fanIds=[root,...fan.map(x=>x.edge.id)],slots={root,rays:fan.map(x=>x.id)};
      add("fan",fanIds,slots,{radial:radial&&!cluster,incident:true},{passing:+passing,idealGap:360/fan.length,wideCount:0});
      if (radial&&cluster) add("fan",fanIds,{...slots,cluster:cluster.map(x=>x.id)},{radial:true},
        {passing:1,idealGap:360/(fan.length-cluster.length+1),wideCount:0});
    }
    const angle=(k:string)=>atan2(xy.get(k)!.y-pt.y,xy.get(k)!.x-pt.x);
    const rays=around(root).filter(x=>!curved.has(x.edge.id)).sort((a,b)=>angle(a.id)-angle(b.id) || (a.edge.id<b.edge.id?-1:1));
    if (rays.length>=2) for (const [i,l] of rays.entries()) {
      const r=rays[(i+1)%rays.length];
      s.spend();
      if (l.id===r.id) continue;
      const heavyParent=ps.some(heavyAt);
      const cascade=heavyParent&&cs.some(heavyAt)&&cs.some(x=>!heavyAt(x)&&internal(x.id)&&
        has(x.edge,"fermion")&&has(x.edge,"massive"));
      const opening=cs.length===2&&cs.every(c=>c.id===l.id||c.id===r.id)&&
        (cascade||!heavyParent&&rays.length===3&&!membership.has(l.id)&&!membership.has(r.id));
      add("neighbours",[root,l.edge.id,r.edge.id],{left:l.id,root,right:r.id},{radial,incident:rays.length>2||i===0,opening},{
        passing:+passing,cascade:+(ps.length===1&&has(ps[0].edge,"heavy")),idealGap:360/rays.length,
        wideCount:[l,r].filter(x=>x.edge.halfWidth||has(x.edge,"wide")).length,openingScale:resonance?1.75:internal(l.id)&&internal(r.id)?1.5:1,
      });
    }
    for (const a of ps) for (const b of cs) {
      const rail=railIds.has(a.id)&&railIds.has(root)&&railIds.has(b.id);
      add("chain",[a.edge.id,root,b.edge.id],{start:a.id,pivot:root,end:b.id},{
        rail,railLevel:rail,intoHub:has(v(b.id),"hub"),annihilation:ps.length>1,arc:onLoop.has(root),
        carrier:has(a.edge,"heavy") && has(b.edge,"heavy"),
      },{remaining:Math.max(1,s.height.get(root)!)});
      for (const t of around(root)) if (has(v(t.id),"target") && t!==a && t!==b)
        add("scatter",[a.id,root,b.id,t.id],{before:a.id,vertex:root,after:b.id,target:t.id},{target:true});
    }
    const parent=ps.length===1?ps[0]:undefined;
    const later=cs.map(c=>c.id).sort(listed);
    for (let i=1;i<later.length;i++) {
      const a=later[i-1],b=later[i];
      if (a!==b) add("pair",[a,b],{a,b},{preferred:true});
    }
    const shower=showerAt(root);
    if (parent&&cs.length>=2) {
      const childrenIds=cs.map(x=>x.id),source=parent.id;
      const align=(kind:string,factor:number)=>geometry(kind,[root,source],{factor},childrenIds);
      if (outside(source)&&s.beams.length===1&&!onLoop.has(root)) align("horizontal",4);
      if (internal(source)) {
        if (!onLoop.has(root)) align("planar",4);
        if (parentAtRest&&cs.length===2) align(grouped?"flexible":"axial",4);
        if (!parentAtRest&&!heavy&&cs.every(x=>outside(x.id))) {
          if (cascade) align("flexible",1);
          else if (!has(parent.edge,"fermion")&&!grouped&&!corners.has(root)&&!corners.has(source)) align("axial",1);
          else align("horizontal",1);
        }
      }
      if (heavyAt(parent)&&!cs.some(heavyAt)) {
        align("terminal",1);
        for (const end of childrenIds) geometry("cone",[source,root,end]);
      }
      if (shower) {
        geometry("shower",[source,root],{count:cs.length,outer:0},childrenIds);
        for (const id of childrenIds) if (children(id).length>=2)
          geometry("shower",[root,id],{count:children(id).length,outer:1},children(id).map(x=>x.id));
      }
    }
    const finalLegs=cs.filter(x=>outside(x.id)).sort((a,b)=>listed(a.id,b.id));
    const adjacent=new Set(finalLegs.slice(1).map((step,i)=>pairKey(finalLegs[i].id,step.id)));
    for (const [l,r] of pairs(cs)) {
      s.spend();
      if (l.id===r.id) continue;
      const [leaf,carrier]=outside(r.id) && internal(l.id)?[r,l]:[l,r];
      const twin=l.edge.appearance?l.edge.appearance===r.edge.appearance:!!l.edge.uid&&l.edge.uid===r.edge.uid;
      const lone=ps.length===1&&outside(ps[0].id)&&s.beams.length===1&&!onLoop.has(root);
      const binary=cs.length===2,axis=parent?[parent.id,root]:[root];
      const slots:Slots={root,left:l.id,right:r.id,leaf:leaf.id,carrier:carrier.id,middle:[l.id,r.id],
        inner:carrier.id,outer:leaf.id,end:l.id,axis,ray:[root,l.id]};
      if (lone) slots.axis=[root];
      const records:Record<string,string>={leaf:leaf.edge.id,carrier:carrier.edge.id,left:l.edge.id,right:r.edge.id};
      if (parent) {slots.parent=parent.id; records.parent=parent.edge.id;}
      const emission=outside(leaf.id)&&internal(carrier.id);
      const deep=cs.length===2&&cs.some(x=>internal(x.id)&&children(x.id).some(y=>internal(y.id)));
      const priority=(x:Step)=>internal(x.id)&&(exchange.has(root)||exchange.has(x.id))?-1:
        has(x.edge,"fermion")?2:deep&&outside(x.id)?heavyAt(x)?1.5:1.8:heavyAt(x)?0:1;
      const diff=priority(l)-priority(r);
      if (diff) {
        slots.inner=diff>0?r.id:l.id; slots.outer=diff>0?l.id:r.id;
        slots.origin=s.beams.length===1?[around(s.beams[0])[0].id]:body;
      }
      add("fork",[root,l.edge.id,r.edge.id],slots,{
        binary,distinct:true,grouped,loop:onLoop.has(root),rail:railIds.has(root),shower,
        forward:parent&&binary&&(lone||resonance||moving&&outside(l.id)&&outside(r.id)&&!heavy),
        matching:parent&&binary&&internal(parent.id)&&!has(parent.edge,"fermion")&&
          !cascade&&!grouped&&!onLoop.has(root)&&(internal(l.id)||internal(r.id)),
        comparable:internal(root)&&adjacent.has(pairKey(l.id,r.id)),
        emitted:parent&&emission&&emittedLegs.has(leaf.edge.id),ranked:internal(root)&&diff!==0,internalParent:parent && internal(parent.id),
        massiveParent:has(parent?.edge,"massive"),heavyParent:has(parent?.edge,"heavy"),
        heavyLeaf:has(leaf.edge,"heavy"),heavyCarrier:has(carrier.edge,"heavy"),externalLeaf:outside(leaf.id),
        internalCarrier:internal(carrier.id),realToVirtual:!has(parent?.edge,"virtual") && has(carrier.edge,"virtual"),
      },{twins:+twin,outer:+emission,lone:+(s.beams.length===1),resonance:+resonance},records);
      if (!shower) branches(root,l,r,axis);
      const conjugate=antiparticles && l.edge.uid && r.edge.uid ?
        l.edge.uid!==r.edge.uid && antiparticles.get(l.edge.uid)===r.edge.uid :
        has(l.edge,"conjugate") && has(r.edge,"conjugate") &&
        ((has(l.edge,"particle") && has(r.edge,"antiparticle")) || (has(r.edge,"particle") && has(l.edge,"antiparticle")));

      add("pair",[root,l.edge.id,r.edge.id],{a:l.id,b:r.id,root,middle:[l.id,r.id],centre:root,
        member:l.id,pair:[l.id,r.id],inside:l.id,outside:r.id,normal:[l.id,r.id],...(parent?{from:parent.id}:{})},
        {conjugate,siblings:parent&&outside(l.id)&&outside(r.id)},{population:cs.length});
    }
  }
  if (spines.length) bindSpines();
  function bindSpines() {
    const upright=new Set<string>();
    for (const {points,edges} of spines) {
      const ends=[points[0],points[points.length-1]];
      const middle=points.slice(1,-1);
      const products=(id:string)=>children(id).filter(x=>!points.includes(x.id));
      const emitting=middle.filter(k=>ahead.has(k)||!has(v(k),"hub")&&products(k).length);
      if (emitting.length>=2&&!emitting.some(k=>around(k).some(heavyAt))) for (const [i,id] of emitting.entries()) {
        const child=products(id)[0];
        if (child) geometry("spread",[id,child.id,emitting[0],emitting[emitting.length-1]],{position:2*i/(emitting.length-1)-1});
      }
      for (const [i,k] of middle.entries()) if (!ahead.has(k)) {
        const a=points[i],b=points[i+2];
        const through=[a,b].every(j=>around(k).some(x=>x.id===j&&has(x.edge,"fermion")));
        geometry("continuation",[a,k,b],{factor:through?2:.5});
      }
      for (const [i,e] of edges.entries()) {
        const a=points[i],b=points[i+1],products=children(a).filter(x=>!edges.includes(x.edge.id));
        const fan=ahead.has(a);
        const next=ahead.has(b);
        if (upright.has(e)) continue;
        upright.add(e);
        add("spine",[e],{a,b,root:a,end:b,ray:ends},{exchange:true,grouped,loop:onLoop.has(a),heavy:has(links.get(e),"heavy")},{fan:+(fan!==next),lean:(Number(next)-Number(fan))*sin(15*Math.PI/180)});
        if (fan) for (const o of products) add("spine",[e,o.edge.id],{a,b:o.id,root:a,end:o.id,ray:ends},
          {fan:true,soleProduct:products.length===1,grouped},{fan:1});
      }
      for (const a of children(ends[0])) for (const b of children(ends[1])) branches(ends[0],a,b,ends);
      if (!points.some(k=>onLoop.has(k)||has(v(k),"hub"))) for (const [i,k] of ends.entries()) {
        const incoming=parents(k).filter(o=>!points.includes(o.id));
        const outgoing=children(k).filter(o=>!points.includes(o.id));
        if (incoming.length!==1||outgoing.length!==1) continue;
        // Both rays point out from this interaction, away from the opposite beam.
        for (const o of [...incoming,...outgoing])
          add("scatter",[k,o.id],{from:k,to:o.id,normal:[k,ends[1-i]]},{beam:true});
      }
    }
  }
  if (cycles.length) bindCycles();
  function bindCycles() {
    for (const {points,edges} of cycles) {
      const n=points.length;
      if (n<2) continue;
      const f=edges.map(e=>has(links.get(e),"fermion"));
      const start=starts.get(edges)??-1,arc=start>=0;
      const ring=arc ? [...points.slice(start),...points.slice(0,start),points[start]] : [];
      const split=f.filter(Boolean).length;
      const run=ring.slice(0,split+1),path=ring.slice(split);
      if (arc && (rank(run[0])>rank(run[split]) || (rank(run[0])===rank(run[split]) && run[0]>run[split]))) {
        run.reverse(); path.reverse();
      }
      if (arc) {
        for (const id of run) {
          const ends=around(id).filter(x=>has(x.edge,"fermion"));
          if (ends.length===2) geometry("arcLine",[ends[0].id,id,ends[1].id]);
        }
        const a=run[0],b=run[split];
        geometry("arcAxis",[a,b]);
        if (path.length>2) geometry("semicircle",[path[0],path[path.length-1]],{},path.slice(1,-1));
        else {
          const line=links.get(edges.find(e=>curved.has(e))!)!;
          const rail=rails.find(x=>x.path.includes(a)&&x.path.includes(b)&&x.others.length);
          const rest=ids.filter(k=>!points.includes(k)&&!s.passive.has(k));
          const facts={position:line.bend===undefined?0:(line.bend<0?-1:1)*(line.from===a?1:-1),reach:(line.labelRadius??0)/p.pitch};
          for (const id of rest) geometry("apex",[a,b],facts,[id],rail?.others??rest);
          for (const e of s.visible) if (!edges.includes(e.id)) geometry("apex",[a,b],facts,[e.from,e.to],rail?.others??rest);
        }
      } else if (n>=3) geometry(n===4?"rightAngles":"polygon",[],{},points);
      if (n===2&&arc) add("cycle",[edges.find(e=>curved.has(e))!],{path,run},{arc});
      if (n<3) continue;
      for (const [i,root] of points.entries()) {
        const left=points[(i+n-1)%n],right=points[(i+1)%n];
        const exits=children(root).filter(o=>!points.includes(o.id));
        add("cycle",[edges[i],root],{a:root,b:right,left,root,right,centre:points,member:root,ray:[root,right],
          ...(arc?{run,path}:{})},
          {arc,polygon:!arc,grouped,fedTriangle:n===3 && s.beams.length===2 && i===0},
          {box:+(n===4),corner:180-360/n});
        // A shared arc is not an exit. A crossed pair of ordered legs
        // cannot both stay horizontal without collapsing the cycle.
        if (exits.length!==1||onLoop.has(exits[0].id)&&cycles.some(c=>c.points.includes(root)&&c.points.includes(exits[0].id))) continue;
        const end=exits[0].id;
        const crossed=v(end).order!==undefined&&points.some(other=>other!==root&&children(other).some(({id})=>
          !points.includes(id)&&v(id).role===v(end).role&&v(id).order!==undefined&&
          (xy.get(root)!.y-xy.get(other)!.y)*(xy.get(end)!.y-xy.get(id)!.y)<0));
        if (!crossed) add("cycle",[root,exits[0].id],{a:root,b:exits[0].id},{singleExit:true,grouped});
      }
    }
  }
  for (const g of p.groups) {
    const members=g.members, twoCap=members.length===2 && has(g,"cap");
    const incoming=members.every(id=>v(id).role==="in"),outgoing=members.every(id=>v(id).role==="out");
    for (let i=1;i<members.length;i++) {
      const a=members[i-1],b=members[i];
      add("group",[g.id,a,b],{a,b,members,normal:[a,b]},{incoming,outgoing,twoCap,column:true,adjacent:true});
    }
  }
  for (const [a,b] of pairs(p.groups)) {
    if (v(a.members[0]).role===v(b.members[0]).role)
      add("group",[a.id,b.id],{a:a.members[a.members.length-1],b:b.members[0]},{separate:true});
  }
  // Only legs with a common decay ancestor share a final plane. Scattering
  // spectators and two-leg caps are not daughters in this relation.
  const caps=new Set(p.groups.filter(g=>g.members.length===2&&has(g,"cap")).flatMap(g=>g.members));
  const ancestors=new Map<string,Set<string>>();
  for (const id of s.ordered) {
    const set=new Set<string>();
    for (const parent of parents(id)) {
      if (internal(parent.id)&&parents(parent.id).length===1) set.add(parent.id);
      for (const ancestor of ancestors.get(parent.id)??[]) set.add(ancestor);
    }
    ancestors.set(id,set);
  }
  const spinePoints=new Set(spines.flatMap(c=>c.points));
  for (const role of ["in","out"] as const) {
    const legs=ids.filter(k=>v(k).role===role).sort(listed);
    for (const [a,b] of pairs(legs)) {
      const x=around(a)[0]?.id,y=around(b)[0]?.id;
      const separate=x&&y&&x!==y&&(role==="in"||!caps.has(a)&&!caps.has(b));
      const common=separate&&[...ancestors.get(a)!].some(k=>ancestors.get(b)!.has(k));
      const single=(id:string)=>around(id).filter(o=>v(o.id).role==="out").length===1;
      const exchange=role==="out"&&separate&&around(x).some(o=>o.id===y)&&single(x)&&single(y)&&
        (spinePoints.has(x)&&spinePoints.has(y)||cycles.some(c=>c.points.includes(x)&&c.points.includes(y)));
      const entries:Slots=role==="in"&&legs.length===2&&separate?{inside:x,outside:y}:{};
      add("pair",[a,b],{a,b,axis:[a,b],...entries},
        {exchange,incoming:role==="in",outgoing:role==="out"&&separate,commonDecay:role==="out"&&common,
          listed:v(a).order!==undefined && v(b).order!==undefined},
        {population:legs.length,scattered:+(scattered.has(a)||scattered.has(b))});
    }
  }
  if (grouped) bindGroups();
  function bindGroups() {
    const from=(id:string)=>around(id)[0]?.id;
    const paired=new Set(s.nests.flatMap(x=>x.ends));
    for (const {root,ends,partners} of s.nests) {
      const lines=around(root).filter(x=>ends.includes(x.id));
      const curved=lines.some(x=>x.edge.bend);
      const edges=[...lines,...partners.map(x=>around(x.leg)[0])].map(x=>x.edge.id);
      add("pair",[root,...new Set(edges)],{root,centre:root,a:ends[0],b:ends[1],pair:ends,middle:ends},{nested:true,curved});
      geometry("leftArc",[root,...ends]);
      const legs=partners.map(x=>x.leg),starts=partners.map(x=>x.start).filter(internal);
      for (const id of starts) {
        geometry("outerArc",[id,...ends],{},legs);
        geometry("behind",[id,...ends]);
      }
      if (starts.length) geometry("combined",ends,{},starts);
      for (const x of partners) geometry("separation",[x.leg,...ends]);
    }
    const outgoing=p.groups.filter(g=>v(g.members[0]).role==="out");
    const room=new Map<string,number>();
    for (const {path,start,others,group} of rails) for (let i=1;i<path.length-1;i++) {
      const id=path[i],a=path[i-1],b=path[i+1];
      geometry("railSpan",[a,id,b]);
      for (const x of around(id)) if (x.id!==a&&x.id!==b&&!railIds.has(x.id)&&others.length) {
        const seen=new Set([id,x.id]);
        for (const k of seen) if (k!==id) for (const y of around(k)) {s.spend();seen.add(y.id);}
        seen.delete(id);
        const toward=!path.some(k=>seen.has(k))&&outgoing.some(g=>g.members.some(k=>seen.has(k))&&
          g.members.some(k=>!seen.has(k)&&k!==path[path.length-1]));
        if (toward) room.set(group,Math.max(room.get(group)??0,1+outgoing.flatMap(g=>g.members).filter(k=>seen.has(k)).length));
        geometry("away",[id,x.id,start],{factor:toward?-1:1},others);
      }
    }
    const groups=[...p.groups].sort((a,b)=>+outgoing.includes(a)-+outgoing.includes(b)||listed(a.members[0],b.members[0]));
    for (const [i,g] of groups.entries()) {
      const m=g.members,a=m[0],cap=m.length===2&&has(g,"cap"),out=outgoing.includes(g);
      const column=p.groups.filter(h=>outgoing.includes(h)===out);
      if (column[0]!==g) geometry("column",[column[0].members[0],a]);
      if (cap) {
        if (from(a)&&from(m[1])) geometry("capGap",[from(a),a,from(m[1]),m[1]]);
      } else {
        for (const k of m.slice(1)) geometry("column",[a,k]);
        const arc=rails.some(x=>x.path.some(k=>m.includes(k))&&x.path.some(k=>runOf.has(k)));
        geometry("pitch",[],{factor:room.get(g.id)??(arc?2.2:has(g,"ellipse")?1:1.6),outer:+room.has(g.id)},m);
      }
      if (from(a)&&internal(from(a))&&m.every(k=>from(k)===from(a))) geometry("centred",[from(a)],{},m);
      for (const k of m) for (const j of m) {
        s.spend();
        if (!from(k)||!from(j)||from(k)===from(j)||paired.has(k)||paired.has(j)||
            [from(k),from(j)].some(x=>outside(x)&&rank(x)>0)) continue;
        geometry("orderedGap",[k,j,from(k),from(j)]);
      }
      const other=ids.filter(k=>!m.includes(k)&&!s.passive.has(k));
      for (const k of other) geometry("envelope",[],{},m,[k]);
      for (const line of s.visible) if (![line.from,line.to].some(k=>m.includes(k)))
        geometry("envelope",[],{},m,[line.from,line.to]);
      for (const h of groups.slice(i+1)) {
        const fed=s.nests.some(x=>x.marked&&x.ends.some(k=>m.includes(k))&&x.ends.some(k=>h.members.includes(k)));
        add("geometry",[g.id,h.id],{members:m,others:h.members,extra:column.flatMap(x=>x.members)},{envelopes:true},{outer:+fed});
      }
      if (out&&column.length>1&&!s.activeComponents.some(c=>c.some(k=>m.includes(k))&&c.some(k=>v(k).role==="in")))
        geometry("detached",[],{},m,column.filter(x=>x!==g).flatMap(x=>x.members));
    }
    if (outgoing.length) for (const id of ids) if (v(id).role==="out"&&!membership.has(id)&&around(id).length===1)
      geometry("column",[outgoing[0].members[0],id]);
  }
  const attached=new Map(ids.filter(k=>outside(k)&&around(k).length===1).map(k=>[k,around(k)[0].id]));
  const straight=s.visible.filter(e=>!curved.has(e.id));
  const obstacles=[...ids.filter(id=>!s.passive.has(id)).map(id=>({id,points:[id]})),...straight.map(e=>({id:e.id,points:[e.from,e.to]})),
  ];
  for (const [a,b] of pairs(obstacles)) {
    s.spend();
    if (a.points.length===1 && b.points.length===1 && s.parallel.has(pairKey(a.id,b.id))) continue;
    if (links.has(b.id)&&(b.points.includes(attached.get(a.id)??"")||
        runOf.has(a.id)&&b.points.every(id=>runOf.get(id)===runOf.get(a.id)))) continue;
    if (!a.points.some(k=>b.points.includes(k))) add("obstaclePair",[a.id,b.id],{a:a.id,b:b.id},
      {independent:true,segments:links.has(a.id)&&links.has(b.id),apex:a.points.some(k=>onLoop.has(k)) || b.points.some(k=>onLoop.has(k))});
  }
  // The label is a distinct obstacle on its owner. Two labels can collide
  // even when their lines have a common endpoint.
  const labelled=straight.filter(e=>e.labelRadius);
  for (const [i,e] of labelled.entries()) {
    for (let j=i+1;j<labelled.length;j++) {
      s.spend();
      const b=labelled[j].id;
      add("obstaclePair",[e.id,b],{a:e.id,b},{independent:true,labelA:true,labelB:true});
    }
    for (const b of obstacles) {
      s.spend();
      if (b.points.includes(e.from)||b.points.includes(e.to)) continue;
      add("obstaclePair",[e.id,b.id],{a:e.id,b:b.id},{independent:true,labelA:true});
    }
  }
  const branchesAt=new Map<string,string>();
  for (const id of s.ordered) {
    const ps=parents(id),k=ps[0]?.id;
    branchesAt.set(id,ps.length===1&&internal(k)&&parents(k).length===1?branchesAt.get(k)!:id);
  }
  const outgoing=ids.filter(id=>outside(id)&&rank(id)>0&&!has(v(id),"field")&&around(id).length===1&&internal(around(id)[0].id));
  for (const [a,b] of pairs(outgoing)) {
    s.spend();
    const x=around(a)[0].id,y=around(b)[0].id;
    if (x===y) continue;
    add("edgePair",[a,b],{a:[x,a],b:[y,b]},{divergent:true},{
      sameBranch:+(branchesAt.get(x)===branchesAt.get(y)),maxDepth:Math.max(s.depth.get(x)!,s.depth.get(y)!),
    });
  }
  const index=new Map<string,Binding[]>();
  for (const b of bindings) {
    if (!index.has(b.relation)) index.set(b.relation,[]);
    index.get(b.relation)!.push(b);
  }
  function select(query:Select, required:string[]=[]) {
    selector(query);
    return (index.get(query.relation)??[]).filter(b=>{
      if (query.all?.some(k=>!b.features.includes(k)) || query.none?.some(k=>b.features.includes(k))) return false;
      if (required.some(k=>!Object.prototype.hasOwnProperty.call(b.slots,k))) return false;
      return (query.where??[]).every(({slot,test})=>{
        const ref=b.records[slot]??b.slots[slot];
        const obj=typeof ref==="string" && objects.get(ref);
        if (!obj) return false;
        if ("tag" in test) return has(obj,test.tag)===test.present;
        if ("uid" in test) return obj.uid===test.uid;
        return obj.properties?.[test.pid]===test.equals;
      });
    });
  }
  return {bindings,select};
}
