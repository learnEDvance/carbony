import test from "node:test";
import assert from "node:assert/strict";

import { History } from "../js/editor/history.js";
import { EditorStore } from "../js/editor/store.js";
import { computeAutoLayout, countBondCrossings } from "../js/editor/auto-layout.js";
import {
  computeHydrogenAngles,
  computeHydrogenPositions,
  H_BOND_LENGTH,
  CH_LINE_START_OFFSET,
  CH_LINE_END_INSET,
} from "../js/editor/hydrogen-layout.js";
import {
  TOOLS,
  pointToSegmentDistance,
  hitTestAtom,
  hitTestBond,
  getKeyboardAction,
} from "../js/editor/interactions.js";
import { buildSceneModel } from "../js/editor/drawing.js";
import { EXAMPLES, createExampleMolecule } from "../js/editor/examples.js";

import {
  createMolecule,
  addAtom,
  addBond,
  cloneMolecule,
  areEquivalentGraphs,
} from "../js/chemistry/molecule.js";
import { validateMolecule } from "../js/chemistry/validation.js";
import { calculateMolecularFormula } from "../js/chemistry/formula.js";
import { calculateMolecularMass } from "../js/chemistry/molecular-mass.js";
import { buildLabSummary, explainFormula, explainImplicitHydrogens } from "../js/learning/explanations.js";

function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

