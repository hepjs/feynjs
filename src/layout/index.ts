import type { Result,Library,Profile,Problem } from "../../scripts/layout-contracts/schema.ts";
import libSchema from "../../contracts/layout/v1/library.schema.json" with {type:"json"};
import profileSchema from "../../contracts/layout/v1/profile.schema.json" with {type:"json"};
import resultSchema from "../../contracts/layout/v1/result.schema.json" with {type:"json"};
import classicLib from "../../contracts/layout/packs/classic.library.json" with {type:"json"};
import classicProfile from "../../contracts/layout/packs/classic.profile.json" with {type:"json"};
import {validateShape,encode,limits} from "../graphics/document.ts";
import { documentOf,requireValid, SemanticError, type Registry } from "../semantics/registry.ts";
import { prepare,bindProblem } from "../topology/index.ts";
import { evaluate } from "../topology/link.ts";
import { pairs } from "../topology/structure.ts";
import { atan2,cos,sin } from "../geometry/portable-math.ts";
import { compileEnergy, metrics, sub,add,mul,mean,norm,unit,mirror,crossing,cross,dot,sample,type V,type Energy } from "./energy.ts";
import { balance,projector,charge } from "./balance.ts";
import { orderedReflection } from "./order.ts";
import { routes,directional } from "./routes.ts";
export { prepare,compileEnergy,sample,projector,balance };
type Success=Extract<Result,{status:"ok"}>;
type Trace=Result["trace"][number];
type Options={library?:unknown;profile?:unknown;book?:Registry;mode?:"force"|"grid"|"manual"|"gnn"|"voronoi"|"voronoi-particles";predict?:typeof import("./experimental.ts").predict; positions?:Record<string,{x:number;y:number}>};
const rad=Math.PI/180;
function hash(id:string) {
  let h=2166136261;
  for (let i=0;i<id.length;i++) h=Math.imul(h^id.charCodeAt(i),16777619);
  return (h>>>0)/2147483647.5-1;
}
declare const __classicLinked:boolean;
let defaults:{library:Library;profile:Profile}|undefined;
function resources(options:Options) {
  if (options.library===undefined&&options.profile===undefined&&defaults) return defaults;
  if (options.library===undefined&&options.profile===undefined&&typeof __classicLinked!=="undefined"&&__classicLinked)
    return defaults={library:classicLib as Library,profile:classicProfile as Profile};
  const library=documentOf<Library>(options.library??classicLib,"library",libSchema);
  const profile=documentOf<Profile>(options.profile??classicProfile,"profile",profileSchema);
  if (options.library===undefined&&options.profile===undefined) defaults={library,profile};
  return {library,profile};
}
export function solve(input:unknown,options:Options={}):Result {
  const identity={schemaVersion:1 as const,kind:"result" as const,id:"layout",problem:"unknown",profile:"unknown",panel:"unknown",unit:"pt" as const};
  const trace:Trace[]=[];
  try {
    const {library,profile}=resources(options);
    const {snapshot:s,planOf}=bindProblem(input,library,profile,options.book,typeof __classicLinked!=="undefined"&&__classicLinked&&library===classicLib&&profile===classicProfile),p=s.problem;
    Object.assign(identity,{panel:p.panel,problem:p.id,profile:p.profile});
    const {steps,params}=planOf!;
    const budget={...profile.limits},f=profile.faults;
    const geometry=metrics(s),{point,axes}=geometry;
    const ids=s.points.map(v=>v.id),shown=p.edges.filter(e=>e.participation==="visible");
    const pins=new Set(s.points.filter(v=>v.fixed).map(v=>v.id));
    const mode=options.mode??(options.positions?"manual":p.options.grid?"grid":"force");
    requireValid(!options.positions||mode==="manual","Explicit positions require manual mode");
    requireValid(["grid","manual","force","gnn","voronoi","voronoi-particles"].includes(mode),"Unknown layout mode","UNSUPPORTED");
    if (mode==="grid") requireValid(p.options.grid,"Grid required");
    // Manual placement has no inferred layout ties. Force still rejects two incompatible pins.
    const constraints=mode==="manual"?{...profile,hard:[]}:profile;
    const ties=projector(s,library,constraints,true,geometry),levels=projector(s,library,constraints,false,geometry);
    const bends=new Map<string,number>(),why:Success["why"]=[];
    const start=ties.seed.slice();
    if (mode==="gnn"||mode==="voronoi"||mode==="voronoi-particles") {
      requireValid(options.predict,"Load feynjs/experimental first","UNSUPPORTED");
      const predicted=options.predict(s,mode);
      requireValid(predicted.length===start.length && predicted.every(Number.isFinite),"Invalid prediction","NUMERIC_ERROR");
      for (let i=0;i<start.length;i++) if (!ties.locked[i]) start[i]=predicted[i];
      ties.project(start,true);
    }
    let q:Float64Array=start.slice();
    const get=(id:string)=>point(q,id);
    function put(a:Float64Array,id:string,v:V) {
      const i=axes(id);
      if (!ties.locked[i]) a[i]=v[0];
      if (!ties.locked[i+1]) a[i+1]=v[1];
    }
    function output():Success {
      const points=s.points.map(({id},i)=>({id,at:p.vertices[i].fixed??(mode==="manual"||options.positions?
        options.positions?.[id]??p.vertices[i].initial:undefined)??{x:q[2*i]*p.pitch,y:-q[2*i+1]*p.pitch}}));
      const result={...identity,status:"ok" as const,points,trace,routes:routes(p,points,bends),why};
      if (options.predict) return documentOf<Success>(result,"result",resultSchema);
      // All output records originate in this solver or in the validated
      // problem snapshot. Keep schema and byte checks without walking
      // their descriptors a second time. No references escape the solve.
      validateShape(resultSchema,result,"result",identity.id);
      const encoded=JSON.stringify(result);
      requireValid(encode(encoded).length<=limits.documentBytes,"Result size","LIMIT_EXCEEDED");
      return JSON.parse(encoded) as Success;
    }
    if (mode==="manual" || options.positions) {
      for (const id of Object.keys(options.positions??{})) {
        const v=p.vertices.find(x=>x.id===id),at=options.positions![id];
        requireValid(v&&Number.isFinite(at?.x)&&Number.isFinite(at?.y),"Invalid position "+id);
        requireValid(!v.fixed || v.fixed.x===at.x&&v.fixed.y===at.y,"Conflicting pin "+id,"PIN_CONFLICT");
      }
      for (const v of p.vertices) requireValid(v.fixed || options.positions?.[v.id] || v.initial,"Missing position for "+v.id);
      return output();
    }
    if (mode==="gnn" || mode==="voronoi"||mode==="voronoi-particles") return output();
    const terms=compileEnergy(s,library,profile,params,[],geometry);
    const children=new Map(ids.map(id=>[id,[] as string[]]));
    for (const e of shown) {
      const [a,b]=[e.from,e.to].sort((a,b)=>s.points[axes(a)/2].rank-s.points[axes(b)/2].rank);
      if (s.points[axes(a)/2].rank<s.points[axes(b)/2].rank) children.get(a)!.push(b);
    }
    function subtree(root:string) {
      const set=new Set([root]);
      for (const id of set) for (const k of children.get(id)!) set.add(k);
      return set;
    }
    const passive=new Set(s.passive),occupied=ids.filter(id=>!passive.has(id));
    const incoming=p.vertices.filter(v=>v.role==="in").map(v=>v.id);
    const ordered=p.vertices.filter(v=>v.order!==undefined).sort((a,b)=>a.order!-b.order!);
    const forks=s.select({relation:"fork",all:["internalParent","externalLeaf","internalCarrier","massiveParent"]});
    function quality(a:Float64Array,slope=0.15,dead=0.25) {
      let crossings=0,inversions=0,inside=0,faults=0,gap=1e7,boxError=0;
      const pos=(id:string)=>point(a,id);
      for (const [x,y] of pairs(shown)) if (crossing(pos(x.from),pos(x.to),pos(y.from),pos(y.to))) crossings++;
      for (const [x,y] of pairs(ordered)) if (x.role===y.role && pos(x.id)[1]>pos(y.id)[1]+f.order) inversions++;
      for (const [x,y] of pairs(occupied)) {
        const r=norm(sub(pos(x),pos(y)));gap=Math.min(gap,r);
        if (r<f.separation*params.lineLength) faults++;
      }
      for (const e of shown) if (e.from!==e.to) {
        const d=sub(pos(e.to),pos(e.from)),dr=s.points[axes(e.to)/2].rank-s.points[axes(e.from)/2].rank;
        if (norm(d)<f.stub*params.lineLength || (dr && Math.sign(dr)*d[0]<-f.inverseTolerance)) faults++;
      }
      for (const {slots:t} of forks) {
        const root=pos(String(t.root)),h=sub(root,pos(String(t.parent)));
        const dy=Math.abs(h[1])>slope*norm(h)?h[1]:incoming.length?root[1]-mean(incoming.map(pos))[1]:0;
        const side=Math.abs(h[1])>slope*norm(h)||Math.abs(dy)>=dead?Math.sign(dy):0;
        if (side*cross(h,sub(pos(String(t.leaf)),pos(String(t.carrier))))<0) inside++;
      }
      for (const c of s.cycles) if (c.points.length>=3) {
        const pts=c.points.map(pos),n=pts.length,turns:number[]=[],lens:number[]=[];
        for (let i=0;i<n;i++) {
          const u=sub(pts[(i+n-1)%n],pts[i]),v=sub(pts[(i+1)%n],pts[i]);
          turns.push(Math.sign(cross(u,v)));lens.push(norm(u));
          if (n===4) boxError=Math.max(boxError,Math.abs(90-atan2(Math.abs(cross(u,v)),dot(u,v))/rad));
        }
        if (new Set(turns).size>1 || n===4 && (boxError>f.boxDegrees||Math.max(...lens)>Math.min(...lens)*f.boxAspect)) faults++;
      }
      for (const g of p.groups) {
        const gaps=g.members.slice(1).map((id,i)=>norm(sub(pos(id),pos(g.members[i]))));
        if (Math.max(...gaps)-Math.min(...gaps)>f.gapSpread) faults++;
      }
      return {crossings,inversions,inside,faults:faults+crossings+inversions+inside,gap,boxError};
    }
    function run(a:Float64Array,active:Energy=terms,extra?:boolean[],project?:(a:Float64Array)=>void) {
      const first=balance(a,active,profile.solver,budget,levels,extra,project);
      if (!profile.hard.some(id=>library.hard.some(c=>c.lid===id&&c.constraint.op==="tie"&&c.constraint.axis==="x"&&s.select(c.select).length))) return first;
      const last=balance(first.q,active,profile.solver,budget,ties,extra,project);
      last.iterations+=first.iterations;
      return last;
    }
    let base:Float64Array|undefined;
    function pipeline(stop:number,replay=false,seed=start) {
      for (const [index,card] of steps.slice(0,stop).entries()) {
        const {lid,action:op,accept}=card,bindings=s.select(card.select);
        const old=q.slice();
        let attempts=0;
        function record(status:Trace["status"],reason:string,previous:Float64Array,iterations=0,before:Trace["before"]={},after:Trace["after"]={}) {
          requireValid(trace.length<65536,"Trace budget","LIMIT_EXCEEDED");
          trace.push({lid,status,reason,attempt:++attempts,before,after,iterations,
            moved:ids.filter((id,i)=>q[2*i]!==previous[2*i]||q[2*i+1]!==previous[2*i+1])});
        }
        function propose(edit:(trial:Float64Array)=>void,refine?:(trial:Float64Array)=>{q:Float64Array},bestGap?:number) {
          charge(budget,"candidates");
          const prev=q.slice(),trial=q.slice(),n=budget.totalIterations;
          const score=(a:Float64Array)=>op.op==="flip"?quality(a,op.slope,op.deadBand):quality(a);
          const before=score(prev);
          try {
            edit(trial);
            // Axis equalities belong to the solver frame, before the page rotation.
            if (op.op!=="orient") ties.project(trial);
            const next=refine?.(trial)?.q??trial;
            if (op.op!=="orient") ties.project(next);
            const after=score(next);
            const m=(keys:typeof before,a:Float64Array)=>({...keys,...(accept.some(g=>g.metric==="energy")?
              {energy:sample(terms,a,profile.solver.difference,ties.locked,false).value}:{})}) as Record<string,number>;
            const u=m(before,prev),v=m(after,next);
            const changed=next.some((v,i)=>v!==prev[i]);
            const ok=(changed||["snap","orient","extend"].includes(op.op))&&(bestGap===undefined||after.gap>bestGap)&&accept.every(g=>g.test==="increase"?v[g.metric]>u[g.metric]:
              g.test==="decrease"?v[g.metric]<u[g.metric]:v[g.metric]<=u[g.metric]);
            q=ok?next:prev;
            record(ok?"accepted":"rejected",ok?"guards":changed?"metric":"unchanged",prev,n-budget.totalIterations,u,v);
            return ok;
          } catch(e) {
            if (!(e instanceof SemanticError && e.code==="INFEASIBLE")) throw e;
            q=prev;record("rejected","infeasible",prev,n-budget.totalIterations);return false;
          }
        }
        if (!bindings.length) {record("skipped","no-match",old);continue;}
        switch(op.op) {
          case "seed": record("accepted",op.method,old);break;
          case "solve": {
            const active=terms.filter(t=>!op.omit.includes(t.lid));
            if (op.scope==="all") {
              const r=run(q,active);q=r.q;
              if (!replay) base=q.slice();
              record("accepted",r.reason,old,r.iterations,{}, {energy:r.energy});
            } else for (const b of bindings) {
              const members=b.slots.members as string[],rank=s.points[axes(members[0])/2].rank;
              const restricted=active.filter(t=>t.dependencies.every(k=>s.points[k/2].rank<=rank));
              const lock=s.points.flatMap(v=>[v.rank!==rank,v.rank!==rank]);
              propose(()=>{},a=>run(a,restricted,lock));
            }
            break;
          }
          case "restart":
            if (ids.length<=op.maxVertices && quality(q).faults>op.threshold) {
              for (const lift of op.lifts) propose(a=>{
                a.set(seed);ids.forEach((id,i)=>{if (!ties.locked[i*2+1]) a[i*2+1]+=lift*hash(id);});
              },a=>run(a));
              if (op.straighten&&quality(q).crossings&&s.spines.length===1) {
                const path=s.spines[0].points;
                if (path.length>=3&&!s.cycles.length&&!pins.size) propose(a=>{
                  const centre=mean(path.map(get)),sign=get(path[0])[1]>get(path[path.length-1])[1]?-1:1;
                  path.forEach((id,j)=>{
                    const at=add(centre,[0,sign*(j-(path.length-1)/2)*params.lineLength]);
                    const delta=sub(at,get(id));
                    put(a,id,at);
                    for (const e of shown) if (e.from===id||e.to===id) {
                      const k=e.from===id?e.to:e.from;
                      if (!path.includes(k)) put(a,k,add(get(k),delta));
                    }
                  });
                },a=>run(a));
              }
            }
            break;
          case "regularize": {
            const cycles=s.cycles.filter(c=>c.points.length===op.sides && !c.points.some(id=>pins.has(id)) &&
              bindings.some(b=>b.ids.includes(c.edges[0])));
            if (cycles.length && quality(q).boxError>op.thresholdDeg) {
              const regular=(a:Float64Array)=>{
                for (const c of cycles) {
                  const ps=c.points.map(id=>point(a,id)),origin=mean(ps),v=sub(ps[0],origin);
                  const r=ps.reduce((n,x)=>n+norm(sub(x,origin)),0)/ps.length;
                  const sign=Math.sign(cross(v,sub(ps[1],origin)))||1;
                  c.points.forEach((id,i)=>{
                    const t=atan2(v[1],v[0])+sign*2*Math.PI*i/ps.length;
                    put(a,id,add(origin,mul([cos(t),sin(t)],r)));
                  });
                }
              };
              propose(regular,a=>run(a,terms,undefined,regular));
              // A regular polygon can still trap an attached branch inside it.
              // Move only single-attachment components, then relax the square.
              if (quality(q).crossings) for (const c of cycles) propose(a=>{
                const centre=mean(c.points.map(get));
                for (const id of c.points) {
                  const neighbours=shown.flatMap(e=>e.from===id?[e.to]:e.to===id?[e.from]:[]);
                  for (const leg of neighbours.filter(k=>!c.points.includes(k))) {
                    const group=new Set([leg]),touch=new Set<string>();
                    for (const k of group) for (const e of shown) if (e.from===k||e.to===k) {
                      const other=e.from===k?e.to:e.from;
                      if (c.points.includes(other)) touch.add(other);else group.add(other);
                    }
                    if (touch.size!==1||[...group].some(k=>pins.has(k))) continue;
                    const u=unit(sub(get(id),centre)),d=sub(get(leg),get(id));
                    if (dot(u,d)>0) continue;
                    const shift=sub(mul(u,norm(d)),d);
                    for (const k of group) put(a,k,add(get(k),shift));
                  }
                }
              },a=>run(a,terms,undefined,regular));
            }
            break;
          }
          case "flip": {
            const refine=()=>compileEnergy(s,library,profile,params,op.refine.add,geometry).filter(t=>!op.refine.omit.includes(t.lid));
            if (op.goal==="inversions"&&card.select.relation==="layer") {
              const trial=orderedReflection(s,q,ties.locked,f.order,()=>charge(budget,"candidates"));
              if (trial!==q) propose(a=>a.set(trial),a=>run(a,refine()));
              break;
            }
            const extra=refine();
            for (const b of bindings) {
              if (!quality(q,op.slope,op.deadBand)[op.goal]) break;
              const slots=b.slots,root=op.axis==="incoming"?String(slots.root):b.ids[0];
              const l=String(slots.leaf??slots.left),r=String(slots.carrier??slots.right);
              const u=op.axis==="incoming"?sub(get(root),get(String(slots.parent))):sub(mean([get(l),get(r)]),get(root));
              if (!norm(u)) continue;
              propose(a=>{
                for (const k of [l,r]) {
                  const shift=sub(mirror(get(k),get(root),unit(u)),get(k));
                  for (const id of subtree(k)) put(a,id,op.carry==="reflect"?mirror(get(id),get(root),unit(u)):add(get(id),shift));
                }
              },a=>run(a,extra));
            }
            break;
          }
          case "mirror": {
            const matches=s.select({relation:"branchPair",all:["mirrored"]});
            let best=-1;
            for (const kind of op.candidates) {
              const won=propose(a=>{
                for (const b of matches) {
                  const [l,r]=[String(b.slots.left),String(b.slots.right)];
                  const axis=b.slots.axis as string[];
                  const mid=axis.length===2&&axis[0]===b.ids[0]?mean(axis.map(k=>point(old,k)))[1]:point(old,b.ids[0])[1];
                  const x=point(old,l),y=point(old,r);
                  const upper=x[1]<=y[1]?x:y,lower=upper===x?y:x;
                  const chosen=kind==="upper"?upper:kind==="lower"?lower:mean([x,y]);
                  const h=Math.max(evaluate(op.gap,params,{})/2,kind==="average"?Math.abs(x[1]-y[1])/2:Math.abs(chosen[1]-mid));
                  put(a,l,[chosen[0],mid+(upper===x?-h:h)]);put(a,r,[chosen[0],mid+(upper===x?h:-h)]);
                }
              },undefined,best);
              if (won) best=quality(q).gap;
            }
            break;
          }
          case "squarePair": for (const {slots,features} of bindings) propose(a=>{
            const [u,v]=(slots.pair as string[]).map(get),id=String(slots.centre);
            const x=features.includes("curved")?(u[0]+v[0]-Math.abs(u[1]-v[1]))/2:get(id)[0];
            put(a,id,[x,(u[1]+v[1])/2]);
          });break;
          case "alignEnds": {
            const ends=p.vertices.filter(v=>v.role==="out").map(v=>v.id);
            if (!ends.length) break;
            const x=Math.max(...ends.map(id=>get(id)[0]));
            const [stretch,steep,level,gap]=[op.maxStretch,op.steepest,op.level,op.gap].map(e=>evaluate(e,params,{}));
            propose(a=>{
              for (const id of ends) {
                const edge=shown.find(e=>[e.from,e.to].includes(id));
                if (!edge) continue;
                const parent=get(edge.from===id?edge.to:edge.from),d=sub(get(id),parent);
                const angle=Math.abs(atan2(d[1],d[0]))/rad;
                if (angle>steep || x-parent[0]>stretch*norm(d)) continue;
                const y=op.mode==="tree" || angle<level || !d[0]?get(id)[1]:parent[1]+(x-parent[0])*d[1]/d[0];
                if (!ends.some(k=>k!==id && Math.abs(point(a,k)[1]-y)<gap)) put(a,id,[x,y]);
              }
            });break;
          }
          case "permute": {
            if (op.side==="outgoing") {
              const eligible=card.select.relation==="layer"?s.select({relation:"pair",all:["listed","outgoing","exchange"]})
                .filter(b=>bindings.some(layer=>b.ids.every(id=>layer.ids.includes(id)))):bindings;
              for (const {slots} of eligible) {
                const a=String(slots.a),b=String(slots.b);
                if (get(a)[1]<=get(b)[1]||pins.has(a)||pins.has(b)) continue;
                propose(t=>{put(t,a,get(b));put(t,b,get(a));});
              }
            } else if (!replay&&!pins.size && incoming.length===2 && quality(q).crossings) {
              for (const {slots} of bindings) {
                const a=String(slots.a),b=String(slots.b);
                const saved=new Map(bends);
                const won=propose(t=>{
                  const back=q;
                  try {
                    q=start.slice();put(q,a,point(start,b));put(q,b,point(start,a));
                    if (op.replay) pipeline(index,true,q.slice());
                    const va=get(a),vb=get(b);put(q,a,vb);put(q,b,va);
                    t.set(q);
                  } finally {q=back;}
                });
                if (!won) {bends.clear();for (const [id,v] of saved) bends.set(id,v);}
                break;
              }
            }
            break;
          }
          case "separate": {
            // Only try local edits for crowded pairs. All guards and the
            // projection onto hard constraints still apply to each trial.
            if (p.options.grid||replay) break;
            const distance=op.gap*params.lineLength;
            let remaining=op.attempts;
            for (const [a,b] of pairs(occupied)) {
              if (!remaining) break;
              const u=get(a),v=get(b),d=norm(sub(u,v));
              if (d>=distance) continue;
              const sign=u[1]>v[1]?1:-1;
              for (const axis of [1,0]) {
                if (remaining<=0) break;
                remaining--;
                const step=distance/2;
                const delta:V=axis?[0,sign*step]:[u[0]>v[0]?step:-step,0];
                if (propose(t=>{put(t,a,add(u,delta));put(t,b,sub(v,delta));},
                  t=>({q:norm(sub(point(t,a),point(t,b)))>d?t:q}))) break;
              }
            }
            // For an internal crossing, try swapping its two upstream
            // endpoints. Listed external legs retain their declared order.
            const internal=shown.filter(e=>[e.from,e.to].every(id=>p.vertices[axes(id)/2].role==="internal"));
            function internalHits(t:Float64Array) {
              let hits=0;
              for(const [a,b] of pairs(internal)) if (crossing(point(t,a.from),point(t,a.to),point(t,b.from),point(t,b.to))) hits++;
              return hits;
            }
            for (const [a,b] of pairs(internal)) {
              if (remaining<=0) break;
              if (!crossing(get(a.from),get(a.to),get(b.from),get(b.to))) continue;
              const early=(e:typeof a)=>get(e.from)[0]<get(e.to)[0]?e.from:e.to;
              const x=early(a),y=early(b);
              if (x===y) continue;
              remaining--;
              const before=internalHits(q);
              propose(t=>{
                put(t,x,get(y));put(t,y,get(x));
                ties.project(t,false,ids.flatMap(id=>[id===x||id===y,id===x||id===y]),t);
              },
                t=>({q:internalHits(t)<before?t:q}));
            }
            break;
          }
          case "extend": propose(a=>{
            for (const b of bindings) {
              const from=String(b.slots.early),to=String(b.slots.late);
              put(a,to,add(get(from),mul(sub(get(to),get(from)),op.factor)));
            }
          });break;
          case "orient": {
            const o=p.options.orient;
            if (!o) break;
            const centre=get(o.from),v=sub(get(o.to),centre);
            const t=(o.axis==="x"?0:-Math.PI/2)-atan2(v[1],v[0]);
            propose(a=>ids.forEach(id=>{
              const [x,y]=sub(get(id),centre),u=x*cos(t)-y*sin(t),w=y*cos(t)+x*sin(t);
              put(a,id,add(centre,[o.mirror&&o.axis==="y"?-u:u,o.mirror&&o.axis==="x"?-w:w]));
            }));break;
          }
          case "snap": {
            const g=p.options.grid;
            if (g?.kind!==op.grid) break;
            propose(a=>{
              if (g.kind==="engineering") {
                for (let i=0;i<a.length;i++) if (!ties.locked[i]) a[i]=Math.round(a[i]*g.cells)/g.cells;
              } else {
                directional(p,a,params.lineLength);
              }
            });break;
          }
          case "route": {
            if (op.mode==="hidden") for (const b of bindings) {
              const id=String(b.slots.b);
              if (!shown.some(e=>e.from===id||e.to===id)) put(q,id,add(get(String(b.slots.a)),[params.lineLength,0]));
            }
            if (op.mode==="semicircle") for (const b of bindings) {
              const path=b.slots.path as string[],run=b.slots.run as string[];
              const centre=mean([get(path[0]),get(path[path.length-1])]);
              for (let i=1;i<path.length;i++) {
                const e=shown.find(e=>(path.length!==2||!e.tags?.includes("fermion"))&&
                  (e.from===path[i-1]&&e.to===path[i] || e.from===path[i]&&e.to===path[i-1]));
                if (!e||bends.has(e.id)) continue;
                const u=sub(get(e.from),centre),v=sub(get(e.to),centre);
                if (path.length===2) {
                  const rest=occupied.filter(id=>!run.includes(id)).map(get);
                  bends.set(e.id,rest.length&&cross(sub(v,u),sub(mean(rest),centre))<0?-90:90);
                  for (const chord of shown) if (chord!==e&&[e.from,e.to].includes(chord.from)&&
                    [e.from,e.to].includes(chord.to)) bends.set(chord.id,0);
                } else bends.set(e.id,atan2(cross(u,v),dot(u,v))/(2*rad));
              }
            }
            if (op.mode==="circumcircle") for (const b of bindings) {
              const centre=mean((b.slots.middle as string[]).map(get));
              for (const id of b.ids.slice(1)) {
                const e=shown.find(x=>x.id===id);
                if (!e) continue;
                const u=sub(get(e.from),centre),v=sub(get(e.to),centre);
                if (norm(u)&&norm(v)) bends.set(id,atan2(cross(u,v),dot(u,v))/(2*rad));
              }
            }
            record("accepted",op.mode,old);break;
          }
        }
        if (!attempts) record("skipped","not-applicable",old);
      }
    }
    pipeline(steps.length);
    if (p.options.why && base) {
      const ref=base;
      for (const family of new Set(library.energy.filter(c=>profile.energy.includes(c.lid)&&c.family!=="order").map(c=>c.family))) {
        const active=compileEnergy(s,library,profile,{...params,...profile.diagnostics.neutral[family]}).filter(t=>t.family!==family);
        const other=run(start,active).q;
        for (const e of shown) {
          const delta=(a:Float64Array)=>sub(point(a,e.to),point(a,e.from));
          const shift=norm(sub(delta(other),delta(ref)))/params.lineLength;
          if (shift>profile.diagnostics.minShift) why.push({edge:e.id,family,shift});
        }
      }
      why.sort((a,b)=>b.shift-a.shift);
      const top=shown.flatMap(e=>why.filter(x=>x.edge===e.id).slice(0,profile.diagnostics.limit));
      why.splice(0,why.length,...top);
    }
    return output();
  } catch(e) {
    const code=e instanceof SemanticError?e.code:"INVALID_INPUT";
    const failure:Extract<Result,{status:"error"}>={...identity,status:"error",trace:[],
      code:code==="LIMIT_EXCEEDED"||code==="PIN_CONFLICT"||code==="UNSUPPORTED"||code==="INFEASIBLE"||code==="NUMERIC_ERROR"?code:"INVALID_INPUT",
      pointer:"",message:String(e instanceof Error?e.message:e).slice(0,2048)||"Invalid input",
      related:e instanceof SemanticError && Array.isArray(e.details)?e.details:[]};
    return failure;
  }
}
