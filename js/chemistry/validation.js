/**
 * Molecular validation engine — extended through Milestone 4 scope.
 *
 * Supported molecular scope (Lab calculations and editing):
 * - C (valence 4), O (neutral divalent valence 2; nitro O⁻ valence 1 with charge −1),
 * - monovalent halogens F, Cl, Br, I (valence 1),
 * - nitrogen ONLY inside a canonical nitro group: C–N⁺(=O)(–O⁻), N⁺ sum 4, charge +1,
 * - C–C, C=C, C≡C bonds and rings of single/double bonds, with implicit hydrogens.
 *
 * Important limitation (stated explicitly, not hidden):
 * Passing these checks means the structure obeys the documented bond-order valence
 * rules and scope restrictions above. It is NOT a quantum-chemical stability proof
 * (ring strain beyond documented checks, stereochemistry, and reactivity are not simulated).
 */

import { addBond, setBondOrder, MoleculeError } from "./molecule.js";
import { keyOf, connectedComponents, findBondRing } from "./graph.js";

export const CARBON_VALENCE = 4;
export const ELEMENT_VALENCES = Object.freeze({ C: 4, O: 2, F: 1, Cl: 1, Br: 1, I: 1 });
export const HALOGEN_ELEMENTS = Object.freeze(["F", "Cl", "Br", "I"]);
export const SUPPORTED_ELEMENTS = Object.freeze(["C", "O", "N", "F", "Cl", "Br", "I"]);
export const SUPPORTED_BOND_ORDERS = Object.freeze([1, 2, 3]);
export const VALIDATION_SCOPE_DESCRIPTION =
  "Neutral organic structures with C, O (alcohol, carbonyl, carboxyl, nitro O⁻), halogens F/Cl/Br/I, nitro N⁺, single/double/triple bonds and rings (cyclic triple bonds excluded).";

const ELEMENT_NAMES = Object.freeze({
  C: "Carbon",
  O: "Oxygen",
  N: "Nitrogen",
  F: "Fluorine",
  Cl: "Chlorine",
  Br: "Bromine",
  I: "Iodine",
});

export function atomDisplayLabel(atom) {
  const name = ELEMENT_NAMES[atom?.element] ?? atom?.element ?? "Atom";
  return `${name} ${atom?.element ?? ""}${atom?.id ?? ""}`;
}

function issue(code, message, { atomIds = [], bondIds = [] } = {}) {
  return { code, message, atomIds, bondIds };
}

