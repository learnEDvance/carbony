import test from "node:test";
import assert from "node:assert/strict";

import {
  validateMolecule,
  canAddBond,
  canSetBondOrder,
  getImplicitHydrogenCount,
  CARBON_VALENCE,
} from "../js/chemistry/validation.js";
import { createMolecule, addAtom, addBond, setBondOrder, cloneMolecule } from "../js/chemistry/molecule.js";

function chain(count) {
  let m = createMolecule();
  for (let i = 1; i <= count; i += 1) m = addAtom(m, { id: i });
  for (let i = 1; i < count; i += 1) m = addBond(m, i, i + 1, 1);
  return m;
}

test("implicit hydrogens satisfy H = 4 - bond-order sum on chains and unsaturation", () => {
  assert.equal(CARBON_VALENCE, 4);
  const cases = [
    { mol: chain(1), h: [4] },
    { mol: chain(2), h: [3, 3] },
    { mol: chain(3), h: [3, 2, 3] },
    { mol: chain(5), h: [3, 2, 2, 2, 3] },
  ];
  for (const { mol, h } of cases) {
    const result = validateMolecule(mol);
    assert.equal(result.valid, true);
    assert.equal(result.connected, true);
    assert.equal(result.isComplete, true);
    assert.deepEqual(result.errors, []);
    mol.atoms.forEach((atom, i) => {
      assert.equal(result.hydrogenCounts.get(atom.id), h[i]);
      assert.equal(result.implicitHydrogens.get(atom.id), h[i]);
      assert.equal(getImplicitHydrogenCount(mol, atom.id), h[i]);
    });
  }

  // Ethene CH2=CH2, ethyne HC≡CH, allene CH2=C=CH2.
  let ethene = setBondOrder(chain(2), 1, 2);
  assert.deepEqual([...validateMolecule(ethene).hydrogenCounts.values()], [2, 2]);
  assert.equal(validateMolecule(ethene).valid, true);

  let ethyne = setBondOrder(chain(2), 1, 3);
  assert.deepEqual([...validateMolecule(ethyne).hydrogenCounts.values()], [1, 1]);

  let allene = chain(3);
  allene = setBondOrder(allene, allene.bonds[0].id, 2);
  allene = setBondOrder(allene, allene.bonds[1].id, 2);
  const alleneVal = validateMolecule(allene);
  assert.equal(alleneVal.valid, true, "allene C=C=C has central bond-order sum 4 and is valid");
  assert.deepEqual([...alleneVal.hydrogenCounts.values()], [2, 0, 2]);
});

test("valency exceeded (>4) is rejected and explained clearly", () => {
  // Central carbon with 5 single bonds (pentavalent).
  let m = chain(1);
  for (let id = 2; id <= 6; id += 1) m = addAtom(m, { id });
  for (let id = 2; id <= 6; id += 1) m = addBond(m, 1, id, 1);

  const v = validateMolecule(m);
  assert.equal(v.valid, false);
  assert.equal(v.isComplete, false);
  assert.equal(v.errors.some((e) => e.code === "VALENCY_EXCEEDED"), true);
  assert.equal(v.hydrogenCounts.get(1), null);
  assert.equal(getImplicitHydrogenCount(m, 1), null);
  const err = v.errors.find((e) => e.code === "VALENCY_EXCEEDED");
  assert.ok(err.message.includes("5"));
  assert.ok(err.message.includes("valency of 4"));
  assert.ok(v.invalidAtomIds.has(1));

  // Double + double + double on one carbon (bond-order sum 6) also invalid.
  let tripleDouble = createMolecule();
  for (let id = 1; id <= 4; id += 1) tripleDouble = addAtom(tripleDouble, { id });
  tripleDouble = addBond(tripleDouble, 1, 2, 2);
  tripleDouble = addBond(tripleDouble, 1, 3, 2);
  tripleDouble = addBond(tripleDouble, 1, 4, 2);
  assert.equal(validateMolecule(tripleDouble).valid, false);
});

