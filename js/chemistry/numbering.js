/**
 * Chain-direction analysis and IUPAC numbering with full explainability.
 *
 * Numbering priority (Carbony Class 11 / NCERT convention, documented in README):
 *   1. Lowest locants for principal characteristic suffix group(s) (–oic acid, –al, –one, –ol).
 *   2. Lowest locants for multiple bonds as a combined set (C=C and C≡C locants together).
 *   3. Tie between en and yne: lowest locant to the double bond (–ene cited before –yne).
 *   4. Lowest locants for all substituent prefixes together (alkyl, halo, nitro, and
 *      lower-priority functional groups cited as prefixes such as hydroxy / oxo / formyl).
 *   5. Lowest locant for the substituent cited first alphabetically.
 *   6. Symmetry tie: both directions produce identical chemical names; deterministic
 *      atom-ID order selected for stable internal IDs (never affects the name).
 *
 * Locant sets are sorted in ascending numerical order and compared at the FIRST POINT
 * OF DIFFERENCE (never summed). Pure module: no DOM/UI.
 */

import { getAtom, getNeighbors } from "./molecule.js";
import { keyOf } from "./graph.js";
import { identifyFunctionalGroups, HALOGEN_PREFIXES } from "./functional-groups.js";

export function compareAscii(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sortNumeric(values) {
  return [...values].sort((a, b) => a - b);
}

/**
 * Compare two locant lists (ascending numerical order) by first point of difference.
 * Negative → a is lower/preferred; positive → b is lower/preferred; 0 → tie.
 */
export function compareLocantSets(a, b) {
  const sa = sortNumeric(a);
  const sb = sortNumeric(b);
  const len = Math.min(sa.length, sb.length);
  for (let i = 0; i < len; i += 1) {
    if (sa[i] !== sb[i]) return sa[i] - sb[i];
  }
  return sa.length - sb.length;
}

export function compareStringArrays(a, b) {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    const cmp = compareAscii(String(a[i]), String(b[i]));
    if (cmp !== 0) return cmp;
  }
  return a.length - b.length;
}

export function substituentAlphabeticalKey(baseName) {
  return String(baseName).toLowerCase().replace(/[^a-z]/g, "");
}

/**
 * Compute full structural analysis for ONE fixed orientation of a carbon chain.
 * `orderedAtomIds`[0] is chain position 1.
 */
