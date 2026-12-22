import type { Point as Pt } from "../graphics/document.ts";
import * as portable from "../geometry/portable-math.ts";

/**
 * A nucleus drawn as an atom's core is drawn in textbooks: A small spheres packed in a disc,
 * Z of them protons (brick red), the rest neutrons (slate), mixed through it. Its size
 * grows as the cube root of A, as a nucleus's radius does.
 */

/** Common nuclei by symbol: [Z, A] (the isotope colliders and textbooks use). */
export const ELEMENTS: Record<string, [number, number]> = {
  p: [1, 1], n: [0, 1], H: [1, 1], d: [1, 2], D: [1, 2], He: [2, 4], Li: [3, 7], Be: [4, 9], C: [6, 12],
  N: [7, 14], O: [8, 16], Ne: [10, 20], Al: [13, 27], Si: [14, 28], Ar: [18, 40], Ca: [20, 40],
  Fe: [26, 56], Cu: [29, 63], Kr: [36, 84], Zr: [40, 96], Ru: [44, 96], Ag: [47, 108], Xe: [54, 129],
  W: [74, 184], Au: [79, 197], Pb: [82, 208], U: [92, 238],
};

/**
 * Every element up to plutonium, in order of Z, each with its most common isotope's A (or its
 * longest lived, where none is stable): the ones above, which colliders use, keep theirs.
 */
const PERIODIC = ("H1 He4 Li7 Be9 B11 C12 N14 O16 F19 Ne20 Na23 Mg24 Al27 Si28 P31 S32 Cl35 Ar40 K39 Ca40 Sc45 Ti48 V51 Cr52 "
  + "Mn55 Fe56 Co59 Ni58 Cu63 Zn64 Ga69 Ge74 As75 Se80 Br79 Kr84 Rb85 Sr88 Y89 Zr90 Nb93 Mo98 Tc98 Ru102 Rh103 Pd106 Ag107 "
  + "Cd114 In115 Sn120 Sb121 Te130 I127 Xe132 Cs133 Ba138 La139 Ce140 Pr141 Nd142 Pm145 Sm152 Eu153 Gd158 Tb159 Dy164 Ho165 "
  + "Er166 Tm169 Yb174 Lu175 Hf180 Ta181 W184 Re187 Os192 Ir193 Pt195 Au197 Hg202 Tl205 Pb208 Bi209 Po209 At210 Rn222 Fr223 "
  + "Ra226 Ac227 Th232 Pa231 U238 Np237 Pu239").split(" ").map((s) => /^([A-Z][a-z]?)(\d+)$/.exec(s)!);
PERIODIC.forEach(([, symbol, A], k) => { if (!(symbol in ELEMENTS)) ELEMENTS[symbol] = [k + 1, Number(A)]; });

/**
 * The protons and neutrons written in a nucleus's brackets, `2p 2n` (`He(2p 2n)`, `X(3p 4n)`):
 * only counts of `p` and `n`, in any order; undefined for anything else (a hadron's quarks or state).
 */
export function nucleonCount(text: string): { Z: number; N: number } | undefined {
  const tokens = text.trim().split(/\s+/);
  if (!tokens.every((t) => /^\d+[pn]$/.test(t))) return undefined;
  const sum = (kind: string) => tokens.filter((t) => t.endsWith(kind)).reduce((s, t) => s + Number(t.slice(0, -1)), 0);
  return { Z: sum("p"), N: sum("n") };
}

/** An element's symbol from its Z (`Pb` for 82; `n` for none, a lone neutron). */
export function elementSymbol(Z: number): string {
  return Z === 0 ? "n" : PERIODIC[Z - 1]?.[1] ?? `Z${Z}`;
}

/**
 * An element written as a leg's name, `Xe`, `208Pb`, `4He`, `Xe*`, set upright as element symbols
 * are: `\mathrm{Xe}`, `^{208}\mathrm{Pb}`. Undefined for anything else (a lone capital, which so
 * often names a particle, `X`, `Y`, `K`, stays as it is unless it carries a mass number).
 */
export function uprightElement(text: string): string | undefined {
  const m = /^(\d+)?([A-Z][a-z]?)(\*)?$/.exec(text.trim());
  if (!m || !Object.prototype.hasOwnProperty.call(ELEMENTS, m[2]) || (m[2].length === 1 && !m[1])) return undefined;
  return `${m[1] ? `^{${m[1]}}` : ""}\\mathrm{${m[2]}}${m[3] ? "^*" : ""}`;
}

/** How a nucleus is written in a label: its mass number up front, `^{4}\mathrm{He}`; a lone proton or neutron, a deuteron, by its letter. */
export function isotopeLabel(A: number, symbol: string): string {
  if ((symbol === "p" || symbol === "n") && A === 1) return `\\mathrm{${symbol}}`;
  if (symbol === "d" || symbol === "D") return `\\mathrm{${symbol}}`;
  return `^{${A}}\\mathrm{${symbol}}`;
}

