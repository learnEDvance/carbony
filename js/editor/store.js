/**
 * Editor state controller — pure JavaScript, no DOM dependencies.
 *
 * Responsibilities:
 *  - Owns the chemical graph (molecule) and separate visual positions map.
 *  - Applies validated editing commands and rejects chemically invalid edits
 *    with clear, user-facing feedback (without polluting undo history).
 *  - Manages selection, active tool, view preferences, and undo/redo snapshots.
 *
 * Snapshot invariant: History entries are immutable snapshots. `state.molecule`,
 * `state.positions`, and `state.selection` are replaced (never mutated in place),
 * except during explicit beginGesture/endGesture drag transactions, which commit
 * once at endGesture.
 */

import {
  createMolecule,
  cloneMolecule,
  getAtom,
  getBond,
  getBondBetween,
  getIncidentBonds,
  addAtom,
  removeAtom,
  addBond,
  removeBond,
  setBondOrder,
  nextAtomId,
} from "../chemistry/molecule.js";
import { keyOf } from "../chemistry/graph.js";
import { validateMolecule, canAddBond, canSetBondOrder } from "../chemistry/validation.js";
import { attachFunctionalGroup } from "../chemistry/functional-groups.js";
import { computeAutoLayout } from "./auto-layout.js";
import { History } from "./history.js";
import { TOOLS, TOOL_INFO, bondOrderName } from "./interactions.js";

const DEFAULT_BOND_LENGTH = 96;
const HISTORY_LIMIT = 100;

function clonePositions(positions) {
  const copy = {};
  for (const [key, point] of Object.entries(positions ?? {})) {
    copy[key] = { x: point.x, y: point.y };
  }
  return copy;
}

function positionOf(positions, id) {
  return positions?.[id] ?? positions?.[keyOf(id)];
}

function cleanSelection(molecule, selection) {
  if (!selection) return null;
  if (selection.type === "atom") {
    const atom = getAtom(molecule, selection.id);
    return atom ? { type: "atom", id: atom.id } : null;
  }
  if (selection.type === "bond") {
    const bond = getBond(molecule, selection.id);
    return bond ? { type: "bond", id: bond.id } : null;
  }
  return null;
}

function isOrder(value) {
  return value === 1 || value === 2 || value === 3;
}

export class EditorStore {
  constructor(options = {}) {
    const initialMolecule = options.molecule ? cloneMolecule(options.molecule) : createMolecule();
    const initialPositions = options.positions
      ? clonePositions(options.positions)
      : computeAutoLayout(initialMolecule);

    this._state = {
      molecule: initialMolecule,
      positions: initialPositions,
      selection: null,
      activeTool: TOOLS.includes(options.activeTool) ? options.activeTool : "select",
      bondOrder: isOrder(options.bondOrder) ? options.bondOrder : 1,
      connectSourceId: null,
      displayMode: options.displayMode === "skeletal" ? "skeletal" : "structural",
      showAtomIds: options.showAtomIds !== undefined ? Boolean(options.showAtomIds) : true,
      layoutRevision: 0,
      feedback: {
        id: 0,
        type: "info",
        text: "Workspace ready. Build carbon skeletons and inspect their formulas.",
      },
    };

    this._history = new History(this._makeEntry("Initial workspace"), HISTORY_LIMIT);
    this._gesture = null;
    this._listeners = new Set();
    this._feedbackCounter = 0;
  }

  get state() {
    return this._state;
  }

  getState() {
    return this._state;
  }

  get canUndo() {
    return this._history.canUndo;
  }

  get canRedo() {
    return this._history.canRedo;
  }

  subscribe(listener) {
    this._listeners.add(listener);
    return () => this._listeners.delete(listener);
  }

  _emit(meta = { type: "change" }) {
    for (const listener of [...this._listeners]) {
      listener(this._state, meta);
    }
  }

  _setFeedback(type, text) {
    this._feedbackCounter += 1;
    this._state.feedback = { id: this._feedbackCounter, type, text };
  }

  showFeedback(type, text) {
    this._setFeedback(type, text);
    this._emit({ type: "feedback" });
  }

  _snapshot(label) {
    return {
      molecule: cloneMolecule(this._state.molecule),
      positions: clonePositions(this._state.positions),
      selection: cleanSelection(this._state.molecule, this._state.selection)
        ? { ...this._state.selection }
        : null,
      label,
    };
  }

  _makeEntry(label) {
    return this._snapshot(label);
  }

