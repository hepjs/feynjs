# Model cards

A model card selects particle definitions, examples and checks by reference. The
same name can refer to different definitions in different models. For instance,
both examples in the [beta-decay catalog](https://github.com/hepjs/feynjs/blob/main/contracts/beta-decay.json)
use the title *Neutron beta decay*. One shows a nucleon current. The other shows
the charged current between valence quarks.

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
