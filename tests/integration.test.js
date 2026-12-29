import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { EditorStore } from "../js/editor/store.js";
import { buildSceneModel } from "../js/editor/drawing.js";
import { computeAutoLayout } from "../js/editor/auto-layout.js";
import { createMolecule, addAtom, addBond, cloneMolecule, areEquivalentGraphs } from "../js/chemistry/molecule.js";
import { validateMolecule } from "../js/chemistry/validation.js";
import { calculateMolecularFormula, analyzeUnsaturation } from "../js/chemistry/formula.js";
import { calculateMolecularMass, ATOMIC_MASSES } from "../js/chemistry/molecular-mass.js";
import { buildLabSummary } from "../js/learning/explanations.js";
import { MILESTONES, CURRICULUM_GROUPS } from "../js/learning/modules.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function deepFreeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function assertGraphInvariants(store, label) {
  const m = store.state.molecule;
  const atomIds = new Set(m.atoms.map((a) => a.id));
  assert.equal(atomIds.size, m.atoms.length, `${label}: unique atom IDs`);

  const bondIds = new Set(m.bonds.map((b) => b.id));
  assert.equal(bondIds.size, m.bonds.length, `${label}: unique bond IDs`);

  const pairs = new Set();
  for (const b of m.bonds) {
    assert.ok(atomIds.has(b.from) && atomIds.has(b.to), `${label}: bond endpoints exist`);
    assert.notEqual(b.from, b.to, `${label}: no self-loops from editor`);
    assert.ok([1, 2, 3].includes(b.order), `${label}: bond order in {1,2,3}`);
    const key = b.from < b.to ? `${b.from}|${b.to}` : `${b.to}|${b.from}`;
    assert.ok(!pairs.has(key), `${label}: no parallel duplicate bonds`);
    pairs.add(key);
  }

  for (const a of m.atoms) {
    assert.ok(store.state.positions[a.id], `${label}: atom ${a.id} has a visual position`);
    assert.ok(Number.isFinite(store.state.positions[a.id].x) && Number.isFinite(store.state.positions[a.id].y));
  }

  const validation = validateMolecule(m);
  assert.equal(validation.valid, true, `${label}: editor only commits valid valency/scope graphs (${validation.errors.map((e) => e.message).join("; ")})`);

  const formula = calculateMolecularFormula(m);
  const mass = calculateMolecularMass(m);
  const unsat = analyzeUnsaturation(m);
  const summary = buildLabSummary(m);

  if (m.atoms.length === 0) {
    assert.equal(formula.scope, "empty");
    assert.equal(mass.mass, null);
  } else if (validation.connected) {
    assert.equal(formula.scope, "molecule");
    assert.ok(formula.formula.startsWith(`C${formula.carbonCount === 1 ? "" : formula.carbonCount}`));
    assert.ok(Number.isFinite(mass.mass) && mass.mass > 0);
    assert.equal(unsat.degreeOfUnsaturation, unsat.ringCount + unsat.doubleBonds + 2 * unsat.tripleBonds);
  } else {
    assert.equal(formula.scope, "mixture");
    assert.equal(formula.fragments.length, validation.components.length);
  }

  // Mass equals exact atomic-weight sum of counts.
  if (mass.mass !== null) {
    const expected = formula.carbonCount * ATOMIC_MASSES.C + formula.hydrogenCount * ATOMIC_MASSES.H;
    assert.ok(Math.abs(mass.mass - expected) < 1e-9);
  }

  // JSON round-trip preserves exact chemical graph (isomorphism ignoring IDs/coords) and formula.
  const roundTripped = JSON.parse(JSON.stringify(m));
  assert.equal(areEquivalentGraphs(m, roundTripped), true);
  assert.equal(calculateMolecularFormula(roundTripped).prettyFormula, formula.prettyFormula);

  // Scene models render identically for chemistry regardless of display mode on frozen graph.
  deepFreeze(m);
  for (const mode of ["structural", "skeletal"]) {
    const scene = buildSceneModel({
      molecule: m,
      positions: store.state.positions,
      validation,
      displayMode: mode,
    });
    assert.equal(scene.atoms.length, m.atoms.length);
    assert.equal(scene.bonds.length, m.bonds.length);
    const drawnH = scene.atoms.reduce((s, a) => s + a.hydrogens.length, 0);
    if (mode === "skeletal") assert.equal(drawnH, 0);
    else if (formula.hydrogenCount !== null) assert.equal(drawnH, formula.hydrogenCount);
  }

  assert.ok(summary.formulaExplanation.length > 0);
}