  _commitMolecule(nextMolecule, nextPositions, label, nextSelection, options = {}) {
    if (this._gesture) {
      // Inside a gesture, apply to working state; caller ends gesture to commit.
      this._state.molecule = nextMolecule;
      this._state.positions = clonePositions(nextPositions);
      this._state.selection = cleanSelection(nextMolecule, nextSelection);
      if (Object.hasOwn(options, "connectSourceId")) {
        this._state.connectSourceId = options.connectSourceId;
      }
      this._gesture.changed = true;
      if (options.message) this._setFeedback(options.messageType ?? "success", options.message);
      this._emit({ type: "change", label });
      return true;
    }

    const cleaned = cleanSelection(nextMolecule, nextSelection);
    const entry = {
      molecule: cloneMolecule(nextMolecule),
      positions: clonePositions(nextPositions),
      selection: cleaned ? { ...cleaned } : null,
      label,
    };
    this._history.commit(entry);
    this._state.molecule = entry.molecule;
    this._state.positions = entry.positions;
    this._state.selection = entry.selection;
    if (Object.hasOwn(options, "connectSourceId")) {
      this._state.connectSourceId = options.connectSourceId;
    } else if (
      this._state.connectSourceId !== null &&
      !getAtom(nextMolecule, this._state.connectSourceId)
    ) {
      this._state.connectSourceId = null;
    }
    if (options.layout) this._state.layoutRevision += 1;
    if (options.message) this._setFeedback(options.messageType ?? "success", options.message);
    this._emit({ type: "change", label });
    return true;
  }

  _syncPresentSelection() {
    // Keep History's present selection fresh without adding an undo entry.
    this._history.replaceCurrent(this._snapshot(this._history.current.label));
  }

  // -------------------------------------------------------------------------
  // Tools and view-only settings (never touch chemical graph or undo history).
  // -------------------------------------------------------------------------

  setTool(tool) {
    if (!TOOLS.includes(tool)) {
      this._setFeedback("error", `Unknown editor tool "${String(tool)}".`);
      this._emit({ type: "feedback" });
      return false;
    }
    if (this._state.activeTool === tool) return true;
    this._state.activeTool = tool;
    if (tool !== "connect") this._state.connectSourceId = null;
    this._setFeedback("info", `${TOOL_INFO[tool].label} tool active.`);
    this._emit({ type: "tool", tool });
    return true;
  }

  setBondOrder(order) {
    if (!isOrder(order)) {
      this._setFeedback("error", "New bond order must be 1 (single), 2 (double), or 3 (triple).");
      this._emit({ type: "feedback" });
      return false;
    }
    this._state.bondOrder = order;
    this._setFeedback("info", `New bond order: ${bondOrderName(order)} (order ${order}).`);
    this._emit({ type: "preferences" });
    return true;
  }

  setDisplayMode(mode) {
    if (mode !== "structural" && mode !== "skeletal") {
      this._setFeedback("error", "Display mode must be structural or skeletal.");
      this._emit({ type: "feedback" });
      return false;
    }
    this._state.displayMode = mode;
    const label =
      mode === "structural"
        ? "Displayed structural formula (all C and H shown)"
        : "Skeletal formula (carbon vertices implicit)";
    this._setFeedback("info", `${label}. Underlying molecular graph unchanged.`);
    this._emit({ type: "preferences" });
    return true;
  }

  setShowAtomIds(show) {
    this._state.showAtomIds = Boolean(show);
    this._emit({ type: "preferences" });
    return true;
  }

  // -------------------------------------------------------------------------
  // Selection and tool-driven canvas activation.
  // -------------------------------------------------------------------------

  selectAtom(atomId) {
    const atom = getAtom(this._state.molecule, atomId);
    if (!atom) return false;
    this._state.selection = { type: "atom", id: atom.id };
    this._syncPresentSelection();
    this._emit({ type: "selection" });
    return true;
  }

  selectBond(bondId) {
    const bond = getBond(this._state.molecule, bondId);
    if (!bond) return false;
    this._state.selection = { type: "bond", id: bond.id };
    this._syncPresentSelection();
    this._emit({ type: "selection" });
    return true;
  }

  clearSelection() {
    if (this._state.selection === null) return;
    this._state.selection = null;
    this._syncPresentSelection();
    this._emit({ type: "selection" });
  }

  startConnection(atomId) {
    const atom = getAtom(this._state.molecule, atomId);
    if (!atom) return false;
    this._state.activeTool = "connect";
    this._state.connectSourceId = atom.id;
    this._state.selection = { type: "atom", id: atom.id };
    this._syncPresentSelection();
    this._setFeedback(
      "info",
      `Source C${atom.id} ready. Click a target carbon to connect with a ${bondOrderName(this._state.bondOrder)} bond.`
    );
    this._emit({ type: "tool" });
    return true;
  }

  /**
   * Updates connect source without overwriting an existing feedback message
   * (used when a drag-connect attempt fails validation).
   */
  setConnectionSourceSilently(atomId) {
    const atom = getAtom(this._state.molecule, atomId);
    this._state.connectSourceId = atom ? atom.id : null;
    this._emit({ type: "tool" });
  }

  cancelConnection(message = true) {
    const hadSource = this._state.connectSourceId !== null;
    this._state.connectSourceId = null;
    if (hadSource && message) {
      this._setFeedback("info", "Connection cancelled.");
      this._emit({ type: "tool" });
    } else {
      this._emit({ type: "selection" });
    }
  }

  handleEscape() {
    if (this._gesture) {
      this.cancelGesture();
      return;
    }
    if (this._state.connectSourceId !== null) {
      this.cancelConnection();
      return;
    }
    if (this._state.selection !== null) {
      this.clearSelection();
      return;
    }
    if (this._state.activeTool !== "select") {
      this.setTool("select");
    }
  }