/**
 * A nucleus from how it is written: a symbol (`Pb`), a mass number and a symbol (`208Pb`,
 * `^{208}Pb`), or nothing (then `A` and `Z` must be given).
 */
export function nucleusFrom(text: string): { A: number; Z: number } | undefined {
  // (a star after it, Xe*, is the nucleus excited: the same nucleus)
  const m = /^\s*(?:\^?\{?(\d+)\}?)?\s*([A-Za-z]{1,2})\s*(?:\^?\{?\*\}?)?\s*$/.exec(text.replace(/\\mathrm\{(\w+)\}/, "$1"));
  if (!m || !(m[2] in ELEMENTS)) return undefined;
  const [Z, A] = ELEMENTS[m[2]];
  return { Z, A: m[1] ? Number(m[1]) : A };
}

/**
 * Where a nucleus's A nucleons sit, seen from the front, with how near each is: inside a ball of
 * the nucleus's genuine radius, 1.2 fm A^(1/3) to a nucleon's 0.85 fm (so lead is about eight
 * nucleons across, not thirteen as a flat packing would make it), pushed apart until each has
 * its room, the same every time. Every nucleon is the same size, so the whole grows as A to the
 * third, as a nucleus does: lead is about 3.7 times helium across.
 */
function nucleonPlaces(A: number, unit: number): { places: (Pt & { z: number })[]; r: number } {
  // (found once for each nucleus and size: a drawing asks for the same nucleus many times, once
  // for its size while the layout settles)
  const key = `${A} ${unit}`, known = placesOf.get(key);
  if (known) return known;
  const found = packNucleons(A, unit);
  placesOf.set(key, found);
  return found;
}
const placesOf = new Map<string, { places: (Pt & { z: number })[]; r: number }>();

function packNucleons(A: number, unit: number): { places: (Pt & { z: number })[]; r: number } {
  const r = unit * 0.5, R = Math.max(r, ((1.2 / 0.85) * portable.cbrt(A)) * r), inside = Math.max(0, R - r);
  type P3 = { x: number; y: number; z: number };
  let pts: P3[];
  // (the lightest by hand: a touching pair, a triangle, a tetrahedron turned a little)
  if (A === 1) pts = [{ x: 0, y: 0, z: 0 }];
  else if (A === 2) pts = [{ x: -r * 0.9, y: 0, z: 0 }, { x: r * 0.9, y: 0, z: 0 }];
  else if (A === 3) pts = [0, 1, 2].map((k) => ({ x: r * 1.04 * portable.cos(-Math.PI / 2 + (2 * Math.PI * k) / 3), y: r * 1.04 * portable.sin(-Math.PI / 2 + (2 * Math.PI * k) / 3), z: 0 }));
  else {
    // (spread through the ball, a golden angle apart, then pushed apart where they crowd)
    const golden = Math.PI * (3 - Math.sqrt(5));
    pts = Array.from({ length: A }, (_, k) => {
      const rho = inside * portable.cbrt((k + 0.5) / A), cosT = 1 - (2 * (k + 0.5)) / A, sinT = Math.sqrt(1 - cosT * cosT), phi = k * golden;
      return { x: rho * sinT * portable.cos(phi), y: rho * sinT * portable.sin(phi), z: rho * cosT };
    });
    const apart = 2 * r * 0.92;
    for (let round = 0; round < 60; round++) {
      for (let i = 0; i < A; i++) for (let j = i + 1; j < A; j++) {
        const dx = pts[j].x - pts[i].x, dy = pts[j].y - pts[i].y, dz = pts[j].z - pts[i].z, d = portable.hypot(dx, dy, dz) || 1e-6;
        if (d >= apart) continue;
        const push = (apart - d) / 2 / d;
        pts[i] = { x: pts[i].x - dx * push, y: pts[i].y - dy * push, z: pts[i].z - dz * push };
        pts[j] = { x: pts[j].x + dx * push, y: pts[j].y + dy * push, z: pts[j].z + dz * push };
      }
      // (and kept inside the ball)
      pts = pts.map((q) => { const d = portable.hypot(q.x, q.y, q.z); return d > inside && d > 0 ? { x: (q.x * inside) / d, y: (q.y * inside) / d, z: (q.z * inside) / d } : q; });
    }
  }
  // (seen a little from above and the side, so no two sit exactly behind one another)
  const tilt = 0.5, turn = 0.4;
  return {
    places: pts.map((q) => {
      const x1 = q.x * portable.cos(turn) + q.z * portable.sin(turn), z1 = -q.x * portable.sin(turn) + q.z * portable.cos(turn);
      return { x: x1, y: q.y * portable.cos(tilt) - z1 * portable.sin(tilt), z: q.y * portable.sin(tilt) + z1 * portable.cos(tilt) };
    }),
    r,
  };
}

/** How far the nucleus reaches from its middle, in px. */
export function nucleusRadius(A: number, unit: number): number {
  const { places, r } = nucleonPlaces(A, unit);
  return Math.max(...places.map((q) => portable.hypot(q.x, q.y))) + r;
}
