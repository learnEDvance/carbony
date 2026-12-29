import test from "node:test";
import assert from "node:assert/strict";

import {
  calculateMolecularFormula,
  countBonds,
  analyzeUnsaturation,
  hillCompare,
  countsToFormulaParts,
  partsToPrettyFormula,
} from "../js/chemistry/formula.js";
import { calculateMolecularMass, roundMass, formatMass, ATOMIC_MASSES } from "../js/chemistry/molecular-mass.js";
import { createMolecule, addAtom, addBond, setBondOrder } from "../js/chemistry/molecule.js";
import { areEquivalentGraphs } from "../js/chemistry/molecule.js";

function makeSpec(atomsCount, bondsSpec) {
  let m = createMolecule();
  for (let i = 1; i <= atomsCount; i += 1) m = addAtom(m, { id: i });
  for (const [from, to, order] of bondsSpec) m = addBond(m, from, to, order);
  return m;
}

// All cases below are C/H structures inside M1's supported scope.
// Naming labels are chemistry textbook references only (no naming engine is run).
const KNOWN_MOLECULES = [
  { label: "methane", m: makeSpec(1, []), pretty: "CH₄", c: 1, h: 4, mass: "16.04", nominal: 16, dou: 0, rings: 0 },
  { label: "ethane", m: makeSpec(2, [[1, 2, 1]]), pretty: "C₂H₆", c: 2, h: 6, mass: "30.07", nominal: 30, dou: 0, rings: 0 },
  { label: "propane", m: makeSpec(3, [[1, 2, 1], [2, 3, 1]]), pretty: "C₃H₈", c: 3, h: 8, mass: "44.10", nominal: 44, dou: 0, rings: 0 },
  { label: "butane (straight chain)", m: makeSpec(4, [[1, 2, 1], [2, 3, 1], [3, 4, 1]]), pretty: "C₄H₁₀", c: 4, h: 10, mass: "58.12", nominal: 58, dou: 0, rings: 0 },
  {
    label: "2-methylpropane (branched C4 skeleton)",
    m: makeSpec(4, [[1, 2, 1], [1, 3, 1], [1, 4, 1]]),
    pretty: "C₄H₁₀",
    c: 4,
    h: 10,
    mass: "58.12",
    nominal: 58,
    dou: 0,
    rings: 0,
  },
  {
    label: "2-methylbutane (branched C5 skeleton)",
    m: makeSpec(5, [[1, 2, 1], [2, 3, 1], [3, 4, 1], [2, 5, 1]]),
    pretty: "C₅H₁₂",
    c: 5,
    h: 12,
    mass: "72.15",
    nominal: 72,
    dou: 0,
    rings: 0,
  },
  { label: "ethene", m: makeSpec(2, [[1, 2, 2]]), pretty: "C₂H₄", c: 2, h: 4, mass: "28.05", nominal: 28, dou: 1, rings: 0 },
  { label: "propene skeleton", m: makeSpec(3, [[1, 2, 2], [2, 3, 1]]), pretty: "C₃H₆", c: 3, h: 6, mass: "42.08", nominal: 42, dou: 1, rings: 0 },
  {
    label: "but-1-ene skeleton",
    m: makeSpec(4, [[1, 2, 2], [2, 3, 1], [3, 4, 1]]),
    pretty: "C₄H₈",
    c: 4,
    h: 8,
    mass: "56.11",
    nominal: 56,
    dou: 1,
    rings: 0,
  },
  { label: "ethyne", m: makeSpec(2, [[1, 2, 3]]), pretty: "C₂H₂", c: 2, h: 2, mass: "26.04", nominal: 26, dou: 2, rings: 0 },
  {
    label: "cyclohexane",
    m: makeSpec(6, [[1, 2, 1], [2, 3, 1], [3, 4, 1], [4, 5, 1], [5, 6, 1], [6, 1, 1]]),
    pretty: "C₆H₁₂",
    c: 6,
    h: 12,
    mass: "84.16",
    nominal: 84,
    dou: 1,
    rings: 1,
  },
  {
    label: "cyclohexene",
    m: makeSpec(6, [[1, 2, 2], [2, 3, 1], [3, 4, 1], [4, 5, 1], [5, 6, 1], [6, 1, 1]]),
    pretty: "C₆H₁₀",
    c: 6,
    h: 10,
    mass: "82.15",
    nominal: 82,
    dou: 2,
    rings: 1,
  },
  {
    label: "allene (propadiene skeleton)",
    m: makeSpec(3, [[1, 2, 2], [2, 3, 2]]),
    pretty: "C₃H₄",
    c: 3,
    h: 4,
    mass: "40.07",
    nominal: 40,
    dou: 2,
    rings: 0,
  },
  {
    label: "cyclopropene (ring + double bond both count toward DoU)",
    m: makeSpec(3, [[1, 2, 2], [2, 3, 1], [3, 1, 1]]),
    pretty: "C₃H₄",
    c: 3,
    h: 4,
    mass: "40.07",
    nominal: 40,
    dou: 2,
    rings: 1,
  },
];

