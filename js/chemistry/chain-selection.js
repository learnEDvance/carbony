/**
 * Exhaustive parent-chain candidate enumeration and ordered IUPAC/NCERT selection.
 *
 * In an acyclic carbon skeleton (a tree), there is exactly ONE simple path between
 * any pair of carbon atoms, so enumerating simple paths between every pair of carbon
 * vertices enumerates ALL candidate parent chains exhaustively. For cyclic graphs we
 * also enumerate simple paths (with a safety cap), although ring-parent naming is
 * outside the supported naming scope.
 *
 * Ordered candidate-selection criteria (documented consistently in README):
 *   0. Scope representability filter: candidates whose side chains are expressible
 *      in the supported substituent grammar are preferred; if none are representable,
 *      the best candidate is returned with unsupportedReasons for an explicit error.
 *   1. Maximum number of principal characteristic group occurrences on the chain.
 *   2. Maximum number of C=C and C≡C multiple bonds on the chain (together).
 *   3. Maximum number of C=C double bonds on the chain (en senior to yn on ties).
 *   4. Maximum chain length (number of carbon atoms).
 *   5. Maximum number of substituent prefix groups on the chain.
 *   6–10. Best numbering tie-breakers on each candidate chain (same order as numbering.js):
 *         suffix locants → multiple-bond locants → double-bond locants →
 *         all substituent locants → first-cited alphabetical substituent locant.
 *  11. Deterministic atom-ID tie-break (symmetry; canonical name is unaffected).
 *
 * Pure module: no DOM/UI.
 */

import { keyOf, countRings } from "./graph.js";
import { identifyFunctionalGroups } from "./functional-groups.js";
import {
  selectNumbering,
  compareLocantSets,
  compareStringArrays,
} from "./numbering.js";

const MAX_SIMPLE_PATHS = 20000;

function compareNumericDesc(a, b) {
  return b - a; // higher a wins (a - b negative means a before b)
}

export function enumerateCarbonChains(molecule) {
  const atoms = molecule?.atoms ?? [];
  const bonds = molecule?.bonds ?? [];
  const carbons = atoms
    .filter((atom) => atom.element === "C")
    .sort((a, b) => compareStringArrays([String(a.id)], [String(b.id)]));

  const adjacency = new Map(carbons.map((atom) => [keyOf(atom.id), []]));
  for (const bond of bonds) {
    const aKey = keyOf(bond.from);
    const bKey = keyOf(bond.to);
    if (!adjacency.has(aKey) || !adjacency.has(bKey) || aKey === bKey) continue;
    adjacency.get(aKey).push(bond.to);
    adjacency.get(bKey).push(bond.from);
  }

  const found = new Map();
  const idKey = (arr) => arr.map(keyOf).join(",");
  const canonicalUndirectedKey = (arr) => {
    const rev = [...arr].reverse();
    return idKey(arr) < idKey(rev) ? idKey(arr) : idKey(rev);
  };

  let truncated = false;

  for (let i = 0; i < carbons.length; i += 1) {
    for (let j = i; j < carbons.length; j += 1) {
      const startId = carbons[i].id;
      const endId = carbons[j].id;
      const endKey = keyOf(endId);
      const visited = new Set();
      const stackPath = [];

      const dfs = (currentId) => {
        if (found.size >= MAX_SIMPLE_PATHS) {
          truncated = true;
          return;
        }
        const cKey = keyOf(currentId);
        if (visited.has(cKey)) return;
        visited.add(cKey);
        stackPath.push(currentId);

        if (cKey === endKey) {
          const k = canonicalUndirectedKey(stackPath);
          if (!found.has(k)) found.set(k, [...stackPath]);
        } else {
          for (const nextId of adjacency.get(cKey) ?? []) {
            if (!visited.has(keyOf(nextId))) dfs(nextId);
            if (found.size >= MAX_SIMPLE_PATHS) break;
          }
        }

        stackPath.pop();
        visited.delete(cKey);
      };

      dfs(startId);
      if (truncated) break;
    }
    if (truncated) break;
  }

  const paths = [...found.values()];
  paths.sort((a, b) => {
    if (a.length !== b.length) return b.length - a.length;
    return compareStringArrays(a.map(String), b.map(String));
  });

  return { paths, truncated };
}