  /**
   * Unified click/tap action for canvas targets.
   * target: { type: "atom"|"bond"|"canvas", id?: any }
   * point: optional world coordinate { x, y } for adding atoms on the canvas.
   */
  activateTarget(target, point = null) {
    if (!target) return false;
    const tool = this._state.activeTool;

    if (target.type === "canvas") {
      if (tool === "add") {
        return this.addCarbonConnectedSmart(point);
      }
      if (tool === "connect") {
        if (this._state.connectSourceId !== null) this.cancelConnection();
        this.clearSelection();
        return true;
      }
      if (tool === "erase") {
        this.clearSelection();
        return true;
      }
      this.clearSelection();
      return true;
    }

    if (target.type === "atom") {
      const atom = getAtom(this._state.molecule, target.id);
      if (!atom) return false;

      if (tool === "erase") return this.deleteAtom(atom.id);
      if (tool === "add") {
        return this.selectAtom(atom.id);
      }
      if (tool === "connect") {
        return this._connectClickAtom(atom.id);
      }
      if (tool === "bond") {
        this.selectAtom(atom.id);
        this._setFeedback("info", `Selected C${atom.id}. Click a bond line to change its bond order.`);
        this._emit({ type: "feedback" });
        return true;
      }
      return this.selectAtom(atom.id);
    }

    if (target.type === "bond") {
      const bond = getBond(this._state.molecule, target.id);
      if (!bond) return false;

      if (tool === "erase") return this.deleteBond(bond.id);
      if (tool === "bond") return this.cycleBondOrder(bond.id);
      return this.selectBond(bond.id);
    }

    return false;
  }

  _connectClickAtom(atomId) {
    const source = this._state.connectSourceId;
    if (source === null) {
      this._state.connectSourceId = atomId;
      this.selectAtom(atomId);
      this._setFeedback(
        "info",
        `Source C${atomId} selected. Click another carbon to form a ${bondOrderName(this._state.bondOrder)} bond.`
      );
      this._emit({ type: "tool" });
      return true;
    }

    if (keyOf(source) === keyOf(atomId)) {
      this.cancelConnection(false);
      this.clearSelection();
      this._setFeedback("info", "Connection cancelled (clicked the same source carbon).");
      this._emit({ type: "feedback" });
      return true;
    }

    return this.connectAtoms(source, atomId, this._state.bondOrder, { continueFromTarget: true });
  }

  // -------------------------------------------------------------------------
  // Graph editing commands (all atomic, validated, undoable).
  // -------------------------------------------------------------------------

  /**
   * Adds a standalone carbon atom at the given position (or an automatic free spot).
   */
  addCarbon(point = null) {
    const position = point && Number.isFinite(point.x) && Number.isFinite(point.y)
      ? { x: point.x, y: point.y }
      : this.findFreePosition();
    const newId = nextAtomId(this._state.molecule);
    let next;
    try {
      next = addAtom(this._state.molecule, { id: newId });
    } catch (error) {
      this._setFeedback("error", error.message);
      this._emit({ type: "feedback" });
      return null;
    }

    const positions = clonePositions(this._state.positions);
    positions[newId] = { x: position.x, y: position.y };
    const validation = validateMolecule(next);

    this._commitMolecule(next, positions, `Add carbon C${newId}`, { type: "atom", id: newId }, {
      message: `Added carbon C${newId}. It currently carries ${validation.hydrogenCounts.get(newId) ?? 4} implicit H.`,
      messageType: validation.connected ? "success" : "warning",
    });
    return newId;
  }

  /**
   * Add-mode empty-canvas click: connects to the single selected atom if one exists
   * (forming a chain step atomically), otherwise adds a standalone carbon.
   */
  addCarbonConnectedSmart(point) {
    if (this._state.selection?.type === "atom") {
      const parentId = this._state.selection.id;
      if (point) {
        const existingNear = this._findAtomNear(point, 40);
        if (existingNear !== null) {
          this.selectAtom(existingNear);
          this._setFeedback("info", `Clicked near C${existingNear}; selected it instead of overlapping atoms.`);
          this._emit({ type: "feedback" });
          return true;
        }
      }
      const parentPosition = positionOf(this._state.positions, parentId);
      const targetPoint =
        point && parentPosition
          ? clampAlongRay(parentPosition, point, DEFAULT_BOND_LENGTH, 30, 150)
          : this.findFreePositionNear(parentId);
      return this.addBondedCarbonAt(parentId, targetPoint, this._state.bondOrder, { keepChainSelection: true }) !== null;
    }

    const chosen = point ?? this.findFreePosition();
    if (this._findAtomNear(chosen, 38) !== null) {
      const nearId = this._findAtomNear(chosen, 38);
      this.selectAtom(nearId);
      this._setFeedback("info", `Too close to existing carbon C${nearId}; selected it instead.`);
      this._emit({ type: "feedback" });
      return true;
    }
    return this.addCarbon(chosen) !== null;
  }

