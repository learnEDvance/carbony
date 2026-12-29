import test from "node:test";
import assert from "node:assert/strict";

import { createMolecule, addAtom, addBond, areEquivalentGraphs } from "../js/chemistry/molecule.js";
import { validateMolecule } from "../js/chemistry/validation.js";
import { generateIupacName } from "../js/chemistry/nomenclature.js";
import { identifyFunctionalGroups, attachFunctionalGroup } from "../js/chemistry/functional-groups.js";
import { selectParentChain } from "../js/chemistry/chain-selection.js";
import { compareLocantSets } from "../js/chemistry/numbering.js";

function buildFromEdgeList(atomCount, edges) {
  let m = createMolecule();
  for (let i = 1; i <= atomCount; i += 1) m = addAtom(m, { id: i });
  for (const [a, b, order = 1] of edges) m = addBond(m, a, b, order);
  return m;
}

function chainPath(n, doubleAt = [], tripleAt = []) {
  const edges = [];
  for (let i = 1; i < n; i += 1) {
    const order = doubleAt.includes(i) ? 2 : tripleAt.includes(i) ? 3 : 1;
    edges.push([i, i + 1, order]);
  }
  return edges;
}

function nameOf(m) {
  return generateIupacName(m).name;
}

test("M2: straight-chain alkanes meth through dec", () => {
  const expected = [
    "methane", "ethane", "propane", "butane", "pentane",
    "hexane", "heptane", "octane", "nonane", "decane",
  ];
  for (let n = 1; n <= 10; n += 1) {
    const m = buildFromEdgeList(n, chainPath(n));
    const result = generateIupacName(m);
    assert.equal(result.supported, true, `n=${n} should be supported: ${result.reason}`);
    assert.equal(result.name, expected[n - 1]);
    assert.equal(result.displayName, expected[n - 1][0].toUpperCase() + expected[n - 1].slice(1));
  }
});

test("M2: branched alkanes with equal-length candidate chains and tie-breaks", () => {
  // 2-methylpropane (isobutane): central C1 bonded to 2,3,4.
  const isobutane = buildFromEdgeList(4, [[1, 2], [1, 3], [1, 4]]);
  assert.equal(nameOf(isobutane), "2-methylpropane");

  // 2-methylbutane: chain 1-2-3-4 plus methyl 5 on C2.
  const isopentane = buildFromEdgeList(5, [...chainPath(4), [2, 5]]);
  assert.equal(nameOf(isopentane), "2-methylbutane");

  // 2,2-dimethylpropane (neopentane): central C1 bonded to four methyls 2,3,4,5.
  const neopentane = buildFromEdgeList(5, [[1, 2], [1, 3], [1, 4], [1, 5]]);
  assert.equal(nameOf(neopentane), "2,2-dimethylpropane");

  // 2,3-dimethylbutane vs alternative 4-carbon chain choices.
  const dm2_3 = buildFromEdgeList(6, [...chainPath(4), [2, 5], [3, 6]]);
  assert.equal(nameOf(dm2_3), "2,3-dimethylbutane");

  // 3-methylpentane (equal 5-carbon chains 1-2-3-4-5 vs 1-2-3-6-5).
  const mp3 = buildFromEdgeList(6, [...chainPath(5), [3, 6]]);
  assert.equal(nameOf(mp3), "3-methylpentane");

  // Equal longest chain of 5 carbons: must choose chain giving more substituents (2-ethyl + methyl vs single ethyl? etc.)
  // Structure: hexane chain 1..6 with ethyl at C3 -> candidates 6 (unbranched) vs 5 with substituent.
  // Longest chain wins first: 3-ethylhexane.
  const eh3 = buildFromEdgeList(8, [...chainPath(6), [3, 7], [7, 8]]);
  assert.equal(nameOf(eh3), "3-ethylhexane");

  // Candidate selection tie-break: same chain length 5, one gives 2 substituents vs 1 substituent.
  // Chain 1-2-3-4-5; branch 3-6-7 (ethyl on 3); branch 3-8 methyl -> chain 6-3-2-1? Let's construct classic:
  // C1-C2-C3-C4-C5 chain of 5; C2 has methyl C6; C3 has ethyl C7-C8. Chain 1..5 has 2 subs (2-methyl,3-ethyl).
  // Another 5-carbon chain: 8-7-3-2-1 gives ethyl? 8-7-3-4-5 has ethyl? Test explicit documented structure:
  // 3-ethyl-2-methylpentane: chain 1..5, ethyl 6-7 on C3? Let's do:
  // 1-2-3-4-5 pentane, C2 bonded to C6 (methyl), C3 bonded to C7-C8 (ethyl) -> chain 1..5 has 2 subs;
  // chain 8-7-3-2-1 also length 5 with subs 3-ethyl? On 8-7-3-2-1: off-chain 4-5 is ethyl at C? 8(1)-7(2)-3(3)-2(4)-1(5): ethyl (4-5) at locant 3, methyl (6) on C2 at locant 4 -> subs 3-ethyl,4-methyl (2 subs!).
  // chain 6-2-3-4-5: 6(1)-2(2)-3(3)-4(4)-5(5) has 2 subs: methyl at 2? off-chain 1 is methyl at locant 2? C1 is single carbon? C1 bonded to C2 only -> methyl at 2, ethyl (7,8) on 3 at locant 3 -> 2-methyl? Wait alphabetical ethyl before methyl -> 3-ethyl-2-methyl vs 2-ethyl-4-methyl...
  const classic = buildFromEdgeList(8, [[1, 2], [2, 3], [3, 4], [4, 5], [2, 6], [3, 7], [7, 8]]);
  const classicResult = generateIupacName(classic);
  assert.equal(classicResult.supported, true);
  // Candidates of length 5: 1-2-3-4-5 -> subs at 2 (methyl), 3 (ethyl) => locants [2,3];
  // chain 8-7-3-2-1 -> ethyl(4-5? no 4-5 is on C4): 8(1)-7(2)-3(3)-2(4)-1(5): off-chain 4-5 ethyl at 4? C4 bonded to C5 -> ethyl at locant 4, methyl 6 at 4 -> [4,4].
  // So [2,3] beats [4,4] -> 3-ethyl-2-methylpentane.
  assert.equal(classicResult.name, "3-ethyl-2-methylpentane");
});

