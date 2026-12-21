// Legacy drawing catalogue only. This is never a UID or a property check.
import { PROPERTIES } from "../particles/properties.ts";
export const colours:Record<string,"triplet"|"octet">=Object.create(null);
export const appearance:Record<string,string>={};
for (const [name,info] of Object.entries(PROPERTIES)) {
  if (info.colour) colours[name]=info.colour;
  if (info.spin!=="1/2") continue;
  const mass=info.mass?.match(/([\d.]+)\s*(eV|keV|MeV|GeV|TeV)/);
  const heavy=mass?Number(mass[1])*[1e-9,1e-6,1e-3,1,1e3][["eV","keV","MeV","GeV","TeV"].indexOf(mass[2])]>=50:
    info.note?.includes("hypothetical");
  appearance[name]=heavy?"massive":"light";
}
