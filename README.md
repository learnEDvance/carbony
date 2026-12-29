demo:https://learnedvance.github.io/carbony/#laboratory








# Carbony — Class 11 Organic Chemistry Lab (Milestone 1: Foundation)

Carbony is a static, dependency-free, interactive Class 11 organic chemistry web application built with **HTML5, CSS3, vanilla ES modules, and SVG**. It needs **no backend, no database, no build step, no frameworks, and no runtime network calls**, and is designed to be served directly from a **GitHub Pages repository subpath**.

This repository currently implements **Milestone 1 (Foundation)** only, as required by §22 ("Immediate Task") of `what i want.txt`:

> Start with Milestone 1 only … Build a working molecular editor … Do not start implementing the complete IUPAC naming engine until the molecular foundation works reliably.

The specification file `what i want.txt` is the authoritative requirements document and is left unmodified.

---

## 1. Status Overview (Implemented / Partially implemented / Planned / Unsupported)

Labels follow §21 of `what i want.txt` and match the labels shown inside the app itself.

### Sections and milestones

| Area | Status | What is actually present |
| --- | --- | --- |
| Home (`#home`) | **Implemented** | Project overview, live status cards, and the 8-milestone roadmap with explicit Implemented / Planned badges. |
| Molecular Laboratory (`#laboratory`) | **Implemented** (M1 scope) | Full interactive carbon-skeleton editor (details below). Default starting structure is propane (C₃H₈). |
| Learn (`#learn`) | Concept cards **Implemented**; guided lessons & curriculum modules **Planned** | Foundation concept cards load real molecules into the Lab with notes tied to M1 chemistry. Full guided lessons carry the badge `Guided lessons: Planned`, and all Class 11 curriculum topics are badged `Planned` with notes on what the M1 Lab can already demonstrate — nothing is faked. |
| Practice (`#practice`) | **Planned** | Honest status page explaining that question generation, checking, hints, and scoring arrive in Milestone 6. No fake quiz is presented. |
| Progress (`#progress`) | **Partially implemented** | Shows last visited section, the exact localStorage preference record, storage availability, and a button to clear saved preferences. Practice/lesson progress tracking is **Planned** (M6). |
| Settings (`#settings`) | **Implemented** | Theme (`light` / `dark` / `system`), default display mode (structural / skeletal), default show-atom-IDs toggle, preference inspector, reset-to-defaults. |
| Milestone 1 — Foundation | **Implemented** | Molecular graph, editor, validation, implicit H, formula, mass, unsaturation, undo/redo, themes, responsive layout, tests. |
| Milestone 2 — Basic naming (IUPAC) | **Planned** | Not started, per §22. Formula calculation exists in M1; chain selection, parent-chain naming, alkyl branch naming, and numbering are **Planned**. |
| Milestone 3 — Unsaturation naming | **Planned** | Alkene/alkyne IUPAC naming not started (double/triple **bonds** themselves work in the editor). |
| Milestone 4 — Functional groups | **Planned** | Functional-group registry, priority/suffix naming, alcohols, aldehydes, ketones, carboxylic acids. Heteroatoms are **Unsupported** in M1. |
| Milestone 5 — Reverse naming | **Planned** | Name parser and graph reconstruction not started. |
| Milestone 6 — Practice | **Planned** | Random question generation, answer checking, hints, difficulty progression, progress persistence. |
| Milestone 7 — Expansion | **Planned** | Isomerism lessons, electronic effects, reaction intermediates, reaction playground. (Constitutional-isomer graph distinction and isomorphism *are* implemented in the core engine.) |
| Milestone 8 — Deployment, PWA & offline | **Partially implemented** (in-app roadmap badge: `Planned`) | Static GitHub Pages compatibility, hash routing, subpath asset loading, responsive mobile layout, and accessibility are built and browser-tested. PWA **service-worker offline caching is not included**. Note: `js/learning/modules.js` labels every milestone after M1 `planned` on the in-app Home roadmap; this table breaks down which M8 sub-parts already work. |

### Editor features (§7, §22)