export function validateMolecule(molecule) {
  const errors = [];
  const warnings = [];
  const implicitHydrogens = new Map();
  const hydrogenCounts = new Map();
  const bondOrderSums = new Map();
  const invalidAtomIds = new Set();
  const invalidBondIds = new Set();

  if (!molecule || !Array.isArray(molecule.atoms) || !Array.isArray(molecule.bonds)) {
    errors.push(issue("MALFORMED_GRAPH", "Molecule data is malformed: expected atom and bond lists."));
    return {
      valid: false,
      isComplete: false,
      isEmpty: true,
      connected: false,
      atomCount: 0,
      bondCount: 0,
      components: [],
      errors,
      warnings,
      implicitHydrogens,
      hydrogenCounts,
      bondOrderSums,
      invalidAtomIds,
      invalidBondIds,
      scopeDescription: VALIDATION_SCOPE_DESCRIPTION,
    };
  }

  const atoms = molecule.atoms;
  const bonds = molecule.bonds;
  const atomByKey = new Map();
  const duplicateAtomKeys = new Set();

  for (const atom of atoms) {
    if (!atom || atom.id === undefined || atom.id === null || atom.id === "") {
      errors.push(issue("INVALID_ATOM_ID", "Every atom must have a non-empty unique ID."));
      continue;
    }
    const key = keyOf(atom.id);
    if (atomByKey.has(key)) {
      duplicateAtomKeys.add(key);
      if (!errors.some((item) => item.code === "DUPLICATE_ATOM_ID" && item.atomIds.includes(atom.id))) {
        errors.push(
          issue("DUPLICATE_ATOM_ID", `Duplicate atom ID "${atom.id}". Atom IDs must be unique.`, {
            atomIds: [atom.id],
          })
        );
      }
      invalidAtomIds.add(atom.id);
      continue;
    }
    atomByKey.set(key, atom);
  }

  for (const key of duplicateAtomKeys) {
    const duplicateAtoms = atoms.filter((atom) => atom && keyOf(atom.id) === key);
    for (const atom of duplicateAtoms) invalidAtomIds.add(atom.id);
  }

  const validBondsForValence = [];
  const seenBondIds = new Set();
  const seenPairs = new Map();
  const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

  for (const bond of bonds) {
    if (!bond || bond.id === undefined || bond.id === null || bond.id === "") {
      errors.push(issue("INVALID_BOND_ID", "Every bond must have a non-empty unique ID."));
      continue;
    }

    if (seenBondIds.has(keyOf(bond.id))) {
      errors.push(
        issue("DUPLICATE_BOND_ID", `Duplicate bond ID "${bond.id}". Bond IDs must be unique.`, {
          bondIds: [bond.id],
        })
      );
      invalidBondIds.add(bond.id);
    }
    seenBondIds.add(keyOf(bond.id));

    const fromKey = keyOf(bond.from);
    const toKey = keyOf(bond.to);
    const fromAtom = atomByKey.get(fromKey);
    const toAtom = atomByKey.get(toKey);

    if (!fromAtom || !toAtom) {
      const missing = !fromAtom ? bond.from : bond.to;
      errors.push(
        issue(
          "BOND_ENDPOINT_MISSING",
          `Bond ${bond.id} refers to atom ${String(missing)}, which is not present in the atom list.`,
          { bondIds: [bond.id] }
        )
      );
      invalidBondIds.add(bond.id);
      continue;
    }

    if (fromKey === toKey) {
      errors.push(
        issue("SELF_BOND", `Bond ${bond.id} connects atom ${atomDisplayLabel(fromAtom)} to itself.`, {
          atomIds: [fromAtom.id],
          bondIds: [bond.id],
        })
      );
      invalidAtomIds.add(fromAtom.id);
      invalidBondIds.add(bond.id);
      continue;
    }

    const pKey = pairKey(fromKey, toKey);
    if (seenPairs.has(pKey)) {
      errors.push(
        issue(
          "DUPLICATE_BOND",
          `Atoms ${bond.from} and ${bond.to} have more than one bond record. A double or triple bond is one bond with order 2 or 3, not two parallel bond records.`,
          { atomIds: [fromAtom.id, toAtom.id], bondIds: [seenPairs.get(pKey), bond.id] }
        )
      );
      invalidAtomIds.add(fromAtom.id);
      invalidAtomIds.add(toAtom.id);
      invalidBondIds.add(bond.id);
    } else {
      seenPairs.set(pKey, bond.id);
    }

    if (!SUPPORTED_BOND_ORDERS.includes(bond.order)) {
      errors.push(
        issue(
          "INVALID_BOND_ORDER",
          `Bond ${bond.id} between ${fromAtom.element}${fromAtom.id} and ${toAtom.element}${toAtom.id} has unsupported order "${String(
            bond.order
          )}". Only 1 (single), 2 (double), and 3 (triple) are supported.`,
          { atomIds: [fromAtom.id, toAtom.id], bondIds: [bond.id] }
        )
      );
      invalidBondIds.add(bond.id);
      continue;
    }

    validBondsForValence.push(bond);
  }

  const incidentBondsByKey = new Map();
  for (const [key] of atomByKey) incidentBondsByKey.set(key, []);
  for (const bond of validBondsForValence) {
    incidentBondsByKey.get(keyOf(bond.from))?.push(bond);
    incidentBondsByKey.get(keyOf(bond.to))?.push(bond);
  }

  // Pre-identify canonical nitro atoms so N⁺ and its single-bonded O⁻ are checked together.
  const nitroAtomKeys = new Set();
  const nitroAttachmentByNKey = new Map();
  for (const atom of atoms) {
    if (!atom || atom.element !== "N" || (atom.charge ?? 0) !== 1) continue;
    const key = keyOf(atom.id);
    const incident = incidentBondsByKey.get(key) ?? [];
    if (incident.length !== 3 || atomByKey.get(key)?.id !== atom.id || duplicateAtomKeys.has(key)) continue;
    const neighbours = incident.map((bond) => {
      const otherId = keyOf(bond.from) === key ? bond.to : bond.from;
      return { bond, atom: atomByKey.get(keyOf(otherId)) };
    });
    const cNeighbours = neighbours.filter((n) => n.atom?.element === "C" && n.bond.order === 1);
    const doubleO = neighbours.filter((n) => n.atom?.element === "O" && n.bond.order === 2 && (n.atom.charge ?? 0) === 0);
    const singleO = neighbours.filter((n) => n.atom?.element === "O" && n.bond.order === 1 && (n.atom.charge ?? 0) === -1);
    if (neighbours.length === 3 && cNeighbours.length === 1 && doubleO.length === 1 && singleO.length === 1) {
      nitroAtomKeys.add(key);
      nitroAtomKeys.add(keyOf(doubleO[0].atom.id));
      nitroAtomKeys.add(keyOf(singleO[0].atom.id));
      nitroAttachmentByNKey.set(key, cNeighbours[0].atom.id);
    }
  }

  // Per-atom valence and charge checks (only for non-duplicated atom IDs).
  for (const atom of atoms) {
    if (!atom || !atomByKey.has(keyOf(atom.id))) continue;
    const key = keyOf(atom.id);
    if (duplicateAtomKeys.has(key)) continue;

    const label = atomDisplayLabel(atom);
    const charge = atom.charge ?? 0;
    const element = atom.element;

    if (!SUPPORTED_ELEMENTS.includes(element)) {
      errors.push(
        issue(
          "UNSUPPORTED_ELEMENT",
          `Atom ${String(atom.id)} is "${String(element)}". Supported elements are C, O, N (canonical nitro groups only), F, Cl, Br, and I.`,
          { atomIds: [atom.id] }
        )
      );
      invalidAtomIds.add(atom.id);
      continue;
    }

    if (
      atom.explicitH !== undefined &&
      atom.explicitH !== null &&
      (!Number.isInteger(atom.explicitH) || atom.explicitH < 0)
    ) {
      errors.push(
        issue("INVALID_EXPLICIT_H", `${label} has an invalid explicit H count.`, { atomIds: [atom.id] })
      );
      invalidAtomIds.add(atom.id);
      continue;
    }

    const incident = incidentBondsByKey.get(key) ?? [];
    const incidentBondIds = incident.map((bond) => bond.id);
    const sum = incident.reduce((acc, bond) => acc + bond.order, 0);
    bondOrderSums.set(atom.id, sum);
    const hasExplicitH = atom.explicitH !== undefined && atom.explicitH !== null;

    const failValency = (code, message, extraBondIds = incidentBondIds) => {
      errors.push(issue(code, message, { atomIds: [atom.id], bondIds: extraBondIds }));
      invalidAtomIds.add(atom.id);
      for (const id of extraBondIds) invalidBondIds.add(id);
    };

    // Charged or nitrogen-specific scope rules.
    if (element === "N") {
      if (charge !== 1 || !nitroAtomKeys.has(key)) {
        failValency(
          charge === 1 ? "UNSUPPORTED_NITRO_CONFIG" : "UNSUPPORTED_CHARGE",
          charge === 1
            ? `Nitrogen N⁺(${atom.id}) is not a canonical nitro group. Expected C–N⁺(=O)(–O⁻) with one single bond to C, one N=O double bond, and one N–O⁻ single bond.`
            : `${label} has charge ${charge > 0 ? "+" : ""}${charge} and no bonds suitable for nitro nitrogen. Only neutral nitrogen-free functional groups and nitro N⁺ (inside –NO₂) are supported; amines, ammonium ions, carbocations, and carbanions are outside scope.`,
          incidentBondIds
        );
        implicitHydrogens.set(atom.id, 0);
        hydrogenCounts.set(atom.id, null);
        continue;
      }
      if (hasExplicitH && atom.explicitH !== 0) {
        failValency("EXPLICIT_H_MISMATCH", `Nitro nitrogen N⁺(${atom.id}) cannot carry hydrogen atoms.`);
        implicitHydrogens.set(atom.id, 0);
        hydrogenCounts.set(atom.id, 0);
        continue;
      }
      implicitHydrogens.set(atom.id, 0);
      hydrogenCounts.set(atom.id, 0);
      continue;
    }

    if (element === "O" && charge === -1) {
      const neighbourKey =
        incident.length === 1
          ? keyOf(keyOf(incident[0].from) === key ? incident[0].to : incident[0].from)
          : null;
      const neighbourAtom = neighbourKey !== null ? atomByKey.get(neighbourKey) : null;
      const isCanonicalNitroO =
        nitroAtomKeys.has(key) &&
        incident.length === 1 &&
        incident[0].order === 1 &&
        neighbourAtom?.element === "N" &&
        (neighbourAtom.charge ?? 0) === 1 &&
        nitroAtomKeys.has(neighbourKey);
      if (!isCanonicalNitroO) {
        failValency(
          "UNSUPPORTED_CHARGE",
          `Oxygen O⁻(${atom.id}) with charge −1 is only supported as the –O⁻ oxygen of a nitro group. Alkoxide and other ions are outside neutral scope.`
        );
        implicitHydrogens.set(atom.id, 0);
        hydrogenCounts.set(atom.id, 0);
        continue;
      }
      if (hasExplicitH && atom.explicitH !== 0) {
        failValency("EXPLICIT_H_MISMATCH", `Nitro O⁻(${atom.id}) cannot carry explicit hydrogens.`);
        implicitHydrogens.set(atom.id, 0);
        hydrogenCounts.set(atom.id, atom.explicitH);
        continue;
      }
      implicitHydrogens.set(atom.id, 0);
      hydrogenCounts.set(atom.id, 0);
      continue;
    }

    if (charge !== 0) {
      errors.push(
        issue(
          "UNSUPPORTED_CHARGE",
          `${label} has charge ${charge > 0 ? "+" : ""}${charge}. Non-zero charges are supported only in canonical nitro groups (N⁺ and O⁻); other charged species are outside scope.`,
          { atomIds: [atom.id], bondIds: incidentBondIds }
        )
      );
      invalidAtomIds.add(atom.id);
    }

    const maxValence = ELEMENT_VALENCES[element];
    const hasExplicitHNow = hasExplicitH && atom.explicitH !== null;
    const hValue = hasExplicitHNow ? atom.explicitH : maxValence - sum;

    if (sum > maxValence) {
      const valenceText = element === "C" ? "carbon's valency of 4" : `${element}'s valency of ${maxValence}`;
      failValency(
        "VALENCY_EXCEEDED",
        `${label} has a bond-order sum of ${sum}, which exceeds ${valenceText} by ${sum - maxValence}. Reduce a bond order or remove a connection.`,
        incidentBondIds
      );
      implicitHydrogens.set(atom.id, null);
      hydrogenCounts.set(atom.id, null);
    } else if (hasExplicitHNow && sum + atom.explicitH !== maxValence) {
      failValency(
        "EXPLICIT_H_MISMATCH",
        `${label} has bond-order sum ${sum} and ${atom.explicitH} explicit H (${sum + atom.explicitH} total, expected ${maxValence}). Adjust explicit H or leave it automatic.`,
        incidentBondIds
      );
      implicitHydrogens.set(atom.id, 0);
      hydrogenCounts.set(atom.id, atom.explicitH);
    } else {
      implicitHydrogens.set(atom.id, hasExplicitHNow ? 0 : Math.max(0, maxValence - sum));
      hydrogenCounts.set(atom.id, Math.max(0, hValue));
    }
  }

  // Unsupported chemical configurations:
  // 1) Triple bonds in rings (cycloalkynes are severely strained and outside scope).
  for (const bond of bonds) {
    if (
      bond &&
      bond.order === 3 &&
      atomByKey.has(keyOf(bond.from)) &&
      atomByKey.has(keyOf(bond.to)) &&
      keyOf(bond.from) !== keyOf(bond.to)
    ) {
      const ring = findBondRing(molecule, bond.id);
      if (ring) {
        errors.push(
          issue(
            "UNSUPPORTED_RING_TRIPLE_BOND",
            `Triple bond ${bond.id} sits inside a ${ring.ringSize}-membered ring. Cyclic triple bonds are outside the supported scope and create severe angle strain; use an acyclic triple bond instead.`,
            { atomIds: [...ring.atomIds], bondIds: [bond.id] }
          )
        );
        invalidBondIds.add(bond.id);
        for (const atomId of ring.atomIds) invalidAtomIds.add(atomId);
      }
    }
  }

  // 2) Three-membered all-carbon rings with C–C bond-order sum > 4 (cumulated π in 60° ring).
  for (const triangle of findBondOrderHeavyTriangles(molecule, atomByKey)) {
    if (triangle.allCarbon && triangle.bondOrderSum > 4) {
      errors.push(
        issue(
          "UNSUPPORTED_SMALL_RING_UNSATURATION",
          `Three-membered ring (${triangle.atomIds.map((id) => `C${id}`).join(", ")}) has combined ring bond order ${triangle.bondOrderSum} (> 4), which forces cumulated π bonds into an impossible geometry.`,
          { atomIds: triangle.atomIds, bondIds: triangle.bondIds }
        )
      );
      for (const id of triangle.atomIds) invalidAtomIds.add(id);
      for (const id of triangle.bondIds) invalidBondIds.add(id);
    }
  }

  const components = connectedComponents(molecule);
  const atomCount = atoms.length;
  const connected = components.length <= 1;
  const isEmpty = atomCount === 0;

  if (atomCount > 0 && components.length > 1) {
    warnings.push(
      issue(
        "DISCONNECTED_FRAGMENTS",
        `Structure contains ${components.length} disconnected fragments. A single compound must be one connected structure; connect the fragments to make one molecule.`,
        { atomIds: components.flat() }
      )
    );
  }

  const valid = errors.length === 0;
  const isComplete = valid && connected && !isEmpty;

  return {
    valid,
    isComplete,
    isEmpty,
    connected,
    atomCount,
    bondCount: bonds.length,
    components,
    errors,
    warnings,
    implicitHydrogens,
    hydrogenCounts,
    bondOrderSums,
    invalidAtomIds,
    invalidBondIds,
    scopeDescription: VALIDATION_SCOPE_DESCRIPTION,
  };
}

