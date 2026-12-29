/**
 * Deterministic IUPAC nomenclature engine (Class 11 Carbony scope).
 *
 * Pipeline (all pure, DOM-free):
 *   validateMolecule → identifyFunctionalGroups → selectParentChain →
 *   selectNumbering (inside chain selection) → format prefixes/unsaturation/suffix
 *   → assemble canonical name → structured 10-part explanation + highlight sets.
 *
 * Naming conventions (applied identically in generator, parser, practice and docs):
 * - Canonical name is lowercase ASCII (`2-methylpropane`, `propan-2-ol`, `ethanoic acid`).
 *   `displayName` additionally capitalises the initial character for headings.
 * - Parent prefixes meth..dec (extensible table; undec/dodec/... also provided).
 * - Alkyl prefixes: methyl, ethyl, propyl (straight), propan-2-yl (written with
 *   parentheses, e.g. `3-(propan-2-yl)pentane`).
 * - Halo prefixes: fluoro, chloro, bromo, iodo; nitro prefix: nitro. Always prefixes.
 * - Multiplicative prefixes on simple substituents: di, tri, tetra, ..., deca
 *   (`mono` omitted). Complex substituents use bis, tris, tetrakis, ... in parentheses.
 * - Substituents ordered alphabetically by complete substituent name ignoring
 *   multiplicative prefixes and punctuation (`ethyl` before `methyl`; `bromo` before `chloro`).
 * - Locants separated by commas, hyphen between locants and their prefix
 *   (`2,3-dimethyl`); substituent units joined by hyphens and attached directly to
 *   the parent hydride stem without a space (`3-ethyl-2-methylpentane`).
 * - Multiple bonds:
 *     en unit = `en` / `dien` / `trien`...; yn unit = `yn` / `diyn`...
 *     Linking `a` inserted before a unit beginning with a consonant (`buta-1,3-diene`),
 *     not before `en`/`yn` (`but-1-en-3-yne`, `propyne`).
 *     Locants omitted for a single en/yn only when N ≤ 3 (`ethene`, `propene`, `ethyne`,
 *     `propyne`); always included for N ≥ 4 (`but-1-ene`, `but-2-yne`).
 * - Principal functional group suffixes (priority: COOH > CHO > ketone > OH):
 *     carboxylic acid → `-oic acid` (C1 in chain, locant omitted: `ethanoic acid`)
 *     aldehyde        → `-al`      (C1 in chain, locant omitted: `ethanal`)
 *     ketone          → `-one`     (locant omitted only for propanone, else `butan-2-one`)
 *     alcohol         → `-ol`      (locant omitted only for methanol/ethanol, else `propan-2-ol`)
 *   Parent `ane` loses final `e` before vowel suffixes (`ethan` + `ol` = `ethanol`).
 * - Explicitly outside naming scope (returned as `supported: false`, never guessed):
 *   rings / cyclic parents, disconnected mixtures, invalid valency, charged species
 *   outside canonical nitro, >1 suffix group (e.g. diols/diones/dioic acids), ethers,
 *   esters, amines, amides, branched/unsaturated side chains other than documented
 *   alkyl branches, chain lengths above 20.
 *
 * Pure module: no DOM or UI dependencies.
 */

import { getAtom } from "./molecule.js";
import { keyOf } from "./graph.js";
import { validateMolecule } from "./validation.js";
import { calculateMolecularFormula } from "./formula.js";
import { identifyFunctionalGroups, getFunctionalGroupDefinition } from "./functional-groups.js";
import { selectParentChain } from "./chain-selection.js";
import { compareAscii } from "./numbering.js";

export const PARENT_PREFIXES = Object.freeze([
  "", "meth", "eth", "prop", "but", "pent", "hex", "hept", "oct", "non", "dec",
  "undec", "dodec", "tridec", "tetradec", "pentadec", "hexadec", "heptadec", "octadec", "nonadec", "icos",
]);

export const SIMPLE_MULTIPLIERS = Object.freeze([
  "", "", "di", "tri", "tetra", "penta", "hexa", "hepta", "octa", "nona", "deca",
]);

export const COMPLEX_MULTIPLIERS = Object.freeze([
  "", "", "bis", "tris", "tetrakis", "pentakis", "hexakis", "heptakis", "octakis", "nonakis", "decakis",
]);

export const ALKYL_SUBSTITUENT_NAMES = Object.freeze(["methyl", "ethyl", "propyl", "propan-2-yl"]);

export const NAMING_SCOPE_NOTE =
  "Open-chain (acyclic) neutral structures with C=C/C≡C, alkyl (methyl, ethyl, propyl, propan-2-yl), halo (F, Cl, Br, I) and nitro prefixes, and one principal suffix group from alcohol (–ol), aldehyde (–al), ketone (–one), carboxylic acid (–oic acid). Rings, multiple suffix groups (e.g. diols), ethers/esters/amines, stereochemistry, and chains above C20 are outside naming scope.";

