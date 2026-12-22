// Frozen vocabulary. A relation binds geometry plus the source object for facts.
// Shared by the schema generator and the opt-in topology compiler.
export type Unit = "scalar" | "bool" | "lu" | "deg";
export type Slot = "point" | "ray" | "axis" | "obstacle" | "segment" | "path" | "set";
type Relation = { slots: Record<string, Slot>; features: string[]; facts: Record<string, Unit> };
const words = (s: string) => s.split(" ");
const of = <T extends string>(names: string, type: T): Record<string,T> =>
  Object.fromEntries(words(names).map(k => [k,type]));
const points = (names: string) => of(names,"point");
const flags = (names: string) => of(names,"bool");
function relation(slots: Relation["slots"], features: string, facts: Relation["facts"] = {}): Relation {
  return { slots, features: words(features), facts };
}
export const relations = {
  graph: relation({ vertices:"set" }, "empty grouped pinned"),
  vertex: relation(points("vertex"), "fixed incoming outgoing internal"),
  layer: relation({ members:"set" }, "incoming outgoing listed"),
  edge: relation(points("a b early late root end"), "atRest field elastic cap timed ordered beamLevel reversedBeam produced hub grouped excluded guide parallel self object", {
    ...flags("leg flexibleLeg cascadeProduct intoLoop givenOff split shower heavyInternal beamHub wideDecay fermionDecay freeLeg intoHub between intoRun virtual intermediate emitted deeper wide light"),
    ...of("stretch depth heavyAhead products","scalar"), rim:"lu",
  }),
  fork: relation({ ...points("parent root left right leaf carrier middle end inner outer origin"), axis:"ray", ray:"ray" },
    "comparable forward matching shower ranked rail emitted massiveParent internalParent binary externalLeaf internalCarrier distinct grouped loop heavyParent heavyLeaf heavyCarrier realToVirtual",
    { ...flags("twins outer lone resonance"), outside:"scalar" }),
  branchPair: relation({ ...points("left right"), axis:"axis" }, "hub mirrored listed complete", flags("strong")),
  edgePair: relation({ a:"segment", b:"segment" }, "divergent", {
    sameBranch:"bool", startGap:"lu", overlap:"lu", maxDepth:"scalar",
  }),
  geometry: relation({...points("a b c d e f"),members:"set",others:"set",extra:"set"},
    "continuation deflection spread bundle shower cone mirror horizontal axial flexible planar terminal arcAxis arcLine apex polygon rightAngles semicircle column pitch orderedGap centred envelope envelopes capGap railSpan away leftArc outerArc behind combined separation detached",
    {...of("factor position count","scalar"),reach:"lu",...flags("outer")}),
  fan: relation({root:"point",rays:"set",cluster:"set"},"radial incident",{passing:"bool",idealGap:"deg",wideCount:"scalar"}),
  neighbours: relation(points("left root right"), "radial incident opening", {
    passing:"bool", cascade:"bool", idealGap:"deg", wideCount:"scalar", openingScale:"scalar",
  }),
  obstaclePair: relation({ a:"obstacle", b:"obstacle" }, "independent apex segments labelA labelB"),
  chain: relation(points("start pivot end"), "intoHub carrier rail railLevel annihilation arc", {
    toward:"scalar", incomingDeg:"deg", remaining:"scalar",
  }),
  spine: relation({ ...points("a b root end"), ray:"ray" }, "exchange fan soleProduct heavy loop grouped", {
    fan:"bool", lean:"scalar",
  }),
  cycle: relation({ ...points("a b left root right centre member"), ray:"ray", run:"path", path:"path" },
    "arc polygon singleExit fedTriangle grouped", { box:"bool", radius:"lu", corner:"deg" }),
  group: relation({ ...points("a b"), normal:"ray", members:"set" }, "column adjacent separate incoming outgoing twoCap"),
  pair: relation({ ...points("a b root middle centre member from inside outside"), axis:"axis", normal:"ray", pair:"set" },
    "conjugate incoming siblings outgoing nested curved exchange preferred listed commonDecay", { scattered:"bool", population:"scalar", radius:"lu" }),
  scatter: relation({ ...points("from to before vertex after target"), normal:"ray" }, "beam target"),
};
export const tags = {
  vertex: words("hub field target nucleus"),
  edge: words("fermion boson massive light heavy virtual object conjugate particle antiparticle wide radiation dashed bridge coil"),
  group: words("cap ellipse"),
};
export const parameters: Record<string,Unit> = {
  ...of("maxLean wideLean lightFermionLean alignSteepest alignLevel minAngle scatterAngle heavyTurn givenOffTurn susyOpening convergeLeeway pairOpening decayOpening","deg"),
  ...of("lineLength legLength alignGap margin vertexPad hadronSpacing mesonGap convergeReach","lu"),
  ...flags("planeFirst alignFinalStates"),
  ...of("length legGive alignStretch evenAngles timeFlow timeOrder clearance uprightExchange beamsScatter mirror passThroughEvenness beams finalPlane stageShrink smallestLegStage lightOutside heavyCarriesOn givenOffLength givenOffSide offShellFlow emittedFlow givenOffFlow beamsMirror susyProductLength susyProductHold restLevel equalProducts deeperFlow forwardFork heavyFlow depthEase noConverging hadron rail blobBeamLength blobBeamFlow settle loop loopLeg loopUpright pairTogether","scalar"),
};
const sig = (output: Unit, ...inputs: Slot[][]) => ({ inputs, output });
const pp: Slot[] = ["point","point"], ppp: Slot[] = [...pp,"point"], ppr: Slot[] = [...pp,"ray"];
export const measurements = {
  distance: sig("lu",pp), deltaX: sig("lu",pp), deltaY: sig("lu",pp),
  alignment: sig("scalar",ppp),
  deflection: sig("deg",ppp),
  reflectedTurn: sig("scalar",ppp),
  orientedBearing: sig("deg",[...pp,...pp]),
  fanSine: sig("scalar",["point","set"],["point","set","point"]),
  orderedAngles: sig("deg",["point","point","set"]),
  lengthSpread: sig("lu",["point","set"]),
  angularPitch: sig("deg",["point","set"]),
  meanBearing: sig("deg",["point","set"]),
  polygonAngle: sig("deg",ppp),
  axisError: sig("scalar",["set"]),
  nearestVertical: sig("scalar",["set"]),
  arcError: sig("lu",["point","point","set"]),
  apexGap: sig("lu",["point","point","set","set"]),
  spacingError: sig("lu",["set"]),
  orderedGap: sig("lu",[...pp,...pp]),
  meanGap: sig("lu",["point","set"]),
  envelopeGap: sig("lu",["set","set"]),
  envelopePair: sig("lu",["set","set","set"]),
  endAlong: sig("lu",[...pp,...pp]),
  endAcross: sig("lu",[...pp,...pp]),
  signedOffset: sig("lu",[...ppp,"set"]),
  apexError: sig("lu",ppp),
  outerError: sig("lu",[...ppp,"set"]),
  centreGap: sig("lu",ppp),
  meanOffset: sig("lu",[...pp,"set"]),
  radialGap: sig("lu",ppp),
  nearestEnvelope: sig("lu",["set","set"]),
  circularGaps: sig("deg",["point","set"]),
  angle: sig("deg",ppp), bearing: sig("deg",pp), angleGap: sig("deg",ppp), turn: sig("deg",ppp),
  cosine: sig("scalar",pp,ppr,[...pp,...pp]), sine: sig("scalar",pp,ppp,ppr,[...pp,...pp]),
  cosineSum: sig("scalar",[...pp,...pp]), lengthDiff: sig("lu",ppp),
  clearance: sig("lu",["obstacle","obstacle"],pp),
  reflection: sig("lu",[...pp,"axis"],ppr,[...ppr,"point"]), parallelGap: sig("lu",ppr),
  tangentError: sig("scalar",["path","path"]), centroidOffset: sig("lu",["point","set"]),
  radiusError: sig("lu",pp), closing: sig("lu",["segment","segment"]), directionError: sig("scalar",ppr),
};
export const actions: Record<string, string[]> = {
  pin:["vertex"], tie:words("edge cycle spine chain group"), seed:["graph"],
  "solve.all":["graph"], "solve.prefix":["layer"], restart:["graph"], regularize:["cycle"],
  "flip.inside":["fork"], "flip.inversions":["branchPair","layer"], mirror:["branchPair"], squarePair:["pair"],
  alignEnds:["layer"], "permute.incoming":["pair"], "permute.outgoing":["layer","pair"],
  "route.circumcircle":["pair"], "route.semicircle":["cycle"], "route.parallel":["edge"],
  "route.self":["edge"], "route.hidden":["edge"], separate:["graph"], snap:["graph"], extend:["edge"], orient:["graph"],
};
export const protocol = {
  schemaVersion:1, id:"urn:feynjs:layout:1", operators:"1.0.0",
  coordinates:{ external:"pt", y:"up", internal:"lu", internalY:"down", lu:"pt / pitch", angles:"deg",
    angularResidual:"rad", range:"[-pi,pi)" },
  relations, tags, parameters, measurements, actions,
  dynamicFacts: words("outside toward incomingDeg startGap overlap radius lean"),
  missing:{ selector:"no-match", operand:"INVALID_INPUT", nonFinite:"NUMERIC_ERROR" },
  derivatives:{ default:"bound dependencies", active:"union minus pinned axes", step:"forward" },
  postfix:{ unary:words("abs sinDeg cosDeg tanDeg deg lu"), binary:words("+ - * / min max pow"), ternary:["choose"] },
  losses:words("square floor ceiling absoluteCeiling linear saturate"),
  limits:{ expression:128, samples:32, pipeline:128, replay:1, terms:1000000, solves:1000000,
    candidates:1000000, totalIterations:1000000, trace:65536 },
};
