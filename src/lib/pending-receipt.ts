/**
 * Keeps the receipt of the expense being added in IndexedDB until the expense is saved. Phones can
 * kill the app while the camera or gallery is open, or the person can switch away mid-upload; when
 * the app opens again the receipt (and the upload, if it had finished) comes back instead of being
 * lost. One receipt at a time; anything older than a day is dropped.
 */

export interface PendingReceipt {
  blob: Blob;
  name: string;
  type: string;
  savedAt: number;
  /** Came in through "Share to Pluto": still has to be shrunk (HEIC, big photos) and checked. */
  shared?: boolean;
  /** Set once the upload finished: the stored file, so it does not have to go up again. */
  upload?: { claimId: string; itemId: string; path: string };
}

const DB = "pluto";
const STORE = "kv";
const KEY = "pending-receipt";
const MAX_AGE = 24 * 60 * 60 * 1000;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("no IndexedDB"));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB failed"));
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB failed"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB aborted"));
    });
  } finally {
    db.close();
  }
}

/** Best effort: storage can be full or blocked (private mode); the app works without it. */
export async function savePendingReceipt(r: PendingReceipt): Promise<void> {
  try {
    await run("readwrite", (s) => s.put(r, KEY));
  } catch {
    /* not available */
  }
}

export async function markPendingUploaded(upload: NonNullable<PendingReceipt["upload"]>) {
  const cur = await loadPendingReceipt();
  if (cur) await savePendingReceipt({ ...cur, upload });
}

export async function loadPendingReceipt(now = Date.now()): Promise<PendingReceipt | null> {
  try {
    const r = await run<PendingReceipt | undefined>("readonly", (s) => s.get(KEY));
    if (!r || !(r.blob instanceof Blob) || now - r.savedAt > MAX_AGE) {
      if (r) await clearPendingReceipt();
      return null;
    }
    return r;
  } catch {
    return null;
  }
}

export async function clearPendingReceipt(): Promise<void> {
  try {
    await run("readwrite", (s) => s.delete(KEY));
  } catch {
    /* not available */
  }
}
