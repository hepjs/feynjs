import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import approved from "./fixtures/placements/reviewed.json" with {type:"json"};
import { measure } from "../src/index.ts";
// @ts-ignore: a plain .mjs helper shared with scripts/approve-layouts.mjs
import { layoutPoints } from "../scripts/lib/layout-points.mjs";

// Diagrams the author looked at, side by side with other layouts, and judged right. A change to
// the layout may move them a little (less than 0.15 of a line once lined up with how they were
// approved, the most a reader would call a minor shift), but never more, and never into a new
// problem (a crossing, crowding, a stub, a crowded label). Unlike the approved layouts, which
// catch any movement, these catch a change that spoils a diagram someone checked by eye.
const GOLDEN = JSON.parse(readFileSync("validation/golden-layouts.json", "utf8")) as {
  items: Record<string, { source: string; points: Record<string, [number, number]>; problems: number }>;
};
const MINOR = 0.15;
const ROW = 1;

/** The largest move of any point, in line lengths, after lining each panel up (shifted and scaled alike) with how it was approved. */
function shiftFrom(approved: Record<string, [number, number]>, now: Record<string, [number, number]>): number {
  const keys = Object.keys(approved);
  if (keys.length !== Object.keys(now).length || keys.some((k) => !now[k])) return Infinity;
  let worst = 0;
  for (const panel of new Set(keys.map((k) => k.split(":")[0]))) {
    const ks = keys.filter((k) => k.startsWith(`${panel}:`));
    const A = ks.map((k) => [approved[k][0], approved[k][1] * ROW]), B = ks.map((k) => [now[k][0], now[k][1]]);
    const mean = (P: number[][], i: number) => P.reduce((s, p) => s + p[i], 0) / P.length;
    const [ax, ay, bx, by] = [mean(A, 0), mean(A, 1), mean(B, 0), mean(B, 1)];
    let num = 0, den = 0;
    B.forEach((p, i) => { const x = p[0] - bx, y = p[1] - by; num += x * (A[i][0] - ax) + y * (A[i][1] - ay); den += x * x + y * y; });
    const scale = den > 1e-12 ? num / den : 1;
    B.forEach((p, i) => { worst = Math.max(worst, Math.hypot(ax + scale * (p[0] - bx) - A[i][0], ay + scale * (p[1] - by) - A[i][1])); });
  }
  return worst;
}

test("the diagrams checked by eye keep their shape and gain no problem", () => {
  const spoiled: string[] = [];
  for (const [id, { source, points, problems }] of Object.entries(GOLDEN.items)) {
    // The contract frame uses a square pitch with positive y up.
    // Keep the original manuscripts and their quality limits unchanged.
    const reference=approved[id as keyof typeof approved] as unknown as Record<string,[number,number]>;
    assert.deepEqual(Object.keys(reference).sort(),Object.keys(points).sort());
    const shift = shiftFrom(reference, layoutPoints(source));
    const q = measure(source), now = q.crossings + q.crowdedVertices + q.stubs + q.crowdedLabels;
    if (shift >= MINOR) spoiled.push(`${id}: moved by ${shift === Infinity ? "a change of points" : shift.toFixed(2)} of a line`);
    if (now > problems) spoiled.push(`${id}: ${now} problems, ${problems} when approved (${q.problems.join("; ")})`);
  }
  assert.deepEqual(spoiled, []);
});
