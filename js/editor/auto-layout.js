/**
 * Deterministic 2D layout for molecular graphs.
 * Visual coordinates only: never touches molecule atoms, bonds, or orders.
 *
 * Produces zigzag carbon chains (~120° angles), open branches, and relaxed rings,
 * and separates disconnected components cleanly.
 */

import { connectedComponents, keyOf, countRings } from "../chemistry/graph.js";

const BOND_LENGTH = 96;

export function computeAutoLayout(molecule, { bondLength = BOND_LENGTH } = {}) {
  const atoms = molecule?.atoms ?? [];
  const bonds = molecule?.bonds ?? [];
  const positions = {};
  if (atoms.length === 0) return positions;

  const components = connectedComponents(molecule);
  const localBoxes = [];

  for (const component of components) {
    const idSet = new Set(component.map(keyOf));
    const localBonds = bonds.filter(
      (bond) => idSet.has(keyOf(bond.from)) && idSet.has(keyOf(bond.to))
    );
    const localMolecule = { atoms: component.map((id) => ({ id })), bonds: localBonds };
    const adjacency = buildLocalAdjacency(localMolecule, component);
    const orderIndex = new Map(component.map((id, index) => [keyOf(id), index]));

    let layoutMap;
    if (component.length === 1) {
      layoutMap = new Map([[keyOf(component[0]), { x: 0, y: 0 }]]);
    } else {
      const cycles = countRings(localMolecule) > 0 ? findChordlessCycles(component, adjacency, orderIndex) : [];
      const seeds = [createZigzagSeed(component, adjacency, orderIndex, bondLength)];
      if (cycles.length > 0) {
        seeds.push(createRingSeed(component, adjacency, cycles, orderIndex, bondLength));
        seeds.push(...createTutteSeeds(component, adjacency, cycles, orderIndex, bondLength));
      }

      let best = null;
      let bestCost = Infinity;
      for (const seed of seeds) {
        const candidate = refineWithBestTracking(component, adjacency, localBonds, seed, bondLength);
        const cost = layoutCost(component, localBonds, candidate, bondLength);
        if (Number.isFinite(cost) && cost < bestCost - 1e-6) {
          bestCost = cost;
          best = candidate;
        }
      }
      // Deterministic untangle passes for bridged/polycyclic skeletons that settled
      // into crossed local minima (planar carbon skeletons admit 0-crossing layouts).
      if (bestCost >= 1e7) {
        best = untangleCrossings(component, adjacency, localBonds, best, bondLength, bestCost).positions;
      }
      layoutMap = best;
    }

    // Normalize each component's bounding box to (0, 0).
    const coords = [...layoutMap.values()];
    const minX = Math.min(...coords.map((point) => point.x));
    const minY = Math.min(...coords.map((point) => point.y));
    for (const point of layoutMap.values()) {
      point.x = round2(point.x - minX);
      point.y = round2(point.y - minY);
    }

    const xs = [...layoutMap.values()].map((point) => point.x);
    const ys = [...layoutMap.values()].map((point) => point.y);
    localBoxes.push({
      component,
      layoutMap,
      width: Math.max(...xs) - Math.min(...xs) + 70,
      height: Math.max(...ys) - Math.min(...ys) + 70,
    });
  }

  // Pack component bounding boxes into rows (deterministic shelf packing).
  const gapX = 150;
  const gapY = 120;
  const maxRowWidth = 680;
  const rows = [];
  let currentRow = [];
  let currentWidth = 0;

  for (const box of localBoxes) {
    const candidateWidth = currentRow.length === 0 ? box.width : currentWidth + gapX + box.width;
    if (currentRow.length > 0 && candidateWidth > maxRowWidth) {
      rows.push(currentRow);
      currentRow = [box];
      currentWidth = box.width;
    } else {
      currentRow.push(box);
      currentWidth = candidateWidth;
    }
  }
  if (currentRow.length > 0) rows.push(currentRow);

  let rowY = 0;
  const placedBoxes = [];
  for (const row of rows) {
    let rowX = 0;
    let rowHeight = 0;
    for (const box of row) {
      placedBoxes.push({ box, offsetX: rowX, offsetY: rowY });
      rowX += box.width + gapX;
      rowHeight = Math.max(rowHeight, box.height);
    }
    rowY += rowHeight + gapY;
  }

  const allPoints = [];
  for (const { box, offsetX, offsetY } of placedBoxes) {
    for (const [idKey, point] of box.layoutMap) {
      const atomId = box.component.find((id) => keyOf(id) === idKey);
      const placed = { x: point.x + offsetX, y: point.y + offsetY };
      positions[atomId] = placed;
      allPoints.push(placed);
    }
  }

  // Center the whole drawing on (0, 0).
  const centerX = (Math.min(...allPoints.map((p) => p.x)) + Math.max(...allPoints.map((p) => p.x))) / 2;
  const centerY = (Math.min(...allPoints.map((p) => p.y)) + Math.max(...allPoints.map((p) => p.y))) / 2;
  for (const id of Object.keys(positions)) {
    positions[id] = {
      x: round2(positions[id].x - centerX),
      y: round2(positions[id].y - centerY),
    };
  }

  return positions;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function buildLocalAdjacency(localMolecule, component) {
  const adjacency = new Map(component.map((id) => [keyOf(id), []]));
  for (const bond of localMolecule.bonds) {
    const from = keyOf(bond.from);
    const to = keyOf(bond.to);
    if (from === to || !adjacency.has(from) || !adjacency.has(to)) continue;
    adjacency.get(from).push(to);
    adjacency.get(to).push(from);
  }
  return adjacency;
}

function bfsFarthest(startKey, adjacency) {
  const distance = new Map([[startKey, 0]]);
  const previous = new Map([[startKey, null]]);
  const queue = [startKey];
  let farthest = startKey;

  while (queue.length > 0) {
    const current = queue.shift();
    if (distance.get(current) > distance.get(farthest)) farthest = current;
    for (const next of adjacency.get(current) ?? []) {
      if (!distance.has(next)) {
        distance.set(next, distance.get(current) + 1);
        previous.set(next, current);
        queue.push(next);
      }
    }
  }

  return { farthest, previous };
}

function findDiameterPath(component, adjacency) {
  const first = keyOf(component[0]);
  const firstPass = bfsFarthest(first, adjacency);
  const secondPass = bfsFarthest(firstPass.farthest, adjacency);
  const path = [];
  for (let cursor = secondPass.farthest; cursor !== null; cursor = secondPass.previous.get(cursor)) {
    path.unshift(cursor);
  }
  return path;
}

function createZigzagSeed(component, adjacency, orderIndex, bondLength) {
  const path = findDiameterPath(component, adjacency);
  const points = new Map();
  const dx = bondLength * Math.cos(Math.PI / 6);
  const dy = (bondLength * Math.sin(Math.PI / 6)) / 2;

  path.forEach((idKey, index) => {
    points.set(idKey, { x: index * dx, y: (index % 2 === 0 ? -1 : 1) * dy });
  });

  const queue = [...path];
  while (queue.length > 0) {
    const parentKey = queue.shift();
    const parent = points.get(parentKey);
    const neighbours = [...(adjacency.get(parentKey) ?? [])].sort(
      (a, b) => orderIndex.get(a) - orderIndex.get(b)
    );

    for (const childKey of neighbours) {
      if (points.has(childKey)) continue;
      const angle = largestGapDirection(parent, parentKey, points, adjacency);
      points.set(childKey, {
        x: parent.x + Math.cos(angle) * bondLength,
        y: parent.y + Math.sin(angle) * bondLength,
      });
      queue.push(childKey);
    }
  }

  // Fallback for any node not reached (should not happen within a component).
  for (const id of component) {
    const key = keyOf(id);
    if (!points.has(key)) points.set(key, { x: 0, y: 0 });
  }

  return points;
}

function largestGapDirection(parentPoint, parentKey, points, adjacency) {
  const angles = [];
  for (const neighbourKey of adjacency.get(parentKey) ?? []) {
    if (!points.has(neighbourKey)) continue;
    const other = points.get(neighbourKey);
    angles.push(Math.atan2(other.y - parentPoint.y, other.x - parentPoint.x));
  }

  if (angles.length === 0) return -Math.PI / 2;

  angles.sort((a, b) => a - b);
  let bestGap = -1;
  let bestAngle = angles[0] + Math.PI;

  for (let i = 0; i < angles.length; i += 1) {
    const current = angles[i];
    const next = i + 1 < angles.length ? angles[i + 1] : angles[0] + 2 * Math.PI;
    const gap = next - current;
    if (gap > bestGap + 1e-9) {
      bestGap = gap;
      bestAngle = current + gap / 2;
    }
  }

  return bestAngle;
}

/**
 * Enumerates chordless (induced) simple cycles up to 16 atoms, deterministically.
 * Chordless cycles correspond to the actual rings a chemist draws (e.g. both 6-rings
 * of decalin), rather than non-perimeter combinations of them.
 */
function findChordlessCycles(component, adjacency, orderIndex, maxLength = 16) {
  const sortedKeys = [...component].map(keyOf).sort((a, b) => orderIndex.get(a) - orderIndex.get(b));
  const rank = (key) => orderIndex.get(key);
  const neighbourSets = new Map(
    sortedKeys.map((key) => [key, new Set(adjacency.get(key) ?? [])])
  );
  const cycles = [];
  const MAX_FOUND = 64;

  for (const start of sortedKeys) {
    if (cycles.length >= MAX_FOUND) break;
    const startRank = rank(start);

    const walk = (path) => {
      if (cycles.length >= MAX_FOUND || path.length > maxLength) return;
      const last = path[path.length - 1];
      const neighbours = [...neighbourSets.get(last)].sort((a, b) => rank(a) - rank(b));

      for (const next of neighbours) {
        if (next === start && path.length >= 3) {
          // Enforce one canonical orientation per undirected cycle (including triangles).
          if (rank(path[1]) > rank(path[path.length - 1])) continue;
          cycles.push([...path]);
          continue;
        }
        if (path.length >= maxLength) continue;
        if (rank(next) < startRank || path.includes(next)) continue;

        // Chordless check: in prospective cycle [start, ..., last, next], the edges
        // next-last and next-start are cycle edges, not chords. `next` must not be
        // adjacent to any INTERNAL path vertex path[1 .. length-2].
        let hasChord = false;
        for (let i = 1; i < path.length - 1; i += 1) {
          if (neighbourSets.get(next).has(path[i])) {
            hasChord = true;
            break;
          }
        }
        if (hasChord) continue;
        path.push(next);
        walk(path);
        path.pop();
      }
    };

    walk([start]);
  }

  return cycles.sort((a, b) => {
    if (a.length !== b.length) return a.length - b.length;
    for (let i = 0; i < a.length; i += 1) {
      const diff = rank(a[i]) - rank(b[i]);
      if (diff !== 0) return diff;
    }
    return 0;
  });
}

function placeRegularPolygon(cycleKeys, centerX, centerY, bondLength, points) {
  const n = cycleKeys.length;
  const radius = n === 3 ? bondLength / Math.sqrt(3) : bondLength / (2 * Math.sin(Math.PI / n));
  for (let i = 0; i < n; i += 1) {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / n;
    points.set(cycleKeys[i], {
      x: centerX + Math.cos(angle) * radius,
      y: centerY + Math.sin(angle) * radius,
    });
  }
}

/**
 * Tutte barycentric embedding seeds for polycyclic / bridged graphs.
 * Fixing a facial cycle as a convex polygon and relaxing every interior vertex to
 * the average position of its neighbours produces a straight-line drawing with
 * ZERO bond crossings for planar skeletons (Tutte's theorem). Several outer
 * cycles and outer side-length scales are tried so interior bridges/rings also
 * get generous spacing (not just non-crossing geometry).
 */
function createTutteSeeds(component, adjacency, cycles, orderIndex, bondLength) {
  if (cycles.length === 0) return [];
  const outerChoices = cycles.filter((cycle) => cycle.length < component.length).slice(0, 8);
  const scales = [1.3, 1.65];
  const seeds = [];

  for (const outer of outerChoices) {
    for (const scale of scales) {
      const sideLength = bondLength * scale;
      const points = new Map();
      placeRegularPolygon(outer, 0, 0, sideLength, points);

      const interior = component
        .map(keyOf)
        .filter((key) => !points.has(key))
        .sort((a, b) => orderIndex.get(a) - orderIndex.get(b));
      // Tiny deterministic interior offsets break exact symmetry between parallel
      // bridges so iterative relaxation separates them into distinct positions.
      interior.forEach((key, index) => {
        points.set(key, {
          x: ((index % 5) - 2) * 0.37,
          y: ((Math.floor(index / 5) % 5) - 2) * 0.41,
        });
      });

      for (let sweep = 0; sweep < 450; sweep += 1) {
        let maxMove = 0;
        for (const key of interior) {
          const neighbours = adjacency.get(key) ?? [];
          if (neighbours.length === 0) continue;
          let sx = 0;
          let sy = 0;
          for (const neighbour of neighbours) {
            const p = points.get(neighbour);
            sx += p.x;
            sy += p.y;
          }
          const current = points.get(key);
          const nx = sx / neighbours.length;
          const ny = sy / neighbours.length;
          maxMove = Math.max(maxMove, Math.hypot(nx - current.x, ny - current.y));
          current.x = nx;
          current.y = ny;
        }
        if (maxMove < 0.01) break;
      }

      seeds.push(points);
    }
  }
  return seeds;
}

/**
 * Runs spring refinement in stages and returns the lowest-cost snapshot observed
 * (including the unrefined seed). A seed that is already crossing-free is never
 * replaced by a crossed layout produced partway through refinement.
 */
function refineWithBestTracking(component, adjacency, bonds, seed, bondLength) {
  const initial = new Map();
  let fallbackIndex = 0;
  for (const id of component) {
    const key = keyOf(id);
    const source = seed.get(key);
    if (source && Number.isFinite(source.x) && Number.isFinite(source.y)) {
      initial.set(key, { x: source.x, y: source.y });
    } else {
      const angle = (fallbackIndex * 2.39996) % (2 * Math.PI);
      initial.set(key, { x: Math.cos(angle) * bondLength, y: Math.sin(angle) * bondLength });
      fallbackIndex += 1;
    }
  }

  let best = initial;
  let bestCost = layoutCost(component, bonds, initial, bondLength);
  let currentSeed = initial;
  const stages = 4;
  const stageIterations = 70;

  for (let stage = 0; stage < stages; stage += 1) {
    const refined = refinePositions(component, adjacency, bonds, currentSeed, bondLength, stageIterations);
    separateClosePairs(refined, bondLength * 0.6);
    const cost = layoutCost(component, bonds, refined, bondLength);
    if (Number.isFinite(cost) && cost < bestCost - 1e-6) {
      bestCost = cost;
      best = refined;
    }
    currentSeed = refined;
  }

  return best;
}

function createRingSeed(component, adjacency, cycles, orderIndex, bondLength) {
  const points = new Map();

  for (const cycle of cycles) {
    const unplaced = cycle.filter((key) => !points.has(key));
    if (unplaced.length === 0) continue;

    if (unplaced.length === cycle.length) {
      // Disjoint new ring: place as a regular polygon to the right of existing atoms.
      let centerX = 0;
      if (points.size > 0) {
        let maxX = -Infinity;
        for (const p of points.values()) maxX = Math.max(maxX, p.x);
        centerX = maxX + bondLength * 2.2;
      }
      placeRegularPolygon(cycle, centerX, 0, bondLength, points);
    } else {
      // Fused / bridged ring sharing some atoms: seed unplaced vertices outward
      // from the ring's already-placed neighbours using largest-gap directions.
      const queue = [...cycle.filter((key) => points.has(key))];
      const remaining = new Set(unplaced);
      while (remaining.size > 0 && queue.length > 0) {
        const current = queue.shift();
        for (const next of adjacency.get(current) ?? []) {
          if (!remaining.has(next)) continue;
          const angle = largestGapDirection(points.get(current), current, points, adjacency);
          points.set(next, {
            x: points.get(current).x + Math.cos(angle) * bondLength,
            y: points.get(current).y + Math.sin(angle) * bondLength,
          });
          remaining.delete(next);
          queue.push(next);
        }
      }
    }
  }

  // Attach remaining non-ring branches (or unseeded fused vertices) by BFS from placed atoms.
  const seedKeys = [...points.keys()];
  const queue = [...seedKeys];
  while (queue.length > 0) {
    const parentKey = queue.shift();
    const parent = points.get(parentKey);
    const neighbours = [...(adjacency.get(parentKey) ?? [])].sort(
      (a, b) => orderIndex.get(a) - orderIndex.get(b)
    );
    for (const childKey of neighbours) {
      if (points.has(childKey)) continue;
      const angle = largestGapDirection(parent, parentKey, points, adjacency);
      points.set(childKey, {
        x: parent.x + Math.cos(angle) * bondLength,
        y: parent.y + Math.sin(angle) * bondLength,
      });
      queue.push(childKey);
    }
  }

  // Fallback for any unreached node (defensive; components are connected).
  let fallbackIndex = 0;
  for (const id of component) {
    const key = keyOf(id);
    if (!points.has(key)) {
      points.set(key, { x: fallbackIndex * bondLength, y: bondLength * 3 });
      fallbackIndex += 1;
    }
  }

  return points;
}

function refinePositions(component, adjacency, bonds, seed, bondLength, iterations = 260) {
  const positions = new Map();
  let fallbackIndex = 0;
  for (const id of component) {
    const key = keyOf(id);
    const source = seed.get(key);
    if (source && Number.isFinite(source.x) && Number.isFinite(source.y)) {
      positions.set(key, { x: source.x, y: source.y });
    } else {
      const angle = (fallbackIndex * 2.39996) % (2 * Math.PI);
      const radius = bondLength * (0.5 + 0.25 * fallbackIndex);
      positions.set(key, { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
      fallbackIndex += 1;
    }
  }

  const bondedPairs = new Set();
  const uniqueBonds = [];
  const seenEdges = new Set();
  for (const bond of bonds) {
    const a = keyOf(bond.from);
    const b = keyOf(bond.to);
    if (a === b) continue;
    const edgeKey = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seenEdges.has(edgeKey)) continue;
    seenEdges.add(edgeKey);
    bondedPairs.add(edgeKey);
    uniqueBonds.push([a, b]);
  }

  // Graph-distance-2 pairs (1,3 relationships) help keep sp3 angles open.
  const pairs13 = [];
  const seen13 = new Set();
  for (const [centerKey, neighbours] of adjacency) {
    void centerKey;
    for (let i = 0; i < neighbours.length; i += 1) {
      for (let j = i + 1; j < neighbours.length; j += 1) {
        const a = neighbours[i];
        const b = neighbours[j];
        const pairKey = a < b ? `${a}|${b}` : `${b}|${a}`;
        if (!bondedPairs.has(pairKey) && !seen13.has(pairKey)) {
          seen13.add(pairKey);
          pairs13.push([a, b]);
        }
      }
    }
  }

  // Precompute non-adjacent bond-index pairs for crossing resolution.
  const nonAdjacentBondPairs = [];
  for (let i = 0; i < uniqueBonds.length; i += 1) {
    for (let j = i + 1; j < uniqueBonds.length; j += 1) {
      const [a1, a2] = uniqueBonds[i];
      const [b1, b2] = uniqueBonds[j];
      if (a1 === b1 || a1 === b2 || a2 === b1 || a2 === b2) continue;
      nonAdjacentBondPairs.push([i, j]);
    }
  }

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const cooling = 1 - iteration / iterations;
    const maxStep = 16 * cooling + 1;
    const displacement = new Map(component.map((id) => [keyOf(id), { x: 0, y: 0 }]));

    // Bond springs.
    for (const [aKey, bKey] of uniqueBonds) {
      const a = positions.get(aKey);
      const b = positions.get(bKey);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distance = Math.hypot(dx, dy) || 0.001;
      const force = (distance - bondLength) * 0.22 * 0.5;
      const fx = (dx / distance) * force;
      const fy = (dy / distance) * force;
      displacement.get(aKey).x += fx;
      displacement.get(aKey).y += fy;
      displacement.get(bKey).x -= fx;
      displacement.get(bKey).y -= fy;
    }

    // 1-3 minimum separation (keeps angles open without distorting 4-rings or 6-rings).
    for (const [aKey, bKey] of pairs13) {
      applyMinSeparation(positions, displacement, aKey, bKey, bondLength * 1.32, 0.16);
    }

    // General non-bonded repulsion.
    for (let i = 0; i < component.length; i += 1) {
      const aKey = keyOf(component[i]);
      for (let j = i + 1; j < component.length; j += 1) {
        const bKey = keyOf(component[j]);
        const pairKey = aKey < bKey ? `${aKey}|${bKey}` : `${bKey}|${aKey}`;
        if (bondedPairs.has(pairKey) || seen13.has(pairKey)) continue;
        applyMinSeparation(positions, displacement, aKey, bKey, bondLength * 0.9, 0.2);
      }
    }

    // Crossing resolution: push endpoints of crossing bonds to their own side of
    // the opposing bond line, which rotates crossed segments apart deterministically.
    const crossingStrength = bondLength * 0.14 * (0.3 + cooling);
    for (const [i, j] of nonAdjacentBondPairs) {
      const [a1, a2] = uniqueBonds[i];
      const [b1, b2] = uniqueBonds[j];
      const p1 = positions.get(a1);
      const p2 = positions.get(a2);
      const q1 = positions.get(b1);
      const q2 = positions.get(b2);
      if (!segmentsIntersect(p1, p2, q1, q2)) continue;

      const lenQ = Math.hypot(q2.x - q1.x, q2.y - q1.y) || 1;
      const nqx = -(q2.y - q1.y) / lenQ;
      const nqy = (q2.x - q1.x) / lenQ;
      for (const [key, p] of [[a1, p1], [a2, p2]]) {
        const side = (p.x - q1.x) * nqx + (p.y - q1.y) * nqy >= 0 ? 1 : -1;
        displacement.get(key).x += side * nqx * crossingStrength;
        displacement.get(key).y += side * nqy * crossingStrength;
      }

      const lenP = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1;
      const npx = -(p2.y - p1.y) / lenP;
      const npy = (p2.x - p1.x) / lenP;
      for (const [key, q] of [[b1, q1], [b2, q2]]) {
        const side = (q.x - p1.x) * npx + (q.y - p1.y) * npy >= 0 ? 1 : -1;
        displacement.get(key).x += side * npx * crossingStrength;
        displacement.get(key).y += side * npy * crossingStrength;
      }
    }

    for (const [key, delta] of displacement) {
      const length = Math.hypot(delta.x, delta.y);
      const scale = length > maxStep ? maxStep / length : 1;
      const point = positions.get(key);
      point.x += delta.x * scale;
      point.y += delta.y * scale;
    }
  }

  return positions;
}

function reflectAcrossLine(point, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return { x: point.x, y: point.y };
  const t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lenSq;
  const projX = a.x + t * dx;
  const projY = a.y + t * dy;
  return { x: 2 * projX - point.x, y: 2 * projY - point.y };
}

function findHingeFlaps(component, adjacency, uKey, vKey) {
  const removed = new Set([uKey, vKey]);
  const visited = new Set(removed);
  const flaps = [];
  for (const id of component) {
    const startKey = keyOf(id);
    if (visited.has(startKey)) continue;
    const flap = [];
    const queue = [startKey];
    visited.add(startKey);
    while (queue.length > 0) {
      const current = queue.shift();
      flap.push(current);
      for (const next of adjacency.get(current) ?? []) {
        if (visited.has(next)) continue;
        visited.add(next);
        queue.push(next);
      }
    }
    if (flap.length > 0) flaps.push(flap);
  }
  return flaps;
}

function untangleCrossings(component, adjacency, bonds, initialBest, bondLength, initialCost) {
  let best = initialBest;
  let bestCost = initialCost;

  // Pass 1: hinge-flap reflections. Removing two hinge vertices (u, v) partitions
  // bridged/fused skeletons into flaps whose only external bonds go to u and/or v.
  // Reflecting any subset of flaps across the u–v line preserves every bond length
  // exactly while placing bridges on their non-crossing sides.
  const keys = [...best.keys()];
  const hinges = [];
  const seenHinge = new Set();
  const addHinge = (a, b) => {
    const pairKey = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (a === b || seenHinge.has(pairKey)) return;
    seenHinge.add(pairKey);
    hinges.push([a, b]);
  };
  for (const bond of bonds) addHinge(keyOf(bond.from), keyOf(bond.to));
  const highDegree = keys.filter((k) => (adjacency.get(k) ?? []).length >= 3);
  for (let i = 0; i < highDegree.length; i += 1) {
    for (let j = i + 1; j < highDegree.length; j += 1) addHinge(highDegree[i], highDegree[j]);
  }

  let flipsTried = 0;
  for (let outer = 0; outer < 2 && bestCost >= 1e7; outer += 1) {
    for (const [uKey, vKey] of hinges) {
      if (bestCost < 1e7 || flipsTried >= 90) break;
      const flaps = findHingeFlaps(component, adjacency, uKey, vKey);
      if (flaps.length < 2) continue;

      const subsets = [];
      // Single flaps first, then pairs of flaps (bounded for large polycycles).
      for (let i = 0; i < flaps.length; i += 1) subsets.push([i]);
      for (let i = 0; i < flaps.length && subsets.length < 14; i += 1) {
        for (let j = i + 1; j < flaps.length && subsets.length < 14; j += 1) subsets.push([i, j]);
      }

      for (const subset of subsets) {
        if (flipsTried >= 90 || bestCost < 1e7) break;
        flipsTried += 1;
        const candidate = new Map([...best].map(([k, p]) => [k, { ...p }]));
        const a = candidate.get(uKey);
        const b = candidate.get(vKey);
        for (const index of subset) {
          for (const key of flaps[index]) {
            candidate.set(key, reflectAcrossLine(candidate.get(key), a, b));
          }
        }
        const refined = refinePositions(component, adjacency, bonds, candidate, bondLength, 160);
        separateClosePairs(refined, bondLength * 0.6);
        const cost = layoutCost(component, bonds, refined, bondLength);
        if (Number.isFinite(cost) && cost < bestCost - 1e-6) {
          bestCost = cost;
          best = refined;
          break; // Recompute hinges from the improved configuration next outer pass.
        }
      }
    }
  }

  // Pass 2: deterministic fresh random restarts on a disk (escapes nested-ring traps).
  if (bestCost >= 1e7) {
    let seedState = 0x2f6e2b1;
    const nextRandom = () => {
      seedState = (Math.imul(seedState, 1664525) + 1013904223) >>> 0;
      return seedState / 4294967296;
    };
    const radiusScale = bondLength * (1.4 + 0.25 * Math.sqrt(component.length));
    for (let attempt = 0; attempt < 16 && bestCost >= 1e7; attempt += 1) {
      const seed = new Map();
      for (const key of best.keys()) {
        const angle = nextRandom() * 2 * Math.PI;
        const r = radiusScale * Math.sqrt(0.1 + 0.9 * nextRandom());
        seed.set(key, { x: Math.cos(angle) * r, y: Math.sin(angle) * r });
      }
      const refined = refinePositions(component, adjacency, bonds, seed, bondLength, 300);
      separateClosePairs(refined, bondLength * 0.6);
      const cost = layoutCost(component, bonds, refined, bondLength);
      if (cost < bestCost - 1e-6) {
        bestCost = cost;
        best = refined;
      }
    }
  }

  return { positions: best, cost: bestCost };
}

function applyMinSeparation(positions, displacement, aKey, bKey, minDistance, strength) {
  const a = positions.get(aKey);
  const b = positions.get(bKey);
  let dx = b.x - a.x;
  let dy = b.y - a.y;
  let distance = Math.hypot(dx, dy);
  if (distance >= minDistance) return;
  if (distance < 0.001) {
    // Deterministic direction for coincident points.
    dx = 1;
    dy = 0.37;
    distance = Math.hypot(dx, dy);
  }
  const push = ((minDistance - distance) * strength) / 2;
  const ux = dx / distance;
  const uy = dy / distance;
  displacement.get(aKey).x -= ux * push;
  displacement.get(aKey).y -= uy * push;
  displacement.get(bKey).x += ux * push;
  displacement.get(bKey).y += uy * push;
}

function separateClosePairs(positions, minDistance) {
  const keys = [...positions.keys()];
  for (let pass = 0; pass < 60; pass += 1) {
    let moved = false;
    for (let i = 0; i < keys.length; i += 1) {
      for (let j = i + 1; j < keys.length; j += 1) {
        const a = positions.get(keys[i]);
        const b = positions.get(keys[j]);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d < minDistance) {
          moved = true;
          const angle = d < 0.001 ? (i + 1) * 1.618 : Math.atan2(dy, dx);
          const push = (minDistance - Math.max(d, 0.001)) / 2 + 0.5;
          a.x -= Math.cos(angle) * push;
          a.y -= Math.sin(angle) * push;
          b.x += Math.cos(angle) * push;
          b.y += Math.sin(angle) * push;
        }
      }
    }
    if (!moved) break;
  }
}

