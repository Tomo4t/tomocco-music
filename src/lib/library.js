// The signed-in user's library: playlists, albums, artists, liked songs, account.
import { createStore, loadJSON, saveJSON } from './store.js';
import * as api from './api.js';

const likedCache = new Set(loadJSON('tm.liked', []));

export const library = createStore({
  account: null,
  playlists: [],
  albums: [],
  artists: [],
  loaded: false,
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
  // seed liked-songs cache from the Liked Music playlist (first pages)
  api
    .getAllTracks('VLLM', 1000)
    .then((c) => {
      const liked = new Set(library.get().liked);
      c.tracks.forEach((t) => liked.add(t.videoId));
      saveJSON('tm.liked', [...liked].slice(-5000));
      library.set({ liked, likedCount: c.tracks.length });
    })
    .catch(() => {});
}

export function ownedPlaylists() {
  const s = library.get();
  const me = s.account?.name;
  return s.playlists.filter((p) => p.id !== 'VLLM' && p.id !== 'VLSE' && (!me || (p.subtitle || '').includes(me) || !(p.artists || []).length));
}
