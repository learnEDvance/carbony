/**
 * Application entry point — wires DOM, storage, navigation, editor store, and
 * canvas together. Contains no chemistry rules of its own; all chemical facts come
 * from js/chemistry/ and js/learning/explanations.js.
 */

import { getIncidentBonds, getAtom, getBond } from "./chemistry/molecule.js";
import { validateMolecule, atomDisplayLabel } from "./chemistry/validation.js";
import { identifyFunctionalGroups } from "./chemistry/functional-groups.js";
import { generateIupacName } from "./chemistry/nomenclature.js";
import { calculateMolecularMass } from "./chemistry/molecular-mass.js";
import { buildLabSummary } from "./learning/explanations.js";
import { MILESTONES, CURRICULUM_GROUPS } from "./learning/modules.js";

import { EditorStore } from "./editor/store.js";
import { MoleculeCanvas } from "./editor/canvas.js";
import { TOOLS, TOOL_INFO, bondOrderName, getKeyboardAction } from "./editor/interactions.js";
import { EXAMPLES, createExampleMolecule } from "./editor/examples.js";

import {
  loadPreferences,
  savePreferences,
  updatePreferences,
  clearPreferences,
  DEFAULT_PREFERENCES,
  STORAGE_KEY,
  getDefaultStorage,
} from "./storage.js";
import { initNavigation } from "./navigation.js";

// ---------------------------------------------------------------------------
// Theme management (light / dark / system)
// ---------------------------------------------------------------------------

const THEME_META = {
  light: { label: "Light", icon: "☀", color: "#eef3f5" },
  dark: { label: "Dark", icon: "☾", color: "#0b131a" },
  system: { label: "Auto", icon: "◐", color: "#eef3f5" },
};

const systemDarkQuery =
  typeof window.matchMedia === "function" ? window.matchMedia("(prefers-color-scheme: dark)") : null;

let preferences = loadPreferences();
let storageWarning = null;

function resolveAppliedTheme(themeSetting) {
  if (themeSetting === "light" || themeSetting === "dark") return themeSetting;
  return systemDarkQuery?.matches ? "dark" : "light";
}

function applyTheme(themeSetting) {
  const resolved = resolveAppliedTheme(themeSetting);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.themePreference = themeSetting;

  const metaTheme = document.getElementById("theme-color-meta");
  if (metaTheme) metaTheme.setAttribute("content", THEME_META[resolved].color);

  const iconEl = document.getElementById("theme-toggle-icon");
  const labelEl = document.getElementById("theme-toggle-label");
  const toggleBtn = document.getElementById("theme-toggle");
  const meta = THEME_META[themeSetting] ?? THEME_META.system;
  if (iconEl) iconEl.textContent = meta.icon;
  if (labelEl) labelEl.textContent = `Theme: ${meta.label}`;
  if (toggleBtn) {
    toggleBtn.setAttribute(
      "aria-label",
      `Colour theme: ${meta.label}. Click to switch theme (currently ${resolved}).`
    );
  }

  for (const input of document.querySelectorAll('input[name="settings-theme"]')) {
    input.checked = input.value === themeSetting;
  }
}

function persistPreferences(patch) {
  const result = updatePreferences(patch);
  preferences = result.preferences;
  storageWarning = result.error;
  renderStorageStatus();
  return result.ok;
}

applyTheme(preferences.theme);

if (systemDarkQuery) {
  const onSystemThemeChange = () => {
    if (preferences.theme === "system") applyTheme("system");
  };
  if (typeof systemDarkQuery.addEventListener === "function") {
    systemDarkQuery.addEventListener("change", onSystemThemeChange);
  }
}

document.getElementById("theme-toggle")?.addEventListener("click", () => {
  // Cycle light -> dark -> system for quick discovery of all three modes.
  const order = ["light", "dark", "system"];
  const next = order[(order.indexOf(preferences.theme) + 1) % order.length];
  applyTheme(next);
  persistPreferences({ theme: next });
});

for (const input of document.querySelectorAll('input[name="settings-theme"]')) {
  input.addEventListener("change", () => {
    if (input.checked) {
      applyTheme(input.value);
      persistPreferences({ theme: input.value });
    }
  });
}

// ---------------------------------------------------------------------------
// Editor store and canvas
// ---------------------------------------------------------------------------

const starter = createExampleMolecule("propane");
const store = new EditorStore({
  molecule: starter.molecule,
  positions: starter.positions,
  displayMode: preferences.displayMode,
  showAtomIds: preferences.showAtomIds,
});

const canvas = new MoleculeCanvas({
  svg: document.getElementById("molecule-canvas"),
  sceneGroup: document.getElementById("molecule-scene"),
  overlayGroup: document.getElementById("canvas-overlay"),
  store,
});

// Expose read-only debug/testing handle for browser diagnostics (not persisted).
window.__carbonyLab = { store, canvas };

// ---------------------------------------------------------------------------
// Tool buttons and left-panel controls
// ---------------------------------------------------------------------------

const TOOL_ICONS = {
  select: '<svg class="tool-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3l13 9-6 1.5L9 19z"/></svg>',
  add: '<svg class="tool-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="12" r="6"/><path d="M18 7v6M15 10h6"/></svg>',
  connect: '<svg class="tool-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="6" cy="17" r="3"/><circle cx="18" cy="7" r="3"/><path d="M8.5 14.5l7-5"/></svg>',
  bond: '<svg class="tool-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M5 12h14M5 17h14"/></svg>',
  erase: '<svg class="tool-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15l9-9 7 7-9 9H7z"/><path d="M10 21h10"/></svg>',
};

const toolGrid = document.getElementById("tool-grid");
for (const toolId of TOOLS) {
  const info = TOOL_INFO[toolId];
  const button = document.createElement("button");
  button.type = "button";
  button.className = "tool-button";
  button.dataset.toolButton = toolId;
  button.setAttribute("aria-pressed", String(store.state.activeTool === toolId));
  button.title = `${info.label} (${info.shortcut}) — ${info.hint}`;
  button.innerHTML = `
    <span class="tool-button-top">${TOOL_ICONS[toolId]}<kbd>${info.shortcut}</kbd></span>
    <span class="tool-button-label">${info.label}</span>
  `;
  button.addEventListener("click", () => {
    store.setTool(toolId);
  });
  toolGrid?.append(button);
}

