# Contracts v1 development and acceptance ledger

The acceptance case is neutron beta decay at two resolutions. Each example has
its own UID. Both use the local name proton. The model scopes determine the
definition used in the check and the drawing.

| Work item | Implementation | Acceptance evidence | Status |
| --- | --- | --- | --- |
| Catalog format | `src/contracts/schema.ts`, `contracts/schema.json` | Package schema matches the runtime schema; malformed IDs and unsupported values are rejected. | Passed |
| UID/PID resolution | `loadContracts`, model member lists | Tests exercise duplicate identifiers, unknown references, same-name definitions, explicit UID selection, wrong-model examples and independent inspections. | Passed |
| Rule dispatch | `src/contracts/rules.ts` | Tests reuse the additive operator under a new PID, compare fractions beyond machine precision and exercise both SU(2) and multiplicative checks. | Passed |
| Incomplete definitions | Sparse property maps | The effective proton omits colour; zero charge, failed conservation and an unknown charge produce different records. A disabled rule emits no finding. | Passed |
| Physical incidence | Vertex roles, line endpoints, composite group membership | Tests reject incorrectly directed external legs and repeated or incorrect constituents. Checks count both ends of a self-loop by construction. | Passed |
| Nucleon example | `beta-nucleon` in `nucleon-eft` | The proton line resolves to `proton-effective`. The contact vertex passes the charge rule. | Passed |
| Valence example | `beta-valence` in `valence-quarks` | Both weak vertices and both grouped boundaries pass. The outgoing brace resolves to `proton-valence`. | Passed |
| Output | `feynjs/contracts`, CLI inspect/render, SVG metadata | Rendered both SVGs, parsed their XML and metadata and visually checked their lines and braces. Tested the npm tarball through both JS and the installed binary. | Passed |
| Compatibility | Separate optional entry point and CLI subcommand | Locked project build, TypeScript and full tests passed on the PR branch, including approved layouts and LaTeX compilation. | Passed |
| Documentation | Authoring guide, CLI walkthrough and changelog | Clean Zensical build produced the linked contracts page. | Passed |

## Reproduce

From a fresh checkout with Pixi, run `pixi run --locked test` for the build,
typecheck and full suite. After building, `pixi run node --test
test/contracts.test.ts` runs only the contract regressions. Run `pixi run -e
docs docs` to build the guide. The two CLI invocations that produce the
drawings are in [the walkthrough](../docs/authoring/contracts.md).

To check distribution, run `npm pack`, install that tarball in a clean npm
project and import `feynjs/contracts`. The installed example is
`node_modules/feynjs/contracts/beta-decay.json`. Run both render commands and
inspect the four findings from the valence example. CI runs the contract tests
alongside the main unit suite after the build.

## Scope

The catalog records explicit diagrams and checks supplied quantum numbers.
New definitions using an existing type require only card data. A new
combination law needs its own tested operator. Interaction generation, general
CP transformations and orbital angular momentum inference are outside v1.

## UFO model library acceptance

| Deliverable | Verification |
| --- | --- |
| 23 physics catalogs from four pinned sources | Recompile each pair of upstream tables with `scripts/import-ufo.py`. Compare JSON bytes and the original particle and vertex declaration counts. |
| 1,109 memberships referencing 220 global field definitions and 23,320 ordinary interactions | The contract suite loads every card and checks all vertices for registered field content, tensor-slot references and exact electric charge. |
| Crossing and model selection | Z to muons resolves the signed PDGs. A charge-balanced flavor-changing Z vertex is rejected in this SM. Invalid slot numbers and tensor indices are rejected. |
| CLI, JavaScript and SVG | Exercise list, inspect and render for the SM neutral current, gluino–quark–squark, a pseudoscalar dark mediator and a four-top SMEFT contact interaction. |
| Backwards compatibility | The original nucleon examples use the existing inspect/render entry points. The optional UFO interaction table additionally constrains model-aware examples. |

Sources are pinned in [sources.json](sources.json). Field counts include
model-specific repetitions and unphysical fields. Tensor and parameter symbols
refer to the source UFO. Parameter restrictions and numerical amplitudes are
outside this catalog.

## Global particle registry migration

The 23 distributed model cards reference the append-only UID list in
[particles.json](particles.json). The migration compared every original member's
attributes and conjugate and all 23,320 ordered vertex definitions against the
previous cards. The import manifest adds the mixing-basis property for 17
supersymmetric fields. Reimporting each source against the committed registry
in reverse model order reproduces the card bytes and the registry bytes.

The regression suite covers shared electrons, distinct mass conventions,
neutralinos with different mixing bases, global UID resolution and rejection
of a registered field outside the selected model. The standalone beta-decay
fixture continues to exercise legacy catalogs and their original UIDs.
