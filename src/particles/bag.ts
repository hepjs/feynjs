import { QUARKS_BY_NAME, quarksOfHadron } from "../particles/hadrons.ts";

/**
 * A hadron drawn with its valence quarks (`[bag=proton]`, `[bag=c cbar u dbar]`) and the colour
 * flux tubes that bind them, as lattice QCD shows them: a straight tube between a meson's quark
 * and antiquark, a Y meeting at a junction for a baryon's three, linked junctions for a
 * tetraquark (diquark to antidiquark) and a pentaquark. Each quark a small dot in its colour
 * charge (antiquarks in anticolours: the whole is colourless), its flavour beside it.
 */
export interface Quark { flavour: string; anti: boolean; /** which colourless cluster it is in, in a molecule (`uud + c cbar`) */ group?: number }


/**
 * The quarks of a hadron, by name or written out (`uud`, `u dbar`, `c c~ u d~`); a molecule of
 * two colourless clusters, a baryon and a meson say, written with a plus (`udc + u cbar`).
 */
export function quarksOf(text: string): Quark[] | undefined {
  // (by name: the table's, or any hadron the particle names know, Sigma+ or K*0)
  const named = QUARKS_BY_NAME[text.trim()] ?? QUARKS_BY_NAME[text.trim().replace(/[\\{}^_]/g, "")] ?? quarksOfHadron(text.trim());
  const quarks: Quark[] = [];
  (named ?? text).split("+").forEach((part, group, parts) => {
    const src = part.replace(/\s+/g, "");
    const re = /([udscbt])(bar|~)?/y;
    let read = 0;
    for (let m: RegExpExecArray | null; (m = re.exec(src)); read = re.lastIndex) quarks.push({ flavour: m[1], anti: !!m[2], ...(parts.length > 1 ? { group } : {}) });
    if (read !== src.length) quarks.length = 0, quarks.push({ flavour: "?", anti: false });
  });
  if (!quarks.length || quarks.some((q) => q.flavour === "?") || quarks.length > 6) return undefined;
  return quarks;
}

/**
 * A pentaquark as a molecule: a meson of its antiquark and a light quark of another flavour, and
 * a baryon of the rest (the hidden-charm P_c as a Sigma_c and an anti-D). Anything else as it is.
 */
export function asMolecule(quarks: Quark[]): Quark[] {
  const anti = quarks.filter((q) => q.anti), plain = quarks.filter((q) => !q.anti);
  const [lone, many] = anti.length === 1 && plain.length === 4 ? [anti[0], plain] : plain.length === 1 && anti.length === 4 ? [plain[0], anti] : [undefined, []];
  if (!lone) return quarks;
  const partner = many.find((q) => q.flavour !== lone.flavour && "ud".includes(q.flavour)) ?? many.find((q) => q.flavour !== lone.flavour) ?? many[0];
  return [...many.filter((q) => q !== partner).map((q) => ({ ...q, group: 0 })), { ...partner, group: 1 }, { ...lone, group: 1 }];
}
