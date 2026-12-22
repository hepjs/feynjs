import {
  arrange, decimal, defaultDensity, densities, engineeringGrid, gridPaths, inspect, patch, snap, toSource, toSvg, validate
} from "./design-geometry.js";

// Guides stay in SVG coordinates. Handles and the origin cross keep their screen size.
function guides(svg, grid, model, selected, editable) {
  svg.querySelectorAll(".dm-grid, .dm-points").forEach(el => el.remove());
  const { x, y, width, height } = grid;
  const matrix = svg.getScreenCTM();
  const scale = matrix && Math.hypot(matrix.a, matrix.b) || 1;
  const el = (name, attrs) => {
    const node = document.createElementNS(svg.namespaceURI, name);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  };
  const under = el("g", { class: "dm-grid", "aria-hidden": true });
  const { major, minor } = gridPaths(grid);
  under.append(el("path", { class: "dm-minor", d: minor }), el("path", { class: "dm-major", d: major }));
  const r = 5 / scale;
  if (x <= 0 && x + width >= 0 && y <= 0 && y + height >= 0)
    under.append(el("path", { class: "dm-origin", d: `M${-r} 0H${r}M0 ${-r}V${r}` }));
  svg.prepend(under);
  if (!editable) return;
  const over = el("g", { class: "dm-points" });
  for (const v of model.vertices) {
    const active = v.id === selected;
    const group = el("g", { "data-point": v.id, class: active ? "dm-selected" : "" });
    if (active) group.append(el("path", { d: `M${x} ${v.y}h${width}M${v.x} ${y}v${height}` }));
    const at = { cx: v.x, cy: v.y };
    group.append(el("circle", { ...at, r: (active ? 6 : 4) / scale }),
      el("circle", { ...at, r: 12 / scale, class: "dm-hit" }));
    over.append(group);
  }
  svg.append(over);
}

function render(src) {
  const template = document.createElement("template");
  template.innerHTML = feynjs.render(src, { model: true, idPrefix: "pg" });
  const svg = template.content.firstElementChild;
  const metadata = svg.querySelector("metadata.feynjs-model");
  if (!metadata) throw Error("Cannot verify these positions.");
  return { svg, model: JSON.parse(metadata.textContent) };
}

const options = (numbers, chosen) => numbers.map(n => `<option ${n === chosen ? "selected" : ""}>${n}</option>`).join("");
function inspector() {
  const panel = document.createElement("aside");
  panel.className = "pg-library dm-panel";
  panel.setAttribute("aria-label", "Design inspector");
  panel.innerHTML = `
    <div class="pg-head">Design<span class="pg-space"></span><button type="button" data-revert disabled>Undo edit</button></div>
    <div class="dm-scroll">
      <section>
        <div class="dm-caption">Engineering grid</div>
        <label>Cells per X unit<select name="density">${options(densities, defaultDensity)}</select></label>
        <label class="dm-snap"><input type="checkbox" name="snap" checked>Snap to grid</label>
      </section>
      <section class="dm-read" hidden>
        <div class="dm-caption">Read only</div>
        <div role="status"></div><button type="button" data-example>Open editable example</button>
      </section>
      <section class="dm-edit">
        <div class="dm-caption">Position</div>
        <label>Point<select name="point"></select></label>
        <div class="dm-meta"></div>
        <div class="dm-pair">
          <label>X<input type="number" name="x" step="any" required></label>
          <label>Y<input type="number" name="y" step="any" required></label>
        </div>
        <div class="dm-delta"></div>
        <label>Other points<select name="policy"><option value="hold">Hold others</option><option value="free">Allow reflow</option></select></label>
      </section>
      <section class="dm-edit">
        <div class="dm-caption">Arrange free points</div>
        <div class="dm-pair"><button type="button" data-arrange="square">Square</button><button type="button" data-arrange="iso">Isometric</button></div>
        <button type="button" data-arrange="grid">Snap all to grid</button>
      </section>
      <section class="dm-edit">
        <div class="dm-caption">Source changes</div>
        <div class="dm-summary"></div><div class="dm-lines"></div>
      </section>
    </div>
    <div class="dm-actions"><button type="button" data-cancel>Cancel</button><button type="button" data-apply disabled>Apply</button></div>`;
  return panel;
}

