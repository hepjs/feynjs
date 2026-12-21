import { ok as valid } from "node:assert/strict";
import type { Library } from "./schema.ts";
import type { Unit } from "./protocol.ts";
export * from "../../src/topology/link.ts";
type Term = Library["energy"][number]["terms"][number];

// Independent scalar oracle used by the authoring tests.
export function loss(kind: Term["loss"], m: number, t: number, weight: number, unit: Unit) {
  valid([m,t,weight].every(Number.isFinite) && weight >= 0,"invalid loss inputs");
  const angle = unit === "deg";
  const d = angle ? ((((m-t)%360)+540)%360-180)*Math.PI/180 : m-t;
  let v: number;
  switch (kind) {
    case "square": v = d*d; break;
    case "chord": valid(angle,"angular loss"); v = 4*Math.sin(d/2)**2; break;
    case "linear": v = d; break;
    case "floor": v = Math.min(0,d)**2; break;
    case "ceiling": v = Math.max(0,d)**2; break;
    case "absoluteCeiling":
      valid(t >= 0 && !angle,"invalid ceiling");
      v = Math.max(0,Math.abs(m)-t)**2; break;
    case "saturate":
      valid(t > 0 && !angle,"invalid saturation");
      v = m/Math.hypot(1,m/t); break;
    default: throw Error("unknown loss");
  }
  valid(Number.isFinite(weight*v),"non-finite loss");
  return weight*v;
}