function makePropaneStore() {
  let m = createMolecule();
  for (const id of [1, 2, 3]) m = addAtom(m, { id });
  m = addBond(m, 1, 2, 1);
  m = addBond(m, 2, 3, 1);
  return new EditorStore({ molecule: m, positions: { 1: { x: 0, y: 0 }, 2: { x: 90, y: 0 }, 3: { x: 180, y: 0 } } });
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

test("History supports undo/redo, clears redo on branch, and respects limit", () => {
  const h = new History("A", 3);
  assert.equal(h.canUndo, false);
  assert.equal(h.canRedo, false);
  assert.equal(h.undo(), null);
  assert.equal(h.redo(), null);

  h.commit("B");
  h.commit("C");
  assert.equal(h.current, "C");
  assert.equal(h.canUndo, true);
  assert.equal(h.undo(), "B");
  assert.equal(h.canRedo, true);
  assert.equal(h.redo(), "C");

  h.undo();
  h.commit("D"); // new branch discards C from future
  assert.equal(h.canRedo, false);
  assert.equal(h.current, "D");
  assert.equal(h.undo(), "B");

  const limited = new History(0, 2);
  limited.commit(1);
  limited.commit(2);
  limited.commit(3);
  assert.equal(limited.pastCount, 2);
  assert.equal(limited.undo(), 2);
  assert.equal(limited.undo(), 1);
  assert.equal(limited.canUndo, false);

  assert.throws(() => new History("x", 0), RangeError);

  h.replaceCurrent("B-updated");
  assert.equal(h.current, "B-updated");
  h.reset("fresh");
  assert.equal(h.canUndo, false);
  assert.equal(h.canRedo, false);
});

// ---------------------------------------------------------------------------
// EditorStore graph operations and history integration
// ---------------------------------------------------------------------------

test("EditorStore add/delete/connect/bond-order operations update graph, positions, and undo cleanly", () => {
  const store = makePropaneStore();
  assert.equal(store.state.molecule.atoms.length, 3);
  assert.equal(calculateMolecularFormula(store.state.molecule).prettyFormula, "C₃H₈");

  // Add bonded carbon to C3 -> butane chain (C4H10).
  const newId = store.addBondedCarbon(3);
  assert.equal(newId, 4);
  assert.equal(store.state.molecule.bonds.length, 3);
  assert.equal(calculateMolecularFormula(store.state.molecule).prettyFormula, "C₄H₁₀");
  assert.equal(store.state.selection.id, 4);

  // Reject a triple bond that would push an atom over valency 4.
  const beforeMolecule = JSON.stringify(store.state.molecule);
  const undoableBefore = store._history.pastCount;
  // Connect C1 to C4 with a triple bond: C1 currently has 1 single bond (sum=1) so ok, C4 has 1 single bond (sum=1) so triple is ok!
  // Instead make C1–C2 double first then try C1 triple to C4 (1? sum C1 = 2+3=5 -> reject).
  const bond12 = store.state.molecule.bonds.find((b) => b.from === 1 && b.to === 2);
  assert.equal(store.setBondOrderFor(bond12.id, 2), true);
  const afterDouble = JSON.stringify(store.state.molecule);
  const pastAfterDouble = store._history.pastCount;

  assert.equal(store.connectAtoms(1, 4, 3), false, "triple bond to C1 (already double bonded to C2) exceeds valency 4");
  assert.equal(JSON.stringify(store.state.molecule), afterDouble, "rejected bond leaves graph untouched");
  assert.equal(store._history.pastCount, pastAfterDouble, "rejected bond does not pollute undo history");
  assert.equal(store.state.feedback.type, "error");
  assert.match(store.state.feedback.text, /Cannot connect|valency/i);

  assert.equal(beforeMolecule !== afterDouble, true);

  // Change bond order and undo/redo.
  assert.equal(store.setBondOrderFor(bond12.id, 3), true);
  assert.equal(calculateMolecularFormula(store.state.molecule).prettyFormula, "C₄H₆");
  assert.equal(store.undo(), true);
  assert.equal(store.state.molecule.bonds.find((b) => b.id === bond12.id).order, 2);
  assert.equal(store.redo(), true);
  assert.equal(store.state.molecule.bonds.find((b) => b.id === bond12.id).order, 3);

  // Invalid bond order values rejected cleanly.
  assert.equal(store.setBondOrderFor(bond12.id, 4), false);
  assert.equal(store.setBondOrderFor(99999, 2), false);
  assert.equal(store.setBondOrder(0), false);

  // Delete bond and undo restores exact graph.
  const snapshotBeforeDelete = cloneMolecule(store.state.molecule);
  assert.equal(store.deleteBond(bond12.id), true);
  assert.equal(store.state.molecule.bonds.some((b) => b.id === bond12.id), false);
  assert.equal(store.undo(), true);
  assert.equal(areEquivalentGraphs(store.state.molecule, snapshotBeforeDelete), true);
  assert.deepEqual(store.state.molecule, snapshotBeforeDelete);

  // Delete atom removes incident bonds; undo restores them.
  const beforeAtomDelete = cloneMolecule(store.state.molecule);
  assert.equal(store.deleteAtom(2), true);
  assert.equal(store.state.molecule.atoms.some((a) => a.id === 2), false);
  assert.equal(store.state.molecule.bonds.some((b) => b.from === 2 || b.to === 2), false);
  assert.equal(store.state.positions[2], undefined);
  assert.equal(store.undo(), true);
  assert.deepEqual(store.state.molecule, beforeAtomDelete);
  assert.ok(store.state.positions[2]);

  // Deleting non-existent targets does not throw or commit.
  const pastCount = store._history.pastCount;
  assert.equal(store.deleteAtom(777), false);
  assert.equal(store.deleteBond(777), false);
  assert.equal(store._history.pastCount, pastCount);
});

test("Clear workspace is undoable and redoable; clear on empty canvas is a no-op", () => {
  const store = makePropaneStore();
  const original = cloneMolecule(store.state.molecule);

  assert.equal(store.clear(), true);
  assert.equal(store.state.molecule.atoms.length, 0);
  assert.deepEqual(store.state.positions, {});
  assert.equal(store.canUndo, true);

  // Clearing again on empty workspace does not push a new history entry.
  assert.equal(store.clear(), false);
  assert.equal(store.undo(), true);
  assert.deepEqual(store.state.molecule, original);

  assert.equal(store.redo(), true);
  assert.equal(store.state.molecule.atoms.length, 0);
});

test("Position gestures commit once per drag, cancel cleanly, and never alter chemical identity", () => {
  const store = makePropaneStore();
  const moleculeBefore = JSON.stringify(store.state.molecule);
  const historyPastBefore = store._history.pastCount;

  store.beginGesture("Move C2");
  for (let step = 1; step <= 20; step += 1) {
    store.moveAtom(2, { x: 90 + step * 5, y: step * 3 }, { transient: true });
  }
  assert.equal(store._history.pastCount, historyPastBefore, "intermediate drag moves do not commit history");
  assert.equal(store.endGesture(), true);
  assert.equal(store._history.pastCount, historyPastBefore + 1, "entire drag is one undo step");
  assert.equal(JSON.stringify(store.state.molecule), moleculeBefore, "moving atoms never touches graph");

  store.undo();
  assert.equal(store.state.positions[2].x, 90, "undo restores pre-drag position");

  // Cancel gesture rolls back to starting coordinates without adding history.
  const pastBeforeCancel = store._history.pastCount;
  store.beginGesture("Move C1");
  store.moveAtom(1, { x: -500, y: 500 }, { transient: true });
  assert.equal(store.state.positions[1].x, -500);
  store.cancelGesture();
  assert.equal(store.state.positions[1].x, 0);
  assert.equal(store._history.pastCount, pastBeforeCancel);

  // Non-transient single move is also one undoable step.
  store.moveAtom(3, { x: 250, y: 25 });
  assert.equal(store.state.positions[3].x, 250);
  store.undo();
  assert.equal(store.state.positions[3].x, 180);

  // Nudge via keyboard helper is one undo step.
  store.nudgeAtom(1, 15, -10);
  assert.deepEqual(store.state.positions[1], { x: 15, y: -10 });
  store.undo();
  assert.deepEqual(store.state.positions[1], { x: 0, y: 0 });

  // Invalid points ignored safely.
  assert.equal(store.moveAtom(1, { x: NaN, y: 0 }), false);
  assert.equal(store.moveAtom(999, { x: 0, y: 0 }), false);
});

test("Auto-arrange changes only positions, is deterministic, and is undoable", () => {
  const store = makePropaneStore();
  store.moveAtom(1, { x: 500, y: 400 });
  store.moveAtom(3, { x: -500, y: -300 });
  const positionsBefore = JSON.parse(JSON.stringify(store.state.positions));
  const moleculeBefore = JSON.stringify(store.state.molecule);

  assert.equal(store.autoArrange(), true);
  assert.equal(JSON.stringify(store.state.molecule), moleculeBefore);
  assert.notDeepEqual(store.state.positions, positionsBefore);

  const computedAgain = computeAutoLayout(store.state.molecule);
  assert.deepEqual(store.state.positions, computedAgain, "auto layout is deterministic");

  assert.equal(store.undo(), true);
  assert.deepEqual(store.state.positions, positionsBefore);

  // Empty workspace auto-arrange is a safe no-op.
  store.clear();
  assert.equal(store.autoArrange(), false);
});

test("Display mode switches are view-only and never touch the graph, positions, or undo history", () => {
  const store = makePropaneStore();
  const molBefore = JSON.stringify(store.state.molecule);
  const posBefore = JSON.stringify(store.state.positions);
  const pastBefore = store._history.pastCount;
  const formulaBefore = calculateMolecularFormula(store.state.molecule).prettyFormula;

  store.setDisplayMode("skeletal");
  assert.equal(store.state.displayMode, "skeletal");
  assert.equal(store.state.molecule.atoms.every((a) => a.element === "C"), true);

  store.setDisplayMode("structural");
  assert.equal(store.state.displayMode, "structural");
  assert.equal(store.setDisplayMode("ball-and-stick"), false, "unsupported display mode rejected");
  assert.equal(store.state.displayMode, "structural");

  assert.equal(JSON.stringify(store.state.molecule), molBefore);
  assert.equal(JSON.stringify(store.state.positions), posBefore);
  assert.equal(store._history.pastCount, pastBefore);
  assert.equal(calculateMolecularFormula(store.state.molecule).prettyFormula, formulaBefore);
});

test("Tool-driven activation: select, add, connect, bond cycle, erase, escape handling", () => {
  const store = new EditorStore(); // empty
  store.setTool("add");
  store.activateTarget({ type: "canvas" }, { x: 10, y: 20 });
  assert.equal(store.state.molecule.atoms.length, 1);
  assert.deepEqual(store.state.positions[1], { x: 10, y: 20 });

  // With C1 selected, clicking empty space in Add mode attaches a new bonded carbon.
  store.activateTarget({ type: "canvas" }, { x: 105, y: 20 });
  assert.equal(store.state.molecule.atoms.length, 2);
  assert.equal(store.state.molecule.bonds.length, 1);
  assert.equal(store.state.molecule.bonds[0].order, 1);

  // Select bond with select tool, then use keyboard order shortcut logic via setBondOrderFor.
  store.setTool("select");
  store.activateTarget({ type: "bond", id: 1 });
  assert.deepEqual(store.state.selection, { type: "bond", id: 1 });

  // Bond tool cycles bond orders 1 -> 2 -> 3 -> 1.
  store.setTool("bond");
  store.activateTarget({ type: "bond", id: 1 });
  assert.equal(store.state.molecule.bonds[0].order, 2);
  store.activateTarget({ type: "bond", id: 1 });
  assert.equal(store.state.molecule.bonds[0].order, 3);
  store.activateTarget({ type: "bond", id: 1 });
  assert.equal(store.state.molecule.bonds[0].order, 1);

  // Connect tool click-click flow with chain continuation and Esc cancellation.
  store.setTool("connect");
  store.activateTarget({ type: "atom", id: 1 });
  assert.equal(store.state.connectSourceId, 1);
  // Click empty canvas cancels pending source without deleting atoms.
  store.activateTarget({ type: "canvas" });
  assert.equal(store.state.connectSourceId, null);
  assert.equal(store.state.molecule.bonds.length, 1);

  // Connect C1 to a new bonded C3, then chain to C4 via continuation.
  const c3 = store.addCarbon({ x: 220, y: 20 });
  store.startConnection(2);
  store.activateTarget({ type: "atom", id: c3 });
  assert.equal(store.state.connectSourceId, c3, "chain continuation moves source to target");
  assert.equal(store.state.molecule.bonds.length, 2);

  // Esc cancels connection source first, then selection, then switches tool to select.
  store.handleEscape();
  assert.equal(store.state.connectSourceId, null);
  store.handleEscape();
  assert.equal(store.state.selection, null);
  store.setTool("erase");
  store.handleEscape();
  assert.equal(store.state.activeTool, "select");

  // Erase tool deletes bond or atom on click.
  store.setTool("erase");
  store.activateTarget({ type: "bond", id: store.state.molecule.bonds[0].id });
  assert.equal(store.state.molecule.bonds.length, 1);
  store.activateTarget({ type: "atom", id: 1 });
  assert.equal(store.state.molecule.atoms.some((a) => a.id === 1), false);

  // Delete selection shortcut helper.
  store.setTool("select");
  store.selectAtom(c3);
  assert.equal(store.deleteSelection(), true);
  store.clearSelection();
  assert.equal(store.deleteSelection(), false, "delete with no selection is a safe no-op");
});

test("loadMolecule validates input and never accepts invalid structures into the editor", () => {
  const store = makePropaneStore();
  const before = JSON.stringify(store.state.molecule);

  const invalid = createMolecule();
  for (let i = 1; i <= 6; i += 1) invalid.atoms.push({ id: i, element: "C", charge: 0 });
  for (let i = 2; i <= 6; i += 1) invalid.bonds.push({ id: i, from: 1, to: i, order: 1 });
  assert.equal(store.loadMolecule(invalid, "pentavalent test"), false);
  assert.equal(JSON.stringify(store.state.molecule), before);
  assert.equal(store.state.feedback.type, "error");

  const ring = createExampleMolecule("cyclohexene");
  assert.equal(store.loadMolecule(ring.molecule, ring.label), true);
  assert.equal(calculateMolecularFormula(store.state.molecule).prettyFormula, "C₆H₁₀");
  assert.equal(store.undo(), true);
  assert.equal(calculateMolecularFormula(store.state.molecule).prettyFormula, "C₃H₈");
});

// ---------------------------------------------------------------------------
// Auto-layout and hydrogen placement geometry
// ---------------------------------------------------------------------------

test("computeAutoLayout is deterministic, independent of input coordinates, and separates components", () => {
  for (const example of EXAMPLES) {
    const { molecule } = createExampleMolecule(example.id);
    const a = computeAutoLayout(molecule);
    const b = computeAutoLayout(molecule);
    assert.deepEqual(a, b, `${example.id} layout deterministic`);

    for (const atom of molecule.atoms) {
      const p = a[atom.id];
      assert.ok(p && Number.isFinite(p.x) && Number.isFinite(p.y), `${example.id} atom ${atom.id} positioned`);
    }

    // Minimum inter-atom spacing: atoms should never sit on top of each other.
    const points = Object.values(a);
    for (let i = 0; i < points.length; i += 1) {
      for (let j = i + 1; j < points.length; j += 1) {
        const d = Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y);
        assert.ok(d > 42, `${example.id}: atoms ${i} and ${j} too close (${d.toFixed(1)} px)`);
      }
    }
  }

  // Disconnected fragments get separated spatially.
  const twoSeparate = {
    atoms: [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }],
    bonds: [{ id: 1, from: 1, to: 2, order: 1 }, { id: 2, from: 3, to: 4, order: 1 }],
  };
  const pos = computeAutoLayout(twoSeparate);
  const distBetweenFragments = Math.hypot(pos[1].x - pos[3].x, pos[1].y - pos[3].y);
  assert.ok(distBetweenFragments > 140, "separate components are placed apart");
});

