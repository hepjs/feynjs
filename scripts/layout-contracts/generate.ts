import { protocol } from "./protocol.ts";
import { writeFileSync } from "node:fs";
import { jsonSchema, schemas } from "./schema.ts";

for (const key of Object.keys(schemas) as (keyof typeof schemas)[]) {
  const target = new URL(`../../contracts/layout/v1/${key}.schema.json`, import.meta.url);
  writeFileSync(target, JSON.stringify(jsonSchema(key), null, 2) + "\n");
}
writeFileSync(new URL("../../contracts/layout/v1/protocol.json", import.meta.url), JSON.stringify(protocol, null, 2) + "\n");
