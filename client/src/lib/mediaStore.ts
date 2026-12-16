const DB_NAME = 'codecut-media';
const DB_VERSION = 1;
const STORE = 'files';
const MAX_FILE_BYTES = 200 * 1024 * 1024;

export interface StoredMediaRecord {
  id: string;
  name: string;
  type: string;
  size: number;
  blob: Blob;
  savedAt: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const os = db.createObjectStore(STORE, { keyPath: 'id' });
        os.createIndex('name', 'name', { unique: false });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
}

function getDb(): Promise<IDBDatabase> {
  if (!dbPromise) {
    dbPromise = openDb().catch((err: unknown) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

export async function putMediaFile(id: string | null | undefined, file: File | null | undefined): Promise<boolean> {
  if (!id || !file) return false;
  if (file.size > MAX_FILE_BYTES) return false;
  try {
    const db = await getDb();
    const tx = db.transaction(STORE, 'readwrite');
    const record: StoredMediaRecord = {
      id,
      name: file.name || '',
      type: file.type || 'video/mp4',
      size: file.size || 0,
      blob: file,
      savedAt: Date.now(),
    };
    tx.objectStore(STORE).put(record);
    await txDone(tx);
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : err;
    console.warn('[mediaStore] put failed:', message);
    return false;
  }
}

export async function getMediaFile(id: string | null | undefined): Promise<StoredMediaRecord | null> {
  if (!id) return null;
  try {
    const db = await getDb();
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(id);
    const row = await new Promise<StoredMediaRecord | null>((resolve, reject) => {
      req.onsuccess = () => resolve((req.result as StoredMediaRecord | undefined) || null);
      req.onerror = () => reject(req.error);
    });
    return row;
  } catch {
    return null;
  }
}

export async function getMediaFileByName(name: string | null | undefined): Promise<StoredMediaRecord | null> {
  if (!name) return null;
  try {
    const db = await getDb();
    const tx = db.transaction(STORE, 'readonly');
    const index = tx.objectStore(STORE).index('name');
    const range: IDBKeyRange | string = typeof IDBKeyRange !== 'undefined' ? IDBKeyRange.only(name) : name;
    const best = await new Promise<StoredMediaRecord | null>((resolve, reject) => {
      let latest: StoredMediaRecord | null = null;
      const req = index.openCursor(range);
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve(latest);
          return;
        }
        const value = cursor.value as StoredMediaRecord | undefined;
        if (value && (!latest || (value.savedAt || 0) > (latest.savedAt || 0))) {
          latest = value;
        }
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });
    return best;
  } catch {
    return null;
  }
}

export async function pruneMediaFiles(keepIds: Iterable<string> | null | undefined): Promise<void> {
  const keep = new Set<IDBValidKey>(keepIds || []);
  try {
    const db = await getDb();
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    await new Promise<void>((resolve, reject) => {
      const req = store.openKeyCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve();
          return;
        }
        if (!keep.has(cursor.primaryKey)) {
          store.delete(cursor.primaryKey);
        }
        cursor.continue();
      };
      req.onerror = () => reject(req.error);
    });
    await txDone(tx);
  } catch {
    // ignore
  }
}

export async function deleteMediaFile(id: string | null | undefined): Promise<void> {
  if (!id) return;
  try {
    const db = await getDb();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    await txDone(tx);
  } catch {
    // ignore
  }
}

export async function clearMediaStore(): Promise<void> {
  try {
    const db = await getDb();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    await txDone(tx);
  } catch {
    // ignore
  }
}

export function blobToFile(
  blob: Blob | null | undefined,
  name?: string,
  type?: string,
): File | null {
  if (!blob) return null;
  try {
    return new File([blob], name || 'video.mp4', { type: type || blob.type || 'video/mp4' });
  } catch {
    const fallback = blob as Blob & { name?: string };
    fallback.name = name || 'video.mp4';
    return fallback as unknown as File;
  }
}