| Feature | Status | Notes |
| --- | --- | --- |
| Molecular graph model (atoms = vertices, bonds = edges) | **Implemented** | Pure `{ atoms, bonds }` data; visual coordinates live separately in the editor and never change chemical identity (§4). |
| SVG molecular canvas | **Implemented** | Interactive SVG with pan, zoom (buttons, `+`/`-`/`0`/`F`, Ctrl/Cmd+wheel, two-finger pinch), hover halos, selection rings, and live connection previews. |
| Add carbon atoms | **Implemented** | Click empty canvas in Add-carbon mode (`C`), `+ Add carbon` button, `Attach to selected carbon` button, `A` shortcut, or drag-connect from an atom to empty space. |
| Connect carbon atoms (bonds) | **Implemented** | Connect tool (`B`): click two atoms, drag atom→atom, or click an atom then click another. New-bond order selectable as 1, 2, or 3. Duplicate bonds and self-bonds are rejected. |
| Change bond order (1 / 2 / 3) | **Implemented** | Bond-order tool (`O`) click cycles `1→2→3→1`; double-click / double-tap a bond cycles `1→2→3→1` (when active tool is not `bond` or `erase`); `1`/`2`/`3` keys on a selected bond set that exact order; Selection inspector buttons set an exact order. |
| Select and delete atoms and bonds | **Implemented** | Select tool (`V`), click to select, Delete/Erase tool (`E`) click-to-delete, `Delete`/`Backspace` key, inspector delete buttons. Deleting an atom removes its attached bonds. |
| Branches | **Implemented** | Attach new carbons to any atom with spare valence; bond-order and valency rules enforced live. |
| Rings within supported scope | **Implemented** | Close rings by connecting two already-bonded carbons. Independent ring count (cyclomatic number `E − V + C`) is calculated and displayed. |
| Move atoms | **Implemented** | Drag in Select mode (or drag selected atom's position). One drag = one undo step. Arrow keys nudge selected atom by 10 units (`Shift`+Arrow = 25). Moving atoms never changes formula, bonds, or chemical identity. |
| Undo / Redo | **Implemented** | `Ctrl/Cmd+Z`, `Ctrl+Shift+Z` or `Ctrl+Y`, and toolbar buttons. Covers add/delete/connect/order changes, clears, example loads, auto-arrange, and completed drags. History limit: 100 entries. |
| Clear workspace | **Implemented** | Empties the canvas; undoable. Clearing an already-empty canvas is a no-op. |
| Auto-arrange | **Implemented** | Deterministic layout (`L` or button): zigzag chains, regular polygons for simple rings, ring-constrained seeds plus **Tutte barycentric embedding** and crossing-safe refinement for fused/bridged/spiro skeletons, and shelf packing for disconnected fragments. Changes only positions. |
| Displayed structural formula mode | **Implemented** | Shows `C` labels and explicit `H` labels joined by drawn C–H bond lines. **View-only** — never mutates the graph. |
| Skeletal (line-angle) formula mode | **Implemented** | Carbon skeleton drawn as bond line segments (with small insets on multiple-bond outer strokes for clean junctions), with `C` labels and implicit `H` omitted (optional atom-number badges can still be toggled). **View-only** — switching modes never touches the graph, positions, or undo history. |
| Automatic implicit hydrogen calculation | **Implemented** | `H = 4 − (sum of incident bond orders)` per neutral carbon (or `0` implicit H when `explicitH` is set in graph data). |
| Basic molecular formula display | **Implemented** (M1 extension of §22 item 9) | Hill ordering (`C` then `H`), rendered with `<sub>` subscripts. Also shows average molecular mass, nominal mass note, bond-order counts, ring count, saturation status, and degree of unsaturation. |
| Basic carbon valency validation + feedback | **Implemented** | Live validation after edits, clear human-readable messages, offending atoms/bonds highlighted with `!` badges and dashed halos (not colour alone), status pill (`✓ Valid molecule`, `⚠ …` warnings, `✕ …` errors), and an ARIA live feedback banner. Invalid new bonds/orders are rejected before mutating state. |
| Mouse, touch, keyboard support | **Implemented** | Pointer Events unify mouse/touch/pen; touch-specific double-tap bond cycling, pinch-zoom, ≥44 px touch targets on mobile switcher; keyboard shortcuts shield focused form controls. |
| IUPAC name in Inspector | **Planned** (M2–M4) | Inspector contains an explicitly badged `Planned · M2–M4` card, never a guessed or fake name. |
| Heteroatoms (O, N, Cl, …) in the editor | **Unsupported** | M1 scope is neutral carbon skeletons (§5, §22). Engine-level validation flags non-`C` atoms as `UNSUPPORTED_ELEMENT`. |
| Formal charges / ions / radicals | **Unsupported** | Neutral structures only (`charge === 0`). Non-zero charges are flagged as `UNSUPPORTED_CHARGE`. |

---

## 2. Supported Chemical Rules and Conventions

Understanding these rules prevents surprises when building molecules:

### Supported chemical scope

- **Elements:** carbon (`C`) only in the M1 editor. Hydrogen (`H`) is computed automatically and drawn in structural mode.
- **Charge:** neutral only (`charge = 0`).
- **Bond orders:** single (`1`), double (`2`), triple (`3`).
  - In graph data a double or triple bond is **one bond record** with `order: 2` or `order: 3`, never two parallel bond records (`DUPLICATE_BOND` error otherwise).
- **Tetravalence:** for each carbon, `sum(incident bond orders) ≤ 4`.
  - Adding or increasing a bond that would push either carbon above 4 is **rejected** with a specific message (e.g., *"Carbon C1 has a bond-order sum of 5, which exceeds carbon's valency of 4 by 1…"*). The graph and undo history remain unchanged on rejection.
  - Attempting to attach a second bond between the **same pair** of carbons when a bond already exists is rejected as a duplicate bond (change the existing bond's order instead).
- **Implicit hydrogens:** for a carbon with bond-order sum `s ≤ 4` and no explicit `explicitH` override, implicit `H = 4 − s`.
  - When `s > 4` (only reachable by loading malformed data programmatically, since the editor blocks it), `hydrogenCounts` for that atom is `null` and formula/mass report scope `invalid` rather than a made-up number.
  - Graph-level `explicitH` is supported and checked by `validation.js` (`explicitH + bondOrderSum` must equal `4`, otherwise `EXPLICIT_H_MISMATCH`); the M1 UI intentionally leaves `explicitH` unset so hydrogens stay automatic.
- **Additional documented scope restrictions** (beyond bare valence arithmetic, per §5 "Do not pretend that a simple carbon valency check is a complete chemical validity engine"):
  - `UNSUPPORTED_RING_TRIPLE_BOND`: triple bonds inside rings are flagged as errors (severe angle strain; cyclic alkynes are outside M1 scope).
  - `UNSUPPORTED_SMALL_RING_UNSATURATION`: 3-membered rings whose three C–C bond orders sum to more than 4 (cumulated π bonds forced into a 60° ring geometry) are flagged as errors.
  - **Kekulé hexagons vs. aromaticity:** an alternating single/double 6-membered ring (a Kekulé sketch of benzene, `C₆H₆`) is valency-legal and accepted by the Lab, but aromaticity, Hückel's rule, and π delocalisation are **not** modelled — it is validated only as a neutral valence-satisfying carbon graph.
- **Disconnected structures:**
  - `validation.js` separates `valid` (zero hard errors) from `connected` and `isComplete`.
  - An in-progress build with two disconnected fragments is **not** a valency error: it produces an amber **warning** (`DISCONNECTED_FRAGMENTS`, `⚠`), keeps `valid: true` / `connected: false`, and reports formula scope `"mixture"`.
  - Mixture scope displays the combined C/H totals plus each fragment's own formula. Degree of unsaturation is `null` for mixtures because DoU applies to one connected molecule; molecular mass for a mixture is explicitly labelled as the **combined mass of all fragments, not one molecule**.
  - Empty canvas reports scope `"empty"` (formula `—`, no fabricated molecule).

### Bond order cycling and shortcuts

- `cycleBondOrder` cycles strictly **`1 → 2 → 3 → 1`**. It is used by Bond-order tool (`O`) clicks on a bond, double-click / double-tap on a bond (when active tool is not `bond` or `erase`), and `store.cycleBondOrder`.
  - So double-clicking ethene (`C=C`, order 2) moves it **forward** to order 3 (`C≡C`, ethyne, `C₂H₂`). To make a single bond from a double bond, press `1` with the bond selected or click the `1` order button.
  - If the next cyclic order would exceed valency 4 (or break a ring scope rule), the graph and undo history are left unchanged and feedback explains the highest order allowed at that bond.
- Keyboard `1` / `2` / `3` (`setBondOrderFor` when a bond is selected):
  - With a bond selected: sets that **exact** order, subject to valency/scope pre-checks. Pressing the key for the order it already has is a **no-op** (an informational message says it is already that bond type — it does not cycle).
  - With no bond selected: sets the **new-bond order** used for subsequent `add`/`connect` operations (radio buttons `1 · Single`, `2 · Double`, `3 · Triple`).

### Formula, mass, and unsaturation conventions

- **Formula:** Hill ordering (`C` first, then `H`; helper also orders any future remaining elements alphabetically). Subscript `1` is omitted (e.g. methane `CH4`, ethane `C2H6`, propane `C3H8`, ethyne `C2H2`, cyclohexene `C6H10`).
  - `formula` string is ASCII (`"C3H8"`); UI displays semantic `<sub>` markup in `#formula-display` and Unicode subscripts (`C₃H₈`) in fragment lists and badges.
- **Atomic masses (average molecular mass, §6):**
  - `C = 12.011 u`, `H = 1.008 u` (IUPAC/CIAAW conventional abridged standard atomic weights, 2021).
  - Unit is the unified atomic mass unit (`u`, numerically equal to Da; numerically equal in g/mol for one mole).
  - **Not** monoisotopic exact mass (`12.000000` / `1.007825` are not used).
  - **Rounding policy:** round half-up to **2 decimal places** for display (`Math.round((value + Number.EPSILON) * 100) / 100`, formatted with `.toFixed(2)`); the unrounded value is also kept on the result object. Example: `C3H4` mass = `3×12.011 + 4×1.008 = 40.065 u` → displayed as **`40.07 u`** (half-up, avoiding binary-float `40.065*100 = 4006.4999…` rounding down). Propane `C3H8` → **`44.10 u`**.
  - Nominal integer mass (`12×C + 1×H`) is computed and shown as a secondary textbook-check note.
- **Graph metrics:**
  - Total bonds (bond records), and separate counts of single, double, and triple bonds.
  - Independent rings = `E − V + C` (bond count minus atom count plus connected-component count), computed by `countRings`.
  - Degree of unsaturation (DoU / IHD) = `rings + doubleBonds + 2 × tripleBonds` for a connected molecule, cross-checked against `C − H/2 + 1` (a mismatch throws a consistency error rather than silently disagreeing).
  - Saturation categories: `saturated-acyclic` (only single bonds, no rings, formula `CₙH₂ₙ₊₂`), `saturated-cyclic` (only single bonds but has rings), and `unsaturated` (contains π bonds).

---

## 3. Controls Reference

### Tools and shortcuts

| Key | Action |
| --- | --- |
| `V` | Select / Move tool |
| `C` | Add carbon tool |
| `B` | Connect atoms tool |
| `O` | Bond-order tool (click a bond to cycle `1→2→3→1`) |
| `E` | Erase tool |
| `A` | Add carbon (attaches to selected carbon if one is selected; otherwise adds at a free canvas spot) |
| `1`, `2`, `3` | Set selected bond to exact order 1/2/3 (no-op if already that order); set new-bond order when no bond is selected |
| `Delete` / `Backspace` | Delete selected atom (and attached bonds) or selected bond (active when focus is in the lab workbench or on the page body, not on nav links/form fields) |
| `Arrow` keys | Nudge selected atom by 10 world units (`Shift` + Arrow = 25) — position only, graph unchanged |
| `Ctrl/Cmd + Z` | Undo |
| `Ctrl/Cmd + Shift + Z` or `Ctrl/Cmd + Y` | Redo |
| `L` | Auto-arrange positions |
| `F` or `0` | Fit structure to canvas view |
| `+` / `=` , `-` / `_` | Zoom in / zoom out |
| `Esc` | Cascade: cancel active drag/gesture → cancel pending connection source → clear selection → switch back to Select tool |

Shortcuts never fire while focus is inside an `<input>`, `<select>`, `<textarea>`, or content-editable element, and never intercept browser shortcuts such as `Ctrl+R` or `Ctrl+L`.

### Mouse and touch gestures

- **Click atom / bond:** select it (Select tool) or apply the active tool.
- **Drag atom:** move atom position (one undo entry per completed drag).
- **Double-click / double-tap bond:** cycle bond order `1→2→3→1` when active tool is not `bond` or `erase` (pre-checked for valency; rejected if it would exceed valency 4).
- **Connect drag:** drag from an atom to another atom to create a bond of the chosen new-bond order; drag from an atom to empty space to extend the chain with a new carbon (or select a connection source when released).
- **Pan canvas:** drag empty background in Select mode, or drag with any tool from empty background where not starting an edit.
- **Zoom:** `+`/`−` toolbar buttons, `Fit` button, `Ctrl/Cmd` + mouse wheel, or two-finger pinch on touchscreens. Viewing transforms never move atom coordinates in graph space.

---

## 4. Technical Constraints and Architecture

- **Zero dependencies:** no npm packages (not even devDependencies), no bundler, no transpiler, no CSS frameworks, no external fonts/CDNs/API calls. `package.json` only declares `"type": "module"` and scripts for `python3 -m http.server` and `node --test`.
- **Graph identity vs. coordinates (§4):**
  - `molecule` = `{ atoms: [{ id, element, charge?, explicitH? }], bonds: [{ id, from, to, order }] }`.
  - Editor `positions` map `atomId → { x, y }`. Dragging, auto-arranging, zooming, panning, and switching structural/skeletal views never modify `molecule`.
  - All functions in `js/chemistry/molecule.js` are **immutable** (return new objects, leave inputs untouched) and throw typed `MoleculeError` on invalid graph operations.
  - `areEquivalentGraphs` (in `js/chemistry/molecule.js`) implements exact constitutional graph isomorphism (iterative colour refinement followed by deterministic backtracking), ignoring atom IDs, bond IDs, bond direction, and coordinates — so constitutional isomers share formula/mass while remaining distinct graphs.
- **Editor state and history:** `EditorStore` (`js/editor/store.js`) wraps molecule + positions + selection + active tool + display mode. Undo snapshots capture `(molecule, positions, selection)` so undoing never corrupts chemical identity.
- **Layout (`js/editor/auto-layout.js`):**
  - Simple chains → 120° zigzag seeds; simple chordless rings → regular polygons (`C6` = exact radius-96 hexagon).
  - Polycycles → ring seeds and **Tutte barycentric embeddings** (outer chordless facial cycles fixed as convex polygons, interior vertices relaxed to neighbour averages) plus spring refinement that only accepts snapshots improving a cost function with heavy penalties on bond crossings and atoms lying on non-incident bonds.
  - Deterministic multi-hinge flap reflections and fixed-seed restarts handle stubborn bridged cages if crossings remain.
- **Hydrogen placement (`js/editor/hydrogen-layout.js`):**
  - Largest angular gap between C–C bond directions is divided into `H_count + 1` equal sectors (fence-post placement), giving symmetric exterior C–H directions on chains and rings.
  - `H_BOND_LENGTH = 62` units from carbon centre to H label centre; the drawn C–H stroke spans from offset `13` to inset `12` (a visible **37-unit** line, ~39% of a 96-unit C–C bond).
  - Context-aware angle nudges keep H labels clear of neighbouring C–C bond axes, non-parent carbons, and other H labels.

### Persistence (§17)

- Single localStorage key: **`carbony.preferences.v1`**.
- Persisted fields only:
  - `theme` (`"light"` | `"dark"` | `"system"`, default `"system"`)
  - `displayMode` (`"structural"` | `"skeletal"`, default `"structural"`)
  - `showAtomIds` (boolean, default `true`)
  - `lastSection` (`"home"` | `"laboratory"` | `"learn"` | `"practice"` | `"progress"` | `"settings"`, default `"laboratory"`)
- **Molecular structures are NEVER written to localStorage.** Reloading restores preferences and the starter molecule (propane), never a saved graph (verified by automated tests and browser tests).
- Storage failures (`SecurityError`, `QuotaExceededError`, disabled cookies/storage, corrupt JSON) are caught and degrade gracefully to defaults in memory.
- Progress page (`#progress`) displays the exact stored JSON and offers "Clear saved local preferences" (which removes only `carbony.preferences.v1`).

### Accessibility and visual design (§14, §15)

- Desktop lab uses a 3-column workbench: left tools, centre SVG canvas, right properties/validation/naming-status inspector.
- Mobile (`≤ 980px`) uses a **Tools / Canvas / Properties** segmented switcher so each panel gets full touch-friendly space (between 981px and 1260px a narrower 3-column layout is used).
- Light, dark, and auto (system `prefers-color-scheme`) themes. Status is never colour-only:
  - Text + symbol status pills (`✓`, `⚠`, `✕`), error `!` badges on invalid atoms, selection rings and halos, scope badges (`Molecule` / `Mixture · N`).
- Measured settled-state WCAG contrast ratios (real Chromium, transitions disabled during audit):
  - **Light theme:** minimum sampled text ratio **5.68:1** (error pill), body text **14.04:1**, bond-stroke graphics **12.49:1**.
  - **Dark theme:** minimum sampled text ratio **7.60:1** (error pill), body text **16.17:1**, bond-stroke graphics **13.41:1**.
  - All exceed WCAG AA targets (≥ 4.5:1 for text, ≥ 3.0:1 for non-text graphics).

---

## 5. Project Structure

Only files needed for Milestone 1 exist — empty placeholder files for future milestones were deliberately **not** created (per §16 note).

```text
carbony/
├── index.html                  # App shell: all 6 sections, lab workbench, templates, favicon link
├── 404.html                    # GitHub Pages subpath-aware fallback page linking back to #laboratory
├── manifest.json               # Web app manifest (name, theme colour, SVG icon, relative start_url)
├── package.json                # ES module declaration + `npm test` and `npm run serve` scripts (0 dependencies)
├── README.md                   # This file
├── what i want.txt             # Authoritative project specification (unmodified)
├── assets/
│   ├── icons/icon.svg          # Application icon
│   └── styles/
│       ├── global.css          # Tokens, themes (light/dark/system), header/nav, buttons, cards, utilities
│       ├── editor.css          # Lab 3-column workbench, canvas, SVG atom/bond/H styling, responsive panels
│       └── modules.css         # Home, Learn, Practice, Progress, Settings content styles
├── js/
│   ├── app.js                  # Entry point: wires sections, store, canvas, panels, theme, storage, shortcuts
│   ├── navigation.js           # Hash-based routing (#home, #laboratory, …) with aria-current and refresh safety
│   ├── storage.js              # Safe localStorage preferences wrapper (never stores molecules)
│   ├── chemistry/
│   │   ├── molecule.js         # Immutable graph CRUD, MoleculeError, exact graph isomorphism (areEquivalentGraphs)
│   │   ├── graph.js            # Adjacency, connected components, independent ring count, shortest bond ring
│   │   ├── validation.js       # Carbon valency, scope rules, implicit H, disconnected fragments, feedback
│   │   ├── formula.js          # Hill formula, bond-order counts, ring count, saturation & DoU cross-check
│   │   └── molecular-mass.js   # Average molecular mass (C=12.011, H=1.008), half-up 2-dp rounding
│   ├── editor/
│   │   ├── store.js            # EditorStore: selection, tools, gestures, history integration, pre-checks
│   │   ├── history.js          # Bounded undo/redo stack
│   │   ├── canvas.js           # SVG rendering, pointer/touch/pinch handling, double-tap cycling, zoom/pan
│   │   ├── drawing.js          # Pure scene model + SVG element rendering for structural & skeletal modes
│   │   ├── interactions.js     # Pure tool metadata, hit-testing, keyboard mapping
│   │   ├── auto-layout.js      # Deterministic chains, rings, Tutte polycycle seeds, crossing-safe refinement
│   │   ├── hydrogen-layout.js  # Implicit-H angles, context-aware placement, C–H bond geometry constants
│   │   └── examples.js         # 10 curated M1 examples (methane → cyclohexene, branched C4, diene)
│   └── learning/
│       ├── modules.js          # Milestone roadmap and curriculum metadata with honest status labels
│       └── explanations.js     # Human-readable formula, implicit-H, and unsaturation explanations
└── tests/
    ├── molecule.test.js        # Graph CRUD, errors, isomorphism, graph helpers
    ├── validation.test.js      # Valency, implicit H, unsupported elements/charges, ring rules, mixtures
    ├── formula.test.js         # Formulas, Hill notation, bond counts, mass & rounding, saturation/DoU
    ├── editor.test.js          # History, store ops, view-only modes, hit testing, keyboard, layout & H geometry
    ├── storage.test.js         # Preference defaults, round-trip, no-molecule persistence, storage exceptions
    └── integration.test.js     # Known hydrocarbons, end-to-end pipeline, 3,000+ random op fuzzing, asset/import integrity
```

Note: no `service-worker.js` is included — offline PWA caching belongs to Milestone 8. `manifest.json` is included for metadata/icon completeness and does not trigger offline behaviour.

---

## 6. Exact Instructions for Running Locally

You need a static file server because browsers block ES module imports over `file://` due to CORS rules. **Opening `index.html` by double-clicking it (`file:///…`) will NOT load the app modules.**

### Option A — Python 3 (recommended; no installation beyond Python)

From the repository root (the folder containing `index.html`):

```bash
python3 -m http.server 8000
```

Then open in your browser:

```text
http://localhost:8000/#laboratory
```

Any section can be opened directly or refreshed:

- `http://localhost:8000/#home`
- `http://localhost:8000/#laboratory`
- `http://localhost:8000/#learn`
- `http://localhost:8000/#practice`
- `http://localhost:8000/#progress`
- `http://localhost:8000/#settings`

Stop the server with `Ctrl+C`.

### Option B — npm script wrapper (still zero dependencies)

```bash
npm run serve
```

This simply runs `python3 -m http.server 8000`; open `http://localhost:8000/#laboratory`.

### Option C — Node-based static server (if you don't have Python)

If you have `npx` and Node, or any static server (VS Code Live Server, `serve`, `http-server`), serve the project root on port 8000 and open `http://localhost:8000/#laboratory`. No build step is needed or expected.

### Testing locally

Requires **Node.js 18+** (`node:test` and ES modules; developed and verified on **Node v26.15.1**).

```bash
# Run all chemistry, graph, editor, storage, and integration tests
npm test

# Equivalent direct command (no npm required)
node --test tests/
```

Tests run entirely in Node without a browser, without a web server, and without installing any packages.

---

## 7. GitHub Pages Deployment (§18)

1. Push this repository to GitHub (keep `index.html`, `404.html`, `manifest.json`, `assets/`, and `js/` at the repository **root**, or configure GitHub Pages to publish the folder containing them).
2. In GitHub → **Settings → Pages** → **Build and deployment**:
   - **Source:** `Deploy from a branch`
   - **Branch:** `main` (or your publishing branch), folder **`/ (root)`** → **Save**.
3. GitHub Pages will publish at `https://<username>.github.io/<repository>/`.
4. Why it works without configuration changes:
   - Every asset, module import, stylesheet, and icon reference is **relative** (`./assets/…`, `./js/…`, `../chemistry/…`). Nothing assumes deployment at domain root `/`.
   - Navigation is **hash-based** (`#laboratory`, `#learn`, …). The browser never sends the hash to the server, so refreshing or sharing `https://<username>.github.io/<repo>/#laboratory` requests the same `index.html` and never causes a 404.
   - If someone visits a non-hash path under the site that doesn't exist, `404.html` renders and resolves its "Return to Molecular Laboratory" link relative to the deployed directory (works for both user pages `username.github.io` and project pages `username.github.io/repo/`).
   - No service worker is registered, so deploying an updated version never serves stale cached modules from an old cache.

---

## 8. Tests Actually Performed

### Node unit and integration tests (`node:test`) — 48 tests, all passing

Run `npm test` to reproduce. Coverage includes:

- **Graph model:** immutable add/remove atoms and bonds, explicit/auto IDs, self-bond and duplicate-bond rejection, bond-order validation, endpoint checks, clone independence, numeric/string ID normalisation, `nextId` computation.
- **Graph algorithms & isomorphism:** connected components, cycle/ring counts (`E − V + C`), shortest bond ring for ring-strain/scope checks, graph isomorphism ignoring IDs/direction/coordinates — including n-butane vs. 2-methylpropane (`C₄H₁₀`), 1,3-pentadiene vs. 1,4-pentadiene (`C₅H₈`), and two disconnected 3-rings vs. one 6-ring (both 2-regular 6-carbon graphs with identical 1-WL colours, distinguished by backtracking).
- **Validation & implicit H:** `H = 4 − Σorders` on chains and π systems, `VALENCY_EXCEEDED` (>4 bond-order sum), `explicitH` mismatch and invalid `explicitH`, non-carbon elements (`UNSUPPORTED_ELEMENT`), charges (`UNSUPPORTED_CHARGE`), cyclic triple bonds (`UNSUPPORTED_RING_TRIPLE_BOND`), strained cumulated 3-ring π systems (`UNSUPPORTED_SMALL_RING_UNSATURATION`), disconnected fragments as warnings (`valid: true`, `connected: false`, `isComplete: false`), non-mutating `canAddBond` / `canSetBondOrder` pre-checks.
- **Formula, mass, unsaturation:** Hill ordering and omission of subscript 1, known hydrocarbons (methane through dienes, branched C4, cyclopropane, cyclohexane, cyclohexene, ethyne), constitutional isomers sharing formula and mass while failing isomorphism, half-up 2-dp rounding (`40.065` → `"40.07"`, propane `"44.10"`), nominal mass, saturation categories, DoU cross-check between `C − H/2 + 1` and `rings + doubles + 2×triples`, explicit `empty`/`mixture`/`invalid` scopes.
- **Editor & interaction rules:** bounded undo/redo with branch truncation, clear undo/redo, transient drag commits one history entry and cancels cleanly, auto-arrange changes only positions and is deterministic, display-mode switches are view-only (graph/positions/history untouched), tool activation behaviour, Esc cascade, `loadMolecule` validation gate, keyboard shortcut mapping that shields form inputs and `Ctrl`/`Alt` browser shortcuts, geometric hit-testing.
- **Layout & drawing geometry regression tests:**
  - Zero `countBondCrossings` for all 10 examples, rings of size 3, 4, 5, 6, 7, 8, 10, 12, fused decalin (6+6), bridged norbornane skeleton, bicyclo[2.2.2]octane skeleton, prismane prism graph, and spiro 4+4 bicyclic.
  - Exact 96-unit bond lengths on standard chains/rings, cyclohexane vertices on exact radius-96 circle, determinism across runs, and zero mutation of input graphs.
  - C–H drawn line length check (37 units), H labels >50 units from non-parent carbons and >45 units apart on all examples, H angles avoiding heavy-atom bond directions.
  - `buildSceneModel` draws explicit H in structural mode, omits them in skeletal mode, and never mutates the graph.
- **Storage & navigation:** corrupt/empty/null storage fallback, preference round-trip, molecular graphs never persisted, `SecurityError` / `QuotaExceededError` handling, clearing only the app key, hash parsing.
- **Integration & fuzzing:** full `build → validate → formula → mass → scene views → undo/redo → isomorphism` pipeline; **6 deterministic PRNG seeds × 120 random steps = 720 random editor actions** across 14 operation types (add, bonded add with random order, connect, set order, delete bond/atom, move, auto-arrange, undo, redo, display-mode toggle, cycle order, select+Esc, set new-bond order), with graph structure, valency validity, formula/mass consistency, JSON-round-trip isomorphism on permuted IDs, and deep-frozen scene-model invariants asserted after **every** step; roadmap metadata honesty checks; static integrity check that every local `href`/`src`/icon in `index.html` and `manifest.json` and every relative `import` in `js/` and `tests/` resolves to a real file on disk.

### Real browser verification — Chromium (CDP automation), 24/24 checks passing

Performed in headless **Chrome for Testing 159.0.8154.6** (Playwright Chromium build `1255` on Linux, driven over the Chrome DevTools Protocol via a zero-dependency Node WebSocket script kept outside the site files, `/tmp/opencode/verify-browser.mjs`). The site was served over HTTP from a **subpath** `http://127.0.0.1:8124/carbony-lab/` to simulate a GitHub Pages project repository.

Checks performed with trusted input events (`Input.dispatchMouseEvent`, `Input.dispatchTouchEvent`) and DOM assertions:

1. App boots over HTTP at subpath `/carbony-lab/` with all ES modules loaded, starter propane `C₃H₈` drawn (3 C nodes, 8 H labels).
2. Structural ↔ skeletal radio toggle changes rendered H count (`8 ↔ 0`) while graph JSON stays byte-identical.
3. Trusted mouse clicks in Add-carbon mode build a 3-carbon propane chain.
4. DOM Clear / Undo / Redo buttons round-trip correctly.
5. Bond-order tool clicks cycle bond `1 → 2 → 3 → 1`, updating formula (`C₃H₈ → C₃H₆ → C₃H₄ → C₃H₈`) and multi-line SVG strokes.
6. Real mouse double-click cycles ethene order `2 → 3` (`C₂H₂`) exactly once, and a later programmatic `dblclick` event cycles `3 → 1` (`C₂H₆`) once (regression check for double-cycling and stale guards).
7. Connect-mode drag creating a triple bond that would make pentavalent carbon is rejected with error text, zero graph change, and zero new undo entries; switching new-bond order to 1 then succeeds.
8. Drag-connecting two carbons of a propane chain closes a cyclopropane ring (`rings = 1`, `DoU = 1`, `C₃H₆`).
9. Dragging an atom moves only its visual position (graph unchanged) and one `Ctrl+Z` reverts it as a single history step.
10. Disconnected build shows amber `⚠` warning, mixture scope badge, and per-fragment formulas (not a red valency error).
11. Auto-arrange rearranges positions while keeping formula `C₄H₁₀` unchanged.
12. Keyboard shortcuts (`1/2/3`, `Delete`, `Ctrl+Z`, `V/C/B/O/E`, `Esc`) work and are ignored while a `<select>` is focused.
13. Theme toggle cycles `light → dark → system`, persists in localStorage across reload, and never stores molecules.
14. Hash navigation across all 6 sections updates `aria-current`, switches panels, persists `lastSection` on refresh, and shows M1 `Implemented` vs M2–M8 `Planned` on Home.
15. `404.html` renders and resolves its return link relative to the subpath (`…/carbony-lab/index.html#laboratory`).
16. Learn concept card button loads a real molecule (ethyne `C₂H₂`) into the Laboratory.
17. Computed-style contrast audit (with CSS transitions disabled so resting colours are measured) in both light and dark themes: body text, lead text, formula, mass, field notes, all three validation pills, canvas hint, active/inactive tool buttons, primary/default/danger buttons all ≥ 4.5:1 (min light 5.68:1, min dark 7.60:1); bond strokes ≥ 3.0:1 (12.49:1 light, 13.41:1 dark).
18. Desktop 1440×900 3-column geometry: left tools, centre canvas, and right inspector sit side by side without overlap; C–C bonds render ~129 px on screen, C–H bonds ~66 px, labels legible.
19. Skeletal-mode vertex/selection styling inspected via computed CSS rules.
20. Four desktop screenshots rendered and saved (structural light, skeletal dark, Home, Learn) during verification. *(Note: layout geometry and computed styles were verified programmatically — bounding boxes, line intersections, clearances, and computed CSS values.)*
21. Mobile 390×844 viewport: `Tools` / `Canvas` / `Properties` panel switcher toggles cleanly.
22. CDP touch taps add carbon and activate tools on mobile; zero horizontal overflow (`scrollWidth = 390`); touch switcher height 44 px.
23. Two-finger touch pinch-to-zoom changes SVG `viewBox` without changing atom positions or graph.
24. Across the entire session: **0 uncaught exceptions, 0 console errors, 0 HTTP 4xx/5xx responses (including favicon), and 0 external network requests.**

---

## 9. Known Limitations and Non-Goals

1. **Valency check ≠ complete chemical validity or stability (§5):**
   - Passing validation means the structure obeys neutral carbon bond-order valence (`Σorders ≤ 4`) plus the documented M1 restrictions (no cyclic triple bonds, no cumulated 3-ring bond-order sum > 4, carbon-only, neutral).
   - It does **not** model ring strain beyond those two specific rules (e.g. bicyclo[1.1.0]butane or trans-cycloalkenes are valence-legal and not specially simulated), quantum-chemical stability, aromaticity/Hückel rules, hyperconjugation, resonance, or reactivity. This limitation is stated inside the app as well.
2. **No stereochemistry:** wedges/dashes, E/Z double-bond geometry, and chiral centres are not represented (`order` 1/2/3 connectivity only). Graph isomorphism is constitutional (connectivity-only).
3. **No heteroatoms or formal charges in M1:** O, N, S, halogens, and charged species (carbocations, carbanions, oxocarbenium, etc.) are rejected by validation and absent from the editor palette. Functional-group identification (§6 item 10) is **Planned** for Milestone 4 — since only C and H exist in M1 graphs, the only functional-group-like feature distinguishable today is C=C/C≡C unsaturation, which is reported via unsaturation status rather than a fake functional-group registry.
4. **No condensed formula or structural-string input:** two visual modes are provided (displayed structural formula and skeletal formula). Condensed text formulas (`CH3CH2CH3`) are not an input method in M1.
5. **Complex bridged/polycyclic 2D geometry:**
   - For very compact bridged cages (e.g. bicyclo[2.2.2]octane or prismane projections), auto-layout prioritises **zero bond crossings** over uniform edge lengths, so some C–C bonds are shorter or longer than 96 units (typically 62–125 units) and H–H label spacing is tighter than on simple chains (still non-overlapping, with H labels nudged to clear neighbours).
   - Non-planar molecular graphs (for example a hypothetical K₃,₃ connectivity graph with all carbons trivalent) mathematically **cannot** be drawn in 2D with zero crossings; auto-layout minimises crossings but cannot eliminate topological non-planarity. Very dense hand-built cages (>~1.4 bonds per carbon) occasionally retain 1–2 crossings after deterministic untangling.
   - Layout uses 2D straight segments; double/triple bond inner strokes are offset parallel lines for legibility, so visual centre-to-centre distances refer to atom centres.
6. **Molecular graphs are intentionally not saved on reload (§17):** refreshing the page restores preferences and the starter propane molecule, not your last unsaved drawing (use Undo before leaving, or rebuild from an example). Project save/load files (e.g. JSON export/import) are not part of M1 scope.
7. **Later milestones are honestly not implemented:** IUPAC naming (M2–M4), name-to-structure parsing (M5), practice quizzes and progress scoring (M6), isomerism/reaction modules (M7), and service-worker offline caching (M8) are labelled `Planned` or `Unsupported` in the UI and are not simulated by mock results.
8. **Browser support target:** modern evergreen browsers with native ES modules, Pointer Events, CSS custom properties, and SVG DOM. Real-browser verification was performed on headless Chrome for Testing 159.0.8154.6 on Linux; Firefox, Safari, and mobile-device browser matrix testing belong to Milestone 8 and have **not** been performed here. Legacy Internet Explorer is unsupported.