document.getElementById("quick-add-carbon")?.addEventListener("click", () => {
  const point = canvas.findFreeViewPosition();
  store.addCarbon(point);
  if (isCompactLayout()) setMobilePanel("canvas");
});

document.getElementById("add-bonded-carbon-btn")?.addEventListener("click", () => {
  store.addBondedCarbon();
});

for (const input of document.querySelectorAll('input[name="new-bond-order"]')) {
  input.addEventListener("change", () => {
    if (input.checked) store.setBondOrder(Number(input.value));
  });
}

for (const input of document.querySelectorAll('input[name="display-mode"]')) {
  input.addEventListener("change", () => {
    if (input.checked) {
      store.setDisplayMode(input.value);
      persistPreferences({ displayMode: input.value });
    }
  });
}

for (const input of document.querySelectorAll('input[name="settings-default-mode"]')) {
  input.addEventListener("change", () => {
    if (input.checked) {
      store.setDisplayMode(input.value);
      persistPreferences({ displayMode: input.value });
      syncDisplayControls();
    }
  });
}

const showIdsCheckbox = document.getElementById("show-atom-ids");
showIdsCheckbox?.addEventListener("change", () => {
  store.setShowAtomIds(showIdsCheckbox.checked);
  persistPreferences({ showAtomIds: showIdsCheckbox.checked });
  const settingsIds = document.getElementById("settings-show-ids");
  if (settingsIds) settingsIds.checked = showIdsCheckbox.checked;
});

const settingsIdsCheckbox = document.getElementById("settings-show-ids");
settingsIdsCheckbox?.addEventListener("change", () => {
  store.setShowAtomIds(settingsIdsCheckbox.checked);
  persistPreferences({ showAtomIds: settingsIdsCheckbox.checked });
  if (showIdsCheckbox) showIdsCheckbox.checked = settingsIdsCheckbox.checked;
});

document.getElementById("undo-btn")?.addEventListener("click", () => store.undo());
document.getElementById("redo-btn")?.addEventListener("click", () => store.redo());
document.getElementById("auto-arrange-btn")?.addEventListener("click", () => store.autoArrange());
document.getElementById("clear-btn")?.addEventListener("click", () => store.clear());
document.getElementById("fit-view-btn")?.addEventListener("click", () => canvas.fitToView());
document.getElementById("zoom-reset-btn")?.addEventListener("click", () => canvas.fitToView());
document.getElementById("zoom-in-btn")?.addEventListener("click", () => canvas.zoomIn());
document.getElementById("zoom-out-btn")?.addEventListener("click", () => canvas.zoomOut());

// Examples dropdown and loading.
const exampleSelect = document.getElementById("example-select");
const exampleDescription = document.getElementById("example-description");
if (exampleSelect) {
  for (const example of EXAMPLES) {
    const option = document.createElement("option");
    option.value = example.id;
    option.textContent = example.label;
    exampleSelect.append(option);
  }
  exampleSelect.value = "propane";
}

function updateExampleDescription() {
  const selected = EXAMPLES.find((item) => item.id === exampleSelect?.value);
  if (exampleDescription) exampleDescription.textContent = selected?.description ?? "";
}
exampleSelect?.addEventListener("change", updateExampleDescription);
updateExampleDescription();

function loadExampleById(exampleId, { switchToLab = false } = {}) {
  const example = createExampleMolecule(exampleId);
  if (!example) return false;
  const ok = store.loadMolecule(example.molecule, example.label);
  if (ok) {
    if (exampleSelect) {
      exampleSelect.value = exampleId;
      updateExampleDescription();
    }
    if (switchToLab) {
      navigation.navigateTo("laboratory");
      if (isCompactLayout()) setMobilePanel("canvas");
    }
  }
  return ok;
}

document.getElementById("load-selected-example-btn")?.addEventListener("click", () => {
  loadExampleById(exampleSelect?.value ?? "propane");
});

// Functional group attachment controls.
for (const button of document.querySelectorAll("[data-attach-group]")) {
  button.addEventListener("click", () => {
    store.attachGroup(button.dataset.attachGroup);
  });
}
document.getElementById("attach-cooh-btn")?.addEventListener("click", () => {
  store.attachCarboxylGroup();
});
document.getElementById("clear-group-atom-btn")?.addEventListener("click", () => {
  if (store.state.selection?.type === "atom") {
    store.deleteAtom(store.state.selection.id);
  } else {
    store.showFeedback("info", "Select an atom to delete first (deleting N in –NO₂ also requires deleting its attached O atoms).");
  }
});

for (const button of document.querySelectorAll("[data-load-example]")) {
  button.addEventListener("click", () => {
    loadExampleById(button.dataset.loadExample, { switchToLab: true });
  });
}

// ---------------------------------------------------------------------------
// Mobile / compact panel switcher
// ---------------------------------------------------------------------------

const workbench = document.getElementById("lab-workbench");

function isCompactLayout() {
  return typeof window.matchMedia === "function"
    ? window.matchMedia("(max-width: 980px)").matches
    : window.innerWidth <= 980;
}

function setMobilePanel(panelKey) {
  if (!workbench) return;
  workbench.dataset.activeMobilePanel = panelKey;
  for (const button of document.querySelectorAll("[data-mobile-panel]")) {
    button.setAttribute("aria-pressed", String(button.dataset.mobilePanel === panelKey));
  }
  // Re-fit view once canvas becomes visible so clientWidth/Height are non-zero.
  if (panelKey === "canvas") {
    requestAnimationFrame(() => canvas.fitToView());
  }
}

for (const button of document.querySelectorAll("[data-mobile-panel]")) {
  button.addEventListener("click", () => setMobilePanel(button.dataset.mobilePanel));
}

// ---------------------------------------------------------------------------
// Readout panels (formula, mass, stats, validation, selection)
// ---------------------------------------------------------------------------

