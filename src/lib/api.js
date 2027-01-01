// High-level YouTube Music API used by the UI. Talks to the hidden YTM page through window.tm.
import * as P from './parse.js';
import { mockBridge } from './mock.js';

export const bridge = typeof window !== 'undefined' && window.tm ? window.tm : mockBridge;
export const isMock = bridge === mockBridge;

const cache = new Map();
// ----- which signed-in account a playlist belongs to (null = the main one) -----
const owners = new Map(); // playlist id (no VL) or continuation token -> { u, p }
const bare = (id) => String(id || '').replace(/^VL/, '');
export const setOwner = (id, acct) => (acct ? owners.set(bare(id), acct) : owners.delete(bare(id)));
export const clearOwners = () => [...owners.keys()].forEach((k) => k.length < 60 && owners.delete(k)); // (long keys are paging tokens still in use)
const ownerOf = (id) => owners.get(bare(id)) || null;

async function call(endpoint, body = {}, { ttl = 0, acct = null } = {}) {
  const key = ttl ? endpoint + JSON.stringify(body) + (acct ? '#' + acct.u + '/' + (acct.p || '') : '') : null;
  if (key) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.t < ttl) return hit.v;
  }
  const v = await bridge.api(endpoint, body, acct).catch((e) => {
    if (globalThis.navigator?.onLine === false) throw new Error('No internet connection.');
    const m = String(e?.message || e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');
    throw new Error(/did not load|Failed to fetch/.test(m) ? "YouTube Music isn't answering. Try again in a moment." : m);
  });
  if (key) cache.set(key, { t: Date.now(), v });
  return v;
}
export function clearCache() {
  cache.clear();
}
/** After changing something: don't show the answer from before the change. */
const forget = (...ids) => {
  for (const k of cache.keys()) if (ids.some((id) => id && k.includes(id))) cache.delete(k);
};
const pagingURL = (endpoint, token) => {
  const t = encodeURIComponent(token);
  return `${endpoint}?ctoken=${t}&continuation=${t}&type=next`;
};

const MIN = 60 * 1000;

export async function getHome() {
  return P.parseHome(await call('browse', { browseId: 'FEmusic_home' }, { ttl: 5 * MIN }));
}
export async function getHomeMore(token) {
  return P.parseHomeContinuation(await call(pagingURL('browse', token), {}));
}

export async function getCollection(browseId) {
  const id = browseId.startsWith('MPRE') || browseId.startsWith('VL') ? browseId : 'VL' + browseId;
  const acct = ownerOf(id);
  // every account's liked songs share one id on YouTube, so other accounts' are kept as "VLLM@…" here
  const other = id.startsWith('VLLM@');
  if (other && !acct) throw new Error('That account is signed out');
  const c = P.parseCollection(await call('browse', { browseId: other ? 'VLLM' : id }, { ttl: 30 * 1000, acct }), id);
  if (acct && c.continuation) owners.set(c.continuation, acct);
  if (other) Object.assign(c, { playlistId: null, owned: false });
  return c;
}
export async function getCollectionMore(token) {
  const acct = owners.get(token) || null;
  const r = P.parseTracksContinuation(await call('browse', { continuation: token }, { acct }));
  if (acct) {
    owners.delete(token);
    if (r.continuation) owners.set(r.continuation, acct);
  }
  return r;
}
/** Loads every track of a playlist/album (follows continuations). */
export async function getAllTracks(browseId, max = 5000) {
  const c = await getCollection(browseId);
  let tracks = [...c.tracks];
  let token = c.continuation;
  while (token && tracks.length < max) {
    const more = await getCollectionMore(token);
    if (!more.tracks.length) break;
    tracks = tracks.concat(more.tracks);
    token = more.continuation;
  }
  return { ...c, tracks, whole: !token };
}

export async function getArtist(id) {
  return P.parseArtist(await call('browse', { browseId: P.normalizeId(id) }, { ttl: 5 * MIN }), id);
}

export async function getBrowse(browseId, params) {
  return P.parseBrowsePage(await call('browse', params ? { browseId, params } : { browseId }, { ttl: 5 * MIN }));
}

export async function search(query, params) {
  return P.parseSearch(await call('search', params ? { query, params } : { query }, { ttl: 2 * MIN }));
}
export async function searchMore(token) {
  return P.parseSearchMore(await call(pagingURL('search', token), {}));
}
export async function suggestions(input) {
  return P.parseSuggestions(await call('music/get_search_suggestions', { input }));
}

