// Shared constants for schema generation and conformance tools only.
export const limits = {
  documentBytes: 8*1024*1024, sceneBytes: 32*1024*1024, jsonDepth: 64, depth:32,
  repeat:64, leaves:100000, clips:32, segments:1000000, glyphs:65536, mathDepth:32,
  subdivisions:32, coordinate:1e7,
};
export const errors = [
  "INVALID_DOCUMENT", "UNSUPPORTED_VERSION", "DUPLICATE_ID", "MISSING_REF", "INPUT_MISMATCH",
  "MISSING_SLOT", "CYCLE", "INVALID_SELECTOR", "AMBIGUOUS_BINDING", "MISSING_BINDING",
  "INVALID_GEOMETRY", "LIMIT_EXCEEDED", "INVALID_SCENE", "UNSUPPORTED_FEATURE",
  "MISSING_FONT", "MISSING_GLYPH", "INVALID_TEXT", "RESOURCE_MISMATCH",
] as const;
export const protocol = {
  schemaVersion:1, id:"urn:feynjs:render:1", operators:"1.0.0",
  entries:{
    compile:{ inputs:["job","library","theme","resources"], output:"scene" },
    shape:{ inputs:["shapeRequest"], output:"shapeResult" },
    replay:{ inputs:["scene"], output:"backend" },
  },
  unit:"pt", inchesPerUnit:"1/72", y:"up", rotation:"ccw-deg", number:"binary64",
  order:["z","callIndex","depthFirst","repeatIndex"],
  identity:["panel","call","part"], selection:["panel","owner"],
  input:{
    stroke:["path","region"], fill:["region"], shape:["point"], text:["point"],
    use:["point","path","region"], place:["path"],
  },
  profiles:["solid","dash","dot","wave","coil"],
  geometry:{ at:"normalized-arclength", normal:"left", knot:"outgoing", terminal:"incoming",
    periodCount:"max(1,floor(length/period+0.5))", pathErrorPt:0.001, lengthErrorPt:0.0001,
    matrixOrder:["parent","anchor","transform","step^k"] },
  paint:{ space:"sRGB", fillRule:"nonzero", cap:"round", join:"round", miterLimit:4, opacity:1 },
  resources:{ digest:"sha256", network:false, extension:"closed", shaper:"outline-v1", fallback:false },
  errors, limits,
} as const;