function renderFormulaDisplay(parts, fallbackText) {
  const container = document.getElementById("formula-display");
  if (!container) return;
  container.replaceChildren();
  if (!parts || parts.length === 0) {
    container.textContent = fallbackText;
    return;
  }
  for (const part of parts) {
    container.append(document.createTextNode(part.element));
    if (part.count !== 1) {
      const sub = document.createElement("sub");
      sub.textContent = String(part.count);
      container.append(sub);
    }
  }
}

function buildIssueElement({ tone, symbol, message, actionLabel, onClick }) {
  const item = document.createElement(onClick ? "button" : "div");
  if (onClick) item.type = "button";
  item.className = `issue-item is-${tone}`;
  const icon = document.createElement("span");
  icon.className = "issue-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = symbol;
  const body = document.createElement("div");
  body.textContent = message;
  if (actionLabel && onClick) {
    const hint = document.createElement("span");
    hint.className = "issue-action-hint";
    hint.textContent = actionLabel;
    body.append(hint);
    item.addEventListener("click", onClick);
  }
  item.append(icon, body);
  return item;
}

function highlightAtomFromIssue(atomId) {
  if (atomId === undefined || atomId === null) return;
  store.setTool("select");
  store.selectAtom(atomId);
  const pos = store.state.positions[atomId];
  if (pos) {
    const viewWidth = canvas.view.width;
    canvas.view = {
      ...canvas.view,
      x: pos.x - viewWidth / 2,
      y: pos.y - canvas.view.height / 2,
    };
    canvas.svg.setAttribute(
      "viewBox",
      `${canvas.view.x} ${canvas.view.y} ${canvas.view.width} ${canvas.view.height}`
    );
  }
  if (isCompactLayout()) setMobilePanel("canvas");
}

function highlightBondFromIssue(bondId) {
  if (bondId === undefined || bondId === null) return;
  store.setTool("select");
  store.selectBond(bondId);
  if (isCompactLayout()) setMobilePanel("canvas");
}

function renderValidationPanel(summary) {
  const { validation } = summary;
  const pill = document.getElementById("validation-pill");
  const list = document.getElementById("validation-list");

  if (validation.isEmpty) {
    if (pill) {
      pill.dataset.status = "neutral";
      pill.textContent = "○ Empty workspace";
    }
  } else if (validation.errors.length > 0) {
    if (pill) {
      pill.dataset.status = "invalid";
      pill.textContent = `✕ ${validation.errors.length} structure error${validation.errors.length === 1 ? "" : "s"}`;
    }
  } else if (!validation.connected) {
    if (pill) {
      pill.dataset.status = "warning";
      pill.textContent = `⚠ ${validation.components.length} disconnected fragments`;
    }
  } else {
    if (pill) {
      pill.dataset.status = "valid";
      pill.textContent = "✓ Valid molecule";
    }
  }

  if (list) {
    list.replaceChildren();

    for (const error of validation.errors) {
      const targetAtom = error.atomIds[0];
      const targetBond = error.bondIds[0];
      list.append(
        buildIssueElement({
          tone: "error",
          symbol: "!",
          message: error.message,
          actionLabel: targetAtom !== undefined ? "Click to select affected carbon" : targetBond !== undefined ? "Click to select affected bond" : null,
          onClick:
            targetAtom !== undefined
              ? () => highlightAtomFromIssue(targetAtom)
              : targetBond !== undefined
                ? () => highlightBondFromIssue(targetBond)
                : null,
        })
      );
    }

    for (const warning of validation.warnings) {
      list.append(
        buildIssueElement({
          tone: "warning",
          symbol: "⚠",
          message: warning.message,
        })
      );
    }

    if (validation.errors.length === 0 && validation.warnings.length === 0) {
      if (validation.isEmpty) {
        list.append(
          buildIssueElement({
            tone: "ok",
            symbol: "i",
            message: "Canvas is empty. Click “+ Add carbon”, press C then click the canvas, or load an example structure.",
          })
        );
      } else {
        const carbonCount = summary.formula.carbonCount;
        const label =
          carbonCount === validation.atomCount
            ? `All ${validation.atomCount} carbon atom${validation.atomCount === 1 ? "" : "s"} satisfy valence 4 and the structure is connected.`
            : `All ${validation.atomCount} heavy atoms (${carbonCount} C and ${validation.atomCount - carbonCount} heteroatom${validation.atomCount - carbonCount === 1 ? "" : "s"}) satisfy supported valence and charge rules; the structure is connected.`;
        list.append(
          buildIssueElement({
            tone: "ok",
            symbol: "✓",
            message: label,
          })
        );
      }
    }
  }

  const reasoningList = document.getElementById("hydrogen-reasoning-list");
  if (reasoningList) {
    reasoningList.replaceChildren();
    if (summary.hydrogenExplanations.length === 0) {
      const li = document.createElement("li");
      li.textContent = "No atoms on the canvas yet.";
      reasoningList.append(li);
    } else {
      for (const item of summary.hydrogenExplanations) {
        const li = document.createElement("li");
        li.textContent = item.text;
        reasoningList.append(li);
      }
    }
  }
}