export function startDesign({ root, signal, stage, drawing, source, model, fit, say, example, finish }) {
  const src = source.value, original = drawing.querySelector("svg");
  const frame = original?.viewBox.baseVal;
  const box = frame && { x: frame.x, y: frame.y, width: frame.width, height: frame.height };
  let base, reason;
  try { base = inspect(src, model, feynjs.parse); }
  catch (error) { reason = error.message; }
  const panel = inspector(), $ = selector => panel.querySelector(selector);
  const point = $('[name="point"]'), x = $('[name="x"]'), y = $('[name="y"]');
  const policy = $('[name="policy"]'), snapOn = $('[name="snap"]');
  const library = root.querySelector(".pg-library"), body = root.querySelector(".pg-body");
  const collapsed = body.classList.contains("pg-hide-right");
  const feedback = root.querySelector(".pg-hint"), hover = root.querySelector(".pg-hover");
  const previousHint = feedback.textContent;
  let svg = original, current = model, grid;
  const session = new AbortController();
  const on = (element, type, fn, capture = false) =>
    element.addEventListener(type, fn, { capture, signal: session.signal });
  let state = { moves: new Map(), hold: true };
  const undo = [];
  let drag = null, frameId = 0, invalid = false;
  const dirty = () => !!(drag || invalid || state.moves.size);
  const fields = [x, y];
  let lastText = null;

  function resize() {
    if (!svg || !grid) return;
    fit();
    guides(svg, grid, current, point.value, !!base);
  }
  function refreshGrid() {
    if (!box) return;
    grid = engineeringGrid(box, model?.unit?.x, +$('[name="density"]').value);
    resize();
  }
  function coordinates(id) {
    return state.moves.get(id) ?? (base.pins.has(id) || state.hold || !state.moves.size
      ? base.start.get(id) : current.vertices.find(v => v.id === id).at);
  }
  function readout(typing) {
    if (!base) return;
    const id = point.value, coord = coordinates(id);
    const vertex = current.vertices.find(v => v.id === id);
    $(".dm-meta").textContent = (vertex.role || "internal") + (base.pins.has(id) ? " · pinned in source" : " · automatic");
    fields.forEach((field, i) => { if (field !== typing) field.value = decimal(coord[i]); });
    const delta = coord.map((n, i) => decimal(n - base.start.get(id)[i]));
    $(".dm-delta").textContent = `Δx ${delta[0]}  ·  Δy ${delta[1]}`;
  }
  function showDraft(draft) {
    $("button[data-apply]").disabled = !draft.edits.length || invalid;
    $("[data-revert]").disabled = !undo.length;
    notice.textContent = draft.edits.length
      ? `Draft · ${draft.added} new pin${draft.added === 1 ? "" : "s"}`
      : "Draft";
    $(".dm-summary").textContent = draft.edits.length ?
      `${draft.added} new · ${draft.edits.length - draft.added} updated` : "No changes";
    const text = draft.edits.join("\n");
    if (text !== lastText) $(".dm-lines").textContent = lastText = text;
  }
  function checked(next) {
    if (source.value !== src) throw Error("Source changed. Cancel Design and reopen it.");
    const draft = patch(base, next.moves, next.hold);
    const view = render(draft.src);
    validate(base, view.model, draft.targets);
    return { draft, ...view };
  }
  function error(message) {
    invalid = true;
    $("[data-apply]").disabled = true;
    $("[data-revert]").disabled = false;
    say(message, true);
  }
  function preview(next, record = true, typing) {
    try {
      const view = checked(next);
      if (record) undo.push(state);
      state = next;
      invalid = false;
      policy.value = state.hold ? "hold" : "free";
      svg = view.svg;
      current = view.model;
      svg.setAttribute("viewBox", original.getAttribute("viewBox"));
      for (const attr of ["width", "height"]) svg.setAttribute(attr, original.getAttribute(attr));
      for (const attr of ["w", "h"]) if (original.dataset[attr]) svg.dataset[attr] = original.dataset[attr];
      drawing.replaceChildren(svg);
      resize();
      readout(typing);
      showDraft(view.draft);
      say("");
      return true;
    } catch (err) {
      error(err.message);
      return false;
    }
  }
  function move(id, coord, record = true, typing) {
    const moves = new Map(state.moves);
    if (coord.every((n, i) => decimal(n) === decimal(base.start.get(id)[i]))) moves.delete(id);
    else moves.set(id, coord);
    return preview({ ...state, moves }, record, typing);
  }
  function revert() {
    if (drag) return cancelDrag();
    if (invalid && base) preview(state, false);
    else if (undo.length) preview(undo.pop(), false);
  }
  function close(next, note) {
    if (session.signal.aborted) return;
    cleanup();
    finish(next, note);
  }
  function cleanup() {
    if (session.signal.aborted) return;
    session.abort();
    cancelAnimationFrame(frameId);
    if (drag && stage.hasPointerCapture(drag.pointer)) stage.releasePointerCapture(drag.pointer);
    signal.removeEventListener("abort", cleanup);
    panel.replaceWith(library);
    root.classList.remove("pg-designing");
    body.classList.toggle("pg-hide-right", collapsed);
    feedback.textContent = previousHint;
    source.readOnly = false;
    stage.removeAttribute("tabindex");
    stage.removeAttribute("aria-label");
    for (const el of disabled) el.disabled = false;
    notice.remove();
    style.remove();
  }

  // Capture on the stable stage, never on a handle that a preview replaces.
  function local(e) {
    return new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
  }
  function select(id) {
    point.value = id;
    readout();
    guides(svg, grid, current, id, true);
  }
  function begin(e) {
    const id = e.target.closest("[data-point]")?.dataset.point;
    if (!id || drag || e.button !== 0) return;
    e.preventDefault();
    const pos = local(e), start = current.vertices.find(v => v.id === id);
    drag = { pointer: e.pointerId, before: state, id, dx: start.x - pos.x, dy: start.y - pos.y,
      clientX: e.clientX, clientY: e.clientY };
    stage.setPointerCapture(e.pointerId);
    stage.focus({ preventScroll: true });
    select(id);
  }
  function flush() {
    frameId = 0;
    if (!drag?.pending) return;
    const { pending, id } = drag;
    drag.pending = null;
    if (move(id, toSource(pending, current.unit), false)) {
      feedback.textContent = (drag.snap ? "Grid" : "Free") + " · " + id + " at (" + x.value + ", " + y.value + ")";
    }
  }
  function track(e) {
    if (drag?.pointer !== e.pointerId) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.clientX, e.clientY - drag.clientY) < 2) return;
    drag.moved = true;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    const pos = local(e), target = { x: pos.x + drag.dx, y: pos.y + drag.dy };
    drag.snap = snapOn.checked && !e.altKey;
    drag.pending = drag.snap ? snap(grid, target) : target;
    if (!frameId) frameId = requestAnimationFrame(flush);
  }
  function end(e) {
    if (drag?.pointer !== e.pointerId) return;
    if (drag.lastX !== e.clientX || drag.lastY !== e.clientY) track(e);
    cancelAnimationFrame(frameId);
    flush();
    const before = drag.before;
    drag = null;
    feedback.textContent = help;
    if (state !== before) undo.push(before);
    $("[data-revert]").disabled = !undo.length;
  }
  function cancelDrag() {
    if (!drag) return;
    const { pointer, before } = drag;
    drag = null;
    feedback.textContent = help;
    cancelAnimationFrame(frameId);
    frameId = 0;
    if (stage.hasPointerCapture(pointer)) stage.releasePointerCapture(pointer);
    preview(before, false);
  }
  function keys(e) {
    if (e.defaultPrevented || root.querySelector("dialog[open]")) return;
    if (e.key === "Escape") {
      e.preventDefault();
      if (drag) cancelDrag();
      else close();
      return;
    }
    if (!base || !root.contains(e.target) || e.target.matches("input, textarea, select, [role=separator]")) return;
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      revert();
      return;
    }
    const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[e.key];
    if (!delta || drag) return;
    e.preventDefault();
    const pos = toSvg(coordinates(point.value), current.unit);
    move(point.value, toSource(snap(grid, pos, ...delta), current.unit));
  }

  const notice = document.createElement("span");
  notice.className = "dm-notice";
  notice.textContent = "Read only";
  root.querySelector(".pg-controls").append(notice);
  const style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = new URL("../stylesheets/playground-design.css", import.meta.url);
  on(style, "error", () => {
    close();
    say("Design styles could not load. Try again.", true);
  });
  root.before(style);
  const disabled = [...root.querySelectorAll(".pg-top select, [data-do=random], [data-do=undo], [data-do=redo], [data-tool], .pg-controls .pg-menu > button, [data-do=why], [data-panel=right]")].filter(el => !el.disabled);
  for (const el of disabled) el.disabled = true;
  source.readOnly = true;
  body.classList.remove("pg-hide-right");
  library.replaceWith(panel);
  root.classList.add("pg-designing");
  hover.textContent = "";
  say("");
  const help = base ? "Drag a point or use arrow keys · hold Alt for free movement" : "Reference grid only";
  feedback.textContent = help;
  on($("[data-cancel]"), "click", () => close());
  on($('[name="density"]'), "change", refreshGrid);
  on(document, "keydown", keys);
  signal.addEventListener("abort", cleanup, { once: true });
  const gestures = { pointerdown: begin, pointermove: track, pointerup: end, pointercancel: cancelDrag, lostpointercapture: cancelDrag };
  for (const type of [...Object.keys(gestures), "click", "drop", "dragover", "pointerover", "pointerleave"]) {
    on(stage, type, e => {
      e.stopImmediatePropagation();
      if (type === "drop" || type === "dragover") e.preventDefault();
      if (base) gestures[type]?.(e);
    }, true);
  }
  if (reason) {
    $(".dm-read").hidden = false;
    $(".dm-read [role=status]").textContent = reason;
    for (const section of panel.querySelectorAll(".dm-edit, .dm-snap, [data-apply], [data-revert]")) section.hidden = true;
    on($("[data-example]"), "click", () => close(example, "Editable example loaded. Select Design to position its points."));
  } else {
    stage.tabIndex = 0;
    stage.setAttribute("aria-label", "Design canvas. Use the arrow keys to move the selected point.");
    for (const v of model.vertices) point.add(new Option(v.id + (v.particle ? " · " + v.particle : ""), v.id));
    point.value = model.vertices.find(v => !v.role)?.id ?? model.vertices[0].id;
    on(point, "change", () => select(point.value));
    on(policy, "change", () => preview({ ...state, hold: policy.value === "hold" }));
    for (const field of fields) {
      // A field is a single undo step, even when the user types several digits.
      let edited = false;
      on(field, "focus", () => { edited = false; });
      on(field, "input", () => {
        if (fields.some(f => !f.validity.valid || !Number.isFinite(f.valueAsNumber) || Math.abs(f.valueAsNumber) > 1e6))
          return error("Enter two finite coordinates between −1000000 and 1000000.");
        if (move(point.value, fields.map(f => f.valueAsNumber), !edited, field)) edited = true;
      });
      on(field, "blur", () => { if (!invalid) readout(); });
      on(field, "keydown", e => { if (e.key === "Enter") field.blur(); });
    }
    for (const button of panel.querySelectorAll("[data-arrange]")) {
      button.disabled = base.pins.size === base.start.size;
      on(button, "click", () => {
        try {
          const kind = button.dataset.arrange;
          const positions = kind === "grid" ? new Map(current.vertices.filter(v => !base.pins.has(v.id))
            .map(v => [v.id, toSource(snap(grid, v), current.unit)])) : arrange(base, kind, s => render(s).model);
          for (const id of base.pins.keys()) if (state.moves.has(id)) positions.set(id, state.moves.get(id));
          preview({ ...state, moves: positions });
        } catch (err) { error(err.message); }
      });
    }
    on($("[data-revert]"), "click", revert);
    on($("[data-apply]"), "click", () => {
      if (drag || invalid) return;
      try { close(checked(state).draft.src); }
      catch (err) { error(err.message); }
    });
    readout();
    showDraft(patch(base, state.moves, true));
  }
  refreshGrid();
  return { resize, dirty, close: () => close() };
}