function findBondOrderHeavyTriangles(molecule, atomByKey) {
  const adjacency = new Map();
  for (const [key] of atomByKey) adjacency.set(key, new Map());

  for (const bond of molecule.bonds ?? []) {
    if (!bond || !SUPPORTED_BOND_ORDERS.includes(bond.order)) continue;
    const a = keyOf(bond.from);
    const b = keyOf(bond.to);
    if (a === b || !adjacency.has(a) || !adjacency.has(b)) continue;
    adjacency.get(a).set(b, { id: bond.to, order: bond.order, bondId: bond.id });
    adjacency.get(b).set(a, { id: bond.from, order: bond.order, bondId: bond.id });
  }

  const atoms = [...atomByKey.values()];
  const results = [];
  for (let i = 0; i < atoms.length; i += 1) {
    for (let j = i + 1; j < atoms.length; j += 1) {
      for (let k = j + 1; k < atoms.length; k += 1) {
        const aKey = keyOf(atoms[i].id);
        const bKey = keyOf(atoms[j].id);
        const cKey = keyOf(atoms[k].id);
        const ab = adjacency.get(aKey)?.get(bKey);
        const bc = adjacency.get(bKey)?.get(cKey);
        const ca = adjacency.get(cKey)?.get(aKey);
        if (ab && bc && ca) {
          results.push({
            atomIds: [atoms[i].id, atoms[j].id, atoms[k].id],
            bondIds: [ab.bondId, bc.bondId, ca.bondId],
            bondOrderSum: ab.order + bc.order + ca.order,
            allCarbon: [aKey, bKey, cKey].every((k) => atomByKey.get(k)?.element === "C"),
          });
        }
      }
    }
  }
  return results;
}

