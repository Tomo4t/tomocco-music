// The signed-in user's library: playlists, albums, artists, liked songs, account.
import { createStore, loadJSON, saveJSON } from './store.js';
import * as api from './api.js';
import { bridge } from './api.js';

const likedCache = new Set(loadJSON('tm.liked', []));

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
    saveJSON('tm.liked', [...liked].slice(-5000));
    library.set({ liked, version: s.version + 1 });
  },
});

export async function refreshLibrary() {
  const [account, playlists, albums, artists] = await Promise.all([
    api.getAccount().catch(() => null),
    api.getLibraryPlaylists().catch(() => []),
    api.getLibraryAlbums().catch(() => []),
    api.getLibraryArtists().catch(() => []),
  ]);
  library.set({ account, playlists, albums, artists, loaded: true });
  refreshOthers().catch(() => {});
  // seed liked-songs cache from the Liked Music playlist (first pages)
  api
    .getAllTracks('VLLM', 1000)
    .then((c) => {
      if (account?.name !== library.get().account?.name) return; // switched meanwhile
      const liked = new Set(library.get().liked);
      c.tracks.forEach((t) => liked.add(t.videoId));
      saveJSON('tm.liked', [...liked].slice(-5000));
      library.set({ liked, likedCount: c.tracks.length });
    })
    .catch(() => {});
}

/** The other signed-in accounts and their libraries. They stay separate from the main one. */
let otherRun = 0;
export async function refreshOthers() {
  const run = ++otherRun;
  const accounts = (await bridge.accounts?.().catch(() => null)) || [];
  if (run !== otherRun) return;
  const hidden = new Set(loadJSON('tm.hiddenAccounts', []));
  library.set({ accounts: accounts.map((a) => ({ ...a, hidden: hidden.has(a.key) })) });
  const want = accounts.filter((a) => !a.main && !hidden.has(a.key));
  const got = await Promise.all(
    want.map(async (a) => {
      const acct = { u: a.u, p: a.p };
      const fail = { failed: false };
      const get = (f) => f(acct).catch(() => ((fail.failed = true), []));
      const [playlists, albums, artists] = await Promise.all([get(api.getLibraryPlaylists), get(api.getLibraryAlbums), get(api.getLibraryArtists)]);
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
  api.clearCache();
  saveJSON('tm.liked', []);
  library.set({ account: null, playlists: [], albums: [], artists: [], others: [], loaded: false, liked: new Set(), likedCount: 0 });
}

const ownedBy = (playlists, me) => playlists.filter((p) => !p.id.startsWith('VLLM') && p.id !== 'VLSE' && (!me || (p.subtitle || '').includes(me) || !(p.artists || []).length));
/** Playlists you can add songs to. Other accounts' ones carry their account's name. */
export function ownedPlaylists() {
  const s = library.get();
  const main = ownedBy(s.playlists, s.account?.name);
  const ids = new Set(s.playlists.map((p) => p.id));
  return main.concat(s.others.flatMap((o) => ownedBy(o.playlists, o.name).filter((p) => !ids.has(p.id)).map((p) => ({ ...p, title: `${p.title} · ${o.name}` }))));
}