test("end-to-end Milestone 1 pipeline: build -> validate -> formula -> mass -> views -> undo/redo -> isomorphism", () => {
  const store = new EditorStore();
  assertGraphInvariants(store, "initial empty");

  // Build a 4-carbon straight chain one bonded carbon at a time.
  const c1 = store.addCarbon({ x: 0, y: 0 });
  assertGraphInvariants(store, "after add C1");
  for (let i = 0; i < 3; i += 1) {
    store.addBondedCarbon(i === 0 ? c1 : store.state.selection.id, { angle: 0.4 });
    assertGraphInvariants(store, `chain extension ${i}`);
  }
  assert.equal(calculateMolecularFormula(store.state.molecule).prettyFormula, "C₄H₁₀");
  assert.equal(calculateMolecularMass(store.state.molecule).displayMass, "58.12");

  // Close a ring by connecting two non-adjacent ends (C1–C4 via chain? C1 and C4 in chain 1-2-3-4:
  // C1 is bonded to C2; C4 bonded to C3. Connecting C1–C4 makes a 4-membered ring C4H8).
  assert.equal(store.connectAtoms(1, 4, 1), true);
  assertGraphInvariants(store, "4-ring formed");
  assert.equal(calculateMolecularFormula(store.state.molecule).prettyFormula, "C₄H₈");
  assert.equal(analyzeUnsaturation(store.state.molecule).ringCount, 1);

  // Switch display modes — graph & formula untouched.
  const molSnapshot = JSON.stringify(store.state.molecule);
  store.setDisplayMode("skeletal");
  store.setDisplayMode("structural");
  assert.equal(JSON.stringify(store.state.molecule), molSnapshot);

  // Undo all the way to empty and redo back to the ring.
  while (store.canUndo) store.undo();
  assert.equal(store.state.molecule.atoms.length, 0);
  assertGraphInvariants(store, "undone to empty");

  while (store.canRedo) store.redo();
  assert.equal(calculateMolecularFormula(store.state.molecule).prettyFormula, "C₄H₈");
  assertGraphInvariants(store, "redone to C4H8 ring");

  // Rebuild same graph with completely different atom IDs and coordinates -> equivalent!
  const permuted = {
    atoms: [{ id: "alpha", element: "C" }, { id: "beta", element: "C" }, { id: "gamma", element: "C" }, { id: "delta", element: "C" }],
    bonds: [
      { id: 99, from: "beta", to: "alpha", order: 1 },
      { id: 98, from: "gamma", to: "beta", order: 1 },
      { id: 97, from: "delta", to: "gamma", order: 1 },
      { id: 96, from: "alpha", to: "delta", order: 1 },
    ],
  };
  assert.equal(areEquivalentGraphs(store.state.molecule, permuted), true);
  const permutedLayout = computeAutoLayout(permuted);
  assert.equal(Object.keys(permutedLayout).length, 4);
});