function unsupportedResult(code, reason, extra = {}) {
  return {
    supported: false,
    code,
    reason,
    name: null,
    iupacName: null,
    displayName: null,
    ...extra,
  };
}

function startsWithVowelOrY(text) {
  const ch = text[0]?.toLowerCase();
  return ch === "e" || ch === "y" || ch === "a" || ch === "o" || ch === "i" || ch === "u";
}

/**
 * Build the parent hydride / unsaturation / suffix core (without substituent prefixes).
 * Returns { core, suffixText, hydrideCore, unsatText, components, locantPolicyNotes }.
 */
export function buildParentCore({ length, enLocants, ynLocants, principalSuffixKind, suffixLocants, hasSubstituentPrefixes = false }) {
  const stem = PARENT_PREFIXES[length];
  if (!stem) {
    return { ok: false, code: "UNSUPPORTED_CHAIN_LENGTH", reason: `Parent chain length ${length} exceeds supported maximum (${PARENT_PREFIXES.length - 1}).` };
  }

  const enCount = enLocants.length;
  const ynCount = ynLocants.length;
  const components = [];
  const notes = [];

  const canOmitUnsat = !principalSuffixKind && !hasSubstituentPrefixes && length <= 3;
  const omitEn = enCount === 1 && ynCount === 0 && canOmitUnsat;
  const omitYn = ynCount === 1 && enCount === 0 && canOmitUnsat;
  if (omitEn) {
    notes.push("Single C=C in an unsubstituted 2- or 3-carbon parent hydrocarbon is unambiguous; locant omitted before -ene (ethene / propene).");
  } else if (enCount === 1 && length <= 3 && (principalSuffixKind || hasSubstituentPrefixes || ynCount > 0)) {
    notes.push("Locant retained on the -en infix because suffix/substituent or -yn locants follow and require explicit position.");
  }
  if (omitYn) {
    notes.push("Single C≡C in an unsubstituted 2- or 3-carbon parent hydrocarbon is unambiguous; locant omitted before -yne (ethyne / propyne).");
  }

  const enUnit = enCount === 0 ? null : (enCount === 1 ? "" : SIMPLE_MULTIPLIERS[enCount] ?? "") + "en";
  const ynUnit = ynCount === 0 ? null : (ynCount === 1 ? "" : SIMPLE_MULTIPLIERS[ynCount] ?? "") + "yn";

  if (enCount > 10 || ynCount > 10) {
    return { ok: false, code: "UNSUPPORTED_UNSATURATION_MULTIPLIER", reason: "More than 10 double or triple bonds on the parent chain is outside supported multiplicative prefixes." };
  }

  // Build raw infix sequence (without terminal -e of hydride endings).
  let infixCore = stem;
  const unsatParts = [];

  const appendInfix = (locantsArr, unit, omitLocants, label) => {
    const locStr = omitLocants || locantsArr.length === 0 ? "" : locantsArr.join(",");
    if (!startsWithVowelOrY(unit)) {
      infixCore += "a";
      unsatParts.push({ type: "linking-vowel", text: "a", reason: `Linking vowel 'a' inserted because '${unit}' begins with a consonant.` });
      components.push({ type: "linking-vowel", text: "a" });
    }
    if (locStr) {
      infixCore += `-${locStr}-${unit}`;
      unsatParts.push({ type: "unsaturation-unit", text: `-${locStr}-${unit}`, locants: [...locantsArr], unit });
      components.push({ type: "unsaturation-infix", text: `-${locStr}-${unit}`, locants: [...locantsArr], bondType: label });
    } else {
      infixCore += unit;
      unsatParts.push({ type: "unsaturation-unit", text: unit, locants: [], unit, locantsOmitted: true });
      components.push({ type: "unsaturation-infix", text: unit, locants: [], bondType: label, locantsOmitted: true });
    }
  };

  if (enUnit) appendInfix(enLocants, enUnit, omitEn, "C=C double bond");
  if (ynUnit) appendInfix(ynLocants, ynUnit, omitYn, "C≡C triple bond");

  // Principal characteristic group suffix.
  const suffixKindToMeta = {
    alcohol: { suffix: "ol", tail: "ol" },
    aldehyde: { suffix: "al", tail: "al" },
    ketone: { suffix: "one", tail: "one" },
    carboxylic_acid: { suffix: "oic acid", tail: "oic acid" },
  };

  if (!principalSuffixKind) {
    // Parent hydrocarbon: alkane or unsaturated parent ending in -e of ene/yne.
    let core;
    let hydrideCore;
    if (enCount === 0 && ynCount === 0) {
      core = `${stem}ane`;
      hydrideCore = core;
      components.push({ type: "parent-hydride", text: core, parentPrefix: stem, parentHydride: "ane", length });
    } else {
      core = `${infixCore}e`;
      hydrideCore = `${stem}ane`;
      components.push({ type: "parent-hydride", text: core, parentPrefix: stem, length, terminalEAdded: true });
      notes.push("Terminal '-e' of the hydrocarbon ending (-ene / -yne) is retained at the end of the name because no suffix functional group follows.");
    }
    return {
      ok: true,
      core,
      hydrideCore,
      suffixText: "",
      unsatText: unsatParts.map((p) => p.text).join(""),
      components,
      notes,
      suffixLocantString: "",
      suffixLocantOmitted: false,
    };
  }

  const meta = suffixKindToMeta[principalSuffixKind];
  if (!meta) {
    return { ok: false, code: "UNSUPPORTED_SUFFIX", reason: `Unknown principal suffix kind "${principalSuffixKind}".` };
  }

  // Decide locant omission per suffix kind.
  const singleSuffix = suffixLocants.length === 1;
  const loc = singleSuffix ? suffixLocants[0] : null;
  let omitSuffixLocant = false;

  if (principalSuffixKind === "carboxylic_acid" || principalSuffixKind === "aldehyde") {
    omitSuffixLocant = true;
    notes.push(
      principalSuffixKind === "carboxylic_acid"
        ? "Carboxyl carbon is by definition C1 at the end of the parent chain; locant 1 is omitted before '-oic acid'."
        : "Aldehyde carbon is C1 at the end of the parent chain; locant 1 is omitted before '-al'."
    );
  } else if (principalSuffixKind === "ketone" && singleSuffix && length === 3 && loc === 2) {
    omitSuffixLocant = true;
    notes.push("In a three-carbon ketone the carbonyl carbon can only occupy position 2 (unambiguous); locant omitted to give propanone.");
  } else if (principalSuffixKind === "alcohol" && singleSuffix && length <= 2) {
    omitSuffixLocant = true;
    notes.push(`In ${length === 1 ? "methanol" : "ethanol"} only one –OH position exists; locant omitted (IUPAC PIN style).`);
  }

  const locStr = omitSuffixLocant ? "" : locantsString(suffixLocants);
  let coreWithSuffix;
  if (enCount === 0 && ynCount === 0) {
    // Saturated: stem + "an" + suffix (ane loses terminal e).
    const base = `${stem}an`;
    coreWithSuffix = locStr ? `${base}-${locStr}-${meta.tail}` : `${base}${meta.tail}`;
  } else {
    // Unsaturated: infixCore already holds stem + en/yn units (no trailing e).
    coreWithSuffix = locStr ? `${infixCore}-${locStr}-${meta.tail}` : `${infixCore}${meta.tail}`;
  }

  const suffixText = locStr ? `-${locStr}-${meta.suffix}` : meta.suffix;
  components.push({
    type: "principal-suffix",
    text: suffixText,
    suffix: meta.suffix,
    locants: omitSuffixLocant ? [] : [...suffixLocants],
    locantOmitted: omitSuffixLocant,
    principalSuffixKind,
  });
  if (!omitSuffixLocant) {
    notes.push(`Locant ${locStr} is placed immediately before '-${meta.suffix}' with a hyphen (${meta.suffix === "oic acid" ? "not used for oic acid with locant omitted" : "locant-before-suffix convention"}).`);
  }

  return {
    ok: true,
    core: coreWithSuffix,
    hydrideCore: `${stem}ane`,
    suffixText,
    unsatText: unsatParts.map((p) => p.text).join(""),
    components,
    notes,
    suffixLocantString: locStr,
    suffixLocantOmitted: omitSuffixLocant,
  };
}

