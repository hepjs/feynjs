# Internals

How the code is laid out, and how to extend it.

## Architecture

`src/page.ts` defines the public synchronous renderer. The browser adds automatic
page startup. The ESM entry also exposes source inspection tools. Both paths
call `src/studio/index.ts`. The `feynjs/studio` import is an alias of the ESM entry.

1. `src/parse/` expands a manuscript into a Diagram. `src/semantics/` converts
   the Diagram or a physics card into a graph with stable owners. Model definitions
   resolve particle UIDs and property PIDs independently of drawing style.
2. `src/topology/` binds selectors against a graph. `src/layout/` executes the
   selected profile and produces points, traces and routes in points. The positive
   y axis points up. A source unit spans one pitch. A manual graph preserves its pins.
3. `src/studio/` translates the resolved graph and routes into a Job. Lattice
   and event projections also produce Jobs. `src/graphics/` compiles the cards in
   draw order. `src/typography/` supplies measured contours.
4. `src/backends/` serializes the Scene to SVG, TikZ, PDF or canvas.
   Each part retains panel, owner, call and part identity. The editor can reuse
   these addresses without parsing SVG geometry.

The build validates the embedded resources before bundling. External libraries,
themes and jobs use the schema readers at runtime. The picture cache retains a
bounded set of frozen scenes and snapshots. Registering a particle or line style
changes the key. Imported resources and explicit solver options bypass that cache.

## Extending feynjs

A particle is one line in the registry, `"sneutrino": susy("dash", "\\tilde\\nu")`. From then on
`[sneutrino]` draws a dashed SUSY line labelled ν̃:

```feynman
i1 [e-] -- a -- i2 [e+]
a -- [Z] b
b -- f1 [sneutrino]
b -- f2 [sneutrino]
```

```text
i1 [e-] -- a -- i2 [e+]
a -- [Z] b
b -- f1 [sneutrino]
b -- f2 [sneutrino]
```

The common changes, step by step. Each ends with `npm test && npm run typecheck` and, for anything
visible, a look at the preview sheet ([Testing](https://hepjs.github.io/feynjs/about/contributing/#testing)).

### Add a particle

One line in `src/particles/registry.ts`, using the helpers there:

```ts
"Zd": wave("Z_d"),                // a dark photon: a wave labelled Z_d
"sneutrino": susy("dash", "\\tilde\\nu"),
```

Then add it to the [Particles](https://hepjs.github.io/feynjs/authoring/particles/) page, which is kept by hand. A particle needed by one page only can be added
at run time with [`registerParticle`](https://hepjs.github.io/feynjs/get-started/api/#registerparticle) instead.

### Change appearance or layout

Define geometry with RIDs in `contracts/render/packs/`. Bind selections to
UIDs, model scope or properties. Set ink and lengths in the theme. Layout cards
live in `contracts/layout/packs/`. Pair each rule with a selector and an
acceptance test. A new operator needs a closed schema, a protocol signature,
a runtime implementation and tests for acceptance and rejection.

Regenerate schemas with `node scripts/layout-contracts/generate.ts` and
`node scripts/render-contracts/generate.ts`. The frozen pre-switch fixtures
are independent references for replay. Review changes to the current coordinate
snapshots before using `npm run approve-layouts`.

### Extend the process syntax

`src/parse/chains.ts` turns process lines into edges. A change there needs a test in
`test/feynjs.test.ts`, and an example in [Processes](https://hepjs.github.io/feynjs/authoring/processes/).

