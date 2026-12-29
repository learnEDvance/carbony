/**
 * Functional group registry, recognition, principal-group priority, and pure
 * structural builders for supported functional/substituent groups.
 *
 * Registry priority (lower number = higher seniority as principal suffix):
 *   1 carboxylic acid (–COOH, suffix -oic acid, prefix carboxy)
 *   2 aldehyde       (–CHO,  suffix -al,      prefix formyl)
 *   3 ketone         (>C=O,  suffix -one,     prefix oxo / keto)
 *   4 alcohol        (–OH,   suffix -ol,      prefix hydroxy)
 *
 * Halogen prefixes (fluoro, chloro, bromo, iodo) and nitro (–NO₂) are ALWAYS prefixes,
 * never principal suffixes, in this Class 11 scope.
 *
 * Pure module: no DOM or UI dependencies.
 */

import {
  addAtom,
  addBond,
  getAtom,
  getIncidentBonds,
  getNeighbors,
  MoleculeError,
} from "./molecule.js";
import { keyOf } from "./graph.js";
import { validateMolecule, HALOGEN_ELEMENTS } from "./validation.js";

export const HALOGEN_PREFIXES = Object.freeze({
  F: "fluoro",
  Cl: "chloro",
  Br: "bromo",
  I: "iodo",
});

export const FUNCTIONAL_GROUP_SEED = Object.freeze([
  {
    id: "carboxylic_acid",
    name: "Carboxylic acid",
    priority: 1,
    suffix: "oic acid",
    suffixUnitWord: "oic",
    suffixUnitTail: " acid",
    prefix: "carboxy",
    alternativePrefixes: ["carboxy"],
    locantPolicy:
      "Carboxyl carbon must lie on the parent chain and receives locant 1 (chain endpoint); locant omitted for a single terminal –COOH group.",
    patternDescription: "Carbonyl carbon C double-bonded to neutral O and single-bonded to an –OH oxygen (C(=O)–OH).",
  },
  {
    id: "aldehyde",
    name: "Aldehyde",
    priority: 2,
    suffix: "al",
    suffixUnitWord: "al",
    suffixUnitTail: "",
    prefix: "formyl",
    alternativePrefixes: ["formyl"],
    locantPolicy:
      "Aldehyde carbon is a terminal chain carbon at locant 1 (by lowest-locant numbering); locant omitted before -al.",
    patternDescription: "Carbonyl C=O where carbon also bears H and is bonded to at most one other carbon by a single bond (–CHO or H₂C=O).",
  },
  {
    id: "ketone",
    name: "Ketone",
    priority: 3,
    suffix: "one",
    suffixUnitWord: "one",
    suffixUnitTail: "",
    prefix: "oxo",
    alternativePrefixes: ["oxo", "keto"],
    locantPolicy:
      "Carbonyl carbon must be an interior chain atom; locant written as e.g. propan-2-one / butan-2-one (propanone allowed by uniqueness rule).",
    patternDescription: "Carbonyl C=O on an internal carbon bonded by single bonds to two other carbons (C–C(=O)–C, no H on carbonyl C).",
  },
  {
    id: "alcohol",
    name: "Alcohol",
    priority: 4,
    suffix: "ol",
    suffixUnitWord: "ol",
    suffixUnitTail: "",
    prefix: "hydroxy",
    alternativePrefixes: ["hydroxy"],
    locantPolicy:
      "Locant gives the parent-chain carbon carrying –OH; written before -ol (propan-2-ol). Locant omitted only when unique (methanol, ethanol).",
    patternDescription: "Hydroxyl oxygen –OH (neutral O with one implicit or explicit H) single-bonded to a carbon outside a carboxyl group.",
  },
]);

function makeRegistryEntry(definition) {
  return Object.freeze({ ...definition });
}

const _registry = FUNCTIONAL_GROUP_SEED.map(makeRegistryEntry);

export const FUNCTIONAL_GROUP_REGISTRY = _registry;

export function getFunctionalGroupRegistry() {
  return [..._registry].sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
}

export function getFunctionalGroupDefinition(id) {
  return _registry.find((entry) => entry.id === id) ?? null;
}

