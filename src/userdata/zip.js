// Reads the saves and skins inside a .zip.

import { t } from "../i18n/index.js";
import { formatSize, readFile } from "./files.js";

// Limits that keep a hostile or broken archive from exhausting memory.
const ZIP_MAX_ENTRY = 16 * 1024 * 1024;
const ZIP_MAX_TOTAL = 64 * 1024 * 1024;
const ZIP_MAX_FILES = 64;

// Inflates a raw deflate stream, aborting as soon as the output passes
// `limit`. The size a ZIP declares can lie, so only the real output counts.
async function inflateLimited(raw, limit, label) {
  const reader = new Blob([raw])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"))
    .getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      throw new Error(t("userdata.zip.tooLargeExtracted", { label, size: formatSize(limit) }));
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

// Mod sites usually ship skins and saves zipped. Reads the central
// directory and inflates entries with the browser's DecompressionStream;
// only stored and deflated, unencrypted, non-ZIP64 entries are supported.
// Each extracted file is capped at `limit` bytes.
async function extractZip(file, wanted, limit = ZIP_MAX_ENTRY) {
  const bytes = await readFile(file);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const damaged = () => new Error(t("userdata.zip.damaged", { file: file.name }));
  // Every read below goes through here so a bad offset is a clear error
  // instead of a RangeError.
  const within = (pos, len) => {
    if (pos < 0 || len < 0 || pos + len > bytes.length) throw damaged();
  };

  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error(t("userdata.zip.invalid", { file: file.name }));
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  if (count === 0xffff || p === 0xffffffff)
    throw new Error(t("userdata.zip.zip64", { file: file.name }));

  const decoder = new TextDecoder();
  const files = [];
  let totalSize = 0;
  for (let n = 0; n < count; n++) {
    within(p, 46);
    if (view.getUint32(p, true) !== 0x02014b50) throw damaged();
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const uncompSize = view.getUint32(p + 24, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    within(p + 46, nameLen);
    const path = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;

    const name = path.split("/").pop();
    if (!name || path.startsWith("__MACOSX/") || name.startsWith("._") || !wanted.test(name))
      continue;
    if (flags & 1) throw new Error(t("userdata.zip.encrypted", { path, file: file.name }));
    if (method !== 0 && method !== 8)
      throw new Error(t("userdata.zip.method", { path, file: file.name }));
    if (compSize === 0xffffffff || uncompSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new Error(t("userdata.zip.entryZip64", { path, file: file.name }));
    }
    if (files.length >= ZIP_MAX_FILES)
      throw new Error(t("userdata.zip.tooMany", { file: file.name, max: ZIP_MAX_FILES }));
    // Cheap early rejection; the streamed check below is the real one.
    if (uncompSize > limit)
      throw new Error(
        t("userdata.zip.tooLargeExtracted", {
          label: `${file.name}/${path}`,
          size: formatSize(limit),
        }),
      );

    within(localOffset, 30);
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw damaged();
    const dataStart =
      localOffset +
      30 +
      view.getUint16(localOffset + 26, true) +
      view.getUint16(localOffset + 28, true);
    within(dataStart, compSize);
    const raw = bytes.subarray(dataStart, dataStart + compSize);

    let data;
    if (method === 0) {
      if (raw.length > limit)
        throw new Error(
          t("userdata.zip.entryTooLarge", { path, file: file.name, size: formatSize(limit) }),
        );
      data = raw;
    } else {
      data = await inflateLimited(raw, limit, `${file.name}/${path}`);
    }
    totalSize += data.length;
    if (totalSize > ZIP_MAX_TOTAL)
      throw new Error(
        t("userdata.zip.tooLargeExtracted", { label: file.name, size: formatSize(ZIP_MAX_TOTAL) }),
      );
    files.push(new File([data], name));
  }
  return files;
}

export async function expandZips(files, wanted, limit) {
  const out = [];
  for (const file of files) {
    if (/\.(rar|7z)$/i.test(file.name)) {
      throw new Error(t("userdata.zip.rar", { file: file.name }));
    }
    if (/\.zip$/i.test(file.name)) {
      const inner = await extractZip(file, wanted, limit);
      if (!inner.length) throw new Error(t("userdata.zip.empty", { file: file.name }));
      out.push(...inner);
    } else {
      out.push(file);
    }
  }
  return out;
}
