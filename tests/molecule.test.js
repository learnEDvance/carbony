import test from "node:test";
import assert from "node:assert/strict";

import {
  createMolecule,
  cloneMolecule,
  addAtom,
  removeAtom,
  addBond,
  removeBond,
  setBondOrder,
  getAtom,
  getBond,
  getBondBetween,
  getIncidentBonds,
  getNeighbors,
  nextAtomId,
  nextBondId,
  areEquivalentGraphs,
  MoleculeError,
} from "../js/chemistry/molecule.js";
import { connectedComponents, countRings, findBondRing, buildAdjacency } from "../js/chemistry/graph.js";

function assertMoleculeError(fn, code) {
  assert.throws(fn, (error) => {
    assert.ok(error instanceof MoleculeError, `Expected MoleculeError, got ${error}`);
    assert.equal(error.code, code, `Expected code ${code}, got ${error.code}: ${error.message}`);
    return true;
  });
}

function chain(count) {
  let m = createMolecule();
  for (let i = 1; i <= count; i += 1) m = addAtom(m, { id: i });
  for (let i = 1; i < count; i += 1) m = addBond(m, i, i + 1, 1);
  return m;
}

test("createMolecule and cloneMolecule produce independent structures", () => {
  const empty = createMolecule();
  assert.deepEqual(empty, { atoms: [], bonds: [] });

  const withAtom = addAtom(empty, { id: 1 });
  assert.equal(empty.atoms.length, 0, "original molecule is not mutated");
  assert.equal(withAtom.atoms.length, 1);
  assert.equal(withAtom.atoms[0].element, "C");

  const copy = cloneMolecule(withAtom);
  copy.atoms[0].element = "O";
  assert.equal(withAtom.atoms[0].element, "C");
});

test("addAtom supports explicit and automatic IDs and validates fields", () => {
  let m = createMolecule();
  m = addAtom(m); // auto ID 1
  assert.equal(m.atoms[0].id, 1);
  m = addAtom(m, { id: 5 });
  assert.equal(nextAtomId(m), 6);
  m = addAtom(m); // auto ID 6
  assert.equal(m.atoms.at(-1).id, 6);

  assertMoleculeError(() => addAtom(m, { id: 5 }), "DUPLICATE_ATOM_ID");
  assertMoleculeError(() => addAtom(m, { id: "" }), "INVALID_ATOM_ID");
  assertMoleculeError(() => addAtom(m, { id: null }), "INVALID_ATOM_ID");
  assertMoleculeError(() => addAtom(m, { element: "carbon" }), "INVALID_ELEMENT");
  assertMoleculeError(() => addAtom(m, { element: "" }), "INVALID_ELEMENT");
  assertMoleculeError(() => addAtom(m, { element: 6 }), "INVALID_ELEMENT");
  assertMoleculeError(() => addAtom(m, { charge: 1.5 }), "INVALID_CHARGE");
  assertMoleculeError(() => addAtom(m, { charge: 99 }), "INVALID_CHARGE");
  assertMoleculeError(() => addAtom(m, { explicitH: -1 }), "INVALID_EXPLICIT_H");
  assertMoleculeError(() => addAtom(m, { explicitH: 1.2 }), "INVALID_EXPLICIT_H");
  assertMoleculeError(() => addAtom(null, {}), "MALFORMED_GRAPH");
  assertMoleculeError(() => addAtom({ atoms: [] }, {}), "MALFORMED_GRAPH");
});

test("removeAtom removes attached bonds and cleans positions only via editor", () => {
  let m = chain(4);
  m = removeAtom(m, 2);
  assert.equal(m.atoms.length, 3);
  assert.deepEqual(m.atoms.map((a) => a.id), [1, 3, 4]);
  // Bonds 1-2 and 2-3 removed; only 3-4 remains.
  assert.equal(m.bonds.length, 1);
  assert.deepEqual([m.bonds[0].from, m.bonds[0].to], [3, 4]);

  assertMoleculeError(() => removeAtom(m, 99), "ATOM_NOT_FOUND");
  assertMoleculeError(() => removeAtom(m, "missing"), "ATOM_NOT_FOUND");
});

