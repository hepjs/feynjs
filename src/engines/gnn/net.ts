import * as portable from "../../geometry/portable-math.ts";
import type { GnnGraph } from "./spec.ts";
import { GNN_EDGE, GNN_FEATURES, GNN_HIDDEN, GNN_LAYERS } from "./spec.ts";
import { GNN_WEIGHTS } from "./weights.ts";

/**
 * A small message-passing network. Coordinates come from a forward pass, not from minimising
 * an energy. Arithmetic is + - * / and portable.tanh, so one diagram lands on the same points
 * on every machine.
 *
 * h = tanh(W_in x + b_in)
 * for each layer:
 *   m_i = mean over neighbours j of tanh(W_m [h_i, h_j, edge, direction] + b_m)
 *   h = tanh(W_u [h_i, m_i, mean_k h_k] + b_u)
 * position = column start + W_out h + b_out
 *
 * The mean over a point's lines is taken in the order the lines were written.
 */

const H = GNN_HIDDEN;
const F = GNN_FEATURES;
const E = GNN_EDGE;
const LAYERS = GNN_LAYERS;
const MSG = 2 * H + E + 1;
const UPD = 3 * H;
const BIN = H * F;
const LAYER = H * MSG + H + H * UPD + H;

function layerAt(layer: number): number {
  return BIN + H + layer * LAYER;
}

/** How many numbers the weight array holds. */
export function gnnWeightCount(): number {
  return layerAt(LAYERS) + 2 * H + 2;
}

/**
 * Draw a starting guess: each matrix Xavier-scaled for tanh (`sample(fanIn)` should be a
 * unit gaussian over sqrt(fanIn)), biases zero, and the output layer a tenth of that so the
 * first guess sits on the column start.
 */
export function fillInitialWeights(weights: Float64Array, sample: (fanIn: number) => number): void {
  if (weights.length !== gnnWeightCount()) throw new Error(`gnn weights: ${weights.length}, expected ${gnnWeightCount()}`);
  weights.fill(0);
  for (let i = 0; i < H * F; i++) weights[i] = sample(F);
  for (let layer = 0; layer < LAYERS; layer++) {
    const at = layerAt(layer);
    for (let i = 0; i < H * MSG; i++) weights[at + i] = sample(MSG);
    const wu = at + H * MSG + H;
    for (let i = 0; i < H * UPD; i++) weights[wu + i] = sample(UPD);
  }
  const wo = layerAt(LAYERS);
  for (let i = 0; i < 2 * H; i++) weights[wo + i] = sample(H) * 0.1;
}

/** Which matrix a weight belongs to, for a gradient that does not match. */
export function gnnWeightName(index: number): string {
  if (index < BIN) return `W_in[${Math.floor(index / F)},${index % F}]`;
  if (index < BIN + H) return `b_in[${index - BIN}]`;
  for (let layer = 0; layer < LAYERS; layer++) {
    const at = layerAt(layer);
    const bm = at + H * MSG, wu = bm + H, bu = wu + H * UPD, next = bu + H;
    if (index < bm) return `W_m${layer}[${Math.floor((index - at) / MSG)},${(index - at) % MSG}]`;
    if (index < wu) return `b_m${layer}[${index - bm}]`;
    if (index < bu) return `W_u${layer}[${Math.floor((index - wu) / UPD)},${(index - wu) % UPD}]`;
    if (index < next) return `b_u${layer}[${index - bu}]`;
  }
  const wo = layerAt(LAYERS);
  if (index < wo + 2 * H) return `W_out[${Math.floor((index - wo) / H)},${(index - wo) % H}]`;
  if (index < wo + 2 * H + 2) return `b_out[${index - wo - 2 * H}]`;
  return `out of range ${index}`;
}

interface Pass {
  positions: Float64Array;
  /** hidden state after the input map and after each layer */
  h: Float64Array[];
  /** mean message at each layer */
  m: Float64Array[];
  /** mean hidden state that layer read */
  mean: Float64Array[];
}

