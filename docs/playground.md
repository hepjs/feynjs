---
hide:
  - navigation
  - toc
---

<div class="feynjs-no-source" hidden></div>

# Playground { .feynjs-hidden }

<div data-feynjs-playground></div>

## How to use it

- **Source** updates the drawing as you type. Pick a diagram from **Examples** or
  use the shuffle button to try a random one. The message below the canvas helps you fix errors.
- **Move**: drag a point; dropping it writes `b at (x, y)` into the source. Click a part to
  select the source line that made it.
- **Draw** lets you place a point in empty space or drag between points to connect them.
  Filter the **Library** to find a line or particle. Choose one to draw with it, or drag it
  onto an existing line to change its style.
- **Erase**: click a point or a line to remove it.
- Open **Layout and appearance** above the canvas to change the layout, style or size
  in the source. **Why?** adds `debug: on` and marks each line with the
  [family of rules](authoring/engines.md#why-a-line-is-where-it-is) that shapes it.
- **Undo** and **Redo** step through edits. **Share** copies a link containing the source.
  **Export** downloads SVG or PNG, or opens TikZ code for copying.
- Drag a panel divider or focus it and press the arrow keys to resize it on a wide screen.
  Use the panel buttons to hide or restore **Source** and **Library**. Zoom and **Fit diagram**
  change the preview only. Press **Esc** to leave full screen.

The pointer changes only lines written on their own (`a -- [gluon] b`); a chain or a process
is changed in the source.

## Design on a grid

Choose **Examples → e⁺e⁻ → μ⁺μ⁻**, keep **Forces** and click **Design**. Select
point `b` on the canvas or in the inspector. Set **X** to `2` and **Y** to `0.5`.
The preview moves the right interaction vertex up by half a row. Review **Source
changes**, then choose **Apply**. **Undo** restores the entire previous source.

- **Hold others** keeps the other points in place by writing their positions too.
  In this example the draft adds six pins.
- **Allow reflow** writes only the points you move. The example adds just
  `b at (2, 0.5)`. The forces can move the other five points. Existing pins stay in place.
- **Undo edit** steps back inside a draft. **Esc** cancels a drag, or closes an idle
  session. **Cancel** discards the draft. Apply or cancel before sharing or exporting.

### Engineering grid and Force

The grid has square cells with a heavier line every five cells in both directions.
The small cross marks the source origin. Choose 5, 10 (default) or 20 cells per
X unit. The grid stays anchored as you zoom. Positive Y points up, and its source
step depends on the diagram's unit scale.

Drag a handle to snap to the guides. Hold **Alt** or turn off **Snap to grid** to
move freely. With the canvas focused, arrow keys move one grid step.
Typing coordinates always bypasses snapping.

**Snap all to grid** aligns unpinned points to the nearest intersections. **Square** and
**Isometric** instead propose positions from the existing [Grid layout](authoring/engines.md).
These commands rearrange points that were free when you opened Design.
Applying a proposal saves absolute positions and keeps your Force or Manual layout.
The guides and handles stay out of exports. An explicit background or **Why?**
setting still belongs to the drawing.

### Which sources can I edit?

Use a single diagram of named points and edges with Forces or Manual. For a
multi-panel figure, open one panel without its caption. Process shorthand such
as `p p > t tbar` generates point names automatically. It opens with read-only
guides, as do Grid layouts, transformed views, relative placements and ambiguous
position statements. **Open editable example** loads a named diagram you can
try. Use **Undo** to recover your previous source.

## Every part has a name

Each line's group in the SVG carries `data-edge="a--b"` with its ends and particle, each drawn
point `data-vertex="b"`, and the playground asks for the whole diagram as data too (`render(source, { model: true })`), in
`<metadata class="feynjs-model">`: every point with where it is drawn, every line with its
ends and particle. Select **Diagram data** below the source to view or copy the JSON.
A program, or a language model,
asked to "make the line from `b` to `f1` dashed" finds the part by name and changes the source,
rather than guessing from a picture.
