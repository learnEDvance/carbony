/**
 * Safe localStorage persistence for user preferences only.
 *
 * Per §17: theme, user preferences, and last visited module are persisted.
 * Molecular structures are NOT permanently stored.
 * Falls back gracefully to defaults/in-memory values if localStorage is blocked,
 * unavailable, full, or contains corrupt JSON.
 */

export const STORAGE_KEY = "carbony.preferences.v1";

export const SECTION_IDS = Object.freeze([
  "home",
  "laboratory",
  "learn",
  "practice",
  "progress",
  "settings",
]);

export const DEFAULT_PREFERENCES = Object.freeze({
  theme: "system",
  displayMode: "structural",
  showAtomIds: true,
  lastSection: "laboratory",
});

const THEMES = Object.freeze(["light", "dark", "system"]);
const DISPLAY_MODES = Object.freeze(["structural", "skeletal"]);

export function getDefaultStorage() {
  try {
    // Access window.localStorage only in browser contexts (avoids touching Node's
    // experimental localStorage getter and catches SecurityError when blocked).
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Accessing window.localStorage itself can throw SecurityError.
  }
  return null;
}

export function sanitizePreferences(raw) {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  return {
    theme: THEMES.includes(source.theme) ? source.theme : DEFAULT_PREFERENCES.theme,
    displayMode: DISPLAY_MODES.includes(source.displayMode)
      ? source.displayMode
      : DEFAULT_PREFERENCES.displayMode,
    showAtomIds:
      typeof source.showAtomIds === "boolean"
        ? source.showAtomIds
        : DEFAULT_PREFERENCES.showAtomIds,
    lastSection: SECTION_IDS.includes(source.lastSection)
      ? source.lastSection
      : DEFAULT_PREFERENCES.lastSection,
  };
}

export function loadPreferences(storage = getDefaultStorage()) {
  if (!storage || typeof storage.getItem !== "function") {
    return { ...DEFAULT_PREFERENCES };
  }
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(raw);
    return sanitizePreferences(parsed);
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePreferences(preferences, storage = getDefaultStorage()) {
  const clean = sanitizePreferences(preferences);
  if (!storage || typeof storage.setItem !== "function") {
    return { ok: false, preferences: clean, error: "Browser storage is unavailable; changes apply for this session only." };
  }
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(clean));
    return { ok: true, preferences: clean, error: null };
  } catch (error) {
    return {
      ok: false,
      preferences: clean,
      error: `Could not save preferences (${error?.name ?? "storage error"}). Changes apply for this session only.`,
    };
  }
}

export function updatePreferences(patch, storage = getDefaultStorage()) {
  const next = { ...loadPreferences(storage), ...(patch ?? {}) };
  return savePreferences(next, storage);
}

export function clearPreferences(storage = getDefaultStorage()) {
  if (!storage || typeof storage.removeItem !== "function") return false;
  try {
    storage.removeItem(STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