function renderSelectionInspector() {
  const container = document.getElementById("selection-content");
  if (!container) return;
  container.replaceChildren();
  const { molecule, selection } = store.state;

  if (!selection) {
    const p = document.createElement("p");
    p.className = "selection-empty";
    p.textContent = "Nothing selected. Click an atom or bond on the canvas (with Select tool) to inspect and edit it.";
    container.append(p);
    return;
  }

  if (selection.type === "atom") {
    const atom = getAtom(molecule, selection.id);
    if (!atom) return;
    const summary = buildLabSummary(molecule);
    const bonds = getIncidentBonds(molecule, atom.id);
    const sum = summary.validation.bondOrderSums.get(atom.id) ?? 0;
    const hCount = summary.validation.hydrogenCounts.get(atom.id);

    const title = document.createElement("div");
    title.className = "selection-detail-title";
    title.textContent = atom.element === "C" ? `Carbon C${atom.id}` : `${atomDisplayLabel(atom)} (atom ${atom.id})`;
    const maxV = atom.element === "C" ? 4 : atom.element === "O" ? 2 : atom.element === "N" ? "3 (nitro)" : 1;
    const meta = document.createElement("p");
    meta.className = "selection-meta";
    meta.textContent = `Bond-order sum: ${sum} / ${maxV} · Attached H: ${hCount === null ? "invalid (valency exceeded)" : hCount} · Heavy-atom neighbours: ${bonds.length}`;

    const actions = document.createElement("div");
    actions.className = "selection-actions";
    if (atom.element === "C") {
      actions.append(
        makeActionButton("Attach carbon (A)", () => store.addBondedCarbon(atom.id)),
        makeActionButton("–OH", () => store.attachGroup("oh", atom.id)),
        makeActionButton("=O", () => store.attachGroup("carbonyl-o", atom.id)),
        makeActionButton("–NO₂", () => store.attachGroup("nitro", atom.id))
      );
    }
    actions.append(
      makeActionButton("Connect from here", () => {
        store.startConnection(atom.id);
        store.setTool("connect");
      }),
      makeActionButton(atom.element === "C" ? "Delete carbon (Del)" : `Delete ${atom.element} (Del)`, () => store.deleteAtom(atom.id), "btn-danger-subtle")
    );
    container.append(title, meta, actions);
    return;
  }

  const bond = getBond(molecule, selection.id);
  if (!bond) return;
  const fromAtom = getAtom(molecule, bond.from);
  const toAtom = getAtom(molecule, bond.to);
  const title = document.createElement("div");
  title.className = "selection-detail-title";
  title.textContent = `Bond ${bond.id}: ${fromAtom?.element ?? "C"}${bond.from}–${toAtom?.element ?? "C"}${bond.to}`;

  const meta = document.createElement("p");
  meta.className = "selection-meta";
  meta.textContent = `Current order: ${bond.order} (${bondOrderName(bond.order)}). Choose a new bond order below:`;

  const row = document.createElement("div");
  row.className = "order-button-row";
  for (const order of [1, 2, 3]) {
    const btn = makeActionButton(`${order} · ${bondOrderName(order)}`, () => store.setBondOrderFor(bond.id, order));
    btn.setAttribute("aria-pressed", String(bond.order === order));
    row.append(btn);
  }

  const actions = document.createElement("div");
  actions.className = "selection-actions";
  actions.append(
    makeActionButton("Cycle order", () => store.cycleBondOrder(bond.id)),
    makeActionButton("Delete bond (Del)", () => store.deleteBond(bond.id), "btn-danger-subtle")
  );

  container.append(title, meta, row, actions);
}

function makeActionButton(text, onClick, extraClass = "") {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = `btn ${extraClass}`.trim();
  btn.textContent = text;
  btn.addEventListener("click", onClick);
  return btn;
}

function syncToolAndPreferencesUI() {
  const state = store.state;
  for (const button of document.querySelectorAll("[data-tool-button]")) {
    button.setAttribute("aria-pressed", String(button.dataset.toolButton === state.activeTool));
  }
  const chip = document.getElementById("canvas-tool-chip");
  if (chip) chip.textContent = TOOL_INFO[state.activeTool]?.label ?? state.activeTool;
  const svg = document.getElementById("molecule-canvas");
  if (svg) svg.dataset.tool = state.activeTool;

  const hint = document.getElementById("canvas-hint");
  if (hint) hint.textContent = TOOL_INFO[state.activeTool]?.hint ?? "";

  const undoBtn = document.getElementById("undo-btn");
  const redoBtn = document.getElementById("redo-btn");
  if (undoBtn) undoBtn.disabled = !store.canUndo;
  if (redoBtn) redoBtn.disabled = !store.canRedo;
}

function syncDisplayControls() {
  const state = store.state;
  for (const input of document.querySelectorAll('input[name="display-mode"]')) {
    input.checked = input.value === state.displayMode;
  }
  for (const input of document.querySelectorAll('input[name="settings-default-mode"]')) {
    input.checked = input.value === state.displayMode;
  }
  for (const input of document.querySelectorAll('input[name="new-bond-order"]')) {
    input.checked = Number(input.value) === state.bondOrder;
  }
  if (showIdsCheckbox) showIdsCheckbox.checked = state.showAtomIds;
  if (settingsIdsCheckbox) settingsIdsCheckbox.checked = state.showAtomIds;

  const modeLabel = document.getElementById("canvas-mode-label");
  if (modeLabel) {
    modeLabel.textContent =
      state.displayMode === "structural"
        ? "Displayed structural formula (C + H shown)"
        : "Skeletal formula (C & H implicit)";
  }
}

// ---------------------------------------------------------------------------
// IUPAC naming (M2–M4), functional group identification (§6), and highlights
// ---------------------------------------------------------------------------

const highlightToggles = {
  parentChain: false,
  branches: false,
  functionalGroups: false,
  multipleBonds: false,
  numbering: false,
};

let lastNamingResult = null;

for (const input of document.querySelectorAll("[data-highlight-toggle]")) {
  input.addEventListener("change", () => {
    highlightToggles[input.dataset.highlightToggle] = input.checked;
    applyCanvasHighlights(lastNamingResult, store.state.molecule);
  });
}

function applyCanvasHighlights(namingResult, molecule) {
  const source = namingResult?.highlights ?? null;
  const fgFallback = !source || source.functionalGroups.atomIds.length === 0
    ? identifyFunctionalGroups(molecule)
    : null;
  const active = {};
  for (const key of Object.keys(highlightToggles)) {
    active[key] = highlightToggles[key];
  }
  canvas.setHighlights({
    parentChain: active.parentChain && source ? source.parentChain : { atomIds: [], bondIds: [] },
    branches: active.branches && source ? source.branches : { atomIds: [], bondIds: [] },
    functionalGroups: active.functionalGroups
      ? (source && source.functionalGroups.atomIds.length > 0
          ? source.functionalGroups
          : {
              atomIds: (fgFallback?.groups ?? []).flatMap((g) => g.highlightAtomIds ?? g.atomIds),
              bondIds: (fgFallback?.groups ?? []).flatMap((g) => g.bondIds ?? []),
            })
      : { atomIds: [], bondIds: [] },
    multipleBonds: active.multipleBonds
      ? (source && (source.multipleBonds.bondIds.length > 0 || source.atomIds?.length > 0)
          ? source.multipleBonds
          : {
              atomIds: [],
              bondIds: [
                ...(fgFallback?.doubleBonds ?? []).map((d) => d.bondId),
                ...(fgFallback?.tripleBonds ?? []).map((t) => t.bondId),
              ],
            })
      : { atomIds: [], bondIds: [] },
    numbering: active.numbering && source ? source.numbering : [],
  });
}

