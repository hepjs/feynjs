import { sin, cos, tan, power } from "../geometry/portable-math.ts";
// Static authoring checks cover the whole library, even unused rules and variants.
import type { Library, Profile, Problem } from "../../scripts/layout-contracts/schema.ts";
import { actions, measurements, parameters, protocol, relations, tags } from "./protocol.ts";
import type { Unit } from "./protocol.ts";

type Term = Library["energy"][number]["terms"][number];
type Expression = Term["weight"];
type Selector = Term["select"];
type Scalar = { type: Unit | "literal"; value?: number };
const own = (obj: object, key: string) => Object.prototype.hasOwnProperty.call(obj,key);
function valid(ok: unknown, message: string): asserts ok {
  if (!ok) throw Error(message);
}
function distinct(names: string[], scope: string) {
  valid(new Set(names).size === names.length, "duplicate or contradictory " + scope);
}

function compatible(a: Scalar, b: Scalar): Scalar["type"] {
  const type = a.type === "literal" ? b.type : a.type;
  for (const v of [a,b]) {
    valid(v.type === type || v.type === "literal", "unit mismatch: " + a.type + " vs " + b.type);
    if (type === "bool" && v.value !== undefined) valid(v.value === 0 || v.value === 1, "invalid condition");
  }
  return type;
}

// The same stack performs numeric evaluation and type checking. A dynamic fact
// has a known type but no value during linking. Constant subtrees still fail fast.
function expression(tokens: Expression, params: Map<string,Scalar>, facts: Map<string,Scalar>, numeric = false) {
  valid(tokens.length <= protocol.limits.expression, "expression limit");
  const stack: Scalar[] = [];
  const pop = () => {
    const item = stack.pop();
    valid(item, "expression underflow");
    return item;
  };
  const push = (type: Scalar["type"], value?: number) => {
    valid(value === undefined ? !numeric : Number.isFinite(value), "non-finite expression");
    stack.push({type, value});
  };
  for (const op of tokens) {
    if (typeof op === "number") { push("literal",op); continue; }
    if (op.startsWith("$") || op.startsWith("@")) {
      const item = (op[0] === "$" ? params : facts).get(op.slice(1));
      valid(item, "unknown scalar " + op);
      push(item.type,item.value);
      continue;
    }
    const b = pop(), y = b.value;
    if (op === "choose") {
      const a = pop(), cond = pop();
      compatible(cond,{type:"bool"});
      push(compatible(a,b),cond.value === undefined ? undefined : cond.value ? a.value : y);
      continue;
    }
    valid(b.type !== "bool","boolean operand");
    if (op === "abs") { push(b.type,y === undefined ? undefined : Math.abs(y)); continue; }
    if (op === "deg" || op === "lu") {
      compatible(b,{type:"scalar"});
      push(numeric ? "literal" : op,y);
      continue;
    }
    if (op === "sinDeg" || op === "cosDeg" || op === "tanDeg") {
      compatible(b,{type:"deg"});
      const f = op === "sinDeg" ? sin : op === "cosDeg" ? cos : tan;
      valid(op !== "tanDeg" || y === undefined || Math.abs(y % 180) !== 90,"undefined tangent");
      push(numeric ? "literal" : "scalar", y === undefined ? undefined : f(y*Math.PI/180));
      continue;
    }
    const a = pop(), x = a.value;
    valid(a.type !== "bool","boolean operand");
    const dimensional = (v: Scalar) => v.type === "lu" || v.type === "deg";
    let type: Scalar["type"], fn: (x:number,y:number) => number;
    switch (op) {
      case "+": case "-": case "min": case "max":
        type = compatible(a,b);
        fn = op === "+" ? (u,v) => u+v : op === "-" ? (u,v) => u-v : op === "min" ? Math.min : Math.max;
        break;
      case "*":
        valid(!dimensional(a) || !dimensional(b),"invalid product units");
        type = dimensional(b) || a.type === "literal" ? b.type : a.type;
        fn = (u,v) => u*v;
        break;
      case "/":
        valid(y !== 0,"non-finite division");
        valid(!dimensional(b) || b.type === a.type,"invalid quotient units");
        type = dimensional(b) ? "scalar" : a.type;
        fn = (u,v) => u/v;
        break;
      case "pow":
        valid(!dimensional(a) && !dimensional(b),"invalid power units");
        valid(x !== 0 || y !== 0, "undefined power");
        type = numeric ? "literal" : "scalar";
        fn = power;
        break;
      default: throw Error("unknown instruction " + op);
    }
    push(numeric ? "literal" : type,x === undefined || y === undefined ? undefined : fn(x,y));
  }
  valid(stack.length === 1,"invalid expression result");
  return stack[0];
}

