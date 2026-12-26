// The setup screen: import the game, report progress, enable Start.

import { setRawText, setText, t } from "../i18n/index.js";
import { bindGameDrop, canPickFolders, readPickedFolder } from "./folder-input.js";
import { clearGameFiles, waitForGameReady } from "./game-files.js";
import { registerServiceWorker } from "./service-worker.js";

export async function initSetupFlow() {
  const overlay = document.getElementById("setup-overlay");
  const zipInput = document.getElementById("game-zip-input");
  const folderInput = document.getElementById("game-folder-input");
  const dropZone = document.getElementById("game-drop");
  const folderBtn = document.getElementById("game-folder-btn");
  const zipBtn = document.getElementById("game-zip-btn");
  const progress = document.getElementById("setup-progress");
  const progressBar = document.getElementById("setup-progress-bar");
  const progressLabel = document.getElementById("setup-progress-label");
  const progressPercent = document.getElementById("setup-progress-percent");
  const errorBox = document.getElementById("setup-error");
  const storageStatus = document.getElementById("storage-status");
  const selectedFileName = document.getElementById("selected-file-name");
  const clickToPlayButton = document.getElementById("click-to-play-button");
  const resetFilesBtn = document.getElementById("reset-files-btn");

  if (
    !overlay ||
    !zipInput ||
    !folderInput ||
    !dropZone ||
    !folderBtn ||
    !zipBtn ||
    !progress ||
    !progressBar ||
    !progressLabel ||
    !progressPercent ||
    !errorBox ||
    !storageStatus ||
    !selectedFileName ||
    !clickToPlayButton
  ) {
    return;
  }

  const showError = (key, options) => {
    errorBox.style.display = "block";
    setText(errorBox, key, options);
  };

  const setStorageStatus = (key, state) => {
    setText(storageStatus, key);
    storageStatus.dataset.state = state;
  };

  const setPlayAvailability = (enabled) => {
    clickToPlayButton.disabled = !enabled;
    clickToPlayButton.classList.toggle("disabled", !enabled);
  };

  if (resetFilesBtn) {
    resetFilesBtn.addEventListener("click", async () => {
      if (!confirm(t("setup.resetFilesConfirm"))) {
        return;
      }
      resetFilesBtn.disabled = true;
      setText(resetFilesBtn, "setup.resetting");
      await clearGameFiles();
      setStorageStatus("status.missing", "missing");
      setPlayAvailability(false);
      progress.style.display = "none";
      errorBox.style.display = "none";
      setText(selectedFileName, "setup.drop");
      zipInput.value = "";
      folderInput.value = "";
      resetFilesBtn.disabled = false;
      setText(resetFilesBtn, "setup.resetFiles");
    });
  }

  // No reset or second import while the worker writes.
  let importing = false;
  const setImporting = (value) => {
    importing = value;
    zipInput.disabled = value;
    folderInput.disabled = value;
    folderBtn.disabled = value;
    zipBtn.disabled = value;
    dropZone.classList.toggle("disabled", value);
    if (resetFilesBtn) resetFilesBtn.disabled = value;
  };

  const ERROR_KEYS = {
    notGameFolder: "errors.notGameFolder",
    discImage: "errors.discImage",
    missingFiles: "errors.missingFiles",
    zip: "errors.zip",
    storage: "errors.storage",
  };

  // A worker the browser kills (memory, a frozen tab…) just goes quiet. If
  // it says nothing for this long, a new one resumes where it got to.
  const STALL_MS = 60_000;
  const MAX_RESUMES = 3;

  const runImport = (input, attempt = 0) => {
    if (attempt === 0) {
      errorBox.style.display = "none";
      setImporting(true);
      progress.style.display = "block";
      setText(progressLabel, "progress.checking");
      progressPercent.textContent = "0%";
      progressBar.style.width = "0%";
      setPlayAvailability(false);
      setStorageStatus("status.missing", "missing");
    } else {
      setText(progressLabel, "progress.resuming");
    }

    const worker = new Worker(new URL("../convert/worker.js", import.meta.url), { type: "module" });
    let stallTimer;
    const finish = () => {
      clearTimeout(stallTimer);
      setImporting(false);
      worker.terminate();
    };
    const resume = (reason) => {
      clearTimeout(stallTimer);
      worker.terminate();
      console.warn(`[import] ${reason}, attempt ${attempt + 1}`);
      if (attempt < MAX_RESUMES) {
        runImport(input, attempt + 1);
        return;
      }
      progress.style.display = "none";
      showError("errors.stalled");
      setImporting(false);
    };
    const watch = () => {
      clearTimeout(stallTimer);
      stallTimer = setTimeout(() => resume("worker stopped responding"), STALL_MS);
    };
    watch();
    worker.onerror = (error) => {
      error.preventDefault?.();
      resume(`worker crashed: ${error.message}`);
    };
    worker.onmessage = async (event) => {
      const message = event.data;
      watch();

      if (message.type === "progress") {
        if (message.phase === "converting") {
          const pct = Math.floor((message.done / message.total) * 100);
          progressBar.style.width = `${pct}%`;
          progressPercent.textContent = `${pct}%`;
          setText(progressLabel, "progress.converting", {
            done: message.done,
            total: message.total,
          });
        } else if (message.phase === "unpacking") {
          setText(progressLabel, "progress.unpacking", { file: message.file });
        } else {
          setText(progressLabel, "progress.checking");
        }
        return;
      }

      if (message.type === "warning") {
        console.warn("[import] files differ from the known release:", message.files);
        showError("errors.mismatch", { count: message.files.length });
        return;
      }

      if (message.type === "done") {
        clearTimeout(stallTimer);
        progressBar.style.width = "100%";
        progressPercent.textContent = "100%";
        setText(progressLabel, "progress.verifying");
        const { ready: isReady, reason } = await waitForGameReady();
        setStorageStatus(
          isReady ? "status.ready" : "status.missing",
          isReady ? "ready" : "missing",
        );
        setPlayAvailability(isReady);
        if (isReady) setText(progressLabel, "progress.complete");
        else setText(progressLabel, "progress.verifyFailed", { reason });
        finish();
        return;
      }

      if (message.type === "error") {
        if (message.message) console.error("[import]", message.code, message.message);
        progress.style.display = "none";
        showError(ERROR_KEYS[message.code] || "errors.generic", {
          message: message.message,
          files: (message.files || []).join(", "),
        });
        finish();
      }
    };
    worker.postMessage(input);
  };

  setPlayAvailability(false);

  if (
    !("serviceWorker" in navigator) ||
    !("storage" in navigator && navigator.storage.getDirectory)
  ) {
    setStorageStatus("status.unsupported", "error");
    showError("errors.apis");
    return;
  }

  try {
    if (!(await registerServiceWorker())) return;
  } catch (error) {
    setStorageStatus("status.loadFailed", "error");
    showError("errors.serviceWorker", { message: error.message });
    return;
  }

  const startZip = (file) => {
    setRawText(selectedFileName, file.name);
    if (/\.iso$/i.test(file.name)) {
      showError("errors.discImage");
      return;
    }
    if (!/\.zip$/i.test(file.name)) {
      showError("errors.notZip");
      return;
    }
    runImport({ kind: "zip", file });
  };

  const startFolder = (name, entries) => {
    setRawText(selectedFileName, name);
    runImport({ kind: "folder", entries });
  };

  zipInput.addEventListener("change", () => {
    const file = zipInput.files[0];
    if (file) startZip(file);
  });

  folderInput.addEventListener("change", () => {
    const files = [...folderInput.files];
    if (!files.length) return;
    const entries = files.map((file) => ({ path: file.webkitRelativePath, file }));
    startFolder(entries[0].path.split("/")[0], entries);
  });

  // Chrome and Edge get the native folder picker (no "upload files?" prompt).
  const pickFolder = async () => {
    if (!window.showDirectoryPicker) return folderInput.click();
    try {
      const dir = await window.showDirectoryPicker({ mode: "read" });
      startFolder(dir.name, await readPickedFolder(dir));
    } catch (err) {
      if (err.name !== "AbortError") showError("errors.generic", { message: err.message });
    }
  };
  folderBtn.addEventListener("click", pickFolder);
  zipBtn.addEventListener("click", () => zipInput.click());
  folderBtn.hidden = !canPickFolders();

  bindGameDrop(dropZone, {
    isBusy: () => importing,
    onFile: startZip,
    onFolder: startFolder,
    onError: (err) => showError("errors.generic", { message: err.message }),
  });

  const { ready, reason } = await waitForGameReady(2, 150);
  console.log("[setup] game ready in OPFS:", ready, reason || "");
  if (ready) {
    setStorageStatus("status.ready", "ready");
    setPlayAvailability(true);
    progress.style.display = "none";
    return;
  }

  setStorageStatus("status.missing", "missing");

  console.log("[setup] waiting for file selection");
}