function locantsString(locants) {
  return [...locants].sort((a, b) => a - b).join(",");
}

export function formatSubstituentGroup(group) {
  const { baseName, locants, complex } = group;
  const count = locants.length;
  if (count < 1 || count > 10) {
    return { ok: false, reason: `Substituent '${baseName}' occurs ${count} times; supported count per substituent is 1–10.` };
  }
  const sortedLocants = [...locants].sort((a, b) => a - b);
  const locStr = locantsString(sortedLocants);

  let formattedName;
  let displayUnit;
  if (complex) {
    const mult = COMPLEX_MULTIPLIERS[count];
    formattedName = count === 1 ? `(${baseName})` : `${mult}(${baseName})`;
  } else {
    const mult = SIMPLE_MULTIPLIERS[count];
    formattedName = `${mult ?? ""}${baseName}`;
  }

  const unit = `${locStr}-${formattedName}`;
  return {
    ok: true,
    baseName,
    alphabeticalKey: group.alphabeticalKey,
    complex: Boolean(complex),
    count,
    locants: sortedLocants,
    locantsText: locStr,
    multiplicativePrefix: complex
      ? (count === 1 ? "" : COMPLEX_MULTIPLIERS[count])
      : SIMPLE_MULTIPLIERS[count],
    formattedSubstituent: formattedName,
    prefixUnit: unit,
  };
}

