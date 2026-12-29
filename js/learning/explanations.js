/**
 * Explanation helpers derived from real engine results — never hard-coded per molecule.
 * Covers valency, implicit hydrogens, formula construction, and unsaturation for all
 * supported elements (C, O, N in nitro, and F/Cl/Br/I).
 */

import { getIncidentBonds } from "../chemistry/molecule.js";
import { validateMolecule, atomDisplayLabel } from "../chemistry/validation.js";
import { calculateMolecularFormula, analyzeUnsaturation } from "../chemistry/formula.js";

function pluralize(count, singular, plural = `${singular}s`) {
  return count === 1 ? `1 ${singular}` : `${count} ${plural}`;
}

export function describeBondOrderCounts(orders) {
  const singles = orders.filter((order) => order === 1).length;
  const doubles = orders.filter((order) => order === 2).length;
  const triples = orders.filter((order) => order === 3).length;
  const parts = [];
  if (singles > 0) parts.push(pluralize(singles, "single bond"));
  if (doubles > 0) parts.push(pluralize(doubles, "double bond"));
  if (triples > 0) parts.push(pluralize(triples, "triple bond"));
  return parts.length > 0 ? parts.join(", ") : "no heavy-atom bonds";
}

export function explainImplicitHydrogens(molecule) {
  const validation = validateMolecule(molecule);
  const items = [];

  for (const atom of molecule?.atoms ?? []) {
    if (!validation.bondOrderSums.has(atom.id)) continue;
    const bonds = getIncidentBonds(molecule, atom.id).filter((bond) =>
      [1, 2, 3].includes(bond.order)
    );
    const sum = validation.bondOrderSums.get(atom.id);
    const breakdown = describeBondOrderCounts(bonds.map((bond) => bond.order));
    const hasExplicit = atom.explicitH !== undefined && atom.explicitH !== null;
    const implicit = validation.implicitHydrogens.get(atom.id);
    const totalH = validation.hydrogenCounts.get(atom.id);
    const label = atomDisplayLabel(atom);
    const maxV = atom.element === "C" ? 4 : atom.element === "O" ? 2 : (atom.charge ?? 0) !== 0 ? 0 : 1;

    let text;
    if ((atom.element === "N" || (atom.element === "O" && (atom.charge ?? 0) === -1)) && totalH === 0) {
      text = `${label} is part of a canonical nitro group (${breakdown}); formal charge is carried explicitly, so attached H = 0.`;
    } else if (totalH === null) {
      text = `${label} has ${breakdown} (bond-order sum ${sum}), which exceeds valence ${maxV}. No valid implicit hydrogen count exists.`;
    } else if (hasExplicit) {
      text = `${label} has ${breakdown} (sum ${sum}) and explicit H = ${atom.explicitH}, giving ${totalH} H total.`;
    } else {
      text = `${label} has ${breakdown} (bond-order sum ${sum}) → implicit H = ${maxV} − ${sum} = ${implicit}.`;
    }

    items.push({
      atomId: atom.id,
      element: atom.element,
      bondOrderSum: sum,
      implicitHydrogens: implicit,
      totalHydrogens: totalH,
      hasExplicitHydrogens: hasExplicit,
      text,
    });
  }

  return items;
}

export function explainFormula(molecule) {
  const info = calculateMolecularFormula(molecule);
  if (info.scope === "empty") {
    return "The canvas is empty. Add at least one atom to build a molecule.";
  }
  if (info.scope === "invalid") {
    return "Formula is withheld because the structure has valency or scope errors. Fix the highlighted atoms and bonds first.";
  }

  const c = info.carbonCount;
  const h = info.hydrogenCount;
  const heteroParts = info.parts.filter((part) => part.element !== "C" && part.element !== "H");
  const heteroText = heteroParts.length
    ? ` Heteroatoms counted explicitly: ${heteroParts.map((part) => `${part.count} ${part.element}`).join(", ")}.`
    : "";
  const steps = [
    `Count carbons: ${c} → ${c === 1 ? "C (subscript 1 omitted)" : `C${c}`}.`,
    `Add implicit hydrogens on all atoms: total H = ${h} → ${h === 1 ? "H" : `H${h}`} (subscript 1 omitted when H > 0).`,
    `Apply Hill notation: write C first, then H, then remaining elements alphabetically.${heteroText}`,
  ];

  if (info.scope === "mixture") {
    return `These are ${info.fragmentCount} disconnected fragments, not one molecule. Combined composition: ${c} carbon atoms and ${h} hydrogen atoms total (${info.formula}). Connect them to obtain a single molecular formula.`;
  }

  return `${info.prettyFormula ?? info.formula} (C${c}, H${h}${heteroParts.map((p) => `, ${p.element}${p.count}`).join("")}). ` + steps.join(" ");
}

export function buildLabSummary(molecule) {
  const validation = validateMolecule(molecule);
  const formula = calculateMolecularFormula(molecule);
  const unsaturation = analyzeUnsaturation(molecule);
  return {
    validation,
    formula,
    unsaturation,
    hydrogenExplanations: explainImplicitHydrogens(molecule),
    formulaExplanation: explainFormula(molecule),
    unsaturationExplanation: unsaturation.explanation,
  };
}
