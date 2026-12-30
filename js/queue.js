// Offline-safe upload queue (IndexedDB). Each shot is stored locally first,
// then: reserve a shot on the server -> upload full + thumb -> confirm.
import { call, uploadSigned, guestToken } from "./api.js";

const DB = "sq_queue", STORE = "shots";
function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: "lid" });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(STORE, mode); const s = t.objectStore(STORE);
    const out = fn(s); t.oncomplete = () => res(out?.result ?? out); t.onerror = () => rej(t.error);
  });
}
// iOS Safari had trouble storing Blobs in IndexedDB in older versions: store ArrayBuffers.
export async function enqueue(code, full, thumb, filter = null) {
  const item = { lid: Date.now() + "-" + Math.random().toString(36).slice(2), code, taken_at: new Date().toISOString(),
    full: await full.arrayBuffer(), thumb: await thumb.arrayBuffer(), photo_id: null, filter };
  await tx("readwrite", (s) => s.put(item));
  return item;
}
export async function pending(code) {
  const all = await tx("readonly", (s) => s.getAll());
  return (all || []).filter((i) => !code || i.code === code);
}
const put = (i) => tx("readwrite", (s) => s.put(i));
const del = (lid) => tx("readwrite", (s) => s.delete(lid));

let running = false;
export async function flush(code, onEvent = () => {}) {
  if (running) return; running = true;
  try {
    const items = await pending(code);
    for (const it of items) {
      const gt = guestToken(it.code);
      if (!gt) continue;
      try {
        let up;
        if (!it.photo_id) {
          const r = await call("shot_start", { gt, taken_at: it.taken_at, filter: it.filter || null });
          it.photo_id = r.photo_id; await put(it); up = r.upload;
          onEvent({ type: "reserved", shots_left: r.shots_left });
        } else {
          up = (await call("shot_urls", { gt, photo_id: it.photo_id })).upload;
        }
        await uploadSigned(up.full, new Blob([it.full], { type: "image/jpeg" }));
        await uploadSigned(up.thumb, new Blob([it.thumb], { type: "image/jpeg" }));
        await call("shot_done", { gt, photo_id: it.photo_id });
        await del(it.lid);
        onEvent({ type: "done" });
      } catch (e) {
        if (["no_shots_left", "event_ended", "guest_session_invalid", "photo_not_found", "bad_file"].includes(e.code)) {
          await del(it.lid); onEvent({ type: "dropped", code: e.code });
        } else { onEvent({ type: "retry", code: e.code }); break; }
      }
    }
  } finally { running = false; }
}