function checkGraph(graph: GnnGraph, weights: Float64Array, target?: Float64Array): void {
  if (weights.length !== gnnWeightCount()) throw new Error(`gnn weights: ${weights.length}, expected ${gnnWeightCount()}`);
  if (graph.ids.length !== graph.n) throw new Error("gnn ids have the wrong length");
  if (graph.features.length !== graph.n * F) throw new Error("gnn features have the wrong length");
  if (graph.init.length !== graph.n * 2) throw new Error("gnn init has the wrong length");
  if (graph.degree.length !== graph.n) throw new Error("gnn degree has the wrong length");
  if (target && target.length !== graph.n * 2) throw new Error("gnn target has the wrong length");
  const messages = graph.recv.length;
  if (graph.send.length !== messages || graph.dir.length !== messages || graph.msgEdge.length !== messages) throw new Error("gnn messages disagree");
  if (graph.edgeFeat.length % E !== 0) throw new Error("gnn edge features have the wrong length");
  const lines = graph.edgeFeat.length / E;
  const seen = new Int32Array(graph.n);
  for (let message = 0; message < messages; message++) {
    const i = graph.recv[message], j = graph.send[message], edge = graph.msgEdge[message], dir = graph.dir[message];
    if (i < 0 || j < 0 || i >= graph.n || j >= graph.n || edge < 0 || edge >= lines) throw new Error("gnn message points outside the graph");
    if (dir !== 1 && dir !== -1 && dir !== 0) throw new Error("gnn message direction is not 1, -1 or 0");
    if ((i === j) !== (dir === 0)) throw new Error("gnn message direction does not match its ends");
    seen[i]++;
  }
  for (let i = 0; i < graph.n; i++) if (seen[i] !== graph.degree[i]) throw new Error(`gnn degree of point ${i} is ${graph.degree[i]}, messages say ${seen[i]}`);
}

function forward(graph: GnnGraph, weights: Float64Array): Pass {
  const n = graph.n;
  const h: Float64Array[] = [];
  const m: Float64Array[] = [];
  const mean: Float64Array[] = [];
  const h0 = new Float64Array(n * H);
  for (let i = 0; i < n; i++) {
    const x = i * F, o = i * H;
    for (let row = 0; row < H; row++) {
      let z = weights[BIN + row];
      const w = row * F;
      for (let col = 0; col < F; col++) z += weights[w + col] * graph.features[x + col];
      h0[o + row] = portable.tanh(z);
    }
  }
  h.push(h0);
  const msgIn = new Float64Array(MSG);
  for (let layer = 0; layer < LAYERS; layer++) {
    const prev = h[layer];
    const at = layerAt(layer);
    const bm = at + H * MSG, wu = bm + H, bu = wu + H * UPD;
    const acc = new Float64Array(n * H);
    const count = graph.recv.length;
    for (let message = 0; message < count; message++) {
      const i = graph.recv[message], j = graph.send[message];
      const hi = i * H, hj = j * H, e = graph.msgEdge[message] * E;
      for (let k = 0; k < H; k++) { msgIn[k] = prev[hi + k]; msgIn[H + k] = prev[hj + k]; }
      for (let k = 0; k < E; k++) msgIn[2 * H + k] = graph.edgeFeat[e + k];
      msgIn[MSG - 1] = graph.dir[message];
      const into = i * H;
      for (let row = 0; row < H; row++) {
        let z = weights[bm + row];
        const w = at + row * MSG;
        for (let col = 0; col < MSG; col++) z += weights[w + col] * msgIn[col];
        acc[into + row] += portable.tanh(z);
      }
    }
    const messages = new Float64Array(n * H);
    for (let i = 0; i < n; i++) {
      const deg = graph.degree[i];
      if (deg === 0) continue;
      const o = i * H, inv = 1 / deg;
      for (let row = 0; row < H; row++) messages[o + row] = acc[o + row] * inv;
    }
    m.push(messages);
    const g = new Float64Array(H);
    if (n > 0) {
      for (let i = 0; i < n; i++) for (let row = 0; row < H; row++) g[row] += prev[i * H + row];
      const inv = 1 / n;
      for (let row = 0; row < H; row++) g[row] *= inv;
    }
    mean.push(g);
    const next = new Float64Array(n * H);
    const cat = new Float64Array(UPD);
    for (let i = 0; i < n; i++) {
      const o = i * H;
      for (let row = 0; row < H; row++) { cat[row] = prev[o + row]; cat[H + row] = messages[o + row]; cat[2 * H + row] = g[row]; }
      for (let row = 0; row < H; row++) {
        let z = weights[bu + row];
        const w = wu + row * UPD;
        for (let col = 0; col < UPD; col++) z += weights[w + col] * cat[col];
        next[o + row] = portable.tanh(z);
      }
    }
    h.push(next);
  }
  const last = h[LAYERS];
  const wo = layerAt(LAYERS), bo = wo + 2 * H;
  const positions = new Float64Array(n * 2);
  for (let i = 0; i < n; i++) {
    const o = i * H;
    let dx = weights[bo], dy = weights[bo + 1];
    for (let row = 0; row < H; row++) { dx += weights[wo + row] * last[o + row]; dy += weights[wo + H + row] * last[o + row]; }
    positions[2 * i] = graph.init[2 * i] + dx;
    positions[2 * i + 1] = graph.init[2 * i + 1] + dy;
  }
  return { positions, h, m, mean };
}