export function analyzeChainDirection(molecule, orderedAtomIds, functionalInfo = null) {
  const chain = [...orderedAtomIds];
  const fgInfo = functionalInfo ?? identifyFunctionalGroups(molecule);
  const N = chain.length;
  const chainIndexByKey = new Map(chain.map((id, idx) => [keyOf(id), idx]));
  const chainKeySet = new Set(chainIndexByKey.keys());
  const locantByKey = new Map(chain.map((id, idx) => [keyOf(id), idx + 1]));
  const atomByKey = new Map((molecule?.atoms ?? []).map((atom) => [keyOf(atom.id), atom]));
  const unsupportedReasons = [];

  // Functional groups on chain carbons vs off-chain carbons.
  const groupsOnChain = [];
  const groupsOffChain = [];
  for (const group of fgInfo.groups) {
    if (chainKeySet.has(keyOf(group.carbonAtomId))) groupsOnChain.push(group);
    else groupsOffChain.push(group);
  }

  // Unsaturation: C=C and C≡C bonds with BOTH endpoints adjacent on this chain path.
  const enLocants = [];
  const ynLocants = [];
  const doubleBondIdsOnChain = [];
  const tripleBondIdsOnChain = [];
  const multipleBondRecords = [];

  for (const bond of molecule?.bonds ?? []) {
    const fromIdx = chainIndexByKey.get(keyOf(bond.from));
    const toIdx = chainIndexByKey.get(keyOf(bond.to));
    if (fromIdx === undefined || toIdx === undefined) continue;
    const a = atomByKey.get(keyOf(bond.from));
    const b = atomByKey.get(keyOf(bond.to));
    if (a?.element !== "C" || b?.element !== "C") continue;
    if (Math.abs(fromIdx - toIdx) !== 1) {
      // Ring chord or non-path adjacency: cannot be an acyclic chain bond.
      unsupportedReasons.push({
        code: "CHAIN_NON_ADJACENT_BOND",
        message: `Bond ${bond.id} connects non-consecutive chain atoms in a ring closure; cyclic parent naming is outside supported scope.`,
        atomIds: [bond.from, bond.to],
      });
      continue;
    }
    const locant = Math.min(fromIdx, toIdx) + 1;
    if (bond.order === 2) {
      enLocants.push(locant);
      doubleBondIdsOnChain.push(bond.id);
      multipleBondRecords.push({ type: "double", locant, bondId: bond.id, atomIds: [bond.from, bond.to] });
    } else if (bond.order === 3) {
      ynLocants.push(locant);
      tripleBondIdsOnChain.push(bond.id);
      multipleBondRecords.push({ type: "triple", locant, bondId: bond.id, atomIds: [bond.from, bond.to] });
    }
  }

  enLocants.sort((a, b) => a - b);
  ynLocants.sort((a, b) => a - b);
  multipleBondRecords.sort((a, b) => a.locant - b.locant || a.type.localeCompare(b.type));
  const multipleLocants = sortNumeric([...enLocants, ...ynLocants]);

  // Determine principal class suffixes and lower-priority FG prefixes.
  const principalClassId = fgInfo.principalGroupClassId;
  const suffixLocants = [];
  const suffixGroups = [];
  const substituents = [];
  const functionalGroupAtomIds = new Set();
  const functionalGroupBondIds = new Set();
  const functionalOxygenKeys = new Set();
  const nitroByCarbonKey = new Map();

  for (const nitro of fgInfo.nitroGroups) {
    functionalOxygenKeys.add(keyOf(nitro.oxygenAtomIds[0]));
    functionalOxygenKeys.add(keyOf(nitro.oxygenAtomIds[1]));
    const cKey = keyOf(nitro.carbonAtomId);
    if (!nitroByCarbonKey.has(cKey)) nitroByCarbonKey.set(cKey, []);
    nitroByCarbonKey.get(cKey).push(nitro);
  }

  for (const group of fgInfo.groups) {
    for (const oid of group.oxygenAtomIds ?? []) functionalOxygenKeys.add(keyOf(oid));
  }

  for (const group of groupsOnChain) {
    const locant = locantByKey.get(keyOf(group.carbonAtomId));
    for (const id of group.highlightAtomIds) functionalGroupAtomIds.add(id);
    for (const id of group.bondIds) functionalGroupBondIds.add(id);

    if (group.groupId === principalClassId) {
      suffixLocants.push(locant);
      suffixGroups.push({ ...group, locant });
    } else {
      substituents.push({
        baseName: group.prefix,
        locant,
        atomIds: group.highlightAtomIds,
        bondIds: group.bondIds,
        kind: "fg-prefix",
        complex: false,
        alphabeticalKey: substituentAlphabeticalKey(group.prefix),
        sourceGroupId: group.groupId,
      });
    }
  }

  for (const group of groupsOffChain) {
    for (const id of group.highlightAtomIds) functionalGroupAtomIds.add(id);
    for (const id of group.bondIds) functionalGroupBondIds.add(id);
  }

  // Off-chain neighbours of each chain atom: halo, nitro, alkyl branches, or unsupported groups.
  const branchAtomIds = new Set();
  const branchBondIds = new Set();
  const substituentAtomIds = new Set();
  const substituentBondIds = new Set();
  const visitedOffChainRoots = new Set();

  for (const chainAtomId of chain) {
    const chainKey = keyOf(chainAtomId);
    const locant = locantByKey.get(chainKey);
    const neighbours = getNeighbors(molecule, chainAtomId);

    for (const nb of neighbours) {
      const otherKey = keyOf(nb.atomId);
      if (chainKeySet.has(otherKey) || !nb.atom) continue;
      if (functionalOxygenKeys.has(otherKey)) continue; // carbonyl/OH/nitro O handled above

      // Halogen substituent directly on chain.
      if (HALOGEN_PREFIXES[nb.atom.element]) {
        const prefix = HALOGEN_PREFIXES[nb.atom.element];
        substituents.push({
          baseName: prefix,
          locant,
          atomIds: [nb.atomId],
          bondIds: [nb.bondId],
          kind: "halo",
          complex: false,
          alphabeticalKey: substituentAlphabeticalKey(prefix),
        });
        substituentAtomIds.add(nb.atomId);
        substituentBondIds.add(nb.bondId);
        continue;
      }

      // Nitro nitrogen attached directly to chain.
      if (nb.atom.element === "N" && (nb.atom.charge ?? 0) === 1) {
        const nitros = (nitroByCarbonKey.get(chainKey) ?? []).filter(
          (nitro) => keyOf(nitro.nitrogenAtomId) === otherKey
        );
        if (nitros.length === 1) {
          const nitro = nitros[0];
          substituents.push({
            baseName: "nitro",
            locant,
            atomIds: [...nitro.highlightAtomIds],
            bondIds: [...nitro.bondIds],
            kind: "nitro",
            complex: false,
            alphabeticalKey: "nitro",
          });
          for (const id of nitro.highlightAtomIds) substituentAtomIds.add(id);
          for (const id of nitro.bondIds) substituentBondIds.add(id);
          for (const id of nitro.bondIds) functionalGroupBondIds.add(id);
          continue;
        }
        unsupportedReasons.push({
          code: "UNSUPPORTED_NITRO_ATTACHMENT",
          message: `Nitrogen atom N${nb.atomId} attached to chain carbon C${chainAtomId} is not a canonical –NO₂ group.`,
          atomIds: [chainAtomId, nb.atomId],
        });
        continue;
      }

      // Pure alkyl side-chain branch (C atoms only, all single bonds).
      if (nb.atom.element === "C") {
        if (visitedOffChainRoots.has(otherKey)) continue;
        const branchCarbons = [];
        const branchCarbonKeys = new Set();
        const stack = [otherKey];
        while (stack.length > 0) {
          const currentKey = stack.pop();
          if (branchCarbonKeys.has(currentKey) || chainKeySet.has(currentKey)) continue;
          const atom = atomByKey.get(currentKey);
          if (!atom || atom.element !== "C") continue;
          branchCarbonKeys.add(currentKey);
          branchCarbons.push(atom.id);
          visitedOffChainRoots.add(atom.id);
          for (const inner of getNeighbors(molecule, atom.id)) {
            const innerKey = keyOf(inner.atomId);
            if (!chainKeySet.has(innerKey) && inner.atom?.element === "C") stack.push(innerKey);
          }
        }

        let branchOk = true;
        const attachmentBonds = [];
        for (const bcId of branchCarbons) {
          for (const inner of getNeighbors(molecule, bcId)) {
            const innerKey = keyOf(inner.atomId);
            if (branchCarbonKeys.has(innerKey)) {
              if (inner.bond.from === bcId || keyOf(inner.bond.from) === keyOf(bcId)) {
                // Count each internal bond once for order check below.
              }
            } else if (innerKey === chainKey) {
              attachmentBonds.push(inner);
              if (inner.order !== 1) branchOk = false;
            } else {
              // Side-chain carbon bonded to heteroatom, FG O, or a second chain atom.
              branchOk = false;
            }
          }
          // No C=C / C≡C inside branch allowed.
          for (const inner of getNeighbors(molecule, bcId)) {
            if (branchCarbonKeys.has(keyOf(inner.atomId)) && inner.order !== 1) branchOk = false;
          }
        }

        // Check single unique attachment bond to this chain atom.
        if (attachmentBonds.length !== 1 || keyOf(attachmentBonds[0].atomId) !== chainKey) {
          branchOk = false;
        }

        if (!branchOk) {
          unsupportedReasons.push({
            code: "UNSUPPORTED_SIDE_CHAIN",
            message: `Side chain attached at C${chainAtomId} contains unsaturation, heteroatoms, or complex branching bonds that are outside simple alkyl-substituent scope (a parent chain passing through those groups is preferred).`,
            atomIds: [chainAtomId, ...branchCarbons],
          });
          continue;
        }

        const size = branchCarbons.length;
        let baseName = null;
        let complex = false;
        if (size === 1) baseName = "methyl";
        else if (size === 2) baseName = "ethyl";
        else if (size === 3) {
          const rootBranchDegree = getNeighbors(molecule, otherKey).filter(
            (n) => branchCarbonKeys.has(keyOf(n.atomId)) && n.atom?.element === "C"
          ).length;
          if (rootBranchDegree === 1) baseName = "propyl";
          else if (rootBranchDegree === 2) {
            baseName = "propan-2-yl";
            complex = true;
          }
        }

        if (!baseName) {
          unsupportedReasons.push({
            code: "UNSUPPORTED_SUBSTITUENT",
            message: `Off-chain alkyl branch attached to C${chainAtomId} has ${size} carbons in an unsupported shape. Supported alkyl substituents: methyl, ethyl, propyl (straight), and propan-2-yl.`,
            atomIds: [chainAtomId, ...branchCarbons],
          });
          continue;
        }

        substituents.push({
          baseName,
          locant,
          atomIds: [...branchCarbons],
          bondIds: [nb.bondId],
          kind: "alkyl",
          complex,
          alphabeticalKey: substituentAlphabeticalKey(baseName),
        });
        for (const id of branchCarbons) branchAtomIds.add(id);
        for (const b of molecule.bonds) {
          const fIn = branchCarbonKeys.has(keyOf(b.from));
          const tIn = branchCarbonKeys.has(keyOf(b.to));
          if (fIn && tIn) branchBondIds.add(b.id);
        }
        substituentBondIds.add(nb.bondId);
        continue;
      }

      // Off-chain oxygen or other unsupported attachment.
      if (nb.atom.element === "O") {
        unsupportedReasons.push({
          code: "UNSUPPORTED_OXYGEN_ATTACHMENT",
          message: `Oxygen O${nb.atomId} attached to chain carbon C${chainAtomId} is not a supported –OH, C=O, or –COOH group (e.g. ether linkage).`,
          atomIds: [chainAtomId, nb.atomId],
        });
      } else {
        unsupportedReasons.push({
          code: "UNSUPPORTED_SUBSTITUENT_ATOM",
          message: `Atom ${nb.atom.element}${nb.atomId} attached to chain carbon C${chainAtomId} is outside the supported substituent scope.`,
          atomIds: [chainAtomId, nb.atomId],
        });
      }
    }
  }

  // Off-chain functional groups not included on chain at all -> unsupported unless the
  // carbon itself lies on another candidate chain (handled by chain-selection filtering).
  for (const group of groupsOffChain) {
    // Only report if not already reported by off-chain branch hetero checks, and if
    // it is a principal-class group candidate chain-selection will penalise by count.
    // Aldehyde/COOH off chain or ketone/alcohol on impure side chain are caught above.
    void group;
  }

  substituents.sort(
    (a, b) =>
      compareAscii(a.alphabeticalKey, b.alphabeticalKey) ||
      a.locant - b.locant ||
      compareStringArrays(a.atomIds.map(String), b.atomIds.map(String))
  );

  const allSubstituentLocants = sortNumeric(substituents.map((s) => s.locant));
  const firstKey = substituents.length > 0 ? substituents[0].alphabeticalKey : null;
  const firstCitedRecords = firstKey
    ? substituents.filter((s) => s.alphabeticalKey === firstKey)
    : [];
  const firstCitedLocant = firstCitedRecords.length
    ? Math.min(...firstCitedRecords.map((s) => s.locant))
    : null;

  suffixLocants.sort((a, b) => a - b);
  const locants = {};
  for (const id of chain) locants[keyOf(id)] = locantByKey.get(keyOf(id));

  return {
    orderedAtomIds: chain,
    length: N,
    locants,
    locantMap: locants,
    suffixLocants,
    suffixGroups,
    suffixGroupCount: suffixGroups.length,
    principalGroupClassId: principalClassId,
    enLocants,
    ynLocants,
    enCount: enLocants.length,
    ynCount: ynLocants.length,
    multipleLocants,
    multipleBondCount: enLocants.length + ynLocants.length,
    doubleBondIdsOnChain,
    tripleBondIdsOnChain,
    multipleBondRecords,
    substituents,
    substituentLocants: allSubstituentLocants,
    substituentCount: substituents.length,
    firstCitedSubstituentKey: firstKey,
    firstCitedSubstituentLocant: firstCitedLocant,
    branchAtomIds: [...branchAtomIds],
    branchBondIds: [...branchBondIds],
    functionalGroupAtomIds: [...functionalGroupAtomIds],
    functionalGroupBondIds: [...functionalGroupBondIds],
    substituentAtomIds: [...substituentAtomIds],
    substituentBondIds: [...substituentBondIds],
    unsupportedReasons,
    chainAtomIdsSet: [...chainKeySet],
  };
}

