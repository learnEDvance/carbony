/**
 * Topological graph algorithms shared by validation, calculations, and layout.
 * Pure functions with no DOM or UI dependencies.
 */

export function keyOf(id) {
  return String(id);
}

/**
 * Adjacency map keyed by String(atom.id). Self-loops and bonds pointing to missing
 * atoms are excluded from traversal (validation.js reports them separately).
 */
export function buildAdjacency(molecule) {
  const adjacency = new Map();
  const atoms = molecule?.atoms ?? [];
  const bonds = molecule?.bonds ?? [];
  const known = new Set(atoms.map((atom) => keyOf(atom.id)));

  for (const atom of atoms) {
    adjacency.set(keyOf(atom.id), { id: atom.id, neighbours: [] });
  }

  for (const bond of bonds) {
    const fromKey = keyOf(bond.from);
    const toKey = keyOf(bond.to);
    if (fromKey === toKey || !known.has(fromKey) || !known.has(toKey)) continue;
    adjacency.get(fromKey).neighbours.push({ id: bond.to, bondId: bond.id, order: bond.order });
    adjacency.get(toKey).neighbours.push({ id: bond.from, bondId: bond.id, order: bond.order });
  }

  return adjacency;
}

/**
 * Connected components in deterministic atom-array order. Each component is an
 * array of original atom IDs (isolated atoms each form a component of size 1).
 */
export function connectedComponents(molecule) {
  const adjacency = buildAdjacency(molecule);
  const visited = new Set();
  const components = [];

  for (const atom of molecule?.atoms ?? []) {
    const startKey = keyOf(atom.id);
    if (visited.has(startKey)) continue;

    const queue = [startKey];
    visited.add(startKey);
    const component = [];

    while (queue.length > 0) {
      const currentKey = queue.shift();
      const entry = adjacency.get(currentKey);
      component.push(entry.id);
      for (const neighbour of entry.neighbours) {
        const neighbourKey = keyOf(neighbour.id);
        if (!visited.has(neighbourKey)) {
          visited.add(neighbourKey);
          queue.push(neighbourKey);
        }
      }
    }

    components.push(component);
  }

  return components;
}

/**
 * Topological ring count (cyclomatic number): E - V + C for the whole graph.
 * Each C–C connection (regardless of bond order) is one sigma-framework edge.
 */
export function countRings(molecule) {
  const atoms = molecule?.atoms ?? [];
  const bonds = molecule?.bonds ?? [];
  const known = new Set(atoms.map((atom) => keyOf(atom.id)));
  const edges = bonds.filter(
    (bond) =>
      keyOf(bond.from) !== keyOf(bond.to) &&
      known.has(keyOf(bond.from)) &&
      known.has(keyOf(bond.to))
  ).length;
  const components = connectedComponents(molecule).length;
  return Math.max(0, edges - atoms.length + components);
}

/**
 * If bond `bondId` lies on at least one cycle, returns the shortest such ring as
 * `{ ringSize, atomIds, bondId }`; otherwise returns null.
 */
export function findBondRing(molecule, bondId) {
  const bond = (molecule?.bonds ?? []).find((item) => String(item.id) === String(bondId));
  if (!bond) return null;

  const startKey = keyOf(bond.from);
  const targetKey = keyOf(bond.to);
  if (startKey === targetKey) return { ringSize: 1, atomIds: [bond.from], bondId: bond.id };

  const adjacency = buildAdjacency(molecule);
  const previous = new Map([[startKey, null]]);
  const queue = [startKey];

  while (queue.length > 0) {
    const current = queue.shift();
    if (current === targetKey) break;
    for (const neighbour of adjacency.get(current)?.neighbours ?? []) {
      if (String(neighbour.bondId) === String(bondId)) continue;
      const nextKey = keyOf(neighbour.id);
      if (!previous.has(nextKey)) {
        previous.set(nextKey, current);
        queue.push(nextKey);
      }
    }
  }

  if (!previous.has(targetKey)) return null;

  const pathKeys = [];
  for (let cursor = targetKey; cursor !== null; cursor = previous.get(cursor)) {
    pathKeys.unshift(cursor);
  }

  const atomIds = pathKeys.map((idKey) => adjacency.get(idKey).id);
  return { ringSize: atomIds.length, atomIds, bondId: bond.id };
}