const SELECTION_CRITERIA = [
  {
    key: "principal-group-count",
    label: "Maximum principal characteristic groups on chain",
    rule: "Include the greatest possible number of suffix functional groups of the principal class.",
    measure: (c) => c.principalGroupCount,
    direction: "max",
    format: (v) => `${v} principal group${v === 1 ? "" : "s"}`,
  },
  {
    key: "multiple-bond-count",
    label: "Maximum C=C and C≡C bonds on chain",
    rule: "Chain must contain the maximum total number of double and triple bonds (C=C + C≡C), even if shorter.",
    measure: (c) => c.multipleBondCount,
    direction: "max",
    format: (v) => `${v} multiple bond${v === 1 ? "" : "s"}`,
  },
  {
    key: "double-bond-count",
    label: "Maximum C=C double bonds on chain",
    rule: "If total multiple bonds tie, prefer more double bonds (–en senior to –yn).",
    measure: (c) => c.doubleBondCount,
    direction: "max",
    format: (v) => `${v} double bond${v === 1 ? "" : "s"}`,
  },
  {
    key: "chain-length",
    label: "Maximum parent chain length",
    rule: "Select the longest continuous carbon chain among remaining candidates.",
    measure: (c) => c.length,
    direction: "max",
    format: (v) => `${v} carbon${v === 1 ? "" : "s"}`,
  },
  {
    key: "substituent-count",
    label: "Maximum number of substituent groups",
    rule: "Among candidates equal on earlier criteria, choose the one with more substituent groups.",
    measure: (c) => c.substituentCount,
    direction: "max",
    format: (v) => `${v} substituent${v === 1 ? "" : "s"}`,
  },
  {
    key: "suffix-locants",
    label: "Lowest principal-group suffix locants",
    rule: "Lowest suffix locants (best numbering of each candidate chain).",
    measure: (c) => c.selectedDirectionSummary.suffixLocants,
    direction: "locants",
    format: (v) => `[${v.join(", ")}]`,
  },
  {
    key: "multiple-locants",
    label: "Lowest multiple-bond locants",
    rule: "Lowest combined C=C/C≡C locant set (first point of difference).",
    measure: (c) => c.selectedDirectionSummary.multipleLocants,
    direction: "locants",
    format: (v) => `[${v.join(", ")}]`,
  },
  {
    key: "double-locants",
    label: "Lowest double-bond locants (–en before –yn)",
    rule: "On multiple-bond locant ties, lower locants to C=C double bonds.",
    measure: (c) => c.selectedDirectionSummary.enLocants,
    direction: "locants",
    format: (v) => `[${v.join(", ")}]`,
  },
  {
    key: "substituent-locants",
    label: "Lowest substituent locant set",
    rule: "Lowest locant set of all substituent prefixes taken together.",
    measure: (c) => c.selectedDirectionSummary.substituentLocants,
    direction: "locants",
    format: (v) => `[${v.join(", ")}]`,
  },
  {
    key: "alphabetical-first",
    label: "Lowest locant for alphabetically first substituent",
    rule: "Lowest locant for the substituent cited first alphabetically.",
    measure: (c) =>
      c.selectedDirectionSummary.firstCitedSubstituentLocant === null
        ? Number.POSITIVE_INFINITY
        : c.selectedDirectionSummary.firstCitedSubstituentLocant,
    direction: "min-number",
    format: (v) => (v === Number.POSITIVE_INFINITY ? "none" : String(v)),
  },
  {
    key: "symmetry-id-tie",
    label: "Deterministic atom-ID tie-break",
    rule: "Only reached when chains are chemically equivalent under symmetry; atom-ID order keeps output stable without changing the name.",
    measure: (c) => c.selectedDirectionSummary.orderedAtomIds.map(String),
    direction: "string-array",
    format: (v) => `[${v.join(", ")}]`,
  },
];

function compareByCriterion(a, b, spec) {
  const va = spec.measure(a);
  const vb = spec.measure(b);
  if (spec.direction === "max") return va === vb ? 0 : vb - va < 0 ? -1 : 1;
  if (spec.direction === "min-number") return va - vb;
  if (spec.direction === "locants") return compareLocantSets(va, vb);
  if (spec.direction === "string-array") return compareStringArrays(va, vb);
  return 0;
}

function formatLocantLabel(values) {
  return `[${values.join(", ")}]`;
}

export function getParentChainCriteria() {
  return SELECTION_CRITERIA.map(({ key, label, rule }) => ({ key, label, rule }));
}