export function registerFunctionalGroup(definition) {
  if (!definition || typeof definition.id !== "string" || !definition.id) {
    throw new Error("Functional group definition needs a non-empty string id.");
  }
  if (!Number.isInteger(definition.priority) || definition.priority < 1) {
    throw new Error("Functional group priority must be a positive integer (1 = highest).");
  }
  if (getFunctionalGroupDefinition(definition.id)) {
    throw new Error(`Functional group "${definition.id}" is already registered.`);
  }
  const entry = makeRegistryEntry({
    suffix: "",
    suffixUnitWord: "",
    suffixUnitTail: "",
    prefix: definition.id,
    alternativePrefixes: [],
    locantPolicy: "Locant rules must be supplied by the caller.",
    patternDescription: "",
    ...definition,
  });
  _registry.push(entry);
  _registry.sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  return entry;
}

export function resetFunctionalGroupRegistry() {
  _registry.splice(0, _registry.length, ...FUNCTIONAL_GROUP_SEED.map(makeRegistryEntry));
}

/**
 * Detect all supported functional groups, multiple bonds, and unsupported heteroatom
 * substructures in a molecule. `validation` may be passed to avoid recomputation.
 */
export function identifyFunctionalGroups(molecule, validationInput = null) {
  const atoms = molecule?.atoms ?? [];
  const bonds = molecule?.bonds ?? [];
  const validation = validationInput ?? validateMolecule(molecule);
  const atomByKey = new Map(atoms.map((atom) => [keyOf(atom.id), atom]));
  const groups = [];
  const nitroGroups = [];
  const unsupportedGroups = [];
  const consumedOxygens = new Set();
  const consumedNitrogens = new Set();

  // 1. Carbonyl classification (carboxylic acid first, then ketone, then aldehyde).
  const carbonyls = [];
  for (const bond of bonds) {
    if (bond.order !== 2) continue;
    const a = atomByKey.get(keyOf(bond.from));
    const b = atomByKey.get(keyOf(bond.to));
    if (!a || !b) continue;
    const carbon = a.element === "C" ? a : b.element === "C" ? b : null;
    const oxygen = carbon === a ? b : carbon === b ? a : null;
    if (carbon && oxygen?.element === "O" && (oxygen.charge ?? 0) === 0) {
      carbonyls.push({ carbon, oxygen, bond });
    }
  }

  const carboxylCarbonKeys = new Set();
  const alcoholOxygens = new Set();
  for (const atom of atoms) {
    if (atom.element !== "O" || (atom.charge ?? 0) !== 0) continue;
    if (validation.hydrogenCounts.get(atom.id) !== 1) continue;
    const heavyNeighbours = getNeighbors(molecule, atom.id).filter(
      (n) => n.atom && (n.atom.element !== "H")
    );
    if (
      heavyNeighbours.length === 1 &&
      heavyNeighbours[0].atom?.element === "C" &&
      heavyNeighbours[0].order === 1
    ) {
      alcoholOxygens.add(keyOf(atom.id));
    }
  }

  const carbonylByCarbonKey = new Map();
  for (const item of carbonyls) {
    const cKey = keyOf(item.carbon.id);
    if (!carbonylByCarbonKey.has(cKey)) carbonylByCarbonKey.set(cKey, []);
    carbonylByCarbonKey.get(cKey).push(item);
  }

  for (const [cKey, items] of carbonylByCarbonKey) {
    const carbon = items[0].carbon;
    const neighbours = getNeighbors(molecule, carbon.id);
    const ohOnCarbon = neighbours.filter(
      (n) =>
        n.order === 1 &&
        n.atom?.element === "O" &&
        (n.atom.charge ?? 0) === 0 &&
        alcoholOxygens.has(keyOf(n.atom.id))
    );
    const carbonylOxygens = items.map((item) => item.oxygen);
    for (const o of carbonylOxygens) consumedOxygens.add(keyOf(o.id));

    if (items.length === 1 && ohOnCarbon.length === 1) {
      const oh = ohOnCarbon[0];
      carboxylCarbonKeys.add(cKey);
      consumedOxygens.add(keyOf(oh.atomId));
      alcoholOxygens.delete(keyOf(oh.atom.id));
      const def = getFunctionalGroupDefinition("carboxylic_acid");
      groups.push({
        groupId: "carboxylic_acid",
        name: def.name,
        priority: def.priority,
        carbonAtomId: carbon.id,
        oxygenAtomIds: [items[0].oxygen.id, oh.atomId],
        atomIds: [carbon.id, items[0].oxygen.id, oh.atomId],
        highlightAtomIds: [items[0].oxygen.id, oh.atomId, carbon.id],
        bondIds: [items[0].bond.id, oh.bondId],
        suffix: def.suffix,
        prefix: def.prefix,
      });
      continue;
    }

    // Not a carboxylic acid: evaluate non-carbonyl substituents on carbonyl C.
    const carbonylOKeys = new Set(carbonylOxygens.map((o) => keyOf(o.id)));
    const otherNeighbours = neighbours.filter((n) => !carbonylOKeys.has(keyOf(n.atomId)));
    const hOnCarbon = validation.hydrogenCounts.get(carbon.id) ?? 0;
    const allOtherSingleCarbon =
      otherNeighbours.every((n) => n.atom?.element === "C" && n.order === 1) &&
      items.length === 1;

    let groupId = null;
    if (allOtherSingleCarbon && otherNeighbours.length === 2 && hOnCarbon === 0) {
      groupId = "ketone";
    } else if (
      allOtherSingleCarbon &&
      ((otherNeighbours.length === 1 && hOnCarbon === 1) ||
        (otherNeighbours.length === 0 && hOnCarbon === 2))
    ) {
      groupId = "aldehyde";
    }

    if (groupId) {
      const def = getFunctionalGroupDefinition(groupId);
      groups.push({
        groupId,
        name: def.name,
        priority: def.priority,
        carbonAtomId: carbon.id,
        oxygenAtomIds: carbonylOxygens.map((o) => o.id),
        atomIds: [carbon.id, ...carbonylOxygens.map((o) => o.id)],
        highlightAtomIds: [carbon.id, ...carbonylOxygens.map((o) => o.id)],
        bondIds: items.map((item) => item.bond.id),
        suffix: def.suffix,
        prefix: def.prefix,
      });
    } else {
      unsupportedGroups.push({
        code: "UNSUPPORTED_CARBONYL",
        groupKind: "other-carbonyl",
        atomIds: [carbon.id, ...carbonylOxygens.map((o) => o.id)],
        message: `Carbonyl carbon C${carbon.id} is not a supported aldehyde, ketone, or carboxylic acid (for example an acyl halide, anhydride, ketene, or polycarbonyl group). Supported carbonyls: –CHO, –C(=O)– between two chain carbons, and –COOH.`,
      });
    }
  }

  // 2. Alcohols (–OH not belonging to carboxylic acid).
  for (const oKey of alcoholOxygens) {
    const oAtom = atomByKey.get(oKey);
    const neighbour = getNeighbors(molecule, oAtom.id).find((n) => n.order === 1 && n.atom);
    if (!neighbour) continue;
    const def = getFunctionalGroupDefinition("alcohol");
    consumedOxygens.add(oKey);
    groups.push({
      groupId: "alcohol",
      name: def.name,
      priority: def.priority,
      carbonAtomId: neighbour.atomId,
      oxygenAtomIds: [oAtom.id],
      atomIds: [neighbour.atomId, oAtom.id],
      highlightAtomIds: [oAtom.id],
      bondIds: [neighbour.bondId],
      suffix: def.suffix,
      prefix: def.prefix,
    });
  }

  // 3. Nitro groups (canonical C–N⁺(=O)(–O⁻)).
  for (const atom of atoms) {
    if (atom.element !== "N" || (atom.charge ?? 0) !== 1) continue;
    const neighbours = getNeighbors(molecule, atom.id);
    const singleToC = neighbours.filter((n) => n.order === 1 && n.atom?.element === "C");
    const doubleToO = neighbours.filter((n) => n.order === 2 && n.atom?.element === "O");
    const singleToO = neighbours.filter(
      (n) => n.order === 1 && n.atom?.element === "O" && (n.atom.charge ?? 0) === -1
    );
    if (neighbours.length === 3 && singleToC.length === 1 && doubleToO.length === 1 && singleToO.length === 1) {
      consumedNitrogens.add(keyOf(atom.id));
      consumedOxygens.add(keyOf(doubleToO[0].atomId));
      consumedOxygens.add(keyOf(singleToO[0].atomId));
      const atomIds = [atom.id, doubleToO[0].atomId, singleToO[0].atomId];
      nitroGroups.push({
        groupId: "nitro",
        name: "Nitro",
        priority: 100,
        carbonAtomId: singleToC[0].atomId,
        nitrogenAtomId: atom.id,
        oxygenAtomIds: [doubleToO[0].atomId, singleToO[0].atomId],
        atomIds,
        highlightAtomIds: atomIds,
        bondIds: [singleToC[0].bondId, doubleToO[0].bondId, singleToO[0].bondId],
        attachmentBondId: singleToC[0].bondId,
        prefix: "nitro",
        isPrefixOnly: true,
      });
    }
  }

  // 4. Unclaimed bonded oxygens (e.g. ethers C–O–C, peroxides O–O) are flagged honestly.
  for (const atom of atoms) {
    if (atom.element !== "O" || consumedOxygens.has(keyOf(atom.id))) continue;
    const neighbours = getNeighbors(molecule, atom.id);
    if (neighbours.length === 0) continue; // standalone H2O handled as disconnected fragment
    const carbonNeighbours = neighbours.filter((n) => n.atom?.element === "C");
    unsupportedGroups.push({
      code: "UNSUPPORTED_OXYGEN_GROUP",
      groupKind: carbonNeighbours.length > 1 ? "ether" : "other-oxygen",
      atomIds: [atom.id, ...neighbours.map((n) => n.atomId)],
      message:
        carbonNeighbours.length > 1
          ? `Oxygen O${atom.id} bridges two carbons (ether linkage C–O–C). Ethers are outside the supported naming scope (alcohol, aldehyde, ketone, carboxylic acid, nitro, halo).`
          : `Oxygen O${atom.id} forms a linkage outside the supported functional groups (–OH, –C(=O)H, >C=O, –COOH, –NO₂).`,
    });
  }

  // 5. Multiple bonds between carbons (C=C and C≡C; C=O and N=O are functional groups).
  const doubleBonds = [];
  const tripleBonds = [];
  for (const bond of bonds) {
    const a = atomByKey.get(keyOf(bond.from));
    const b = atomByKey.get(keyOf(bond.to));
    if (a?.element !== "C" || b?.element !== "C") continue;
    if (bond.order === 2) doubleBonds.push({ bondId: bond.id, atomIds: [bond.from, bond.to] });
    else if (bond.order === 3) tripleBonds.push({ bondId: bond.id, atomIds: [bond.from, bond.to] });
  }

  groups.sort((a, b) => a.priority - b.priority || keyOf(a.carbonAtomId).localeCompare(keyOf(b.carbonAtomId)));

  // Principal group class: highest-priority suffix-capable group class present.
  const principalClassEntry = groups.length > 0 ? groups[0] : null;
  const principalClassId = principalClassEntry ? principalClassEntry.groupId : null;
  const principalGroups = principalClassId
    ? groups.filter((group) => group.groupId === principalClassId)
    : [];

  const presentClasses = [];
  for (const group of groups) {
    if (!presentClasses.some((entry) => entry.groupId === group.groupId)) {
      presentClasses.push(group);
    }
  }

  return {
    groups,
    principalGroup: principalClassEntry,
    principalGroupClass: principalClassId ? getFunctionalGroupDefinition(principalClassId) : null,
    principalGroupClassId: principalClassId,
    principalGroups,
    presentClasses,
    nitroGroups,
    unsupportedGroups,
    doubleBonds,
    tripleBonds,
    validation,
  };
}

