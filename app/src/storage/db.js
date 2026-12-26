// Ultra-lightweight on-device IndexedDB storage for ShareFit v2
// Stores all app data + aggressively compressed WebP images directly in app storage

const DB_NAME = 'sharefit_v2_db';
const DB_VER = 1;

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export async function kvGet(key, fallback = null) {
  const db = await openDB();
  return new Promise((resolve) => {
    const tx = db.transaction('kv', 'readonly');
    const req = tx.objectStore('kv').get(key);
    req.onsuccess = () => resolve(req.result !== undefined ? req.result : fallback);
    req.onerror = () => resolve(fallback);
  });
}

export async function kvSet(key, val) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(val, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function kvDel(key) {
  const db = await openDB();
  return new Promise((resolve) => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

/* ===== Ultra-lightweight WebP compression ===== */
const supportsWebP = (() => {
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    return c.toDataURL('image/webp').startsWith('data:image/webp');
  } catch (e) {
    return false;
  }
})();

export function compressImage(fileOrBlob, maxDim = 1080, quality = 0.72) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(fileOrBlob);
    const img = new Image();
    let done = false;
    const finish = (res) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(res);
    };
    const timer = setTimeout(() => finish({ blob: fileOrBlob, thumbBlob: fileOrBlob, origSize: fileOrBlob.size || 0, newSize: fileOrBlob.size || 0, mime: fileOrBlob.type || 'image/jpeg' }), 15000);
    img.onerror = () => finish({ blob: fileOrBlob, thumbBlob: fileOrBlob, origSize: fileOrBlob.size || 0, newSize: fileOrBlob.size || 0, mime: fileOrBlob.type || 'image/jpeg' });
    img.onload = async () => {
      try {
        const W = img.naturalWidth || img.width;
        const H = img.naturalHeight || img.height;
        const mime = supportsWebP ? 'image/webp' : 'image/jpeg';

        // Main lightweight image (max 1080px, ~50-120KB)
        const k1 = Math.min(1, maxDim / Math.max(W, H));
        const c1 = document.createElement('canvas');
        c1.width = Math.max(1, Math.round(W * k1));
        c1.height = Math.max(1, Math.round(H * k1));
        c1.getContext('2d').drawImage(img, 0, 0, c1.width, c1.height);
        const blob = await new Promise((r) => c1.toBlob((b) => r(b || fileOrBlob), mime, quality));

        // Tiny thumbnail (260px, ~6-15KB) for fast grid & calendar rendering
        const k2 = Math.min(1, 260 / Math.max(W, H));
        const c2 = document.createElement('canvas');
        c2.width = Math.max(1, Math.round(W * k2));
        c2.height = Math.max(1, Math.round(H * k2));
        c2.getContext('2d').drawImage(img, 0, 0, c2.width, c2.height);
        const thumbBlob = await new Promise((r) => c2.toBlob((b) => r(b || blob), mime, 0.65));

        finish({
          blob,
          thumbBlob,
          origSize: fileOrBlob.size || blob.size,
          newSize: blob.size,
          mime,
        });
      } catch (e) {
        finish({ blob: fileOrBlob, thumbBlob: fileOrBlob, origSize: fileOrBlob.size || 0, newSize: fileOrBlob.size || 0, mime: fileOrBlob.type || 'image/jpeg' });
      }
    };
    img.src = url;
  });
}

/* ===== Local Media Store ===== */
const objUrlCache = new Map();