test("M2: alkyl, halo, and nitro substituents, multipliers, multiple per carbon, alphabetical order", () => {
  // Halo prefixes on butane chain 1-2-3-4 with halogens added via pure builder.
  let chloroButane = buildFromEdgeList(4, chainPath(4));
  chloroButane = attachFunctionalGroup(chloroButane, 2, "Cl").molecule;
  assert.equal(nameOf(chloroButane), "2-chlorobutane");

  let fButane = buildFromEdgeList(4, chainPath(4));
  fButane = attachFunctionalGroup(fButane, 1, "F").molecule;
  assert.equal(nameOf(fButane), "1-fluorobutane");

  // Multiple substituents on one carbon: 2,2-dibromopropane.
  let dbp = buildFromEdgeList(3, chainPath(3));
  dbp = attachFunctionalGroup(dbp, 2, "Br").molecule;
  dbp = attachFunctionalGroup(dbp, 2, "Br").molecule;
  assert.equal(nameOf(dbp), "2,2-dibromopropane");

  // Different halogens alphabetical: bromo before chloro before fluoro before iodo, nitro.
  let mix = buildFromEdgeList(4, chainPath(4)); // butane
  // C1: nitro; C2: bromo, chloro; C3: iodo, fluoro -> all carbons obey valence 4.
  mix = attachFunctionalGroup(mix, 2, "Br").molecule;
  mix = attachFunctionalGroup(mix, 2, "Cl").molecule;
  mix = attachFunctionalGroup(mix, 3, "I").molecule;
  mix = attachFunctionalGroup(mix, 1, "nitro").molecule;
  mix = attachFunctionalGroup(mix, 3, "F").molecule;
  assert.equal(validateMolecule(mix).valid, true);
  assert.equal(nameOf(mix), "2-bromo-2-chloro-3-fluoro-3-iodo-1-nitrobutane");

  // First-point-of-difference locant set comparison, never sum:
  // {2,2,5} vs {2,3,4}: sums both 9, first point of difference picks [2,2,5] over [2,3,4]!
  assert.ok(compareLocantSets([2, 2, 5], [2, 3, 4]) < 0);
  assert.ok(compareLocantSets([2, 4, 4], [2, 4, 5]) < 0);
  assert.equal(compareLocantSets([3, 1, 2], [1, 2, 3]), 0);

  // Triiodo / tetrafluoro multiplier formatting (locants repeated for same carbon):
  let tetra = buildFromEdgeList(2, [[1, 2]]);
  tetra = attachFunctionalGroup(tetra, 1, "F").molecule;
  tetra = attachFunctionalGroup(tetra, 1, "F").molecule;
  tetra = attachFunctionalGroup(tetra, 2, "F").molecule;
  tetra = attachFunctionalGroup(tetra, 2, "F").molecule;
  assert.equal(nameOf(tetra), "1,1,2,2-tetrafluoroethane");

  // Tri substituent: 1,1,1-triiodopropane.
  let tri = buildFromEdgeList(3, chainPath(3));
  tri = attachFunctionalGroup(tri, 1, "I").molecule;
  tri = attachFunctionalGroup(tri, 1, "I").molecule;
  tri = attachFunctionalGroup(tri, 1, "I").molecule;
  assert.equal(nameOf(tri), "1,1,1-triiodopropane");
});