document.getElementById("show-all-highlights-btn")?.addEventListener("click", () => {
  const allOn = Object.values(highlightToggles).every(Boolean);
  for (const key of Object.keys(highlightToggles)) highlightToggles[key] = !allOn;
  for (const input of document.querySelectorAll("[data-highlight-toggle]")) {
    input.checked = highlightToggles[input.dataset.highlightToggle];
  }
  applyCanvasHighlights(lastNamingResult, store.state.molecule);
});

document.getElementById("copy-iupac-btn")?.addEventListener("click", async () => {
  if (!lastNamingResult?.supported) return;
  const text = lastNamingResult.name;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      throw new Error("Clipboard API unavailable");
    }
    store.showFeedback("success", `Copied IUPAC name "${text}" to clipboard.`);
  } catch {
    store.showFeedback("info", `IUPAC name: ${text} (select and copy manually if clipboard access is blocked).`);
  }
});

function stepExtraLines(item) {
  const lines = [];
  if (Array.isArray(item.candidates)) {
    const top = item.candidates.slice(0, 8);
    for (const c of top) {
      lines.push(
        `Candidate C${c.atomIds.join("–C")} (${c.length} C): suffix groups ${c.principalGroupCount}, C=C+C≡C ${c.multipleBondCount}, substituents ${c.substituentCount}${c.representable ? "" : " · side chains outside supported grammar"}`
      );
    }
    if (item.candidates.length > top.length) {
      lines.push(`…and ${item.candidates.length - top.length} more candidate chains evaluated.`);
    }
    const rejected = (item.rejectedAlternatives ?? []).filter((r) => r.lostAtCriterion !== "equivalent-name");
    if (rejected.length > 0) {
      const first = rejected[0];
      lines.push(`First losing comparison reason: ${first.reason ?? first.lostAtCriterion ?? "lost tie-break"} (${rejected.length} non-equivalent losing paths).`);
    }
  }
  if (Array.isArray(item.alternatives)) {
    for (const alt of item.alternatives) {
      lines.push(
        `${alt.direction}: suffix locants [${(alt.suffixLocants ?? []).join(",") || "—"}], multiple-bond locants [${(alt.multipleLocants ?? []).join(",") || "—"}], all substituent locants [${(alt.substituentLocants ?? []).join(",") || "—"}]`
      );
    }
  }
  if (Array.isArray(item.substituents) && item.substituents.length > 0 && item.step === 6) {
    for (const sub of item.substituents) {
      lines.push(`${sub.name} at locant ${sub.locant} (attached to chain atom carrying it; group atoms ${sub.atomIds.map((id) => `atom ${id}`).join(", ")})`);
    }
  }
  if (Array.isArray(item.components) && item.components.length > 0) {
    for (const comp of item.components) {
      lines.push(`"${comp.text}" — ${comp.detail ?? comp.type}`);
    }
  }
  if (Array.isArray(item.presentClasses) && item.presentClasses.length > 0) {
    lines.push(
      `Classes present: ${item.presentClasses.map((c) => `${c.name} (${c.usedAs === "suffix" ? "principal suffix group" : "cited as prefix"})`).join(", ")}`
    );
  }
  return lines;
}

function renderNamingPanel(molecule) {
  const nameEl = document.getElementById("iupac-name-display");
  const reasonEl = document.getElementById("iupac-reason");
  const badge = document.getElementById("naming-status-badge");
  const explEl = document.getElementById("naming-explanation-content");
  const copyBtn = document.getElementById("copy-iupac-btn");
  const panelBadge = document.getElementById("naming-status-badge");
  void panelBadge;

  const result = generateIupacName(molecule);
  lastNamingResult = result;

  if (badge) {
    badge.className = `status-badge ${result.supported ? "status-implemented" : "status-unsupported"}`;
    badge.textContent = result.supported ? "In naming scope" : "Outside naming scope";
  }
  if (nameEl) {
    nameEl.textContent = result.supported ? result.name : "No supported IUPAC name";
    nameEl.dataset.supported = String(result.supported);
    nameEl.dataset.code = result.code;
  }
  if (reasonEl) {
    reasonEl.textContent = result.supported
      ? `Canonical: ${result.name} · Parent: ${result.parentLength} C (${result.stem}-) · Prefix block: ${result.prefixBlock || "(none)"} · Suffix: ${result.suffix || "(hydrocarbon -ane)"}`
      : `${result.reason}`;
  }
  if (copyBtn) copyBtn.disabled = !result.supported;

  if (explEl) {
    explEl.replaceChildren();
    const steps = result.explanation?.steps ?? [];
    const ol = document.createElement("ol");
    ol.className = "naming-steps-list";
    for (const item of steps) {
      const isOutcome = item.title === "Naming outcome";
      const li = document.createElement("li");
      if (isOutcome) li.dataset.namingOutcome = "true";
      const strong = document.createElement("strong");
      strong.textContent = isOutcome ? item.title : `Step ${item.step} · ${item.title}`;
      const p = document.createElement("div");
      p.textContent = item.text ?? "";
      li.append(strong, p);
      const extra = stepExtraLines(item);
      if (extra.length > 0) {
        const block = document.createElement("div");
        block.className = "naming-detail-block";
        const ul = document.createElement("ul");
        for (const line of extra) {
          const sub = document.createElement("li");
          sub.textContent = line;
          ul.append(sub);
        }
        block.append(ul);
        li.append(block);
      }
      ol.append(li);
    }
    explEl.append(ol);
  }

  applyCanvasHighlights(result, molecule);
}

