const DB_NAME = 'codecut-media';
const DB_VERSION = 1;
const STORE = 'files';
const MAX_FILE_BYTES = 200 * 1024 * 1024;

let dbPromise = null;

function openDb() {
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

function getDb() {
  if (!dbPromise) {
    dbPromise = openDb().catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

export async function putMediaFile(id, file) {
  if (!id || !file) return false;
  if (file.size > MAX_FILE_BYTES) return false;
  try {
    const db = await getDb();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put({
      id,
      name: file.name || '',
      type: file.type || 'video/mp4',
      size: file.size || 0,
      blob: file,
      savedAt: Date.now(),
    });
    await txDone(tx);
    return true;
  } catch (err) {
    console.warn('[mediaStore] put failed:', err?.message || err);
    return false;
  }
}

export async function getMediaFile(id) {
  if (!id) return null;
  try {
    const db = await getDb();
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(id);
    const row = await new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    return row;
  } catch {
    return null;
  }
}

export async function getMediaFileByName(name) {
  if (!name) return null;
  try {
    const db = await getDb();
    const tx = db.transaction(STORE, 'readonly');
    const index = tx.objectStore(STORE).index('name');
    const range = typeof IDBKeyRange !== 'undefined' ? IDBKeyRange.only(name) : name;
    const best = await new Promise((resolve, reject) => {
      let latest = null;
      const req = index.openCursor(range);
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve(latest);
          return;
        }
        const value = cursor.value;
        if (!latest || (value?.savedAt || 0) > (latest.savedAt || 0)) {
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

export async function pruneMediaFiles(keepIds) {
  const keep = new Set(keepIds || []);
  try {
    const db = await getDb();
    const tx = db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    await new Promise((resolve, reject) => {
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

export async function deleteMediaFile(id) {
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

export async function clearMediaStore() {
  try {
    const db = await getDb();
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).clear();
    await txDone(tx);
  } catch {
    // ignore
  }
}

export function blobToFile(blob, name, type) {
  if (!blob) return null;
  try {
    return new File([blob], name || 'video.mp4', { type: type || blob.type || 'video/mp4' });
  } catch {
    blob.name = name || 'video.mp4';
    return blob;
  }
}
