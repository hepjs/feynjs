// The playground: write feynjs source below, see the diagram above as you type, or build one
// with the pointer.
//
// Built on the names feynjs gives every part of a drawing: each line's group carries
// data-edge="a--b" (with data-from, data-to, data-particle), each drawn point data-vertex="b",
// and the SVG holds the whole diagram as data in <metadata class="feynjs-model">. So the page can
// say what is under the pointer, show which line of the source made it, and change the source
// by name: moving a point writes `b at (x, y)`, drawing a line writes `a -- [gluon] b`. The same
// names are what a program, or a language model, reads to refer to a part of the diagram.
export const build = (function () {
  "use strict";
  // (grouped as the menus show them; every one drawn by this site's own diagrams)
  const GROUPS = {
    "Standard Model": {
      "e⁺e⁻ → μ⁺μ⁻": "i1 [e-] -- a -- i2 [e+]\na -- [photon] b\nf1 [mu-] -- b -- f2 [mu+]",
      "Compton scattering": "in: i1 i2\nout: f1 f2\ni1 [e-] -- a\ni2 [gamma] -- a\na -- [fermion] b\nb -- f1 [e-]\nb -- f2 [gamma]",
      "Drell–Yan": "i1 [q] -- a -- i2 [qbar]\na -- [gamma] b\nf1 [mu-] -- b -- f2 [mu+]",
      "Higgs by gluon fusion, H → 4ℓ": "g g > {t} > H\nH > Z Z\nZ > e+ e-\nZ > mu+ mu-",
      "Vector-boson fusion": "i1 [q] -- a -- f1 [q]\ni2 [q] -- b -- f3 [q]\na -- [W] c -- [W] b\nc [dot, label=\\kappa_V, color=green] -- f2 [H]",
      "Top pair, decayed": "p p > t tbar\nt > b W+(> e+ nu)\ntbar > bbar W-(> q qbar)",
      "Single top, tW": "in: i1 i2\nout: f2 f1\ni1 [g] -- a\ni2 [b] -- b -- [fermion, label=t] a\nb -- [boson] f1 [W-]\na -- f2 [t]",
      "Colour flow": "colour flow: on\nd dbar > g > t tbar\nt > b W+\ntbar > bbar W-",
      "Boosted top, as the detector sees it": "p p > t tbar\nt > bjet W+(> largejet)\ntbar > bbar W-(> e- nu~)"
    },
    "SUSY": {
      "Gluino pair": "p p > gluino gluino\ngluino > q q neutralino2\nneutralino2 > Z neutralino1",
      "One gluino decayed": "p p > gluino(> q q neutralino1) gluino",
      "Stop pair": "p p > stop stop~\nstop > t neutralino1\nstop~ > tbar neutralino1",
      "Long cascade": "i1 [p] -- pp [blob] -- i2 [p]\npp -- [gluino] d1\npp -- [gluino] d2\nd1 -- f1 [q]\nd1 -- f2 [q]\nd1 -- [chargino] e1\ne1 -- f3 [W]\ne1 -- [neutralino2] g1\ng1 -- f4 [Z]\ng1 -- f5 [neutralino1]\nd2 -- [chargino] e2\ne2 -- [neutralino2] g2\ne2 -- f6 [W]\ng2 -- f7 [neutralino1]\ng2 -- f8 [Z]\nd2 -- f9 [q]\nd2 -- f10 [q]",
      "Squark and gluino": "in: i1 i2\nout: f1 f2\ni1 [q] -- a -- f1 [squark]\ni2 [g] -- b\na -- [gluino] b\nb -- f2 [gluino]",
      "Slepton pair": "i1 [q] -- a -- i2 [qbar]\na -- [gamma] b\nb -- [slepton] c\nb -- [slepton] d\nc -- f1 [l]\nc -- f2 [neutralino]\nd -- f3 [l]\nd -- f4 [neutralino]"
    },
    "Flavour physics": {
      "B⁰ → K*⁰ μ⁺μ⁻ penguin": "in: d1 b\nout: d2 s mu1 mu2\nd1 [d] -- [fermion] d2 [d]\ns [\\bar{s}] -- [fermion] l2 -- [fermion, label={\\bar{u}, \\bar{c}, \\bar{t}}] l1 -- [fermion] b [\\bar{b}]\nl1 -- [boson, label=W^+] x -- [boson] l2\nx -- [photon, label={\\gamma, Z^0}] v\nv -- [fermion] mu1 [\\mu^-]\nmu2 [\\mu^+] -- [fermion] v\nhadron: B^0 = d1 b [brace]\nhadron: K^{*0} = d2 s [brace]",
      "Bc⁺ → J/ψ Ds⁺": "in: c1 b\nout: c2 cbar s c3\nc1 [c] -- [fermion] c2 [c]\ncbar [\\bar{c}] -- [fermion] v -- [fermion] b [\\bar{b}]\nv -- [boson, label=W] w\ns [\\bar{s}] -- [fermion] w -- [fermion] c3 [c]\nmeson: B_c^+ = c1 b\nmeson: J/\\psi = c2 cbar\nmeson: D_s^+ = s c3",
      "Bc⁺ → J/ψ Ds⁽*⁾⁺, annihilation": "in: b1 c1\nout: s1 c2 cb c3\nw1 -- [fermion] b1 [\\bar b]\nc1 [c] -- [fermion] w1\nw1 -- [boson, label=W] w2\ns1 [\\bar s] -- [fermion] w2 -- [fermion] c3 [c]\ncb [\\bar c] -- [fermion] vc -- [fermion] c2 [c]\nmeson: B_c^+ = b1 c1\nmeson: D_s^{(*)+} = s1 c2\nmeson: J/\\psi = cb c3"
    },
    "Heavy ion": {
      "Light-by-light scattering in Pb+Pb": "in: pb1 pb2\nout: pb3 g1 g2 pb4\npb1 [\\mathrm{Pb}]\npb2 [\\mathrm{Pb}]\npb3 [\\mathrm{Pb(*)}]\npb4 [\\mathrm{Pb(*)}]\nB1 [hatched blob]\nB2 [hatched blob]\npb1 -- [fermion] B1 -- [fermion] pb3\npb2 -- [fermion] B2 -- [fermion] pb4\nB1 -- [gamma] a\nB2 -- [gamma] d\na -- [fermion] b -- [fermion] c -- [fermion] d -- [fermion] a\nb -- [photon] g1 [gamma]\nc -- [photon] g2 [gamma]",
      "Delbrück scattering": "in: g1 c1\nout: g2 c2\nc1 [crossed dot]\nc2 [crossed dot]\ng1 -- [photon] a\na -- [fermion] b -- [fermion] c -- [fermion] d -- [fermion] a\nb -- [photon] g2\nc1 -- [photon] d\nc2 -- [photon] c",
      "A photon off a lead nucleus": "i1 [Pb] -- b [nucleus=Pb] -- o1 [Pb]\nb -- [photon] g [gamma]",
      "Photon fusion to an axion": "i1 [p] -- a [dot] -- f1 [p*]\ni2 [p] -- b -- f3 [p]\na -- [gamma] c -- [gamma] b\nc -- [scalar, label=a] d\nd -- f2 [gamma]\nd -- f4 [gamma]"
    },
    "Views & engines": {
      "Kinematic view": "view: kinematic\np p > t tbar\nt > b W+(> e+ nu)\ntbar > bbar W-(> q qbar)",
      "Lattice QCD": "view: lattice\nlattice: 8x6\nboundary: periodic\nwilson loop: (1,1) to (4,4)\nplaquette: (5,1)\nlink: (5,4) to (6,4)\npolyakov loop: 7\nsite: (0,4) [label=\\psi(x)]",
      "Grid layout, isometric": "layout: grid\ngrid: iso\np p > t tbar\nt > b W+(> e+ nu)\ntbar > bbar W-(> q qbar)",
      "SUSY cascade on the grid": "layout: grid\np p > gluino gluino\ngluino > q q neutralino2\nneutralino2 > Z neutralino1"
    }
  };
  const EXAMPLES = Object.assign({}, ...Object.values(GROUPS));
  // (the lines the palette offers, each drawn by feynjs itself in its chip)
  // (the palette: line styles, then particles by the names you type; every particle feynjs knows
  // works the same, and the palette links to the whole list)
  const PALETTE_GROUPS = [
    ["Lines", ["fermion", "anti fermion", "photon", "gluon", "scalar", "ghost"]],
    ["Particles", ["e-", "mu-", "nu", "t", "b", "gamma", "g", "W+", "Z", "H", "gluino", "neutralino1", "squark"]],
  ];
  const PALETTE = PALETTE_GROUPS.flatMap(([, names]) => names);
  const STYLINGS = [
    { name: "plain", lines: {} },
    { name: "colour flow", lines: { "colour flow": "on" } },
    { name: "charge colour", lines: { "charge colour": "on" } },
    { name: "black and white", lines: { colours: "bw" } },
  ];
  const STYLING_KEYS = ["colour flow", "charge colour", "colours"];

  // ---- the source: its switch lines, read and written ----------------------------------------
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const switchLine = (key) => new RegExp(`^[ \\t]*${key.replace(/ /g, "[ \\t]+")}[ \\t]*:[ \\t]*(.*)\\n?`, "im");
  const readSwitch = (src, key) => (switchLine(key).exec(src)?.[1] ?? "").trim().toLowerCase();
  function writeSwitch(src, key, value) {
    if (switchLine(key).test(src)) return value ? src.replace(switchLine(key), `${key}: ${value}\n`) : src.replace(switchLine(key), "");
    return value ? `${key}: ${value}\n${src}` : src;
  }
  const pinLine = (id) => new RegExp(`^[ \\t]*${esc(id)}[ \\t]+at[ \\t]*\\([^)]*\\)[ \\t]*\\n?`, "m");
  function writePin(src, id, x, y) {
    const pin = `${id} at (${x}, ${y})`;
    return pinLine(id).test(src) ? src.replace(pinLine(id), pin + "\n") : `${src.replace(/\s*$/, "")}\n${pin}`.replace(/^\n/, "");
  }
  // a line written on its own, `a -- [style] b` or `a -- b`: the only kind the pointer rewrites
  const simpleEdge = (from, to) => new RegExp(`^[ \\t]*${esc(from)}[ \\t]*--[ \\t]*(\\[[^\\]]*\\][ \\t]*)?${esc(to)}[ \\t]*$`, "m");
  // the source lines that name a point or a line, to show which wrote a part of the drawing
  function sourceLinesFor(src, ids) {
    const words = ids.map((id) => new RegExp(`(^|[^\\w'])${esc(id)}(?![\\w'])`));
    return src.split("\n").map((text, n) => ({ text, n })).filter(({ text }) => words.every((w) => w.test(text))).map(({ n }) => n);
  }

  // ---- sharing: the source in the address -----------------------------------------------------
  const toHash = (src) => "#src=" + btoa(String.fromCharCode(...new TextEncoder().encode(src))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  function fromHash() {
    const m = /#src=([\w-]+)/.exec(location.hash);
    if (!m) return undefined;
    try {
      const b = atob(m[1].replace(/-/g, "+").replace(/_/g, "/"));
      return new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0)));
    } catch (e) { return undefined; }
  }

  const NS = "http://www.w3.org/2000/svg";
  const svgEl = (name, attrs) => { const el = document.createElementNS(NS, name); for (const k in attrs) el.setAttribute(k, attrs[k]); return el; };

  // Icons are decorative. Each control also has a visible name or an accessible label.
  const paths = {
    layers: "M3 7l9-5 9 5-9 5z M3 12l9 5 9-5 M3 17l9 5 9-5",
    random: "M3 6h2c6 0 7 12 13 12h3m-3-3 3 3-3 3M3 18h2c2 0 3-1 4-3m6-6c1-2 2-3 4-3h2m-3-3 3 3-3 3",
    undo: "M9 5 3 11l6 6M3 11h10a7 7 0 0 1 7 7",
    redo: "m15 5 6 6-6 6m6-6H11a7 7 0 0 0-7 7",
    share: "M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2",
    export: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
    expand: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
    shrink: "M9 3v6H3m12-6v6h6M3 15h6v6m12-6h-6v6",
    design: "M3 3h18v18H3zM9 3v18m6-18v18M3 9h18M3 15h18",
    move: "M4 3l16 10-7 1-4 7z",
    draw: "m4 16 12-12q1-1 2 0l2 2q1 1 0 2L8 20l-5 1zM14 6l4 4",
    erase: "m3 14 11-11 7 7-10 11H9zM8 9l7 7M11 21h10",
    why: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 5 2c-1 1-2 1-2 3m0 3v.1",
    code: "m7 6-6 6 6 6m10-12 6 6-6 6M14 4l-4 16",
    left: "M3 4h18v16H3zM9 4v16", right: "M3 4h18v16H3zM15 4v16",
    down: "m6 9 6 6 6-6", plus: "M5 12h14M12 5v14", minus: "M5 12h14",
    fit: "M3 8V4h4m10 0h4v4M3 16v4h4m10 0h4v-4M7 9h10v6H7z",
    settings: "M4 7h5m4 0h7M4 17h9m4 0h3M9 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M13 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
    library: "M4 4v16M9 4v16m5-15 6 14",
    search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6",
    data: "M9 3H7v6l-3 3 3 3v6h2M15 3h2v6l3 3-3 3v6h-2",
    close: "m6 6 12 12M6 18 18 6",
  };
  const icon = (name) => `<svg class="pg-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
  const action = (name, label, text = "") => `<button type="button" data-do="${name}" title="${label}" aria-label="${label}">${icon(name)}${text && `<span>${text}</span>`}</button>`;
  const panel = (side, name) => `<button type="button" data-panel="${side}" title="Toggle ${name}" aria-label="Toggle ${name}" aria-expanded="true">${icon(side)}</button>`;
  const divider = (side, name) => `<div class="pg-resize" role="separator" tabindex="0" aria-orientation="vertical" aria-label="Resize ${name}" data-resize="${side}"></div>`;

  function build(root, signal) {
    root.innerHTML = `
      <div class="pg-pane">
        <div class="pg-top">
          <label class="pg-examples">${icon("layers")}<span>Examples</span>${icon("down")}
            <select class="pg-example" aria-label="Examples"><option value="">Examples…</option>${Object.entries(GROUPS).map(([group, list]) => `<optgroup label="${group}">${Object.keys(list).map((k) => `<option>${k}</option>`).join("")}</optgroup>`).join("")}</select>
          </label>
          ${action("random", "Random example")}
          <span class="pg-sep"></span>
          ${action("undo", "Undo")}${action("redo", "Redo")}
          <span class="pg-space"></span>
          ${action("share", "Copy share link", "Share")}
          <div class="pg-menu">
            <button type="button" class="pg-export" aria-expanded="false">${icon("export")}Export${icon("down")}</button>
            <div class="pg-pop" hidden>
              <button type="button" data-do="svg">SVG <small>Vector</small></button>
              <button type="button" data-do="png">PNG <small>Image</small></button>
              <button type="button" data-do="tikz">TikZ <small>LaTeX</small></button>
            </div>
          </div>
          <span class="pg-sep"></span>${action("expand", "Full screen")}
        </div>
        <div class="pg-body">
          <div class="pg-editor">
            <div class="pg-head">${icon("code")}Source<span class="pg-space"></span>${panel("left", "source")}</div>
            <div class="pg-code">
              <div class="pg-numbers" aria-hidden="true"></div>
              <textarea class="pg-source" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="feynjs source"></textarea>
            </div>
            ${action("data", "Diagram data", "Diagram data")}
          </div>
          ${divider("left", "source")}
          <div class="pg-center">
            <div class="pg-controls" role="group" aria-label="Drawing tools">
              ${panel("left", "source")}
              ${["move", "draw", "erase"].map((tool, i) => `<button type="button" data-tool="${tool}" aria-label="${["Move","Draw","Erase"][i]}" aria-pressed="${!i}" title="${["Move","Draw","Erase"][i]}">${icon(tool)}<span>${["Move","Draw","Erase"][i]}</span></button>`).join("")}
              <button type="button" data-do="design" aria-pressed="false" aria-label="Design" title="Design on a grid">${icon("design")}<span>Design</span></button>
              <span class="pg-space"></span>
              <div class="pg-menu">
                <button type="button" aria-expanded="false" aria-label="Layout and appearance" title="Layout and appearance">${icon("settings")}<span class="pg-current">Forces</span>${icon("down")}</button>
                <div class="pg-pop pg-options" hidden>
                  <label>Layout<select data-switch="layout" aria-label="Layout engine"><option value="">Forces</option><option value="grid">Grid</option><option value="manual">Manual</option><option value="gnn">Graph net</option><option value="voronoi">Voronoi</option><option value="voronoi-particles">Voronoi particles</option></select></label>
                  <div class="pg-gridkind" hidden><button type="button" data-grid="">Square</button><button type="button" data-grid="iso">Iso</button></div>
                  <label>Style<select class="pg-styling" aria-label="Styling">${STYLINGS.map((s, i) => `<option value="${i}">${i ? s.name[0].toUpperCase() + s.name.slice(1) : "Plain"}</option>`).join("")}</select></label>
                  <label>Size<select data-switch="size" aria-label="Size"><option value="">Normal</option><option value="small">Small</option><option value="large">Large</option></select></label>
                </div>
              </div>
              <button type="button" data-do="studio" aria-label="Contract Studio" title="Contract Studio preview">Studio</button>
              ${action("why", "Explain layout", "Why?")}${panel("right", "library")}
            </div>
            <div class="pg-stage">
              <div class="pg-drawing" aria-live="polite"></div>
            </div>
            <div class="pg-feedback"><span class="pg-hover"></span><span class="pg-status" role="status"></span><span class="pg-hint"></span></div>
          </div>
          ${divider("right", "library")}
          <div class="pg-library">
            <div class="pg-head">${icon("library")}Library<span class="pg-space"></span>${panel("right", "library")}</div>
            <label class="pg-search">${icon("search")}<input type="search" placeholder="Filter library" aria-label="Filter library"></label>
            <div class="pg-palette" aria-label="Line to draw with">${PALETTE_GROUPS.map(([head, names]) => `<div class="pg-group"><div class="pg-palette-head">${head}</div>` + names.map((p) => `<button type="button" class="pg-chip" aria-pressed="${p === PALETTE[0]}" draggable="true" data-style="${p}" title="${p}: click to draw with it, or drop it on a line; write [${p}] in the source"><span class="pg-chip-line" aria-hidden="true"></span><span>${p}</span></button>`).join("") + "</div>").join("")}<span class="pg-empty" hidden>No matches</span></div>
            <a class="pg-palette-more" href="../authoring/particles/">All particles →</a>
          </div>
        </div>
        <div class="pg-bottom">
          <span class="pg-state"></span><span class="pg-counts"></span>
          <span class="pg-space"></span>
          ${action("minus", "Zoom out")}<output class="pg-scale">100%</output>${action("plus", "Zoom in")}
          <span class="pg-sep"></span>${action("fit", "Fit diagram")}
        </div>
      </div>
      <dialog class="pg-output" aria-labelledby="pg-output-title"><div class="pg-head"><span id="pg-output-title"></span><span class="pg-space"></span><button type="button" data-copy>Copy</button>${action("close", "Close")}</div><pre><code></code></pre></dialog>`;
    const $ = (sel) => root.querySelector(sel);
    const drawing = $(".pg-drawing"), hover = $(".pg-hover"), hint = $(".pg-hint");
    const source = $(".pg-source"), status = $(".pg-status");
    let model = null, timer = 0, tool = "move", brush = PALETTE[0];
    const UNIT = { x: 40, y: 40 };

    const output = $(".pg-output"), stageEl = $(".pg-stage"), body = $(".pg-body");
    const numbers = $(".pg-numbers"), filter = $(".pg-search input");
    function showOutput(name, text) {
      $(".pg-output .pg-head span").textContent = name;
      $(".pg-output code").textContent = text;
      $("[data-copy]").textContent = "Copy";
      output.showModal();
    }
    $("[data-copy]").addEventListener("click", async (e) => {
      const button = e.currentTarget, code = $(".pg-output code");
      try { await navigator.clipboard.writeText(code.textContent); button.textContent = "Copied"; }
      catch { window.getSelection().selectAllChildren(code); button.textContent = "Select & copy"; }
    });
    function updateLines() {
      const lines = source.value.split("\n").length;
      if (numbers.dataset.lines !== String(lines)) {
        numbers.dataset.lines = String(lines);
        numbers.textContent = Array.from({ length: lines }, (_, i) => i + 1).join("\n");
      }
      numbers.scrollTop = source.scrollTop;
    }
    source.addEventListener("scroll", updateLines);
    filter.addEventListener("input", () => {
      const term = filter.value.toLowerCase().trim();
      for (const chip of root.querySelectorAll(".pg-chip")) chip.hidden = !chip.dataset.style.toLowerCase().includes(term);
      for (const group of root.querySelectorAll(".pg-group")) group.hidden = !group.querySelector(".pg-chip:not([hidden])");
      $(".pg-empty").hidden = !!$(".pg-group:not([hidden])");
    });

    // Panels change the viewport only. Bound each to leave room for the drawing.
    function togglePanel(side) {
      const closed = body.classList.toggle(`pg-hide-${side}`);
      root.querySelectorAll(`[data-panel="${side}"]`).forEach(b => b.setAttribute("aria-expanded", String(!closed)));
      const next = $(`${closed ? ".pg-controls" : ".pg-head"} [data-panel="${side}"]`);
      next.focus({ preventScroll: true });
    }
    root.querySelectorAll("[data-panel]").forEach(b => b.addEventListener("click", () => togglePanel(b.dataset.panel)));
    for (const handle of root.querySelectorAll("[data-resize]")) {
      const side = handle.dataset.resize, left = side === "left", direction = left ? 1 : -1;
      const panel = $(left ? ".pg-editor" : ".pg-library");
      const min = left ? 192 : 168;
      const max = () => Math.max(min, Math.floor(body.clientWidth * (left ? 0.36 : 0.26)));
      const resize = (width) => {
        const px = Math.round(Math.min(max(), Math.max(min, width)));
        body.style.setProperty(`--pg-${side}`, px + "px");
      };
      const sizes = new ResizeObserver(() => {
        handle.setAttribute("aria-valuemin", min);
        handle.setAttribute("aria-valuemax", max());
        handle.setAttribute("aria-valuenow", panel.offsetWidth);
      });
      sizes.observe(panel);
      sizes.observe(body);
      signal.addEventListener("abort", () => sizes.disconnect());
      handle.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        const start = e.clientX, width = panel.offsetWidth;
        handle.setPointerCapture(e.pointerId);
        handle.onpointermove = event => resize(width + direction * (event.clientX - start));
        handle.onlostpointercapture = () => { handle.onpointermove = null; };
      });
      handle.addEventListener("keydown", (e) => {
        if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
        e.preventDefault();
        resize(panel.offsetWidth + (e.key === "ArrowLeft" ? -12 : 12) * direction);
      });
    }
    let scrollBeforeFull = 0;
    function full(enabled) {
      if (enabled) scrollBeforeFull = window.scrollY;
      root.classList.toggle("pg-full", enabled);
      const button = $('[data-do="expand"]');
      button.title = enabled ? "Exit full screen" : "Full screen";
      button.setAttribute("aria-label", button.title);
      button.innerHTML = icon(enabled ? "shrink" : "expand");
      if (!enabled) window.scrollTo({ top: scrollBeforeFull, behavior: "instant" });
    }
    function closePopups(except) {
      for (const popup of root.querySelectorAll(".pg-pop:not([hidden])")) {
        if (popup === except) continue;
        popup.hidden = true;
        popup.previousElementSibling.setAttribute("aria-expanded", "false");
      }
    }
    root.querySelectorAll(".pg-menu > button").forEach(button => button.addEventListener("click", () => {
      const popup = button.nextElementSibling;
      closePopups(popup);
      popup.hidden = !popup.hidden;
      if (!popup.hidden) {
        popup.style.right = "";
        const gap = root.getBoundingClientRect().left + 4 - popup.getBoundingClientRect().left;
        if (gap > 0) popup.style.right = -gap + "px";
      }
      button.setAttribute("aria-expanded", String(!popup.hidden));
    }));
    document.addEventListener("pointerdown", e => {
      if (!e.target.closest(".pg-menu")) closePopups();
    }, { signal });
    root.addEventListener("focusout", e => {
      if (e.relatedTarget && !e.relatedTarget.closest(".pg-menu")) closePopups();
    });

    // ---- the chips: each line drawn by feynjs ------------------------------------------------
    root.querySelectorAll(".pg-chip").forEach((chip) => {
      try { chip.querySelector(".pg-chip-line").innerHTML = feynjs.render(`a -- [${chip.dataset.style}, no label] b`, { idPrefix: `chip${chip.dataset.style.replace(/\W/g, "")}` }); }
      catch (e) { /* (a name this version does not know: the chip keeps its word only) */ }
    });

    // ---- history: every change the page makes can be undone ---------------------------------
    const past = [], future = [];
    function updateHistory() {
      $('[data-do="undo"]').disabled = !past.length && (typedFrom === null || typedFrom === source.value);
      $('[data-do="redo"]').disabled = !future.length;
    }
    function change(next, note) {
      if (next === source.value) return;
      past.push(source.value); future.length = 0;
      source.value = next; draw();
      if (note) say(note);
    }
    function undo() { if (!past.length) return; future.push(source.value); source.value = past.pop(); frozen = null; draw(); }
    function redo() { if (!future.length) return; past.push(source.value); source.value = future.pop(); frozen = null; draw(); }
    let typedFrom = null;
    source.addEventListener("focus", () => { typedFrom = source.value; });
    source.addEventListener("blur", () => { if (typedFrom !== null && typedFrom !== source.value) { past.push(typedFrom); future.length = 0; } typedFrom = null; updateHistory(); });

    function say(text, error = false) {
      status.textContent = text;
      status.classList.toggle("pg-error", error);
      $(".pg-state").textContent = error ? "Error" : source.value.trim() ? "Ready" : "Empty";
      $(".pg-state").classList.toggle("pg-error", error);
    }

    let predict,experimental;
    function draw(preview) {
      const src = preview ?? source.value;
      if (preview === undefined) { clearTimeout(timer); timer = 0; }
      root.querySelector('[data-switch="layout"]').value = readSwitch(src, "layout");
      root.querySelector('[data-switch="size"]').value = readSwitch(src, "size");
      const styling = STYLINGS.findIndex((s, i) => i > 0 && Object.entries(s.lines).every(([k, v]) => readSwitch(src, k) === v));
      $(".pg-styling").value = String(Math.max(0, styling));
      const layout = $('[data-switch="layout"]');
      $(".pg-current").textContent = layout.selectedOptions[0]?.text || "Forces";
      $('[data-do="why"]').setAttribute("aria-pressed", String(readSwitch(src, "debug") === "on"));
      const grid = readSwitch(src, "layout") === "grid";
      $(".pg-gridkind").hidden = !grid;
      root.querySelectorAll("[data-grid]").forEach((b) => b.classList.toggle("pg-active", (readSwitch(src, "grid").startsWith("iso") ? "iso" : "") === b.dataset.grid));
      if (!src.trim()) {
        // (an empty board to build on, as big as the pane: two pixels to the drawing's unit, the
        // first point a little left of the middle; and held, so drawing begins where it is)
        const stage = drawing.parentElement, w = Math.max(320, stage.clientWidth - 40), h = Math.max(180, stage.clientHeight - 56);
        drawing.innerHTML = `<svg xmlns="${NS}" class="feynjs pg-board" viewBox="${(-w / 4 + 40).toFixed(1)} ${(-h / 4).toFixed(1)} ${(w / 2).toFixed(1)} ${(h / 2).toFixed(1)}" width="${w}" height="${h}"></svg>`;
        fit();
        freeze();
        model = { unit: UNIT, vertices: [], edges: [] };
        say(tool === "draw" ? "" : "An empty board: choose Draw to build a diagram, or pick an example.");
        decorate();
      } else {
        try {
          if (!predict && /^\s*layout:\s*(?:gnn|voronoi)/mi.test(src)) {
            experimental ??= import("./feynjs-experimental.mjs");
            experimental.then(module=>{
              predict=module.predict;
              if (!signal.aborted&&src===source.value) draw();
            }).catch(error=>{experimental=null;say(error.message,true);});
            return;
          }
          drawing.innerHTML = feynjs.render(src, { idPrefix: "pg", model: true, predict });
          // (while points are being moved or drawn, the frame holds still, so a point stays where
          // it was put; else the drawing fits the pane)
          if (frozen) hold(); else fit();
          say("");
          const meta = drawing.querySelector("metadata.feynjs-model");
          model = meta ? JSON.parse(meta.textContent) : null;
          if (model?.panels) model=null;
          if (model) {
            const edges=new Map(model.edges.map(e=>[e.id,e]));
            for (const node of drawing.querySelectorAll("[data-owner]")) {
              const e=edges.get(node.dataset.owner);
              if (!e||node.closest("[data-edge]")) continue;
              const g=svgEl("g",{"data-edge":e.from+"--"+e.to,"data-from":e.from,"data-to":e.to});
              if(e.particle) g.dataset.particle=e.particle;
              node.replaceWith(g); g.appendChild(node);
            }
          }
          decorate();
        } catch (e) { model = null; drawing.replaceChildren(); say(String(e.message || e), true); }
      }
      if (tool === "draw" && !frozen) freeze();
      if (preview !== undefined) return;
      updateHistory();
      updateLines();
      const vertices = model?.vertices.length, edges = model?.edges.length;
      $(".pg-counts").textContent = model ? `${vertices} ${vertices === 1 ? "vertex" : "vertices"} · ${edges} ${edges === 1 ? "edge" : "edges"}` : "";
      history.replaceState(null, "", toHash(src));
      showHint();
    }
    const later = () => { clearTimeout(timer); timer = setTimeout(draw, 120); };
    // the frame the drawing is shown in, held still while points are moved or drawn: its viewBox
    // and its size on the page, as they were when that began. Typing, an example or another tool
    // lets it go, and the drawing fits the pane again.
    let frozen = null, zoom = 1;
    function freeze() {
      const svg = drawing.querySelector("svg");
      if (!svg) return;
      frozen = { viewBox: svg.getAttribute("viewBox"), width: svg.getAttribute("width"), height: svg.getAttribute("height") };
    }
    function hold() {
      const svg = drawing.querySelector("svg");
      if (!svg || !frozen) return;
      svg.setAttribute("viewBox", frozen.viewBox); svg.setAttribute("width", frozen.width); svg.setAttribute("height", frozen.height);
    }
    // (the drawing as large as the pane allows, up to a little over twice its own size; its own
    // size kept, so a resize only rescales it)
    function fit() {
      const svg = drawing.querySelector("svg"), stage = drawing.parentElement;
      if (!svg) return;
      if (!svg.dataset.w) { svg.dataset.w = svg.getAttribute("width"); svg.dataset.h = svg.getAttribute("height"); }
      const w = parseFloat(svg.dataset.w), h = parseFloat(svg.dataset.h);
      if (!w || !h) return;
      const k = Math.min((stage.clientWidth - 40) / w, (stage.clientHeight - 40) / h, 2.2) * zoom;
      if (k > 0) { svg.setAttribute("width", (w * k).toFixed(1)); svg.setAttribute("height", (h * k).toFixed(1)); }
    }
    // Resizing or zooming is a view operation. Keep the current SVG and URL.
    function resizeView() {
      if (design) return design.resize();
      const svg = drawing.querySelector("svg");
      if (!svg || gesture) return;
      fit();
      if (frozen) freeze();
      svg.querySelectorAll(".pg-snapgrid, .pg-ghost").forEach(el => el.remove());
      snapGrid(svg);
    }
    // Fitting writes SVG dimensions. Defer those writes until after delivery
    // so a mobile breakpoint cannot trigger a nested resize in WebKit.
    let resizeFrame;
    const observer = new ResizeObserver(() => {
      if (!resizeFrame) resizeFrame = requestAnimationFrame(() => {
        resizeFrame = undefined;
        if (!signal.aborted) resizeView();
      });
    });
    observer.observe(stageEl);
    signal.addEventListener("abort", () => {
      observer.disconnect();
      if (resizeFrame) cancelAnimationFrame(resizeFrame);
      clearTimeout(timer);
      if (gesture?.frame) cancelAnimationFrame(gesture.frame);
    });
    function scale(next, reset = false) {
      zoom = next;
      $(".pg-scale").textContent = Math.round(100 * zoom) + "%";
      $('[data-do="minus"]').disabled = zoom <= 0.5;
      $('[data-do="plus"]').disabled = zoom >= 3;
      if (reset && frozen && !design) { frozen = null; draw(source.value); }
      else resizeView();
      stageEl.scrollLeft = (stageEl.scrollWidth - stageEl.clientWidth) / 2;
      stageEl.scrollTop = (stageEl.scrollHeight - stageEl.clientHeight) / 2;
    }
    function showHint() {
      hint.textContent = tool === "draw" ? `Drawing ${brush}: click empty space for a point · drag from a point to another, or out into space`
        : tool === "erase" ? "Click a point or a line to remove it" : "Drag a point to move it · click a part to find its source line";
    }

    // ---- the drawing's parts: handles on every point -----------------------------------------
    function decorate() {
      const svg = drawing.querySelector("svg");
      if (!svg || !model) return;
      svg.classList.add(`pg-tool-${tool}`);
      // (a wide, unseen stroke along every line, so a wavy or curly one is easy to point at)
      for (const edge of svg.querySelectorAll("[data-edge]")) {
        const path = edge.querySelector("path");
        if (path) edge.appendChild(svgEl("path", { class: "pg-hit", d: path.getAttribute("d") }));
      }
      const g = svgEl("g", { class: "pg-handles" });
      for (const v of model.vertices) {
        const c = svgEl("circle", { class: "pg-handle", cx: v.x, cy: v.y, r: 5.5 });
        c.dataset.vertex = v.id;
        g.appendChild(c);
      }
      svg.appendChild(g);
      snapGrid(svg);
    }
    // (the snapping grid, shown while drawing: dots over the whole pane, in the source's units)
    function snapGrid(svg) {
      const stage = drawing.parentElement.getBoundingClientRect(), ctm = svg.getScreenCTM();
      if (!ctm) return;
      const inv = ctm.inverse(), corner = (x, y) => { const p = svg.createSVGPoint(); p.x = x; p.y = y; return p.matrixTransform(inv); };
      const a = corner(stage.left, stage.top), b = corner(stage.right, stage.bottom), u = unitOf();
      const sx = SNAP.x * u.x, sy = SNAP.y * u.y;
      const dots = [];
      for (let x = Math.ceil(a.x / sx) * sx; x <= b.x && dots.length < 4000; x += sx)
        for (let y = Math.ceil(a.y / sy) * sy; y <= b.y; y += sy) dots.push(`M${x.toFixed(1)} ${y.toFixed(1)}h0`);
      svg.insertBefore(svgEl("path", { class: "pg-snapgrid", d: dots.join("") }), svg.firstChild);
      svg.appendChild(svgEl("circle", { class: "pg-ghost", r: 4, cx: -1e4, cy: -1e4 }));
    }
    const unitOf = () => (model && model.unit) || UNIT;
    function toSvg(svg, e) {
      const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY;
      return p.matrixTransform(svg.getScreenCTM().inverse());
    }
    // (moving: to a tenth of a line's spacing; drawing: onto the snapping grid, half a step across
    // and three quarters up, near enough square on the page, so designs line up)
    const SNAP = { x: 0.5, y: 0.75 };
    const atOf = (q, step) => { const r = (n) => Math.round(n / step) * step; const u = unitOf(); return [+(r(q.x / u.x)).toFixed(2), +(r(-q.y / u.y)).toFixed(2) || 0]; };
    const snapAt = (q) => { const u = unitOf(); return [+(Math.round(q.x / u.x / SNAP.x) * SNAP.x).toFixed(2), +(Math.round(-q.y / u.y / SNAP.y) * SNAP.y).toFixed(2) || 0]; };
    const snapped = (q) => { const [x, y] = snapAt(q), u = unitOf(); return { x: x * u.x, y: -y * u.y }; };
    // (onto a point already drawn, when the pointer is close to it; else onto the grid)
    function target(svg, q) {
      let best = null, bestD = 16;
      for (const h of svg.querySelectorAll(".pg-handle")) {
        const d = Math.hypot(+h.getAttribute("cx") - q.x, +h.getAttribute("cy") - q.y);
        if (d < bestD) { best = h; bestD = d; }
      }
      return best ? { x: +best.getAttribute("cx"), y: +best.getAttribute("cy"), vertex: best.dataset.vertex } : snapped(q);
    }
    function ripple(svg, q) {
      for (const delay of [0, 120]) {
        const c = svgEl("circle", { class: "pg-ripple", cx: q.x, cy: q.y, r: 5 });
        c.style.animationDelay = `${delay}ms`;
        svg.appendChild(c);
        setTimeout(() => c.remove(), 900 + delay);
      }
    }
    function nextPointName() {
      const taken = new Set((model?.vertices ?? []).map((v) => v.id));
      for (let n = 1; ; n++) if (!taken.has(`v${n}`) && !new RegExp(`(^|[^\\w'])v${n}(?![\\w'])`).test(source.value)) return `v${n}`;
    }

    // ---- what is under the pointer ------------------------------------------------------------
    const partAt = (target) => target.closest("[data-edge], .pg-handle");
    function show(target) {
      root.querySelectorAll(".pg-on").forEach((el) => el.classList.remove("pg-on"));
      if (!target) { hover.textContent = ""; return; }
      target.classList.add("pg-on");
      const edge = target.dataset.edge, vertex = target.dataset.vertex;
      const ids = edge ? [target.dataset.from, target.dataset.to] : [vertex];
      const lines = sourceLinesFor(source.value, ids).map((n) => n + 1);
      hover.textContent = `${edge ? `line ${edge}${target.dataset.particle ? ` (${target.dataset.particle})` : ""}` : `point ${vertex}`}${lines.length ? ` · source line ${lines.join(", ")}` : ""}`;
    }
    drawing.addEventListener("pointerover", (e) => { if (!gesture) show(partAt(e.target)); });
    drawing.addEventListener("pointerleave", () => { if (!gesture) show(null); });

    // ---- gestures: move, draw, erase ---------------------------------------------------------
    let gesture = null;
    stageEl.addEventListener("pointerdown", (e) => {
      const svg = drawing.querySelector("svg");
      if (!svg || e.button !== 0) return;
      const handle = e.target.closest(".pg-handle");
      if (tool === "move" && handle) {
        // (the frame holds from here, so the point stays under the pointer, and the diagram is
        // drawn again as it moves: its lines stretch and the other points settle round it)
        e.preventDefault(); stageEl.setPointerCapture(e.pointerId);
        if (!frozen) freeze();
        gesture = { kind: "move", id: handle.dataset.vertex };
      } else if (tool === "draw") {
        // (a click on a line restyles it: see the click handler)
        if (!handle && e.target.closest("[data-edge]")) return;
        e.preventDefault(); stageEl.setPointerCapture(e.pointerId);
        if (!frozen) freeze();
        // (from a point already drawn when the pointer is near it, as the end of a line snaps to one)
        const near = handle ? { x: +handle.getAttribute("cx"), y: +handle.getAttribute("cy"), vertex: handle.dataset.vertex } : target(svg, toSvg(svg, e));
        const start = { x: near.x, y: near.y };
        const band = svgEl("line", { class: "pg-band", x1: start.x, y1: start.y, x2: start.x, y2: start.y });
        svg.appendChild(band);
        gesture = { kind: "draw", from: near.vertex, start, band, svg };
      }
    });
    stageEl.addEventListener("pointermove", (e) => {
      const svg = drawing.querySelector("svg");
      if (!svg) return;
      const ghost = svg.querySelector(".pg-ghost");
      if (!gesture) {
        // (where a click would put a point)
        if (ghost && tool === "draw") { const t = target(svg, toSvg(svg, e)); ghost.setAttribute("cx", t.x); ghost.setAttribute("cy", t.y); }
        return;
      }
      if (gesture.kind === "move") {
        gesture.at = toSvg(svg, e);
        if (!gesture.frame) gesture.frame = requestAnimationFrame(() => {
          gesture.frame = 0;
          draw(writePin(source.value, gesture.id, ...atOf(gesture.at, 0.1)));
          drawing.querySelector(`.pg-handle[data-vertex="${CSS.escape(gesture.id)}"]`)?.classList.add("pg-on");
        });
        return;
      }
      const q = toSvg(gesture.svg, e);
      {
        const t = target(gesture.svg, q);
        gesture.end = t;
        gesture.band.setAttribute("x2", t.x); gesture.band.setAttribute("y2", t.y);
        if (ghost) { ghost.setAttribute("cx", t.x); ghost.setAttribute("cy", t.y); }
        gesture.moved = Math.hypot(q.x - gesture.start.x, q.y - gesture.start.y) > 6;
      }
    });
    stageEl.addEventListener("pointerleave", () => { const ghost = drawing.querySelector(".pg-ghost"); if (ghost) ghost.setAttribute("cx", -1e4); });
    stageEl.addEventListener("pointercancel", () => {
      if (!gesture) return;
      if (gesture.frame) cancelAnimationFrame(gesture.frame);
      gesture = null;
      draw(source.value);
    });
    stageEl.addEventListener("pointerup", (e) => {
      if (!gesture) return;
      const g = gesture; gesture = null;
      if (g.kind === "move") {
        if (g.frame) cancelAnimationFrame(g.frame);
        if (g.at) change(writePin(source.value, g.id, ...atOf(g.at, 0.1)), `Moved ${g.id}.`);
        else draw();
        return;
      }
      g.band.remove();
      const end = g.end ?? target(g.svg, toSvg(g.svg, e));
      let src = source.value, from = g.from;
      const place = (q) => { const id = nextPointName(); const [x, y] = snapAt(q); src = `${src.replace(/\s*$/, "")}\n${id} at (${x}, ${y})`.replace(/^\n/, ""); model.vertices.push({ id }); return id; };
      if (!g.moved) {
        // (a click: a point of its own, on empty space)
        if (!from) { const id = place(end); ripple(g.svg, end); change(src, `Added point ${id}.`); }
        return;
      }
      if (!from) from = place(g.start);
      const to = end.vertex ?? place(end);
      if (to === from) return;
      src = `${src.replace(/\s*$/, "")}\n${from} -- [${brush}] ${to}`.replace(/^\n/, "");
      ripple(g.svg, end);
      change(src, `Drew ${brush} from ${from} to ${to}.`);
    });
    drawing.addEventListener("click", (e) => {
      const hit = partAt(e.target);
      if (!hit) return;
      if (tool === "erase") return erase(hit);
      if (tool === "move" && hit.dataset.object === "large") return openFiller(hit, e);
      if (tool === "draw" && hit.dataset.edge) return restyle(hit, brush);
      if (tool === "move") {
        const ids = hit.dataset.edge ? [hit.dataset.from, hit.dataset.to] : [hit.dataset.vertex];
        const n = sourceLinesFor(source.value, ids)[0];
        if (n === undefined) return;
        const starts = source.value.split("\n").slice(0, n).reduce((s, l) => s + l.length + 1, 0);
        source.focus(); source.setSelectionRange(starts, starts + source.value.split("\n")[n].length);
      }
    });
    function restyle(edge, style) {
      const line = simpleEdge(edge.dataset.from, edge.dataset.to);
      if (!line.test(source.value)) return say(`${edge.dataset.edge} is written as part of a chain or a process: change it in the source.`, true);
      change(source.value.replace(line, `${edge.dataset.from} -- [${style}] ${edge.dataset.to}`), `${edge.dataset.edge} is now ${style}.`);
    }
    function erase(hit) {
      let src = source.value;
      if (hit.dataset.edge) {
        const line = simpleEdge(hit.dataset.from, hit.dataset.to);
        if (!line.test(src)) return say(`${hit.dataset.edge} is written as part of a chain or a process: remove it in the source.`, true);
        return change(src.replace(line, "").replace(/\n{2,}/g, "\n").replace(/^\n/, ""), `Removed ${hit.dataset.edge}.`);
      }
      const id = hit.dataset.vertex;
      const lines = (model?.edges ?? []).filter((ed) => ed.from === id || ed.to === id);
      if (lines.some((ed) => !simpleEdge(ed.from, ed.to).test(src))) return say(`${id} is part of a chain or a process: remove it in the source.`, true);
      for (const ed of lines) src = src.replace(simpleEdge(ed.from, ed.to), "");
      src = src.replace(pinLine(id), "").replace(/\n{2,}/g, "\n").replace(/^\n/, "");
      change(src, `Removed ${id}${lines.length ? ` and its ${lines.length === 1 ? "line" : "lines"}` : ""}.`);
    }

    // ---- the palette: pick a line to draw with, or drop one on a line -----------------------
    root.querySelectorAll(".pg-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        brush = chip.dataset.style;
        root.querySelectorAll(".pg-chip").forEach((c) => c.setAttribute("aria-pressed", String(c === chip)));
        setTool("draw");
      });
      chip.addEventListener("dragstart", (e) => { e.dataTransfer.setData("text/plain", chip.dataset.style); e.dataTransfer.effectAllowed = "copy"; });
    });
    drawing.addEventListener("dragover", (e) => { const edge = e.target.closest?.("[data-edge]"); if (edge) { e.preventDefault(); show(edge); } });
    drawing.addEventListener("drop", (e) => { const edge = e.target.closest?.("[data-edge]"); if (!edge) return; e.preventDefault(); restyle(edge, e.dataTransfer.getData("text/plain")); });

    // ---- inside a large-R jet: click one to choose what it holds --------------------------
    const FILLINGS = [["2 jets", "2j"], ["3 jets", "3j"], ["b + 2 jets (a top)", "1b 2j"], ["b + W → 2 jets", "1b W(2j)"], ["W → 2 jets", "W(2j)"], ["Z → 2 jets", "Z(2j)"], ["H → b b̄", "H(2b)"], ["empty", ""]];
    const filler = document.createElement("div");
    filler.className = "pg-filler"; filler.hidden = true;
    filler.innerHTML = `<div class="pg-filler-title">Inside this large-R jet</div><div class="pg-filler-list">${FILLINGS.map(([name, text]) => `<button type="button" data-fill="${text}">${name}<code>${text || "—"}</code></button>`).join("")}</div><form class="pg-filler-own"><input type="text" placeholder="your own: 1b W(2j)" aria-label="contents"><button type="submit">Set</button></form>`;
    root.appendChild(filler);
    let filling = null;
    // (every large-R jet written in the source, in order: in a line's brackets, [largejet 1b], or in a
    // process, largejet(1b W(2j)); its older names too, LRJ)
    function jetsInSource(src) {
      const found = [], re = /\b(largejet|LRJ|large[ -]r jet|fat jet)\b/gi;
      let m;
      while ((m = re.exec(src))) {
        const word = m[0];
        const lineStart = src.lastIndexOf("\n", m.index) + 1, upTo = src.slice(lineStart, m.index);
        const inBracket = (upTo.match(/\[/g) || []).length > (upTo.match(/\]/g) || []).length;
        if (inBracket) {
          const close = src.indexOf("]", m.index), comma = src.indexOf(",", m.index);
          const end = comma >= 0 && comma < close ? comma : close;
          found.push({ from: m.index, to: end, write: (inside) => `${word}${inside ? " " + inside : ""}` });
        } else {
          let end = m.index + word.length;
          if (src[end] === "(" && !/^\(\s*>/.test(src.slice(end))) { let depth = 0; do { if (src[end] === "(") depth++; if (src[end] === ")") depth--; end++; } while (depth > 0 && end < src.length); }
          found.push({ from: m.index, to: end, write: (inside) => `${word}${inside ? `(${inside})` : ""}` });
        }
      }
      return found;
    }
    function openFiller(edge, e) {
      const jets = [...drawing.querySelectorAll('[data-object="large"]')];
      filling = { k: jets.indexOf(edge) };
      const box = root.getBoundingClientRect();
      filler.style.left = `${Math.min(e.clientX - box.left + 8, root.clientWidth - 250)}px`;
      filler.style.top = `${e.clientY - box.top + root.scrollTop + 8}px`;
      filler.hidden = false;
      filler.querySelector("input").value = "";
    }
    function fill(inside) {
      if (!filling) return;
      const jets = jetsInSource(source.value), jet = jets[filling.k] ?? (jets.length === 1 ? jets[0] : undefined);
      filler.hidden = true;
      if (!jet) return say("Can't find this large-R jet in the source: write its contents as [largejet 1b W(2j)] or largejet(1b W(2j)).", true);
      change(source.value.slice(0, jet.from) + jet.write(inside.trim()) + source.value.slice(jet.to), inside ? `The large-R jet now holds ${inside}.` : "The large-R jet is empty.");
      filling = null;
    }
    filler.addEventListener("click", (e) => { const b = e.target.closest("[data-fill]"); if (b) fill(b.dataset.fill); });
    filler.querySelector("form").addEventListener("submit", (e) => { e.preventDefault(); fill(filler.querySelector("input").value); });
    document.addEventListener("pointerdown", (e) => { if (!filler.hidden && !filler.contains(e.target) && !e.target.closest?.('[data-object="large"]')) filler.hidden = true; }, { signal });

    // ---- autocomplete: what fits where the cursor is ------------------------------------------
    // (switches at the start of a line; inside [ ] the line styles, particles, objects and
    // options; in a process, particles and objects; in edges, the diagram's own point names)
    const SWITCH_WORDS = ["layout", "grid", "background", "colour flow", "charge colour", "colours", "size", "scale", "view", "projection", "rotate", "show intermediate", "reconstruct", "in", "out", "hadron", "meson", "baryon", "note", "title", "arrows", "dots", "final plane", "debug", "lattice", "boundary", "wilson loop", "plaquette", "link", "polyakov loop", "site", "axes", "every fermion", "every photon", "every gluon", "every scalar", "horizontal", "vertical", "inline", "reveal"];
    // (objects are particles by name, largejet, bjet: only the adjective is a word of its own)
    const OBJECT_WORDS = ["displaced"];
    const OPTION_WORDS = ["label=", "label'=", "momentum=", "momentum'=", "reversed momentum=", "insertion=", "with arrow=", "with reversed arrow=", "bend=", "half left", "half right", "quarter left", "quarter right", "out=", "in=", "looseness=", "color=", "no label", "no arrow", "dot", "empty dot", "crossed dot", "square dot", "blob", "small blob", "hatched blob", "nucleus=", "cone", "jet", "pulse", "lifetime", "radiation", "brace", "cap", "particle="];
    const vocabulary = (kind) => {
      const lib = window.feynjs;
      const particles = lib.particleNames ? lib.particleNames() : [], styles = lib.lineStyles ? Object.keys(lib.lineStyles) : [];
      if (kind === "switch") return [...SWITCH_WORDS.map((w) => ({ word: w, kind: "switch", insert: `${w}: ` })), ...particles.map((w) => ({ word: w, kind: "particle" }))];
      if (kind === "bracket") return [...styles.map((w) => ({ word: w, kind: "line" })), ...particles.map((w) => ({ word: w, kind: "particle" })), ...OBJECT_WORDS.map((w) => ({ word: w, kind: "object" })), ...OPTION_WORDS.map((w) => ({ word: w, kind: "option" }))];
      if (kind === "process") return [...particles.map((w) => ({ word: w, kind: "particle" })), ...OBJECT_WORDS.map((w) => ({ word: w, kind: "object" }))];
      return (model?.vertices ?? []).map((v) => ({ word: v.id, kind: "point" }));
    };
    const menu = document.createElement("div");
    menu.className = "pg-complete"; menu.hidden = true; menu.setAttribute("role", "listbox");
    root.appendChild(menu);
    let choices = [], picked = 0, token = null;
    // (where the cursor is in the editor, in page pixels: a copy of the text up to it, laid out alike)
    function caretPoint() {
      const style = getComputedStyle(source), copy = document.createElement("div");
      for (const k of ["fontFamily", "fontSize", "fontWeight", "lineHeight", "letterSpacing", "paddingTop", "paddingLeft", "paddingRight", "borderTopWidth", "borderLeftWidth", "boxSizing", "whiteSpace", "wordWrap", "tabSize"]) copy.style[k] = style[k];
      copy.style.position = "absolute"; copy.style.visibility = "hidden"; copy.style.whiteSpace = "pre-wrap"; copy.style.width = source.clientWidth + "px";
      copy.textContent = source.value.slice(0, source.selectionStart);
      const mark = document.createElement("span"); mark.textContent = "\u200b"; copy.appendChild(mark);
      root.appendChild(copy);
      const box = root.getBoundingClientRect(), at = mark.getBoundingClientRect(), from = copy.getBoundingClientRect();
      const ed = source.getBoundingClientRect();
      const point = { x: ed.left - box.left + (at.left - from.left) - source.scrollLeft, y: ed.top - box.top + root.scrollTop + (at.top - from.top) - source.scrollTop + parseFloat(style.lineHeight || "16") };
      copy.remove();
      return point;
    }
    function closeMenu() { menu.hidden = true; choices = []; token = null; }
    function suggest() {
      const caret = source.selectionStart;
      if (caret !== source.selectionEnd) return closeMenu();
      const before = source.value.slice(0, caret), lineStart = before.lastIndexOf("\n") + 1, line = before.slice(lineStart);
      const word = /[\w+\-~'*]*$/.exec(line)[0];
      if (!word) return closeMenu();
      const open = line.lastIndexOf("["), shut = line.lastIndexOf("]");
      const kind = open > shut ? "bracket" : line.trim() === word ? "switch" : /(^|\s)>(\s|$)/.test(line) || /^[\w+\-~]+(\s+[\w+\-~]+)*\s*$/.test(line) && !line.includes("--") ? "process" : "points";
      const lower = word.toLowerCase();
      const seen = new Set();
      choices = vocabulary(kind).filter((c) => c.word.toLowerCase().startsWith(lower) && c.word !== word && !seen.has(c.word) && seen.add(c.word))
        .sort((a, b) => a.word.length - b.word.length).slice(0, 8);
      if (!choices.length) return closeMenu();
      token = { from: caret - word.length, to: caret };
      picked = 0;
      menu.innerHTML = choices.map((c, k) => `<div class="pg-choice${k === 0 ? " pg-picked" : ""}" role="option" data-k="${k}"><span>${c.word.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</span><em>${c.kind}</em></div>`).join("");
      const at = caretPoint();
      menu.style.left = `${Math.min(at.x, root.clientWidth - 220)}px`; menu.style.top = `${at.y + 2}px`;
      menu.hidden = false;
    }
    function accept(k) {
      if (!token || !choices[k]) return;
      const c = choices[k], text = c.insert ?? c.word;
      const v = source.value;
      source.value = v.slice(0, token.from) + text + v.slice(token.to);
      const caret = token.from + text.length;
      source.setSelectionRange(caret, caret);
      closeMenu(); later();
    }
    source.addEventListener("input", suggest);
    source.addEventListener("click", closeMenu);
    source.addEventListener("blur", () => setTimeout(closeMenu, 150));
    source.addEventListener("keydown", (e) => {
      if (menu.hidden) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        picked = (picked + (e.key === "ArrowDown" ? 1 : choices.length - 1)) % choices.length;
        menu.querySelectorAll(".pg-choice").forEach((el, k) => el.classList.toggle("pg-picked", k === picked));
      } else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); accept(picked); }
      else if (e.key === "Escape") { e.preventDefault(); closeMenu(); }
    });
    menu.addEventListener("mousedown", (e) => { const el = e.target.closest(".pg-choice"); if (el) { e.preventDefault(); accept(+el.dataset.k); } });

    // The inspector, engineering grid and draft edits load only on first use.
    let design = null, retries = 0;
    const designButton = $('[data-do="design"]');
    async function openDesign() {
      if (design) {
        if (design.dirty()) return say("Choose Apply or Cancel to leave this draft.");
        return design.close();
      }
      if (gesture || designButton.disabled) return;
      designButton.disabled = true;
      try {
        const url = new URL("./playground-design.js", import.meta.url);
        if (retries) url.searchParams.set("retry", retries);
        const { startDesign } = await import(url);
        if (signal.aborted || gesture) return;
        if (timer) draw();
        closeMenu();
        filler.hidden = true;
        design = startDesign({
          root, signal, stage: stageEl, drawing, source, model, fit, say,
          example: EXAMPLES["e⁺e⁻ → μ⁺μ⁻"],
          finish(next, note) {
            design = null;
            designButton.setAttribute("aria-pressed", "false");
            if (next !== undefined && next !== source.value) {
              frozen = null;
              change(next, note ?? "Positions applied.");
            } else {
              draw(source.value);
              showHint();
            }
            designButton.focus({ preventScroll: true });
          },
        });
        designButton.setAttribute("aria-pressed", "true");
      } catch (error) {
        retries++;
        say("Design could not open. Try again. " + error.message, true);
      } finally { designButton.disabled = false; }
    }

    // ---- controls -----------------------------------------------------------------------------
    function setTool(name) {
      const was = tool;
      tool = name;
      // (drawing: the frame as it is now holds while the tool is on; leaving it, the drawing fits again)
      if (name === "draw" && was !== "draw") freeze();
      if (name !== "draw" && was === "draw") { frozen = null; draw(); }
      root.querySelectorAll("[data-tool]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tool === name)));
      const svg = drawing.querySelector("svg");
      if (svg) { svg.classList.remove("pg-tool-move", "pg-tool-draw", "pg-tool-erase"); svg.classList.add(`pg-tool-${name}`); }
      showHint();
    }
    root.querySelectorAll("[data-tool]").forEach((b) => b.addEventListener("click", () => setTool(b.dataset.tool)));
    source.addEventListener("input", () => { updateHistory(); updateLines(); frozen = null; later(); });
    root.querySelectorAll(".pg-example").forEach((menu) => menu.addEventListener("change", (e) => {
      if (!e.target.value) return;
      frozen = null; change(EXAMPLES[e.target.value]); e.target.value = "";
    }));
    root.querySelectorAll("[data-switch]").forEach((sel) => sel.addEventListener("change", () => {
      let src = writeSwitch(source.value, sel.dataset.switch, sel.value);
      if (sel.dataset.switch === "layout" && sel.value !== "grid") src = writeSwitch(src, "grid", "");
      change(src);
    }));
    root.querySelectorAll("[data-grid]").forEach((b) => b.addEventListener("click", () => change(writeSwitch(source.value, "grid", b.dataset.grid))));
    $(".pg-styling").addEventListener("change", (e) => {
      let src = source.value;
      for (const k of STYLING_KEYS) src = writeSwitch(src, k, "");
      for (const [k, v] of Object.entries(STYLINGS[+e.target.value].lines)) src = writeSwitch(src, k, v);
      change(src);
    });
    const save = (blob, name) => { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
    const standalone = () => feynjs.render(source.value, { idPrefix: "pgx", standalone: true, predict });
    root.addEventListener("click", async (e) => {
      const what = e.target.closest("[data-do]")?.dataset.do;
      if (!what) return;
      if (e.target.closest(".pg-pop")) $(".pg-export").focus({ preventScroll: true });
      closePopups();
      if (what === "studio") {
        if (design) return say("Close Design before opening Studio.", true);
        const button = $('[data-do="studio"]');
        button.disabled = true;
        try {
          const studio = await import("./contract-studio.js");
          if (!signal.aborted) await studio.openStudio(source.value, writePin, change, save, signal, toHash);
        } catch (error) { say("Studio could not open. " + error.message, true); }
        finally { button.disabled = false; }
        return;
      }
      if (what === "design") return openDesign();
      if (design && ["share", "svg", "png", "tikz", "data"].includes(what)) {
        if (design.dirty()) return say("Apply or cancel your design before sharing or exporting.", true);
        design.close();
      }
      if (what === "expand") return full(!root.classList.contains("pg-full"));
      if (what === "close") return output.close();
      if (what === "plus") return scale(Math.min(3, zoom + 0.25));
      if (what === "minus") return scale(Math.max(0.5, zoom - 0.25));
      if (what === "fit") return scale(1, true);
      if (what === "data") {
        draw();
        if (model) showOutput("Diagram data", JSON.stringify(model, null, 2));
        return;
      }
      if (["svg", "png", "tikz"].includes(what)) {
        draw();
        if (!model || !source.value.trim()) return say("Enter a valid diagram to export.", true);
      }
      if (what === "undo") undo();
      else if (what === "why") change(writeSwitch(source.value, "debug", readSwitch(source.value, "debug") === "on" ? "" : "on"));
      else if (what === "redo") redo();
      else if (what === "random") {
        const names = Object.keys(EXAMPLES).filter((k) => EXAMPLES[k] !== source.value);
        frozen = null; change(EXAMPLES[names[Math.floor(Math.random() * names.length)]]);
      } else if (what === "share") {
        draw();
        try { await navigator.clipboard.writeText(location.href); say("Link copied: it holds the source, so the diagram opens as you see it."); }
        catch (err) { say(location.href); }
      } else if (what === "svg") save(new Blob([standalone()], { type: "image/svg+xml" }), "diagram.svg");
      else if (what === "png") {
        const img = new Image(), url = URL.createObjectURL(new Blob([standalone()], { type: "image/svg+xml" }));
        img.onload = () => {
          const k = 3, c = document.createElement("canvas"); c.width = img.width * k; c.height = img.height * k;
          const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
          c.toBlob((b) => save(b, "diagram.png")); URL.revokeObjectURL(url);
        };
        img.src = url;
      } else if (what === "tikz") {
        try { showOutput("TikZ code", feynjs.toTikz(source.value,{predict})); }
        catch (err) { say(String(err.message || err), true); }
      }
    });
    document.addEventListener("keydown", (e) => {
      if (!root.isConnected || output.open || design || e.defaultPrevented) return;
      if (e.key === "Escape") {
        const popup = $(".pg-pop:not([hidden])");
        if (popup) { closePopups(); popup.previousElementSibling.focus(); }
        else if (!filler.hidden) filler.hidden = true;
        else if (root.classList.contains("pg-full")) full(false);
      }
      if (document.activeElement.matches("input,textarea")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") { e.preventDefault(); (e.shiftKey ? redo : undo)(); }
    }, { signal });

    const shared = fromHash(), openDraft = shared && location.hash.split("&").includes("studio=1");
    source.value = shared ?? EXAMPLES["Top pair, decayed"];
    draw();
    if (openDraft) $('[data-do="studio"]').click();
  }

  return build;
})();