test("bond graph rules", () => {
  const two = addBond(addAtom(addAtom(createMolecule(), { id: 1 }), { id: 2 }), 1, 2, 1);
  assert.equal(two.bonds.length, 1);
  assert.equal(two.bonds[0].order, 1);

  const dbl = setBondOrder(two, two.bonds[0].id, 2);
  assert.equal(dbl.bonds[0].order, 2);
  assert.equal(two.bonds[0].order, 1, "setBondOrder is immutable");

  assertMoleculeError(() => addBond(two, 1, 2, 1), "DUPLICATE_BOND");
  assertMoleculeError(() => addBond(two, 2, 1, 2), "DUPLICATE_BOND");
  assertMoleculeError(() => addBond(two, 1, 1, 1), "SELF_BOND");
  assertMoleculeError(() => addBond(two, 1, 99, 1), "BOND_ENDPOINT_MISSING");
  assertMoleculeError(() => addBond(two, "nope", 1, 1), "BOND_ENDPOINT_MISSING");

  for (const badOrder of [0, 4, -1, 1.5, NaN, Infinity, "2", null]) {
    assertMoleculeError(() => addBond(addAtom(addAtom(createMolecule(), { id: "a" }), { id: "b" }), "a", "b", badOrder), "INVALID_BOND_ORDER");
  }

  let fresh = addAtom(addAtom(createMolecule(), { id: "a" }), { id: "b" });
  fresh = addBond(fresh, "a", "b", 3, { id: "bond-x" });
  assert.equal(fresh.bonds[0].order, 3);
  assert.equal(fresh.bonds[0].id, "bond-x");
  assertMoleculeError(() => setBondOrder(fresh, "bond-x", 7), "INVALID_BOND_ORDER");
  assertMoleculeError(() => setBondOrder(fresh, "missing", 1), "BOND_NOT_FOUND");
  assertMoleculeError(() => removeBond(fresh, "missing"), "BOND_NOT_FOUND");

  const removed = removeBond(fresh, "bond-x");
  assert.equal(removed.bonds.length, 0);
  assert.equal(removed.atoms.length, 2);
});

test("query helpers treat numeric and string IDs consistently and compute next IDs safely", () => {
  let m = createMolecule();
  m = addAtom(m, { id: 10 });
  m = addAtom(m, { id: 2 });
  m = addBond(m, 10, 2, 2);

  assert.equal(getAtom(m, "10").id, 10);
  assert.equal(getAtom(m, 999), undefined);
  assert.equal(getBondBetween(m, "2", "10").order, 2);
  assert.equal(getIncidentBonds(m, "10").length, 1);
  assert.equal(getNeighbors(m, 10)[0].atomId, 2);
  assert.equal(getNeighbors(m, 10)[0].atom.element, "C");
  assert.equal(nextAtomId(m), 11);
  assert.equal(nextBondId(m), 2);

  const afterRemove = removeAtom(m, 10);
  assert.equal(nextAtomId(afterRemove), 3, "nextAtomId never collides with surviving IDs");
});

test("graph isomorphism ignores IDs, coordinates, and bond direction", () => {
  const a = chain(3);
  // Same propane graph with scrambled IDs and reversed bond endpoints.
  const b = {
    atoms: [{ id: "x", element: "C" }, { id: "y", element: "C" }, { id: "z", element: "C" }],
    bonds: [{ id: 91, from: "z", to: "y", order: 1 }, { id: 92, from: "y", to: "x", order: 1 }],
  };
  assert.equal(areEquivalentGraphs(a, b), true);
  assert.equal(areEquivalentGraphs(b, a), true);

  // Bond order matters.
  const bDouble = { ...b, bonds: [{ id: 91, from: "z", to: "y", order: 2 }, { id: 92, from: "y", to: "x", order: 1 }] };
  assert.equal(areEquivalentGraphs(a, bDouble), false);

  // Non-carbon element matters.
  const bOxygen = cloneMolecule(a);
  bOxygen.atoms[1].element = "O";
  assert.equal(areEquivalentGraphs(a, bOxygen), false);
});

