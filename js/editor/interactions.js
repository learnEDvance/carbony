/**
 * Pure interaction helpers: hit testing, tool metadata, and keyboard mapping.
 * No DOM access here, so these rules are directly unit-testable in Node.
 */

export const TOOLS = Object.freeze(["select", "add", "connect", "bond", "erase"]);

export const TOOL_INFO = Object.freeze({
  select: {
    id: "select",
    label: "Select / Move",
    shortcut: "V",
    hint: "Click an atom or bond to select it. Drag atoms to move them; drag the background to pan. Double-click a bond to cycle its order.",
  },
  add: {
    id: "add",
    label: "Add carbon",
    shortcut: "C",
    hint: "Click an empty spot to add C (if one carbon is selected, the new carbon bonds to it automatically). Click an atom to choose the chain start.",
  },
  connect: {
    id: "connect",
    label: "Connect atoms",
    shortcut: "B",
    hint: "Click two carbons to bond them, or drag from a carbon to another carbon — or to an empty spot to extend the chain. Esc stops.",
  },
  bond: {
    id: "bond",
    label: "Bond order",
    shortcut: "O",
    hint: "Click a bond line to cycle single (1) → double (2) → triple (3) → single. Or select a bond and press 1, 2, or 3.",
  },
  erase: {
    id: "erase",
    label: "Erase",
    shortcut: "E",
    hint: "Click any carbon to delete it (and its bonds), or click a bond line to delete just that bond. Undo restores mistakes.",
  },
});

export function bondOrderName(order) {
  return order === 1 ? "single" : order === 2 ? "double" : order === 3 ? "triple" : "invalid";
}

export function pointToSegmentDistance(point, start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) {
    const distance = Math.hypot(point.x - start.x, point.y - start.y);
    return { distance, t: 0, closest: { x: start.x, y: start.y } };
  }
  const rawT = ((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared;
  const t = Math.max(0, Math.min(1, rawT));
  const closest = { x: start.x + t * dx, y: start.y + t * dy };
  return { distance: Math.hypot(point.x - closest.x, point.y - closest.y), t, closest };
}

function positionFor(positions, id) {
  return positions?.[id] ?? positions?.[String(id)];
}

export function hitTestAtom(molecule, positions, point, radius = 24) {
  let best = null;
  let bestDistance = radius;

  for (const atom of molecule?.atoms ?? []) {
    const position = positionFor(positions, atom.id);
    if (!position) continue;
    const distance = Math.hypot(point.x - position.x, point.y - position.y);
    if (distance <= bestDistance) {
      // Tie-break toward earlier atom for determinism (strict < unless equal).
      if (best === null || distance < bestDistance || bestDistance === radius) {
        best = atom.id;
        bestDistance = distance;
      }
    }
  }

  return best;
}

export function hitTestBond(molecule, positions, point, tolerance = 12) {
  let best = null;
  let bestDistance = tolerance;

  for (const bond of molecule?.bonds ?? []) {
    const start = positionFor(positions, bond.from);
    const end = positionFor(positions, bond.to);
    if (!start || !end) continue;
    const { distance } = pointToSegmentDistance(point, start, end);
    if (distance <= bestDistance) {
      best = bond.id;
      bestDistance = distance;
    }
  }

  return best;
}

function isEditableTarget(target) {
  if (!target || typeof target !== "object") return false;
  if (target.isContentEditable) return true;
  const tag = String(target.tagName ?? "").toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select";
}

/**
 * Maps a keyboard event-like object to an editor action descriptor, or null when
 * the event should be left to the browser/page.
 */
export function getKeyboardAction(event, state) {
  const key = event.key;
  if (typeof key !== "string") return null;

  if (key === "Escape") {
    return { type: "escape" };
  }

  if (isEditableTarget(event.target)) return null;

  const mod = Boolean(event.ctrlKey || event.metaKey);
  const lower = key.toLowerCase();

  if (mod && !event.altKey) {
    if (lower === "z" && !event.shiftKey) return { type: "undo" };
    if ((lower === "z" && event.shiftKey) || (lower === "y" && !event.shiftKey)) return { type: "redo" };
    return null; // Never hijack browser shortcuts like Ctrl+R / Ctrl+L / Ctrl+C.
  }

  if (event.altKey) return null;

  if (key === "Delete" || key === "Backspace") return { type: "deleteSelection" };

  if (key.startsWith("Arrow")) {
    if (state?.selection?.type === "atom") {
      const step = event.shiftKey ? 25 : 10;
      const delta = {
        ArrowLeft: { x: -step, y: 0 },
        ArrowRight: { x: step, y: 0 },
        ArrowUp: { x: 0, y: -step },
        ArrowDown: { x: 0, y: step },
      }[key];
      return { type: "nudgeSelectedAtom", delta };
    }
    return null;
  }

  if (key === "1" || key === "2" || key === "3") {
    return { type: "orderShortcut", order: Number(key) };
  }

  switch (lower) {
    case "v":
      return { type: "setTool", tool: "select" };
    case "c":
      return { type: "setTool", tool: "add" };
    case "b":
      return { type: "setTool", tool: "connect" };
    case "o":
      return { type: "setTool", tool: "bond" };
    case "e":
      return { type: "setTool", tool: "erase" };
    case "l":
      return { type: "autoArrange" };
    case "f":
    case "0":
      return { type: "fitView" };
    case "+":
    case "=":
      return { type: "zoomIn" };
    case "-":
    case "_":
      return { type: "zoomOut" };
    case "a":
      if (state?.selection?.type === "atom") return { type: "addBondedCarbon" };
      return { type: "addCarbon" };
    default:
      return null;
  }
}