test("M2: numbering ties resolved alphabetically (first-cited substituent gets lower locant)", () => {
  // Pentane 1..5, bromo on C2, chloro on C4 -> locant sets {2,4} tie in both directions!
  // Tie-break: alphabetically first substituent (bromo) gets lower locant -> 2-bromo-4-chloropentane.
  let m = buildFromEdgeList(5, chainPath(5));
  m = attachFunctionalGroup(m, 2, "Br").molecule;
  m = attachFunctionalGroup(m, 4, "Cl").molecule;
  assert.equal(nameOf(m), "2-bromo-4-chloropentane");

  // Swap so Cl is on C2 and Br on C4 -> numbering from Cl end gives chloro locant 2? No:
  // Br must get lower locant -> Br at C4 becomes C2 from reverse! Then chloro at locant 4, bromo at 2:
  // name still 2-bromo-4-chloropentane.
  let m2 = buildFromEdgeList(5, chainPath(5));
  m2 = attachFunctionalGroup(m2, 4, "Br").molecule;
  m2 = attachFunctionalGroup(m2, 2, "Cl").molecule;
  assert.equal(nameOf(m2), "2-bromo-4-chloropentane");
});

test("M2: §9 structured explanation and highlight sets are derived from real engine results", () => {
  const m = buildFromEdgeList(6, [[1, 2], [2, 3], [3, 4], [4, 5], [2, 6]]);
  let withCl = attachFunctionalGroup(m, 3, "Cl").molecule;
  const result = generateIupacName(withCl);
  assert.equal(result.supported, true);
  assert.equal(result.name, "3-chloro-2-methylpentane");

  const exp = result.explanation;
  assert.equal(exp.steps.length, 10);
  for (let i = 0; i < 10; i += 1) assert.equal(exp.steps[i].step, i + 1);

  assert.equal(exp.structureValidation.valid, true);
  assert.ok(exp.parentChainCandidates.candidateCount >= 2);
  assert.deepEqual(exp.selectedParentChain.atomIds, result.parentChain.atomIds);
  assert.equal(exp.numberingAlternatives.alternatives.length, 2);
  assert.equal(exp.selectedNumbering.locants.length, 5);
  assert.equal(exp.substituents.groupedPrefixes.length, 2);
  assert.equal(exp.multipleBonds.doubleBondCount, 0);
  assert.equal(exp.principalFunctionalGroup.hasSuffixGroup, false);
  assert.equal(exp.nameComponents.components.length, 3);
  assert.equal(exp.finalName.name, "3-chloro-2-methylpentane");

  // Highlight sets.
  assert.deepEqual(result.highlights.parentChain.atomIds, result.parentChain.atomIds);
  assert.ok(result.highlights.branches.atomIds.includes(6));
  assert.ok(result.highlights.branches.atomIds.some((id) => withCl.atoms.find((a) => a.id === id)?.element === "Cl"));
  assert.equal(result.highlights.multipleBonds.bondIds.length, 0);
  assert.deepEqual(result.highlights.numbering.map((n) => n.locant), [1, 2, 3, 4, 5]);

  // Branch atom must NOT be in parent chain highlight set.
  for (const b of result.highlights.branches.atomIds) {
    assert.ok(!result.highlights.parentChain.atomIds.includes(b));
  }
});

