/**
 * Molecular graph data model and pure graph operations.
 *
 * Chemical identity lives ONLY in `atoms` and `bonds`.
 * Visual coordinates are deliberately kept outside this structure by the editor,
 * so moving a drawing never changes the molecule itself.
 */

export const VALID_BOND_ORDERS = Object.freeze([1, 2, 3]);
const ELEMENT_SYMBOL_PATTERN = /^[A-Z][a-z]{0,2}$/;

export class MoleculeError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = "MoleculeError";
    this.code = code;
    this.details = details;
  }
}

export function createMolecule() {
  return { atoms: [], bonds: [] };
}

function copyFields(record) {
  const copy = { ...record };
  if (record.stereo && typeof record.stereo === "object") {
    copy.stereo = { ...record.stereo };
  }
  return copy;
}

export function cloneMolecule(molecule) {
  return {
    atoms: (molecule?.atoms ?? []).map(copyFields),
    bonds: (molecule?.bonds ?? []).map(copyFields),
  };
}

function keyOf(id) {
  return String(id);
}

export function nextAtomId(molecule) {
  return (
    (molecule?.atoms ?? []).reduce((max, atom) => {
      const numeric = Number(atom?.id);
      return Number.isSafeInteger(numeric) && numeric >= 0 ? Math.max(max, numeric) : max;
    }, 0) + 1
  );
}

export function nextBondId(molecule) {
  return (
    (molecule?.bonds ?? []).reduce((max, bond) => {
      const numeric = Number(bond?.id);
      return Number.isSafeInteger(numeric) && numeric >= 0 ? Math.max(max, numeric) : max;
    }, 0) + 1
  );
}

export function getAtom(molecule, atomId) {
  if (!molecule || !Array.isArray(molecule.atoms)) return undefined;
  const target = keyOf(atomId);
  return molecule.atoms.find((atom) => keyOf(atom.id) === target);
}

export function hasAtom(molecule, atomId) {
  return getAtom(molecule, atomId) !== undefined;
}

export function getBond(molecule, bondId) {
  if (!molecule || !Array.isArray(molecule.bonds)) return undefined;
  const target = keyOf(bondId);
  return molecule.bonds.find((bond) => keyOf(bond.id) === target);
}

export function hasBond(molecule, bondId) {
  return getBond(molecule, bondId) !== undefined;
}

function assertValidNewAtomFields(molecule, atom) {
  if (atom.id === undefined || atom.id === null || atom.id === "") {
    throw new MoleculeError("INVALID_ATOM_ID", "Every atom needs a non-empty unique ID.");
  }
  if (hasAtom(molecule, atom.id)) {
    throw new MoleculeError("DUPLICATE_ATOM_ID", `Atom ID ${atom.id} already exists in this molecule.`, {
      atomId: atom.id,
    });
  }
  if (typeof atom.element !== "string" || !ELEMENT_SYMBOL_PATTERN.test(atom.element)) {
    throw new MoleculeError(
      "INVALID_ELEMENT",
      `Invalid element symbol "${String(atom.element)}". Use a valid symbol such as C.`
    );
  }
  if (atom.charge !== undefined && (!Number.isInteger(atom.charge) || atom.charge < -4 || atom.charge > 4)) {
    throw new MoleculeError("INVALID_CHARGE", "Atom charge must be an integer between -4 and +4.");
  }
  if (
    atom.explicitH !== undefined &&
    atom.explicitH !== null &&
    (!Number.isInteger(atom.explicitH) || atom.explicitH < 0)
  ) {
    throw new MoleculeError("INVALID_EXPLICIT_H", "Explicit hydrogen count must be a non-negative integer.");
  }
}

function assertValidBondOrder(order) {
  if (!VALID_BOND_ORDERS.includes(order)) {
    throw new MoleculeError(
      "INVALID_BOND_ORDER",
      `Bond order must be 1 (single), 2 (double), or 3 (triple); received ${String(order)}.`,
      { order }
    );
  }
}

/**
 * Returns a NEW molecule with an added atom. Never mutates the input.
 * Chemical scope (e.g. carbon-only rules) is checked by validation.js, not here.
 */
export function addAtom(molecule, options = {}) {
  if (!molecule || !Array.isArray(molecule.atoms) || !Array.isArray(molecule.bonds)) {
    throw new MoleculeError("MALFORMED_GRAPH", "Cannot add an atom to a malformed molecule graph.");
  }
  const atom = {
    id: options.id !== undefined ? options.id : nextAtomId(molecule),
    element: options.element ?? "C",
    charge: options.charge ?? 0,
  };
  if (options.explicitH !== undefined && options.explicitH !== null) {
    atom.explicitH = options.explicitH;
  }

  assertValidNewAtomFields(molecule, atom);

  const next = cloneMolecule(molecule);
  next.atoms.push(atom);
  return next;
}

