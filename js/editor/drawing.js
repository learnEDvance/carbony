/**
 * Molecular SVG rendering.
 *
 * Two layers, cleanly separated:
 *  1. buildSceneModel(...) — pure data describing lines, labels, rings, and badges.
 *     Unit-testable in Node and provably non-mutating to the chemical graph.
 *  2. renderMoleculeSvg(doc, container, model) — creates SVG DOM nodes.
 *
 * Display modes never change `molecule`. Explicit hydrogens in structural mode are
 * rendered as view-only decorations computed from validation.hydrogenCounts.
 */

import { getAtom, getNeighbors } from "../chemistry/molecule.js";
import { keyOf } from "../chemistry/graph.js";
import {
  computeHydrogenPositions,
  computeAtomBadgeOffset,
  H_BOND_LENGTH,
  CH_LINE_START_OFFSET,
  CH_LINE_END_INSET,
} from "./hydrogen-layout.js";

const SVG_NS = "http://www.w3.org/2000/svg";

function positionOf(positions, id) {
  return positions?.[id] ?? positions?.[keyOf(id)];
}

function formatChargeSuffix(charge) {
  if (!charge) return "";
  const abs = Math.abs(charge);
  const num = abs === 1 ? "" : String(abs);
  const sign = charge > 0 ? "⁺" : "⁻";
  return `${num === "" ? "" : num}${sign}`;
}

function skeletalAtomLabel(atom, hCount) {
  const charge = atom.charge ?? 0;
  if (atom.element === "O") {
    if (charge === -1) return "O⁻";
    if (hCount === 1) return "OH";
    return "O";
  }
  if (atom.element === "N") {
    return `N${formatChargeSuffix(charge)}`;
  }
  return `${atom.element}${formatChargeSuffix(charge)}`;
}

function skeletalLabelPad(label, length) {
  const base = label.length >= 2 ? 20 : 17;
  return Math.min(base, Math.max(6, length * 0.28));
}

function bondLinesFor(start, end, order, displayMode, startLabelInfo = null, endLabelInfo = null) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (length < 0.001) return [];

  const ux = dx / length;
  const uy = dy / length;
  const nx = -uy;
  const ny = ux;

  const baseLabelPad = displayMode === "structural" ? 12 : 0;
  const minSpan = Math.min(length * 0.35, 18);
  const skelInsetDefault = displayMode === "skeletal" ? Math.min(9, length * 0.12) : 0;

  const padForEndpoint = (info, defaultPad) => {
    if (!info || !info.showLabel) return defaultPad;
    if (displayMode === "structural") return Math.max(defaultPad, info.label.length >= 2 ? 14 : 12);
    return skeletalLabelPad(info.label, length);
  };

  const padStartBase = padForEndpoint(startLabelInfo, baseLabelPad);
  const padEndBase = padForEndpoint(endLabelInfo, baseLabelPad);
  const skelStartExtra = startLabelInfo?.showLabel && displayMode === "skeletal" ? 0 : skelInsetDefault;
  const skelEndExtra = endLabelInfo?.showLabel && displayMode === "skeletal" ? 0 : skelInsetDefault;

  const makeLine = (offset, extraStart, extraEnd) => {
    let padStart = padStartBase + extraStart;
    let padEnd = padEndBase + extraEnd;
    if (length - padStart - padEnd < minSpan) {
      const excess = minSpan - (length - padStart - padEnd);
      padStart = Math.max(0, padStart - excess / 2);
      padEnd = Math.max(0, padEnd - excess / 2);
    }
    return {
      x1: start.x + ux * padStart + nx * offset,
      y1: start.y + uy * padStart + ny * offset,
      x2: end.x - ux * padEnd + nx * offset,
      y2: end.y - uy * padEnd + ny * offset,
    };
  };

  if (order === 2) {
    return [makeLine(-4.5, skelStartExtra, skelEndExtra), makeLine(4.5, skelStartExtra, skelEndExtra)];
  }
  if (order === 3) {
    return [makeLine(-8, skelStartExtra, skelEndExtra), makeLine(0, 0, 0), makeLine(8, skelStartExtra, skelEndExtra)];
  }
  return [makeLine(0, 0, 0)];
}