test("hydrogen placement produces the exact count and avoids heavy-atom bond directions", () => {
  assert.deepEqual(computeHydrogenAngles([], 0), []);
  assert.equal(computeHydrogenAngles([], 4).length, 4);

  for (const example of EXAMPLES) {
    const { molecule, positions } = createExampleMolecule(example.id);
    const validation = validateMolecule(molecule);
    for (const atom of molecule.atoms) {
      const hCount = validation.hydrogenCounts.get(atom.id);
      const hPositions = computeHydrogenPositions(atom.id, molecule, positions, hCount);
      assert.equal(hPositions.length, hCount);
      const center = positions[atom.id];
      for (const hp of hPositions) {
        assert.ok(Number.isFinite(hp.x) && Number.isFinite(hp.y));
        assert.ok(Math.abs(Math.hypot(hp.x - center.x, hp.y - center.y) - H_BOND_LENGTH) < 0.01);
      }
    }
  }

  // Specific geometry checks: methane (isolated carbon, 4 H at 90° spacing) and
  // methyl group (1 neighbour, 3 H never on top of the C–C bond).
  const methaneH = computeHydrogenPositions(1, createExampleMolecule("methane").molecule, { 1: { x: 0, y: 0 } }, 4);
  assert.equal(methaneH.length, 4);

  // Terminal CH3 of propane: neighbour is along angle 0 -> H directions should avoid 0 rad.
  const propaneAngles = computeHydrogenAngles([{ angle: 0, order: 1 }], 3);
  for (const angle of propaneAngles) {
    const separation = Math.abs(Math.atan2(Math.sin(angle - 0), Math.cos(angle - 0)));
    assert.ok(separation > 0.8, "methyl hydrogens point away from the C–C bond axis");
  }
});

