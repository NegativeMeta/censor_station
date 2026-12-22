// The database contains editing instructions only. Reopen the original media
// to restore them. Hash in chunks to avoid buffering a whole video a second time.
export async function draftKey(file) {
  const size = 4 * 1024 * 1024;
  const parts = new Uint8Array(32 * Math.ceil(file.size / size));
  for (let i = 0; i < file.size; i += size) {
    const bytes = await file.slice(i, i + size).arrayBuffer();
    parts.set(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), 32 * (i / size));
  }
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", parts));
  return Array.from(hash, byte => byte.toString(16).padStart(2, "0")).join("");
}

export function snapshot(items, current) {
  return {
    index: Math.max(0, items.indexOf(current)),
    frames: items.map(({ frameIndex, frameDelay, detections, status, trackingLost, analyzed }) =>
      ({ frameIndex, frameDelay, detections, status, trackingLost, analyzed })),
  };
}

export function matchesDraft(items, draft) {
  return draft?.frames?.length === items.length && items.every((item, index) => {
    const saved = draft.frames[index];
    return saved.frameIndex === item.frameIndex && saved.frameDelay === item.frameDelay &&
      Array.isArray(saved.detections);
  });
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("censor-station-drafts", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("edits");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function createDrafts(currentFile, warn) {
  const groups = new WeakMap();
  const dirty = new Set();
  let database, timer;

  async function attach(file, items, ask) {
    if (!items.length) return;
    try {
      database ??= openDatabase();
      const db = await database;
      const key = await draftKey(file);
      const draft = await new Promise((resolve, reject) => {
        const request = db.transaction("edits").objectStore("edits").get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const group = { db, key, items };
      for (const item of items) groups.set(item, group);
      if (!matchesDraft(items, draft) || !ask()) return;
      items.forEach((item, i) => {
        const { detections, status, trackingLost, analyzed } = draft.frames[i];
        Object.assign(item, { detections, status, trackingLost, analyzed });
      });
      return items[draft.index];
    } catch (error) { warn(error); }
  }

  function flush() {
    clearTimeout(timer);
    timer = null;
    for (const { db, key, items } of dirty) {
      try {
        const tx = db.transaction("edits", "readwrite");
        tx.onabort = () => warn(tx.error);
        const store = tx.objectStore("edits");
        if (items.some(item => item.detections.length || item.status || item.trackingLost)) {
          store.put(snapshot(items, currentFile()), key);
        } else store.delete(key);
      } catch (error) { warn(error); }
    }
    dirty.clear();
  }

  function changed(item = currentFile()) {
    const group = groups.get(item);
    if (!group) return;
    dirty.add(group);
    timer ??= setTimeout(flush, 700);
  }
  return { attach, changed, flush };
}
