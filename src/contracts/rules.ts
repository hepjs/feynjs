import type { Particle, Property, Rule } from "./schema.ts";

type Value = string | number;
type Fraction = [bigint, bigint];
function fraction(value: Value): Fraction {
  if (!/^-?(?:0|[1-9][0-9]*)(?:\/[1-9][0-9]*)?$/.test(String(value))) {
    throw new Error(`Expected an integer or exact fraction, got ${value}`);
  }
  const [n, d = "1"] = String(value).split("/");
  return [BigInt(n), BigInt(d)];
}

function twiceSpin(value: Value): bigint {
  const [n, d] = fraction(value);
  if (n < 0n || (2n * n) % d !== 0n) throw new Error(`Invalid angular momentum: ${value}`);
  return 2n * n / d;
}

export function validateValue(property: Property, value: Value) {
  switch (property.type) {
    case "rational": fraction(value); break;
    case "angular-momentum": twiceSpin(value); break;
    case "category": if (typeof value !== "string") throw new Error("Expected category string"); break;
    case "parity": if (value !== 1 && value !== -1) throw new Error("Expected parity +1 or -1"); break;
  }
}

type Term = { value: Value; sign: 1 | -1 };
const operators = {
  "additive-conservation": {
    type: "rational",
    accepts(terms: Term[]) {
      let num = 0n, den = 1n;
      for (const { value, sign } of terms) {
        const [n, d] = fraction(value);
        num = num * d + BigInt(sign) * n * den;
        den *= d;
      }
      return num === 0n;
    },
  },
  "multiplicative-conservation": {
    type: "parity",
    accepts: (terms: Term[]) => terms.reduce((product, t) => product * Number(t.value), 1) === 1,
  },
  "su2-coupling": {
    type: "angular-momentum",
    // A product contains a singlet iff the largest j can couple to the rest
    // and their sum is integral. SU(2) irreps are self-dual under crossing.
    accepts(terms: Term[]) {
      const spins = terms.map(t => twiceSpin(t.value));
      const sum = spins.reduce((a, b) => a + b, 0n);
      return sum % 2n === 0n && spins.every(j => 2n * j <= sum);
    },
  },
};

export function validateRule(rule: Rule, property?: Property) {
  if (property?.type !== operators[rule.type].type) {
    throw new Error(`${rule.pid}: ${rule.type} requires a ${operators[rule.type].type} property, got ${rule.property}`);
  }
}

export type Contribution = { particle: Particle; sign: 1 | -1 };
export function evaluate(rule: Rule, boundary: string, contributions: Contribution[]) {
  const terms = contributions.map(({ particle, sign }) => ({
    uid: particle.uid, sign, value: particle.properties[rule.property] ?? null,
  }));
  const known = terms.filter((t): t is typeof t & { value: Value } => t.value !== null);
  const status = known.length !== terms.length ? "undetermined" :
    operators[rule.type].accepts(known) ? "pass" : "fail";
  return { boundary, rulePid: rule.pid, propertyPid: rule.property, status, terms };
}
