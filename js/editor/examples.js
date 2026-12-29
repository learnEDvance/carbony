/**
 * Curated starter structures for exploring and testing the Milestone 1 editor.
 * All are engine-validated neutral carbon skeletons built with graph operations.
 */

import { createMolecule, addAtom, addBond, setBondOrder } from "../chemistry/molecule.js";
import { attachFunctionalGroup } from "../chemistry/functional-groups.js";
import { computeAutoLayout } from "./auto-layout.js";

function withEdges(count, edges) {
  let m = createMolecule();
  for (let id = 1; id <= count; id += 1) m = addAtom(m, { id, element: "C" });
  for (const [a, b, order = 1] of edges) m = addBond(m, a, b, order);
  return m;
}

function attachAll(molecule, items) {
  let m = molecule;
  for (const [atomId, kind] of items) {
    m = attachFunctionalGroup(m, atomId, kind).molecule;
  }
  return m;
}

function chain(count, doubleBondAt = -1, tripleBondAt = -1) {
  let molecule = createMolecule();
  for (let index = 1; index <= count; index += 1) {
    molecule = addAtom(molecule, { id: index });
  }
  for (let index = 1; index < count; index += 1) {
    const order = index === doubleBondAt ? 2 : index === tripleBondAt ? 3 : 1;
    molecule = addBond(molecule, index, index + 1, order);
  }
  return molecule;
}

function ring(size, doubleBondIndices = []) {
  let molecule = chain(size);
  for (let index = 1; index < size; index += 1) {
    if (doubleBondIndices.includes(index)) {
      molecule = setBondOrder(molecule, molecule.bonds[index - 1].id, 2);
    }
  }
  molecule = addBond(molecule, size, 1, doubleBondIndices.includes(size) ? 2 : 1);
  return molecule;
}