function addRingPathEdges(molecule, ids) {
  let next = molecule;
  for (let i = 0; i < ids.length; i += 1) {
    const from = ids[i];
    const to = ids[(i + 1) % ids.length];
    const exists = next.bonds.some(
      (b) => (String(b.from) === String(from) && String(b.to) === String(to)) ||
        (String(b.from) === String(to) && String(b.to) === String(from))
    );
    if (!exists) next = addBond(next, from, to);
  }
  return next;
}

function buildRingTestMolecule(size, decorate) {
  let molecule = createMolecule();
  for (let id = 1; id <= size; id += 1) molecule = addAtom(molecule, { id });
  return decorate(molecule);
}

test("auto-layout is deterministic, crossing-free on rings/polycycles, and renders regular simple rings", () => {
  const polycycles = [
    {
      label: "decalin (fused 6+6)",
      molecule: buildRingTestMolecule(10, (m) =>
        addRingPathEdges(addRingPathEdges(m, [1, 2, 3, 4, 5, 6]), [1, 7, 8, 9, 10, 6])
      ),
    },
    {
      label: "norbornane-like bridged",
      molecule: buildRingTestMolecule(7, (m) => {
        const ringed = addRingPathEdges(m, [1, 2, 3, 4, 5, 6]);
        return addBond(addBond(ringed, 1, 7), 7, 4);
      }),
    },
    {
      label: "bicyclo[2.2.2]octane skeleton",
      molecule: buildRingTestMolecule(8, (m) => {
        const ringed = addRingPathEdges(m, [1, 2, 3, 4, 5, 6]);
        return addBond(addBond(addBond(ringed, 1, 7), 7, 8), 8, 4);
      }),
    },
    {
      label: "prismane-like prism",
      molecule: buildRingTestMolecule(6, (m) => {
        const two = addRingPathEdges(addRingPathEdges(m, [1, 2, 3]), [4, 5, 6]);
        return addBond(addBond(addBond(two, 1, 4), 2, 5), 3, 6);
      }),
    },
    {
      label: "spiro bicyclic (4+4 sharing one carbon)",
      molecule: buildRingTestMolecule(7, (m) =>
        addRingPathEdges(addRingPathEdges(m, [1, 2, 3, 4]), [1, 5, 6, 7])
      ),
    },
  ];

  const standard = [
    ...EXAMPLES.map((example) => ({ label: example.id, molecule: createExampleMolecule(example.id).molecule })),
    ...[3, 4, 5, 6, 7, 8, 10, 12].map((size) => ({
      label: `cyclo-${size}`,
      molecule: buildRingTestMolecule(size, (m) =>
        addRingPathEdges(m, Array.from({ length: size }, (_, i) => i + 1))
      ),
    })),
  ];

  const cases = [
    ...standard.map((item) => ({ ...item, isPolycycle: false })),
    ...polycycles.map((item) => ({ ...item, isPolycycle: true })),
  ];

  for (const { label, molecule, isPolycycle } of cases) {
    const snapshotBefore = JSON.stringify(molecule);
    const positions = computeAutoLayout(molecule);
    const secondRun = computeAutoLayout(molecule);
    assert.deepEqual(positions, secondRun, `${label}: auto-layout must be deterministic`);
    assert.equal(JSON.stringify(molecule), snapshotBefore, `${label}: auto-layout must not mutate graph`);

    const crossings = countBondCrossings(positions, molecule.bonds);
    assert.equal(crossings, 0, `${label}: bonds must not cross each other in 2D layout`);

    for (const bond of molecule.bonds) {
      const a = positions[bond.from];
      const b = positions[bond.to];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      if (isPolycycle) {
        assert.ok(length > 50, `${label}: bond ${bond.from}-${bond.to} too short (${length.toFixed(1)})`);
      } else {
        assert.ok(Math.abs(length - 96) < 1, `${label}: bond ${bond.from}-${bond.to} length ${length.toFixed(1)} != 96`);
      }
    }
  }

  // Pure cyclohexane ring should be an exact regular hexagon (convex, equal sides, equal radii).
  const cyclohexane = createExampleMolecule("cyclohexane").molecule;
  const hexPos = computeAutoLayout(cyclohexane);
  const pts = cyclohexane.atoms.map((a) => hexPos[a.id]);
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  for (const p of pts) {
    assert.ok(Math.abs(Math.hypot(p.x - cx, p.y - cy) - 96) < 0.5, "hexagon vertices lie on a radius-96 circle");
  }
});

