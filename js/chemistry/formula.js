/**
 * Molecular formula, bond counts, ring counts, and saturation calculations.
 * Independent of UI and DOM. Uses implicit hydrogens from validation.js.
 */

import { keyOf, countRings } from "./graph.js";
import { validateMolecule } from "./validation.js";

const HALOGEN_SYMBOLS = Object.freeze(["F", "Cl", "Br", "I"]);

const SUBSCRIPT_DIGITS = Object.freeze({
  "0": "₀",
  "1": "₁",
  "2": "₂",
  "3": "₃",
  "4": "₄",
  "5": "₅",
  "6": "₆",
  "7": "₇",
  "8": "₈",
  "9": "₉",
});

/**
 * Hill system ordering: C first, then H, then remaining elements alphabetically.
 */
export function hillCompare(a, b) {
  const rank = (symbol) => (symbol === "C" ? 0 : symbol === "H" ? 1 : 2);
  const rankDiff = rank(a) - rank(b);
  if (rankDiff !== 0) return rankDiff;
  return a < b ? -1 : a > b ? 1 : 0;
}

export function countsToFormulaParts(counts) {
  if (!counts) return [];
  return Object.keys(counts)
    .filter((symbol) => Number.isFinite(counts[symbol]) && counts[symbol] > 0)
    .sort(hillCompare)
    .map((element) => ({ element, count: counts[element] }));
}

export function partsToFormulaString(parts) {
  return parts.map((part) => `${part.element}${part.count === 1 ? "" : part.count}`).join("");
}

export function partsToPrettyFormula(parts) {
  return parts
    .map(
      (part) =>
        `${part.element}${
          part.count === 1
            ? ""
            : String(part.count)
                .split("")
                .map((digit) => SUBSCRIPT_DIGITS[digit] ?? digit)
                .join("")
        }`
    )
    .join("");
}

export function calculateMolecularFormula(molecule) {
  const validation = validateMolecule(molecule);
  const atoms = molecule?.atoms ?? [];
  const bonds = molecule?.bonds ?? [];

  const elementCounts = {};
  for (const atom of atoms) {
    elementCounts[atom.element] = (elementCounts[atom.element] ?? 0) + 1;
  }

  const carbonCount = elementCounts.C ?? 0;
  let scope = "molecule";
  if (atoms.length === 0) scope = "empty";
  else if (validation.errors.length > 0) scope = "invalid";
  else if (!validation.connected) scope = "mixture";

  const canCountHydrogens = scope === "molecule" || scope === "mixture";
  let hydrogenCount = null;
  if (canCountHydrogens) {
    hydrogenCount = 0;
    for (const atom of atoms) {
      const h = validation.hydrogenCounts.get(atom.id);
      if (typeof h !== "number") {
        hydrogenCount = null;
        break;
      }
      hydrogenCount += h;
    }
  }

  const counts = { ...elementCounts };
  if (hydrogenCount !== null) counts.H = hydrogenCount;
  else delete counts.H;

  const hasCompleteCounts = canCountHydrogens && hydrogenCount !== null;
  const parts = hasCompleteCounts ? countsToFormulaParts(counts) : [];

  const fragments = [];
  if (scope === "mixture") {
    const atomIdsInComponent = (component) => {
      const set = new Set(component.map(keyOf));
      return {
        atomSet: set,
        subMolecule: {
          atoms: atoms.filter((atom) => set.has(keyOf(atom.id))),
          bonds: bonds.filter(
            (bond) => set.has(keyOf(bond.from)) && set.has(keyOf(bond.to))
          ),
        },
      };
    };

    for (const component of validation.components) {
      const { subMolecule } = atomIdsInComponent(component);
      const summary = calculateMolecularFormula(subMolecule);
      fragments.push({
        atomIds: component,
        carbonCount: summary.carbonCount,
        hydrogenCount: summary.hydrogenCount,
        formula: summary.formula,
        prettyFormula: summary.prettyFormula,
        parts: summary.parts,
      });
    }
  }

  return {
    scope,
    isSingleMolecule: scope === "molecule",
    isEmpty: scope === "empty",
    fragmentCount: validation.components.length,
    carbonCount,
    hydrogenCount,
    counts,
    parts,
    formula: parts.length > 0 ? partsToFormulaString(parts) : null,
    prettyFormula: parts.length > 0 ? partsToPrettyFormula(parts) : null,
    fragments,
    validation,
  };
}

export function countBonds(molecule) {
  const bonds = molecule?.bonds ?? [];
  const result = {
    total: bonds.length,
    single: 0,
    double: 0,
    triple: 0,
    other: 0,
    rings: countRings(molecule ?? { atoms: [], bonds: [] }),
  };

  for (const bond of bonds) {
    if (bond.order === 1) result.single += 1;
    else if (bond.order === 2) result.double += 1;
    else if (bond.order === 3) result.triple += 1;
    else result.other += 1;
  }

  return result;
}