export function formatSubstituents(substituents) {
  // Group by complete substituent name (baseName).
  const byKey = new Map();
  for (const sub of substituents) {
    const k = sub.baseName;
    if (!byKey.has(k)) {
      byKey.set(k, {
        baseName: sub.baseName,
        alphabeticalKey: sub.alphabeticalKey,
        complex: Boolean(sub.complex),
        locants: [],
        atomIds: [],
        bondIds: [],
        kind: sub.kind,
      });
    }
    const entry = byKey.get(k);
    entry.locants.push(sub.locant);
    entry.atomIds.push(...sub.atomIds);
    for (const id of sub.bondIds ?? []) if (!entry.bondIds.includes(id)) entry.bondIds.push(id);
  }

  const groups = [...byKey.values()];
  for (const g of groups) {
    const formatted = formatSubstituentGroup(g);
    if (!formatted.ok) return { ok: false, code: "UNSUPPORTED_MULTIPLIER_COUNT", reason: formatted.reason };
    Object.assign(g, formatted);
  }

  groups.sort((a, b) =>
    compareAscii(a.alphabeticalKey, b.alphabeticalKey) ||
    a.locants[0] - b.locants[0]
  );

  const prefixBlock = groups.map((g) => g.prefixUnit).join("-");
  return { ok: true, groups, prefixBlock };
}

/**
 * Main entry point: generate the IUPAC name and structured §9 explanation.
 */