export function selectParentChain(molecule, options = {}) {
  const fgInfo = options.functionalInfo ?? identifyFunctionalGroups(molecule);
  const { paths, truncated } = enumerateCarbonChains(molecule);

  const candidates = paths.map((path, index) => {
    const numbering = selectNumbering(molecule, path, fgInfo);
    const sel = numbering.selected;
    const ordered = numbering.orderedAtomIds;
    const chainBondIds = [];
    for (let i = 0; i < ordered.length - 1; i += 1) {
      const b = molecule.bonds.find(
        (bond) =>
          (keyOf(bond.from) === keyOf(ordered[i]) && keyOf(bond.to) === keyOf(ordered[i + 1])) ||
          (keyOf(bond.from) === keyOf(ordered[i + 1]) && keyOf(bond.to) === keyOf(ordered[i]))
      );
      if (b) chainBondIds.push(b.id);
    }

    return {
      id: `CAND-${index + 1}`,
      atomIds: ordered,
      orderedAtomIds: ordered,
      numbering,
      selectedDirectionSummary: sel,
      length: ordered.length,
      principalGroupCount: sel.suffixGroupCount,
      multipleBondCount: sel.multipleBondCount,
      doubleBondCount: sel.enCount,
      tripleBondCount: sel.ynCount,
      substituentCount: sel.substituentCount,
      supportedSubstituents: sel.unsupportedReasons.length === 0,
      unsupportedReasons: sel.unsupportedReasons,
      chainBondIds,
      summaryLabel: `C[${ordered.map((id) => String(id)).join(" → ")}] (${ordered.length} C)`,
    };
  });

  const representable = candidates.filter((c) => c.supportedSubstituents);
  const pool = representable.length > 0 ? representable : candidates;

  const sortedPool = [...pool].sort((a, b) => {
    for (const spec of SELECTION_CRITERIA) {
      const cmp = compareByCriterion(a, b, spec);
      if (cmp !== 0) return cmp;
    }
    return 0;
  });

  const selected = sortedPool.length > 0 ? sortedPool[0] : null;

  // Determine which criteria were genuinely decisive in separating selected from tied peers.
  let peersStillTied = [...pool];
  const criteriaTrace = SELECTION_CRITERIA.map((spec) => {
    const nextPeers = [];
    const differingExamples = [];
    for (const other of peersStillTied) {
      if (selected && other.id !== selected.id) {
        const cmp = compareByCriterion(selected, other, spec);
        if (cmp !== 0) {
          differingExamples.push({
            otherCandidateId: other.id,
            otherLabel: other.summaryLabel,
            selectedValue: spec.format(spec.measure(selected)),
            otherValue: spec.format(spec.measure(other)),
          });
          continue;
        }
      }
      nextPeers.push(other);
    }
    const decisive = differingExamples.length > 0;
    peersStillTied = nextPeers;
    return {
      key: spec.key,
      label: spec.label,
      rule: spec.rule,
      selectedValue: selected ? spec.format(spec.measure(selected)) : null,
      decisive,
      distinguishesFrom: differingExamples,
      note: decisive
        ? `Decisive: ${spec.label.toLowerCase()} = ${selected ? spec.format(spec.measure(selected)) : "—"} beats ${differingExamples.length} tied candidate(s).`
        : "All remaining candidates tied on this criterion.",
    };
  });

  const rejectedAlternatives = [];
  for (const candidate of candidates) {
    if (selected && candidate.id === selected.id) continue;
    let reason = "";
    let lostAtCriterion = null;

    if (representable.length > 0 && !candidate.supportedSubstituents) {
      lostAtCriterion = "scope-representability";
      reason = `Excluded before IUPAC criteria because its off-chain side chains are outside the supported substituent grammar (${candidate.unsupportedReasons[0]?.message ?? "unsupported side chain"}).`;
    } else {
      for (const spec of SELECTION_CRITERIA) {
        const cmp = compareByCriterion(selected, candidate, spec);
        if (cmp !== 0) {
          lostAtCriterion = spec.key;
          const selVal = spec.format(spec.measure(selected));
          const candVal = spec.format(spec.measure(candidate));
          reason = `${spec.rule} Selected chain has ${selVal}; this candidate has ${candVal}.`;
          break;
        }
      }
      if (!lostAtCriterion) {
        lostAtCriterion = "equivalent-name";
        reason = "Equivalent to selected chain under symmetry (produces the same IUPAC name).";
      }
    }

    rejectedAlternatives.push({
      candidateId: candidate.id,
      atomIds: candidate.atomIds,
      orderedAtomIds: candidate.atomIds,
      length: candidate.length,
      principalGroupCount: candidate.principalGroupCount,
      multipleBondCount: candidate.multipleBondCount,
      substituentCount: candidate.substituentCount,
      lostAtCriterion,
      reason,
    });
  }

  // Preserve full candidate list (selected first, then pool order, then unsupported) for UI/tests.
  const orderedAllCandidates = [
    ...(selected ? [selected] : []),
    ...sortedPool.filter((c) => !selected || c.id !== selected.id),
    ...candidates.filter((c) => !pool.some((p) => p.id === c.id)),
  ];

  const explanationLines = [];
  if (selected) {
    explanationLines.push(
      `Evaluated ${candidates.length} candidate carbon chain${candidates.length === 1 ? "" : "s"} (all simple paths in the carbon skeleton).`
    );
    if (representable.length > 0 && representable.length < candidates.length) {
      explanationLines.push(
        `${candidates.length - representable.length} candidate chain(s) required unsupported off-chain substituents and were set aside while representable chains exist.`
      );
    }
    const decisiveSteps = criteriaTrace.filter((c) => c.decisive);
    if (decisiveSteps.length === 0) {
      explanationLines.push("Selected the chain using the deterministic symmetry tie-break; all candidates are equivalent.");
    } else {
      for (const step of decisiveSteps) explanationLines.push(step.note);
    }
    explanationLines.push(`Selected parent chain (${selected.length} carbons): C[${selected.atomIds.join(" → ")}].`);
  }

  return {
    selected,
    selectedChainAtomIds: selected ? [...selected.atomIds] : [],
    selectedChainBondIds: selected ? [...selected.chainBondIds] : [],
    candidates: orderedAllCandidates,
    candidateCount: candidates.length,
    representableCandidateCount: representable.length,
    rejectedAlternatives,
    criteria: criteriaTrace,
    criterionDefinitions: getParentChainCriteria(),
    truncated,
    hasRings: countRings(molecule) > 0,
    explanation: explanationLines.join(" "),
  };
}
