# Contributing to feynjs

Thank you for helping. The full guide is on the docs site, under Reference: Contributing
(`docs/get-started/guides/contributing.md`). This is the short version.

## How a diagram is made

```
source text ──parse──▶ Diagram ──layout──▶ positions ──render──▶ SVG
```

| Folder | What it does | Start here |
|---|---|---|
| `src/parse/` | Text to a `Diagram`: vertices, lines, options; the process syntax (`p p > t t~`), loops (`{t}`) and production modes (`ggF`, `VBF`) | `parse.ts`, `chains.ts` |
| `src/particles/` | Names to line styles, labels and properties (`e-`, `W+`, `gluino`, `t~`) | `registry.ts` |
| `src/semantics/` | Diagram and physics adapters | `graph.ts` |
| `src/topology/`, `src/layout/` | Selector binding, placement and routing | `index.ts` |
| `src/studio/` | Graph to Job and document assembly | `index.ts` |
| `src/graphics/`, `src/backends/` | Scene compilation and output | `compile.ts` |
| `src/typography/` | Mathematical labels and outlines | `index.ts` |
| `src/tools/` | Source inspection and quality | `prepare.ts` |
| `contracts/` | Models, layout rules, drawing cards and themes | `layout/packs/`, `render/packs/` |
| `src/model.ts` | The data types shared by all of the above | |

## Making a change

1. Write the smallest diagram that shows the problem or the feature, and keep it: it becomes a
   test, or an example in `examples/`.
2. Fix it with a general rule, not a case for one figure. A rule that helps one diagram usually
   moves others: `npm test` lists every layout that moved.
3. Look at what moved, against the papers the diagrams come from, one diagram at a time. If the
   change is meant, approve the new layouts (`npm run build && npm run approve-layouts`) and say
   in the pull request which moved and why.
4. Describe new syntax in `docs/authoring/`, and add a line to `CHANGELOG.md`.

```bash
npm ci
npm run typecheck && npm run build && npm test
npm run docs          # the site, into site/ (needs `pip install -r requirements-docs.txt`)
```

## Conventions

- Names say what things are; comments say why, in plain words.
- Numbers belong in `contracts/render/packs/paper.theme.json`, not in the code that uses them.
- A diagram that draws badly is a bug: open an issue with its source and, if you can, the figure
  it should look like.
