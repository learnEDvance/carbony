/**
 * Interactive SVG canvas — owns viewport (pan/zoom/fit), pointer/touch gestures,
 * drag-to-connect preview, pinch-to-zoom, keyboard activation of SVG nodes, and
 * re-rendering through drawing.js. Chemical rules stay in store.js and chemistry/.
 */

import { validateMolecule } from "../chemistry/validation.js";
import { getAtom, getBond } from "../chemistry/molecule.js";
import { keyOf } from "../chemistry/graph.js";
import { buildSceneModel, renderMoleculeSvg } from "./drawing.js";
import { hitTestAtom, hitTestBond } from "./interactions.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const DEFAULT_VIEW = Object.freeze({ x: -480, y: -300, width: 960, height: 600 });
const MIN_VIEW_WIDTH = 180;
const MAX_VIEW_WIDTH = 5200;
const DOUBLE_TAP_MS = 380;
const DOUBLE_TAP_MAX_DIST = 28;
const DOUBLE_CLICK_GUARD_MS = 50;

export class MoleculeCanvas {
  constructor({ svg, sceneGroup, overlayGroup, store }) {
    this.svg = svg;
    this.sceneGroup = sceneGroup;
    this.overlayGroup = overlayGroup;
    this.store = store;

    this.view = { ...DEFAULT_VIEW };
    this.hover = null;
    this.gesture = null;
    this.pinch = null;
    this.activePointers = new Map();
    this._lastBondTap = null;
    this._lastCycleGuard = null;
    this._lastLayoutRevision = store.state.layoutRevision;
    this.highlights = null;

    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onPointerCancel = this._onPointerCancel.bind(this);
    this._onPointerLeave = this._onPointerLeave.bind(this);
    this._onDoubleClick = this._onDoubleClick.bind(this);
    this._onWheel = this._onWheel.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);

    svg.addEventListener("pointerdown", this._onPointerDown);
    svg.addEventListener("pointermove", this._onPointerMove);
    svg.addEventListener("pointerup", this._onPointerUp);
    svg.addEventListener("pointercancel", this._onPointerCancel);
    svg.addEventListener("pointerleave", this._onPointerLeave);
    svg.addEventListener("dblclick", this._onDoubleClick);
    svg.addEventListener("wheel", this._onWheel, { passive: false });
    svg.addEventListener("keydown", this._onKeyDown);

    this._unsubscribe = store.subscribe((_state, meta) => {
      if (this.store.state.layoutRevision !== this._lastLayoutRevision) {
        this._lastLayoutRevision = this.store.state.layoutRevision;
        this.render();
        this.fitToView();
        return;
      }
      this.render(meta);
    });