/**
 * Compare two direction summaries (A = given order, B = reversed).
 * Returns { preferred: "A"|"B", decisiveCriterionKey, steps } — full criterion table.
 */
export function compareNumberingDirections(directionA, directionB) {
  const criteriaSpecs = [
    {
      key: "suffix-locants",
      label: "Principal functional group (suffix) locants",
      valueA: directionA.suffixLocants,
      valueB: directionB.suffixLocants,
      type: "locants",
      rule: "Lowest locants to principal characteristic group suffix(es).",
    },
    {
      key: "multiple-locants",
      label: "Multiple-bond locants (C=C and C≡C combined set)",
      valueA: directionA.multipleLocants,
      valueB: directionB.multipleLocants,
      type: "locants",
      rule: "Lowest locants to double and triple bonds taken together.",
    },
    {
      key: "double-before-triple",
      label: "Double-bond locants (–en before –yn tie-break)",
      valueA: directionA.enLocants,
      valueB: directionB.enLocants,
      type: "locants",
      rule: "When multiple-bond locant sets tie, give the double bond the lower locant.",
    },
    {
      key: "substituent-locants",
      label: "All substituent prefix locants (taken together)",
      valueA: directionA.substituentLocants,
      valueB: directionB.substituentLocants,
      type: "locants",
      rule: "Lowest set of locants to all substituent prefixes as a whole (first point of difference).",
    },
    {
      key: "alphabetical-first",
      label: "Locant for substituent cited first alphabetically",
      valueA: directionA.firstCitedSubstituentLocant,
      valueB: directionB.firstCitedSubstituentLocant,
      type: "single",
      rule: "When locant sets still tie, lowest locant to substituent cited first alphabetically.",
    },
  ];

  let preferred = null;
  let decisiveCriterionKey = null;
  const steps = [];

  for (const spec of criteriaSpecs) {
    let cmp = 0;
    if (spec.type === "locants") cmp = compareLocantSets(spec.valueA, spec.valueB);
    else if (spec.valueA !== spec.valueB) {
      if (spec.valueA === null) cmp = 1;
      else if (spec.valueB === null) cmp = -1;
      else cmp = spec.valueA - spec.valueB;
    }
    const outcome = cmp < 0 ? "A" : cmp > 0 ? "B" : "tie";
    if (!preferred && outcome !== "tie") {
      preferred = outcome;
      decisiveCriterionKey = spec.key;
    }
    steps.push({
      key: spec.key,
      label: spec.label,
      forwardValue: spec.valueA,
      reverseValue: spec.valueB,
      outcome: outcome === "A" ? "forward" : outcome === "B" ? "reverse" : "tie",
      decisive: !decisiveCriterionKey && outcome !== "tie" ? true : preferred === outcome && decisiveCriterionKey === spec.key,
      rule: spec.rule,
    });
  }

  // Fix `decisive` flags accurately.
  for (const step of steps) {
    step.decisive = step.key === decisiveCriterionKey;
  }

  return { preferred: preferred ?? "tie", decisiveCriterionKey, steps };
}

