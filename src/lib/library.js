// The signed-in user's library: playlists, albums, artists, liked songs, account.
import { createStore, loadJSON, saveJSON } from './store.js';
import * as api from './api.js';
import { bridge } from './api.js';
import { forgetPlayed } from './history.js';

const savedLikes = loadJSON('tm.liked', []);
const likedCache = new Set(Array.isArray(savedLikes) ? savedLikes : []);
let touched = []; // likes changed here in the last minutes: YouTube's list may not have them yet

/** Which account the likes on this computer belong to, and which one is the main one now. */
let mainAccount = null;
export const currentMain = () => mainAccount;
/** Tell it who's signed in; true when that's someone else than the likes stored here are from. */
export function noteAccounts(list) {
  mainAccount = list?.find((a) => a.main) || null;
  if (!mainAccount) return false;
  const before = loadJSON('tm.likedOf', null);
  if (before === mainAccount.key) return false;
  saveJSON('tm.likedOf', mainAccount.key);
  return !!before;
}
export const forgetMain = () => (mainAccount = null);

export const library = createStore({
  account: null,
  playlists: [],
  albums: [],
  artists: [],
  loaded: false,
  accounts: [], // everyone signed in: { u, p, key, name, handle, photo, main, signin }
  others: [], // the other accounts' libraries: { ...account, playlists, albums, artists }
  liked: likedCache,
  version: 0,
  setLiked(videoId, on) {
    const s = library.get();
    const liked = new Set(s.liked);
    on ? liked.add(videoId) : liked.delete(videoId);
    touched = touched.filter((t) => t.videoId !== videoId && Date.now() - t.at < 120000).concat({ videoId, on, at: Date.now() });
    saveJSON('tm.liked', [...liked].slice(-5000));
    library.set({ liked, version: s.version + 1 });
  },
});

let libRun = 0;
/** Reads the library again. What can't be read keeps its last known list; false = something failed. */
export async function refreshLibrary() {
  const run = ++libRun;
  let ok = true;
  const get = (load, key) =>
    load().catch((e) => {
      ok = false;
      const had = library.get()[key];
      return e?.partial?.length > (had?.length || 0) ? e.partial : had;
    });
  // (a slow account list doesn't hold up the library)
  const accounts = await Promise.race([Promise.resolve(bridge.accounts?.()).catch(() => null), new Promise((r) => setTimeout(r, 4000, null))]);
  if (run !== libRun) return ok;
  if (noteAccounts(accounts)) {
    // signed in as someone else since the last time: these aren't their likes
    saveJSON('tm.liked', []);
    touched = [];
    library.set({ liked: new Set(), likedCount: 0 });
  }
  const [account, playlists, albums, artists] = await Promise.all([get(api.getAccount, 'account'), get(api.getLibraryPlaylists, 'playlists'), get(api.getLibraryAlbums, 'albums'), get(api.getLibraryArtists, 'artists')]);
  if (run !== libRun) return ok; // a newer refresh, or another account, took over
  library.set({ account, playlists, albums, artists, loaded: true });
  refreshOthers(accounts?.length ? accounts : null).catch(() => {});
  // the liked songs, from the Liked Music playlist (first pages)
  api
    .getAllTracks('VLLM', 1000)
    .then((c) => {
      if (run !== libRun) return;
      // the whole list: songs unliked elsewhere go too. Only part of it: just add.
      const liked = new Set(c.whole ? [] : library.get().liked);
      c.tracks.forEach((t) => liked.add(t.videoId));
      for (const t of touched) if (Date.now() - t.at < 120000) t.on ? liked.add(t.videoId) : liked.delete(t.videoId);
      saveJSON('tm.liked', [...liked].slice(-5000));
      library.set({ liked, likedCount: c.tracks.length });
    })
    .catch(() => {});
  return ok;
}

/** The other signed-in accounts and their libraries. They stay separate from the main one. */
let otherRun = 0;
export async function refreshOthers(known) {
  const run = ++otherRun;
  const accounts = known || (await bridge.accounts?.().catch(() => null)) || [];
  if (run !== otherRun) return;
  const hidden = new Set(loadJSON('tm.hiddenAccounts', []));
  library.set({ accounts: accounts.map((a) => ({ ...a, hidden: hidden.has(a.key) })) });
  const want = accounts.filter((a) => !a.main && !hidden.has(a.key));
  const got = await Promise.all(
    want.map(async (a) => {
      const acct = { u: a.u, p: a.p };
      const fail = { failed: false };
      const had = library.get().others.find((o) => o.key === a.key);
      const get = (f, key) => f(acct).catch((e) => ((fail.failed = true), had?.[key] || e?.partial || []));
      const [playlists, albums, artists] = await Promise.all([get(api.getLibraryPlaylists, 'playlists'), get(api.getLibraryAlbums, 'albums'), get(api.getLibraryArtists, 'artists')]);
      return { ...a, ...fail, albums, artists, playlists: playlists.map((p) => (p.id === 'VLLM' ? { ...p, id: 'VLLM@' + a.key, title: 'Liked Music', liked: true } : p)).filter((p) => p.id !== 'VLSE') };
    })
  );
  if (run !== otherRun) return;
  // remember who each playlist belongs to (one that the main account also has stays with the main one)
  api.clearOwners();
  const mine = new Set(library.get().playlists.map((p) => p.id));
  for (const o of got) for (const p of o.playlists) if (!mine.has(p.id)) api.setOwner(p.id, { u: o.u, p: o.p });
  library.set({ others: got });
}
export function hideAccount(key, on) {
  const h = new Set(loadJSON('tm.hiddenAccounts', []));
  on ? h.add(key) : h.delete(key);
  saveJSON('tm.hiddenAccounts', [...h]);
  if (on) library.set({ others: library.get().others.filter((o) => o.key !== key) });
  return refreshOthers();
}
/** After the main account changed: forget what belonged to the previous one. */
export function resetForNewMain() {
  libRun++;
  otherRun++;
  touched = [];
  api.clearCache();
  saveJSON('tm.liked', []);
  library.set({ account: null, playlists: [], albums: [], artists: [], others: [], loaded: false, liked: new Set(), likedCount: 0 });
}

/** Signing out: nothing of that account stays behind on this computer. */
export function forgetAccount() {
  resetForNewMain();
  mainAccount = null;
  for (const k of ['tm.likedOf', 'tm.hiddenAccounts', 'tm.foldedAccounts']) localStorage.removeItem(k);
  library.set({ accounts: [] });
  forgetPlayed();
}

const ownedBy = (playlists, me) => playlists.filter((p) => !p.id.startsWith('VLLM') && p.id !== 'VLSE' && (!me || (p.subtitle || '').includes(me) || !(p.artists || []).length));
/** Playlists you can add songs to. Other accounts' ones carry their account's name. */
export function ownedPlaylists() {
  const s = library.get();
  const main = ownedBy(s.playlists, s.account?.name);
  const ids = new Set(s.playlists.map((p) => p.id));
  return main.concat(s.others.flatMap((o) => ownedBy(o.playlists, o.name).filter((p) => !ids.has(p.id)).map((p) => ({ ...p, title: `${p.title} · ${o.name}` }))));
}