export function getImplicitHydrogenCount(molecule, atomId) {
  const validation = validateMolecule(molecule);
  const atom = molecule?.atoms?.find((item) => keyOf(item.id) === keyOf(atomId));
  if (!atom) return null;
  return validation.implicitHydrogens.get(atom.id) ?? null;
}

/**
 * Non-mutating pre-check used by the editor before committing a new bond.
 */
export function canAddBond(molecule, from, to, order) {
  let candidate;
  try {
    candidate = addBond(molecule, from, to, order);
  } catch (error) {
    if (error instanceof MoleculeError) {
      return {
        ok: false,
        errors: [{ code: error.code, message: error.message, atomIds: [], bondIds: [] }],
        message: error.message,
      };
    }
    throw error;
  }

  return summarizeCandidate(candidate, [from, to], [candidate.bonds[candidate.bonds.length - 1].id]);
}

export function canSetBondOrder(molecule, bondId, order) {
  let candidate;
  try {
    candidate = setBondOrder(molecule, bondId, order);
  } catch (error) {
    if (error instanceof MoleculeError) {
      return {
        ok: false,
        errors: [{ code: error.code, message: error.message, atomIds: [], bondIds: [] }],
        message: error.message,
      };
    }
    throw error;
  }

  const target = candidate.bonds.find((bond) => String(bond.id) === String(bondId));
  return summarizeCandidate(candidate, [target.from, target.to], [target.id]);
}

function summarizeCandidate(candidate, focusAtomIds, focusBondIds) {
  const validation = validateMolecule(candidate);
  if (validation.valid) {
    return { ok: true, errors: [], message: "", molecule: candidate, validation };
  }

  const relevant = validation.errors.filter((error) => {
    if (error.bondIds.some((id) => focusBondIds.includes(id))) return true;
    return error.atomIds.some((id) => focusAtomIds.includes(id));
  });
  const list = relevant.length > 0 ? relevant : validation.errors;
  const first = list[0];
  const extra = list.length > 1 ? ` (${list.length - 1} more issue${list.length > 2 ? "s" : ""}.)` : "";

  return {
    ok: false,
    errors: list,
    message: `${first.message}${extra}`,
    molecule: candidate,
    validation,
  };
}
