// The loading screen: progress until the engine starts, and launch errors.

import { t } from "../i18n/index.js";

const screenElement = document.querySelector(".loading-screen");
const statusElement = document.getElementById("status");
const progressElement = document.getElementById("progress");
const spinnerElement = document.getElementById("spinner");

let failed = false;

export function showLoadingScreen() {
  document.querySelector(".loader-container").style.display = "flex";
  screenElement.hidden = false;
}

export function hideLoadingScreen() {
  screenElement.hidden = true;
}

function setProgressHidden(hidden) {
  progressElement.hidden = hidden;
  spinnerElement.hidden = hidden;
}

// Takes the engine's status texts: "Downloading...(1/2)", "Running...", "".
export function setStatus(text) {
  if (failed) return;
  if (!text) {
    setProgressHidden(true);
    return;
  }
  // The engine's own messages are not translated.
  statusElement.textContent = t("setup.preparing");

  const match = text.match(/\((\d+\.?\d*)\/(\d+)\)/);
  if (!match) return;
  const [current, total] = match.slice(1).map(Number);
  const percent = ((current / total) * 100).toFixed(0);
  if (text.startsWith("Downloading")) {
    statusElement.textContent = t("loader.downloadingPercent", { percent });
  }
  progressElement.value = current;
  progressElement.max = total;
  spinnerElement.querySelector(".progress-bar-fill").style.width = `${percent}%`;
  setProgressHidden(false);
}

// Puts an error on the loading screen, over the game if it is already showing.
export function showLaunchError(message) {
  failed = true;
  window.onbeforeunload = null;
  statusElement.textContent = message;
  setProgressHidden(true);
  showLoadingScreen();
}

export function failLaunch(error) {
  console.error("[launch]", error);
  showLaunchError(t("errors.generic", { message: error?.message || error }));
}