test("structural C–H bond lines and H labels have clear spacing from carbons and other H labels", () => {
  for (const example of EXAMPLES) {
    const { molecule } = createExampleMolecule(example.id);
    const positions = computeAutoLayout(molecule);
    const model = buildSceneModel({
      molecule,
      positions,
      validation: validateMolecule(molecule),
      displayMode: "structural",
    });

    const allHydrogens = [];
    for (const atom of model.atoms) {
      for (const h of atom.hydrogens) {
        const lineLength = Math.hypot(h.x2 - h.x1, h.y2 - h.y1);
        const expectedLine = H_BOND_LENGTH - CH_LINE_START_OFFSET - CH_LINE_END_INSET;
        assert.ok(
          Math.abs(lineLength - expectedLine) < 0.01 && lineLength >= 30,
          `${example.id}: C–H bond line must be clearly visible (got ${lineLength.toFixed(1)})`
        );

        for (const otherCarbon of model.atoms) {
          if (String(otherCarbon.id) === String(atom.id)) continue;
          const d = Math.hypot(h.labelX - otherCarbon.x, h.labelY - otherCarbon.y);
          assert.ok(d > 50, `${example.id}: H label too close to non-attached C${otherCarbon.id} (${d.toFixed(1)})`);
        }
        allHydrogens.push(h);
      }
    }

    for (let i = 0; i < allHydrogens.length; i += 1) {
      for (let j = i + 1; j < allHydrogens.length; j += 1) {
        const d = Math.hypot(
          allHydrogens[i].labelX - allHydrogens[j].labelX,
          allHydrogens[i].labelY - allHydrogens[j].labelY
        );
        assert.ok(d > 45, `${example.id}: two H labels too close together (${d.toFixed(1)})`);
      }
    }
  }
});

