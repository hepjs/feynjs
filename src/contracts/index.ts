import libraryParticles from "feynjs/contracts/particles" with { type: "json" };
import quantumNumbers from "feynjs/contracts/quantum-numbers" with { type: "json" };

import { registry,fromPhysics,stockPicture,renderScene } from "../page.ts";
import { contractSchema } from "./schema.ts";
import { catalogOf } from "./catalog.ts";
export { contractJSONSchema, modelCardJSONSchema } from "./schema.ts";
export type { Catalog } from "./schema.ts";

/** Parse the complete catalog once. The returned operations only see the selected model. */
export function loadContracts(input: unknown) {
  // A distributed model card references the built-in registry. Standalone
  // catalogs carry their own definitions, including historical particle UIDs.
  const isCard = input !== null && typeof input === "object" && "uid" in input;
  const data=contractSchema.parse(isCard ? {
    schemaVersion: 1, ...quantumNumbers, particles: libraryParticles, models: [input], examples: [],
  } : input);
  const {resolve,vertex,scopes}=catalogOf(data);
  const book=registry(data);
  function draw(model:string,request:Parameters<typeof fromPhysics>[2],contract:unknown) {
    const p=stockPicture(fromPhysics(book,model,request),{book});
    return renderScene(p.scene,[p],{model:true},contract);
  }
  function render(modelUid: string, exampleUid: string) {
    return draw(modelUid,{example:exampleUid},resolve(modelUid, exampleUid));
  }
  // An API consumer can annotate its result without mutating the loaded catalog.
  return { inspect: (model: string, example: string) => structuredClone(resolve(model, example)), render,
    listVertices(modelUid: string) {
      const scope = scopes.get(modelUid);
      if (!scope) throw new Error(`model: unknown reference ${modelUid}`);
      return [...scope.interactions.values()].map(v => ({
        id: v.id, fields: v.particles.map(uid => scope.resolve(uid).name),
      }));
    },
    inspectVertex: (model: string, id: string, incomingSlots: number | number[] = 0) => structuredClone(vertex(model, id, incomingSlots)),
    renderVertex: (model: string, id: string, incomingSlots: number | number[] = 0) => draw(model,{interaction:id,incoming:incomingSlots},vertex(model,id,incomingSlots)) };
}
