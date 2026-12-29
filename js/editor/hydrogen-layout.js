/**
 * View-only placement of implicit hydrogens around carbon atoms for the
 * "displayed structural formula" mode.
 *
 * These pseudo-positions are NEVER written into molecule.atoms or molecule.bonds.
 */

import { getNeighbors } from "../chemistry/molecule.js";
import { keyOf } from "../chemistry/graph.js";

// Distance from carbon centre to H label centre. Chosen at ~65% of the 96-unit
// C–C bond length so drawn C–H bond strokes (~37 units) read as clear bond lines
// (roughly half the visible C–C span) with comfortable clearance from C labels.
export const H_BOND_LENGTH = 62;
export const CH_LINE_START_OFFSET = 13;
export const CH_LINE_END_INSET = 12;

export function computeHydrogenAngles(neighbours, hydrogenCount) {
  if (!Number.isInteger(hydrogenCount) || hydrogenCount <= 0) return [];
  const angles = neighbours.map((item) => item.angle);

  if (angles.length === 0) {
    return Array.from({ length: hydrogenCount }, (_, index) => -Math.PI / 2 + (2 * Math.PI * index) / hydrogenCount);
  }

  if (angles.length === 1) {
    const a = angles[0];
    const order = neighbours[0].order;
    if (hydrogenCount === 3) return [a + Math.PI, a + Math.PI / 2, a - Math.PI / 2];
    if (hydrogenCount === 2) return [a + (2 * Math.PI) / 3, a - (2 * Math.PI) / 3];
    if (hydrogenCount === 1) return [order === 3 || order === 1 ? a + Math.PI : a + (2 * Math.PI) / 3];
  }

  if (angles.length >= 2) {
    // Symmetric fence-post placement inside the largest angular gap between C–C bonds:
    // divides the exterior gap into (hydrogenCount + 1) equal angular intervals so
    // every H sits roughly equally far (in angle) from C–C bonds and neighbouring H's.
    // For a 120° interior ring/chain carbon this puts CH2 hydrogens at ±40° about the
    // exterior bisector (80° apart, 80° from C–C bonds) and CH hydrogen straight out.
    const sorted = [...angles].sort((a, b) => a - b);
    let bestGap = -1;
    let bestStart = sorted[0];
    for (let i = 0; i < sorted.length; i += 1) {
      const current = sorted[i];
      const next = i + 1 < sorted.length ? sorted[i + 1] : sorted[0] + 2 * Math.PI;
      const gap = next - current;
      if (gap > bestGap + 1e-9) {
        bestGap = gap;
        bestStart = current;
      }
    }
    const bisector = bestStart + bestGap / 2;
    const step = bestGap / (hydrogenCount + 1);
    return Array.from(
      { length: hydrogenCount },
      (_, index) => bisector + (index - (hydrogenCount - 1) / 2) * step
    );
  }

  // General fallback: greedily pick candidate angles that maximize minimum angular
  // separation from heavy-atom bond axes and previously placed hydrogens.
  const chosen = [];
  const candidates = Array.from({ length: 72 }, (_, index) => (2 * Math.PI * index) / 72);
  for (let h = 0; h < hydrogenCount; h += 1) {
    let bestCandidate = candidates[0];
    let bestScore = -Infinity;
    for (const candidate of candidates) {
      const separationToBonds = Math.min(
        ...angles.map((angle) => angularDistance(candidate, angle))
      );
      const separationToHydrogens =
        chosen.length > 0
          ? Math.min(...chosen.map((angle) => angularDistance(candidate, angle)))
          : Math.PI;
      const score = Math.min(separationToBonds, separationToHydrogens) * 2 + separationToBonds * 0.2;
      if (score > bestScore + 1e-9) {
        bestScore = score;
        bestCandidate = candidate;
      }
    }
    chosen.push(bestCandidate);
  }
  return chosen;
}