    this.render();
    this.fitToView();
  }

  destroy() {
    this._unsubscribe?.();
    this.svg.removeEventListener("pointerdown", this._onPointerDown);
    this.svg.removeEventListener("pointermove", this._onPointerMove);
    this.svg.removeEventListener("pointerup", this._onPointerUp);
    this.svg.removeEventListener("pointercancel", this._onPointerCancel);
    this.svg.removeEventListener("pointerleave", this._onPointerLeave);
    this.svg.removeEventListener("dblclick", this._onDoubleClick);
    this.svg.removeEventListener("wheel", this._onWheel);
    this.svg.removeEventListener("keydown", this._onKeyDown);
  }

  // -------------------------------------------------------------------------
  // Rendering and viewport.
  // -------------------------------------------------------------------------

  setHighlights(highlights) {
    this.highlights = highlights ?? null;
    this.render();
  }

  render() {
    const active = this.svg.ownerDocument?.activeElement;
    let focusDescriptor = null;
    if (active && this.svg.contains(active) && active !== this.svg) {
      if (active.dataset?.atomId !== undefined) focusDescriptor = { type: "atom", id: active.dataset.atomId };
      else if (active.dataset?.bondId !== undefined) focusDescriptor = { type: "bond", id: active.dataset.bondId };
    }

    const state = this.store.state;
    const validation = validateMolecule(state.molecule);
    const model = buildSceneModel({
      molecule: state.molecule,
      positions: state.positions,
      selection: state.selection,
      validation,
      displayMode: state.displayMode,
      showAtomIds: state.showAtomIds,
      connectSourceId: state.connectSourceId,
      hover: this.hover,
      highlights: this.highlights,
    });

    renderMoleculeSvg(this.svg.ownerDocument, this.sceneGroup, model);

    if (focusDescriptor) {
      const selector = focusDescriptor.type === "atom" ? "[data-atom-id]" : "[data-bond-id]";
      const attr = focusDescriptor.type === "atom" ? "atomId" : "bondId";
      const match = [...this.sceneGroup.querySelectorAll(selector)].find(
        (node) => String(node.dataset[attr]) === String(focusDescriptor.id)
      );
      match?.focus?.({ preventScroll: true });
    }
  }

  _applyView() {
    const { x, y, width, height } = this.view;
    this.svg.setAttribute("viewBox", `${x.toFixed(2)} ${y.toFixed(2)} ${width.toFixed(2)} ${height.toFixed(2)}`);
  }

  _rectAspect() {
    const rect = this.svg.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 ? rect.width / rect.height : DEFAULT_VIEW.width / DEFAULT_VIEW.height;
  }

  clientToWorld(clientX, clientY) {
    try {
      if (typeof this.svg.createSVGPoint === "function") {
        const ctm = this.svg.getScreenCTM?.();
        if (ctm) {
          const point = this.svg.createSVGPoint();
          point.x = clientX;
          point.y = clientY;
          const transformed = point.matrixTransform(ctm.inverse());
          return { x: transformed.x, y: transformed.y };
        }
      }
    } catch {
      // Fall back to bounding-rect conversion below.
    }

    const rect = this.svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return { x: this.view.x + this.view.width / 2, y: this.view.y + this.view.height / 2 };
    return {
      x: this.view.x + ((clientX - rect.left) / rect.width) * this.view.width,
      y: this.view.y + ((clientY - rect.top) / rect.height) * this.view.height,
    };
  }

  getViewCenter() {
    return { x: this.view.x + this.view.width / 2, y: this.view.y + this.view.height / 2 };
  }

  fitToView() {
    const state = this.store.state;
    const points = Object.values(state.positions);
    if (points.length === 0) {
      this.view = { ...DEFAULT_VIEW };
      this._applyView();
      return;
    }

    const margin = 95;
    const minX = Math.min(...points.map((p) => p.x)) - margin;
    const maxX = Math.max(...points.map((p) => p.x)) + margin;
    const minY = Math.min(...points.map((p) => p.y)) - margin;
    const maxY = Math.max(...points.map((p) => p.y)) + margin;

    const aspect = this._rectAspect();
    let width = Math.max(maxX - minX, 320);
    let height = Math.max(maxY - minY, 260);
    if (width / height > aspect) height = width / aspect;
    else width = height * aspect;

    this.view = {
      x: (minX + maxX) / 2 - width / 2,
      y: (minY + maxY) / 2 - height / 2,
      width,
      height,
    };
    this._applyView();
  }

  resetView() {
    this.view = { ...DEFAULT_VIEW };
    this._applyView();
  }

  scaleView(scale, centerWorld = null) {
    const nextWidth = Math.min(MAX_VIEW_WIDTH, Math.max(MIN_VIEW_WIDTH, this.view.width * scale));
    const actualScale = nextWidth / this.view.width;
    const nextHeight = this.view.height * actualScale;
    const center = centerWorld ?? this.getViewCenter();

    this.view = {
      x: center.x - (center.x - this.view.x) * actualScale,
      y: center.y - (center.y - this.view.y) * actualScale,
      width: nextWidth,
      height: nextHeight,
    };
    this._applyView();
  }

  zoomIn() {
    this.scaleView(0.8);
  }

  zoomOut() {
    this.scaleView(1.25);
  }

  panPixels(dxClient, dyClient) {
    const rect = this.svg.getBoundingClientRect();
    const scaleX = rect.width > 0 ? this.view.width / rect.width : 1;
    const scaleY = rect.height > 0 ? this.view.height / rect.height : 1;
    this.view = {
      ...this.view,
      x: this.view.x - dxClient * scaleX,
      y: this.view.y - dyClient * scaleY,
    };
    this._applyView();
  }

  /**
   * Finds a free spot inside the current visible viewport so toolbar "+ Add carbon"
   * always places a carbon where the student can see it.
   */
  findFreeViewPosition() {
    const state = this.store.state;
    const center = this.getViewCenter();
    const step = this.view.width * 0.1;
    const radii = [0, 1, 1.6, 2.3, 3.1];
    for (const ring of radii) {
      const count = ring === 0 ? 1 : 10;
      for (let i = 0; i < count; i += 1) {
        const angle = (2 * Math.PI * i) / count - Math.PI / 2;
        const candidate = {
          x: center.x + Math.cos(angle) * ring * step,
          y: center.y + Math.sin(angle) * ring * step,
        };
        let clear = true;
        for (const atom of state.molecule.atoms) {
          const pos = state.positions[atom.id];
          if (pos && Math.hypot(pos.x - candidate.x, pos.y - candidate.y) < 74) {
            clear = false;
            break;
          }
        }
        if (clear) return candidate;
      }
    }
    return center;
  }

  // -------------------------------------------------------------------------
  // Target resolution (DOM target first, geometric fallback for touch).
  // -------------------------------------------------------------------------

  resolveTarget(event, worldPoint) {
    const targetNode = event?.target;
    if (targetNode && typeof targetNode.closest === "function") {
      const atomEl = targetNode.closest("[data-atom-id]");
      if (atomEl) {
        const atom = getAtom(this.store.state.molecule, atomEl.dataset.atomId);
        if (atom) return { type: "atom", id: atom.id };
      }
      const bondEl = targetNode.closest("[data-bond-id]");
      if (bondEl) {
        const bond = getBond(this.store.state.molecule, bondEl.dataset.bondId);
        if (bond) return { type: "bond", id: bond.id };
      }
    }

    if (worldPoint) {
      const scale = this.view.width / Math.max(this.svg.getBoundingClientRect().width || 960, 1);
      const atomId = hitTestAtom(this.store.state.molecule, this.store.state.positions, worldPoint, 22 * scale);
      if (atomId !== null) return { type: "atom", id: atomId };
      const bondId = hitTestBond(this.store.state.molecule, this.store.state.positions, worldPoint, 10 * scale);
      if (bondId !== null) return { type: "bond", id: bondId };
    }

    return { type: "canvas" };
  }

  // -------------------------------------------------------------------------
  // Pointer and touch handling.
  // -------------------------------------------------------------------------

  _capture(pointerId) {
    try {
      this.svg.setPointerCapture?.(pointerId);
    } catch {
      // Synthetic events in tests or already-released pointers may reject capture.
    }
  }

  _release(pointerId) {
    try {
      if (this.svg.hasPointerCapture?.(pointerId)) this.svg.releasePointerCapture(pointerId);
    } catch {
      // Ignore release races.
    }
  }

  _onPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return;
    // Any fresh press ends the window in which a native dblclick could belong to
    // our pointer-sequence double-tap (native dblclick fires BEFORE the next press).
    this._lastCycleGuard = null;
    this.activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    // Two-finger gesture -> cancel atom drag and enter pinch/pan mode.
    if (this.activePointers.size >= 2) {
      if (this.gesture?.kind === "atom") this.store.cancelGesture();
      this.gesture = null;
      this._clearPreview();
      const points = [...this.activePointers.values()];
      this.pinch = {
        distance: Math.max(1, Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y)),
        centerClient: { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 },
      };
      this._capture(event.pointerId);
      event.preventDefault();
      return;
    }

    this.svg.focus?.({ preventScroll: true });
    const world = this.clientToWorld(event.clientX, event.clientY);
    const target = this.resolveTarget(event, world);
    const tool = this.store.state.activeTool;
    const startClient = { x: event.clientX, y: event.clientY };
    this._capture(event.pointerId);

    if (tool === "select" && target.type === "atom") {
      this.store.selectAtom(target.id);
      this.store.beginGesture(`Move C${target.id}`);
      this.gesture = {
        kind: "atom",
        pointerId: event.pointerId,
        atomId: target.id,
        startClient,
        lastClient: startClient,
        startWorld: world,
        moved: false,
      };
      return;
    }

    if (tool === "connect" && target.type === "atom") {
      this.gesture = {
        kind: "connect",
        pointerId: event.pointerId,
        startAtomId: target.id,
        startClient,
        startWorld: world,
        currentWorld: world,
        moved: false,
      };
      return;
    }

    this.gesture = {
      kind: "background-or-click",
      pointerId: event.pointerId,
      target,
      startClient,
      lastClient: startClient,
      startWorld: world,
      currentWorld: world,
      moved: false,
    };
  }

  _onPointerMove(event) {
    if (this.activePointers.has(event.pointerId)) {
      this.activePointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }

    if (this.pinch && this.activePointers.size >= 2) {
      const points = [...this.activePointers.values()];
      const distance = Math.max(1, Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y));
      const centerClient = { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 };
      const dx = centerClient.x - this.pinch.centerClient.x;
      const dy = centerClient.y - this.pinch.centerClient.y;
      this.panPixels(dx, dy);
      const centerWorld = this.clientToWorld(centerClient.x, centerClient.y);
      this.scaleView(this.pinch.distance / distance, centerWorld);
      this.pinch = { distance, centerClient };
      return;
    }

    if (!this.gesture || this.gesture.pointerId !== event.pointerId) {
      if (event.pointerType === "mouse") {
        const world = this.clientToWorld(event.clientX, event.clientY);
        const hovered = this.resolveTarget(event, world);
        const nextHover = hovered.type === "canvas" ? null : hovered;
        const changed =
          (this.hover === null) !== (nextHover === null) ||
          (this.hover && nextHover && (this.hover.type !== nextHover.type || keyOf(this.hover.id) !== keyOf(nextHover.id)));
        if (changed) {
          this.hover = nextHover;
          this.render();
        }
      }
      return;
    }

    const gesture = this.gesture;
    const threshold = event.pointerType === "touch" ? 7 : 4;
    const travel = Math.hypot(event.clientX - gesture.startClient.x, event.clientY - gesture.startClient.y);
    if (travel > threshold) gesture.moved = true;
    const world = this.clientToWorld(event.clientX, event.clientY);
    gesture.currentWorld = world;

    if (gesture.kind === "atom" && gesture.moved) {
      this.store.moveAtom(gesture.atomId, world, { transient: true });
      event.preventDefault();
      return;
    }

    if (gesture.kind === "connect" && gesture.moved) {
      this._renderPreview(gesture);
      event.preventDefault();
      return;
    }

    if (gesture.kind === "background-or-click" && gesture.moved) {
      this.panPixels(event.clientX - gesture.lastClient.x, event.clientY - gesture.lastClient.y);
      gesture.lastClient = { x: event.clientX, y: event.clientY };
      event.preventDefault();
    }
  }

  _onPointerUp(event) {
    this.activePointers.delete(event.pointerId);
    this._release(event.pointerId);

    if (this.pinch) {
      if (this.activePointers.size < 2) this.pinch = null;
      this.gesture = null;
      return;
    }

    const gesture = this.gesture;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    this.gesture = null;

    const world = this.clientToWorld(event.clientX, event.clientY);

    if (gesture.kind === "atom") {
      this.store.endGesture();
      return;
    }

    if (gesture.kind === "connect") {
      this._clearPreview();
      if (!gesture.moved) {
        this.store.activateTarget({ type: "atom", id: gesture.startAtomId }, gesture.startWorld);
        return;
      }

      const scale = this.view.width / Math.max(this.svg.getBoundingClientRect().width || 960, 1);
      const dropTarget = this.resolveTarget(event, gesture.currentWorld);
      let targetAtomId =
        dropTarget.type === "atom" && keyOf(dropTarget.id) !== keyOf(gesture.startAtomId)
          ? dropTarget.id
          : hitTestAtom(
              this.store.state.molecule,
              this.store.state.positions,
              gesture.currentWorld,
              24 * scale
            );

      if (targetAtomId !== null && keyOf(targetAtomId) === keyOf(gesture.startAtomId)) {
        targetAtomId = null;
      }

      if (targetAtomId !== null) {
        const ok = this.store.connectAtoms(
          gesture.startAtomId,
          targetAtomId,
          this.store.state.bondOrder,
          { continueFromTarget: true }
        );
        if (!ok) this.store.setConnectionSourceSilently(gesture.startAtomId);
        return;
      }

      const dragDistance = Math.hypot(gesture.currentWorld.x - gesture.startWorld.x, gesture.currentWorld.y - gesture.startWorld.y);
      if (dragDistance > 22 * scale) {
        const ok = this.store.extendAtomToPoint(gesture.startAtomId, gesture.currentWorld, this.store.state.bondOrder);
        if (!ok) this.store.setConnectionSourceSilently(gesture.startAtomId);
      }
      return;
    }

    if (!gesture.moved) {
      const finalTarget = gesture.target.type === "canvas" ? this.resolveTarget(event, world) : gesture.target;

      // Detect double-click / double-tap on a bond from the pointer sequence itself.
      // Because pointer capture targets <svg> and re-rendering replaces SVG child nodes
      // between the first and second click, browsers do not reliably emit native
      // click/dblclick events on bond elements. Handling taps here also gives touch
      // users reliable double-tap bond-order cycling.
      const tool = this.store.state.activeTool;
      if (finalTarget.type === "bond" && tool !== "bond" && tool !== "erase") {
        const now = typeof performance !== "undefined" ? performance.now() : Date.now();
        const prev = this._lastBondTap;
        const isDouble =
          prev !== null &&
          keyOf(prev.bondId) === keyOf(finalTarget.id) &&
          now - prev.time <= DOUBLE_TAP_MS &&
          Math.hypot(event.clientX - prev.clientX, event.clientY - prev.clientY) <= DOUBLE_TAP_MAX_DIST;

        if (isDouble) {
          this._lastBondTap = null;
          this._lastCycleGuard = { bondId: finalTarget.id, time: now };
          this.store.selectBond(finalTarget.id);
          this.store.cycleBondOrder(finalTarget.id);
          return;
        }
        this._lastBondTap = { bondId: finalTarget.id, time: now, clientX: event.clientX, clientY: event.clientY };
      } else {
        this._lastBondTap = null;
      }

      this.store.activateTarget(finalTarget, world);
    }
  }

  _onPointerCancel(event) {
    this.activePointers.delete(event.pointerId);
    this._lastBondTap = null;
    if (this.gesture && this.gesture.pointerId === event.pointerId) {
      if (this.gesture.kind === "atom") this.store.cancelGesture();
      this.gesture = null;
    }
    if (this.activePointers.size < 2) this.pinch = null;
    this._clearPreview();
  }

  _onPointerLeave(event) {
    if (!this.gesture && this.hover && event.pointerType === "mouse") {
      this.hover = null;
      this.render();
    }
  }

  _onDoubleClick(event) {
    const world = this.clientToWorld(event.clientX, event.clientY);
    const target = this.resolveTarget(event, world);
    if (target.type === "bond" && this.store.state.activeTool !== "bond" && this.store.state.activeTool !== "erase") {
      event.preventDefault();
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      const guard = this._lastCycleGuard;
      this._lastCycleGuard = null;
      if (
        guard &&
        keyOf(guard.bondId) === keyOf(target.id) &&
        (event.detail === 2 || now - guard.time < DOUBLE_CLICK_GUARD_MS)
      ) {
        return;
      }
      this._lastBondTap = null;
      this.store.cycleBondOrder(target.id);
    }
  }

  _onWheel(event) {
    // Only zoom on Ctrl/Cmd+wheel (trackpad pinch also sends Ctrl+wheel) so ordinary
    // page scrolling is never trapped by the canvas.
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    const factor = event.deltaY < 0 ? 0.88 : 1.14;
    this.scaleView(factor, this.clientToWorld(event.clientX, event.clientY));
  }

  _onKeyDown(event) {
    if (event.key !== "Enter" && event.key !== " ") return;
    const targetNode = event.target;
    if (!targetNode || targetNode === this.svg || typeof targetNode.closest !== "function") return;

    const atomEl = targetNode.closest("[data-atom-id]");
    if (atomEl) {
      event.preventDefault();
      const atom = getAtom(this.store.state.molecule, atomEl.dataset.atomId);
      if (atom) {
        const pos = this.store.state.positions[atom.id] ?? this.getViewCenter();
        this.store.activateTarget({ type: "atom", id: atom.id }, pos);
      }
      return;
    }

    const bondEl = targetNode.closest("[data-bond-id]");
    if (bondEl) {
      event.preventDefault();
      const bond = getBond(this.store.state.molecule, bondEl.dataset.bondId);
      if (bond) this.store.activateTarget({ type: "bond", id: bond.id });
    }
  }

  _renderPreview(gesture) {
    const doc = this.svg.ownerDocument;
    if (!doc) return;
    const start = this.store.state.positions[gesture.startAtomId];
    if (!start) return;

    this.overlayGroup.replaceChildren();
    const line = doc.createElementNS(SVG_NS, "line");
    line.setAttribute("class", "connect-preview-line");
    line.setAttribute("x1", String(start.x));
    line.setAttribute("y1", String(start.y));
    line.setAttribute("x2", String(gesture.currentWorld.x));
    line.setAttribute("y2", String(gesture.currentWorld.y));

    const ring = doc.createElementNS(SVG_NS, "circle");
    ring.setAttribute("class", "connect-preview-end");
    ring.setAttribute("cx", String(gesture.currentWorld.x));
    ring.setAttribute("cy", String(gesture.currentWorld.y));
    ring.setAttribute("r", "12");

    this.overlayGroup.append(line, ring);
  }

  _clearPreview() {
    if (this.overlayGroup) this.overlayGroup.replaceChildren();
  }
}
