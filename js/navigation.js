/**
 * Hash-based navigation — no server routes, safe for GitHub Pages subdirectories
 * and page refreshes (e.g. https://user.github.io/repo/#laboratory).
 */

import { SECTION_IDS } from "./storage.js";

const SECTION_TITLES = {
  home: "Home",
  laboratory: "Molecular Laboratory",
  learn: "Learn",
  practice: "Practice",
  progress: "Progress",
  settings: "Settings",
};

export function parseSectionHash(hash) {
  if (typeof hash !== "string") return null;
  const cleaned = hash.replace(/^#\/?/, "").split("?")[0].trim().toLowerCase();
  return SECTION_IDS.includes(cleaned) ? cleaned : null;
}

export function initNavigation({ onSectionChange, initialSection = "laboratory" } = {}) {
  const navLinks = [...document.querySelectorAll("[data-nav-section]")];
  const panels = [...document.querySelectorAll("[data-section-panel]")];

  let current = null;

  function applySection(section, { updateHash = false } = {}) {
    const target = SECTION_IDS.includes(section) ? section : "laboratory";
    current = target;

    for (const link of navLinks) {
      const active = link.dataset.navSection === target;
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }

    for (const panel of panels) {
      const show = panel.dataset.sectionPanel === target;
      panel.hidden = !show;
    }

    document.title = `${SECTION_TITLES[target]} · Carbony Organic Lab`;
    document.documentElement.dataset.activeSection = target;

    if (updateHash) {
      const nextHash = `#${target}`;
      if (window.location.hash !== nextHash) {
        try {
          window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}${nextHash}`);
        } catch {
          window.location.hash = target;
        }
      }
    }

    onSectionChange?.(target);
  }

  function syncFromLocation() {
    const fromHash = parseSectionHash(window.location.hash);
    const target = fromHash ?? (SECTION_IDS.includes(initialSection) ? initialSection : "laboratory");
    applySection(target, { updateHash: !fromHash });
  }

  window.addEventListener("hashchange", syncFromLocation);
  syncFromLocation();

  return {
    get currentSection() {
      return current;
    },
    navigateTo(section) {
      const target = SECTION_IDS.includes(section) ? section : "laboratory";
      if (parseSectionHash(window.location.hash) === target) {
        applySection(target, { updateHash: true });
      } else {
        window.location.hash = target;
      }
    },
    destroy() {
      window.removeEventListener("hashchange", syncFromLocation);
    },
  };
}