export function generateIupacName(molecule, options = {}) {
  const validation = validateMolecule(molecule);
  const formulaInfo = calculateMolecularFormula(molecule);

  // 1. Structure validation explanation item.
  const validationItem = {
    step: 1,
    title: "Structure validation",
    valid: validation.valid && validation.isComplete,
    isComplete: validation.isComplete,
    atomCount: validation.atomCount,
    bondCount: validation.bondCount,
    errors: validation.errors.map((e) => ({ code: e.code, message: e.message, atomIds: e.atomIds })),
    warnings: validation.warnings.map((w) => ({ code: w.code, message: w.message })),
    text: validation.isEmpty
      ? "The structure is empty (no atoms). Add carbon atoms to begin naming."
      : !validation.valid
        ? `Structure failed validation (${validation.errors.length} error${validation.errors.length === 1 ? "" : "s"}): ${validation.errors[0].message}`
        : !validation.connected
          ? `Structure contains ${validation.components.length} disconnected fragments. Naming applies to one connected molecule, not a mixture.`
          : `Structure is a single connected molecule with ${validation.atomCount} heavy atoms and ${validation.bondCount} heavy-atom bonds; all bond orders and formal charges satisfy documented valency rules. Formula: ${formulaInfo.prettyFormula ?? formulaInfo.formula}.`,
  };

  if (validation.isEmpty) {
    return unsupportedResult("EMPTY_STRUCTURE", validationItem.text, { validation, explanation: buildFailureExplanation([validationItem], validationItem.text) });
  }
  if (!validation.valid) {
    return unsupportedResult("INVALID_STRUCTURE", validationItem.text, { validation, explanation: buildFailureExplanation([validationItem], validationItem.text) });
  }
  if (!validation.isComplete) {
    return unsupportedResult("DISCONNECTED_STRUCTURE", validationItem.text, { validation, explanation: buildFailureExplanation([validationItem], validationItem.text) });
  }

  const fgInfo = identifyFunctionalGroups(molecule, validation);

  // Rings explicitly outside naming scope (never silently named as open chains).
  const rings = validation ? countRingInfo(molecule) : 0;
  if (rings > 0) {
    const reason = `Structure contains ${rings} independent ring(s). Cyclic/ring-parent nomenclature (cycloalkanes, cycloalkenes, substituted rings) is outside the supported naming scope; ring structures can still be built, drawn, validated, and analysed for formula, mass, and unsaturation in the Lab.`;
    validationItem.text += ` Note: ${reason}`;
    return unsupportedResult("UNSUPPORTED_RINGS", reason, { validation, explanation: buildFailureExplanation([validationItem], reason), highlights: emptyHighlights() });
  }

  if (fgInfo.unsupportedGroups.length > 0) {
    const reason = fgInfo.unsupportedGroups.map((g) => g.message).join(" ");
    return unsupportedResult("UNSUPPORTED_FUNCTIONAL_GROUP", reason, { validation, explanation: buildFailureExplanation([validationItem], reason), highlights: emptyHighlights() });
  }

  if (fgInfo.principalGroups.length > 1) {
    const clsName = fgInfo.principalGroupClass?.name ?? "principal";
    const reason = `Structure has ${fgInfo.principalGroups.length} ${clsName} groups (multiple suffix groups such as –diol, –dione, –dioic acid, –dial). Multiple principal suffix groups are outside the supported naming scope; only one suffix functional group is named at a time.`;
    return unsupportedResult("UNSUPPORTED_MULTIPLE_SUFFIX_GROUPS", reason, { validation, functionalGroups: fgInfo, explanation: buildFailureExplanation([validationItem], reason), highlights: emptyHighlights() });
  }

  // 2 & 3. Parent chain candidates and selection.
  const chainSelection = selectParentChain(molecule, { functionalInfo: fgInfo });
  const candidatesItem = {
    step: 2,
    title: "Parent chain candidates",
    candidateCount: chainSelection.candidateCount,
    candidates: chainSelection.candidates.map((c) => ({
      id: c.id,
      atomIds: [...c.atomIds],
      length: c.length,
      principalGroupCount: c.principalGroupCount,
      multipleBondCount: c.multipleBondCount,
      doubleBondCount: c.doubleBondCount,
      tripleBondCount: c.tripleBondCount,
      substituentCount: c.substituentCount,
      representable: c.supportedSubstituents,
    })),
    criteria: chainSelection.criteria,
    rejectedAlternatives: chainSelection.rejectedAlternatives,
    text: chainSelection.explanation,
  };

  const selected = chainSelection.selected;
  if (!selected) {
    const reason = "No carbon chain found in the structure.";
    return unsupportedResult("NO_PARENT_CHAIN", reason, { validation, explanation: buildFailureExplanation([validationItem, candidatesItem], reason) });
  }

  const selectedItem = {
    step: 3,
    title: "Selected parent chain",
    atomIds: [...selected.atomIds],
    bondIds: [...selected.chainBondIds],
    length: selected.length,
    parentPrefix: PARENT_PREFIXES[selected.length] ?? null,
    summaryLabel: selected.summaryLabel,
    text: `Selected parent chain contains ${selected.length} carbon atoms (${PARENT_PREFIXES[selected.length] ?? "?"}- parent prefix): C${selected.atomIds.join(" – C")}.`,
  };

  if (!selected.supportedSubstituents || selected.unsupportedReasons.length > 0) {
    const reason = selected.unsupportedReasons.map((r) => r.message).join(" ") || "Parent chain substituents are outside supported scope.";
    return unsupportedResult("UNSUPPORTED_SUBSTITUENT_SCOPE", reason, {
      validation,
      chainSelection,
      parentChain: selected,
      explanation: buildPartialExplanation([validationItem, candidatesItem, selectedItem], reason),
      highlights: buildHighlights(selected, fgInfo),
    });
  }

  if (!PARENT_PREFIXES[selected.length]) {
    const reason = `Parent chain has ${selected.length} carbons; supported parent chain lengths are 1 to ${PARENT_PREFIXES.length - 1}.`;
    return unsupportedResult("UNSUPPORTED_CHAIN_LENGTH", reason, { validation, chainSelection, explanation: buildFailureExplanation([validationItem, candidatesItem, selectedItem], reason) });
  }

  // 4 & 5. Numbering alternatives and selected direction.
  const num = selected.numbering;
  const numberingAlternativesItem = {
    step: 4,
    title: "Numbering alternatives",
    selectedDirection: num.selectedDirection,
    decisiveCriterionKey: num.decisiveCriterionKey,
    symmetryTieBroken: num.symmetryTieBroken,
    alternatives: num.alternatives.map((alt) => ({
      direction: alt.direction,
      orderedAtomIds: [...alt.orderedAtomIds],
      suffixLocants: [...alt.suffixLocants],
      enLocants: [...alt.enLocants],
      ynLocants: [...alt.ynLocants],
      multipleLocants: [...alt.multipleLocants],
      substituentLocants: [...alt.substituentLocants],
      firstCitedSubstituentKey: alt.firstCitedSubstituentKey,
      firstCitedSubstituentLocant: alt.firstCitedSubstituentLocant,
      prefixNumbering: alt.substituents.map((s) => `${s.locant}-${s.baseName}`),
    })),
    criteria: num.criteria,
    text: num.explanation,
  };

  const selectedNumberingItem = {
    step: 5,
    title: "Selected numbering direction",
    direction: num.selectedDirection,
    locants: num.numbering.map((n) => ({ atomId: n.atomId, locant: n.locant })),
    text: `Numbering runs ${num.orderedAtomIds.map((id) => `C${id}`).join(" → ")} with locants ${num.orderedAtomIds.map((_, i) => i + 1).join(", ")}.` +
      (num.decisiveCriterionKey
        ? ` Decided by criterion: ${num.criteria.find((c) => c.key === num.decisiveCriterionKey)?.label ?? num.decisiveCriterionKey}.`
        : " Both directions give identical locants (symmetrical numbering)."),
  };

  // 6. Substituents identified.
  const selectedSummary = selected.selectedDirectionSummary;
  const formattedSubs = formatSubstituents(selectedSummary.substituents);
  if (!formattedSubs.ok) {
    const reason = formattedSubs.reason;
    return unsupportedResult(formattedSubs.code, reason, { validation, chainSelection, explanation: buildFailureExplanation([validationItem, candidatesItem, selectedItem, numberingAlternativesItem, selectedNumberingItem], reason) });
  }

  const substituentsItem = {
    step: 6,
    title: "Substituents identified",
    substituents: selectedSummary.substituents.map((s) => ({
      name: s.baseName,
      locant: s.locant,
      atomIds: [...s.atomIds],
      kind: s.kind,
    })),
    groupedPrefixes: formattedSubs.groups.map((g) => ({
      baseName: g.baseName,
      multiplicativePrefix: g.multiplicativePrefix,
      locants: [...g.locants],
      prefixUnit: g.prefixUnit,
    })),
    prefixBlock: formattedSubs.prefixBlock,
    text: formattedSubs.groups.length === 0
      ? "No alkyl, halo, nitro, or lower-priority functional-group prefix substituents are attached to the parent chain."
      : `Identified ${selectedSummary.substituents.length} substituent occurrence(s) grouped into ${formattedSubs.groups.length} prefix unit(s), cited alphabetically (ignoring di/tri/bis multipliers): ${formattedSubs.groups
          .map((g) => `${g.locantsText}-${g.formattedSubstituent} (×${g.count})`)
          .join(", ")}. Prefix block: "${formattedSubs.prefixBlock}".`,
  };

  // 7. Multiple bonds identified.
  const multipleBondsItem = {
    step: 7,
    title: "Multiple bonds identified",
    doubleBondCount: selectedSummary.enCount,
    tripleBondCount: selectedSummary.ynCount,
    enLocants: [...selectedSummary.enLocants],
    ynLocants: [...selectedSummary.ynLocants],
    bonds: selectedSummary.multipleBondRecords.map((r) => ({ ...r, atomIds: [...r.atomIds] })),
    text:
      selectedSummary.enCount === 0 && selectedSummary.ynCount === 0
        ? "Parent chain contains only C–C single bonds (no C=C or C≡C unsaturation in the parent chain)."
        : `Parent chain contains ${selectedSummary.enCount} C=C double bond(s) at locant(s) [${selectedSummary.enLocants.join(", ") || "—"}] and ${selectedSummary.ynCount} C≡C triple bond(s) at locant(s) [${selectedSummary.ynLocants.join(", ") || "—"}].` +
          (fgInfo.doubleBonds.length > selectedSummary.enCount
            ? ` Note: ${fgInfo.doubleBonds.length - selectedSummary.enCount} additional C=C bond(s) lie outside the chosen parent chain (flagged unsupported if off-chain).`
            : ""),
  };

  // Also ensure no C=C / C≡C bond was left off the selected parent chain.
  if (fgInfo.doubleBonds.length !== selectedSummary.enCount || fgInfo.tripleBonds.length !== selectedSummary.ynCount) {
    const reason = `Structure has ${fgInfo.doubleBonds.length} C=C and ${fgInfo.tripleBonds.length} C≡C bond(s), but the selected parent chain contains only ${selectedSummary.enCount} and ${selectedSummary.ynCount}. Off-chain double/triple bonds require alkenyl/alkynyl or complex substituent naming outside supported scope.`;
    return unsupportedResult("OFF_CHAIN_UNSATURATION", reason, {
      validation,
      chainSelection,
      explanation: buildFailureExplanation([validationItem, candidatesItem, selectedItem, numberingAlternativesItem, selectedNumberingItem, substituentsItem, multipleBondsItem], reason),
    });
  }

  // 8. Principal functional group.
  const principalClass = fgInfo.principalGroupClass;
  const principalItem = {
    step: 8,
    title: "Principal functional group",
    hasSuffixGroup: Boolean(principalClass),
    groupId: principalClass?.id ?? null,
    name: principalClass?.name ?? "None (hydrocarbon or halo/nitro substituent only)",
    priority: principalClass?.priority ?? null,
    suffix: principalClass?.suffix ?? "",
    principalGroups: fgInfo.principalGroups.map((g) => ({
      carbonAtomId: g.carbonAtomId,
      locant: selectedSummary.suffixLocants[0] ?? null,
      atomIds: [...g.highlightAtomIds],
    })),
    presentClasses: fgInfo.presentClasses.map((g) => ({
      groupId: g.groupId,
      name: g.name,
      priority: g.priority,
      usedAs: g.groupId === fgInfo.principalGroupClassId ? "suffix" : "prefix",
    })),
    nitroCount: fgInfo.nitroGroups.length,
    text: principalClass
      ? `Highest-priority suffix functional group present: ${principalClass.name} (priority ${principalClass.priority}; suffix '-${principalClass.suffix}'). ${fgInfo.presentClasses.length > 1 ? `Lower-priority groups (${fgInfo.presentClasses.filter((g) => g.groupId !== principalClass.id).map((g) => `${g.name} → '${g.prefix}'`).join(", ")}) are cited as prefixes.` : "No lower-priority characteristic groups present."}`
      : fgInfo.nitroGroups.length > 0 || selectedSummary.substituents.some((s) => s.kind === "halo")
        ? "Halo and nitro groups are always cited as prefixes (fluoro/chloro/bromo/iodo/nitro) and never compete for the principal suffix; parent is a hydrocarbon."
        : "No characteristic functional group suffix applies; naming proceeds as a substituted parent hydrocarbon.",
  };

  // Build parent core + suffix.
  const suffixKind = principalClass ? principalClass.id : null;
  const parentCore = buildParentCore({
    length: selected.length,
    enLocants: selectedSummary.enLocants,
    ynLocants: selectedSummary.ynLocants,
    principalSuffixKind: suffixKind,
    suffixLocants: selectedSummary.suffixLocants,
    hasSubstituentPrefixes: formattedSubs.groups.length > 0,
  });
  if (!parentCore.ok) {
    return unsupportedResult(parentCore.code, parentCore.reason, { validation, explanation: buildFailureExplanation([validationItem, candidatesItem, selectedItem], parentCore.reason) });
  }

  const finalName = `${formattedSubs.prefixBlock}${parentCore.core}`;
  const displayName = finalName.charAt(0).toUpperCase() + finalName.slice(1);

  // 9. Name components.
  const nameComponents = [
    ...formattedSubs.groups.map((g) => ({
      type: "substituent-prefix",
      text: g.prefixUnit,
      detail: `${g.locantsText} locant(s) + ${g.multiplicativePrefix || "(no multiplier)"} + ${g.baseName}`,
      locants: [...g.locants],
      alphabeticalKey: g.alphabeticalKey,
      baseName: g.baseName,
      multiplicativePrefix: g.multiplicativePrefix,
    })),
    ...parentCore.components,
  ];

  const componentsItem = {
    step: 9,
    title: "Name components",
    components: nameComponents,
    parentCore: {
      stem: PARENT_PREFIXES[selected.length],
      unsatText: parentCore.unsatText,
      suffix: parentCore.suffixText,
      core: parentCore.core,
      suffixLocantOmitted: parentCore.suffixLocantOmitted,
    },
    notes: parentCore.notes,
    text:
      `Components in citation order: ` +
      (nameComponents.length
        ? nameComponents.map((c) => `[${c.type}: "${c.text}"]`).join(" + ")
        : "(none)") +
      `. Joined substituent prefix block "${formattedSubs.prefixBlock || "(none)"}" attaches directly to parent core "${parentCore.core}" without spaces. ` +
      parentCore.notes.join(" "),
  };

  // 10. Final assembled name.
  const finalItem = {
    step: 10,
    title: "Final assembled name",
    name: finalName,
    displayName,
    assemblyExpression: `${formattedSubs.prefixBlock ? `"${formattedSubs.prefixBlock}" + ` : ""}"${parentCore.core}" = "${finalName}"`,
    text: `Final IUPAC name (Carbony canonical convention): ${displayName} (canonical lowercase: ${finalName}).`,
  };

  const steps = [
    validationItem,
    candidatesItem,
    selectedItem,
    numberingAlternativesItem,
    selectedNumberingItem,
    substituentsItem,
    multipleBondsItem,
    principalItem,
    componentsItem,
    finalItem,
  ];

  const highlights = buildHighlights(selected, fgInfo, selectedSummary);

  return {
    supported: true,
    code: "OK",
    reason: null,
    name: finalName,
    iupacName: finalName,
    displayName,
    stem: PARENT_PREFIXES[selected.length],
    parentLength: selected.length,
    suffix: principalClass?.suffix ?? "",
    suffixKind,
    prefixBlock: formattedSubs.prefixBlock,
    parentChain: {
      atomIds: [...selected.atomIds],
      bondIds: [...selected.chainBondIds],
      length: selected.length,
    },
    numbering: num.numbering,
    substituents: selectedSummary.substituents.map((s) => ({
      name: s.baseName,
      locant: s.locant,
      atomIds: [...s.atomIds],
      kind: s.kind,
    })),
    substituentGroups: formattedSubs.groups,
    unsaturation: {
      enLocants: [...selectedSummary.enLocants],
      ynLocants: [...selectedSummary.ynLocants],
      enCount: selectedSummary.enCount,
      ynCount: selectedSummary.ynCount,
    },
    functionalGroups: {
      principalClassId: fgInfo.principalGroupClassId,
      principalName: principalClass?.name ?? null,
      groups: fgInfo.groups.map((g) => ({
        groupId: g.groupId,
        name: g.name,
        carbonAtomId: g.carbonAtomId,
        atomIds: [...g.atomIds],
        highlightAtomIds: [...g.highlightAtomIds],
      })),
      nitroGroups: fgInfo.nitroGroups.map((g) => ({ ...g, atomIds: [...g.atomIds] })),
    },
    highlights,
    explanation: {
      summary: `${displayName} — ${steps.length}-step explanation from real engine results.`,
      steps,
      // Named keys for convenient programmatic access and tests.
      structureValidation: validationItem,
      parentChainCandidates: candidatesItem,
      selectedParentChain: selectedItem,
      numberingAlternatives: numberingAlternativesItem,
      selectedNumbering: selectedNumberingItem,
      substituents: substituentsItem,
      multipleBonds: multipleBondsItem,
      principalFunctionalGroup: principalItem,
      nameComponents: componentsItem,
      finalName: finalItem,
    },
    // Flat aliases mirroring §9 items 1–10 for callers.
    validation,
    candidates: chainSelection.candidates,
    selectedChain: selected,
    chainSelection,
    numberingExplanation: num,
  };
}