test("M2: invalid valency, disconnected mixtures, rings, and long chains are honestly unsupported", () => {
  // Valency > 4: pentavalent carbon.
  let bad = createMolecule();
  for (let i = 1; i <= 5; i += 1) bad = addAtom(bad, { id: i });
  for (const b of [[1, 2], [1, 3], [1, 4], [1, 5]]) bad = addBond(bad, b[0], b[1], 1);
  // Add double bond to one to exceed 4? 4 single bonds = sum 4; add atom 6 double bonded to 1 -> sum 6.
  bad = addAtom(bad, { id: 6 });
  bad = addBond(bad, 1, 6, 2);
  const badResult = generateIupacName(bad);
  assert.equal(badResult.supported, false);
  assert.equal(badResult.code, "INVALID_STRUCTURE");
  assert.ok(badResult.reason.length > 10);

  // Disconnected: two ethane molecules.
  const mixture = buildFromEdgeList(4, [[1, 2], [3, 4]]);
  const mixResult = generateIupacName(mixture);
  assert.equal(mixResult.supported, false);
  assert.equal(mixResult.code, "DISCONNECTED_STRUCTURE");

  // Ring: cyclohexane — not silently named as an open chain.
  const ring = buildFromEdgeList(6, [[1, 2], [2, 3], [3, 4], [4, 5], [5, 6], [6, 1]]);
  const ringResult = generateIupacName(ring);
  assert.equal(ringResult.supported, false);
  assert.equal(ringResult.code, "UNSUPPORTED_RINGS");

  // Chain length 21 > max 20.
  const c21 = buildFromEdgeList(21, chainPath(21));
  assert.equal(generateIupacName(c21).code, "UNSUPPORTED_CHAIN_LENGTH");

  // Unsupported substituent (isobutyl branch -> 4-carbon side chain not in methyl/ethyl/propyl/propan-2-yl).
  // Make chain forced to 5 by FG later; for pure alkane longer chain absorbs branch so branch is only unsupported if chain selection can't absorb it.
  // Test 3-ethyl... etc.: sec-butyl side chain outside propyl? Construct structure where chain is max 6 but side chain complex:
  // Main path 1..6 hexane; at C3 attach branched 3-carbon group? propan-2-yl IS supported. Attach 4-carbon star? A 4-carbon branched branch forces longest chain >= 5 anyway:
  // e.g. C3 attached to tBu-like central? C3 bonded to C7 which has three methyls 8,9,10 (tert-butyl): longest chain through one methyl is 7 -> becomes 3,3-dimethyl... or 5,5? Let's check it's supported & honest either way:
  const tbutyl = buildFromEdgeList(10, [...chainPath(6), [3, 7], [7, 8], [7, 9], [7, 10]]);
  const tbRes = generateIupacName(tbutyl);
  // Longest chain through tert-butyl methyl is 7 carbons -> heptane chain, with ethyl and methyl substituents!
  assert.equal(tbRes.supported, true);
  assert.equal(tbRes.name, "3-ethyl-2,2-dimethylhexane");
});

test("M3: alkenes, alkynes, locant rules (ethene, propene, ethyne, but-1-ene, ...)", () => {
  assert.equal(nameOf(buildFromEdgeList(2, chainPath(2, [1]))), "ethene");
  assert.equal(nameOf(buildFromEdgeList(3, chainPath(3, [1]))), "propene");
  assert.equal(nameOf(buildFromEdgeList(3, chainPath(3, [2]))), "propene");
  assert.equal(nameOf(buildFromEdgeList(2, chainPath(2, [], [1]))), "ethyne");
  assert.equal(nameOf(buildFromEdgeList(3, chainPath(3, [], [1]))), "propyne");
  assert.equal(nameOf(buildFromEdgeList(4, chainPath(4, [1]))), "but-1-ene");
  assert.equal(nameOf(buildFromEdgeList(4, chainPath(4, [2]))), "but-2-ene");
  assert.equal(nameOf(buildFromEdgeList(4, chainPath(4, [], [1]))), "but-1-yne");
  assert.equal(nameOf(buildFromEdgeList(4, chainPath(4, [], [2]))), "but-2-yne");
  assert.equal(nameOf(buildFromEdgeList(5, chainPath(5, [], [2]))), "pent-2-yne");
});

