/**
 * Average molecular mass calculations.
 *
 * Documented atomic masses (IUPAC / CIAAW conventional abridged standard atomic
 * weights): C = 12.011 u, H = 1.008 u, N = 14.007 u, O = 15.999 u, F = 18.998 u,
 * Cl = 35.45 u, Br = 79.904 u, I = 126.90 u.
 * Unit: unified atomic mass unit (u, numerically equal to Da). Numerically the same
 * value in g/mol is the molar mass for one mole of molecules.
 *
 * This is AVERAGE molecular mass (using natural-abundance-weighted atomic masses),
 * NOT monoisotopic exact mass.
 *
 * Rounding policy: half-up to 2 decimal places for display; unrounded value kept.
 */

import { calculateMolecularFormula } from "./formula.js";

export const ATOMIC_MASSES = Object.freeze({
  C: 12.011,
  H: 1.008,
  N: 14.007,
  O: 15.999,
  F: 18.998,
  Cl: 35.45,
  Br: 79.904,
  I: 126.90,
});

// Integer textbook approximation masses (Cl approximated as 35.5 in many textbooks;
// integer nominal mass uses 35 for Cl-35 light isotope and is labelled approximate).
export const NOMINAL_MASSES = Object.freeze({
  C: 12,
  H: 1,
  N: 14,
  O: 16,
  F: 19,
  Cl: 35,
  Br: 80,
  I: 127,
});

export const MASS_DECIMAL_PLACES = 2;

export function roundMass(value, decimals = MASS_DECIMAL_PLACES) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function formatMass(value, decimals = MASS_DECIMAL_PLACES) {
  const rounded = roundMass(value, decimals);
  return rounded === null ? null : rounded.toFixed(decimals);
}

export function calculateMolecularMass(molecule) {
  const formulaInfo = calculateMolecularFormula(molecule);
  const hasCounts =
    formulaInfo.scope === "molecule" || formulaInfo.scope === "mixture";

  if (!hasCounts || formulaInfo.hydrogenCount === null) {
    return {
      mass: null,
      roundedMass: null,
      displayMass: null,
      nominalMass: null,
      unit: "u",
      scope: formulaInfo.scope,
      isSingleMolecule: false,
      note:
        formulaInfo.scope === "invalid"
          ? "Molecular mass is unavailable until valency or scope errors are fixed."
          : formulaInfo.scope === "mixture"
            ? "Multiple disconnected fragments: shown mass is the combined mass of all fragments, not one molecule."
            : "Add at least one atom to calculate molecular mass.",
    };
  }

  let exactFromWeights = 0;
  let nominalMass = 0;
  const usedElements = [];
  for (const [element, count] of Object.entries(formulaInfo.counts)) {
    if (count > 0) {
      if (!(element in ATOMIC_MASSES)) {
        return {
          mass: null,
          roundedMass: null,
          displayMass: null,
          nominalMass: null,
          unit: "u",
          scope: "invalid",
          isSingleMolecule: false,
          note: `Atomic mass for element ${element} is not in the documented mass table.`,
        };
      }
      exactFromWeights += count * ATOMIC_MASSES[element];
      nominalMass += count * NOMINAL_MASSES[element];
      usedElements.push(`${element} = ${ATOMIC_MASSES[element]} u`);
    }
  }

  const massBasis = usedElements.join(", ");

  return {
    mass: exactFromWeights,
    roundedMass: roundMass(exactFromWeights),
    displayMass: formatMass(exactFromWeights),
    nominalMass,
    unit: "u",
    scope: formulaInfo.scope,
    isSingleMolecule: formulaInfo.isSingleMolecule,
    note:
      formulaInfo.scope === "mixture"
        ? `Combined mass of all disconnected fragments (mixture, not one molecule). Uses ${massBasis}, rounded to 2 decimal places.`
        : `Average molecular mass using ${massBasis}, rounded to 2 decimal places. (Numerically equal to molar mass in g/mol.)`,
  };
}
