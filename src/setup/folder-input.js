// Reads the game folder from a drop or the folder picker.

const entryFile = (entry) => new Promise((resolve, reject) => entry.file(resolve, reject));

// [{ path, file }] for every file in a dropped folder.
async function readDroppedFolder(root) {
  const out = [];
  const walk = async (dir, prefix) => {
    const reader = dir.createReader();
    // Batches until an empty one.
    for (;;) {
      const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) break;
      for (const entry of batch) {
        const path = `${prefix}/${entry.name}`;
        if (entry.isDirectory) await walk(entry, path);
        else out.push({ path, file: await entryFile(entry) });
      }
    }
  };
  await walk(root, root.name);
  return out;
}

// [{ path, file }] for every file in a folder picked with showDirectoryPicker.
export async function readPickedFolder(root) {
  const out = [];
  const walk = async (dir, prefix) => {
    for await (const handle of dir.values()) {
      const path = `${prefix}/${handle.name}`;
      if (handle.kind === "directory") await walk(handle, path);
      else out.push({ path, file: await handle.getFile() });
    }
  };
  await walk(root, root.name);
  return out;
}

// Phones can't pick folders; they only get the .zip button.
export const canPickFolders = () => !window.matchMedia("(pointer: coarse)").matches;

// Dropping a folder avoids the browser's "upload files?" prompt.
export function bindGameDrop(zone, { isBusy, onFile, onFolder, onError }) {
  // Keeps a missed drop from opening the file.
  window.addEventListener("dragover", (event) => event.preventDefault());
  window.addEventListener("drop", (event) => event.preventDefault());

  zone.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (!isBusy()) zone.dataset.dragging = "1";
  });
  zone.addEventListener("dragleave", () => delete zone.dataset.dragging);
  zone.addEventListener("drop", async (event) => {
    event.preventDefault();
    delete zone.dataset.dragging;
    if (isBusy()) return;
    // Read entries before any await.
    const entry = [...event.dataTransfer.items]
      .map((item) => item.webkitGetAsEntry?.())
      .find(Boolean);
    if (!entry) return;
    try {
      if (entry.isFile) onFile(await entryFile(entry));
      else onFolder(entry.name, await readDroppedFolder(entry));
    } catch (err) {
      onError(err);
    }
  });
}