test("M3: multiple double/triple bonds, combined enyne, multipliers, and tie-breaks", () => {
  assert.equal(nameOf(buildFromEdgeList(4, chainPath(4, [1, 3]))), "buta-1,3-diene");
  assert.equal(nameOf(buildFromEdgeList(5, chainPath(5, [1, 3]))), "penta-1,3-diene");
  assert.equal(nameOf(buildFromEdgeList(6, chainPath(6, [1, 3, 5]))), "hexa-1,3,5-triene");
  assert.equal(nameOf(buildFromEdgeList(4, chainPath(4, [], [1, 3]))), "buta-1,3-diyne");
  assert.equal(nameOf(buildFromEdgeList(5, chainPath(5, [], [1, 3]))), "penta-1,3-diyne");
  assert.equal(nameOf(buildFromEdgeList(3, chainPath(3, [1, 2]))), "propa-1,2-diene");

  // Combined en + yne: double bond priority on locant ties.
  assert.equal(nameOf(buildFromEdgeList(5, chainPath(5, [4], [1]))), "pent-1-en-4-yne");
  assert.equal(nameOf(buildFromEdgeList(4, chainPath(4, [3], [1]))), "but-1-en-3-yne");
  // Non-tied multiple locants: {1,5} vs {2,6}? Example hex-1-en-5-yne vs hex-5-en-1-yne -> {1,5} tie -> en at 1.
  assert.equal(nameOf(buildFromEdgeList(6, chainPath(6, [1], [5]))), "hex-1-en-5-yne");
  // Non-tied: hex-1-en-4-yne ({1,4}) vs reverse hex-2-en-5-yne ({2,5}): {1,4} wins even though en is at 1 anyway.
  assert.equal(nameOf(buildFromEdgeList(6, chainPath(6, [1], [4]))), "hex-1-en-4-yne");
  // Case where yn end gives lower combined set: chain 1≡2-3-4-5=6 -> multiple locants forward (en 5, yn 1) = [1,5]; reverse en 1, yn 5 -> [1,5] tie -> en at 1 -> hex-1-en-5-yne!
  assert.equal(nameOf(buildFromEdgeList(6, chainPath(6, [5], [1]))), "hex-1-en-5-yne");
  // Non-tie with yn lower: chain 1=2-3-4≡5-6-7 (hept): forward en 1, yn 4 -> [1,4]; reverse yn 3, en 6 -> [3,6]. [1,4] < [3,6] -> hept-1-en-4-yne.
  assert.equal(nameOf(buildFromEdgeList(7, chainPath(7, [1], [4]))), "hept-1-en-4-yne");
  // Reverse case: chain 1=2-3-4≡5 with extra carbon at end: 1≡2-3-4=5-6 -> forward yn 1, en 4 -> [1,4]; reverse en 2, yn 5 -> [2,5]. Forward [1,4] wins -> hex-4-en-1-yne? En locants [4], yn locants [1] -> hex-4-en-1-yne.
  assert.equal(nameOf(buildFromEdgeList(6, chainPath(6, [4], [1]))), "hex-4-en-1-yne");

  // Parent chain selection: chain with maximum multiple bonds chosen over longer saturated chain.
  // Longest path with 2 double bonds = 4 carbons (1=2-3=4); longer alkane path = 6 carbons via saturated arms.
  // Build C2 and C3 central alkene (2=3), C1 bonded to 2 (methyl? no double 1=2): C1=C2-C3=C4 with C2 also bonded to C5-C6-C7 saturated chain?
  // Make C2 bonded to methyl 5? Simpler: chain A: 1-2=3-4=5-6 (C1-C6 length 6 has 2 C=C anyway).
  // Use branched: central C1 with two arms: arm A length 3 saturated (2-3-4), arm B has C=C (5=6-7 with C5 attached to C1? then C1-C5=C6-C7 length 4 with 1 double).
  // Branched tree where longest chain (6 C) has 0 double bonds, but another chain (5 C) has 2 double bonds:
  // Chain 1-2-3-4-5-6 all single; extra atom 7 attached to C2 with bond 2=7? If 7 terminal =CH2, path 7=2-3-4-5-6 has 5 carbons and 1 double bond vs 6 single bonds -> multiple-bond-count (1 > 0) wins -> pent-1-ene chain? Chain 7=2-3-4-5-6 has length 5, en at 1 -> pent-1-ene with methyl? C1 attached to C2 (locant 2? chain 7(1)=2(2)-3(3)-4(4)-5(5)-6(6): off-chain C1 on locant 2 is methyl!) -> 2-methylpent-1-ene? Actually IUPAC says chain must contain max number of double bonds even if shorter -> 2-methylpent-1-ene IS correct IUPAC for CH2=C(CH3)CH2CH2CH3? Wait CH2=C(CH3)CH2CH2CH3 longest chain containing C=C is 5 carbons (C1=C2-C3-C4-C5) — yes! Name IS 2-methylpent-1-ene (and 1-methylbut-1-ene? No, 2-methylpent-1-ene). Great real example:
  // Chain 1-2-3-4-5 (5 carbons, 0 en) ties in length with chain 6=2-3-4-5 (5 carbons, 1 en).
  // Multiple-bond criterion separates them before chain length: 2-methylpent-1-ene.
  const mb2 = buildFromEdgeList(6, [[1, 2], [2, 3], [3, 4], [4, 5], [2, 6, 2]]);
  assert.equal(nameOf(mb2), "2-methylpent-1-ene");
  const mbRes = generateIupacName(mb2);
  const rejectedUnsat = mbRes.explanation.parentChainCandidates.rejectedAlternatives;
  assert.ok(rejectedUnsat.some((r) => r.lostAtCriterion === "scope-representability"));
  assert.ok(rejectedUnsat.some((r) => r.lostAtCriterion === "multiple-bond-count" || r.lostAtCriterion === "scope-representability" || r.lostAtCriterion === "equivalent-name"));
});

test("M3: multiple bond highlights and substituent combinations", () => {
  // 4-methylpent-1-ene: chain 1=2-3-4-5 with methyl 6 on C4.
  const m = buildFromEdgeList(6, [[1, 2, 2], [2, 3, 1], [3, 4, 1], [4, 5, 1], [4, 6, 1]]);
  const res = generateIupacName(m);
  assert.equal(res.supported, true);
  assert.equal(res.name, "4-methylpent-1-ene");
  assert.deepEqual(res.highlights.multipleBonds.bondIds.length, 1);
  assert.ok(res.highlights.parentChain.bondIds.includes(res.highlights.multipleBonds.bondIds[0]));
  assert.ok(res.highlights.branches.atomIds.includes(6));

  // Halogenated alkyne: 1-bromobut-2-yne (Br on C1 of but-2-yne chain 1-2≡3-4 -> locants: yn 2 both ways; substituent Br at 1 vs 4 -> Br at 1).
  let b = buildFromEdgeList(4, chainPath(4, [], [2]));
  b = attachFunctionalGroup(b, 1, "Br").molecule;
  assert.equal(nameOf(b), "1-bromobut-2-yne");
});