/**
 * Evaluate both numbering directions of a given unordered-orientation chain and
 * pick the winner with full explanation data.
 */
export function selectNumbering(molecule, chainAtomIds, functionalInfo = null) {
  const fgInfo = functionalInfo ?? identifyFunctionalGroups(molecule);
  const forward = analyzeChainDirection(molecule, chainAtomIds, fgInfo);
  const reversed = analyzeChainDirection(molecule, [...chainAtomIds].reverse(), fgInfo);
  const comparison = compareNumberingDirections(forward, reversed);

  let directionCode = comparison.preferred;
  let symmetryTieBroken = false;
  if (directionCode === "tie") {
    symmetryTieBroken = true;
    const idsA = forward.orderedAtomIds.map(String);
    const idsB = reversed.orderedAtomIds.map(String);
    directionCode = compareStringArrays(idsA, idsB) <= 0 ? "A" : "B";
  }

  const selected = directionCode === "A" ? forward : reversed;
  const direction = directionCode === "A" ? "forward" : "reverse";
  const alternatives = [
    { direction: "forward", ...forward },
    { direction: "reverse", ...reversed },
  ];

  const numberLines = [];
  for (const step of comparison.steps) {
    const f = JSON.stringify(step.forwardValue);
    const r = JSON.stringify(step.reverseValue);
    if (step.outcome === "tie") {
      numberLines.push(`${step.label}: forward ${f} vs reverse ${r} — tied.`);
    } else {
      numberLines.push(
        `${step.label}: forward ${f} vs reverse ${r} — ${step.outcome === "forward" ? "forward" : "reverse"} direction wins (${step.rule}).`
      );
    }
  }
  if (symmetryTieBroken) {
    numberLines.push("Both directions give identical locants and identical chemical names (numbering symmetry); atom-ID order chosen deterministically for stable display.");
  }

  return {
    selectedDirection: direction,
    orderedAtomIds: [...selected.orderedAtomIds],
    locants: selected.locants,
    locantMap: selected.locants,
    numbering: selected.orderedAtomIds.map((atomId, idx) => ({ atomId, locant: idx + 1 })),
    alternatives,
    criteria: comparison.steps,
    decisiveCriterionKey: comparison.decisiveCriterionKey,
    symmetryTieBroken,
    selected,
    explanation: numberLines.join(" "),
  };
}