function buildHighlightGeometry(molecule, positions, validation, highlights) {
  if (!highlights) return { bands: [], shapes: [], labels: [] };
  const bands = [];
  const shapes = [];
  const labels = [];

  const posOf = (id) => positionOf(positions, id);
  const bondCoords = (bondId) => {
    const b = molecule.bonds.find((item) => keyOf(item.id) === keyOf(bondId));
    if (!b) return null;
    const s = posOf(b.from);
    const e = posOf(b.to);
    return s && e ? { bond: b, s, e } : null;
  };

  const pushBands = (bondIds, kind, styleClass) => {
    for (const bondId of bondIds ?? []) {
      const bc = bondCoords(bondId);
      if (!bc) continue;
      bands.push({
        kind,
        styleClass,
        bondId: bc.bond.id,
        x1: bc.s.x,
        y1: bc.s.y,
        x2: bc.e.x,
        y2: bc.e.y,
      });
    }
  };

  const pushAtomShape = (atomIds, kind, shapeType) => {
    for (const atomId of atomIds ?? []) {
      const p = posOf(atomId);
      if (!p) continue;
      shapes.push({ kind, shapeType, atomId, x: p.x, y: p.y });
    }
  };

  // Order matters: wide underlays first so narrower ones paint visibly on top.
  pushBands(highlights.parentChain?.bondIds, "parent-chain", "hl-band-chain");
  pushAtomShape(highlights.parentChain?.atomIds, "parent-chain", "circle-chain");

  pushBands(highlights.branches?.bondIds, "branches", "hl-band-branches");
  pushAtomShape(highlights.branches?.atomIds, "branches", "diamond-branches");

  pushBands(highlights.functionalGroups?.bondIds, "functional-groups", "hl-band-fg");
  pushAtomShape(highlights.functionalGroups?.atomIds, "functional-groups", "hexagon-fg");

  pushBands(highlights.multipleBonds?.bondIds, "multiple-bonds", "hl-band-unsat");
  for (const bondId of highlights.multipleBonds?.bondIds ?? []) {
    const bc = bondCoords(bondId);
    if (!bc) continue;
    const mx = (bc.s.x + bc.e.x) / 2;
    const my = (bc.s.y + bc.e.y) / 2;
    const dx = bc.e.x - bc.s.x;
    const dy = bc.e.y - bc.s.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    labels.push({
      kind: "multiple-bonds",
      labelType: "unsat-tag",
      bondId: bc.bond.id,
      x: mx + nx * 28,
      y: my + ny * 28,
      text: bc.bond.order === 2 ? "C=C" : bc.bond.order === 3 ? "C≡C" : "π",
    });
  }

  for (const item of highlights.numbering ?? []) {
    const p = posOf(item.atomId);
    if (!p) continue;
    const neighbours = getNeighbors(molecule, item.atomId).filter((n) => positionOf(positions, n.atomId));
    const angles = neighbours.map((n) => {
      const np = positionOf(positions, n.atomId);
      return Math.atan2(np.y - p.y, np.x - p.x);
    });
    const off = computeAtomBadgeOffset(angles, [], p);
    // Place numbering pill at ~34px from centre in its free direction (outside atom ID badge).
    const dx = off.x;
    const dy = off.y;
    const dLen = Math.hypot(dx, dy) || 1;
    labels.push({
      kind: "numbering",
      labelType: "locant-badge",
      atomId: item.atomId,
      locant: item.locant,
      x: p.x + (dx / dLen) * 36,
      y: p.y + (dy / dLen) * 36,
      text: String(item.locant),
    });
  }

  return { bands, shapes, labels };
}

function orderLabel(order) {
  return order === 1 ? "single" : order === 2 ? "double" : order === 3 ? "triple" : `invalid (${order})`;
}