test("M4: initial functional group scope and §19 cases", () => {
  const carbonylO = (m, c) => attachFunctionalGroup(m, c, "oxo").molecule;
  const hydroxyl = (m, c) => attachFunctionalGroup(m, c, "oh").molecule;

  // Ethanol: C1-C2 + OH on C1.
  assert.equal(nameOf(hydroxyl(buildFromEdgeList(2, chainPath(2)), 1)), "ethanol");
  // Methanol.
  assert.equal(nameOf(hydroxyl(buildFromEdgeList(1, []), 1)), "methanol");
  // Propan-1-ol and Propan-2-ol.
  assert.equal(nameOf(hydroxyl(buildFromEdgeList(3, chainPath(3)), 1)), "propan-1-ol");
  assert.equal(nameOf(hydroxyl(buildFromEdgeList(3, chainPath(3)), 2)), "propan-2-ol");

  // Ethanal: C1-C2 with =O on C1 (terminal carbonyl C has 1 C neighbour + 1 H -> CHO).
  assert.equal(nameOf(carbonylO(buildFromEdgeList(2, chainPath(2)), 1)), "ethanal");
  assert.equal(nameOf(carbonylO(buildFromEdgeList(3, chainPath(3)), 1)), "propanal");
  // Formaldehyde (methanal): single C with =O.
  assert.equal(nameOf(carbonylO(buildFromEdgeList(1, []), 1)), "methanal");
  // 2-methylpropanal: CHO(1)-CH(2)(CH3)-CH3(3) with extra methyl 4 on C2.
  const mpal = buildFromEdgeList(4, [[1, 2], [2, 3], [2, 4]]);
  assert.equal(nameOf(carbonylO(mpal, 1)), "2-methylpropanal");

  // Propanone: C1-C2-C3 with =O on C2.
  assert.equal(nameOf(carbonylO(buildFromEdgeList(3, chainPath(3)), 2)), "propanone");
  // Butan-2-one and pentan-3-one (locant kept for N >= 4).
  assert.equal(nameOf(carbonylO(buildFromEdgeList(4, chainPath(4)), 2)), "butan-2-one");
  assert.equal(nameOf(carbonylO(buildFromEdgeList(4, chainPath(4)), 3)), "butan-2-one");
  assert.equal(nameOf(carbonylO(buildFromEdgeList(5, chainPath(5)), 3)), "pentan-3-one");
  assert.equal(nameOf(carbonylO(buildFromEdgeList(5, chainPath(5)), 2)), "pentan-2-one");

  // Ethanoic acid: C1(=O)(OH)-C2.
  let acid2 = carbonylO(buildFromEdgeList(2, chainPath(2)), 1);
  acid2 = hydroxyl(acid2, 1);
  assert.equal(validateMolecule(acid2).valid, true);
  const acidRes = generateIupacName(acid2);
  assert.equal(acidRes.supported, true);
  assert.equal(acidRes.name, "ethanoic acid");
  assert.equal(acidRes.functionalGroups.principalClassId, "carboxylic_acid");
  // Ensure OH of COOH is NOT double-counted as an alcohol prefix.
  assert.equal(acidRes.substituentGroups.length, 0);

  let acid3 = carbonylO(buildFromEdgeList(3, chainPath(3)), 1);
  acid3 = hydroxyl(acid3, 1);
  assert.equal(nameOf(acid3), "propanoic acid");

  // Functional group identification on Lab engine results.
  const fg = identifyFunctionalGroups(acid2);
  assert.equal(fg.groups.length, 1);
  assert.equal(fg.groups[0].groupId, "carboxylic_acid");
});