function segmentsIntersect(a, b, c, d) {
  const cross = (o, p, q) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  // Strict interior crossings only (collinear touching is handled by repulsion).
  return ((d1 > 1e-6 && d2 < -1e-6) || (d1 < -1e-6 && d2 > 1e-6)) &&
    ((d3 > 1e-6 && d4 < -1e-6) || (d3 < -1e-6 && d4 > 1e-6));
}

export function countBondCrossings(positions, bonds, componentIds = null) {
  const segs = [];
  for (const bond of bonds) {
    const fromKey = keyOf(bond.from);
    const toKey = keyOf(bond.to);
    if (componentIds && (!componentIds.has(fromKey) || !componentIds.has(toKey))) continue;
    const a = positions[keyOf(bond.from)] ?? positions[bond.from] ?? positions.get?.(fromKey);
    const b = positions[keyOf(bond.to)] ?? positions[bond.to] ?? positions.get?.(toKey);
    if (a && b) segs.push({ fromKey, toKey, a, b });
  }
  let crossings = 0;
  for (let i = 0; i < segs.length; i += 1) {
    for (let j = i + 1; j < segs.length; j += 1) {
      const s1 = segs[i];
      const s2 = segs[j];
      if (s1.fromKey === s2.fromKey || s1.fromKey === s2.toKey || s1.toKey === s2.fromKey || s1.toKey === s2.toKey) continue;
      if (segmentsIntersect(s1.a, s1.b, s2.a, s2.b)) crossings += 1;
    }
  }
  return crossings;
}