export async function saveLocalMedia(id, blob, thumbBlob, driveId = null) {
  const db = await openDB();
  const record = {
    id,
    blob,
    thumbBlob: thumbBlob || blob,
    size: (blob?.size || 0) + (thumbBlob && thumbBlob !== blob ? thumbBlob.size : 0),
    mime: blob?.type || 'image/webp',
    driveId: driveId || null,
    created: Date.now(),
  };
  await new Promise((resolve, reject) => {
    const tx = db.transaction('media', 'readwrite');
    tx.objectStore('media').put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return record;
}

export async function updateLocalMediaDriveId(id, driveId) {
  const db = await openDB();
  const rec = await getLocalMedia(id);
  if (!rec) return;
  rec.driveId = driveId;
  await new Promise((resolve) => {
    const tx = db.transaction('media', 'readwrite');
    tx.objectStore('media').put(rec);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export async function getLocalMedia(id) {
  const db = await openDB();
  return new Promise((resolve) => {
    const tx = db.transaction('media', 'readonly');
    const req = tx.objectStore('media').get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => resolve(null);
  });
}

export async function deleteLocalMedia(id) {
  if (!id) return null;
  const existing = await getLocalMedia(id);
  const db = await openDB();
  await new Promise((resolve) => {
    const tx = db.transaction('media', 'readwrite');
    tx.objectStore('media').delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
  for (const suffix of ['', ':thumb']) {
    const k = id + suffix;
    if (objUrlCache.has(k)) {
      URL.revokeObjectURL(objUrlCache.get(k));
      objUrlCache.delete(k);
    }
  }
  return existing?.driveId || null;
}

export async function resolveMediaUrl(ref, thumb = false) {
  if (!ref) return '';
  if (ref.startsWith('http://') || ref.startsWith('https://') || ref.startsWith('data:') || ref.startsWith('blob:')) {
    return ref;
  }
  const id = ref.startsWith('local://') ? ref.slice(8) : ref;
  const cacheKey = id + (thumb ? ':thumb' : '');
  if (objUrlCache.has(cacheKey)) return objUrlCache.get(cacheKey);
  const rec = await getLocalMedia(id);
  if (!rec) return '';
  const b = thumb && rec.thumbBlob ? rec.thumbBlob : rec.blob;
  const u = URL.createObjectURL(b);
  objUrlCache.set(cacheKey, u);
  return u;
}

export function getCachedMediaUrlSync(ref, thumb = false) {
  if (!ref) return '';
  if (ref.startsWith('http://') || ref.startsWith('https://') || ref.startsWith('data:') || ref.startsWith('blob:')) {
    return ref;
  }
  const id = ref.startsWith('local://') ? ref.slice(8) : ref;
  return objUrlCache.get(id + (thumb ? ':thumb' : '')) || objUrlCache.get(id) || '';
}

export async function hydrateMediaCache() {
  const db = await openDB();
  return new Promise((resolve) => {
    const tx = db.transaction('media', 'readonly');
    const req = tx.objectStore('media').getAll();
    req.onsuccess = () => {
      const list = req.result || [];
      for (const rec of list) {
        if (rec.blob && !objUrlCache.has(rec.id)) {
          objUrlCache.set(rec.id, URL.createObjectURL(rec.blob));
        }
        if (rec.thumbBlob && !objUrlCache.has(rec.id + ':thumb')) {
          objUrlCache.set(rec.id + ':thumb', URL.createObjectURL(rec.thumbBlob));
        }
      }
      resolve(list.length);
    };
    req.onerror = () => resolve(0);
  });
}

export async function getStorageStats() {
  const db = await openDB();
  const mediaList = await new Promise((resolve) => {
    const tx = db.transaction('media', 'readonly');
    const req = tx.objectStore('media').getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => resolve([]);
  });
  const mediaBytes = mediaList.reduce((s, r) => s + (r.size || 0), 0);
  const stateData = await kvGet('app_state', {});
  const jsonBytes = new Blob([JSON.stringify(stateData)]).size;
  return {
    mediaCount: mediaList.length,
    mediaBytes,
    jsonBytes,
    totalBytes: mediaBytes + jsonBytes,
  };
}

export async function clearAllLocalData() {
  for (const u of objUrlCache.values()) URL.revokeObjectURL(u);
  objUrlCache.clear();
  const db = await openDB();
  await new Promise((resolve) => {
    const tx = db.transaction(['kv', 'media'], 'readwrite');
    tx.objectStore('kv').clear();
    tx.objectStore('media').clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
}

export function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return (bytes || 0) + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1048576).toFixed(2) + ' MB';
}