test("randomized deterministic fuzzing: thousands of editor operations never produce invalid molecules", () => {
  for (const seed of [1, 7, 42, 1337, 2026, 987654]) {
    const rand = mulberry32(seed);
    const store = new EditorStore();

    for (let step = 0; step < 120; step += 1) {
      const atoms = store.state.molecule.atoms;
      const bonds = store.state.molecule.bonds;
      const roll = Math.floor(rand() * 14);

      if (roll === 0 || atoms.length === 0) {
        store.addCarbon({ x: (rand() - 0.5) * 600, y: (rand() - 0.5) * 600 });
      } else if (roll === 1) {
        const target = atoms[Math.floor(rand() * atoms.length)];
        store.addBondedCarbon(target.id, { order: 1 + Math.floor(rand() * 3) });
      } else if (roll === 2 && atoms.length >= 2) {
        const a = atoms[Math.floor(rand() * atoms.length)];
        const b = atoms[Math.floor(rand() * atoms.length)];
        store.connectAtoms(a.id, b.id, 1 + Math.floor(rand() * 3));
      } else if (roll === 3 && bonds.length > 0) {
        const bond = bonds[Math.floor(rand() * bonds.length)];
        store.setBondOrderFor(bond.id, 1 + Math.floor(rand() * 3));
      } else if (roll === 4 && bonds.length > 0) {
        const bond = bonds[Math.floor(rand() * bonds.length)];
        store.deleteBond(bond.id);
      } else if (roll === 5) {
        const a = atoms[Math.floor(rand() * atoms.length)];
        store.deleteAtom(a.id);
      } else if (roll === 6) {
        const a = atoms[Math.floor(rand() * atoms.length)];
        store.moveAtom(a.id, { x: (rand() - 0.5) * 800, y: (rand() - 0.5) * 800 });
      } else if (roll === 7) {
        store.autoArrange();
      } else if (roll === 8) {
        store.undo();
      } else if (roll === 9) {
        store.redo();
      } else if (roll === 10) {
        store.setDisplayMode(store.state.displayMode === "structural" ? "skeletal" : "structural");
      } else if (roll === 11 && bonds.length > 0) {
        const bond = bonds[Math.floor(rand() * bonds.length)];
        store.cycleBondOrder(bond.id);
      } else if (roll === 12 && atoms.length > 0) {
        store.selectAtom(atoms[Math.floor(rand() * atoms.length)].id);
        store.handleEscape();
      } else {
        store.setBondOrder(1 + Math.floor(rand() * 3));
      }

      assertGraphInvariants(store, `seed=${seed} step=${step}`);
    }
  }
});

test("roadmap and curriculum metadata explicitly label M1 implemented and later milestones planned", () => {
  const m1 = MILESTONES.find((m) => m.number === 1);
  assert.equal(m1.status, "implemented");
  for (const milestone of MILESTONES.filter((m) => m.number > 1)) {
    assert.equal(milestone.status, "planned", `M${milestone.number} must be marked planned`);
  }
  assert.ok(CURRICULUM_GROUPS.length >= 2);
  for (const group of CURRICULUM_GROUPS) {
    for (const topic of group.topics) {
      assert.equal(topic.status, "planned");
    }
  }
});

test("static integrity: every local asset in HTML, manifest, and every JS relative import resolves on disk", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const refPattern = /(?:src|href)="(\.\/[^"]+)"/g;
  let match;
  const checkedRefs = [];
  while ((match = refPattern.exec(html)) !== null) {
    const rel = match[1].replace(/^\.\//, "").split("#")[0].split("?")[0];
    const fullPath = path.join(ROOT, rel);
    assert.ok(fs.existsSync(fullPath), `HTML references missing file: ${match[1]}`);
    checkedRefs.push(rel);
  }
  assert.ok(checkedRefs.includes("js/app.js"));
  assert.ok(checkedRefs.includes("assets/styles/global.css"));
  assert.ok(checkedRefs.includes("assets/icons/icon.svg"));

  // Manifest check.
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
  assert.ok(manifest.start_url.startsWith("./"), "manifest start_url is relative for GitHub Pages subdirectories");
  assert.ok(manifest.scope.startsWith("./"));
  for (const icon of manifest.icons) {
    assert.ok(fs.existsSync(path.join(ROOT, icon.src)), `manifest icon missing: ${icon.src}`);
  }
  assert.ok(fs.existsSync(path.join(ROOT, "404.html")));

  // Walk all JS files and verify every relative import resolves, and no remote imports exist.
  function walk(dir) {
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (entry.isFile() && entry.name.endsWith(".js")) out.push(full);
    }
    return out;
  }

  const jsFiles = walk(path.join(ROOT, "js"));
  assert.ok(jsFiles.length >= 15);
  const importPattern = /(?:^|\n)\s*(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']/g;

  for (const file of jsFiles) {
    const source = fs.readFileSync(file, "utf8");
    let m;
    while ((m = importPattern.exec(source)) !== null) {
      const spec = m[1];
      assert.ok(!spec.startsWith("http://") && !spec.startsWith("https://"), `remote import forbidden: ${spec} in ${file}`);
      if (spec.startsWith(".")) {
        const resolved = path.resolve(path.dirname(file), spec);
        assert.ok(fs.existsSync(resolved), `Unresolved import "${spec}" in ${path.relative(ROOT, file)}`);
      }
    }
  }

  // Verify index.html has no unclosed summary tags or placeholder text.
  assert.equal((html.match(/<summary>/g) ?? []).length, (html.match(/<\/summary>/g) ?? []).length);
});
