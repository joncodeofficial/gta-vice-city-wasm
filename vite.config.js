import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { defineConfig } from "vite";

// Writes the list of built files into sw.js, which stores them to run offline.
function offlineFiles() {
  let outDir;
  return {
    name: "offline-files",
    apply: "build",
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
    },
    closeBundle() {
      const files = readdirSync(outDir, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => join(entry.parentPath, entry.name).slice(outDir.length + 1).replaceAll("\\", "/"))
        // revc/ is only needed to import the game.
        .filter((path) => path !== "sw.js" && !path.startsWith("revc/") && !/(^|\/)\./.test(path))
        .sort();
      const hash = (path) =>
        createHash("sha256").update(readFileSync(join(outDir, path))).digest("hex").slice(0, 12);
      const list = Object.fromEntries(files.map((path) => [path, hash(path)]));

      const swPath = join(outDir, "sw.js");
      const sw = readFileSync(swPath, "utf8");
      const placeholder = "const APP_FILES = {};";
      if (!sw.includes(placeholder)) this.error("sw.js has no APP_FILES placeholder");
      writeFileSync(swPath, sw.replace(placeholder, `const APP_FILES = ${JSON.stringify(list, null, 4)};`));
    },
  };
}

export default defineConfig({
  base: "/gta-vice-city-wasm/",
  plugins: [offlineFiles()],
  server: {
    headers: {
      "Cross-Origin-Opener-Policy": "same-origin",
      "Cross-Origin-Embedder-Policy": "require-corp",
    },
  },
});
