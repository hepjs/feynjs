/**
 * The shape of the graph-network layout. Changing a number here changes the weight file:
 * keep feature order aligned with the published weights.
 *
 * Each point carries `GNN_FEATURES` numbers read off the diagram before any geometry, plus
 * where the column start put it. A message along a line carries `GNN_EDGE` numbers. Hidden
 * width and depth are fixed so the shipped weights stay one array.
 */
export const GNN_FEATURES = 18;
export const GNN_HIDDEN = 24;
export const GNN_EDGE = 6;
export const GNN_LAYERS = 3;

/**
 * One point's `GNN_FEATURES` numbers, in the order the shipped weights were fit to.
 * Do not reorder: a different order is a different network.
 *
 * `degree` counts line ends at the point, divided by 4, so a line from a point to itself
 * counts twice. The message mean counts that line once.
 */
export const FEATURE = {
  time: 0,
  external: 1,
  blob: 2,
  field: 3,
  nucleus: 4,
  degree: 5,
  fermion: 6,
  wavy: 7,
  heavy: 8,
  dashed: 9,
  spine: 10,
  loop: 11,
  hadron: 12,
  order: 13,
  massive: 14,
  offShell: 15,
  initX: 16,
  initY: 17,
} as const;

/** One diagram as the network sees it. Indices follow `ids`. */
export interface GnnGraph {
  n: number;
  /** `n` by `GNN_FEATURES`, row-major */
  features: Float64Array;
  /** column start, layout frame: x across, y down, in line lengths. Vertex y is this divided by rowOverRank */
  init: Float64Array;
  /** directed messages, one way along each line and back (a line from a point to itself once) */
  recv: Int32Array;
  send: Int32Array;
  /** +1 when the message follows the line as written, -1 against it, 0 on a line from a point to itself */
  dir: Float64Array;
  /** which line, as a row of `edgeFeat` */
  msgEdge: Int32Array;
  /** one row of `GNN_EDGE` per undirected line */
  edgeFeat: Float64Array;
  /** messages arriving at each point */
  degree: Int32Array;
  ids: string[];
}