// ---------------------------------------------------------------------------
// Scene model (structural vs skeletal view models) and non-mutation guarantee
// ---------------------------------------------------------------------------

test("buildSceneModel renders explicit H in structural mode, none in skeletal, and NEVER mutates graph", () => {
  const { molecule } = createExampleMolecule("cyclohexene");
  deepFreeze(molecule); // Throws TypeError in ESM strict mode if anything writes to it.

  const positions = computeAutoLayout(molecule);
  const validation = validateMolecule(molecule);

  const structural = buildSceneModel({
    molecule,
    positions,
    validation,
    displayMode: "structural",
    showAtomIds: true,
  });
  const skeletal = buildSceneModel({
    molecule,
    positions,
    validation,
    displayMode: "skeletal",
    showAtomIds: false,
  });

  assert.equal(structural.atoms.length, 6);
  assert.equal(skeletal.atoms.length, 6);
  assert.ok(structural.atoms.every((a) => a.showLabel && a.label === "C"));

  const structuralHCount = structural.atoms.reduce((sum, a) => sum + a.hydrogens.length, 0);
  assert.equal(structuralHCount, 10, "cyclohexene C6H10 draws 10 H labels in structural mode");
  assert.ok(structural.atoms.every((a) => a.badge !== null));

  const skeletalHCount = skeletal.atoms.reduce((sum, a) => sum + a.hydrogens.length, 0);
  assert.equal(skeletalHCount, 0, "skeletal mode never draws hydrogen pseudo-atoms");
  assert.ok(skeletal.atoms.every((a) => !a.showLabel && a.badge === null));

  // Bond line counts: one C=C (2 lines) and five C–C single bonds (1 line each).
  const doubleBonds = structural.bonds.filter((b) => b.order === 2);
  assert.equal(doubleBonds.length, 1);
  assert.equal(doubleBonds[0].lines.length, 2);
  assert.equal(structural.bonds.filter((b) => b.order === 1).every((b) => b.lines.length === 1), true);

  // Triple bond draws 3 parallel lines.
  const ethyneModel = buildSceneModel({
    molecule: createExampleMolecule("ethyne").molecule,
    positions: { 1: { x: 0, y: 0 }, 2: { x: 100, y: 0 } },
    validation: validateMolecule(createExampleMolecule("ethyne").molecule),
    displayMode: "skeletal",
  });
  assert.equal(ethyneModel.bonds[0].lines.length, 3);

  // Graph remains byte-for-byte identical.
  assert.deepEqual(calculateMolecularFormula(molecule).prettyFormula, "C₆H₁₀");
});

