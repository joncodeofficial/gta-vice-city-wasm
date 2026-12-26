// Small helpers for the bytes, sizes and dates of imported files.

import { currentLanguage, t } from "../i18n/index.js";

export function equalBytes(a, b) {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function formatSize(n) {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`;
}

// "Oct 9, 10:35 AM", with the year only when it is not the current one.
export function formatDate(d) {
  if (!(d instanceof Date)) return t("userdata.unknownDate");
  return d.toLocaleString(currentLanguage(), {
    month: "short",
    day: "numeric",
    year: d.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function download(bytes, fileName) {
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function readFile(file) {
  return new Uint8Array(await file.arrayBuffer());
}