test("known M1-scope hydrocarbons: formula, counts, mass, rings, and DoU agree", () => {
  for (const item of KNOWN_MOLECULES) {
    const info = calculateMolecularFormula(item.m);
    assert.equal(info.scope, "molecule", `${item.label}: scope`);
    assert.equal(info.isSingleMolecule, true);
    assert.equal(info.prettyFormula, item.pretty, `${item.label}: prettyFormula`);
    assert.equal(info.carbonCount, item.c, `${item.label}: carbonCount`);
    assert.equal(info.hydrogenCount, item.h, `${item.label}: hydrogenCount`);

    const mass = calculateMolecularMass(item.m);
    assert.equal(mass.displayMass, item.mass, `${item.label}: mass`);
    assert.equal(mass.nominalMass, item.nominal, `${item.label}: nominal mass`);
    assert.equal(mass.unit, "u");
    assert.equal(mass.isSingleMolecule, true);

    const unsat = analyzeUnsaturation(item.m);
    assert.equal(unsat.degreeOfUnsaturation, item.dou, `${item.label}: DoU`);
    assert.equal(unsat.ringCount, item.rings, `${item.label}: rings`);
  }
});

test("constitutional isomers share formula and mass but remain distinct graphs", () => {
  const straight = KNOWN_MOLECULES.find((k) => k.label === "butane (straight chain)").m;
  const branched = KNOWN_MOLECULES.find((k) => k.label === "2-methylpropane (branched C4 skeleton)").m;

  assert.equal(calculateMolecularFormula(straight).formula, calculateMolecularFormula(branched).formula);
  assert.equal(calculateMolecularMass(straight).displayMass, calculateMolecularMass(branched).displayMass);
  assert.equal(areEquivalentGraphs(straight, branched), false);
});

test("bond counts by order and Hill notation formatting", () => {
  const m = makeSpec(4, [[1, 2, 1], [2, 3, 2], [3, 4, 3]]);
  // Check valence: C2 has 1+2=3 (ok), C3 has 2+3=5 (invalid!). Use a valid configuration instead.
  const validMixed = makeSpec(5, [[1, 2, 1], [2, 3, 2], [3, 4, 1], [4, 5, 3]]);
  // Sums: C1=1, C2=3, C3=3, C4=4, C5=3 — all <= 4. Bonds: 2 single, 1 double, 1 triple.
  const counts = countBonds(validMixed);
  assert.deepEqual(
    { total: counts.total, single: counts.single, double: counts.double, triple: counts.triple, rings: counts.rings },
    { total: 4, single: 2, double: 1, triple: 1, rings: 0 }
  );
  assert.ok(m.bonds.length === 3); // confirm constructed graph

  assert.ok(hillCompare("C", "H") < 0);
  assert.ok(hillCompare("H", "O") < 0);
  assert.ok(hillCompare("Br", "Cl") < 0);
  assert.deepEqual(countsToFormulaParts({ H: 4, C: 1, O: 2 }), [
    { element: "C", count: 1 },
    { element: "H", count: 4 },
    { element: "O", count: 2 },
  ]);
  assert.equal(partsToPrettyFormula([{ element: "C", count: 12 }, { element: "H", count: 22 }]), "C₁₂H₂₂");
  // Zero-count elements are omitted.
  assert.deepEqual(countsToFormulaParts({ C: 1, H: 0 }), [{ element: "C", count: 1 }]);
});