function countRingInfo(molecule) {
  // Independent rings = E - V + components over heavy atoms.
  const atomIds = new Set((molecule?.atoms ?? []).map((a) => keyOf(a.id)));
  const bondKeys = new Set();
  for (const b of molecule?.bonds ?? []) {
    const a = keyOf(b.from);
    const z = keyOf(b.to);
    if (atomIds.has(a) && atomIds.has(z) && a !== z) bondKeys.add(b.id);
  }
  // Use graph.countRings via dynamic-free import pattern (already imported helpers):
  // compute directly from adjacency:
  const adj = new Map([...atomIds].map((k) => [k, []]));
  const seenBondIds = new Set();
  for (const b of molecule?.bonds ?? []) {
    const a = keyOf(b.from);
    const z = keyOf(b.to);
    if (!adj.has(a) || !adj.has(z) || a === z || seenBondIds.has(b.id)) continue;
    seenBondIds.add(b.id);
    adj.get(a).push(z);
    adj.get(z).push(a);
  }
  const visited = new Set();
  let comps = 0;
  for (const [k] of adj) {
    if (visited.has(k)) continue;
    comps += 1;
    const stack = [k];
    visited.add(k);
    while (stack.length) {
      const cur = stack.pop();
      for (const nb of adj.get(cur) ?? []) {
        if (!visited.has(nb)) {
          visited.add(nb);
          stack.push(nb);
        }
      }
    }
  }
  return Math.max(0, bondKeys.size - atomIds.size + comps);
}

