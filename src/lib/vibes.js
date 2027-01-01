// The vibe playlist you're making: it stays while you look at other pages, until you make another one.
import { createStore, loadJSON, saveJSON } from './store.js';
import * as api from './api.js';
import { makeVibe, vibeTitle } from './vibe.js';
import { library, refreshLibrary } from './library.js';
import { toast } from './ui.js';

const KEY = 'tm.vibe';
const kept = loadJSON(KEY, {});
export const vibes = createStore({
  size: [25, 50, 100].includes(kept.size) ? kept.size : 50,
  mix: ['new', 'both', 'known'].includes(kept.mix) ? kept.mix : 'both',
  asked: '', // the words the list below was made from
  title: '',
  tracks: [],
  from: [],
  busy: null, // 'search' | 'listen' | 'more' | 'adding'
  error: null,
  saving: false,
  saved: null, // the playlist's page, once it's in your account
  changed: false, // since it was saved
  id: null,
});
export function setVibe(patch) {
  vibes.set(patch);
  const { size, mix } = vibes.get();
  saveJSON(KEY, { size, mix });
}

/** Songs you liked and artists in your library. */
function yours() {
  const { liked, artists } = library.get();
  const names = new Set(artists.map((a) => a.title.toLowerCase()));
  return (t) => liked.has(t.videoId) || (t.artists || []).some((a) => names.has((a.name || '').toLowerCase()));
}
const EMPTY = "Nothing came up for that. Try other words, like a mood, a place or a kind of music.";
let turn = 0;
async function ask(text, opts, then) {
  const my = ++turn;
  const { size, mix } = vibes.get();
  try {
    const r = await makeVibe(text, { size, mix, known: yours(), ...opts, step: (busy) => my === turn && !opts.adding && vibes.set({ busy }) });
    if (my === turn) then(r);
  } catch (e) {
    if (my === turn) vibes.set({ busy: null, error: String(e?.message || e) });
  }
}
/** again: the same words, but other songs. */
export function startVibe(text, { again = false } = {}) {
  text = text.replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!text) return;
  const s = vibes.get();
  const shown = again && text === s.asked ? new Set(s.tracks.map((t) => t.videoId)) : new Set();
  vibes.set({ asked: text, title: again ? s.title : vibeTitle(text), busy: 'search', error: null, ...(again ? {} : { tracks: [], from: [] }), saved: null, changed: false });
  ask(text, { shown }, (r) => vibes.set({ busy: null, tracks: r.tracks, from: r.from, id: 'vibe:' + Date.now(), error: r.tracks.length ? null : EMPTY }));
}
export function addMore() {
  const s = vibes.get();
  if (s.busy || !s.asked) return;
  vibes.set({ busy: 'adding', error: null });
  ask(s.asked, { size: 25, not: new Set(s.tracks.map((t) => t.videoId)), adding: true }, (r) => {
    const now = vibes.get();
    const have = new Set(now.tracks.map((t) => t.videoId));
    const more = r.tracks.filter((t) => !have.has(t.videoId));
    vibes.set({ busy: null, tracks: now.tracks.concat(more), changed: !!now.saved && more.length > 0 });
    if (!more.length) toast('That was everything I could find for these words');
  });
}
export function dropSong(t) {
  const s = vibes.get();
  vibes.set({ tracks: s.tracks.filter((x) => x !== t), changed: !!s.saved });
}
/** Puts it in your YouTube Music account, as a private playlist. */
export async function saveVibe() {
  const s = vibes.get();
  if (s.saving || !s.tracks.length) return;
  vibes.set({ saving: true });
  const ids = s.tracks.map((t) => t.videoId);
  try {
    const id = await api.createPlaylist(s.title.trim() || vibeTitle(s.asked), `Made from “${s.asked}” with Tomocco Music`, ids.slice(0, 50));
    if (!id) throw new Error('no id');
    let missed = 0;
    for (let i = 50; i < ids.length; i += 50) await api.addToPlaylist(id, ids.slice(i, i + 50)).catch(() => (missed += Math.min(50, ids.length - i)));
    // (another one may have been started meanwhile)
    const same = vibes.get().id === s.id;
    vibes.set({ saving: false, ...(same ? { saved: 'VL' + id, changed: vibes.get().tracks !== s.tracks } : {}) });
    toast(missed ? `Saved, but ${missed} songs couldn't be added` : 'Saved to Your Library');
    refreshLibrary();
  } catch {
    vibes.set({ saving: false });
    toast("Couldn't save the playlist. Try again in a moment");
  }
}
/** Another account, or signed out: start clean. */
export function forgetVibe() {
  turn++;
  vibes.set({ asked: '', title: '', tracks: [], from: [], busy: null, error: null, saving: false, saved: null, changed: false, id: null });
}