export function evaluate(expr: Expression, params: Record<string,number>, facts: Record<string,number>) {
  // Dynamic terms run on each perturbed coordinate. Bind just their operands
  // rather than copying the entire profile for every finite difference.
  if (expr.length===1) {
    const x=expr[0];
    if (typeof x==="number"&&Number.isFinite(x)) return x;
    if (typeof x==="string"&&(x[0]==="@"||x[0]==="$")) {
      const table=x[0]==="$"?params:facts,key=x.slice(1);
      if (own(table,key)&&Number.isFinite(table[key])) return table[key];
    }
  }
  const p=new Map<string,Scalar>(), f=new Map<string,Scalar>();
  for (const op of expr) if (typeof op==="string"&&(op[0]==="$"||op[0]==="@")) {
    const key=op.slice(1), table=op[0]==="$"?params:facts;
    if (own(table,key)) (op[0]==="$"?p:f).set(key,{type:"literal",value:table[key]});
  }
  return expression(expr,p,f,true).value!;
}

export function selector(s: Selector) {
  valid(own(relations,s.relation),"unknown relation");
  const r = relations[s.relation];
  const labels = [...s.all ?? [], ...s.none ?? []];
  distinct(labels,"features");
  for (const key of labels) valid(r.features.includes(key),"unknown feature " + key);
  for (const {slot,test} of s.where ?? []) {
    valid(own(r.slots,slot),"unknown slot " + slot);
    if ("tag" in test) valid(Object.values(tags).flat().includes(test.tag),"unknown tag " + test.tag);
  }
  return r;
}

function parameterTable(p: Profile) {
  const types = p.parameterUnits ?? {};
  const reserved = new Set(Object.values(relations).flatMap(r => Object.keys(r.facts)));
  for (const k of Object.keys(types))
    valid(!own(parameters,k) && own(p.params,k),"shadowed or unused parameter " + k);
  const table = new Map<string,Scalar>();
  for (const [k,value] of Object.entries(p.params)) {
    valid(!reserved.has(k),"shadowed fact " + k);
    valid(own(parameters,k) || own(types,k),"undeclared parameter " + k);
    const type = own(parameters,k) ? parameters[k] : types[k];
    valid(type !== "bool" || value === 0 || value === 1, "invalid boolean parameter");
    table.set(k,{type,value});
  }
  return table;
}

function checkTerm(t: Term, params: Map<string,Scalar>) {
  const r = selector(t.select);
  if (typeof t.measure==="string"&&["orderedAngles","angularPitch"].includes(t.measure))
    valid(t.loss==="square","Angular reduction requires square loss");
  if (typeof t.measure!=="string") valid(t.measure.samples.every(s=>!["orderedAngles","angularPitch"].includes(s.measure)),
    "Invalid angular reduction");
  // This measure reduces the per-gap losses, so it cannot act as a scalar sample.
  if (t.select.relation==="fan"||t.measure==="circularGaps"||
      typeof t.measure!=="string"&&t.measure.samples.some(x=>x.measure==="circularGaps"))
    valid(t.select.relation==="fan"&&t.measure==="circularGaps","invalid circular gap reduction");
  for (const s of t.slots) valid(own(r.slots,s),"unknown slot " + s);
  if (t.active) {
    distinct(t.active,"active");
    for (const s of t.active) valid(t.slots.includes(s),"unknown active slot " + s);
  }
  const facts = new Map<string,Scalar>(Object.entries(r.facts).map(([k,type]) => [k,{type}]));
  function measure(name: keyof typeof measurements, slots: string[]): Scalar {
    valid(own(measurements,name),"unknown measurement");
    if (["nearestEnvelope","envelopeGap","envelopePair"].includes(name)) {
      const feature=name==="nearestEnvelope"?"detached":name==="envelopeGap"?"envelope":"envelopes";
      valid(t.select.relation==="geometry"&&t.select.all?.includes(feature)&&slots.join(",")===
        (name==="envelopePair"?"members,others,extra":"members,others"),"Missing group envelope");
    }
    const spec = measurements[name];
    valid(spec.inputs.some(args => args.length === slots.length && args.every((kind,i) =>
      t.slots.includes(slots[i]) && r.slots[slots[i]] === kind)), "invalid measurement signature " + name);
    return {type:spec.output};
  }
  let output: Scalar;
  if (typeof t.measure === "string") output = measure(t.measure,t.slots);
  else {
    const bound = new Map(facts);
    const deps = new Set<string>();
    for (const sample of t.measure.samples) {
      valid(!params.has(sample.id) && !bound.has(sample.id) && !own(r.slots,sample.id),"shadowed sample " + sample.id);
      valid(t.measure.combine.includes("@"+sample.id),"unused sample " + sample.id);
      sample.slots.forEach(k => deps.add(k));
      bound.set(sample.id,measure(sample.measure,sample.slots));
    }
    distinct(t.slots,"composite slots");
    valid(deps.size === t.slots.length,"unused slot");
    output = expression(t.measure.combine,params,bound);
    valid(output.type !== "bool","boolean measurement");
  }
  const weight = expression(t.weight,params,facts);
  compatible(weight,{type:"scalar"});
  valid(weight.value === undefined || weight.value >= 0,"negative weight");
  const target = expression(t.target,params,facts);
  const unit = compatible(output,target);
  if (t.loss==="chord") valid(unit==="deg"&&typeof t.measure==="string"&&output.type==="deg","Chord requires an angle");
  if (t.loss === "saturate" || t.loss === "absoluteCeiling")
    valid(unit !== "deg" && (target.value === undefined || (t.loss === "saturate" ? target.value > 0 : target.value >= 0)), "invalid loss target");
}

