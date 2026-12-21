// Diagnostic only. Resolve the example Render bindings against real cards, leaving
// the distinction between a fallback and a physics-specific choice visible.
import { readdirSync } from "node:fs";
import { read, root } from "./inputs.mjs";

const prefix = "../../../contracts/";
const particles = new Map(read(prefix + "particles.json").map(p => [p.uid, p.properties]));
const { rules } = read("../render-contracts/bindings.json");
const rank = { model: 3, uid: 2, properties: 1, default: 0 };
function resolve(model, uid, properties, view) {
  const hits = rules.filter(({match:m, input, view:v}) => {
    if (input !== "path" || (v && v !== view)) return false;
    switch (m.by) {
      case "model": return m.model === model && m.uid === uid;
      case "uid": return m.uid === uid;
      case "properties": return m.all.every(t => properties[t.pid] === t.equals);
      case "default": return true;
      default: throw Error(m.by);
    }
  });
  const compare = (a,b) => rank[b.match.by]-rank[a.match.by] || Number(!!b.view)-Number(!!a.view) || b.priority-a.priority;
  const [first, second] = hits.sort(compare);
  if (!first || (second && !compare(first,second))) throw Error([model,uid,view]);
  return { rule: first.id, rid: first.rid, ...(first.match.by === "default" && { reason:"no specific path match" }) };
}
const models = readdirSync(new URL(prefix + "models/", root)).filter(f => f.endsWith(".json")).sort();
const used = new Set();
const cards = models.map(file => {
  const { uid:model, particles:ids, interactions } = read(prefix + "models/" + file);
  return { model, interactions: interactions?.length ?? 0, lines: ids.map(uid => {
    const properties = particles.get(uid);
    if (!properties) throw Error(model + "/" + uid);
    used.add(uid);
    return { uid, pids: Object.keys(properties).sort(), diagram:resolve(model,uid,properties,"diagram"),
      flow:resolve(model,uid,properties,"flow") };
  }) };
});
console.log(JSON.stringify({ cards, unreferenced:[...particles.keys()].filter(id => !used.has(id)) }));