export async function getMoods() {
  return P.parseMoods(await call('browse', { browseId: 'FEmusic_moods_and_genres' }, { ttl: 60 * MIN }));
}

/** Watch-next: queue for a playlist / radio for a song, plus lyrics + like info. */
export async function getNext({ videoId, playlistId, radio = false, params } = {}) {
  if (String(videoId || '').startsWith('local:')) throw new Error('a file on this computer');
  const body = { isAudioOnly: true, enablePersistentPlaylistPanel: true };
  if (videoId) body.videoId = videoId;
  if (playlistId) body.playlistId = playlistId;
  if (radio) {
    body.playlistId = playlistId || 'RDAMVM' + videoId;
    body.params = 'wAEB';
  }
  if (params) body.params = params;
  return P.parseNext(await call('next', body, { acct: !radio && !params && playlistId ? ownerOf(playlistId) : null }));
}
export async function getNextMore(playlistId, token) {
  return P.parseNextContinuation(await call('next', { playlistId, continuation: token, isAudioOnly: true, enablePersistentPlaylistPanel: true }, { acct: ownerOf(playlistId) }));
}
/** Radio for a song (videoId) or for a whole playlist ({ playlistId }). */
export async function getRadio(seed, want = 50) {
  const videoId = typeof seed === 'string' ? seed : null;
  const rpl = videoId ? 'RDAMVM' + videoId : 'RDAMPL' + seed.playlistId;
  const first = videoId ? await getNext({ videoId, radio: true }) : await getNext({ playlistId: rpl, params: 'wAEB' });
  let tracks = first.tracks;
  let token = first.continuation;
  while (token && tracks.length < want) {
    const more = await getNextMore(first.playlistId || rpl, token);
    if (!more.tracks.length) break;
    tracks = tracks.concat(more.tracks);
    token = more.continuation;
  }
  return tracks;
}
export async function getPlaylistQueue(playlistId) {
  const n = await getNext({ playlistId });
  let tracks = n.tracks;
  let token = n.continuation;
  let guard = 0;
  while (token && tracks.length < 500 && guard++ < 10) {
    const more = await getNextMore(playlistId, token);
    if (!more.tracks.length) break;
    tracks = tracks.concat(more.tracks);
    token = more.continuation;
  }
  return { tracks, title: n.title };
}

export async function getLyricsYTM(videoId) {
  const n = await getNext({ videoId });
  if (!n.lyricsId) return null;
  return P.parseLyrics(await call('browse', { browseId: n.lyricsId }, { ttl: 60 * MIN }));
}

/** Timed lyrics made for this exact recording (YouTube Music / Musixmatch), or null. */
export async function getTimedLyricsYTM(videoId) {
  const n = await getNext({ videoId });
  if (!n.lyricsId || !bridge.timedLyrics) return null;
  return bridge.timedLyrics(n.lyricsId);
}

export async function getTrackInfo(videoId) {
  const n = await getNext({ videoId });
  return { likeStatus: n.likeStatus, lyricsId: n.lyricsId, track: n.tracks.find((t) => t.videoId === videoId) || n.tracks[0] || null };
}

// ----- library -----
/** Every page of a library list. If a later page fails, the error carries what was read so far. */
async function libraryList(browseId, kind, acct) {
  const first = P.parseLibraryCards(await call('browse', { browseId }, { acct }));
  const seen = new Map(first.items.map((i) => [i.id, i]));
  const list = () => [...seen.values()].filter((i) => i.kind === kind);
  let token = first.continuation;
  for (let page = 0; token && page < 60; page++) {
    let more;
    try {
      more = P.parseLibraryMore(await call(pagingURL('browse', token), {}, { acct }));
    } catch (e) {
      throw Object.assign(e instanceof Error ? e : new Error(String(e)), { partial: list() });
    }
    const before = seen.size;
    for (const i of more.items) if (!seen.has(i.id)) seen.set(i.id, i);
    if (seen.size === before) break;
    token = more.continuation;
  }
  return list();
}
export const getLibraryPlaylists = (acct = null) => libraryList('FEmusic_liked_playlists', 'playlist', acct);
export const getLibraryAlbums = (acct = null) => libraryList('FEmusic_liked_albums', 'album', acct);
export const getLibraryArtists = (acct = null) => libraryList('FEmusic_library_corpus_track_artists', 'artist', acct);
export async function getAccount() {
  return P.parseAccount(await call('account/account_menu', {}));
}

