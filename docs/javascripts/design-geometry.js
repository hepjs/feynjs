// One SVG step on both axes keeps cells square even when the DSL units differ.
export const densities = [5, 10, 20];
export const defaultDensity = 10;
export function engineeringGrid(box, unitX = 52, density = defaultDensity) {
  const { x, y, width, height } = box;
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0)
    throw Error("No usable drawing frame.");
  const step = unitX / density;
  if (!densities.includes(density) || !Number.isFinite(step) || step <= 0)
    throw Error("No usable grid spacing.");
  return { x, y, width, height, step };
}

// Anchor both axes at the source origin. Limit path size for extreme viewBoxes.
export function gridPaths({ x, y, width, height, step }) {
  const major = [], minor = [];
  const stride = Math.max(width, height) / step > 2000
    ? 5 * Math.ceil(Math.max(width, height) / (step * 10000)) : 1;
  function lines(start, span, path) {
    const first = Math.ceil(start / step / stride - 1e-8);
    const last = Math.floor((start + span) / step / stride + 1e-8);
    if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return;
    for (let i = first; i <= last; i++) {
      const index = i * stride;
      (index % 5 ? minor : major).push(path(index * step));
    }
  }
  lines(x, width, u => `M${u} ${y}v${height}`);
  lines(y, height, v => `M${x} ${v}h${width}`);
  return { major: major.join(""), minor: minor.join("") };
}

export function toSource({ x, y }, unit) {
  return [x / unit.x, -y / unit.y || 0];
}
export function toSvg([x, y], unit) {
  return { x: x * unit.x, y: -y * unit.y || 0 };
}

// Ties go left or up. Keyboard nudges preserve the other coordinate.
export function snap({ step }, point, dx = 0, dy = 0) {
  function axis(value, direction) {
    const k = value / step;
    // A saved pin is rounded to six source decimals. Skip its own line on reload.
    const index = direction > 0 ? Math.floor(k + 1e-5) + 1 :
      direction < 0 ? Math.ceil(k - 1e-5) - 1 : Math.ceil(k - 0.5 - 1e-8);
    return index * step || 0;
  }
  return { x: dy ? point.x : axis(point.x, dx), y: dx ? point.y : axis(point.y, dy) };
}

const number = String.raw`-?(?:\d+\.?\d*|\.\d+)`;
const pin = new RegExp(String.raw`^(\s*([\w']+)(?:\s*\[.*\])?\s+at\s*\(\s*)(${number})(\s*,\s*)(${number})\s*\)\s*$`);
function separateStatements(line) {
  let depth = 0;
  for (const char of line) {
    if ("[({".includes(char)) depth++;
    if ("])}".includes(char)) depth--;
    if (depth === 0 && /[,;]/.test(char)) return true;
  }
  return depth !== 0;
}

