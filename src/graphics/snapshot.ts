import {fail,here,limits,type Scene} from "./document.ts";
// Private to the Studio module graph. Only snapshots from a completed
// compile may be shared; a public object or a clone always goes through read().
export const sealed=new WeakSet<Scene>();
export function sealScene(scene:Scene) {
  function seal(v:object) {
    for (const key in v) {
      const child=(v as Record<string,unknown>)[key];
      if (child&&typeof child==="object") seal(child);
      if ((key==="x"||key==="y"||key==="width"||key==="height")&&typeof child==="number"&&
          !(Math.abs(child)<=limits.coordinate)) fail(here(scene.id),"LIMIT_EXCEEDED","Scene coordinate");
    }
    Object.freeze(v);
  }
  seal(scene);
  sealed.add(scene);
  return scene;
}
