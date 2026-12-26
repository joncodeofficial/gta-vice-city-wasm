// IndexedDB helpers, and our own database of imported skins.

import { t } from "../i18n/index.js";

const USERDATA_DB = "vc-userdata";
const USERDATA_VERSION = 1;
export const SKIN_STORE = "skins";

export function reqToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("Transaction aborted"));
  });
}

export function openDB(name, version, upgrade) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, version);
    req.onupgradeneeded = (e) => upgrade(req.result, e.target.transaction);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error(t("userdata.dbBlocked", { name })));
  });
}

// Our own database: imported skins.
export function openUserDataDB() {
  return openDB(USERDATA_DB, USERDATA_VERSION, (db) => {
    if (!db.objectStoreNames.contains(SKIN_STORE)) {
      db.createObjectStore(SKIN_STORE, { keyPath: "name" });
    }
  });
}

export async function withDB(open, fn) {
  const db = await open();
  try {
    return await fn(db);
  } finally {
    db.close();
  }
}