test("M4: principal group priority COOH > CHO > ketone > OH and prefix citation of lower groups", () => {
  // HO-CH2-CH2-CHO -> aldehyde wins, OH cited as hydroxy at C3 -> 3-hydroxypropanal.
  let a = attachFunctionalGroup(buildFromEdgeList(3, chainPath(3)), 1, "oxo").molecule; // C1 = CHO
  a = attachFunctionalGroup(a, 3, "oh").molecule;
  assert.equal(nameOf(a), "3-hydroxypropanal");

  // HO-CH2-COOH -> 2-hydroxyethanoic acid.
  let b = attachFunctionalGroup(buildFromEdgeList(2, chainPath(2)), 1, "oxo").molecule;
  b = attachFunctionalGroup(b, 1, "oh").molecule; // COOH at C1
  b = attachFunctionalGroup(b, 2, "oh").molecule; // OH at C2
  assert.equal(nameOf(b), "2-hydroxyethanoic acid");

  // CH3-CO-CH2-CH2-OH -> 4-hydroxybutan-2-one.
  let c = buildFromEdgeList(4, chainPath(4));
  c = attachFunctionalGroup(c, 2, "oxo").molecule;
  c = attachFunctionalGroup(c, 4, "oh").molecule;
  assert.equal(nameOf(c), "4-hydroxybutan-2-one");

  // CH3-CO-CH2-COOH -> 3-oxobutanoic acid.
  let d = buildFromEdgeList(4, chainPath(4));
  d = attachFunctionalGroup(d, 3, "oxo").molecule;
  d = attachFunctionalGroup(d, 1, "oxo").molecule;
  d = attachFunctionalGroup(d, 1, "oh").molecule;
  assert.equal(nameOf(d), "3-oxobutanoic acid");

  // Chain selection must include principal suffix group even over a longer hydrocarbon chain:
  // C1(CHO)-C2-C3-C4 with branch C2-C5-C6-C7-C8 (butyl? longest chain without CHO could be longer).
  // Make chain C1(CHO)-C2-C3 (propanal) vs path C5-C4-C3-C2-C1? Let's construct:
  // C1=O (CHO) bonded to C2; C2 bonded to C3 and C4; C3-C5-C6 (chain length C1-C2-C3-C5-C6 = 5 includes CHO).
  // Use alcohol: HO-C1-C2-C3-C4 (4 carbons with OH) and branch C2-C5-C6-C7-C8-C9 (5 more carbons):
  // Longest overall chain C9-C8-C7-C6-C5-C2-C1 has length 7 and contains C1(OH)! Need branch off C2 not leading through C1.
  // Structure: C1(OH) bonded to C2; C2 bonded to C3-C4-C5-C6-C7 (5-carbon tail). Chain C1-C2-C3-C4-C5 has length 5 and contains OH;
  // chain C7-C6-C5-C4-C3-C2... to C1 has length 7 and contains OH too. To exclude OH from longest chain, branch FROM C1's carbon? C1(OH) bonded to two different carbon chains:
  // C1 bonded to C2 (methyl) and C3; C3-C4-C5-C6-C7 (5 carbons). Chain C7..C3-C1-C2 has length 7 and includes C1(OH)! Any chain from C2 side through C1 to C7 includes C1.
  // Need OH carbon NOT on the longest carbon path: OH on a branch carbon!
  // E.g. pentane chain C1..C5 (5 carbons), with C2 bonded to C6 which carries OH and methyl C7-C8? If OH on C6 and C6 bonded to C7-C8, chain C1-C2-C6-C7-C8 is length 5 with OH? C1(1)-C2(2)-C6(3)-C7(4)-C8(5) includes C6!
  // Construct: main chain C1-C2-C3-C4-C5-C6 (hexane, 6 C) with C3 bonded to C7 which carries OH and C8-C9 ethyl? Then path C1-C2-C3-C7-C8-C9 has length 6 too, and contains OH.
  // True exclusion case: star-like — C1(OH) attached to C2 where C2 is central of two 3-carbon arms: C2 bonded to C3-C4 (ethyl) and C5-C6-C7? Any path through C1(OH) ends at C1. Path C4-C3-C2-C5-C6-C7 has 6 carbons and does NOT contain C1!
  // Graph: C1 bonded to C2 (C1 has OH); C2 bonded to C3 and C5; C3-C4; C5-C6-C7.
  // Longest paths: C4-C3-C2-C5-C6-C7 (length 6, no OH!) vs C1-C2-C5-C6-C7 (length 5, has OH).
  // Principal group count criterion (1 > 0) must pick C1-C2-C5-C6-C7 (pentan-5-ol? locant 1 from OH end: pentan-1-ol chain C1(OH)(1)-C2(2)-C5(3)-C6(4)-C7(5) with ethyl branch (C3-C4) at locant 3!) -> 3-ethylpentan-1-ol!
  const graph = buildFromEdgeList(7, [[1, 2], [2, 3], [3, 4], [2, 5], [5, 6], [6, 7]]);
  const withOh = attachFunctionalGroup(graph, 1, "oh").molecule;
  assert.equal(nameOf(withOh), "2-ethylpentan-1-ol");
});

