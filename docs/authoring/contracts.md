# Model cards

A model card selects particle definitions, examples and checks by reference. The
same name can refer to different definitions in different models. For instance,
both examples in the [beta-decay catalog](https://github.com/hepjs/feynjs/blob/main/contracts/beta-decay.json)
use the title *Neutron beta decay*. One shows a nucleon current. The other shows
the charged current between valence quarks.

Existing `.feyn` drawings use the ordinary `render` and `check` entry points
without selecting a physics model. On a model card, omitting `interactions`
keeps the diagram's authored vertices and runs the selected property checks.
Providing a table additionally enforces its allowed field combinations.
An explicit `"interactions": []` therefore declares zero allowed interactions.

## Built-in particle physics models

All 23 built-in model cards refer to one list of **220 particle definitions**
in `contracts/particles.json`. Each `contracts/models/*.json` file contains
the model UID, source, enabled rule PIDs, example UIDs, particle UIDs and
interactions. Both membership and the ordered legs of each interaction use the
same global UIDs. Counts below include each membership, including antiparticles,
ghosts, Goldstones and auxiliary fields when declared upstream.

| Source | Model cards | Particle memberships | Ordinary vertices |
| --- | ---: | ---: | ---: |
| MadGraph SM | 1 | 43 | 153 |
| MadGraph MSSM-SLHA2 | 1 | 98 | 822 |
| FeynRules NMSSM, P1 benchmark | 1 | 101 | 1,154 |
| LHC Dark Matter Working Group | 10 | 507 | 1,842 |
| SMEFTsim | 10 | 360 | 19,349 |
| Total | 23 | 1,109 | 23,320 |

Particle UIDs are append-only serial numbers such as `u000038`. New definitions
take the next number in the committed registry. Retain historical rows when a
model drops a field. Updating an unrelated card or changing model order leaves
existing UIDs intact. PDG codes are stored separately as property `p004`.

The importer compares the complete declared field and its conjugate, including
self-conjugacy, sparse properties, names, labels and drawing conventions.
Masses, widths and propagators are symbolic references that resolve in the
selected source model. Model-specific couplings belong to the model card.
Record additional distinctions as properties in the import manifest when the
UFO particle table alone cannot express them. For example, `p009` records the
neutral Higgs and neutralino mixing bases for the two supersymmetric UFOs.
The NMSSM neutralino basis includes the singlino. [Physics reference](https://link.springer.com/article/10.1140/epjc/s10052-022-11059-5)

| Particle definition | Models | Global UID |
| --- | --- | --- |
| Electron, mass parameter `Me` | SM and type-II 2HDM+a | `u000038` |
| Electron, mass parameter `ZERO` | MSSM-SLHA2 and NMSSM-P1 | `u000061` |
| Lightest neutralino, four-component mixing basis | MSSM-SLHA2 | `u000044` |
| Lightest neutralino, five-component mixing basis | NMSSM-P1 | `u000211` |

The dark-sector collection covers the two pseudoscalar 2HDM implementations,
three fermion portals, a monojet t-channel model and four Higgs/mediator
models. SMEFTsim supplies general, MFV, U35, top and topU3l flavor choices,
each with the Mw and alpha input schemes. Sources and exact revisions are
listed in `contracts/sources.json`. The nucleon walkthrough below uses a
separate teaching catalog.

```sh
feynjs contract models
feynjs contract vertices sm
feynjs contract inspect-vertex sm V_108 2
feynjs contract render-vertex mssm-slha2 V_236 1 > gluino.svg
feynjs contract render-vertex thdm-a-ii V_238 2 > mediator.svg
feynjs contract render-vertex smeftsim-u35-mw V_1125 0,1 > four-top.svg
```

The slots are zero-based positions in the original ordered UFO field list.
Choose the incoming slots (default 0). Crossing conjugates every outgoing
field, including its charge and color representation. The layout keeps
self-conjugate fermions arrowless. Each inspection reports the charge balance,
the source vertex ID, color tensors, Lorentz symbols and their indexed
coupling symbols. The SVG embeds the same record. For a hand-authored example
in a model with an interaction table, inspection matches each vertex against
the table, preserving multiplicities and returning every field-content match.

```js
import sm from "feynjs/contracts/models/sm" with { type: "json" };
import { loadContracts } from "feynjs/contracts";
const model = loadContracts(sm);
const record = model.inspectVertex("sm", "V_108", 2);  // Z → μ⁻ μ⁺
const svg = model.renderVertex("sm", "V_108", 2);
```

These catalogs describe the ordinary vertices in each source's
`vertices.py`. A parameter point or restriction card may set a coupling to
zero. The NMSSM card uses the published P1 benchmark export, which already omits zero terms. Kinematic accessibility, numerical amplitudes, counterterms and full
process enumeration require the corresponding generator and parameter inputs.
The UFO importer accepts explicit Particle, anti() and Vertex declarations.
To add a compatible model, supply its directory, a unique model UID, the
pinned source URL and an output file:

```sh
python3 scripts/import-ufo.py UFO_DIRECTORY my-model PINNED_SOURCE_URL contracts/models/my-model.json
```

Register the new model in `contracts/sources.json` to expose it through the CLI.
The importer reuses known definitions and appends new particle/conjugate
records to the registry before publishing the model card. Pass
`--particles PATH` to use a separate registry during a trial import.

For programmatic access, `feynjs/contracts/particles` exports the global JSON
list and `feynjs/contracts/model-schema` describes a reference-only card.
`loadContracts(sm)` resolves its UIDs against this list. To migrate a saved
reference from the former `<model>.pdg<signed-code>` format, select the
original model's members and look up `p004` within that set. Existing
self-contained catalogs passed to `loadContracts` still resolve their own UIDs.

## Schema version 1

A catalog is one JSON document. The package exports its JSON Schema as
`feynjs/contracts/schema`. The runtime checks the same structural definitions
and also resolves cross-references. Unknown fields are errors.

| Collection | Identifier | Contents |
| --- | --- | --- |
| `properties` | Global PID, e.g. `p001` | Name and value type. Accepted types are `rational`, `angular-momentum`, `parity` and `category`. |
| `rules` | Global PID, e.g. `p101` | Name, rule type and the PID of the property to read. |
| `particles` | Definition UID | Local name, display label, line style, arrow and a sparse dictionary keyed by property PID. Optional `constituents` lists particle UIDs with multiplicity. |
| `models` | Model UID | Lists of allowed particle UIDs, rule PIDs and example UIDs. |
| `examples` | Example UID | Title, vertices with roles, physically oriented lines and optional groups of external legs. |

PIDs match `^p[0-9]+$` and are unique across properties and rules. They are
opaque strings. UIDs are unique across particles, examples and models. A line
or group may use a particle UID directly, or a unique name in the selected
model. Exact UIDs take precedence. Two members named `proton` in one model
require using their UIDs to distinguish them. A different model can reuse the
same display names. A PDG number, if included, is another property.

Each external vertex has exactly one incident end. Lines run from an incoming
leg toward the interaction, or from the interaction toward an outgoing leg.
Internal lines carry their declared particle in the recorded direction. A line
from one vertex back to itself contributes both ends. The style arrow is
independent: for example an outgoing antineutrino has arrow `-1`.

## Checks

A rule's `type` selects its implementation. Cards contain data only. For
example, the property and rule for charge are:

```json
{
  "properties": [{"pid":"p001","name":"electric charge in units of e","type":"rational"}],
  "rules": [{"pid":"p101","name":"electric charge conservation","type":"additive-conservation","property":"p001"}]
}
```

| Rule type | Value type | Test at each interaction |
| --- | --- | --- |
| `additive-conservation` | `rational` | Sum arriving values minus departing values, exactly. Supply JSON safe integers or strings such as `"-1/3"`. |
| `multiplicative-conservation` | `parity` | Product of the declared eigenvalues is +1. Use integer +1 or −1. |
| `su2-coupling` | `angular-momentum` | The supplied nonnegative integer or half-integer representations can couple to a singlet. |

Only enable a rule where the supplied quantum numbers suffice. For spin, a
vertex test using only particle spins describes an S-wave assumption. Orbital
angular momentum can change the answer. For CP, the product rule requires
applicable eigenvalues and all relevant state factors; a proton has no
one-particle CP eigenvalue. A general CP transformation or an amplitude
calculation needs its own implementation.

A finding includes the boundary, rule PID, property PID, status and individual
signed terms. Missing relevant values yield `undetermined` and a null term for
each missing particle/property. Zero is a known value. An omitted colour
property on the effective proton is distinct from the explicit `singlet` on
the composite proton. Group checks compare the composite against its member
legs using additive rules. A group must contain exactly the declared
constituents, all on one side of the graph. A leg belongs to at most one group.

## Both proton definitions, end to end

| Model / example | Resolved proton | Charge check and drawing |
| --- | --- | --- |
| `nucleon-eft` / `beta-nucleon` | `proton-effective`, `p001 = 1` | A single outgoing fermion leg. At the effective interaction, `0 = 1 - 1 + 0`. |
| `valence-quarks` / `beta-valence` | `proton-valence`, `p001 = 1`, constituents `up, up, down` | A brace labelled p groups the outgoing quarks. At the quark vertex, `-1/3 = 2/3 - 1`; W decay gives `-1 = -1 + 0`. At the proton boundary, `1 = 2/3 + 2/3 - 1/3`. |

The valence example also checks the incoming neutron boundary. The grouping
expresses a valence description; its braces do not add propagators. The two
unchanged quarks have spectator lines. The virtual W and the four-fermion
nucleon vertex belong to different examples.

From the repository, build once and render both:

```sh
pixi run build
pixi run node bin/feynjs.mjs contract inspect nucleon-eft beta-nucleon contracts/beta-decay.json
pixi run node bin/feynjs.mjs contract render nucleon-eft beta-nucleon contracts/beta-decay.json > nucleon.svg
pixi run node bin/feynjs.mjs contract render valence-quarks beta-valence contracts/beta-decay.json > quarks.svg
```

An installed CLI uses `feynjs contract` with the same arguments. Omitting the
catalog file reads JSON from stdin. Inspect emits JSON and exits 1 when a
selected check fails or is undetermined. Render includes those findings even
for an intentionally incomplete diagram. Malformed input or an unresolved
reference produces an error on stderr.

```js
import { loadContracts } from "feynjs/contracts";
const book = loadContracts(catalog);
const record = book.inspect("valence-quarks", "beta-valence");
const svg = book.render(record.modelUid, record.exampleUid);
```

Loading checks catalog structure, definitions and model membership. Inspection
and rendering validate the selected example against its model. The SVG embeds
the inspection record under `metadata.feynjs-model` (the JSON field
`contract`), next to the renderer's element IDs and coordinates. Physics checks
take their input from the resolved card before layout.