/**
 * Saturation status and degree of unsaturation (IHD / DoU).
 * General acyclic-ring/pi formula for neutral closed-shell C/H/N/O/halogen compounds:
 *   DoU = C − (H + X)/2 + N/2 + 1   (X = F + Cl + Br + I; divalent O ignored)
 * which equals (independent rings) + (double bonds) + 2 × (triple bonds) — including
 * N=O π bonds in nitro groups. For pure hydrocarbons X = N = 0 → C − H/2 + 1.
 */
export function analyzeUnsaturation(molecule) {
  const bondInfo = countBonds(molecule);
  const formulaInfo = calculateMolecularFormula(molecule);
  const piBondCount = bondInfo.double + bondInfo.triple * 2;
  const ringCount = bondInfo.rings;

  let status = "saturated-acyclic";
  let label = "";
  let explanation = "";
  let degreeOfUnsaturation = null;

  if (formulaInfo.scope === "empty") {
    status = "empty";
    label = "Empty workspace";
    explanation = "Add carbon atoms to inspect saturation and unsaturation.";
  } else if (formulaInfo.scope === "invalid") {
    status = "invalid";
    label = "Unavailable until validation errors are fixed";
    explanation =
      "Saturation analysis requires a chemically valid carbon valence structure (see validation messages).";
  } else if (formulaInfo.scope === "mixture") {
    status = "mixture";
    label = `Disconnected mixture (${formulaInfo.fragmentCount} fragments)`;
    explanation =
      "Degree of unsaturation applies to a single connected molecule. Connect the fragments or inspect each fragment's formula.";
  } else {
    degreeOfUnsaturation = ringCount + bondInfo.double + 2 * bondInfo.triple;
    const c = formulaInfo.carbonCount;
    const h = formulaInfo.hydrogenCount;
    const x = HALOGEN_SYMBOLS.reduce((sum, symbol) => sum + (formulaInfo.counts[symbol] ?? 0), 0);
    const n = formulaInfo.counts.N ?? 0;
    const byFormula = c - (h + x) / 2 + n / 2 + 1;
    // Both computations must agree for every valid connected neutral supported structure.
    if (Math.abs(byFormula - degreeOfUnsaturation) > 1e-9) {
      throw new Error(
        `Internal unsaturation consistency error: formula DoU ${byFormula} != ring/pi DoU ${degreeOfUnsaturation}`
      );
    }

    const hasHetero = Object.keys(formulaInfo.counts).some((symbol) => symbol !== "C" && symbol !== "H" && formulaInfo.counts[symbol] > 0);
    const formulaEquation = n > 0 || x > 0
      ? `C − (H + X)/2 + N/2 + 1 = ${c} − (${h} + ${x})/2 + ${n}/2 + 1 = ${degreeOfUnsaturation}`
      : `C − H/2 + 1 = ${c} − ${h}/2 + 1 = ${degreeOfUnsaturation}`;

    if (bondInfo.double === 0 && bondInfo.triple === 0) {
      if (ringCount === 0) {
        status = "saturated-acyclic";
        label = hasHetero ? "Saturated acyclic compound (no C=C or C≡C)" : "Saturated acyclic hydrocarbon (alkane)";
        explanation = hasHetero
          ? `No double or triple bonds and no rings (DoU = 0). Heteroatoms (${formulaInfo.formula}) satisfy their own valences; single bonds to O or halogens replace C–H hydrogens without adding rings or π bonds.`
          : `Only C–C single bonds and no rings. Each carbon is tetravalent with implicit hydrogens, matching the acyclic alkane formula CₙH₂ₙ₊₂ (n = ${c} → C${c}H${2 * c + 2}).`;
      } else {
        status = "saturated-cyclic";
        label = hasHetero ? "Saturated ring system (only single bonds)" : "Saturated ring system (only single bonds)";
        explanation = `All bonds are single, but the structure has ${ringCount} independent ring${ringCount === 1 ? "" : "s"}. Each ring contributes 1 to degree of unsaturation (DoU = ${degreeOfUnsaturation}).`;
      }
    } else {
      status = "unsaturated";
      label = hasHetero ? "Contains π bond(s) or unsaturation" : "Unsaturated hydrocarbon (contains π bonds)";
      const parts = [];
      if (bondInfo.double > 0) parts.push(`${bondInfo.double} double bond${bondInfo.double === 1 ? "" : "s"}`);
      if (bondInfo.triple > 0) parts.push(`${bondInfo.triple} triple bond${bondInfo.triple === 1 ? "" : "s"}`);
      if (ringCount > 0) parts.push(`${ringCount} ring${ringCount === 1 ? "" : "s"}`);
      explanation = `Structure contains ${parts.join(", ")} (counting C=O and N=O π bonds in total bond statistics). Degree of unsaturation: ${formulaEquation} (also = rings ${ringCount} + double bonds ${bondInfo.double} + 2 × triple bonds ${bondInfo.triple}).`;
    }
  }

  return {
    status,
    label,
    explanation,
    hasMultipleBonds: bondInfo.double > 0 || bondInfo.triple > 0,
    doubleBonds: bondInfo.double,
    tripleBonds: bondInfo.triple,
    piBondCount,
    ringCount,
    degreeOfUnsaturation,
    isSaturated: status === "saturated-acyclic" || status === "saturated-cyclic",
  };
}
