import test from "node:test";
import assert from "node:assert/strict";

import {
  STORAGE_KEY,
  DEFAULT_PREFERENCES,
  sanitizePreferences,
  loadPreferences,
  savePreferences,
  updatePreferences,
  clearPreferences,
} from "../js/storage.js";
import { parseSectionHash } from "../js/navigation.js";

function createMemoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(String(key), String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
    _dump() {
      return Object.fromEntries(data);
    },
  };
}

test("preferences load defaults from empty, null, or corrupt storage without throwing", () => {
  assert.deepEqual(loadPreferences(createMemoryStorage()), { ...DEFAULT_PREFERENCES });
  assert.deepEqual(loadPreferences(null), { ...DEFAULT_PREFERENCES });
  assert.deepEqual(loadPreferences(undefined), loadPreferences(createMemoryStorage()));

  const corrupt = createMemoryStorage({ [STORAGE_KEY]: "{not valid json" });
  assert.deepEqual(loadPreferences(corrupt), { ...DEFAULT_PREFERENCES });

  for (const raw of ["null", "[1,2,3]", "42", '"string"']) {
    const weird = createMemoryStorage({ [STORAGE_KEY]: raw });
    assert.deepEqual(loadPreferences(weird), { ...DEFAULT_PREFERENCES });
  }

  // Invalid field values are individually defaulted while valid fields survive.
  const partial = createMemoryStorage({
    [STORAGE_KEY]: JSON.stringify({
      theme: "hotpink",
      displayMode: "skeletal",
      showAtomIds: "yes",
      lastSection: "admin",
    }),
  });
  assert.deepEqual(loadPreferences(partial), {
    theme: "system",
    displayMode: "skeletal",
    showAtomIds: true,
    lastSection: "laboratory",
  });
});

test("preferences round-trip saves theme, display mode, atom IDs, and last visited section", () => {
  const storage = createMemoryStorage();
  const result = savePreferences(
    { theme: "dark", displayMode: "skeletal", showAtomIds: false, lastSection: "learn" },
    storage
  );
  assert.equal(result.ok, true);
  assert.equal(result.error, null);

  const loaded = loadPreferences(storage);
  assert.deepEqual(loaded, {
    theme: "dark",
    displayMode: "skeletal",
    showAtomIds: false,
    lastSection: "learn",
  });

  const updated = updatePreferences({ theme: "light" }, storage);
  assert.equal(updated.ok, true);
  assert.equal(loadPreferences(storage).theme, "light");
  assert.equal(loadPreferences(storage).displayMode, "skeletal", "unrelated preferences preserved");
});

test("molecular structures are NEVER written to persisted preferences (§17)", () => {
  const storage = createMemoryStorage();
  const molecule = {
    atoms: [{ id: 1, element: "C" }, { id: 2, element: "C" }],
    bonds: [{ id: 1, from: 1, to: 2, order: 1 }],
  };
  savePreferences(
    {
      theme: "dark",
      displayMode: "structural",
      showAtomIds: true,
      lastSection: "laboratory",
      molecule, // attempt to sneak graph data into preferences
      positions: { 1: { x: 0, y: 0 } },
      history: [{ molecule }],
    },
    storage
  );

  const raw = storage.getItem(STORAGE_KEY);
  const parsed = JSON.parse(raw);
  assert.deepEqual(Object.keys(parsed).sort(), ["displayMode", "lastSection", "showAtomIds", "theme"]);
  assert.equal(raw.includes("atoms"), false);
  assert.equal(raw.includes("bonds"), false);

  const sanitized = sanitizePreferences({ theme: "dark", molecule });
  assert.equal("molecule" in sanitized, false);
});

test("storage failures (SecurityError, QuotaExceededError, throwing getters) degrade gracefully", () => {
  const throwingGet = {
    getItem() {
      throw new DOMException("Blocked", "SecurityError");
    },
    setItem() {
      throw new DOMException("Blocked", "SecurityError");
    },
    removeItem() {
      throw new DOMException("Blocked", "SecurityError");
    },
  };
  assert.deepEqual(loadPreferences(throwingGet), { ...DEFAULT_PREFERENCES });

  const saveResult = savePreferences({ theme: "dark" }, throwingGet);
  assert.equal(saveResult.ok, false);
  assert.equal(typeof saveResult.error, "string");
  assert.equal(saveResult.preferences.theme, "dark", "session value still returned to caller");
  assert.equal(clearPreferences(throwingGet), false);

  const quotaStorage = {
    getItem: () => null,
    setItem() {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    },
    removeItem() {},
  };
  const quotaResult = savePreferences({ theme: "dark" }, quotaStorage);
  assert.equal(quotaResult.ok, false);
  assert.match(quotaResult.error, /session only/i);

  assert.equal(clearPreferences(null), false);
  assert.equal(savePreferences({ theme: "dark" }, null).ok, false);
});

test("clearPreferences removes only the application key", () => {
  const storage = createMemoryStorage({
    [STORAGE_KEY]: JSON.stringify({ theme: "dark" }),
    unrelated: "keep-me",
  });
  assert.equal(clearPreferences(storage), true);
  assert.equal(storage.getItem(STORAGE_KEY), null);
  assert.equal(storage.getItem("unrelated"), "keep-me");
});

test("parseSectionHash resolves valid hash routes and rejects unknown routes", () => {
  assert.equal(parseSectionHash("#laboratory"), "laboratory");
  assert.equal(parseSectionHash("#/learn"), "learn");
  assert.equal(parseSectionHash("#Settings"), "settings");
  assert.equal(parseSectionHash("#progress?foo=1"), "progress");
  assert.equal(parseSectionHash("#does-not-exist"), null);
  assert.equal(parseSectionHash(""), null);
  assert.equal(parseSectionHash(null), null);
});
