import { protocol } from "./protocol.ts";
import { writeFileSync } from "node:fs";
import { interfaceSchema, jsonSchema, schemas } from "./schema.ts";

for (const key of Object.keys(schemas) as (keyof typeof schemas)[]) {
  const target = new URL(`../../contracts/render/v1/${key}.schema.json`, import.meta.url);
  writeFileSync(target, JSON.stringify(jsonSchema(key), null, 2) + "\n");
}
for (const [name, data] of [["interface.schema", interfaceSchema()], ["protocol", protocol]] as const)
  writeFileSync(new URL("../../contracts/render/v1/" + name + ".json", import.meta.url), JSON.stringify(data, null, 2) + "\n");
