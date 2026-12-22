/**
 * Clipped Voronoi cells. Each site keeps the part of a fixed box closer to itself than to its
 * Delaunay neighbours. The box does not follow the sites, so a cell that would run off to
 * infinity has a finite area, and the areas keep partitioning the same rectangle while the
 * neighbour set stays put.
 */

export interface Box { minX: number; minY: number; maxX: number; maxY: number }

/** A rectangle this far outside every coordinate. An empty set of sites gives a unit box. */
export function boxAround(points: Float64Array, margin: number): Box {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i], y = points[i + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (minX === Infinity) return { minX: -1, minY: -1, maxX: 1, maxY: 1 };
  return { minX: minX - margin, minY: minY - margin, maxX: maxX + margin, maxY: maxY + margin };
}

/** The area of each site's cell. A site with no neighbours is given the whole box. */
export function cellAreas(points: Float64Array, neighbors: number[][], box: Box): Float64Array {
  const n = neighbors.length;
  const areas = new Float64Array(n);
  const span = Math.max(box.maxX - box.minX, box.maxY - box.minY, 1);
  const tol = 1e-9 * span;
  const boxPoly = [box.minX, box.minY, box.maxX, box.minY, box.maxX, box.maxY, box.minX, box.maxY];
  const boxArea = (box.maxX - box.minX) * (box.maxY - box.minY);
  for (let i = 0; i < n; i++) {
    let poly = boxPoly;
    const ix = points[2 * i], iy = points[2 * i + 1];
    for (const j of neighbors[i]) {
      const jx = points[2 * j], jy = points[2 * j + 1];
      const nx = jx - ix, ny = jy - iy;
      if (nx === 0 && ny === 0) continue;
      const c = 0.5 * (jx * jx + jy * jy - ix * ix - iy * iy);
      poly = clip(poly, nx, ny, c, tol);
      if (poly.length < 6) break;
    }
    areas[i] = poly.length < 6 ? 0 : shoelace(poly);
    if (!(areas[i] >= 0)) areas[i] = 0;
    if (areas[i] > boxArea) areas[i] = boxArea;
  }
  return areas;
}

/** Keep the side nx x + ny y <= c of a convex polygon stored as x, y, x, y. */
function clip(poly: number[], nx: number, ny: number, c: number, tol: number): number[] {
  const m = poly.length >> 1;
  if (m === 0) return [];
  const out: number[] = [];
  const side = (i: number) => nx * poly[2 * i] + ny * poly[2 * i + 1] - c;
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m;
    const sa = side(i), sb = side(j);
    const aIn = sa <= tol, bIn = sb <= tol;
    if (aIn && bIn) out.push(poly[2 * j], poly[2 * j + 1]);
    else if (aIn !== bIn) {
      const denom = sb - sa;
      const t = denom === 0 ? 0 : -sa / denom;
      out.push(poly[2 * i] + t * (poly[2 * j] - poly[2 * i]), poly[2 * i + 1] + t * (poly[2 * j + 1] - poly[2 * i + 1]));
      if (bIn) out.push(poly[2 * j], poly[2 * j + 1]);
    }
  }
  return out;
}

function shoelace(poly: number[]): number {
  let sum = 0;
  const m = poly.length >> 1;
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m;
    sum += poly[2 * i] * poly[2 * j + 1] - poly[2 * j] * poly[2 * i + 1];
  }
  return Math.abs(sum) * 0.5;
}
