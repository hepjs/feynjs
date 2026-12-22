import { test } from "node:test";
import assert from "node:assert/strict";
import { gnnAddGrad, gnnEvaluate, gnnPositions, gnnWeightCount, gnnWeightName } from "../src/engines/gnn/net.ts";
import { FEATURE, GNN_EDGE, GNN_FEATURES } from "../src/engines/gnn/spec.ts";
import type { GnnGraph } from "../src/engines/gnn/spec.ts";
import { GNN_WEIGHTS } from "../src/engines/gnn/weights.ts";
function mulberry(seed: number): () => number {
  let state = seed >>> 0;
  return () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296);
}

function unitGaussian(rand: () => number): number {
  const u = Math.max(1e-12, rand()), v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** A chain, a line from the middle point to itself, and one point no line reaches. */
function chain(): GnnGraph {
  const rand = mulberry(11);
  const n = 4;
  const features = new Float64Array(n * GNN_FEATURES);
  for (let i = 0; i < features.length; i++) features[i] = (rand() - 0.5) * 0.8;
  return {
    n, features, init: Float64Array.from([0, -0.4, 1, 0.1, 2, 0.3, 3, -0.2]),
    recv: Int32Array.from([1, 0, 2, 1, 1]), send: Int32Array.from([0, 1, 1, 2, 1]),
    dir: Float64Array.from([1, -1, 1, -1, 0]), msgEdge: Int32Array.from([0, 0, 1, 1, 2]),
    edgeFeat: Float64Array.from({ length: 3 * GNN_EDGE }, () => (rand() > 0.5 ? 1 : 0)),
    degree: Int32Array.from([1, 3, 1, 0]), ids: ["i", "a", "f", "z"],
  };
}

test("zero weights leave every point on the column start", () => {
  const graph = chain();
  const placed = gnnPositions(graph, new Float64Array(gnnWeightCount()));
  for (let i = 0; i < placed.length; i++) assert.equal(placed[i], graph.init[i]);
});

test("the network's gradient matches a centred difference", { timeout: 120000 }, () => {
  const graph = chain();
  const rand = mulberry(3);
  const weights = new Float64Array(gnnWeightCount());
  for (let i = 0; i < weights.length; i++) weights[i] = unitGaussian(rand) * 0.05;
  const target = Float64Array.from(graph.init);
  for (let i = 0; i < target.length; i++) target[i] += (rand() - 0.5) * 0.6;
  const grad = new Float64Array(weights.length);
  const { loss } = gnnAddGrad(graph, weights, target, grad);
  assert.ok(Number.isFinite(loss) && loss > 0);
  let energy = 0;
  for (const g of grad) energy += g * g;
  assert.ok(energy > 1e-8, "the gradient is zero everywhere");
  const eps = 1e-5;
  let worst = 0, where = "";
  for (let k = 0; k < weights.length; k++) {
    weights[k] += eps;
    const up = gnnEvaluate(graph, weights, target);
    weights[k] -= 2 * eps;
    const down = gnnEvaluate(graph, weights, target);
    weights[k] += eps;
    const numeric = (up - down) / (2 * eps);
    const diff = Math.abs(numeric - grad[k]);
    const scale = Math.max(Math.abs(numeric), Math.abs(grad[k]), 1e-3);
    const miss = diff / scale;
    if (miss > worst) { worst = miss; where = `${gnnWeightName(k)} analytic ${grad[k]} numeric ${numeric}`; }
  }
  assert.ok(worst < 1e-3, `gradient off by ${worst} at ${where}`);
});

test("the graph network ships a fit", () => {
  assert.equal(GNN_WEIGHTS.length, gnnWeightCount());
  assert.ok(GNN_WEIGHTS.some((w) => w !== 0), "weights are still the empty file");
});

test("every weight has one name", () => {
  const names = new Set<string>();
  for (let i = 0; i < gnnWeightCount(); i++) {
    const name = gnnWeightName(i);
    assert.equal(name.startsWith("out of range"), false, name);
    assert.equal(names.has(name), false, name);
    names.add(name);
  }
  assert.equal(gnnWeightName(gnnWeightCount()), `out of range ${gnnWeightCount()}`);
  assert.ok(GNN_WEIGHTS.every((w) => Number.isFinite(w)));
});