export function removeAtom(molecule, atomId) {
  if (!hasAtom(molecule, atomId)) {
    throw new MoleculeError("ATOM_NOT_FOUND", `Cannot delete atom ${String(atomId)}: it is not on the canvas.`);
  }
  const target = keyOf(atomId);
  return {
    atoms: molecule.atoms.filter((atom) => keyOf(atom.id) !== target).map(copyFields),
    bonds: molecule.bonds
      .filter((bond) => keyOf(bond.from) !== target && keyOf(bond.to) !== target)
      .map(copyFields),
  };
}

export function getBondBetween(molecule, atomA, atomB) {
  if (!molecule || !Array.isArray(molecule.bonds)) return undefined;
  const a = keyOf(atomA);
  const b = keyOf(atomB);
  return molecule.bonds.find(
    (bond) =>
      (keyOf(bond.from) === a && keyOf(bond.to) === b) ||
      (keyOf(bond.from) === b && keyOf(bond.to) === a)
  );
}

export function getIncidentBonds(molecule, atomId) {
  if (!molecule || !Array.isArray(molecule.bonds)) return [];
  const target = keyOf(atomId);
  return molecule.bonds.filter((bond) => keyOf(bond.from) === target || keyOf(bond.to) === target);
}

export function getNeighbors(molecule, atomId) {
  return getIncidentBonds(molecule, atomId).map((bond) => {
    const isFrom = keyOf(bond.from) === keyOf(atomId);
    const neighborId = isFrom ? bond.to : bond.from;
    return {
      atomId: neighborId,
      bondId: bond.id,
      order: bond.order,
      bond,
      atom: getAtom(molecule, neighborId),
    };
  });
}

/**
 * Connects two existing, distinct atoms with a single, double, or triple bond.
 * Structural rules (endpoints exist, no self-loop, no parallel edge) are enforced
 * here; valency and scope rules are enforced by validation.js / the editor store.
 */
export function addBond(molecule, from, to, order = 1, options = {}) {
  if (!molecule || !Array.isArray(molecule.atoms) || !Array.isArray(molecule.bonds)) {
    throw new MoleculeError("MALFORMED_GRAPH", "Cannot add a bond to a malformed molecule graph.");
  }
  if (!hasAtom(molecule, from) || !hasAtom(molecule, to)) {
    const missing = !hasAtom(molecule, from) ? from : to;
    throw new MoleculeError(
      "BOND_ENDPOINT_MISSING",
      `Cannot create bond: atom ${String(missing)} does not exist on the canvas.`,
      { from, to }
    );
  }
  if (keyOf(from) === keyOf(to)) {
    throw new MoleculeError(
      "SELF_BOND",
      "An atom cannot bond to itself. To make a ring, connect two different carbons in an open chain.",
      { from, to }
    );
  }
  assertValidBondOrder(order);

  if (getBondBetween(molecule, from, to)) {
    throw new MoleculeError(
      "DUPLICATE_BOND",
      `Carbons C${from} and C${to} are already connected. Select the existing bond line to change its order.`,
      { from, to }
    );
  }

  const id = options.id !== undefined ? options.id : nextBondId(molecule);
  if (id === null || id === undefined || id === "") {
    throw new MoleculeError("INVALID_BOND_ID", "Every bond needs a non-empty unique ID.");
  }
  if (hasBond(molecule, id)) {
    throw new MoleculeError("DUPLICATE_BOND_ID", `Bond ID ${id} already exists in this molecule.`, {
      bondId: id,
    });
  }

  const next = cloneMolecule(molecule);
  next.bonds.push({ id, from: getAtom(molecule, from).id, to: getAtom(molecule, to).id, order });
  return next;
}

export function removeBond(molecule, bondId) {
  if (!hasBond(molecule, bondId)) {
    throw new MoleculeError(
      "BOND_NOT_FOUND",
      `Cannot delete bond ${String(bondId)}: it no longer exists on the canvas.`
    );
  }
  const target = keyOf(bondId);
  return {
    atoms: molecule.atoms.map(copyFields),
    bonds: molecule.bonds.filter((bond) => keyOf(bond.id) !== target).map(copyFields),
  };
}