function renderFunctionalGroupsPanel(molecule) {
  const list = document.getElementById("fg-identification-list");
  const badge = document.getElementById("fg-principal-badge");
  if (!list) return;
  const info = identifyFunctionalGroups(molecule);
  const named = lastNamingResult?.supported ? lastNamingResult : null;

  if (badge) {
    badge.textContent = info.principalGroupClass
      ? `Principal: ${info.principalGroupClass.name}`
      : info.nitroGroups.length > 0
        ? "Nitro prefix only"
        : "No suffix group";
  }

  list.replaceChildren();
  const addItem = (tone, symbol, message) => {
    list.append(buildIssueElement({ tone, symbol, message }));
  };

  if (molecule.atoms.length === 0) {
    addItem("ok", "i", "Build a molecule to detect functional groups from the shared registry.");
    return;
  }

  for (const group of info.groups) {
    const isPrincipal = group.groupId === info.principalGroupClassId;
    const role = named
      ? isPrincipal
        ? `suffix –${group.suffix}`
        : `prefix '${group.prefix}' (lower priority than ${info.principalGroupClass?.name})`
      : `suffix '-${group.suffix}' if principal, prefix '${group.prefix}' otherwise`;
    addItem("ok", isPrincipal ? "★" : "•", `${group.name} at C${group.carbonAtomId} (priority ${group.priority}) — ${role}.`);
  }

  for (const nitro of info.nitroGroups) {
    addItem("ok", "•", `Nitro group –NO₂ attached to C${nitro.carbonAtomId} (canonical N⁺ with =O and O⁻; prefix 'nitro', never a suffix).`);
  }

  if (info.doubleBonds.length > 0 || info.tripleBonds.length > 0) {
    addItem(
      "ok",
      "•",
      `Carbon–carbon unsaturation: ${info.doubleBonds.length} C=C double bond(s), ${info.tripleBonds.length} C≡C triple bond(s).`
    );
  }

  for (const ug of info.unsupportedGroups) {
    addItem("warning", "!", ug.message);
  }

  if (info.groups.length === 0 && info.nitroGroups.length === 0 && info.unsupportedGroups.length === 0 && info.doubleBonds.length === 0 && info.tripleBonds.length === 0) {
    addItem("ok", "•", "Saturated carbon/halo skeleton without characteristic suffix groups; halo substituents (F, Cl, Br, I) are named as fluoro/chloro/bromo/iodo prefixes.");
  }
}

let lastFeedbackId = -1;

function renderAllReadouts(meta = { type: "init" }) {
  const isMoveOnly = meta.type === "move";
  syncToolAndPreferencesUI();

  if (isMoveOnly) return;

  const molecule = store.state.molecule;
  const summary = buildLabSummary(molecule);
  const massInfo = calculateMolecularMass(molecule);
  const formulaInfo = summary.formula;
  const unsaturation = summary.unsaturation;

  const scopeBadge = document.getElementById("formula-scope-badge");
  if (scopeBadge) {
    scopeBadge.textContent =
      formulaInfo.scope === "molecule"
        ? "Single molecule"
        : formulaInfo.scope === "mixture"
          ? `Mixture · ${formulaInfo.fragmentCount}`
          : formulaInfo.scope === "empty"
            ? "Empty"
            : "Invalid structure";
  }

  renderFormulaDisplay(
    formulaInfo.parts,
    formulaInfo.scope === "empty" ? "—" : formulaInfo.scope === "invalid" ? "Invalid" : "—"
  );

  const massDisplay = document.getElementById("mass-display");
  if (massDisplay) {
    massDisplay.textContent = massInfo.displayMass
      ? `${massInfo.displayMass} u${massInfo.scope === "mixture" ? " (combined)" : ""}`
      : "Mass: —";
  }

  const massNote = document.getElementById("mass-note");
  if (massNote) {
    massNote.textContent = massInfo.nominalMass !== null
      ? `${massInfo.note} Nominal (C=12, H=1): ${massInfo.nominalMass} u.`
      : massInfo.note;
  }

  const formulaExplanation = document.getElementById("formula-explanation");
  if (formulaExplanation) formulaExplanation.textContent = summary.formulaExplanation;

  const fragmentsPanel = document.getElementById("fragments-panel");
  if (fragmentsPanel) {
    fragmentsPanel.hidden = formulaInfo.scope !== "mixture";
    fragmentsPanel.replaceChildren();
    if (formulaInfo.scope === "mixture") {
      const h = document.createElement("h4");
      h.textContent = "Per-fragment formulas:";
      const ul = document.createElement("ul");
      for (const fragment of formulaInfo.fragments) {
        const li = document.createElement("li");
        li.textContent = `${fragment.prettyFormula ?? fragment.formula} (carbons ${fragment.atomIds.map((id) => `C${id}`).join(", ")})`;
        ul.append(li);
      }
      fragmentsPanel.append(h, ul);
    }
  }

  setText("stat-carbons", formulaInfo.carbonCount);
  setText("stat-hydrogens", formulaInfo.hydrogenCount ?? "—");
  setText("stat-bonds", summary.validation.bondCount);

  // Compute exact single/double/triple counts.
  let singles = 0;
  let doubles = 0;
  let triples = 0;
  for (const b of molecule.bonds) {
    if (b.order === 1) singles += 1;
    else if (b.order === 2) doubles += 1;
    else if (b.order === 3) triples += 1;
  }
  setText("stat-bond-orders", `${singles} / ${doubles} / ${triples}`);
  setText("stat-rings", unsaturation.ringCount);
  setText(
    "stat-dou",
    unsaturation.degreeOfUnsaturation !== null ? unsaturation.degreeOfUnsaturation : "—"
  );
  setText("saturation-label", unsaturation.label);
  setText("saturation-explanation", unsaturation.explanation);

  renderValidationPanel(summary);
  renderFunctionalGroupsPanel(molecule);
  renderNamingPanel(molecule);
  renderSelectionInspector();

  const feedbackEl = document.getElementById("lab-feedback");
  if (feedbackEl && store.state.feedback.id !== lastFeedbackId) {
    lastFeedbackId = store.state.feedback.id;
    feedbackEl.dataset.tone = store.state.feedback.type;
    feedbackEl.textContent = store.state.feedback.text;
  }
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = String(value);
}

