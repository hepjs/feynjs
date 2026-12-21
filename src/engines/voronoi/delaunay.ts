import * as portable from "../../geometry/portable-math.ts";

/**
 * The Delaunay edges of a set of sites, in the layout's own coordinates.
 *
 * A triple is a triangle when its three sites are not collinear and no other site lies inside
 * its circumcircle. Four sites on one circle keep both diagonals: the Voronoi edge between the
 * opposite pair then has no length, and clipping by it does not move the cells. Sites closer
 * than a rounding error, or left out of every triangle, are joined to a neighbour so the
 * repulsion still sees them.
 */

/** Twice the signed area of triangle abc. Positive when abc is counterclockwise. */
export function orient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

/**
 * The incircle predicate. Positive when d lies inside the circumcircle of a counterclockwise
 * triangle abc. Zero when the four sites are cocircular.
 */
export function incircle(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): number {
  const adx = ax - dx, ady = ay - dy;
  const bdx = bx - dx, bdy = by - dy;
  const cdx = cx - dx, cdy = cy - dy;
  const ab = adx * adx + ady * ady, bb = bdx * bdx + bdy * bdy, cb = cdx * cdx + cdy * cdy;
  return adx * (bdy * cb - bb * cdy) - ady * (bdx * cb - bb * cdx) + ab * (bdx * cdy - bdy * cdx);
}

export interface Delaunay {
  /** undirected edges, each with the smaller index first, in index order */
  edges: [number, number][];
  /** the other end of each Delaunay edge, sorted, one list per site */
  neighbors: number[][];
  /** counterclockwise triangles, three site indices each */
  triangles: number[];
}

export function delaunay(points: Float64Array): Delaunay {
  const n = points.length >> 1;
  const neighbors: number[][] = Array.from({ length: n }, () => []);
  if (n < 2) return { edges: [], neighbors, triangles: [] };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i], y = points[i + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const span = Math.max(maxX - minX, maxY - minY, 1);
  const orientTol = 1e-12 * span * span;
  const circleTol = 1e-9 * span * span * span * span;
  const triangles: number[] = [];
  const xy = (i: number) => [points[2 * i], points[2 * i + 1]] as const;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    const [ax, ay] = xy(i), [bx, by] = xy(j), [cx, cy] = xy(k);
    const turn = orient(ax, ay, bx, by, cx, cy);
    if (turn > -orientTol && turn < orientTol) continue;
    const [a, b, c] = turn > 0 ? [i, j, k] : [i, k, j];
    const [px, py] = xy(a), [qx, qy] = xy(b), [rx, ry] = xy(c);
    let empty = true;
    for (let d = 0; d < n; d++) {
      if (d === i || d === j || d === k) continue;
      const [dx, dy] = xy(d);
      if (incircle(px, py, qx, qy, rx, ry, dx, dy) > circleTol) { empty = false; break; }
    }
    if (empty) triangles.push(a, b, c);
  }
  const seen = new Set<number>();
  const add = (a: number, b: number) => {
    if (a === b) return;
    if (a > b) [a, b] = [b, a];
    seen.add(a * n + b);
  };
  for (let t = 0; t < triangles.length; t += 3) {
    add(triangles[t], triangles[t + 1]);
    add(triangles[t + 1], triangles[t + 2]);
    add(triangles[t + 2], triangles[t]);
  }
  const degree = new Int32Array(n);
  for (const key of seen) { degree[Math.floor(key / n)]++; degree[key % n]++; }
  // a site no triangle claimed (collinear, or sitting on another site) still needs a neighbour
  const coincident = 1e-8 * span;
  for (let i = 0; i < n; i++) {
    if (degree[i] > 0) continue;
    let best = -1, bestD = Infinity;
    for (let j = 0; j < n; j++) if (j !== i) {
      const d = portable.hypot(points[2 * j] - points[2 * i], points[2 * j + 1] - points[2 * i + 1]);
      if (d < bestD || (d === bestD && (best < 0 || j < best))) { best = j; bestD = d; }
    }
    if (best >= 0) add(i, best);
  }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (portable.hypot(points[2 * j] - points[2 * i], points[2 * j + 1] - points[2 * i + 1]) <= coincident) add(i, j);
  }
  const edges: [number, number][] = [...seen].sort((a, b) => a - b).map((key) => [Math.floor(key / n), key % n]);
  for (const [a, b] of edges) { neighbors[a].push(b); neighbors[b].push(a); }
  for (const list of neighbors) list.sort((a, b) => a - b);
  return { edges, neighbors, triangles };
}
