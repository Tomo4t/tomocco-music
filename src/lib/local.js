// The list of your own music files.
import { createStore } from './store.js';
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
  thumb: f.cover ? 'tmlocal://cover/' + f.id : null,
});
const take = (r) => r && local.set({ tracks: r.tracks.map(toTrack), folders: r.folders, loaded: true, busy: null });
export async function loadLocal() {
  if (!bridge.localList) return;
  take(await bridge.localList().catch(() => null));
  bridge.onLocalProgress?.((p) => local.set({ busy: p }));
  if (local.get().folders.length) rescan(); // pick up new files quietly
}
export async function rescan() {
  local.set({ busy: local.get().busy || { done: 0, total: 0 } });
  take(await bridge.localScan().catch(() => null));
  local.set({ busy: null });
}
export async function addFolder() {
  const r = await bridge.localAdd().catch(() => null);
  if (!r) return;
  take(r);
  toast(`${r.tracks.length} songs on this computer`);
}
export async function removeFolder(f) {
  take(await bridge.localRemove(f).catch(() => null));
}