// parse() is authoritative about identity and constraints. Only index the
// exact numeric tokens we can replace safely in the original source.
export function inspect(src, model, parse) {
  if (/^\s*---/m.test(src)) throw Error("Open one panel without its --- caption to edit its points.");
  if (!model?.vertices.length || !src.trim()) throw Error("Start with a valid diagram with named points.");
  if (![model.unit.x, model.unit.y].every(n => Number.isFinite(n) && n > 0)) throw Error("Missing layout units.");
  const pins = new Map();
  const lines = src.split("\n");
  lines.forEach((raw, index) => {
    const line = raw.replace(/\r$/, "").replace(/(^|\s)(%|\/\/|#).*$/, "");
    if (!line.trim()) return;
    if (line.includes(">")) throw Error("Process notation creates automatic point IDs. Use named edges to position points.");
    if (separateStatements(line)) throw Error("Write one statement per line before editing.");
    if (/\b(?:above|below|left|right)\s*=\s*(?:[^,\]]*\s)?of\b/i.test(line))
      throw Error("Relative positions must be edited in Source.");
    if (!/\bat\s*\(/.test(line)) return;
    const match = pin.exec(line);
    if (!match) throw Error("Use absolute positions such as a at (1, 0), without units.");
    const [, prefix, id, x, comma, y] = match;
    if (pins.has(id)) throw Error(`Point ${id} has more than one position.`);
    pins.set(id, { index, prefix, x, comma, y, suffix: raw.slice(prefix.length + x.length + comma.length + y.length) });
  });
  const { vertices, directives } = parse(src);
  const engine = (directives.layout || "default").toLowerCase();
  if (!["default", "v2", "manual"].includes(engine)) throw Error("Choose Forces or Manual before positioning points.");
  if (["view", "vertical", "horizontal", "vertical'", "horizontal'", "rotate", "projection", "inline"].some(key => key in directives))
    throw Error("Remove view or orientation transforms to edit positions.");
  const start = new Map();
  for (const v of model.vertices) {
    if (![v.x, v.y].every(Number.isFinite) || !vertices.has(v.id) || !/^[\w']+$/.test(v.id) || start.has(v.id))
      throw Error("Each editable point needs a unique name and a position.");
    const fixed = vertices.get(v.id).fixed;
    const row = pins.get(v.id);
    if (!!fixed !== !!row || (row && (fixed.x !== +row.x || fixed.y !== +row.y)))
      throw Error(`Point ${v.id} has a generated or relative position. Edit it in Source.`);
    const coord = fixed ? [fixed.x, fixed.y] : v.at;
    if (!Array.isArray(coord) || coord.length !== 2 || !coord.every(Number.isFinite))
      throw Error("Missing source coordinates.");
    coord.forEach(decimal);
    start.set(v.id, coord);
  }
  if (vertices.size !== start.size || [...pins.keys()].some(id => !start.has(id))) throw Error("The rendered points do not match Source.");
  return { src, lines, pins, start, model };
}

export function decimal(n) {
  if (!Number.isFinite(n) || Math.abs(n) > 1e6) throw Error("Use finite coordinates between −1000000 and 1000000.");
  return String(+n.toFixed(6));
}
export function patch(base, moves, hold) {
  const lines = base.lines.slice(), additions = [], edits = [], targets = new Map();
  for (const [id, point] of moves) {
    if (!base.start.has(id)) throw Error("Unknown point.");
    if (point.some((n, i) => decimal(n) !== decimal(base.start.get(id)[i]))) targets.set(id, point);
  }
  if (!targets.size) return { src: base.src, edits, added: 0, targets };
  if (hold) for (const [id, point] of base.start) if (!targets.has(id)) targets.set(id, point);
  for (const [id, point] of targets) {
    const row = base.pins.get(id);
    let [x, y] = point.map(decimal);
    if (row) {
      if (decimal(+row.x) === x) x = row.x;
      if (decimal(+row.y) === y) y = row.y;
      if (x === row.x && y === row.y) continue;
      lines[row.index] = row.prefix + x + row.comma + y + row.suffix;
    } else additions.push(`${id} at (${x}, ${y})`);
    edits.push(`${id} at (${x}, ${y})`);
  }
  const nl = base.src.includes("\r\n") ? "\r\n" : "\n";
  let src = lines.join("\n");
  if (additions.length) src += (src.endsWith("\n") ? "" : nl) + additions.join(nl) + (src.endsWith("\n") ? nl : "");
  return { src, edits, added: additions.length, targets };
}

function topology(model) {
  const vertices = model.vertices.map(v => JSON.stringify([v.id, v.role, v.particle])).sort();
  const edges = model.edges.map(e => JSON.stringify([e.from, e.to, e.particle, e.line])).sort();
  return JSON.stringify([vertices, edges]);
}
export function validate(base, result, targets) {
  if (!result || topology(base.model) !== topology(result)) throw Error("Diagram connectivity changed. Nothing was saved.");
  for (const v of result.vertices) {
    const wanted = targets.get(v.id) ?? (base.pins.has(v.id) && base.start.get(v.id));
    const actual = toSource(v, result.unit);
    if (!actual.every(Number.isFinite) || (wanted && wanted.some((n, i) => Math.abs(n - actual[i]) > 0.01000001)))
      throw Error(`Layout moved ${v.id} outside the 0.01 tolerance. Nothing was saved.`);
  }
}

// Use the installed Grid pass as a temporary solver. The resulting source
// always starts from the original Force/Manual text, never this scratch input.
export function arrange(base, kind, renderModel) {
  if (!["square", "iso"].includes(kind)) throw Error("Unknown grid.");
  if (base.pins.size === base.start.size) return new Map();
  const grid = renderModel(base.src + "\nlayout: grid\ngrid: " + kind);
  // Some Grid post-processing extends external legs. Ignore its suggestions
  // for authored pins and validate those against the final Force render.
  if (topology(base.model) !== topology(grid)) throw Error("Grid changed the diagram.");
  return new Map(grid.vertices.filter(v => !base.pins.has(v.id)).map(v => [v.id, toSource(v, grid.unit)]));
}