  /**
   * Adds a carbon bonded to `parentId` at a non-overlapping direction (or `angle`).
   * Returns new atom ID, or null if rejected.
   */
  addBondedCarbon(parentId = null, options = {}) {
    const resolvedParentId =
      parentId ?? (this._state.selection?.type === "atom" ? this._state.selection.id : null);
    if (resolvedParentId === null || !getAtom(this._state.molecule, resolvedParentId)) {
      this._setFeedback("error", "Select a carbon atom first to attach a new bonded carbon to it.");
      this._emit({ type: "feedback" });
      return null;
    }

    const parentPos = positionOf(this._state.positions, resolvedParentId) ?? { x: 0, y: 0 };
    const baseAngle =
      typeof options.angle === "number"
        ? options.angle
        : this._pickExtensionAngle(resolvedParentId, parentPos);
    const order = options.order ?? this._state.bondOrder;

    // Try preferred direction first, then nearby directions if another atom is in the way.
    const angleOffsets = [0, Math.PI / 5, -Math.PI / 5, (2 * Math.PI) / 5, -(2 * Math.PI) / 5, Math.PI];
    for (const offset of angleOffsets) {
      const angle = baseAngle + offset;
      const candidatePoint = {
        x: Math.round(parentPos.x + Math.cos(angle) * DEFAULT_BOND_LENGTH),
        y: Math.round(parentPos.y + Math.sin(angle) * DEFAULT_BOND_LENGTH),
      };
      if (this._isPositionFree(candidatePoint, 66)) {
        return this.addBondedCarbonAt(resolvedParentId, candidatePoint, order, {
          keepChainSelection: true,
        });
      }
    }

    this._setFeedback(
      "warning",
      `No clear space around C${resolvedParentId} to attach a carbon without overlap. Drag nearby atoms apart or use Auto-arrange, then try again.`
    );
    this._emit({ type: "feedback" });
    return null;
  }

  addBondedCarbonAt(parentId, point, order, { keepChainSelection = true } = {}) {
    const parent = getAtom(this._state.molecule, parentId);
    if (!parent) return null;
    if (!isOrder(order)) {
      this._setFeedback("error", "Bond order must be 1, 2, or 3.");
      this._emit({ type: "feedback" });
      return null;
    }

    const newId = nextAtomId(this._state.molecule);
    let candidate = addAtom(this._state.molecule, { id: newId });
    const check = canAddBond(candidate, parent.id, newId, order);
    if (!check.ok) {
      this._setFeedback("error", `Cannot attach C${newId} to C${parent.id} with a ${bondOrderName(order)} bond: ${check.message}`);
      this._emit({ type: "feedback" });
      return null;
    }

    candidate = addBond(candidate, parent.id, newId, order);
    const positions = clonePositions(this._state.positions);
    positions[newId] = { x: Math.round(point.x * 10) / 10, y: Math.round(point.y * 10) / 10 };

    this._commitMolecule(
      candidate,
      positions,
      `Add bonded carbon C${newId}`,
      { type: "atom", id: newId },
      {
        connectSourceId: this._state.activeTool === "connect" && keepChainSelection ? newId : this._state.connectSourceId,
        message: `Added carbon C${newId} bonded to C${parent.id} (${bondOrderName(order)} bond).`,
        messageType: "success",
      }
    );
    return newId;
  }

