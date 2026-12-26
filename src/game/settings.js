// Launch settings, from the URL, the setup screen and the device.

const CHEATS_KEY = "vcsky.cheats";
const params = new URLSearchParams(window.location.search);
// ?configurable=1 shows extra options before playing.
const configurable = params.get("configurable") === "1";

function savedCheats() {
  try {
    return localStorage.getItem(CHEATS_KEY) === "1";
  } catch {
    return false;
  }
}

function detectTouch() {
  // iPads report a Mac user agent by default; no Mac has a touch screen.
  const isIPad = /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
  const isMobile = isIPad || /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  return isMobile && window.matchMedia("(pointer: coarse)").matches;
}

export const settings = {
  // The setup switch is remembered; ?cheats=1 still turns cheats on regardless.
  cheats: params.get("cheats") === "1" || configurable || savedCheats(),
  maxFps: parseInt(params.get("max_fps")) || 0,
  isTouch: detectTouch(),
};

export function initSettings() {
  const cheatsSwitch = document.getElementById("enable-cheats");
  cheatsSwitch.checked = settings.cheats;
  cheatsSwitch.addEventListener("change", () => {
    settings.cheats = cheatsSwitch.checked;
    try {
      localStorage.setItem(CHEATS_KEY, settings.cheats ? "1" : "0");
    } catch {
      // not remembered
    }
  });

  if (!configurable) return;
  document.getElementById("config-panel").style.display = "block";

  const cheats = document.getElementById("config-cheats");
  cheats.checked = settings.cheats;
  cheats.addEventListener("change", () => {
    settings.cheats = cheats.checked;
  });

  const maxFps = document.getElementById("config-max-fps");
  maxFps.value = settings.maxFps;
  maxFps.addEventListener("input", () => {
    settings.maxFps = parseInt(maxFps.value) || 0;
  });
}
