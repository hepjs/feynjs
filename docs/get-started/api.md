# JavaScript API

```js
import { render } from "feynjs";
const svg = render("e- e+ > Z > mu- mu+");   // SVG markup, ready to put in a page
```

```feynman
e- e+ > Z > mu- mu+
```

```js
import { render, run, check, describe, measure, toTikz, registerParticle } from "feynjs";
```

The browser exposes `window.feynjs`. Use the root ESM import for the additional
source tools such as `check`, `measure`, `explain` and `describe`. See
[Contract Studio](../authoring/engines.md#contract-studio) for migration and rollback.

## Install

=== "npm"

    ```sh
    npm install feynjs
    ```

    ```js
    import { render } from "feynjs";
    ```

=== "From source"

    ```sh
    git clone https://github.com/hepjs/feynjs.git && cd feynjs
    npm install
    npm run build      # dist/feynjs.mjs (ES module), dist/feynjs.min.js (script tag), feynjs-tikz
    ```

### From JavaScript

`render` takes the source and returns the SVG as a string. It works the same in a browser, in Node
and in a build step:

```js
import { render } from "feynjs";
import { writeFileSync } from "node:fs";

const source = `
  i1 [q] -- a -- f1 [q']
  i2 [b] -- b -- f2 [t]
  a -- [W] b
`;

// standalone: black on white, correct outside a themed page (slides, papers, editors)
writeFileSync("single-top.svg", render(source, { standalone: true }));
```

In a component framework, put the string into the page as HTML, for example in React with
`<div dangerouslySetInnerHTML={{ __html: render(source) }} />`. The SVG is built from your source
text, so it carries no script.

The same source is drawn only once: `render` keeps the last 256 diagrams, so a page that redraws
often is cheap. Every function and option is below.

## Drawing

### render

```ts
render(source: string, options?: RenderOptions): string
```

The diagram as SVG markup. Throws `FeynError` on a mistake in the source. Lines of `---` split
the source into [panels](../authoring/syntax.md#panels-and-switches). The last 256 diagrams drawn are remembered, so
drawing the same source again costs nothing.

| Option | Default | Meaning |
|---|---|---|
| `idPrefix` | `"feyn"` | Use a unique prefix for each SVG on a page. |
| `model` | `false` | Include JSON metadata and editable positions. |
| `columns` | panel count | Arrange panels in columns. |
| `predict` | absent | Pass the predictor from `feynjs/experimental` for GNN or Voronoi. |

### run

```ts
run(options?: RunOptions): void
```

Draws every element on the page that holds diagram source, replacing its text with the SVG.
Takes every `render` option, plus:

| Option | Default | Meaning |
|---|---|---|
| `querySelector` | `".feynman:not([data-processed])"` | which elements hold source |
| `root` | `document` | where to look |
| `download` | `false` | a quiet download icon on each diagram, offering it as SVG, PNG, TIFF or TikZ |
| `tooltips` | `false` | a card with a particle's properties when the pointer rests on its label |

Each element drawn gets `data-processed` and the class `feynjs-rendered`, so calling `run` again
draws only what is new. An element whose source has a mistake shows the message and the source in
a `pre.feynjs-error` instead.

## Reading

### check

```ts
check(source: string): Finding[]
// Finding: { severity: "error" | "warning", rule: string, message: string, vertex?: string }
```

Structural lint: fermion pairing and flow, unconnected vertices, unlabelled legs. See
[Checking diagrams](../authoring/checks.md#check).

### describe

```ts
describe(source: string): Description
```

`{ process, incoming, outgoing, propagators, vertices, loops, pieces, hadrons }`. See
[Checking diagrams](../authoring/checks.md#describe).

### measure

```ts
measure(source: string): Quality
```

`{ crossings, crowdedVertices, crowdedLabels, smallestAngle, stubs, aspect, problems }`. See
[Checking diagrams](../authoring/checks.md#measure).

### explain

```ts
explain(source: string): string
```

The diagram in plain English, for alt text: a summary, then the details. Every SVG carries the
summary as its `aria-label` and the details in its `<desc>` (`aria-describedby` points at it). See
[Checking diagrams](../authoring/checks.md#explain).

### parse

```ts
parse(source: string): Diagram
```

The source as data, before layout: `{ vertices, edges, hadrons, directives }`. Process lines are
already expanded into edges.

## A diagram as data

`render`, `check`, `describe`, `explain`, `measure` and `toTikz` each take the source as text, or
the diagram as data: `{ incoming, outgoing, vertices, edges, switches }`. `toSource(data)` returns
the source it is drawn from, in the [hand-over format](interchange.md);
`INTERCHANGE_VERSION` is the version of that format this feynjs reads.

## The drawing's parts, by name

Each path carries `data-panel`, `data-owner`, `data-call` and `data-part`.
Use the panel and owner together for selection. With `model: true`, parse
`metadata.feynjs-model` as JSON. Multi-panel results provide a `panels` array.
A vertex's `at` pair uses source coordinates. Its `x` and `y` use the SVG frame.

## Exporting

### toTikz

`toTikz(source, {standalone: false})` returns a TikZ picture. The default
is a complete document. Set `unit` to a positive length in centimetres per
source unit. All labels and strokes use the resolved geometry of the scene.

### fromTikz

```ts
import { fromTikz } from "feynjs/tikz";
fromTikz(tex: string): string[]
```

Every TikZ-Feynman picture in a LaTeX text (`\feynmandiagram`, the `feynman` environment, or a
picture's body alone) as feynjs's lines, one string per picture, in order: the one-way step that
brings a paper's diagrams to feynjs. A module of its own, so a page that only draws diagrams does
not load it; in a page, `dist/feynjs-tikz.min.js` defines `feynjsTikz.fromTikz`. See
[TikZ-Feynman](../setup/tikz-feynman.md#converting-a-papers-pictures).

## Particles and styles

### registerParticle

```ts
registerParticle(name: string, particle: Particle): void
// Particle: { style: EdgeStyle, label: string, anti?: boolean }
```

Adds a particle name, usable on lines, on legs and in processes.

```js
feynjs.registerParticle("ALP", { style: feynjs.lineStyles.scalar, label: "a" });
feynjs.registerParticle("Zd", { style: feynjs.lineStyles.photon, label: "Z_d" });
```

`anti: true` makes it an antiparticle: its arrow runs against its direction of travel.

### registerLineStyle

```ts
registerLineStyle(name: string, style: EdgeStyle): void
// EdgeStyle: { line: "plain" | "wave" | "coil" | "dash" | "dot" | "double" | "triple" | "jet" | "none",
//              arrow: 0 | 1 | -1 | 2, overlay?: boolean, heavy?: boolean, color?: string, cls?: string }
```

Adds a generic style, usable as `a -- [name] b`. `arrow` is 1 along the line, -1 against it, 2 for
two clashing arrows (Majorana), 0 for none.

### lookupParticle, particleNames, lineStyles

```ts
lookupParticle(name: string): Particle | undefined
particleNames(): string[]
lineStyles: Record<string, EdgeStyle>
```

The registry, for reading. [Particles](../authoring/particles.md) lists every built-in name.

## Theme

Pass a theme card to `documentView(source, {theme: themes.night})`.
See [Theme settings](../setup/theme.md).

## Errors

### FeynError

```ts
class FeynError extends Error { line?: number }
```

Thrown for a mistake in the source. `message` starts with the line number (`line 2: unclosed [`)
and `line` holds it.

## For programs and AI tools

Use `feynjs studio inspect diagram.feyn` for per-panel owners, coordinates,
layout diagnostics and rendering calls. Keep the original source alongside
exported pictures. Use the structured layout or job output to verify edits.
