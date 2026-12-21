import {gunzipSync} from "node:zlib";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
export const root = new URL("../../test/fixtures/baseline/", import.meta.url);
export const read = name => JSON.parse(readFileSync(new URL(name, root), "utf8"));
export const cases = read("cases.json");
export const source = id => cases.find(c => c.id === id).source;
// Explicit vertex IDs keep pathological cases independent of the current parser.
for (const c of cases) if (c.pins) {
  c.source = [source(c.base), ...c.pins.map(id => id + " at (0, 0)")].join("\n");
}
export const panels = ["gamma", "z", "nu"].map(k => "--- " + k + "\n" + source("cc03-" + k)).join("\n");
cases.push({ id: "cc03", source: panels });
export const sha = data => createHash("sha256").update(data).digest("hex");
export const options = { model: true, tooltips: true, standalone: true };

// Archived independent artwork. Never regenerate the reference with the engine under test.
export async function makeDraw() {
  const {artwork}=JSON.parse(gunzipSync(readFileSync(new URL("classic.json.gz",root))));
  return f=>artwork[f.id];
}
