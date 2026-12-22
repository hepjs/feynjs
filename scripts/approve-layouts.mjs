// Approve the current layouts: record where every point of every validation and example diagram
// lies now, with the layout settings, in test/fixtures/placements/approved.json. The test then fails if
// any of them moves, so a change to the layout is seen and approved on purpose.
//   npm run build && npm run approve-layouts
import {readFileSync,writeFileSync} from "node:fs";
import {diagramSources} from "./lib/diagram-sources.mjs";
import {layoutPoints} from "./lib/layout-points.mjs";
const profile=JSON.parse(readFileSync("contracts/layout/packs/classic.profile.json"));
const items={},files={};
for (const file of diagramSources()) {
  const id=file.replace(/\.feyn$/,"");
  items[id]=layoutPoints(readFileSync(file,"utf8").trim());
  files[id]=file;
}
writeFileSync("test/fixtures/placements/approved.json", JSON.stringify({settings:{forces:profile.params},items,files},null,1)+"\n");
console.log("Recorded",Object.keys(items).length,"contract layouts");