test("graph isomorphism handles classic traps: constitutional isomers and WL-indistinguishable regular graphs", () => {
  // n-butane vs isobutane (2-methylpropane): both C4H10, different connectivity.
  const nButane = chain(4);
  let isoButane = createMolecule();
  for (let id = 1; id <= 4; id += 1) isoButane = addAtom(isoButane, { id });
  isoButane = addBond(isoButane, 1, 2);
  isoButane = addBond(isoButane, 1, 3);
  isoButane = addBond(isoButane, 1, 4);
  assert.equal(areEquivalentGraphs(nButane, isoButane), false);

  // 1,3-pentadiene vs 1,4-pentadiene (same formula C5H8, same carbon degrees, hard backtracking case).
  let diene13 = chain(5);
  diene13 = setBondOrder(diene13, diene13.bonds[0].id, 2);
  diene13 = setBondOrder(diene13, diene13.bonds[2].id, 2);
  let diene14 = chain(5);
  diene14 = setBondOrder(diene14, diene14.bonds[0].id, 2);
  diene14 = setBondOrder(diene14, diene14.bonds[3].id, 2);
  assert.equal(areEquivalentGraphs(diene13, diene14), false);

  // Two disconnected 3-rings vs one 6-ring: BOTH are 2-regular with 6 carbons and
  // 6 bonds — identical 1-WL colours, non-isomorphic topologies!
  const twoTriangles = addBond(
    addBond(
      addBond(
        addBond(
          addBond(
            addAtom(addAtom(addAtom(addAtom(addAtom(addAtom(createMolecule(), { id: 1 }), { id: 2 }), { id: 3 }), { id: 4 }), { id: 5 }), { id: 6 }),
            1, 2
          ),
          2, 3
        ),
        3, 1
      ),
      4, 5
    ),
    5, 6
  );
  const twoTrianglesClosed = addBond(twoTriangles, 6, 4);
  const sixRing = addBond(chain(6), 6, 1);

  assert.equal(countRings(twoTrianglesClosed), 2);
  assert.equal(countRings(sixRing), 1);
  assert.equal(areEquivalentGraphs(twoTrianglesClosed, sixRing), false, "backtracking distinguishes 2×C3 from C6 where WL colour refinement alone fails");

  // Empty graphs are equivalent; empty vs non-empty are not.
  assert.equal(areEquivalentGraphs(createMolecule(), { atoms: [], bonds: [] }), true);
  assert.equal(areEquivalentGraphs(createMolecule(), chain(1)), false);
  assert.equal(areEquivalentGraphs(null, chain(1)), false);
});

test("graph.js helpers: components, rings, and shortest bond ring", () => {
  const c4 = chain(4);
  assert.equal(countRings(c4), 0);
  assert.deepEqual(connectedComponents(c4), [[1, 2, 3, 4]]);

  // Disconnected: chain(3) plus two isolated carbons -> 3 components.
  let disconnected = chain(3);
  disconnected = addAtom(disconnected, { id: 10 });
  disconnected = addAtom(disconnected, { id: 20 });
  const comps = connectedComponents(disconnected);
  assert.equal(comps.length, 3);
  assert.equal(comps[0].length, 3);

  const ring6 = addBond(chain(6), 6, 1);
  assert.equal(countRings(ring6), 1);
  assert.equal(findBondRing(ring6, ring6.bonds[0].id).ringSize, 6);
  assert.equal(findBondRing(c4, c4.bonds[0].id), null);

  // Fused bicyclic (two fused 6-rings sharing 1-2 bond, like decalin carbon skeleton):
  // Carbons 1-2-3-4-5-6-1 and 1-2-7-8-9-10-1 -> V=10, E=11, C=1 -> rings = 2.
  let fused = ring6;
  for (const id of [7, 8, 9, 10]) fused = addAtom(fused, { id });
  fused = addBond(fused, 2, 7);
  fused = addBond(fused, 7, 8);
  fused = addBond(fused, 8, 9);
  fused = addBond(fused, 9, 10);
  fused = addBond(fused, 10, 1);
  assert.equal(countRings(fused), 2);

  const sharedBond = fused.bonds.find((b) => b.from === 1 && b.to === 2);
  const shortest = findBondRing(fused, sharedBond.id);
  assert.equal(shortest.ringSize, 6);

  const adj = buildAdjacency(fused);
  assert.equal(adj.get("1").neighbours.length, 3);
});