store.subscribe((_state, meta) => renderAllReadouts(meta));
renderAllReadouts({ type: "init" });
syncDisplayControls();

// ---------------------------------------------------------------------------
// Keyboard shortcuts (active when Molecular Laboratory is the visible section)
// ---------------------------------------------------------------------------

let currentSection = "laboratory";

document.addEventListener("keydown", (event) => {
  if (event.defaultPrevented) return;
  if (currentSection !== "laboratory") return;

  // Don't hijack Ctrl/Cmd+R etc.; getKeyboardAction handles modifiers cleanly.
  const action = getKeyboardAction(event, store.state);
  if (!action) return;

  // Let Escape work even inside inputs (e.g. blurring select is native; keep inputs untouched).
  if (event.target && ["INPUT", "SELECT", "TEXTAREA"].includes(event.target.tagName) && event.key !== "Escape") {
    return;
  }

  switch (action.type) {
    case "escape":
      store.handleEscape();
      event.preventDefault();
      break;
    case "undo":
      store.undo();
      event.preventDefault();
      break;
    case "redo":
      store.redo();
      event.preventDefault();
      break;
    case "deleteSelection":
      // Only when focus is inside lab canvas/workbench or on body — avoid deleting while
      // focused on navigation links or form controls.
      if (isFocusInLab(event.target)) {
        store.deleteSelection();
        event.preventDefault();
      }
      break;
    case "nudgeSelectedAtom":
      if (store.state.selection?.type === "atom") {
        store.nudgeAtom(store.state.selection.id, action.delta.x, action.delta.y);
        event.preventDefault();
      }
      break;
    case "orderShortcut":
      if (store.state.selection?.type === "bond") {
        store.setBondOrderFor(store.state.selection.id, action.order);
        event.preventDefault();
      } else {
        store.setBondOrder(action.order);
        event.preventDefault();
      }
      break;
    case "setTool":
      store.setTool(action.tool);
      event.preventDefault();
      break;
    case "autoArrange":
      store.autoArrange();
      event.preventDefault();
      break;
    case "fitView":
      canvas.fitToView();
      event.preventDefault();
      break;
    case "zoomIn":
      canvas.zoomIn();
      event.preventDefault();
      break;
    case "zoomOut":
      canvas.zoomOut();
      event.preventDefault();
      break;
    case "addBondedCarbon":
      store.addBondedCarbon();
      event.preventDefault();
      break;
    case "addCarbon":
      store.addCarbon(canvas.findFreeViewPosition());
      event.preventDefault();
      break;
    default:
      break;
  }
});