/** Layout-frame positions, column start plus the network's shift. */
export function gnnPositions(graph: GnnGraph, weights: Float64Array): Float64Array {
  checkGraph(graph, weights);
  if (graph.n === 0) return new Float64Array(0);
  return forward(graph, weights).positions;
}

function meanSquared(positions: Float64Array, target: Float64Array, n: number): number {
  let sum = 0;
  for (let i = 0; i < n * 2; i++) { const e = positions[i] - target[i]; sum += e * e; }
  return sum / n;
}

/**
 * An extra pull on the predicted positions, added to the point loss. `energy` is already in
 * loss units. `addGrad` adds d(energy)/d(position) into `grad` and does not clear it.
 */
export interface PositionPull {
  energy(positions: Float64Array): number;
  addGrad(positions: Float64Array, grad: Float64Array): void;
}

/** The loss the fit minimises: mean squared miss of a point, plus the aesthetic pull when one is given. */
export function gnnEvaluate(graph: GnnGraph, weights: Float64Array, target: Float64Array, pull?: PositionPull): number {
  checkGraph(graph, weights, target);
  if (graph.n === 0) return 0;
  const positions = gnnPositions(graph, weights);
  return meanSquared(positions, target, graph.n) + (pull ? pull.energy(positions) : 0);
}

/**
 * Add d(loss)/d(weights) for one diagram onto `grad` and return that diagram's loss, with the
 * mean distance of its points (layout frame). `grad` is not cleared. The aesthetic pull, when
 * given, adds its slope at the predicted positions and that slope is carried back through the
 * same shift the point loss uses.
 */