// ----- actions -----
export async function rate(videoId, status) {
  const ep = status === 'LIKE' ? 'like/like' : status === 'DISLIKE' ? 'like/dislike' : 'like/removelike';
  const r = await call(ep, { target: { videoId } });
  forget('VLLM');
  return r;
}
export async function savePlaylist(playlistId, save) {
  const r = await call(save ? 'like/like' : 'like/removelike', { target: { playlistId } }, { acct: ownerOf(playlistId) });
  forget('VL' + bare(playlistId), 'MPRE'); // (an album's page has another id than its playlist)
  return r;
}
export async function addToPlaylist(playlistId, videoIds) {
  const id = playlistId.startsWith('VL') ? playlistId.slice(2) : playlistId;
  const r = await call('browse/edit_playlist', {
    playlistId: id,
    actions: videoIds.map((v) => ({ action: 'ACTION_ADD_VIDEO', addedVideoId: v, dedupeOption: 'DEDUPE_OPTION_SKIP' })),
  }, { acct: ownerOf(id) });
  forget('VL' + id);
  return r;
}
export async function removeFromPlaylist(playlistId, items) {
  const id = playlistId.startsWith('VL') ? playlistId.slice(2) : playlistId;
  const r = await call('browse/edit_playlist', {
    playlistId: id,
    actions: items.map((t) => ({ action: 'ACTION_REMOVE_VIDEO', removedVideoId: t.videoId, setVideoId: t.setVideoId })),
  }, { acct: ownerOf(id) });
  forget('VL' + id);
  return r;
}
export async function createPlaylist(title, description = '', videoIds = [], acct = null) {
  const r = await call('playlist/create', { title, description, privacyStatus: 'PRIVATE', videoIds }, { acct });
  if (acct && r?.playlistId) setOwner(r.playlistId, acct);
  return r?.playlistId;
}
export async function subscribe(channelId, on) {
  const r = await call(on ? 'subscription/subscribe' : 'subscription/unsubscribe', { channelIds: [channelId] });
  forget('"UC'); // artist pages
  return r;
}

// ----- discovery -----
export async function getHomeFiltered(params) {
  return P.parseHome(await call('browse', params ? { browseId: 'FEmusic_home', params } : { browseId: 'FEmusic_home' }, { ttl: 5 * MIN }));
}
export async function getExplore() {
  return P.parseBrowsePage(await call('browse', { browseId: 'FEmusic_explore' }, { ttl: 10 * MIN }));
}
export async function getHistory() {
  return P.parseBrowsePage(await call('browse', { browseId: 'FEmusic_history' }, { ttl: 60 * 1000 }));
}
export async function getRelated(videoId) {
  const n = await getNext({ videoId });
  if (!n.relatedId) return { shelves: [] };
  return P.parseBrowsePage(await call('browse', { browseId: n.relatedId }, { ttl: 30 * MIN }));
}
/** The same search, only for one kind: what the filters above the results ask for. Found by their code, so in every language. */
const KINDS = { songs: /^EgWKAQII/, featured: /^EgeKAQQoADgB/, community: /^EgeKAQQoAEAB/ };
export async function searchKinds(query, kinds) {
  const all = await search(query);
  const lists = await Promise.all(
    kinds.map((k) => {
      const params = all.chips.find((c) => KINDS[k].test(decodeURIComponent(c.params || '')))?.params;
      return params ? search(query, params).then((r) => r.items, () => []) : [];
    }),
  );
  return { all, ...Object.fromEntries(kinds.map((k, i) => [k, lists[i]])) };
}
/** Songs on YouTube Music for a few words, best first. */
export async function searchSongs(query) {
  const r = await searchKinds(query, ['songs']);
  const seen = new Set();
  const top = r.all.top?.kind === 'track' ? [r.all.top] : [];
  return [...top, ...(r.songs.length ? r.songs : r.all.items)].filter((t) => t.videoId && ['track', 'video'].includes(t.kind) && t.available !== false && !seen.has(t.videoId) && seen.add(t.videoId));
}
export function songsFilterParams(searchResult) {
  // by its code, so it's found in every language (the label is only a second try)
  return searchResult?.chips?.find((c) => /^EgWKAQII/.test(c.params || '') || /^songs$/i.test(c.label))?.params || null;
}