// ---------------------------------------------------------------------------
// Hit testing and keyboard mapping
// ---------------------------------------------------------------------------

test("pointToSegmentDistance, hitTestAtom, and hitTestBond behave geometrically", () => {
  const seg = pointToSegmentDistance({ x: 5, y: 4 }, { x: 0, y: 0 }, { x: 10, y: 0 });
  assert.equal(seg.distance, 4);
  assert.equal(seg.t, 0.5);

  const beyond = pointToSegmentDistance({ x: 20, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 });
  assert.equal(beyond.t, 1);
  assert.equal(beyond.distance, 10);

  const degenerate = pointToSegmentDistance({ x: 3, y: 4 }, { x: 0, y: 0 }, { x: 0, y: 0 });
  assert.equal(degenerate.distance, 5);

  const molecule = { atoms: [{ id: 1 }, { id: 2 }], bonds: [{ id: 7, from: 1, to: 2, order: 1 }] };
  const positions = { 1: { x: 0, y: 0 }, 2: { x: 100, y: 0 } };
  assert.equal(hitTestAtom(molecule, positions, { x: 5, y: 5 }, 20), 1);
  assert.equal(hitTestAtom(molecule, positions, { x: 50, y: 50 }, 20), null);
  assert.equal(hitTestBond(molecule, positions, { x: 50, y: 6 }, 10), 7);
  assert.equal(hitTestBond(molecule, positions, { x: 50, y: 30 }, 10), null);
});

