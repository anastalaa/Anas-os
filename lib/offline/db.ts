import {
  coalesceOperations,
  sortOperations,
  type SyncOperation,
} from "./outbox";

/**
 * Minimal IndexedDB layer for offline work.
 * Stores: `outbox` (queued sync operations), `cache` (read snapshots),
 * `meta` (small key/value state). Everything is scoped by user id in the
 * keys/payloads, and cleared on sign-out so a shared device keeps nothing.
 */

const DB_NAME = "operavia";
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB is not available in this browser."));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("outbox")) {
        db.createObjectStore("outbox", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("cache")) {
        db.createObjectStore("cache", { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains("meta")) {
        db.createObjectStore("meta", { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transact<T>(
  storeName: string,
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(storeName, mode);
        const request = run(transaction.objectStore(storeName));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        transaction.oncomplete = () => db.close();
        transaction.onerror = () => reject(transaction.error);
      }),
  );
}

export async function listOutbox(userId: string): Promise<SyncOperation[]> {
  const all = await transact<SyncOperation[]>("outbox", "readonly", (store) =>
    store.getAll(),
  );
  return sortOperations(all.filter((op) => op.userId === userId));
}

export async function enqueueOperation(
  operation: SyncOperation,
): Promise<SyncOperation[]> {
  const existing = await listOutbox(operation.userId);
  const others = await transact<SyncOperation[]>("outbox", "readonly", (store) =>
    store.getAll(),
  ).then((all) => all.filter((op) => op.userId !== operation.userId));
  const next = [...others, ...coalesceOperations(existing, operation)];

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("outbox", "readwrite");
    const store = transaction.objectStore("outbox");
    store.clear();
    next.forEach((op) => store.put(op));
    transaction.oncomplete = () => {
      db.close();
      resolve();
    };
    transaction.onerror = () => reject(transaction.error);
  });
  return listOutbox(operation.userId);
}

export async function saveOperation(operation: SyncOperation): Promise<void> {
  await transact("outbox", "readwrite", (store) => store.put(operation));
}

export async function removeOperation(id: string): Promise<void> {
  await transact("outbox", "readwrite", (store) => store.delete(id));
}

export async function putCache(key: string, value: unknown): Promise<void> {
  await transact("cache", "readwrite", (store) =>
    store.put({ key, value, savedAt: new Date().toISOString() }),
  );
}

export async function getCache<T>(key: string): Promise<T | null> {
  const row = await transact<{ key: string; value: T } | undefined>(
    "cache",
    "readonly",
    (store) => store.get(key),
  );
  return row?.value ?? null;
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await transact("meta", "readwrite", (store) => store.put({ key, value }));
}

export async function getMeta<T>(key: string): Promise<T | null> {
  const row = await transact<{ key: string; value: T } | undefined>(
    "meta",
    "readonly",
    (store) => store.get(key),
  );
  return row?.value ?? null;
}

/** Sign-out privacy: queued work and cached snapshots leave with the user. */
export async function clearOfflineData(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction(["outbox", "cache", "meta"], "readwrite");
    transaction.objectStore("outbox").clear();
    transaction.objectStore("cache").clear();
    transaction.objectStore("meta").clear();
    transaction.oncomplete = () => {
      db.close();
      resolve();
    };
    transaction.onerror = () => reject(transaction.error);
  });
}
