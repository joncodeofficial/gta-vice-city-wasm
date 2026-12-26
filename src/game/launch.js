// Starts the engine (public/engine/) with the imported game files.

import { PACKAGE_DATA, PACKAGE_INDEX } from "../convert/layout.js";
import { t } from "../i18n/index.js";
import { controller } from "../input/controller.js";
import { GamepadEmulator } from "../input/gamepad-emulator.js";
import { connectTouchControls } from "../input/touch-controls.js";
import { installIntoFS, prepareLaunch } from "../userdata/skins.js";
import {
  failLaunch,
  hideLoadingScreen,
  setStatus,
  showLaunchError,
  showLoadingScreen,
} from "./loading-screen.js";
import { defaultIni, saveIni, savedIni } from "./revc-ini.js";
import { initSettings, settings } from "./settings.js";

const ENGINE = `${import.meta.env.BASE_URL}engine/`;
const INI_PATH = "/vc-assets/local/revc.ini";

// True once the engine's main() has returned to the browser.
let gameRunning = false;

async function resumeAudioContexts() {
  const contexts = [window.Module?.SDL2?.audioContext, window.AL?.currentCtx?.audioCtx];
  for (const context of contexts) {
    if (context?.state !== "suspended") continue;
    try {
      await context.resume();
    } catch (error) {
      console.warn("Audio resume failed:", error);
    }
  }
}

async function fetchOk(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${response.status} ${response.url}`);
  return response;
}

// The package index (written by the importer) and its data.
async function loadData() {
  const index = await (await fetchOk(`/${PACKAGE_INDEX}`, { cache: "no-store" })).json();
  const response = await fetchOk(`/${PACKAGE_DATA}`, { cache: "no-store" });

  const chunks = [];
  let received = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    setStatus(`Downloading...(${received}/${index.remote_package_size})`);
  }
  const data = new Uint8Array(received);
  let position = 0;
  for (const chunk of chunks) {
    data.set(chunk, position);
    position += chunk.length;
  }
  return { index, data };
}

function gameIni() {
  const saved = savedIni();
  if (saved) return saved;
  // Only a fresh ini gets the pad-friendly control method; a saved one keeps the player's choice.
  return controller.connected ? defaultIni.replace(/^Method=\d+$/m, "Method=1") : defaultIni;
}

function gameCanvas() {
  const canvas = document.getElementById("canvas");
  canvas.addEventListener("webglcontextlost", (event) => {
    showLaunchError(t("loader.webglLost"));
    event.preventDefault();
  });
  canvas.addEventListener("pointerdown", resumeAudioContexts);
  return canvas;
}

async function instantiateWasm(imports, receiveInstance) {
  let result;
  try {
    const response = await fetchOk(`${ENGINE}vc-sky-en-v6.wasm`);
    result = await WebAssembly.instantiate(await response.arrayBuffer(), imports);
  } catch (error) {
    failLaunch(error);
    return;
  }
  receiveInstance(result.instance, result.module);
}

// The Emscripten Module. mainCalled, syncRevcIni and hotelMission are called
// from public/engine/modules/asm_consts/en.js.
function createModule(data) {
  const ini = gameIni();
  let totalDependencies = 0;
  const Module = {
    mainCalled() {
      hideLoadingScreen();
      try {
        Module.FS.unlink(INI_PATH);
        Module.FS.createDataFile(INI_PATH, 0, ini, ini.length);
      } catch (error) {
        console.error("mainCalled error:", error);
      }
    },
    syncRevcIni() {
      try {
        const contents = Module.FS.lookupPath(INI_PATH)?.node?.contents;
        if (contents) saveIni(new TextDecoder().decode(contents));
      } catch (error) {
        console.error("syncRevcIni error:", error);
      }
    },
    hotelMission() {},
    preRun: [() => installIntoFS(Module.FS)],
    postRun: [
      () => {
        gameRunning = true;
      },
    ],
    onAbort: failLaunch,
    print: (...args) => console.log(args.join(" ")),
    printErr: (...args) => console.error(args.join(" ")),
    getPreloadedPackage: () => data.buffer,
    canvas: gameCanvas(),
    setStatus,
    monitorRunDependencies(left) {
      totalDependencies = Math.max(totalDependencies, left);
      setStatus(`Preparing... (${totalDependencies - left}/${totalDependencies})`);
    },
    instantiateWasm,
    arguments: window.location.search.slice(1).split("&").filter(Boolean).map(decodeURIComponent),
  };
  Module.log = Module.print;
  return Module;
}

// Everything the engine's classic scripts read from the global scope.
function exposeEngineGlobals(index, data) {
  Object.assign(window, {
    Module: createModule(data),
    DATA_PACKAGE: index,
    isTouch: settings.isTouch,
    cheatsEnabled: settings.cheats,
    maxFPS: settings.maxFps,
    // The engine requests /vcsky/ files by absolute URL; keep them same-origin.
    replaceFetch: (url) => url.replace(/^https?:\/\/[^/]+\/vcsky\//, "/vcsky/"),
    onEngineScriptError: (file) => showLaunchError(t("errors.scriptLoad", { file })),
  });
}

function loadEngine() {
  window.onerror = (message) => {
    // Once the game runs, a stray script error must not cover it.
    if (!gameRunning) failLaunch(message);
  };
  window.onbeforeunload = (event) => {
    event.preventDefault();
    return "";
  };

  const script = document.createElement("script");
  script.src = `${ENGINE}index.js`;
  script.addEventListener("load", resumeAudioContexts);
  script.addEventListener("error", () => window.onEngineScriptError("index.js"));
  document.body.appendChild(script);
}

async function launchGame() {
  await controller.connect();
  await resumeAudioContexts();

  if (settings.isTouch && document.documentElement.requestFullscreen) {
    await document.documentElement.requestFullscreen().catch(() => {});
  }
  // Without this the browser may delete the game and saves when space runs
  // low. It can say no; the game works either way.
  navigator.storage.persist?.().catch(() => {});

  document.querySelector(".start-container").style.display = "none";
  showLoadingScreen();

  await prepareLaunch();
  const { index, data } = await loadData();
  exposeEngineGlobals(index, data);
  loadEngine();
  document.body.classList.add("gameIsStarted");

  const emulator = new GamepadEmulator();
  controller.attach(emulator);
  if (settings.isTouch) connectTouchControls(emulator);
}

export function initLauncher() {
  document.body.dataset.isTouch = settings.isTouch ? 1 : 0;
  // The engine asks for pointer lock once it is fullscreen. On touch that freezes
  // every pointer at 0,0, so drags measure zero and the sticks/menu swipes die.
  if (settings.isTouch) Element.prototype.requestPointerLock = () => {};

  initSettings();
  document.getElementById("click-to-play-button").addEventListener("click", () => {
    launchGame().catch(failLaunch);
  });
}