function angularDistance(a, b) {
  let diff = ((a - b) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
  return Math.abs(diff);
}

const ANGLE_NUDGES = [0, 10, -10, 20, -20, 30, -30, 42, -42, 56, -56, 70, -70, 85, -85].map(
  (deg) => (deg * Math.PI) / 180
);

/**
 * Returns [{ x, y, angle }] for the hydrogen atoms attached to one carbon.
 * `hydrogenCount` comes from validation.hydrogenCounts.
 *
 * Optional `context` ({ otherCarbons: [{x,y}], placedHydrogens: [{x,y}] }) lets the
 * renderer steer H labels away from neighbouring carbons and previously placed H
 * labels in crowded user arrangements without changing ideal uncluttered geometry.
 */
export function computeHydrogenPositions(atomId, molecule, positions, hydrogenCount, context = null) {
  const center = positions[atomId] ?? positions[keyOf(atomId)];
  if (!center) return [];

  const neighbours = getNeighbors(molecule, atomId)
    .filter((entry) => positions[entry.atomId] ?? positions[keyOf(entry.atomId)])
    .map((entry) => {
      const target = positions[entry.atomId] ?? positions[keyOf(entry.atomId)];
      return { angle: Math.atan2(target.y - center.y, target.x - center.x), order: entry.order };
    });

  const baseAngles = computeHydrogenAngles(neighbours, hydrogenCount);
  const otherCarbons = context?.otherCarbons ?? [];
  const placedHydrogens = context?.placedHydrogens ? [...context.placedHydrogens] : [];

  const chosenAngles = baseAngles.map((baseAngle) => {
    if (otherCarbons.length === 0 && placedHydrogens.length === 0) return baseAngle;

    let bestAngle = baseAngle;
    let bestScore = -Infinity;
    for (const nudge of ANGLE_NUDGES) {
      const candidate = baseAngle + nudge;
      const hx = center.x + Math.cos(candidate) * H_BOND_LENGTH;
      const hy = center.y + Math.sin(candidate) * H_BOND_LENGTH;
      let score = -angularDistance(candidate, baseAngle) * 40;

      // Never swing an H label onto a C–C bond axis.
      for (const nb of neighbours) {
        const sep = angularDistance(candidate, nb.angle);
        const minSep = 0.5; // ~28.6 degrees
        if (sep < minSep) score -= (minSep - sep) * 2000;
      }
      for (const c of otherCarbons) {
        const d = Math.hypot(hx - c.x, hy - c.y);
        if (d < 50) score -= (50 - d) * 30;
      }
      for (const p of placedHydrogens) {
        const d = Math.hypot(hx - p.x, hy - p.y);
        if (d < 40) score -= (40 - d) * 35;
      }
      if (score > bestScore + 1e-9) {
        bestScore = score;
        bestAngle = candidate;
      }
    }
    placedHydrogens.push({
      x: center.x + Math.cos(bestAngle) * H_BOND_LENGTH,
      y: center.y + Math.sin(bestAngle) * H_BOND_LENGTH,
    });
    return bestAngle;
  });

  return chosenAngles.map((angle) => ({
    x: center.x + Math.cos(angle) * H_BOND_LENGTH,
    y: center.y + Math.sin(angle) * H_BOND_LENGTH,
    angle,
  }));
}

/**
 * Places the small atom-number badge away from hydrogen labels and bond directions.
 */
export function computeAtomBadgeOffset(neighboursAngles, hydrogenPositions, center) {
  const candidates = 16;
  let best = { x: 20, y: -20 };
  let bestScore = -Infinity;

  for (let index = 0; index < candidates; index += 1) {
    const angle = (2 * Math.PI * index) / candidates - Math.PI / 4;
    const offset = { x: Math.cos(angle) * 24, y: Math.sin(angle) * 24 };
    const point = center ? { x: center.x + offset.x, y: center.y + offset.y } : offset;

    let minDistance = Infinity;
    for (const h of hydrogenPositions) {
      const dx = point.x - h.x;
      const dy = point.y - h.y;
      minDistance = Math.min(minDistance, Math.hypot(dx, dy));
    }
    for (const bondAngle of neighboursAngles) {
      // Approximate closeness of badge direction to a bond axis.
      const bondDirPoint = center
        ? { x: center.x + Math.cos(bondAngle) * 24, y: center.y + Math.sin(bondAngle) * 24 }
        : { x: Math.cos(bondAngle) * 24, y: Math.sin(bondAngle) * 24 };
      minDistance = Math.min(minDistance, Math.hypot(point.x - bondDirPoint.x, point.y - bondDirPoint.y));
    }

    if (minDistance === Infinity) minDistance = 100;
    if (minDistance > bestScore) {
      bestScore = minDistance;
      best = offset;
    }
  }

  return best;
}