test("M4: unsaturated functional groups and suffix locant placement", () => {
  // Acrylic acid CH2=CH-COOH: C1 carboxyl carbon, C2=C3 double bond -> prop-2-enoic acid.
  const acid = buildFromEdgeList(3, [[1, 2], [2, 3, 2]]);
  let acrylic = attachFunctionalGroup(acid, 1, "oxo").molecule;
  acrylic = attachFunctionalGroup(acrylic, 1, "oh").molecule;
  assert.equal(nameOf(acrylic), "prop-2-enoic acid");

  // Allyl alcohol CH2=CH-CH2OH -> prop-2-en-1-ol.
  let allyl = buildFromEdgeList(3, [[1, 2, 1], [2, 3, 2]]); // C1 is CH2OH (single bonded to C2), C2=C3
  allyl = attachFunctionalGroup(allyl, 1, "oh").molecule;
  assert.equal(nameOf(allyl), "prop-2-en-1-ol");

  // Acrolein CH2=CH-CHO -> prop-2-enal (en locant 2 explicitly kept).
  let acrolein = buildFromEdgeList(3, [[1, 2, 1], [2, 3, 2]]);
  acrolein = attachFunctionalGroup(acrolein, 1, "oxo").molecule;
  assert.equal(nameOf(acrolein), "prop-2-enal");

  // Pent-4-en-2-one: CH3-CO-CH2-CH=CH2 -> chain C1-C2(=O)-C3-C4=C5 -> pent-4-en-2-one? Locants suffix [2] vs reverse [4] -> suffix wins [2], en locant 4 -> pent-4-en-2-one!
  let ketone = buildFromEdgeList(5, [[1, 2], [2, 3], [3, 4], [4, 5, 2]]);
  ketone = attachFunctionalGroup(ketone, 2, "oxo").molecule;
  assert.equal(nameOf(ketone), "pent-4-en-2-one");

  // Substituted propene without suffix keeps explicit en locant: 2-methylprop-1-ene.
  const mp = buildFromEdgeList(4, [[1, 2, 2], [2, 3], [2, 4]]);
  assert.equal(nameOf(mp), "2-methylprop-1-ene");
});

test("M4: unsupported naming cases outside scope are reported honestly, never misnamed", () => {
  // Diol: ethane-1,2-diol -> multiple suffix groups unsupported.
  let diol = buildFromEdgeList(2, chainPath(2));
  diol = attachFunctionalGroup(diol, 1, "oh").molecule;
  diol = attachFunctionalGroup(diol, 2, "oh").molecule;
  const diolRes = generateIupacName(diol);
  assert.equal(diolRes.supported, false);
  assert.equal(diolRes.code, "UNSUPPORTED_MULTIPLE_SUFFIX_GROUPS");

  // Ether: C-O-C -> unsupported functional group.
  let ether = buildFromEdgeList(3, [[1, 3], [3, 2]]);
  // replace bond 3-2 with O? Construct C1-O3-C2 explicitly:
  let eth = createMolecule();
  eth = addAtom(eth, { id: 1, element: "C" });
  eth = addAtom(eth, { id: 2, element: "C" });
  eth = addAtom(eth, { id: 3, element: "O" });
  eth = addBond(eth, 1, 3, 1);
  eth = addBond(eth, 3, 2, 1);
  void ether;
  const etherRes = generateIupacName(eth);
  assert.equal(etherRes.supported, false);
  assert.equal(etherRes.code, "UNSUPPORTED_FUNCTIONAL_GROUP");

  // Ester-like R-C(=O)-O-C (acyl-oxygen carbon with two carbon bonds? C bonded to =O, O-C, C -> our classifier flags UNSUPPORTED_CARBONYL or UNSUPPORTED_OXYGEN_GROUP).
  let ester = buildFromEdgeList(3, [[1, 3]]);
  ester = addAtom(ester, { id: 4, element: "C" });
  ester = addBond(ester, 3, 4, 1);
  ester = attachFunctionalGroup(ester, 1, "oxo").molecule;
  ester = attachFunctionalGroup(ester, 1, "oh").molecule; // adds another OH? C1 already has =O, C3, and bond to new O...
  void ester;
  // Build clean methyl ethanoate CH3-C(=O)-O-CH3:
  let me = createMolecule();
  for (let i = 1; i <= 2; i++) me = addAtom(me, { id: i, element: "C" });
  me = addAtom(me, { id: 3, element: "O" });
  me = addAtom(me, { id: 4, element: "O" });
  me = addAtom(me, { id: 5, element: "C" });
  me = addBond(me, 1, 2, 1);
  me = addBond(me, 1, 3, 2);
  me = addBond(me, 1, 4, 1);
  me = addBond(me, 4, 5, 1);
  const esterRes = generateIupacName(me);
  assert.equal(esterRes.supported, false);
  assert.ok(["UNSUPPORTED_FUNCTIONAL_GROUP", "INVALID_STRUCTURE"].includes(esterRes.code), esterRes.code);
  assert.ok(validateMolecule(me).valid, "methyl ethanoate is valency-valid in graph engine, but outside naming FG scope");
});