test("getKeyboardAction maps shortcuts safely and never hijacks browser or input events", () => {
  const atomSelected = { selection: { type: "atom", id: 1 } };
  const bondSelected = { selection: { type: "bond", id: 2 } };

  assert.deepEqual(getKeyboardAction({ key: "z", ctrlKey: true }, {}), { type: "undo" });
  assert.deepEqual(getKeyboardAction({ key: "Z", metaKey: true, shiftKey: true }, {}), { type: "redo" });
  assert.deepEqual(getKeyboardAction({ key: "y", ctrlKey: true }, {}), { type: "redo" });
  assert.equal(getKeyboardAction({ key: "l", ctrlKey: true }, {}), null, "Ctrl+L stays with the browser");
  assert.equal(getKeyboardAction({ key: "r", metaKey: true }, {}), null, "Cmd+R stays with the browser");

  assert.deepEqual(getKeyboardAction({ key: "Delete" }, {}), { type: "deleteSelection" });
  assert.deepEqual(getKeyboardAction({ key: "Backspace" }, {}), { type: "deleteSelection" });
  assert.deepEqual(getKeyboardAction({ key: "Escape" }, {}), { type: "escape" });
  assert.deepEqual(getKeyboardAction({ key: "1" }, bondSelected), { type: "orderShortcut", order: 1 });
  assert.deepEqual(getKeyboardAction({ key: "c" }, {}), { type: "setTool", tool: "add" });
  assert.deepEqual(getKeyboardAction({ key: "b" }, {}), { type: "setTool", tool: "connect" });
  assert.deepEqual(getKeyboardAction({ key: "v" }, {}), { type: "setTool", tool: "select" });
  assert.deepEqual(getKeyboardAction({ key: "o" }, {}), { type: "setTool", tool: "bond" });
  assert.deepEqual(getKeyboardAction({ key: "e" }, {}), { type: "setTool", tool: "erase" });

  const nudge = getKeyboardAction({ key: "ArrowRight", shiftKey: true }, atomSelected);
  assert.deepEqual(nudge, { type: "nudgeSelectedAtom", delta: { x: 25, y: 0 } });
  assert.equal(getKeyboardAction({ key: "ArrowRight" }, {}), null, "arrows without atom selection left to page");

  // Editable targets never trigger single-key shortcuts or undo hijacking.
  for (const tagName of ["INPUT", "TEXTAREA", "SELECT"]) {
    assert.equal(getKeyboardAction({ key: "c", target: { tagName } }, {}), null);
    assert.equal(getKeyboardAction({ key: "z", ctrlKey: true, target: { tagName } }, {}), null);
    assert.equal(getKeyboardAction({ key: "Backspace", target: { tagName } }, {}), null);
  }
  assert.equal(getKeyboardAction({ key: "c", target: { isContentEditable: true } }, {}), null);
  assert.ok(TOOLS.length === 5);
});

// ---------------------------------------------------------------------------
// Examples and explanations modules
// ---------------------------------------------------------------------------

test("every curated example is engine-valid, connected, and non-mutating across loads", () => {
  assert.ok(EXAMPLES.length >= 8);
  for (const example of EXAMPLES) {
    const built = createExampleMolecule(example.id);
    assert.ok(built.molecule.atoms.length >= 1);
    const validation = validateMolecule(built.molecule);
    assert.equal(validation.valid, true, `${example.id}: valid`);
    assert.equal(validation.connected, true, `${example.id}: connected`);

    const summary = buildLabSummary(built.molecule);
    assert.ok(summary.formula.prettyFormula.length >= 2);
    assert.equal(summary.hydrogenExplanations.length, example.id === "methane" ? 1 : built.molecule.atoms.length);
    assert.equal(typeof summary.formulaExplanation, "string");
    assert.ok(explainFormula(built.molecule).length > 20);
    assert.ok(explainImplicitHydrogens(built.molecule).length === built.molecule.atoms.length);
    const mass = calculateMolecularMass(built.molecule);
    assert.ok(mass.mass > 0);
  }
  assert.equal(createExampleMolecule("does-not-exist"), null);
});