function layoutCost(component, bonds, positions, bondLength) {
  let cost = 0;
  const seenSegment = new Set();
  const segments = [];
  for (const bond of bonds) {
    const fromKey = keyOf(bond.from);
    const toKey = keyOf(bond.to);
    const pairKey = fromKey < toKey ? `${fromKey}|${toKey}` : `${toKey}|${fromKey}`;
    if (seenSegment.has(pairKey)) continue;
    seenSegment.add(pairKey);
    segments.push({ aKey: fromKey, bKey: toKey, a: positions.get(fromKey), b: positions.get(toKey) });
  }

  for (const bond of bonds) {
    const a = positions.get(keyOf(bond.from));
    const b = positions.get(keyOf(bond.to));
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    cost += (d - bondLength) ** 2 * 2;
  }
  for (let i = 0; i < component.length; i += 1) {
    const a = positions.get(keyOf(component[i]));
    for (let j = i + 1; j < component.length; j += 1) {
      const b = positions.get(keyOf(component[j]));
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d < bondLength * 0.8) cost += (bondLength * 0.8 - d) ** 2 * 10;
    }
  }
  for (let i = 0; i < segments.length; i += 1) {
    const s1 = segments[i];
    for (let j = i + 1; j < segments.length; j += 1) {
      const s2 = segments[j];
      if (s1.aKey === s2.aKey || s1.aKey === s2.bKey || s1.bKey === s2.aKey || s1.bKey === s2.bKey) continue;
      if (segmentsIntersect(s1.a, s1.b, s2.a, s2.b)) cost += 1e7;
    }
    // Penalise non-incident atoms sitting on top of (or nearly touching) a bond line.
    for (let j = 0; j < component.length; j += 1) {
      const atomKey = keyOf(component[j]);
      if (atomKey === s1.aKey || atomKey === s1.bKey) continue;
      const p = positions.get(atomKey);
      const dx = s1.b.x - s1.a.x;
      const dy = s1.b.y - s1.a.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq < 1e-9) continue;
      const t = Math.max(0, Math.min(1, ((p.x - s1.a.x) * dx + (p.y - s1.a.y) * dy) / lenSq));
      const dist = Math.hypot(p.x - (s1.a.x + t * dx), p.y - (s1.a.y + t * dy));
      if (dist < 24) cost += (24 - dist) ** 2 * 80;
    }
  }
  return cost;
}
