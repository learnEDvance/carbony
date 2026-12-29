/**
 * Curriculum and roadmap metadata.
 * Status labels strictly follow the implemented / partially implemented / planned /
 * unsupported distinction required by the project instructions.
 */

export const MILESTONES = Object.freeze([
  {
    number: 1,
    title: "Foundation",
    status: "implemented",
    summary:
      "Application shell, molecular graph, SVG canvas, add/delete/connect carbons, bond orders, rings, valency validation, implicit H, formula, undo/redo.",
  },
  {
    number: 2,
    title: "Basic naming",
    status: "planned",
    summary: "Molecular formula integration in naming, straight parent chains, alkanes, alkyl branches, numbering, explanations.",
  },
  {
    number: 3,
    title: "Unsaturation",
    status: "planned",
    summary: "Alkene and alkyne IUPAC names, multiple bonds, numbering tie-breakers.",
  },
  {
    number: 4,
    title: "Functional groups",
    status: "planned",
    summary: "Functional group registry and priority for alcohol, aldehyde, ketone, and carboxylic acid.",
  },
  {
    number: 5,
    title: "Reverse naming",
    status: "planned",
    summary: "Tokenise and parse supported IUPAC names into validated graphs with round-trip equivalence tests.",
  },
  {
    number: 6,
    title: "Practice",
    status: "planned",
    summary: "Scope-safe random question generation, partial credit, hints, six difficulty levels, progress tracking.",
  },
  {
    number: 7,
    title: "Expansion",
    status: "planned",
    summary: "Isomerism, electronic effects, reaction intermediates, hydrocarbon modules, reaction playground.",
  },
  {
    number: 8,
    title: "Deployment & offline",
    status: "planned",
    summary: "Cross-browser and mobile verification matrix, offline service-worker caching, production GitHub Pages release.",
  },
]);

export const CURRICULUM_GROUPS = Object.freeze([
  {
    id: "basic-principles",
    title: "Basic Principles and Techniques of Organic Chemistry",
    note: "Full guided lessons are planned. Where marked, the current molecular editor already lets you explore the underlying structures hands-on.",
    topics: [
      { name: "Carbon tetravalency", status: "planned", labConnection: "Enforced live in the Lab: bond-order sum ≤ 4 per carbon." },
      { name: "Covalent bonding", status: "planned", labConnection: "Single, double, and triple C–C bonds in the Lab." },
      { name: "Structural representations (displayed, condensed, skeletal)", status: "planned", labConnection: "Displayed structural and skeletal SVG views in the Lab." },
      { name: "Classification of organic compounds (open chain vs cyclic)", status: "planned", labConnection: "Acyclic chains and carbocyclic rings supported in the Lab." },
      { name: "Functional groups", status: "planned", labConnection: "Heteroatom functional groups are planned for Milestone 4 (unsupported in M1)." },
      { name: "Homologous series", status: "planned", labConnection: "Formula trends across homologues visible in the Lab." },
      { name: "IUPAC nomenclature", status: "planned", labConnection: "Planned for Milestones 2–5; deliberately not started in M1." },
      { name: "Structural isomerism", status: "planned", labConnection: "You can build isomers by hand (e.g. C₄H₁₀ chain vs branched); guided module planned." },
      { name: "Electronic effects (inductive, resonance, hyperconjugation)", status: "planned", labConnection: null },
      { name: "Bond fission (homolytic and heterolytic)", status: "planned", labConnection: null },
      { name: "Reaction intermediates (carbocations, carbanions, free radicals)", status: "planned", labConnection: "Charged species and radicals are unsupported in M1's neutral scope." },
      { name: "Electrophiles and nucleophiles", status: "planned", labConnection: null },
      { name: "Organic reaction types", status: "planned", labConnection: null },
    ],
  },
  {
    id: "hydrocarbons",
    title: "Hydrocarbons",
    note: "Carbon-only skeletons (alkanes, alkenes, alkynes, non-aromatic rings) can already be constructed and analysed for formula and unsaturation in the Lab.",
    topics: [
      { name: "Alkanes — structure and general formula", status: "planned", labConnection: "Build acyclic alkane skeletons and verify CₙH₂ₙ₊₂ in the Lab." },
      { name: "Alkanes — preparation and properties", status: "planned", labConnection: null },
      { name: "Combustion reactions", status: "planned", labConnection: null },
      { name: "Substitution reactions", status: "planned", labConnection: null },
      { name: "Alkenes — structure and unsaturation", status: "planned", labConnection: "Build C=C bonds and polyenes; check formula and DoU." },
      { name: "Addition reactions", status: "planned", labConnection: null },
      { name: "Markovnikov's rule", status: "planned", labConnection: null },
      { name: "Alkynes — structure and bonding", status: "planned", labConnection: "Build acyclic C≡C bonds (cyclic triple bonds are unsupported)." },
      { name: "Acidity of alkynes", status: "planned", labConnection: null },
      { name: "Aromatic hydrocarbons and benzene", status: "planned", labConnection: "Alternating-bond hexagon sketches are graphically possible, but aromaticity/Kekulé delocalization is not modeled in M1." },
      { name: "Electrophilic substitution on benzene", status: "planned", labConnection: null },
    ],
  },
]);