export const EXAMPLES = Object.freeze([
  {
    id: "methane",
    label: "Methane (1 carbon)",
    description: "One isolated carbon: four implicit hydrogens, CH₄.",
    build: () => chain(1),
  },
  {
    id: "ethane",
    label: "Ethane (2-carbon chain)",
    description: "Two carbons joined by a single bond, C₂H₆.",
    build: () => chain(2),
  },
  {
    id: "propane",
    label: "Propane (3-carbon chain)",
    description: "Three-carbon single-bond chain, C₃H₈.",
    build: () => chain(3),
  },
  {
    id: "ethene",
    label: "Ethene (C=C double bond)",
    description: "Two carbons with a double bond, C₂H₄.",
    build: () => chain(2, 1),
  },
  {
    id: "ethyne",
    label: "Ethyne (C≡C triple bond)",
    description: "Two carbons with a triple bond, C₂H₂.",
    build: () => chain(2, -1, 1),
  },
  {
    id: "branched-c4",
    label: "Branched 4-carbon skeleton",
    description: "Central carbon attached to three other carbons (C₄H₁₀).",
    build: () => {
      let molecule = createMolecule();
      for (let id = 1; id <= 4; id += 1) molecule = addAtom(molecule, { id });
      molecule = addBond(molecule, 1, 2);
      molecule = addBond(molecule, 1, 3);
      molecule = addBond(molecule, 1, 4);
      return molecule;
    },
  },
  {
    id: "cyclopropane",
    label: "Cyclopropane (3-membered ring)",
    description: "Closed three-carbon ring (C₃H₆, DoU = 1).",
    build: () => ring(3),
  },
  {
    id: "cyclohexane",
    label: "Cyclohexane (6-membered ring)",
    description: "Closed six-carbon single-bond ring (C₆H₁₂, one ring).",
    build: () => ring(6),
  },
  {
    id: "cyclohexene",
    label: "6-ring with one double bond",
    description: "Six-membered ring containing one C=C bond (C₆H₁₀, DoU = 2).",
    build: () => ring(6, [1]),
  },
  {
    id: "diene-chain",
    label: "hexa-1,4-diene (C₆H₁₀)",
    description: "Open chain with double bonds at positions 1 and 4 (C₆H₁₀).",
    build: () => {
      let molecule = chain(6, 1);
      const target = molecule.bonds.find((b) => b.from === 4 && b.to === 5);
      return setBondOrder(molecule, target.id, 2);
    },
  },
  {
    id: "2-methylpropane",
    label: "2-methylpropane (isobutane)",
    description: "Branched alkane with three-carbon parent chain and a methyl branch at C2.",
    build: () => withEdges(4, [[1, 2], [2, 3], [2, 4]]),
  },
  {
    id: "2,3-dimethylbutane",
    label: "2,3-dimethylbutane",
    description: "Four-carbon parent chain with two methyl branches, equal-length chain choice resolved by substituent count.",
    build: () => withEdges(6, [[1, 2], [2, 3], [3, 4], [2, 5], [3, 6]]),
  },
  {
    id: "3-ethyl-2-methylpentane",
    label: "3-ethyl-2-methylpentane",
    description: "Multi-branch alkane demonstrating alphabetical order (ethyl before methyl) and hyphen/comma formatting.",
    build: () => withEdges(8, [[1, 2], [2, 3], [3, 4], [4, 5], [2, 6], [3, 7], [7, 8]]),
  },
  {
    id: "but-1-ene",
    label: "but-1-ene",
    description: "Four-carbon alkene with double bond at position 1 (locant required for C₄).",
    build: () => withEdges(4, [[1, 2, 2], [2, 3], [3, 4]]),
  },
  {
    id: "buta-1,3-diene",
    label: "buta-1,3-diene",
    description: "Two conjugated C=C bonds; linking 'a' appears before multiplicative 'diene'.",
    build: () => withEdges(4, [[1, 2, 2], [2, 3], [3, 4, 2]]),
  },
  {
    id: "pent-1-en-4-yne",
    label: "pent-1-en-4-yne",
    description: "Combined ene + yne unsaturation on a five-carbon chain.",
    build: () => withEdges(5, [[1, 2, 2], [2, 3], [3, 4], [4, 5, 3]]),
  },
  {
    id: "ethanol",
    label: "Ethanol (CH₃CH₂OH)",
    description: "Alcohol functional group (–OH) on a two-carbon parent chain; oxygen carries one implicit H.",
    build: () => attachAll(chain(2), [[1, "oh"]]),
  },
  {
    id: "propan-2-ol",
    label: "propan-2-ol",
    description: "Secondary alcohol with –OH on C2 of propane.",
    build: () => attachAll(chain(3), [[2, "oh"]]),
  },
  {
    id: "ethanal",
    label: "Ethanal (acetaldehyde)",
    description: "Aldehyde group (–CHO): terminal carbon with double-bonded =O and one implicit H; suffix -al omits locant.",
    build: () => attachAll(chain(2), [[1, "oxo"]]),
  },
  {
    id: "propanone",
    label: "Propanone (acetone)",
    description: "Ketone group (C=O) at C2 of three-carbon chain; locant omitted for propanone.",
    build: () => attachAll(chain(3), [[2, "oxo"]]),
  },
  {
    id: "ethanoic acid",
    label: "Ethanoic acid (acetic acid)",
    description: "Carboxylic acid –COOH: carbonyl =O and hydroxyl –OH on C1; highest priority in supported registry.",
    build: () => attachAll(chain(2), [[1, "oxo"], [1, "oh"]]),
  },
  {
    id: "3-hydroxybutanal",
    label: "3-hydroxybutanal (priority demo)",
    description: "Aldehyde outranks alcohol (CHO > OH); –OH becomes the prefix 'hydroxy' at C3.",
    build: () => attachAll(chain(4), [[1, "oxo"], [3, "oh"]]),
  },
  {
    id: "2-bromo-3-chlorobutane",
    label: "2-bromo-3-chlorobutane",
    description: "Halogen prefixes (bromo before chloro alphabetically); skeletal view shows Br and Cl labels.",
    build: () => attachAll(chain(4), [[2, "Br"], [3, "Cl"]]),
  },
  {
    id: "1-nitropropane",
    label: "1-nitropropane",
    description: "Nitro group –NO₂ modelled canonically as –N⁺(=O)(–O⁻); always a prefix (nitro).",
    build: () => attachAll(chain(3), [[1, "nitro"]]),
  },
]);

export function createExampleMolecule(exampleId) {
  const example = EXAMPLES.find((item) => item.id === exampleId);
  if (!example) return null;
  const molecule = example.build();
  const positions = computeAutoLayout(molecule);
  return { molecule, positions, label: example.label, description: example.description };
}