export function isCanonicalNitro(molecule, nitrogenAtomId) {
  const n = getAtom(molecule, nitrogenAtomId);
  if (!n || n.element !== "N" || (n.charge ?? 0) !== 1) return false;
  const v = validateMolecule(molecule);
  return v.errors.every((e) => !e.atomIds.includes(nitrogenAtomId)) &&
    identifyFunctionalGroups(molecule, v).nitroGroups.some(
      (g) => keyOf(g.nitrogenAtomId) === keyOf(nitrogenAtomId)
    );
}

function nextNumericId(records) {
  let max = 0;
  for (const record of records) {
    const n = Number(record.id);
    if (Number.isInteger(n) && n > max) max = n;
  }
  return max + 1;
}

/**
 * Pure builder that attaches a supported group to `parentAtomId` and returns a NEW
 * molecule plus IDs of all newly created atoms and bonds. Does not mutate input and
 * does not pre-approve valency: callers run validateMolecule on the returned graph
 * (editor rejects invalid results; parser reports a locant/suffix error).
 *
 * Supported groupKind values:
 *   "oh" / "alcohol", "oxo" / "carbonyl-o" (double-bond O), "F"/"fluoro", "Cl"/"chloro",
 *   "Br"/"bromo", "I"/"iodo", "nitro"/"NO2".
 */