test("atomic mass rounding policy is documented half-up to 2 decimal places", () => {
  assert.equal(ATOMIC_MASSES.C, 12.011);
  assert.equal(ATOMIC_MASSES.H, 1.008);
  assert.equal(roundMass(12.345), 12.35);
  assert.equal(roundMass(12.344), 12.34);
  assert.equal(formatMass(30.07), "30.07");
  assert.equal(roundMass(NaN), null);
  assert.equal(formatMass(undefined), null);
});

test("empty, invalid, and disconnected (mixture) scopes are explicit and never misreported", () => {
  const empty = createMolecule();
  const ef = calculateMolecularFormula(empty);
  assert.equal(ef.scope, "empty");
  assert.equal(ef.formula, null);
  assert.equal(calculateMolecularMass(empty).mass, null);
  assert.equal(analyzeUnsaturation(empty).degreeOfUnsaturation, null);

  // Invalid valency molecule -> scope invalid, no formula or mass claimed.
  let pentavalent = createMolecule();
  for (let i = 1; i <= 6; i += 1) pentavalent = addAtom(pentavalent, { id: i });
  for (let i = 2; i <= 6; i += 1) pentavalent = addBond(pentavalent, 1, i, 1);
  const inf = calculateMolecularFormula(pentavalent);
  assert.equal(inf.scope, "invalid");
  assert.equal(inf.formula, null);
  assert.equal(inf.hydrogenCount, null);
  assert.equal(calculateMolecularMass(pentavalent).mass, null);

  // Disconnected mixture of ethane (C2H6) + ethene (C2H4) -> combined C4H10 (same as butane!)
  // but scope MUST be 'mixture' and fragment formulas must be listed separately.
  let mixture = makeSpec(2, [[1, 2, 1]]);
  mixture = addAtom(mixture, { id: 3 });
  mixture = addAtom(mixture, { id: 4 });
  mixture = addBond(mixture, 3, 4, 2);

  const mf = calculateMolecularFormula(mixture);
  assert.equal(mf.scope, "mixture");
  assert.equal(mf.isSingleMolecule, false);
  assert.equal(mf.fragmentCount, 2);
  assert.equal(mf.formula, "C4H10");
  assert.equal(mf.prettyFormula, "C₄H₁₀");
  assert.deepEqual(mf.fragments.map((f) => f.prettyFormula), ["C₂H₆", "C₂H₄"]);

  const mm = calculateMolecularMass(mixture);
  assert.equal(mm.isSingleMolecule, false);
  assert.equal(mm.displayMass, "58.12");
  assert.match(mm.note, /Combined mass of all disconnected fragments/);
  assert.equal(analyzeUnsaturation(mixture).degreeOfUnsaturation, null);
});

test("setBondOrder immutably updates formula of existing bonds (e.g. saturated -> unsaturated)", () => {
  let m = makeSpec(3, [[1, 2, 1], [2, 3, 1]]);
  assert.equal(calculateMolecularFormula(m).prettyFormula, "C₃H₈");
  m = setBondOrder(m, m.bonds[0].id, 2);
  assert.equal(calculateMolecularFormula(m).prettyFormula, "C₃H₆");
});