export function buildSceneModel({
  molecule,
  positions,
  selection = null,
  validation,
  displayMode = "structural",
  showAtomIds = true,
  connectSourceId = null,
  hover = null,
  highlights = null,
}) {
  const isStructural = displayMode === "structural";
  const atomDisplayInfo = new Map();
  for (const atom of molecule.atoms) {
    const hCount = validation.hydrogenCounts.get(atom.id);
    const label = isStructural
      ? `${atom.element}${formatChargeSuffix(atom.charge ?? 0)}`
      : skeletalAtomLabel(atom, hCount);
    atomDisplayInfo.set(keyOf(atom.id), {
      showLabel: isStructural || atom.element !== "C",
      label,
    });
  }
  const selectedAtomId =
    selection?.type === "atom" ? selection.id : null;
  const selectedBond = selection?.type === "bond"
    ? molecule.bonds.find((bond) => String(bond.id) === String(selection.id))
    : null;

  // Determine secondary fragments (all components except the largest one) so the
  // drawing shows *which* atoms are disconnected using dashed outlines, not colour alone.
  const secondaryAtomKeys = new Set();
  if (validation.components.length > 1) {
    let primaryIndex = 0;
    validation.components.forEach((component, index) => {
      if (component.length > validation.components[primaryIndex].length) primaryIndex = index;
    });
    validation.components.forEach((component, index) => {
      if (index !== primaryIndex) {
        for (const id of component) secondaryAtomKeys.add(keyOf(id));
      }
    });
  }

  const bonds = [];
  for (const bond of molecule.bonds) {
    const start = positionOf(positions, bond.from);
    const end = positionOf(positions, bond.to);
    if (!start || !end) continue;

    const isSelected = Boolean(selectedBond && String(selectedBond.id) === String(bond.id));
    const isHovered = Boolean(hover?.type === "bond" && String(hover.id) === String(bond.id));
    const invalid = validation.invalidBondIds.has(bond.id);
    const fromAtom = getAtom(molecule, bond.from);
    const toAtom = getAtom(molecule, bond.to);
    const fromSymbol = fromAtom ? `${fromAtom.element}${fromAtom.id}` : `atom ${bond.from}`;
    const toSymbol = toAtom ? `${toAtom.element}${toAtom.id}` : `atom ${bond.to}`;

    bonds.push({
      id: bond.id,
      from: bond.from,
      to: bond.to,
      order: bond.order,
      lines: bondLinesFor(
        start,
        end,
        bond.order,
        displayMode,
        fromAtom ? atomDisplayInfo.get(keyOf(fromAtom.id)) : null,
        toAtom ? atomDisplayInfo.get(keyOf(toAtom.id)) : null
      ),
      hitLine: { x1: start.x, y1: start.y, x2: end.x, y2: end.y },
      selected: isSelected,
      hovered: isHovered,
      invalid,
      ariaLabel: `${orderLabel(bond.order)} bond (bond ${bond.id}) between ${fromAtom?.element === "C" ? "carbon " : ""}${fromSymbol} and ${toAtom?.element === "C" ? "carbon " : ""}${toSymbol}`,
      title: `${orderLabel(bond.order)} bond · ${fromSymbol}–${toSymbol} · double-click to change order`,
    });
  }

  const atoms = [];
  const allCarbonPoints = molecule.atoms
    .map((atom) => ({ key: keyOf(atom.id), pos: positionOf(positions, atom.id) }))
    .filter((entry) => entry.pos);
  const placedHydrogens = [];

  for (const atom of molecule.atoms) {
    const pos = positionOf(positions, atom.id);
    if (!pos) continue;

    const hCount = validation.hydrogenCounts.get(atom.id);
    const hPositions =
      isStructural && typeof hCount === "number"
        ? computeHydrogenPositions(atom.id, molecule, positions, hCount, {
            otherCarbons: allCarbonPoints
              .filter((entry) => entry.key !== keyOf(atom.id))
              .map((entry) => entry.pos),
            placedHydrogens,
          })
        : [];
    for (const hp of hPositions) placedHydrogens.push({ x: hp.x, y: hp.y });

    const neighbours = getNeighbors(molecule, atom.id);
    const neighbourAngles = neighbours
      .filter((entry) => positionOf(positions, entry.atomId))
      .map((entry) => {
        const np = positionOf(positions, entry.atomId);
        return Math.atan2(np.y - pos.y, np.x - pos.x);
      });

    const badgeOffset = showAtomIds
      ? computeAtomBadgeOffset(neighbourAngles, hPositions, pos)
      : null;

    const selected = selectedAtomId !== null && String(selectedAtomId) === String(atom.id);
    const hovered = Boolean(hover?.type === "atom" && String(hover.id) === String(atom.id));
    const isSource = connectSourceId !== null && keyOf(connectSourceId) === keyOf(atom.id);
    const invalid = validation.invalidAtomIds.has(atom.id);
    const highlightedEndpoint = Boolean(
      selectedBond &&
        (keyOf(selectedBond.from) === keyOf(atom.id) || keyOf(selectedBond.to) === keyOf(atom.id))
    );
    const secondaryFragment = secondaryAtomKeys.has(keyOf(atom.id));

    const hydrogens = hPositions.map((hp) => {
      const ux = Math.cos(hp.angle);
      const uy = Math.sin(hp.angle);
      return {
        labelX: hp.x,
        labelY: hp.y,
        x1: pos.x + ux * (isStructural ? CH_LINE_START_OFFSET : 0),
        y1: pos.y + uy * (isStructural ? CH_LINE_START_OFFSET : 0),
        x2: pos.x + ux * (H_BOND_LENGTH - CH_LINE_END_INSET),
        y2: pos.y + uy * (H_BOND_LENGTH - CH_LINE_END_INSET),
      };
    });

    const bondSum = validation.bondOrderSums.get(atom.id) ?? 0;
    const hText = typeof hCount === "number" ? `${hCount} attached hydrogen${hCount === 1 ? "" : "s"}` : "hydrogen count invalid";

    const display = atomDisplayInfo.get(keyOf(atom.id));
    const elementName =
      atom.element === "C" ? "Carbon" :
      atom.element === "O" ? "Oxygen" :
      atom.element === "N" ? "Nitrogen" :
      atom.element === "F" ? "Fluorine" :
      atom.element === "Cl" ? "Chlorine" :
      atom.element === "Br" ? "Bromine" :
      atom.element === "I" ? "Iodine" : atom.element;
    const chargeSuffix = formatChargeSuffix(atom.charge ?? 0);

    atoms.push({
      id: atom.id,
      element: atom.element,
      charge: atom.charge ?? 0,
      x: pos.x,
      y: pos.y,
      showLabel: display.showLabel,
      label: display.label,
      elementColorClass: atom.element !== "C" ? `element-${atom.element.toLowerCase()}` : "",
      selected,
      hovered,
      isConnectSource: isSource,
      highlightedEndpoint,
      invalid,
      secondaryFragment,
      hydrogens,
      badge: badgeOffset ? { x: pos.x + badgeOffset.x, y: pos.y + badgeOffset.y, text: String(atom.id) } : null,
      ariaLabel: `${elementName} atom ${atom.element}${chargeSuffix} (${atom.id}), bond-order sum ${bondSum}, ${hText}${selected ? ", selected" : ""}${invalid ? ", has valency or scope error" : ""}`,
      title: `${atom.element}${chargeSuffix} · atom ${atom.id} · bond-order sum ${bondSum} · ${hText}`,
    });
  }

  return {
    displayMode,
    bonds,
    atoms,
    highlights: buildHighlightGeometry(molecule, positions, validation, highlights),
    empty: molecule.atoms.length === 0,
  };
}