export function setBondOrder(molecule, bondId, order) {
  if (!hasBond(molecule, bondId)) {
    throw new MoleculeError(
      "BOND_NOT_FOUND",
      `Cannot change bond ${String(bondId)}: it no longer exists on the canvas.`
    );
  }
  assertValidBondOrder(order);
  const target = keyOf(bondId);
  return {
    atoms: molecule.atoms.map(copyFields),
    bonds: molecule.bonds.map((bond) =>
      keyOf(bond.id) === target ? { ...bond, order } : copyFields(bond)
    ),
  };
}

/**
 * Chemical graph isomorphism ignoring atom IDs, bond IDs, and all visual coordinates.
 * Uses iterative colour refinement followed by deterministic backtracking.
 * Intended for equivalence tests and future round-trip naming checks.
 */
export function areEquivalentGraphs(a, b) {
  if (!a || !b || !Array.isArray(a.atoms) || !Array.isArray(b.atoms)) return false;
  if (a.atoms.length !== b.atoms.length || a.bonds.length !== b.bonds.length) return false;
  if (a.atoms.length === 0) return true;

  const sharedIntern = new Map();
  const sideA = buildColoring(a, sharedIntern);
  const sideB = buildColoring(b, sharedIntern);

  const paletteA = new Set(sideA.colors);
  const paletteB = new Set(sideB.colors);
  if (paletteA.size !== paletteB.size) return false;
  for (const color of paletteA) {
    if (countValue(sideA.colors, color) !== countValue(sideB.colors, color)) return false;
  }

  const used = new Array(b.atoms.length).fill(false);
  const mapping = new Array(a.atoms.length).fill(-1);
  const adjA = sideA.adj;
  const adjB = sideB.adj;

  const order = a.atoms
    .map((_, index) => index)
    .sort((i, j) => {
      const colorCountDiff =
        countValue(sideA.colors, sideA.colors[i]) - countValue(sideA.colors, sideA.colors[j]);
      if (colorCountDiff !== 0) return colorCountDiff;
      const degreeDiff = (adjA[j]?.size ?? 0) - (adjA[i]?.size ?? 0);
      return degreeDiff !== 0 ? degreeDiff : i - j;
    });

  function backtrack(depth) {
    if (depth === order.length) return true;
    const u = order[depth];
    for (let v = 0; v < b.atoms.length; v += 1) {
      if (used[v] || sideB.colors[v] !== sideA.colors[u]) continue;

      let consistent = true;
      for (let previous = 0; previous < depth && consistent; previous += 1) {
        const uPrev = order[previous];
        const vPrev = mapping[uPrev];
        const orderUV = adjA[u].get(uPrev) ?? 0;
        const orderVV = adjB[v].get(vPrev) ?? 0;
        if (orderUV !== orderVV) consistent = false;
      }
      if (!consistent) continue;

      used[v] = true;
      mapping[u] = v;
      if (backtrack(depth + 1)) return true;
      used[v] = false;
      mapping[u] = -1;
    }
    return false;
  }

  return backtrack(0);
}

function countValue(array, value) {
  let count = 0;
  for (const item of array) if (item === value) count += 1;
  return count;
}

function buildColoring(molecule, intern) {
  const indexByKey = new Map(molecule.atoms.map((atom, index) => [keyOf(atom.id), index]));
  const adj = molecule.atoms.map(() => new Map());
  const rawAdj = molecule.atoms.map(() => []);

  for (const bond of molecule.bonds) {
    const i = indexByKey.get(keyOf(bond.from));
    const j = indexByKey.get(keyOf(bond.to));
    if (i === undefined || j === undefined || i === j) continue;
    adj[i].set(j, bond.order);
    adj[j].set(i, bond.order);
    rawAdj[i].push([j, bond.order]);
    rawAdj[j].push([i, bond.order]);
  }

  const toColor = (signature) => {
    if (!intern.has(signature)) intern.set(signature, intern.size);
    return intern.get(signature);
  };

  let colors = molecule.atoms.map((atom, i) =>
    toColor(`${atom.element}|${atom.charge ?? 0}|${rawAdj[i].length}`)
  );

  // Fixed number of rounds keeps colour IDs comparable between the two graphs.
  for (let round = 0; round < molecule.atoms.length; round += 1) {
    colors = molecule.atoms.map((_, i) => {
      const neighbours = rawAdj[i]
        .map(([j, order]) => `${order}:${colors[j]}`)
        .sort()
        .join(",");
      return toColor(`${colors[i]}[${neighbours}]`);
    });
  }

  return { colors, adj };
}