  /**
   * Attach a supported functional/substituent group to a carbon atom.
   * Supported groupKind: "oh" (-OH), "carbonyl-o" (=O), "F", "Cl", "Br", "I", "nitro" (-NO2).
   * Validates the resulting molecule before committing; undoable as one action.
   * Returns array of newly added atom IDs on success, or null on rejection.
   */
  attachGroup(groupKind, parentId = null, options = {}) {
    const targetId =
      parentId ?? (this._state.selection?.type === "atom" ? this._state.selection.id : null);
    if (targetId === null || targetId === undefined) {
      this._setFeedback("info", "Select a carbon atom first, then click a functional group to attach it.");
      this._emit({ type: "feedback" });
      return null;
    }
    const parent = getAtom(this._state.molecule, targetId);
    if (!parent) {
      this._setFeedback("error", `Atom ${String(targetId)} is no longer on the canvas.`);
      this._emit({ type: "feedback" });
      return null;
    }
    if (parent.element !== "C") {
      this._setFeedback("error", `Functional groups attach to carbon atoms in this scope; ${parent.element}${parent.id} is not a carbon.`);
      this._emit({ type: "feedback" });
      return null;
    }

    let built;
    try {
      built = attachFunctionalGroup(this._state.molecule, parent.id, groupKind);
    } catch (error) {
      this._setFeedback("error", error.message ?? "Unsupported functional group.");
      this._emit({ type: "feedback" });
      return null;
    }

    const validation = validateMolecule(built.molecule);
    if (!validation.valid) {
      const firstError = validation.errors[0];
      this._setFeedback(
        "error",
        `Cannot attach group to C${parent.id}: ${firstError ? firstError.message : "valency limit exceeded"}.`
      );
      this._emit({ type: "feedback" });
      return null;
    }

    const parentPos = positionOf(this._state.positions, parent.id) ?? { x: 0, y: 0 };
    const baseAngle =
      typeof options.angle === "number"
        ? options.angle
        : this._pickExtensionAngle(parent.id, parentPos);
    const positions = clonePositions(this._state.positions);

    if (built.groupKind === "nitro") {
      // Trigonal geometry around N: C–N at baseAngle, O atoms at baseAngle ± 122° from N.
      const nId = built.newAtomIds[0];
      const o1Id = built.newAtomIds[1];
      const o2Id = built.newAtomIds[2];
      const nx = Math.round(parentPos.x + Math.cos(baseAngle) * DEFAULT_BOND_LENGTH);
      const ny = Math.round(parentPos.y + Math.sin(baseAngle) * DEFAULT_BOND_LENGTH);
      positions[nId] = { x: nx, y: ny };
      const spread = 2.12; // ~121.5 degrees
      positions[o1Id] = {
        x: Math.round(nx + Math.cos(baseAngle + spread) * 78),
        y: Math.round(ny + Math.sin(baseAngle + spread) * 78),
      };
      positions[o2Id] = {
        x: Math.round(nx + Math.cos(baseAngle - spread) * 78),
        y: Math.round(ny + Math.sin(baseAngle - spread) * 78),
      };
    } else {
      const radius = built.groupKind === "carbonyl-o" ? 88 : DEFAULT_BOND_LENGTH;
      const angleOffsets = [0, Math.PI / 5, -Math.PI / 5, (2 * Math.PI) / 5, -(2 * Math.PI) / 5, Math.PI, Math.PI / 2, -Math.PI / 2];
      let placed = null;
      for (const offset of angleOffsets) {
        const a = baseAngle + offset;
        const candidatePoint = {
          x: Math.round(parentPos.x + Math.cos(a) * radius),
          y: Math.round(parentPos.y + Math.sin(a) * radius),
        };
        if (this._isPositionFree(candidatePoint, 64)) {
          placed = candidatePoint;
          break;
        }
      }
      if (!placed) {
        const a = baseAngle + Math.PI / 3;
        placed = {
          x: Math.round(parentPos.x + Math.cos(a) * radius),
          y: Math.round(parentPos.y + Math.sin(a) * radius),
        };
      }
      positions[built.newAtomIds[0]] = placed;
    }

    const labelMap = {
      oh: "–OH (hydroxyl)",
      "carbonyl-o": "=O (carbonyl oxygen)",
      F: "–F (fluoro)",
      Cl: "–Cl (chloro)",
      Br: "–Br (bromo)",
      I: "–I (iodo)",
      nitro: "–NO₂ (nitro)",
    };
    const groupLabel = labelMap[built.groupKind] ?? groupKind;
    const firstNewId = built.newAtomIds[0];

    this._commitMolecule(
      built.molecule,
      positions,
      `Attach ${groupLabel} to C${parent.id}`,
      { type: "atom", id: firstNewId },
      {
        message: `Attached ${groupLabel} to C${parent.id}.`,
        messageType: "success",
      }
    );
    return built.newAtomIds;
  }

  /**
   * Attach a carboxyl group –C(=O)–OH in a single undoable action (valency-checked).
   */
  attachCarboxylGroup(parentId = null) {
    const targetId =
      parentId ?? (this._state.selection?.type === "atom" ? this._state.selection.id : null);
    const parent = targetId !== null && targetId !== undefined ? getAtom(this._state.molecule, targetId) : null;
    if (!parent || parent.element !== "C") {
      this._setFeedback("info", "Select a carbon atom first to attach a carboxyl group (–COOH).");
      this._emit({ type: "feedback" });
      return null;
    }
    let next = attachFunctionalGroup(this._state.molecule, parent.id, "carbonyl-o");
    const carbonylOId = next.newAtomIds[0];
    const step2 = attachFunctionalGroup(next.molecule, parent.id, "oh");
    next = { molecule: step2.molecule, newAtomIds: [carbonylOId, ...step2.newAtomIds] };
    const validation = validateMolecule(next.molecule);
    if (!validation.valid) {
      this._setFeedback("error", `Cannot attach –COOH to C${parent.id}: ${validation.errors[0]?.message ?? "valency exceeded"}.`);
      this._emit({ type: "feedback" });
      return null;
    }
    const parentPos = positionOf(this._state.positions, parent.id) ?? { x: 0, y: 0 };
    const baseAngle = this._pickExtensionAngle(parent.id, parentPos);
    const positions = clonePositions(this._state.positions);
    positions[next.newAtomIds[0]] = {
      x: Math.round(parentPos.x + Math.cos(baseAngle + 0.55) * 86),
      y: Math.round(parentPos.y + Math.sin(baseAngle + 0.55) * 86),
    };
    positions[next.newAtomIds[1]] = {
      x: Math.round(parentPos.x + Math.cos(baseAngle - 0.55) * 96),
      y: Math.round(parentPos.y + Math.sin(baseAngle - 0.55) * 96),
    };
    this._commitMolecule(
      next.molecule,
      positions,
      `Attach –COOH to C${parent.id}`,
      { type: "atom", id: next.newAtomIds[0] },
      { message: `Attached carboxyl group –COOH to C${parent.id}.`, messageType: "success" }
    );
    return next.newAtomIds;
  }