export function link(lib: Library, p: Profile, input: Problem, linked=false) {
  for (const kind of ["vertex","edge","group"] as const) {
    const list = kind === "vertex" ? input.vertices : kind === "edge" ? input.edges : input.groups;
    for (const obj of list) {
      distinct(obj.tags ?? [],"tags");
      for (const name of obj.tags ?? []) valid(tags[kind].includes(name),"unknown tag " + name);
    }
  }
  if (linked) return;
  const params = parameterTable(p);
  function parameter(key:string) {
    const def = params.get(key);
    valid(def,"unknown parameter " + key);
    return def;
  }
  for (const c of lib.energy) for (const t of c.terms) checkTerm(t,params);
  const checkAction = (s:Selector, name:string) => {
    selector(s);
    valid(own(actions,name) && actions[name].includes(s.relation),"invalid action signature " + name);
  };
  for (const c of lib.hard) checkAction(c.select,c.constraint.op);
  for (const {select,action:a,accept} of lib.operations) {
    const mode = a.op==="flip" ? a.goal : a.op==="route" ? a.mode :
      a.op==="solve" ? a.scope : a.op==="permute" ? a.side : undefined;
    checkAction(select,mode ? a.op+"."+mode : a.op);
    distinct(accept.map(g => g.metric),"metric");
    if (a.op === "permute" && a.replay) valid(a.side==="incoming","invalid replay");
    if (a.op === "solve") distinct(a.omit,"omit");
    if (a.op === "mirror") distinct(a.candidates,"mirror candidates");
    const check = (expr:Expression,type:Unit) => {
      const v = expression(expr,params,new Map());
      compatible({type},v);
      valid(v.value! >= 0,"negative action parameter");
    };
    if (a.op==="alignEnds" || a.op==="mirror") check(a.gap,"lu");
    if (a.op==="alignEnds") {
      check(a.maxStretch,"scalar"); check(a.level,"deg"); check(a.steepest,"deg");
    }
  }
  for (const [family,values] of Object.entries(p.diagnostics.neutral)) {
    valid(lib.energy.some(c => c.family === family),"unknown family");
    for (const [k,value] of Object.entries(values)) compatible(parameter(k),{type:"literal",value});
  }
  for (const s of [...p.pipeline,...p.variants]) distinct([...s.require ?? [], ...s.unless ?? []],"guard");
  for (const v of p.variants) for (const [k,expr] of Object.entries(v.set)) {
    const result = expression(expr,params,new Map());
    compatible(parameter(k),result);
    valid(result.value! >= 0,"negative override " + k);
  }
}

// Derivatives are over the union of sources, never the occurrence count of
// a repeated slot. Computed centres and axes supply their source point IDs.
export function activeAxes(term: Term, sources: Map<string,number[]>, pinned: boolean[]) {
  const axes = new Set<number>();
  for (const slot of term.active ?? term.slots) {
    const ids = sources.get(slot);
    valid(ids && term.slots.includes(slot),"missing active binding " + slot);
    for (const i of ids) {
      valid(Number.isInteger(i) && i >= 0 && 2*i+1 < pinned.length,"invalid point index");
      for (const k of [2*i,2*i+1]) if (!pinned[k]) axes.add(k);
    }
  }
  return [...axes].sort((a,b) => a-b);
}