test("unsupported elements and non-zero charges are flagged honestly (extended scope)", () => {
  // Methanol C–O with implicit H on both C (3) and O (1) is valid in M4 scope.
  let alcohol = createMolecule();
  alcohol = addAtom(alcohol, { id: 1, element: "C" });
  alcohol = addAtom(alcohol, { id: 2, element: "O" });
  alcohol = addBond(alcohol, 1, 2, 1);
  assert.equal(validateMolecule(alcohol).valid, true);
  assert.equal(validateMolecule(alcohol).hydrogenCounts.get(2), 1);

  // Elements outside supported scope (S, Si, etc.) remain unsupported.
  let m = createMolecule();
  m = addAtom(m, { id: 1, element: "S" });
  const v = validateMolecule(m);
  assert.equal(v.valid, false);
  assert.equal(v.errors.some((e) => e.code === "UNSUPPORTED_ELEMENT"), true);

  const charged = { atoms: [{ id: 1, element: "C", charge: 1 }], bonds: [] };
  const vc = validateMolecule(charged);
  assert.equal(vc.valid, false);
  assert.equal(vc.errors.some((e) => e.code === "UNSUPPORTED_CHARGE"), true);

  // Charge 0 on C is fine (explicit zero charge is neutral).
  const neutral = { atoms: [{ id: 1, element: "C", charge: 0 }], bonds: [] };
  assert.equal(validateMolecule(neutral).valid, true);
});

test("structural graph malformations produce specific errors, never silent acceptance", () => {
  // Malformed container
  assert.equal(validateMolecule(null).valid, false);
  assert.equal(validateMolecule({ atoms: "nope" }).valid, false);
  assert.equal(validateMolecule({ atoms: [{ id: 1 }], bonds: null }).valid, false);

  // Missing endpoint
  const missing = { atoms: [{ id: 1, element: "C" }], bonds: [{ id: 1, from: 1, to: 99, order: 1 }] };
  assert.ok(validateMolecule(missing).errors.some((e) => e.code === "BOND_ENDPOINT_MISSING"));

  // Self bond
  const selfBond = { atoms: [{ id: 1, element: "C" }], bonds: [{ id: 1, from: 1, to: 1, order: 1 }] };
  assert.ok(validateMolecule(selfBond).errors.some((e) => e.code === "SELF_BOND"));

  // Duplicate atom IDs
  const dupAtoms = {
    atoms: [{ id: 1, element: "C" }, { id: 1, element: "C" }],
    bonds: [],
  };
  assert.ok(validateMolecule(dupAtoms).errors.some((e) => e.code === "DUPLICATE_ATOM_ID"));

  // Parallel duplicate bond records instead of one bond with order 2
  const dupBonds = {
    atoms: [{ id: 1, element: "C" }, { id: 2, element: "C" }],
    bonds: [{ id: 1, from: 1, to: 2, order: 1 }, { id: 2, from: 2, to: 1, order: 1 }],
  };
  assert.ok(validateMolecule(dupBonds).errors.some((e) => e.code === "DUPLICATE_BOND"));

  // Invalid bond order 4 or string
  for (const order of [0, 4, "2", null]) {
    const badOrder = {
      atoms: [{ id: 1, element: "C" }, { id: 2, element: "C" }],
      bonds: [{ id: 1, from: 1, to: 2, order }],
    };
    assert.ok(validateMolecule(badOrder).errors.some((e) => e.code === "INVALID_BOND_ORDER"));
  }

  // Duplicate bond IDs
  const dupBondId = {
    atoms: [{ id: 1, element: "C" }, { id: 2, element: "C" }, { id: 3, element: "C" }],
    bonds: [{ id: 1, from: 1, to: 2, order: 1 }, { id: 1, from: 2, to: 3, order: 1 }],
  };
  assert.ok(validateMolecule(dupBondId).errors.some((e) => e.code === "DUPLICATE_BOND_ID"));
});

test("explicit H overrides are checked against tetravalency", () => {
  const consistent = {
    atoms: [{ id: 1, element: "C", explicitH: 3 }],
    bonds: [],
  };
  // Single carbon with explicitH 3: sum 0 + 3 != 4 -> mismatch!
  assert.ok(validateMolecule(consistent).errors.some((e) => e.code === "EXPLICIT_H_MISMATCH"));

  // CH3– bonded to one carbon via single bond: sum 1 + explicitH 3 = 4 -> valid, implicit 0, total H 3.
  const ch3 = {
    atoms: [{ id: 1, element: "C", explicitH: 3 }, { id: 2, element: "C" }],
    bonds: [{ id: 1, from: 1, to: 2, order: 1 }],
  };
  const v = validateMolecule(ch3);
  assert.equal(v.valid, true);
  assert.equal(v.implicitHydrogens.get(1), 0);
  assert.equal(v.hydrogenCounts.get(1), 3);

  assert.equal(validateMolecule({ atoms: [{ id: 1, element: "C", explicitH: -2 }], bonds: [] }).valid, false);
});