  extendAtomToPoint(fromId, point, order = this.state.bondOrder) {
    const parent = getAtom(this._state.molecule, fromId);
    const parentPos = positionOf(this._state.positions, fromId);
    if (!parent || !parentPos) return false;
    const targetPoint = clampAlongRay(parentPos, point, DEFAULT_BOND_LENGTH, 60, 140);
    return this.addBondedCarbonAt(parent.id, targetPoint, order, { keepChainSelection: true }) !== null;
  }

  connectAtoms(fromId, toId, order = this.state.bondOrder, { continueFromTarget = false } = {}) {
    const from = getAtom(this._state.molecule, fromId);
    const to = getAtom(this._state.molecule, toId);
    if (!from || !to) {
      this._setFeedback("error", "Both endpoints must be existing carbons on the canvas.");
      this._emit({ type: "feedback" });
      return false;
    }

    const check = canAddBond(this._state.molecule, from.id, to.id, order);
    if (!check.ok) {
      this._setFeedback("error", `Cannot connect C${from.id}–C${to.id}: ${check.message}`);
      this._emit({ type: "feedback" });
      return false;
    }

    const next = addBond(this._state.molecule, from.id, to.id, order);
    const newBond = getBondBetween(next, from.id, to.id);
    const nextSource = continueFromTarget ? to.id : this._state.connectSourceId;

    this._commitMolecule(
      next,
      this._state.positions,
      `Connect C${from.id}–C${to.id} (${order})`,
      newBond ? { type: "bond", id: newBond.id } : { type: "atom", id: to.id },
      {
        connectSourceId: this._state.activeTool === "connect" ? nextSource : null,
        message: continueFromTarget
          ? `Connected C${from.id}–C${to.id} with a ${bondOrderName(order)} bond. C${to.id} is now the source (Esc to stop).`
          : `Connected C${from.id} and C${to.id} with a ${bondOrderName(order)} bond.`,
        messageType: "success",
      }
    );
    return true;
  }

  setBondOrderFor(bondId, order) {
    const bond = getBond(this._state.molecule, bondId);
    if (!bond) {
      this._setFeedback("error", "Select an existing bond first to change its bond order.");
      this._emit({ type: "feedback" });
      return false;
    }
    if (!isOrder(order)) {
      this._setFeedback("error", "Bond order must be 1 (single), 2 (double), or 3 (triple).");
      this._emit({ type: "feedback" });
      return false;
    }

    this._state.selection = { type: "bond", id: bond.id };
    if (bond.order === order) {
      this._syncPresentSelection();
      this._setFeedback("info", `Bond C${bond.from}–C${bond.to} is already a ${bondOrderName(order)} bond.`);
      this._emit({ type: "selection" });
      return true;
    }

    const check = canSetBondOrder(this._state.molecule, bond.id, order);
    if (!check.ok) {
      this._syncPresentSelection();
      this._setFeedback(
        "error",
        `Cannot make C${bond.from}–C${bond.to} a ${bondOrderName(order)} bond: ${check.message}`
      );
      this._emit({ type: "feedback" });
      return false;
    }

    const next = setBondOrder(this._state.molecule, bond.id, order);
    return this._commitMolecule(
      next,
      this._state.positions,
      `Set bond ${bondId} to ${order}`,
      { type: "bond", id: bond.id },
      {
        message: `Changed C${bond.from}–C${bond.to} to a ${bondOrderName(order)} bond (order ${order}).`,
        messageType: "success",
      }
    );
  }

  cycleBondOrder(bondId) {
    const bond = getBond(this._state.molecule, bondId);
    if (!bond) return false;
    const nextOrder = bond.order === 1 ? 2 : bond.order === 2 ? 3 : 1;
    const ok = this.setBondOrderFor(bond.id, nextOrder);
    if (!ok) {
      let maxOrder = 0;
      for (const candidateOrder of [1, 2, 3]) {
        if (canSetBondOrder(this._state.molecule, bond.id, candidateOrder).ok) maxOrder = candidateOrder;
      }
      if (maxOrder > 0 && maxOrder < nextOrder) {
        this._setFeedback(
          "error",
          `Cannot change C${bond.from}–C${bond.to} to order ${nextOrder}: carbon valency (max 4 bond units per C) allows at most order ${maxOrder} here. Lower neighbouring bond orders or remove branches first.`
        );
        this._emit({ type: "feedback" });
      }
    }
    return ok;
  }