function isFocusInLab(target) {
  if (!target || target === document.body || target === document.documentElement) return true;
  const labPanel = document.getElementById("laboratory-panel");
  return Boolean(labPanel && labPanel.contains(target) && !["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName));
}

// ---------------------------------------------------------------------------
// Navigation and section-specific rendering
// ---------------------------------------------------------------------------

function updateLastSectionDisplays() {
  const labelMap = {
    home: "Home",
    laboratory: "Lab",
    learn: "Learn",
    practice: "Practice",
    progress: "Progress",
    settings: "Settings",
  };
  setText("progress-last-section", labelMap[preferences.lastSection] ?? preferences.lastSection);
}

const navigation = initNavigation({
  initialSection: preferences.lastSection,
  onSectionChange: (section) => {
    const changed = currentSection !== section;
    currentSection = section;
    if (preferences.lastSection !== section) {
      persistPreferences({ lastSection: section });
    }
    updateLastSectionDisplays();
    renderStorageStatus();
    if (section === "laboratory" && changed) {
      requestAnimationFrame(() => canvas.render());
    }
  },
});

// Home roadmap.
const homeRoadmap = document.getElementById("home-roadmap");
if (homeRoadmap) {
  for (const milestone of MILESTONES) {
    const item = document.createElement("article");
    item.className = `roadmap-item${milestone.status === "implemented" ? " is-implemented" : ""}`;

    const num = document.createElement("div");
    num.className = "roadmap-number";
    num.textContent = String(milestone.number);

    const body = document.createElement("div");
    const h3 = document.createElement("h3");
    h3.textContent = `${milestone.title} `;
    const badge = document.createElement("span");
    badge.className = `status-badge status-${milestone.status === "implemented" ? "implemented" : "planned"}`;
    badge.textContent = milestone.status === "implemented" ? "Implemented" : "Planned";
    h3.append(badge);

    const p = document.createElement("p");
    p.textContent = milestone.summary;
    body.append(h3, p);
    item.append(num, body);
    homeRoadmap.append(item);
  }
}

// Learn section: real M1-relevant concept notes tied to live Lab examples.
const LEARN_CONCEPTS = [
  {
    title: "1. Carbon is tetravalent",
    paragraphs: [
      "Neutral carbon forms four bond units in total. A single bond counts as 1, a double bond as 2, and a triple bond as 3.",
      "Implicit hydrogens fill the remaining bond capacity: H = 4 − (sum of C–C bond orders). For example, a carbon with one C–C single bond carries 3 H (CH₃–); one with a double bond and one single bond (sum 3) carries 1 H (=CH–).",
    ],
    examples: [
      { id: "ethane", label: "Load ethane (C₂H₆)" },
      { id: "ethene", label: "Load ethene (C₂H₄)" },
      { id: "ethyne", label: "Load ethyne (C₂H₂)" },
    ],
  },
  {
    title: "2. Saturated vs unsaturated skeletons",
    paragraphs: [
      "An acyclic chain of single bonds only (an alkane skeleton) follows CₙH₂ₙ₊₂. Introducing a ring or one double bond removes 2 hydrogens; a triple bond removes 4.",
      "Degree of unsaturation (DoU) = rings + double bonds + 2 × triple bonds = (2C + 2 − H)/2. Benzene-like alternating hexagons are not yet treated as aromatic — M1 models explicit bond orders only.",
    ],
    examples: [
      { id: "cyclohexane", label: "Cyclohexane (DoU = 1)" },
      { id: "cyclohexene", label: "Cyclohexene (DoU = 2)" },
      { id: "diene-chain", label: "Open diene (DoU = 2)" },
    ],
  },
  {
    title: "3. Same formula, different connectivity",
    paragraphs: [
      "Structural isomers share a molecular formula but differ in how carbons connect — for instance a straight four-carbon chain vs a branched skeleton, both C₄H₁₀.",
      "The Lab compares chemical identity using graph connectivity, never coordinates. Use Auto-arrange or drag atoms in different layouts and watch the formula stay unchanged.",
    ],
    examples: [
      { id: "branched-c4", label: "Branched C₄H₁₀" },
      { id: "methane", label: "Methane (CH₄)" },
      { id: "propane", label: "Propane (C₃H₈)" },
    ],
  },
  {
    title: "4. Reading skeletal vs displayed structures",
    paragraphs: [
      "In displayed structural formula mode, every carbon (C) and implicit hydrogen (H) is drawn explicitly.",
      "In skeletal (line-angle) mode, unlabelled vertices and line ends represent carbon atoms, and hydrogens attached to carbon are omitted by convention. Both modes here are views of the exact same graph.",
    ],
    examples: [{ id: "cyclohexene", label: "Explore a ring in both modes" }],
  },
];

const learnConceptsContainer = document.getElementById("learn-concepts");
if (learnConceptsContainer) {
  for (const concept of LEARN_CONCEPTS) {
    const card = document.createElement("article");
    card.className = "card concept-card";
    const h3 = document.createElement("h3");
    h3.textContent = concept.title;
    card.append(h3);
    for (const text of concept.paragraphs) {
      const p = document.createElement("p");
      p.textContent = text;
      card.append(p);
    }
    const row = document.createElement("div");
    row.className = "concept-demo-buttons";
    for (const ex of concept.examples) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-compact";
      btn.textContent = ex.label;
      btn.addEventListener("click", () => loadExampleById(ex.id, { switchToLab: true }));
      row.append(btn);
    }
    card.append(row);
    learnConceptsContainer.append(card);
  }
}

const curriculumGroupsContainer = document.getElementById("curriculum-groups");
if (curriculumGroupsContainer) {
  for (const group of CURRICULUM_GROUPS) {
    const section = document.createElement("section");
    section.className = "curriculum-group";
    const header = document.createElement("div");
    header.className = "curriculum-group-header";
    const h3 = document.createElement("h3");
    h3.textContent = group.title;
    const badge = document.createElement("span");
    badge.className = "status-badge status-planned";
    badge.textContent = "Lessons Planned";
    const note = document.createElement("p");
    note.textContent = group.note;
    header.append(h3, badge, note);

    const list = document.createElement("div");
    list.className = "topic-list";
    for (const topic of group.topics) {
      const card = document.createElement("div");
      card.className = "topic-card";
      const top = document.createElement("div");
      top.className = "topic-card-top";
      const strong = document.createElement("strong");
      strong.textContent = topic.name;
      const status = document.createElement("span");
      status.className = "status-badge status-planned";
      status.textContent = "Planned";
      top.append(strong, status);
      card.append(top);
      if (topic.labConnection) {
        const p = document.createElement("p");
        p.textContent = `Lab connection: ${topic.labConnection}`;
        card.append(p);
      }
      list.append(card);
    }
    section.append(header, list);
    curriculumGroupsContainer.append(section);
  }
}

// ---------------------------------------------------------------------------
// Storage, Progress, and Settings readouts
// ---------------------------------------------------------------------------

function isLocalStorageWorking() {
  const storage = getDefaultStorage();
  if (!storage) return false;
  try {
    const probeKey = `${STORAGE_KEY}.probe`;
    storage.setItem(probeKey, "1");
    storage.removeItem(probeKey);
    return true;
  } catch {
    return false;
  }
}

function renderStorageStatus() {
  const working = isLocalStorageWorking();
  const current = loadPreferences();

  const prefsText = JSON.stringify(current, null, 2);
  const progressJson = document.getElementById("progress-prefs-json");
  const settingsJson = document.getElementById("settings-prefs-json");
  if (progressJson) progressJson.textContent = prefsText;
  if (settingsJson) settingsJson.textContent = prefsText;

  const progressNote = document.getElementById("progress-storage-note");
  if (progressNote) {
    progressNote.textContent = working
      ? `Saved under key "${STORAGE_KEY}" in localStorage. Molecular sketches are never persisted.`
      : "Browser localStorage is blocked or unavailable (for example in strict privacy mode). Preferences apply in memory for this session only.";
  }

  const storageStatusText = document.getElementById("storage-status-text");
  if (storageStatusText) {
    storageStatusText.textContent = storageWarning
      ? storageWarning
      : working
        ? "localStorage is available. Theme, display preferences, and last visited section are saved automatically."
        : "localStorage is unavailable in this browser context; settings will reset when you reload.";
  }
}

function handleResetPreferences() {
  const removed = clearPreferences();
  const defaults = { ...DEFAULT_PREFERENCES };
  preferences = defaults;
  applyTheme("system");
  persistPreferences(defaults);
  store.setDisplayMode(defaults.displayMode);
  store.setShowAtomIds(defaults.showAtomIds);
  syncDisplayControls();
  renderStorageStatus();
  store.showFeedback(
    removed ? "info" : "warning",
    removed
      ? "Local preferences reset to defaults. Your current molecular drawing was not changed."
      : "Preferences reset for this session (browser storage was not accessible)."
  );
}

document.getElementById("reset-preferences-btn")?.addEventListener("click", handleResetPreferences);
document.getElementById("progress-clear-prefs")?.addEventListener("click", handleResetPreferences);

renderStorageStatus();
updateLastSectionDisplays();