test("disconnected fragments are separated from hard valency errors (in-progress builds allowed)", () => {
  let m = chain(2);
  m = addAtom(m, { id: 3 }); // isolated third carbon
  const v = validateMolecule(m);
  assert.equal(v.valid, true, "disconnected build has no valency errors");
  assert.equal(v.connected, false);
  assert.equal(v.isComplete, false, "incomplete as a single molecule");
  assert.equal(v.warnings.some((w) => w.code === "DISCONNECTED_FRAGMENTS"), true);
  assert.deepEqual(v.components, [[1, 2], [3]]);

  // Two completely isolated carbons = two fragments (methane + methane if H counted).
  const twoIsolated = addAtom(createMolecule(), { id: 1 });
  const twoC = addAtom(twoIsolated, { id: 2 });
  assert.equal(validateMolecule(twoC).components.length, 2);
  assert.equal(validateMolecule(createMolecule()).isEmpty, true);
  assert.equal(validateMolecule(createMolecule()).isComplete, false);
});

test("cyclic triple bond detection catches valence-legal ring alkynes", () => {
  let ring5 = chain(5);
  ring5 = addBond(ring5, 5, 1, 1); // close 5-ring with single bonds
  const tripleBondId = ring5.bonds.find((b) => (b.from === 1 && b.to === 2) || (b.from === 2 && b.to === 1)).id;
  ring5 = setBondOrder(ring5, tripleBondId, 3);

  const v = validateMolecule(ring5);
  assert.equal(v.errors.some((e) => e.code === "VALENCY_EXCEEDED"), false, "individual carbons still sum to 4");
  assert.equal(v.valid, false);
  assert.ok(v.errors.some((e) => e.code === "UNSUPPORTED_RING_TRIPLE_BOND"));

  // Cyclopropene (3-ring with ONE double bond, bond orders 2+1+1 = 4) IS allowed.
  let cyclopropene = chain(3);
  cyclopropene = addBond(cyclopropene, 3, 1, 1);
  const b12 = cyclopropene.bonds[0].id;
  cyclopropene = setBondOrder(cyclopropene, b12, 2);
  const vc = validateMolecule(cyclopropene);
  assert.equal(vc.valid, true, "cyclopropene (one double bond in a 3-ring) is supported");

  // 3-ring with TWO double bonds (cyclopropadiene pattern: 2+2+1 = 5 ring order sum):
  // Individual carbons have sums 3, 4, 3 — all ≤ 4! Must still be rejected by ring rule.
  let bad3 = setBondOrder(cyclopropene, cyclopropene.bonds[1].id, 2);
  const vb = validateMolecule(bad3);
  assert.equal(vb.errors.some((e) => e.code === "VALENCY_EXCEEDED"), false);
  assert.equal(vb.valid, false);
  assert.ok(vb.errors.some((e) => e.code === "UNSUPPORTED_SMALL_RING_UNSATURATION"));
});

test("canAddBond and canSetBondOrder pre-checks are non-mutating and return clear reasons", () => {
  // Methylidyne-like scenario: C1 with a triple bond to C2 and single bond to C3 (sum=4).
  let m = chain(3);
  m = setBondOrder(m, m.bonds[0].id, 3); // C1≡C2–C3, sums: C1=3, C2=4, C3=1
  const snapshot = JSON.stringify(m);

  const okAdd = canAddBond(m, 1, 4, 1); // missing atom 4 -> MoleculeError caught
  assert.equal(okAdd.ok, false);
  assert.ok(okAdd.message.length > 10);

  const duplicateAdd = canAddBond(m, 1, 2, 1);
  assert.equal(duplicateAdd.ok, false, "cannot add second bond between already-bonded atoms");

  const valencyFail = canSetBondOrder(m, m.bonds[1].id, 3); // C2–C3 from 1 -> 3 gives C2 sum 3+3=6
  assert.equal(valencyFail.ok, false);
  assert.match(valencyFail.message, /valency|bond-order sum/i);

  const allowedChange = canSetBondOrder(m, m.bonds[1].id, 2); // C2 sum = 3+2 = 5 -> still fails!
  assert.equal(allowedChange.ok, false, "triple + double = 5 > 4 on C2");

  const selfToSingle = canSetBondOrder(m, m.bonds[0].id, 1); // reduce C1≡C2 to single -> valid
  assert.equal(selfToSingle.ok, true);
  assert.equal(selfToSingle.validation.valid, true);

  assert.equal(canAddBond(m, 1, 1, 1).ok, false, "self bond rejected");
  assert.equal(JSON.stringify(m), snapshot, "pre-checks never mutate input molecule");
  assert.equal(cloneMolecule(m).bonds[0].order, 3);
});