  deleteAtom(atomId) {
    const atom = getAtom(this._state.molecule, atomId);
    if (!atom) {
      this._setFeedback("error", `Carbon C${String(atomId)} is no longer on the canvas.`);
      this._emit({ type: "feedback" });
      return false;
    }
    const incidentCount = getIncidentBonds(this._state.molecule, atom.id).length;
    const next = removeAtom(this._state.molecule, atom.id);
    const positions = clonePositions(this._state.positions);
    delete positions[atom.id];
    delete positions[keyOf(atom.id)];

    const nextSelection = this._state.selection?.type === "atom" && keyOf(this._state.selection.id) === keyOf(atom.id)
      ? null
      : this._state.selection;
    const nextSource =
      this._state.connectSourceId !== null && keyOf(this._state.connectSourceId) === keyOf(atom.id)
        ? null
        : this._state.connectSourceId;

    return this._commitMolecule(next, positions, `Delete carbon C${atom.id}`, nextSelection, {
      connectSourceId: nextSource,
      message: `Deleted carbon C${atom.id}${incidentCount > 0 ? ` and ${incidentCount} attached bond${incidentCount === 1 ? "" : "s"}` : ""}.`,
      messageType: "info",
    });
  }

  deleteBond(bondId) {
    const bond = getBond(this._state.molecule, bondId);
    if (!bond) {
      this._setFeedback("error", `Bond ${String(bondId)} is no longer on the canvas.`);
      this._emit({ type: "feedback" });
      return false;
    }
    const next = removeBond(this._state.molecule, bond.id);
    const nextSelection = this._state.selection?.type === "bond" && keyOf(this._state.selection.id) === keyOf(bond.id)
      ? { type: "atom", id: bond.from }
      : this._state.selection;

    return this._commitMolecule(next, this._state.positions, `Delete bond C${bond.from}–C${bond.to}`, nextSelection, {
      message: `Deleted ${bondOrderName(bond.order)} bond C${bond.from}–C${bond.to}.`,
      messageType: "info",
    });
  }

  deleteSelection() {
    const selection = this._state.selection;
    if (!selection) {
      this._setFeedback("info", "Nothing selected to delete. Click an atom or bond first.");
      this._emit({ type: "feedback" });
      return false;
    }
    return selection.type === "atom"
      ? this.deleteAtom(selection.id)
      : this.deleteBond(selection.id);
  }

  // -------------------------------------------------------------------------
  // Position gestures (one undo step per drag), layout, clear, examples.
  // -------------------------------------------------------------------------

  beginGesture(label = "Move atom") {
    if (this._gesture) return;
    this._gesture = {
      before: this._snapshot(label),
      label,
      changed: false,
    };
  }