function svgEl(doc, tag, attributes = {}) {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value !== undefined && value !== null) node.setAttribute(key, String(value));
  }
  return node;
}

function regularPolygonPoints(cx, cy, radius, sides, rotation = 0) {
  const pts = [];
  for (let i = 0; i < sides; i += 1) {
    const angle = rotation + (i * 2 * Math.PI) / sides;
    pts.push(`${(cx + Math.cos(angle) * radius).toFixed(2)},${(cy + Math.sin(angle) * radius).toFixed(2)}`);
  }
  return pts.join(" ");
}

export function renderMoleculeSvg(doc, container, model) {
  const fragment = doc.createDocumentFragment();

  // Naming highlight layer 1 (underlays below bonds; non-colour-only dash patterns).
  if (model.highlights) {
    const underlay = svgEl(doc, "g", {
      class: "naming-highlight-underlay",
      "aria-hidden": "true",
      "pointer-events": "none",
    });
    for (const band of model.highlights.bands) {
      underlay.append(
        svgEl(doc, "line", {
          class: `hl-band ${band.styleClass}`,
          "data-highlight-kind": band.kind,
          "data-bond-id": band.bondId,
          x1: band.x1,
          y1: band.y1,
          x2: band.x2,
          y2: band.y2,
          "stroke-linecap": "round",
        })
      );
    }
    for (const shape of model.highlights.shapes) {
      if (shape.shapeType === "circle-chain") {
        underlay.append(
          svgEl(doc, "circle", {
            class: "hl-shape hl-shape-chain",
            "data-highlight-kind": shape.kind,
            "data-atom-id": shape.atomId,
            cx: shape.x,
            cy: shape.y,
            r: 19,
          })
        );
      } else if (shape.shapeType === "diamond-branches") {
        underlay.append(
          svgEl(doc, "polygon", {
            class: "hl-shape hl-shape-branch",
            "data-highlight-kind": shape.kind,
            "data-atom-id": shape.atomId,
            points: `${shape.x},${shape.y - 22} ${shape.x + 22},${shape.y} ${shape.x},${shape.y + 22} ${shape.x - 22},${shape.y}`,
          })
        );
      } else if (shape.shapeType === "hexagon-fg") {
        underlay.append(
          svgEl(doc, "polygon", {
            class: "hl-shape hl-shape-fg",
            "data-highlight-kind": shape.kind,
            "data-atom-id": shape.atomId,
            points: regularPolygonPoints(shape.x, shape.y, 25, 6, Math.PI / 6),
          })
        );
      }
    }
    fragment.append(underlay);
  }

  // Bonds layer (drawn underneath atom labels).
  const bondsLayer = svgEl(doc, "g", { class: "bonds-layer" });
  for (const bond of model.bonds) {
    const classes = ["bond-group"];
    if (bond.selected) classes.push("is-selected");
    if (bond.hovered) classes.push("is-hovered");
    if (bond.invalid) classes.push("is-invalid");
    if (bond.order === 2) classes.push("order-2");
    if (bond.order === 3) classes.push("order-3");

    const group = svgEl(doc, "g", {
      class: classes.join(" "),
      "data-bond-id": bond.id,
      tabindex: "0",
      role: "button",
      "aria-label": `${bond.ariaLabel}. Activate to apply current tool.`,
    });

    const title = svgEl(doc, "title");
    title.textContent = bond.title;
    group.append(title);

    if (bond.selected || bond.hovered || bond.invalid) {
      bondsLayer.append(
        createHighlightedBondHalo(doc, bond)
      );
    }

    for (const line of bond.lines) {
      group.append(
        svgEl(doc, "line", {
          class: "bond-stroke",
          x1: line.x1,
          y1: line.y1,
          x2: line.x2,
          y2: line.y2,
        })
      );
    }

    group.append(
      svgEl(doc, "line", {
        class: "bond-hit",
        x1: bond.hitLine.x1,
        y1: bond.hitLine.y1,
        x2: bond.hitLine.x2,
        y2: bond.hitLine.y2,
      })
    );

    bondsLayer.append(group);
  }
  fragment.append(bondsLayer);

  // Hydrogen decorations (structural mode only, pointer-transparent).
  const hydrogenLayer = svgEl(doc, "g", {
    class: "hydrogen-layer",
    "aria-hidden": "true",
    "pointer-events": "none",
  });
  if (model.displayMode === "structural") {
    for (const atom of model.atoms) {
      for (const hydrogen of atom.hydrogens) {
        hydrogenLayer.append(
          svgEl(doc, "line", {
            class: "ch-bond",
            x1: hydrogen.x1,
            y1: hydrogen.y1,
            x2: hydrogen.x2,
            y2: hydrogen.y2,
          })
        );
        const label = svgEl(doc, "text", {
          class: "hydrogen-label",
          x: hydrogen.labelX,
          y: hydrogen.labelY,
          "text-anchor": "middle",
          "dominant-baseline": "central",
        });
        label.textContent = "H";
        hydrogenLayer.append(label);
      }
    }
  }
  fragment.append(hydrogenLayer);

  // Atom layer.
  const atomsLayer = svgEl(doc, "g", { class: "atoms-layer" });
  for (const atom of model.atoms) {
    const classes = ["atom-node"];
    if (atom.selected) classes.push("is-selected");
    if (atom.hovered) classes.push("is-hovered");
    if (atom.isConnectSource) classes.push("is-connect-source");
    if (atom.highlightedEndpoint) classes.push("is-bond-endpoint");
    if (atom.invalid) classes.push("is-invalid");
    if (atom.secondaryFragment) classes.push("is-secondary-fragment");
    if (!atom.showLabel) classes.push("is-skeletal");

    const group = svgEl(doc, "g", {
      class: classes.join(" "),
      "data-atom-id": atom.id,
      tabindex: "0",
      role: "button",
      "aria-label": `${atom.ariaLabel}. Activate to apply current tool.`,
    });

    const title = svgEl(doc, "title");
    title.textContent = atom.title;
    group.append(title);

    group.append(
      svgEl(doc, "circle", {
        class: "atom-ring",
        cx: atom.x,
        cy: atom.y,
        r: atom.selected ? 17 : 15,
      })
    );

    if (atom.isConnectSource) {
      group.append(
        svgEl(doc, "circle", {
          class: "source-ring",
          cx: atom.x,
          cy: atom.y,
          r: 21,
        })
      );
    }

    if (atom.showLabel) {
      const label = svgEl(doc, "text", {
        class: `atom-label ${atom.elementColorClass || ""}`.trim(),
        x: atom.x,
        y: atom.y,
        "text-anchor": "middle",
        "dominant-baseline": "central",
      });
      label.textContent = atom.label;
      group.append(label);
    }

    if (atom.invalid) {
      group.append(
        svgEl(doc, "circle", {
          class: "status-badge-bg is-error",
          cx: atom.x - 15,
          cy: atom.y - 15,
          r: 7.5,
        })
      );
      const mark = svgEl(doc, "text", {
        class: "status-badge-text",
        x: atom.x - 15,
        y: atom.y - 14.5,
        "text-anchor": "middle",
        "dominant-baseline": "central",
      });
      mark.textContent = "!";
      group.append(mark);
    }

    if (atom.badge) {
      const badge = svgEl(doc, "text", {
        class: "atom-id-badge",
        x: atom.badge.x,
        y: atom.badge.y,
        "text-anchor": "middle",
        "dominant-baseline": "central",
        "aria-hidden": "true",
      });
      badge.textContent = atom.badge.text;
      group.append(badge);
    }

    // Transparent hit target on top for reliable clicking and touch tapping.
    group.append(
      svgEl(doc, "circle", {
        class: "atom-hit",
        cx: atom.x,
        cy: atom.y,
        r: 22,
      })
    );

    atomsLayer.append(group);
  }
  fragment.append(atomsLayer);

  // Naming highlight labels on top (locant pills and C=C / C≡C tags, text-labelled).
  if (model.highlights && model.highlights.labels.length > 0) {
    const topLayer = svgEl(doc, "g", {
      class: "naming-highlight-toplayer",
      "aria-hidden": "true",
      "pointer-events": "none",
    });
    for (const item of model.highlights.labels) {
      if (item.labelType === "locant-badge") {
        const g = svgEl(doc, "g", {
          class: "hl-locant-group",
          "data-highlight-kind": "numbering",
          "data-atom-id": item.atomId,
          "data-locant": item.locant,
        });
        g.append(
          svgEl(doc, "rect", {
            class: "hl-locant-pill",
            x: item.x - 12,
            y: item.y - 11,
            width: 24,
            height: 22,
            rx: 6,
          })
        );
        const text = svgEl(doc, "text", {
          class: "hl-locant-text",
          x: item.x,
          y: item.y,
          "text-anchor": "middle",
          "dominant-baseline": "central",
        });
        text.textContent = item.text;
        g.append(text);
        topLayer.append(g);
      } else {
        const g = svgEl(doc, "g", {
          class: "hl-unsat-group",
          "data-highlight-kind": "multiple-bonds",
          "data-bond-id": item.bondId,
        });
        g.append(
          svgEl(doc, "rect", {
            class: "hl-unsat-pill",
            x: item.x - 21,
            y: item.y - 11,
            width: 42,
            height: 22,
            rx: 5,
          })
        );
        const text = svgEl(doc, "text", {
          class: "hl-unsat-text",
          x: item.x,
          y: item.y,
          "text-anchor": "middle",
          "dominant-baseline": "central",
        });
        text.textContent = item.text;
        g.append(text);
        topLayer.append(g);
      }
    }
    fragment.append(topLayer);
  }

  container.replaceChildren(fragment);
}

function createHighlightedBondHalo(doc, bond) {
  // Non-interactive highlight underlay, inserted into the bonds layer immediately
  // before its bond group so strokes paint on top.
  const halo = svgEl(doc, "g", {
    class: `bond-halo-group ${bond.selected ? "is-selected" : bond.invalid ? "is-invalid" : "is-hovered"}`,
    "aria-hidden": "true",
    "pointer-events": "none",
  });
  for (const line of bond.lines) {
    halo.append(
      svgEl(doc, "line", {
        class: "bond-halo",
        x1: line.x1,
        y1: line.y1,
        x2: line.x2,
        y2: line.y2,
      })
    );
  }
  return halo;
}
