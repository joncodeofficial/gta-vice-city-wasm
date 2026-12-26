// The Saves and Skins panels: status line, lock and drop zones.
//
// Everything here runs before the engine starts. Once the game is running,
// its own IDBFS sync would overwrite changes made behind its back, so
// skins.js prepareLaunch() locks the panels.

import { t } from "../i18n/index.js";

let launched = false;

export function el(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === "onclick") node.addEventListener("click", v);
    else if (k === "className") node.className = v;
    else node.setAttribute(k, v);
  }
  node.append(...children);
  return node;
}

// Each panel (saves, skins) has its own status line; a UI action that
// fails reports in the panel it belongs to.
export function createPanel(statusId) {
  function setStatus(message, state = "info") {
    const status = document.getElementById(statusId);
    if (!status) return;
    status.textContent = message;
    status.dataset.state = state;
    status.hidden = !message;
  }

  // Wraps a UI action: refuses once the game is running and reports
  // errors in the status line instead of throwing.
  const run =
    (fn) =>
    async (...args) => {
      if (launched) {
        setStatus(t("userdata.locked"), "error");
        return;
      }
      try {
        await fn(...args);
      } catch (err) {
        console.error("[userdata]", err);
        setStatus(
          t("errors.generic", { message: err && err.message ? err.message : err }),
          "error",
        );
      }
    };

  function bindDropZone(zone, handler) {
    zone.addEventListener("dragover", (e) => {
      e.preventDefault();
      zone.dataset.dragging = "1";
    });
    zone.addEventListener("dragleave", () => delete zone.dataset.dragging);
    zone.addEventListener("drop", (e) => {
      e.preventDefault();
      delete zone.dataset.dragging;
      run(handler)([...e.dataTransfer.files]);
    });
  }

  // Status lines are plain text in the language they were written in;
  // hide them on a language switch rather than leave a mixed page.
  window.addEventListener("vc:languagechange", () => setStatus(""));

  return { setStatus, run, bindDropZone };
}

export function lockPanels() {
  launched = true;
  document
    .querySelectorAll(".userdata-panel")
    .forEach((panel) => panel.setAttribute("data-locked", "1"));
}
