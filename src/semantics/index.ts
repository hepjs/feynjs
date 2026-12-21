import { parse } from "../parse/parse.ts";
import { fromDiagram } from "./graph.ts";
export { fromPhysics, fromDiagram, toProblem } from "./graph.ts";
export { registry, SemanticError } from "./registry.ts";
export { mapper } from "./bindings.ts";
export function fromDSL(text:string, context?:Parameters<typeof fromDiagram>[1]) {
  const version = /^\s*%\s*feynjs-interchange\s+(\S+)/m.exec(text)?.[1];
  if (version && version !== "1") throw Error("Unsupported MadGraph interchange " + version);
  return fromDiagram(parse(text),context,version ? "madgraph" : "dsl");
}
export { prepare } from "../topology/index.ts";