export function attachFunctionalGroup(molecule, parentAtomId, groupKind) {
  const parent = getAtom(molecule, parentAtomId);
  if (!parent) {
    throw new MoleculeError("ATOM_NOT_FOUND", `Cannot attach group: atom ${String(parentAtomId)} does not exist.`);
  }
  const kind = String(groupKind).toLowerCase();
  const aliasMap = {
    oh: "oh",
    alcohol: "oh",
    hydroxy: "oh",
    oxo: "carbonyl-o",
    carbonyl: "carbonyl-o",
    "carbonyl-o": "carbonyl-o",
    keto: "carbonyl-o",
    f: "F",
    fluoro: "F",
    cl: "Cl",
    chloro: "Cl",
    br: "Br",
    bromo: "Br",
    i: "I",
    iodo: "I",
    nitro: "nitro",
    no2: "nitro",
    "no₂": "nitro",
  };
  const canonical = aliasMap[kind];
  if (!canonical) {
    throw new MoleculeError("UNSUPPORTED_GROUP", `Unsupported group attachment "${String(groupKind)}".`);
  }

  let next = { atoms: molecule.atoms.map((a) => ({ ...a })), bonds: molecule.bonds.map((b) => ({ ...b })) };
  let atomId = nextNumericId(next.atoms);
  let bondId = nextNumericId(next.bonds);
  const newAtomIds = [];
  const newBondIds = [];

  const pushAtom = (options) => {
    next = addAtom(next, { id: atomId, ...options });
    newAtomIds.push(atomId);
    return atomId++;
  };
  const pushBond = (from, to, order) => {
    next = addBond(next, from, to, order, { id: bondId });
    newBondIds.push(bondId);
    return bondId++;
  };

  if (canonical === "oh") {
    const o = pushAtom({ element: "O", charge: 0 });
    pushBond(parent.id, o, 1);
  } else if (canonical === "carbonyl-o") {
    const o = pushAtom({ element: "O", charge: 0 });
    pushBond(parent.id, o, 2);
  } else if (canonical === "nitro") {
    const n = pushAtom({ element: "N", charge: 1 });
    pushBond(parent.id, n, 1);
    const oDouble = pushAtom({ element: "O", charge: 0 });
    pushBond(n, oDouble, 2);
    const oSingle = pushAtom({ element: "O", charge: -1, explicitH: 0 });
    pushBond(n, oSingle, 1);
  } else {
    const hal = pushAtom({ element: canonical, charge: 0 });
    pushBond(parent.id, hal, 1);
  }

  return {
    molecule: next,
    newAtomIds,
    newBondIds,
    parentAtomId: parent.id,
    groupKind: canonical,
  };
}

export function isHalogenElement(element) {
  return HALOGEN_ELEMENTS.includes(element);
}
