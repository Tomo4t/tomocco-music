// The list of your own music files.
import { createStore } from './store.js';
import { localURL, DEVICE } from './phone.js';
import { bridge } from './api.js';
import { toast } from './ui.js';
import { secToDuration } from './parse.js';

export const local = createStore({ tracks: [], folders: [], busy: null, loaded: false });
const toTrack = (f) => ({
  videoId: 'local:' + f.id,
  local: true,
  title: f.title,
  artists: f.artist ? [{ name: f.artist }] : [],
  album: f.album ? { name: f.album } : null,
  durationSec: f.dur,
  duration: f.dur ? secToDuration(f.dur) : '',
  thumb: f.cover ? localURL('cover', f.id) : null,
});
let scans = 0; // progress can still come in after the answer: that would look busy for ever
const scan = async (ask) => {
  scans++;
  try {
    return await ask().catch(() => null);
  } finally {
    if (!--scans) local.set({ busy: null });
  }
};
const take = (r) => r && local.set({ tracks: r.tracks.map(toTrack), folders: r.folders, loaded: true });
export async function loadLocal() {
  if (!bridge.localList) return;
  take(await bridge.localList().catch(() => null));
  bridge.onLocalProgress?.((p) => scans && local.set({ busy: p }));
  if (local.get().folders.length) rescan(); // pick up new files quietly
}
export async function rescan() {
  local.set({ busy: local.get().busy || { done: 0, total: 0 } });
  take(await scan(() => bridge.localScan()));
}
export async function addFolder() {
  const r = await scan(() => bridge.localAdd());
  if (!r) return;
  take(r);
  toast(`${r.tracks.length} songs on this ${DEVICE}`);
}
export async function removeFolder(f) {
  local.set({ folders: local.get().folders.filter((x) => x !== f) });
  take(await scan(() => bridge.localRemove(f)));
}