function buildHighlights(selected, fgInfo, selectedSummary = null) {
  const summary = selectedSummary ?? selected?.selectedDirectionSummary ?? null;
  const chainAtomIds = selected ? [...selected.atomIds] : [];
  const chainBondIds = selected ? [...selected.chainBondIds] : [];
  const chainKeySet = new Set(chainAtomIds.map(keyOf));

  // Branch atoms: off-chain carbon atoms in simple branches + halo/nitro substituent atoms.
  const branchAtomIds = summary ? [...new Set([...summary.branchAtomIds, ...summary.substituentAtomIds])] : [];
  const branchBondIds = summary ? [...new Set([...summary.branchBondIds, ...summary.substituentBondIds])] : [];

  // Functional group highlight atoms & bonds (suffix and prefix groups + nitro).
  const fgAtomSet = new Set();
  const fgBondSet = new Set();
  for (const g of fgInfo.groups) {
    for (const id of g.highlightAtomIds) fgAtomSet.add(id);
    for (const id of g.bondIds) fgBondSet.add(id);
  }
  for (const g of fgInfo.nitroGroups) {
    for (const id of g.atomIds) fgAtomSet.add(id);
    for (const id of g.bondIds) fgBondSet.add(id);
  }

  // Multiple bonds on parent chain (C=C and C≡C).
  const multipleBondIds = summary
    ? [...new Set([...summary.doubleBondIdsOnChain, ...summary.tripleBondIdsOnChain])]
    : [];
  const multipleAtomIds = summary
    ? [...new Set(summary.multipleBondRecords.flatMap((r) => r.atomIds))]
    : [];

  return {
    parentChain: { atomIds: chainAtomIds, bondIds: chainBondIds },
    branches: { atomIds: branchAtomIds, bondIds: branchBondIds },
    functionalGroups: {
      atomIds: [...fgAtomSet].filter((id) => !chainKeySet.has(keyOf(id)) || fgAtomSet.has(id)),
      bondIds: [...fgBondSet],
      carbonAtomIds: fgInfo.groups.map((g) => g.carbonAtomId),
    },
    multipleBonds: { atomIds: multipleAtomIds, bondIds: multipleBondIds },
    numbering: selected
      ? selected.numbering.numbering.map((n) => ({ atomId: n.atomId, locant: n.locant }))
      : [],
  };
}

function emptyHighlights() {
  return {
    parentChain: { atomIds: [], bondIds: [] },
    branches: { atomIds: [], bondIds: [] },
    functionalGroups: { atomIds: [], bondIds: [], carbonAtomIds: [] },
    multipleBonds: { atomIds: [], bondIds: [] },
    numbering: [],
  };
}

function buildFailureExplanation(validationSteps, reason) {
  const steps = [...validationSteps];
  const nextStep = (steps[steps.length - 1]?.step ?? 0) + 1;
  steps.push({
    step: nextStep,
    title: "Naming outcome",
    supported: false,
    text: `IUPAC name not generated (outside supported scope or invalid structure): ${reason}`,
  });
  return {
    summary: `Name unavailable: ${reason}`,
    supported: false,
    reason,
    steps,
  };
}

function buildPartialExplanation(availableSteps, reason) {
  return buildFailureExplanation(availableSteps, reason);
}

export function explainNameGeneration(molecule) {
  const result = generateIupacName(molecule);
  return result.explanation;
}