  moveAtom(atomId, point, { transient = false } = {}) {
    const atom = getAtom(this._state.molecule, atomId);
    if (!atom || !point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;

    const current = positionOf(this._state.positions, atom.id) ?? { x: 0, y: 0 };
    const rounded = { x: Math.round(point.x * 100) / 100, y: Math.round(point.y * 100) / 100 };
    if (Math.abs(current.x - rounded.x) < 0.01 && Math.abs(current.y - rounded.y) < 0.01) {
      return false;
    }

    const ownGesture = !transient && !this._gesture;
    if (ownGesture) this.beginGesture(`Move C${atom.id}`);

    this._state.positions = {
      ...this._state.positions,
      [atom.id]: rounded,
    };
    if (this._gesture) this._gesture.changed = true;

    if (ownGesture) {
      return this.endGesture();
    }
    this._emit({ type: "move", transient: true });
    return true;
  }

  nudgeAtom(atomId, dx, dy) {
    const current = positionOf(this._state.positions, atomId);
    if (!current) return false;
    this.beginGesture(`Move C${atomId}`);
    this.moveAtom(atomId, { x: current.x + dx, y: current.y + dy }, { transient: true });
    return this.endGesture();
  }

  endGesture() {
    if (!this._gesture) return false;
    const gesture = this._gesture;
    this._gesture = null;
    if (gesture.changed) {
      const label = gesture.label || "Move atom";
      this._commitMolecule(
        this._state.molecule,
        this._state.positions,
        label,
        this._state.selection,
        { message: `Moved ${label.replace(/^Move /, "")} (visual position only).`, messageType: "info" }
      );
    }
    return gesture.changed;
  }

  cancelGesture() {
    if (!this._gesture) return false;
    const before = this._gesture.before;
    this._gesture = null;
    this._state.molecule = before.molecule;
    this._state.positions = before.positions;
    this._state.selection = before.selection;
    this._setFeedback("info", "Cancelled position change.");
    this._emit({ type: "change", label: "cancelGesture" });
    return true;
  }

  autoArrange() {
    if (this._state.molecule.atoms.length === 0) {
      this._setFeedback("info", "Canvas is empty — nothing to arrange.");
      this._emit({ type: "feedback" });
      return false;
    }
    const nextPositions = computeAutoLayout(this._state.molecule);
    return this._commitMolecule(
      this._state.molecule,
      nextPositions,
      "Auto-arrange positions",
      this._state.selection,
      {
        layout: true,
        message: "Re-arranged visual positions for clarity. Chemical connectivity is unchanged.",
        messageType: "success",
      }
    );
  }

  clear() {
    if (this._state.molecule.atoms.length === 0) {
      this._setFeedback("info", "Workspace is already empty.");
      this._emit({ type: "feedback" });
      return false;
    }
    return this._commitMolecule(createMolecule(), {}, "Clear workspace", null, {
      connectSourceId: null,
      message: "Workspace cleared. Press Ctrl/Cmd+Z or click Undo to restore it.",
      messageType: "info",
    });
  }

  loadMolecule(molecule, label = "Structure") {
    const validation = validateMolecule(molecule);
    if (!validation.valid) {
      this._setFeedback(
        "error",
        `Cannot load ${label}: it contains unsupported or invalid structures (${validation.errors[0]?.message ?? "validation failed"}).`
      );
      this._emit({ type: "feedback" });
      return false;
    }
    const cloned = cloneMolecule(molecule);
    const positions = computeAutoLayout(cloned);
    return this._commitMolecule(cloned, positions, `Load ${label}`, null, {
      connectSourceId: null,
      layout: true,
      message: `Loaded ${label}.`,
      messageType: "success",
    });
  }

  undo() {
    if (this._gesture) this.endGesture();
    if (!this.canUndo) {
      this._setFeedback("info", "Nothing to undo.");
      this._emit({ type: "feedback" });
      return false;
    }
    const undoneLabel = this._history.current.label;
    const entry = this._history.undo();
    this._restoreEntry(entry, `Undid: ${undoneLabel}.`);
    return true;
  }

  redo() {
    if (this._gesture) this.endGesture();
    if (!this.canRedo) {
      this._setFeedback("info", "Nothing to redo.");
      this._emit({ type: "feedback" });
      return false;
    }
    const entry = this._history.redo();
    this._restoreEntry(entry, `Redid: ${entry.label}.`);
    return true;
  }

  _restoreEntry(entry, message) {
    this._state.molecule = cloneMolecule(entry.molecule);
    this._state.positions = clonePositions(entry.positions);
    this._state.selection = cleanSelection(this._state.molecule, entry.selection);
    this._state.connectSourceId = null;
    this._setFeedback("info", message);
    this._emit({ type: "change", label: entry.label });
  }

  // -------------------------------------------------------------------------
  // Position helpers.
  // -------------------------------------------------------------------------

  findFreePosition() {
    const atoms = this._state.molecule.atoms;
    if (atoms.length === 0) return { x: 0, y: 0 };
    const radii = [0, 110, 160, 220, 280];
    for (const radius of radii) {
      const steps = radius === 0 ? 1 : 12;
      for (let i = 0; i < steps; i += 1) {
        const angle = (2 * Math.PI * i) / steps - Math.PI / 2;
        const candidate = {
          x: Math.round(Math.cos(angle) * radius),
          y: Math.round(Math.sin(angle) * radius),
        };
        if (this._isPositionFree(candidate, 75)) return candidate;
      }
    }
    return { x: atoms.length * 90, y: 0 };
  }

  findFreePositionNear(atomId) {
    const origin = positionOf(this._state.positions, atomId) ?? { x: 0, y: 0 };
    const angle = this._pickExtensionAngle(atomId, origin);
    return {
      x: origin.x + Math.cos(angle) * DEFAULT_BOND_LENGTH,
      y: origin.y + Math.sin(angle) * DEFAULT_BOND_LENGTH,
    };
  }

  _pickExtensionAngle(parentId, parentPos) {
    const neighbours = getIncidentBonds(this._state.molecule, parentId)
      .map((bond) => {
        const neighbourId = keyOf(bond.from) === keyOf(parentId) ? bond.to : bond.from;
        const pos = positionOf(this._state.positions, neighbourId);
        return pos ? Math.atan2(pos.y - parentPos.y, pos.x - parentPos.x) : null;
      })
      .filter((angle) => angle !== null);

    if (neighbours.length === 0) return -Math.PI / 2;
    neighbours.sort((a, b) => a - b);
    let bestGap = -1;
    let bestAngle = neighbours[0] + Math.PI;
    for (let i = 0; i < neighbours.length; i += 1) {
      const start = neighbours[i];
      const end = i + 1 < neighbours.length ? neighbours[i + 1] : neighbours[0] + 2 * Math.PI;
      if (end - start > bestGap) {
        bestGap = end - start;
        bestAngle = start + (end - start) / 2;
      }
    }
    return bestAngle;
  }

  _isPositionFree(point, minDistance) {
    for (const atom of this._state.molecule.atoms) {
      const pos = positionOf(this._state.positions, atom.id);
      if (pos && Math.hypot(pos.x - point.x, pos.y - point.y) < minDistance) return false;
    }
    return true;
  }

  _findAtomNear(point, radius) {
    let best = null;
    let bestDistance = radius;
    for (const atom of this._state.molecule.atoms) {
      const pos = positionOf(this._state.positions, atom.id);
      if (!pos) continue;
      const distance = Math.hypot(pos.x - point.x, pos.y - point.y);
      if (distance <= bestDistance) {
        best = atom.id;
        bestDistance = distance;
      }
    }
    return best;
  }
}

function clampAlongRay(origin, target, preferredLength, minLength, maxLength) {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const distance = Math.hypot(dx, dy);
  if (distance < 0.001) return { x: origin.x + preferredLength, y: origin.y };
  const length = Math.min(maxLength, Math.max(minLength, distance));
  return { x: origin.x + (dx / distance) * length, y: origin.y + (dy / distance) * length };
}