export function gnnAddGrad(graph: GnnGraph, weights: Float64Array, target: Float64Array, grad: Float64Array, pull?: PositionPull): { loss: number; meanDistance: number } {
  checkGraph(graph, weights, target);
  if (grad.length !== weights.length) throw new Error("gnn gradient has the wrong length");
  if (graph.n === 0) return { loss: 0, meanDistance: 0 };
  const pass = forward(graph, weights);
  const n = graph.n;
  const pulled = pull ? new Float64Array(n * 2) : undefined;
  if (pull && pulled) pull.addGrad(pass.positions, pulled);
  const loss = meanSquared(pass.positions, target, n) + (pull ? pull.energy(pass.positions) : 0);
  let distance = 0;
  const gOut = new Float64Array(n * H);
  const wo = layerAt(LAYERS), bo = wo + 2 * H;
  const scale = 2 / n;
  const last = pass.h[LAYERS];
  for (let i = 0; i < n; i++) {
    const ox = 2 * i, oy = ox + 1, o = i * H;
    const ex = pass.positions[ox] - target[ox], ey = pass.positions[oy] - target[oy];
    distance += portable.hypot(ex, ey);
    const gx = scale * ex + (pulled ? pulled[ox] : 0), gy = scale * ey + (pulled ? pulled[oy] : 0);
    grad[bo] += gx;
    grad[bo + 1] += gy;
    for (let row = 0; row < H; row++) {
      const hidden = last[o + row];
      grad[wo + row] += gx * hidden;
      grad[wo + H + row] += gy * hidden;
      gOut[o + row] += weights[wo + row] * gx + weights[wo + H + row] * gy;
    }
  }
  const msgIn = new Float64Array(MSG);
  const gCat = new Float64Array(UPD);
  let gH = gOut;
  for (let layer = LAYERS - 1; layer >= 0; layer--) {
    const prev = pass.h[layer];
    const at = layerAt(layer);
    const bm = at + H * MSG, wu = bm + H, bu = wu + H * UPD;
    const gPrev = new Float64Array(n * H);
    const gM = new Float64Array(n * H);
    const gG = new Float64Array(H);
    const messages = pass.m[layer], g = pass.mean[layer];
    for (let i = 0; i < n; i++) {
      const o = i * H;
      for (let row = 0; row < H; row++) { gCat[row] = prev[o + row]; gCat[H + row] = messages[o + row]; gCat[2 * H + row] = g[row]; }
      const grow = new Float64Array(UPD);
      for (let row = 0; row < H; row++) {
        const y = pass.h[layer + 1][o + row];
        const gz = gH[o + row] * (1 - y * y);
        grad[bu + row] += gz;
        const w = wu + row * UPD;
        for (let col = 0; col < UPD; col++) { grad[w + col] += gz * gCat[col]; grow[col] += weights[w + col] * gz; }
      }
      for (let row = 0; row < H; row++) {
        gPrev[o + row] += grow[row];
        gM[o + row] += grow[H + row];
        gG[row] += grow[2 * H + row];
      }
    }
    const invN = 1 / n;
    for (let i = 0; i < n; i++) for (let row = 0; row < H; row++) gPrev[i * H + row] += gG[row] * invN;
    const count = graph.recv.length;
    for (let message = 0; message < count; message++) {
      const i = graph.recv[message], j = graph.send[message];
      const deg = graph.degree[i];
      if (deg === 0) continue;
      const hi = i * H, hj = j * H, e = graph.msgEdge[message] * E;
      for (let k = 0; k < H; k++) { msgIn[k] = prev[hi + k]; msgIn[H + k] = prev[hj + k]; }
      for (let k = 0; k < E; k++) msgIn[2 * H + k] = graph.edgeFeat[e + k];
      msgIn[MSG - 1] = graph.dir[message];
      const gIn = new Float64Array(MSG);
      const inv = 1 / deg;
      for (let row = 0; row < H; row++) {
        let z = weights[bm + row];
        const w = at + row * MSG;
        for (let col = 0; col < MSG; col++) z += weights[w + col] * msgIn[col];
        const a = portable.tanh(z);
        const gz = gM[i * H + row] * inv * (1 - a * a);
        grad[bm + row] += gz;
        for (let col = 0; col < MSG; col++) { grad[w + col] += gz * msgIn[col]; gIn[col] += weights[w + col] * gz; }
      }
      for (let row = 0; row < H; row++) { gPrev[hi + row] += gIn[row]; gPrev[hj + row] += gIn[H + row]; }
    }
    gH = gPrev;
  }
  for (let i = 0; i < n; i++) {
    const o = i * H, x = i * F;
    for (let row = 0; row < H; row++) {
      const y = pass.h[0][o + row];
      const gz = gH[o + row] * (1 - y * y);
      grad[BIN + row] += gz;
      const w = row * F;
      for (let col = 0; col < F; col++) grad[w + col] += gz * graph.features[x + col];
    }
  }
  return { loss, meanDistance: distance / n };
}

let shipped: Float64Array | undefined;

/** The weights shipped with feynjs. An empty file is an all-zero network. */
export function shippedWeights(): Float64Array {
  if (shipped) return shipped;
  if (GNN_WEIGHTS.length === 0) shipped = new Float64Array(gnnWeightCount());
  else if (GNN_WEIGHTS.length !== gnnWeightCount()) throw new Error(`gnn weights: ${GNN_WEIGHTS.length}, expected ${gnnWeightCount()}`);
  else shipped = Float64Array.from(GNN_WEIGHTS);
  return shipped;
}
