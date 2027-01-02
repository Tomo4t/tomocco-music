// Spotify-style playback engine: our own queue (context + "next in queue"), shuffle,
// repeat, autoplay radio. Actual audio comes from the hidden YouTube Music player.
import { isPhone } from './phone.js';
import { createStore, loadJSON, saveJSON } from './store.js';
import { bridge } from './api.js';
import * as api from './api.js';
import { sizedThumb } from './parse.js';
import { toast, ui } from './ui.js';
import { library } from './library.js';
import { isLocal, localCmd, onLocalEvent } from './localplayer.js';
import { noteHeard } from './history.js';

// commands go to whichever player has the song: the hidden YouTube Music page, or your own files
let engine = 'ytm';
/** "Block ads" in Settings, also for whoever isn't signed in. */
const tellAds = () => bridge.cmd('blockAds', ui.get().settings.blockAds !== false).catch(() => {});
async function out(name, ...a) {
  if (name === 'load' || name === 'cue') {
    const want = isLocal(a[0]) ? 'local' : 'ytm';
    if (want !== engine) {
      (engine === 'local' ? localCmd('stop') : bridge.cmd('stop')).catch(() => {});
      engine = want;
      if (want === 'local') {
        const s = player.get();
        await localCmd('volume', s.volume);
        await localCmd('mute', s.muted && s.volume > 0);
      } else {
        const s = player.get();
        bridge.cmd('volume', s.volume).catch(() => {});
        bridge.cmd('mute', s.muted && s.volume > 0).catch(() => {});
      }
    }
  }
  return engine === 'local' ? localCmd(name, ...a) : bridge.cmd(name, ...a);
}

const prefs = { volume: 70, muted: false, shuffle: false, smart: false, smartLevel: 3, repeat: 'off', autoplay: true, ...loadJSON('tm.player.prefs', {}) };
// 1.9.3 gave the volume a curve: move the slider so your music sounds exactly as loud as before
if (!prefs.curve) {
  if (loadJSON('tm.player.prefs', null)) prefs.volume = Math.round(Math.sqrt(prefs.volume / 100) * 100);
  prefs.curve = 2;
  saveJSON('tm.player.prefs', prefs);
}

// a phone has its own volume buttons: the app itself always plays at full
if (isPhone) Object.assign(prefs, { volume: 100, muted: false });

export const player = createStore({
  current: null, // track
  from: null, // 'context' | 'queue'
  context: null, // { type, id, title, route }
  contextTracks: [],
  order: [],
  pos: -1,
  userQueue: [],
  shuffle: prefs.shuffle,
  smart: false, // Smart Shuffle active for the current context
  smartWanted: prefs.smart, // user picked Smart Shuffle last time
  smartLevel: prefs.smartLevel, // a suggestion after every N songs
  smartBusy: false,
  repeat: prefs.repeat, // off | all | one
  autoplay: prefs.autoplay,
  volume: prefs.volume,
  muted: prefs.muted,
  status: { state: -1, time: 0, duration: 0, buffered: 0, ad: false },
  playing: false,
  loading: false,
  likeStatus: null,
  notice: null, // YouTube stopped the music and it's your turn: { text, sub, button }
  ready: false,
});

const moreLoaders = new Map(); // context id -> async () => tracks[]
let uid = 1;
const tag = (t) => ({ ...t, _uid: uid++ });

function persistPrefs() {
  const s = player.get();
  saveJSON('tm.player.prefs', { curve: 2, volume: s.volume, muted: s.muted, shuffle: s.shuffle, smart: s.smartWanted, smartLevel: s.smartLevel, repeat: s.repeat, autoplay: s.autoplay });
}
let sessionTimer = null;
/** Write down the queue right now (before a refresh). */
export function flushSession() {
  persistPrefs();
  persistSession(0);
}
/** After a refresh: on with the song, at the second where it was. */
export function resumeAt(r) {
  const s = player.get();
  if (!r || !s.current || s.current.videoId !== r.videoId) return;
  player.set({ status: { ...s.status, state: 5, time: r.time || 0, at: Date.now() } });
  if (r.playing) play();
}
/** Where in the song you are: written down every few seconds while it plays (the queue itself only when it changes). */
let placeAt = 0;
function savePlace() {
  const s = player.get();
  placeAt = Date.now();
  if (s.current) saveJSON('tm.player.place', { videoId: s.current.videoId, time: s.status.time || 0 });
}
function persistSession(wait = 1000) {
  clearTimeout(sessionTimer);
  const go = () => {
    const s = player.get();
    if (!s.current) return;
    let { contextTracks, order, pos } = s;
    if (contextTracks.length > 1000) {
      // a very long list: the 1000 songs around this one, in the order they play
      const from = Math.max(0, Math.min(pos - 200, order.length - 1000));
      const part = order.slice(from, from + 1000);
      const kept = [...part].sort((a, b) => a - b);
      const at = new Map(kept.map((i, k) => [i, k]));
      contextTracks = kept.map((i) => s.contextTracks[i]);
      order = part.map((i) => at.get(i));
      pos = pos < 0 ? pos : pos - from;
    }
    savePlace();
    saveJSON('tm.player.session', {
      current: s.current,
      from: s.from,
      context: s.context,
      contextTracks,
      order,
      pos,
      userQueue: s.userQueue.slice(0, 200),
      time: s.status.time || 0,
    });
  };
  wait ? (sessionTimer = setTimeout(go, wait)) : go();
}

// ---------- handing the music to another of your devices ----------
const clean = (t) => {
  const { videoId, title, artists, album, thumb, duration, durationSec, explicit, smart, autoplay } = t;
  return { videoId, title, artists, album, thumb, duration, durationSec, explicit, smart, autoplay };
};
/** Where the song is at this moment. */
export function placeNow() {
  const { status: st, playing, current } = player.get();
  if (st.of && st.of !== current?.videoId) return 0;
  return playing && st.state === 1 && st.at ? Math.min(st.duration || Infinity, (st.time || 0) + Math.max(0, Date.now() - st.at) / 1000) : st.time || 0;
}
/** The song and what comes after it, for another device. Your own files stay here: it doesn't have them. Null: nothing to hand over. */
export function packSession(max = 500) {
  const s = player.get();
  if (!s.current || isLocal(s.current.videoId)) return null;
  const from = Math.max(0, s.pos - 60);
  const fits = (i) => s.contextTracks[i] && !isLocal(s.contextTracks[i].videoId);
  const part = s.order.slice(from, from + max);
  const pos = s.pos < 0 ? -1 : part.slice(0, s.pos - from + 1).filter(fits).length - 1;
  const mine = part.filter(fits);
  const kept = [...mine].sort((a, b) => a - b);
  const at = new Map(kept.map((i, k) => [i, k]));
  const { type, id, title, playlistId, owned, route } = s.context || {};
  return {
    current: clean(s.current),
    from: s.from,
    context: s.context && { type, id, title, playlistId, owned, route },
    contextTracks: kept.map((i) => clean(s.contextTracks[i])),
    order: mine.map((i) => at.get(i)),
    pos,
    userQueue: s.userQueue.filter((t) => !isLocal(t.videoId)).slice(0, 100).map(clean),
    shuffle: s.shuffle,
    smart: s.smart,
    repeat: s.repeat,
    time: placeNow(),
  };
}
const song = (t) => t && typeof t === 'object' && /^[\w-]{6,20}$/.test(t.videoId) && typeof t.title === 'string';
/** Go on with what another device was playing. False: that wasn't a queue. */
export function takeSession(x, { play: go = true } = {}) {
  if (!x || !song(x.current) || !Array.isArray(x.contextTracks) || !Array.isArray(x.order)) return false;
  const list = x.contextTracks.map((t) => (song(t) ? tag(clean(t)) : null));
  const order = x.order.filter((i) => list[i]);
  const whole = order.length === x.order.length && list.every(Boolean) && x.pos >= -1 && x.pos < order.length;
  const current = (whole && x.from === 'context' && list[order[x.pos]]) || tag(clean(x.current));
  waiting++;
  if (x.context?.id) moreLoaders.delete(x.context.id);
  player.set({
    current,
    from: x.from === 'context' && whole ? 'context' : 'queue',
    context: x.context || null,
    contextTracks: whole ? list : [],
    order: whole ? order : [],
    pos: whole ? x.pos : -1,
    userQueue: (Array.isArray(x.userQueue) ? x.userQueue : []).filter(song).map((t) => tag(clean(t))),
    shuffle: !!x.shuffle,
    smart: !!x.smart,
    repeat: ['all', 'one'].includes(x.repeat) ? x.repeat : 'off',
  });
  persistPrefs();
  loadCurrent({ autoplay: go, startAt: Math.max(0, Number(x.time) || 0) });
  return true;
}

/** Signing out: stop, and forget the queue (your own files may stay). */
export function forgetSession() {
  pause();
  if (isLocal(player.get().current?.videoId)) return;
  clearTimeout(sessionTimer);
  player.set({ current: null, from: null, context: null, contextTracks: [], order: [], pos: -1, userQueue: [], likeStatus: null });
  localStorage.removeItem('tm.player.session');
  localStorage.removeItem('tm.player.place');
}

function shuffled(n, first) {
  const rest = [...Array(n).keys()].filter((i) => i !== first);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return first >= 0 ? [first, ...rest] : rest;
}

function metaFor(t) {
  return {
    title: t.title,
    artist: (t.artists || []).map((a) => a.name).join(', '),
    album: t.album?.name || '',
    artwork: sizedThumb(t.thumb, 544),
  };
}

async function loadCurrent({ autoplay = true, startAt = 0 } = {}) {
  const s = player.get();
  const t = s.current;
  if (!t) return;
  aimed = null;
  player.set({ notice: null, loading: true, likeStatus: library.get().liked.has(t.videoId) ? 'LIKE' : t.likeStatus || null, status: { ...s.status, of: t.videoId, time: startAt, at: Date.now(), duration: t.durationSec || 0, buffered: 0 } });
  try {
    await out(autoplay ? 'load' : 'cue', t.videoId, metaFor(t), startAt);
    player.set({ playing: autoplay });
  } catch (e) {
    // (another song was picked meanwhile, or the player reports the broken file itself: no second message)
    if (player.get().current !== t) return;
    if (isLocal(t.videoId) && e?.name === 'NotSupportedError') player.set({ playing: autoplay });
    else if (e?.name !== 'AbortError') toast("Couldn't play that: " + (e?.message || e));
  }
  player.set({ loading: false });
  persistSession();
  if (isLocal(t.videoId)) return;
  // like status + nicer metadata from YouTube Music
  api
    .getTrackInfo(t.videoId)
    .then((info) => {
      if (player.get().current?.videoId !== t.videoId) return;
      if (info.likeStatus) {
        player.set({ likeStatus: info.likeStatus });
        library.get().setLiked(t.videoId, info.likeStatus === 'LIKE');
      }
      const it = info.track;
      if (it && (!t.album || !t.thumb || !t.durationSec)) {
        player.set({ current: { ...t, album: t.album || it.album, thumb: t.thumb || it.thumb, durationSec: t.durationSec || it.durationSec, duration: t.duration || it.duration } });
      }
    })
    .catch(() => {});
}

function setCurrentFromPos(pos) {
  const s = player.get();
  const idx = s.order[pos];
  const t = s.contextTracks[idx];
  if (!t) return false;
  player.set({ pos, current: t, from: 'context' });
  return true;
}

// ---------------- public API ----------------

/** Play a list of tracks as a "context" (playlist, album, artist top songs, search results...). */
export function playContext(tracks, index = 0, context = null, opts = {}) {
  const list = tracks.filter((t) => t && t.videoId && t.available !== false).map(tag);
  if (!list.length) return toast('Nothing playable here');
  // the row that was clicked, also when the same song is in the list twice (songs that can't play aren't counted)
  let start = index > 0 ? Math.min(list.length - 1, tracks.slice(0, index).filter((t) => t && t.videoId && t.available !== false).length) : 0;
  const shuffle = opts.shuffle ?? player.get().shuffle;
  if (opts.shuffle !== undefined) player.set({ shuffle: opts.shuffle });
  if (opts.randomStart) start = Math.floor(Math.random() * list.length);
  const order = shuffle ? shuffled(list.length, start) : [...list.keys()];
  player.set({ contextTracks: list, order, context, pos: shuffle ? 0 : start, current: list[start], from: 'context', smart: false });
  if (context?.more) moreLoaders.set(context.id, context.more);
  else if (context) moreLoaders.delete(context.id);
  persistPrefs();
  loadCurrent();
  if (shuffle && player.get().smartWanted && canSmart(context)) enableSmart();
}

// ---------------- Smart Shuffle ----------------
// Like Spotify: while shuffling a playlist, mix in fresh songs that fit it.
// Suggestions come from YouTube Music's radio for that playlist and are marked with a sparkle.
export function canSmart(ctx = player.get().context) {
  return !!ctx?.playlistId && ['playlist', 'album', 'mix', 'liked'].includes(ctx.type);
}

export async function enableSmart() {
  const s = player.get();
  const ctx = s.context;
  if (!canSmart(ctx) || s.smartBusy) return;
  player.set({ smartBusy: true, smart: true, smartWanted: true, shuffle: true });
  persistPrefs();
  try {
    // (suggestions that haven't had their turn may be suggested again)
    const heard = new Set(s.order.slice(0, s.pos + 1));
    const known = new Set(s.contextTracks.filter((t, i) => !t.smart || heard.has(i)).map((t) => t.videoId));
    let recs = await api.getRadio({ playlistId: ctx.playlistId }, 60);
    recs = recs.filter((t) => t.videoId && !known.has(t.videoId) && t.available !== false);
    // de-duplicate
    const seen = new Set();
    recs = recs.filter((t) => (seen.has(t.videoId) ? false : seen.add(t.videoId)));
    const cur = player.get();
    if (cur.context?.id !== ctx.id || !cur.smart) return;
    if (!recs.length) {
      toast('No suggestions for this one right now');
      player.set({ smart: false });
      return;
    }
    const base = cur.contextTracks.length;
    const tagged = recs.map((t) => tag({ ...t, smart: true }));
    const recIdx = tagged.map((_, i) => base + i);
    const head = cur.order.slice(0, cur.pos + 1);
    const rest = cur.order.slice(cur.pos + 1).filter((i) => !cur.contextTracks[i]?.smart);
    const every = Math.max(1, cur.smartLevel || 3);
    const mixed = [];
    let r = 0;
    rest.forEach((i, k) => {
      mixed.push(i);
      if ((k + 1) % every === 0 && r < recIdx.length) mixed.push(recIdx[r++]);
    });
    if (!rest.length) mixed.push(...recIdx.slice(0, 10));
    player.set({ contextTracks: cur.contextTracks.concat(tagged), order: head.concat(mixed) });
    toast('Smart Shuffle on — suggestions are marked ✦');
  } catch {
    toast("Couldn't load suggestions");
    player.set({ smart: false });
  } finally {
    player.set({ smartBusy: false });
  }
}

export function disableSmart({ keepShuffle = true } = {}) {
  const s = player.get();
  const head = s.order.slice(0, s.pos + 1);
  const rest = s.order.slice(s.pos + 1).filter((i) => !s.contextTracks[i]?.smart);
  player.set({ smart: false, smartWanted: false, order: head.concat(rest), shuffle: keepShuffle ? s.shuffle : false });
  persistPrefs();
}

export function setSmartLevel(n) {
  player.set({ smartLevel: n });
  persistPrefs();
  if (player.get().smart) {
    disableSmart();
    enableSmart();
  }
}

/** Remove a suggestion from the queue ("not for me"). */
export function dropSuggestion(uidToDrop) {
  const s = player.get();
  const idx = s.contextTracks.findIndex((t) => t._uid === uidToDrop);
  if (idx < 0) return;
  const p = s.order.indexOf(idx);
  if (p <= s.pos) return;
  const order = s.order.slice();
  order.splice(p, 1);
  player.set({ order });
}

/**
 * Add a track to the playlist that's playing (if it's yours) – used for Smart Shuffle suggestions.
 * Returns false when there's no playlist of yours to add to (the UI then shows the playlist picker).
 */
export async function addToCurrentPlaylist(track) {
  const s = player.get();
  const ctx = s.context;
  const t = track || s.current;
  if (!t || !ctx) return false;
  if (ctx.type === 'liked' || ctx.playlistId === 'LM') {
    if (!library.get().liked.has(t.videoId)) await toggleLike(t);
    markAdded(t);
    return true;
  }
  if (!ctx.owned || !ctx.playlistId) return false;
  try {
    await api.addToPlaylist(ctx.playlistId, [t.videoId]);
    markAdded(t);
    toast(`Added to ${ctx.title}`);
    return true;
  } catch {
    toast("Couldn't add it");
    return true;
  }
}

export async function addToPlaylistId(playlistId, title, track) {
  const t = track || player.get().current;
  if (!t) return;
  if (isLocal(t.videoId)) return toast("Files on this computer can't go into YouTube Music playlists");
  try {
    await api.addToPlaylist(playlistId, [t.videoId]);
    if (player.get().context?.playlistId && ('VL' + player.get().context.playlistId === playlistId || player.get().context.playlistId === playlistId)) markAdded(t);
    toast(`Added to ${title || 'playlist'}`);
  } catch {
    toast("Couldn't add to playlist");
  }
}

function markAdded(t) {
  const s = player.get();
  const fix = (x) => (x && x.videoId === t.videoId && x.smart ? { ...x, smart: false, added: true } : x);
  player.set({ contextTracks: s.contextTracks.map(fix), current: fix(s.current) });
}

export function playTrack(track, context = null) {
  playContext([track], 0, context || { type: 'track', id: track.videoId, title: track.title });
}

export async function playRadio(track) {
  toast(`Starting radio for “${track.title}”`);
  try {
    const tracks = await api.getRadio(track.videoId, 50);
    const list = tracks.length ? tracks : [track];
    if (list[0]?.videoId !== track.videoId) list.unshift(track);
    playContext(list, 0, { type: 'radio', id: 'RDAMVM' + track.videoId, title: `${track.title} Radio` }, { shuffle: false });
  } catch (e) {
    toast("Couldn't start radio");
  }
}

/** Play a YT playlist id (mixes, radios, OLAK album playlists) through the watch queue. */
export async function playPlaylistId(playlistId, title, opts = {}) {
  try {
    const { tracks, title: t2 } = await api.getPlaylistQueue(playlistId);
    playContext(tracks, 0, { type: 'mix', id: playlistId, playlistId, title: title || t2 || 'Mix' }, opts);
  } catch {
    toast("Couldn't load that mix");
  }
}

/** Play a card (album / playlist / mix / artist / track). */
export async function playItem(item, opts = {}) {
  if (!item) return;
  if (item.videoId) return playTrack(item);
  if (item.kind === 'mix' && item.playlistId) return playPlaylistId(item.playlistId, item.title, opts);
  if (item.kind === 'artist') {
    const a = await api.getArtist(item.id);
    if (a.shufflePlaylistId) return playPlaylistId(a.shufflePlaylistId, a.name, { shuffle: false });
    return playContext(a.topSongs, 0, { type: 'artist', id: item.id, title: a.name, route: { name: 'artist', id: item.id } }, opts);
  }
  if (item.kind === 'album' || item.kind === 'playlist') {
    try {
      const c = await api.getCollection(item.id);
      if (!c.tracks.length && (c.playlistId || item.playlistId)) return playPlaylistId(c.playlistId || item.playlistId, c.title, opts);
      let token = c.continuation;
      const more = token
        ? async () => {
            if (!token) return [];
            const r = await api.getCollectionMore(token);
            token = r.continuation;
            return r.tracks;
          }
        : null;
      playContext(c.tracks, 0, { type: item.id === 'VLLM' ? 'liked' : c.kind, id: item.id, title: c.title, playlistId: c.playlistId, owned: c.owned, route: { name: c.kind, id: item.id }, more }, opts);
    } catch {
      if (item.playlistId) playPlaylistId(item.playlistId, item.title, opts);
      else toast("Couldn't load that");
    }
  }
}

/** One at a time: whoever needs the songs waits for the same answer. */
let moreComing = null;
const maybeLoadMore = () => (moreComing ??= loadMore().finally(() => (moreComing = null)));
async function loadMore() {
  const s = player.get();
  const loader = s.context && moreLoaders.get(s.context.id);
  if (!loader || (s.order.length - s.pos > 6 && s.contextTracks.length - (s.order[s.pos] ?? 0) > 5)) return;
  try {
    const more = (await loader()).filter((t) => t.available !== false).map(tag);
    if (player.get().context !== s.context) return; // (another list by now)
    if (!more.length) {
      moreLoaders.delete(s.context.id);
      return;
    }
    const cur = player.get();
    const base = cur.contextTracks.length;
    const addIdx = more.map((_, i) => base + i);
    player.set({ contextTracks: cur.contextTracks.concat(more), order: cur.order.concat(cur.shuffle ? shuffled(addIdx.length, -1).map((i) => addIdx[i]) : addIdx) });
  } catch {}
}

let similarComing = null;
const autoplayMore = () => (similarComing ??= loadSimilar().finally(() => (similarComing = null)));
async function loadSimilar() {
  try {
    const s = player.get();
    const seed = s.current || s.contextTracks[s.contextTracks.length - 1];
    if (!seed || isLocal(seed.videoId)) return false;
    const radio = (await api.getRadio(seed.videoId, 30)).filter((t) => t.videoId !== seed.videoId);
    if (!radio.length) return false;
    const cur = player.get();
    if (cur.context !== s.context) return false;
    const known = new Set(cur.contextTracks.map((t) => t.videoId));
    const fresh = radio.filter((t) => !known.has(t.videoId)).map((t) => tag({ ...t, autoplay: true }));
    if (!fresh.length) return false;
    const base = cur.contextTracks.length;
    player.set({ contextTracks: cur.contextTracks.concat(fresh), order: cur.order.concat(fresh.map((_, i) => base + i)) });
    return true;
  } catch {
    return false;
  }
}
/** Similar songs that are waiting after your list go again when you no longer want them. */
function dropSimilar() {
  const s = player.get();
  if (s.current?.autoplay) return;
  const order = s.order.filter((i, k) => k <= s.pos || !s.contextTracks[i]?.autoplay);
  if (order.length !== s.order.length) player.set({ order });
}

// ---------- the next song is ready before this one ends ----------
/** 'on', 'wifi' (a phone: not over mobile data) or 'off'. */
export const readyMode = () => ui.get().settings.ready ?? (isPhone ? 'wifi' : 'on');
function mayGetReady() {
  const mode = readyMode();
  return mode === 'on' || (mode === 'wifi' && ['wifi', 'ethernet'].includes(navigator.connection?.type));
}
/** What plays after this one, as far as it's known. */
export function comingUp() {
  const s = player.get();
  if (s.repeat === 'one' || sleepAtEnd) return null;
  return s.userQueue[0] || s.contextTracks[s.order[s.pos + 1]] || (s.repeat === 'all' && !s.shuffle && s.order.length > 1 ? s.contextTracks[s.order[0]] : null);
}
let ready = { of: null, id: null, n: 0 }; // for which song, which one is ready, and how many were
/** Called with every report of a playing song. It waits until this one has loaded well ahead, so it never takes anything from it. */
function getReady(status) {
  const s = player.get();
  const cur = s.current;
  if (!cur || status.ad || !mayGetReady()) return;
  const dur = status.duration || cur.durationSec || 0;
  const left = dur ? dur - status.time : Infinity;
  const ahead = (status.buffered || 0) - status.time;
  if (!isLocal(cur.videoId) && (status.time < 4 || (ahead < 20 && ahead < left - 1))) return;
  // the list is nearly over: the songs that come after it
  if (left < 60 && !comingUp() && s.repeat === 'off' && !sleepAtEnd && s.autoplay && !similarComing && ready.more !== cur._uid) {
    ready.more = cur._uid;
    return void autoplayMore();
  }
  if (s.context && moreLoaders.has(s.context.id)) maybeLoadMore();
  const t = comingUp();
  if (ready.of !== cur._uid) ready = { of: cur._uid, id: null, n: 0, more: ready.more };
  if (!t || t.videoId === ready.id || t.videoId === cur.videoId || ready.n >= 5) return; // (you're changing the queue around: a few times is enough)
  ready.id = t.videoId;
  ready.n++;
  if (t.thumb) new Image().src = sizedThumb(t.thumb, 544);
  if (!isLocal(t.videoId) && engine === 'ytm') bridge.cmd('preload', t.videoId).catch(() => {});
}

export async function next(auto = false) {
  const s = player.get();
  if (auto && s.repeat === 'one' && s.current) return loadCurrent();
  if (s.userQueue.length) {
    const [t, ...rest] = s.userQueue;
    player.set({ current: t, from: 'queue', userQueue: rest });
    return loadCurrent();
  }
  await maybeLoadMore();
  const s2 = player.get();
  if (s2.pos + 1 < s2.order.length) {
    setCurrentFromPos(s2.pos + 1);
    return loadCurrent();
  }
  if (s2.repeat === 'all' && s2.contextTracks.length) {
    if (s2.shuffle) {
      const keep = s2.contextTracks.map((t, i) => (t.smart ? -1 : i)).filter((i) => i >= 0);
      const sh = shuffled(keep.length, -1).map((i) => keep[i]);
      player.set({ order: sh, smart: false });
    }
    setCurrentFromPos(0);
    return loadCurrent();
  }
  if (s2.autoplay && (await autoplayMore())) {
    setCurrentFromPos(player.get().pos + 1);
    return loadCurrent();
  }
  // end of everything
  player.set({ playing: false });
  out('pause').catch(() => {});
}

export function prev() {
  const s = player.get();
  if ((s.status.time || 0) > 3 || s.from !== 'context' || s.pos <= 0) {
    seek(0);
    if (!s.playing) play();
    return;
  }
  setCurrentFromPos(s.pos - 1);
  loadCurrent();
}

export function play() {
  const s = player.get();
  if (!s.current) return;
  // (the time you were paused is no time in the song: everything counts on from now)
  player.set({ playing: true, notice: null, status: { ...s.status, at: Date.now() } });
  if (s.status.state === 5 || s.status.state === -1 || s.status.state === 0 || !s.status.videoId || s.status.videoId !== s.current.videoId) {
    return loadCurrent({ startAt: s.status.state === 0 ? 0 : s.status.time || 0 });
  }
  out('play').catch(() => {});
}
export function pause() {
  waiting++; // (not waiting for the internet any more)
  const { playing, status: st } = player.get();
  // the last report is up to half a second old: stop where the song really is, not where it was then
  const time = playing && st.state === 1 && st.at ? Math.min(st.duration || Infinity, (st.time || 0) + Math.min(2, (Date.now() - st.at) / 1000)) : st.time;
  player.set({ playing: false, status: { ...st, time, at: Date.now() } });
  out('pause').catch(() => {});
}
// ---------- sleep timer: fade out, pause, put the volume back ----------
let sleepT = null;
let sleepFade = null;
let sleepAtEnd = false;
const sleepEnds = new Set();
export const onSleepEnd = (f) => (sleepEnds.add(f), () => sleepEnds.delete(f));
function endSleep() {
  sleepAtEnd = false;
  sleepEnds.forEach((f) => f());
  bridge.sleepDone?.();
}
export function setSleep(v, fadeMs = 8000) {
  clearTimeout(sleepT);
  if (sleepFade) {
    clearInterval(sleepFade);
    sleepFade = null;
    out('volume', player.get().volume).catch(() => {});
  }
  sleepAtEnd = v === 'song';
  if (!(Number(v) > 0)) return;
  sleepT = setTimeout(() => {
    if (!player.get().playing) return endSleep();
    const t0 = Date.now();
    sleepFade = setInterval(() => {
      const k = (Date.now() - t0) / fadeMs;
      const vol = player.get().volume; // the real setting never changes, only what the player is told
      if (k < 1 && player.get().playing) return out('volume', vol * (1 - k)).catch(() => {});
      clearInterval(sleepFade);
      sleepFade = null;
      pause();
      setTimeout(() => out('volume', player.get().volume).catch(() => {}), 400);
      endSleep();
    }, 200);
  }, Number(v) * 60000);
}
export function togglePlay() {
  player.get().playing ? pause() : play();
}
let aimed = null; // the last jump: until the player gets there, its reports are still about the old place
export function seek(t) {
  const s = player.get();
  aimed = { id: s.current?.videoId, t, at: Date.now(), playing: s.playing };
  player.set({ status: { ...s.status, time: t, at: Date.now() } });
  out('seek', t).catch(() => {});
}
// ---------- dragging the playhead: the song comes along ----------
// One jump at a time: the next one goes out when the player has arrived (jumps that overtake each other
// leave it loading for ever), always to where the playhead is by then.
let scrub = null; // { id, want, sent, at, busy, ended, timer, seen }
const scrubLast = () => (player.get().status.duration || player.get().current?.durationSec || 0) - 1.5; // (not into the next song while you hold it)
function scrubStep() {
  const c = scrub;
  if (!c || c.timer || c.want === c.sent || c.ended) return;
  const wait = (c.busy ? 1500 : 110) - (Date.now() - c.at);
  if (wait > 0) return void (c.timer = setTimeout(() => ((c.timer = 0), c === scrub && scrubStep()), wait));
  c.sent = c.want;
  c.at = Date.now();
  c.busy = true;
  seek(Math.max(0, Math.min(c.want, scrubLast())));
}
function scrubArrived() {
  if (!scrub?.busy) return;
  scrub.busy = false;
  clearTimeout(scrub.timer);
  scrub.timer = 0;
  scrubStep();
}
/** The playhead is being dragged and is at t now. */
export function scrubTo(t) {
  const s = player.get();
  if (!s.current || !Number.isFinite(t)) return;
  if (!scrub || Date.now() - scrub.seen > 30000) scrub = { id: s.current.videoId, sent: null, at: 0, busy: false, ended: false, timer: 0 };
  scrub.seen = Date.now();
  if (scrub.id !== s.current.videoId || s.status.ad) return; // another song by now, or an ad (can't be skipped through)
  scrub.want = t;
  scrubStep();
}
function songOver() {
  if (!sleepAtEnd) return next(true);
  pause();
  endSleep();
}
/** Let go at t. */
export function scrubEnd(t) {
  const c = scrub;
  scrub = null;
  clearTimeout(c?.timer);
  const s = player.get();
  if (!s.current || !Number.isFinite(t) || (c && c.id !== s.current.videoId) || s.status.ad) return;
  // it played to its end while you held it
  if (c?.ended) return void (t >= scrubLast() ? songOver() : loadCurrent({ startAt: t }));
  if (!c || t !== c.sent || t > scrubLast()) seek(Math.max(0, t));
}
let loud = { v: 50, at: 0 }; // where the slider last rested: what unmuting goes back to
export function setVolume(v) {
  v = Math.max(0, Math.min(100, Math.round(v)));
  const { volume, muted } = player.get();
  if (volume > 0 && Date.now() - loud.at > 700) loud.v = volume;
  loud.at = Date.now();
  player.set({ volume: v, muted: v === 0 });
  out('volume', v).catch(() => {});
  if (muted && v > 0) out('mute', false).catch(() => {});
  persistPrefs();
}
export function toggleMute() {
  const m = !player.get().muted;
  player.set({ muted: m });
  out('mute', m).catch(() => {});
  if (!m && player.get().volume === 0) setVolume(loud.v);
  persistPrefs();
}
export function toggleShuffle({ cycle = true } = {}) {
  const s0 = player.get();
  // Spotify cycle: off -> shuffle -> Smart Shuffle -> off
  if (cycle && s0.shuffle && !s0.smart && canSmart(s0.context)) return enableSmart();
  const s = player.get();
  const on = !(s.shuffle || s.smart);
  if (!s.contextTracks.length) {
    player.set({ shuffle: on, smart: false, smartWanted: false });
    return persistPrefs();
  }
  const curIdx = s.order[s.pos] ?? -1; // (during a song from "Next in queue": the one the list goes on from)
  const normal = s.contextTracks.map((t, i) => (t.smart && i !== curIdx ? -1 : i)).filter((i) => i >= 0);
  if (on) {
    const others = normal.filter((i) => i !== curIdx);
    const sh = shuffled(others.length, -1).map((i) => others[i]);
    const order = curIdx >= 0 ? [curIdx, ...sh] : sh;
    player.set({ shuffle: true, smart: false, order, pos: curIdx >= 0 ? 0 : -1 });
  } else {
    player.set({ shuffle: false, smart: false, smartWanted: false, order: normal, pos: normal.indexOf(curIdx) });
  }
  persistPrefs();
}

export function cycleRepeat() {
  const r = player.get().repeat;
  player.set({ repeat: r === 'off' ? 'all' : r === 'all' ? 'one' : 'off' });
  if (r === 'off') dropSimilar();
  persistPrefs();
}
export function setAutoplay(on) {
  player.set({ autoplay: on });
  if (!on) dropSimilar();
  persistPrefs();
}

export function addToQueue(tracks) {
  const list = (Array.isArray(tracks) ? tracks : [tracks]).filter((t) => t?.videoId).map(tag);
  if (!list.length) return;
  const s = player.get();
  if (!s.current) {
    player.set({ current: list[0], from: 'queue', userQueue: list.slice(1) });
    loadCurrent();
  } else player.set({ userQueue: s.userQueue.concat(list) });
  toast(list.length === 1 ? 'Added to queue' : `Added ${list.length} songs to queue`);
  persistSession();
}
export function playNext(tracks) {
  const list = (Array.isArray(tracks) ? tracks : [tracks]).filter((t) => t?.videoId).map(tag);
  if (!list.length) return;
  const s = player.get();
  if (!s.current) return addToQueue(list);
  player.set({ userQueue: list.concat(s.userQueue) });
  toast('Playing next');
  persistSession();
}
export function removeFromQueue(uidToRemove) {
  player.set({ userQueue: player.get().userQueue.filter((t) => t._uid !== uidToRemove) });
}
export function clearQueue() {
  player.set({ userQueue: [] });
}
export function jumpToQueue(uidTo) {
  const s = player.get();
  const i = s.userQueue.findIndex((t) => t._uid === uidTo);
  if (i < 0) return;
  player.set({ current: s.userQueue[i], from: 'queue', userQueue: s.userQueue.slice(i + 1) });
  loadCurrent();
}
/** This song now; after it your list goes on where it was. */
export function playNow(track) {
  const s = player.get();
  if (!s.contextTracks.length) return playTrack(track);
  player.set({ current: tag(track), from: 'queue' });
  loadCurrent();
}
export function jumpToContext(posInOrder) {
  if (setCurrentFromPos(posInOrder)) loadCurrent();
}
export function upcoming(limit = 50) {
  const s = player.get();
  return s.order.slice(s.pos + 1, s.pos + 1 + limit).map((i, k) => ({ track: s.contextTracks[i], pos: s.pos + 1 + k }));
}

export async function toggleLike(track) {
  const t = track || player.get().current;
  if (!t) return;
  if (isLocal(t.videoId)) return toast("That's a file on this computer, so it can't be liked on YouTube Music");
  const liked = library.get().liked.has(t.videoId) || (player.get().current?.videoId === t.videoId && player.get().likeStatus === 'LIKE');
  const want = liked ? 'INDIFFERENT' : 'LIKE';
  library.get().setLiked(t.videoId, !liked);
  if (player.get().current?.videoId === t.videoId) player.set({ likeStatus: want });
  try {
    await api.rate(t.videoId, want);
    toast(want === 'LIKE' ? 'Added to Liked Music' : 'Removed from Liked Music');
  } catch {
    library.get().setLiked(t.videoId, liked);
    if (player.get().current?.videoId === t.videoId) player.set({ likeStatus: liked ? 'LIKE' : 'INDIFFERENT' });
    toast("Couldn't update Liked Music");
  }
}

// ---------- what you heard ----------
let heard = { uid: null, from: 0, noted: false };
/** A song counts as played after ten seconds (a short one: half of it). */
function heardIt(t, time) {
  if (heard.uid !== t._uid) heard = { uid: t._uid, from: time, noted: false };
  else if (time < heard.from) heard.from = time; // (started over, or jumped back)
  if (heard.noted || time - heard.from < Math.min(10, (t.durationSec || 20) / 2)) return;
  heard.noted = true;
  noteHeard(t);
}

// ---------------- events from the hidden player ----------------
let errorSkips = 0;
let waiting = 0;
/** Does YouTube Music answer? (a PC on Wi-Fi counts as online, also when nothing gets through) */
const reachable = async () => navigator.onLine !== false && (await bridge.reachable?.().catch(() => true)) !== false;
/** The internet went away: stop here, and go on with this song when it's back (for ten minutes). */
async function waitForNet(t) {
  const my = ++waiting;
  const time = player.get().status.time || 0;
  const until = Date.now() + 600000;
  player.set({ playing: false });
  toast("No internet. The song goes on when it's back");
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, 5000));
    if (my !== waiting || player.get().current !== t || player.get().playing) return; // you did something else
    if (await reachable()) return void (my === waiting && player.get().current === t && !player.get().playing && loadCurrent({ startAt: time }));
  }
}
function skipBad(t) {
  if (errorSkips++ < 5) {
    toast(`Can't play “${t.title || 'this track'}” — skipping`);
    setTimeout(() => player.get().current?.videoId === t.videoId && player.get().playing && next(), 800); // (unless you picked another one, or paused)
  } else {
    errorSkips = 0;
    player.set({ playing: false });
    toast(`Can't play “${t.title || 'this track'}” or the songs before it`);
  }
}
let resumed = 0;
let goOnLater = 0;
let rescue = { id: null, time: 0, n: 0 };
let givenUp = 0; // songs in a row that couldn't be saved
/** The song got stuck: load it again where it was, then with a fresh player, and only then leave it. */
async function unstick(t, at) {
  const s = player.get();
  if (!s.playing || scrub) return;
  // (right after loading, the player may say 0 while it's really on its way to the old place)
  const time = at > 0 || rescue.id !== t.videoId ? at : rescue.time;
  const dur = s.status.duration || t.durationSec || 0;
  if (dur && time > dur - 3) return songOver();
  // it played on for a while since the last time: that worked, so this is a new problem
  if (rescue.id !== t.videoId || time > rescue.time + 10 || time < rescue.time - 10) rescue = { id: t.videoId, time, n: 0 };
  const n = ++rescue.n;
  const ok = await reachable();
  const now = player.get();
  if (now.current !== t || !now.playing) return;
  if (!ok) return void ((rescue.n = 0), waitForNet(t));
  if (n === 1) return void loadCurrent({ startAt: time });
  if (n === 2 && bridge.reloadPlayer) {
    player.set({ status: { ...now.status, time, at: Date.now() } });
    resumed = 0; // ("ready" goes on with the song)
    return void bridge.reloadPlayer();
  }
  rescue = { id: null, time: 0, n: 0 };
  if (sleepAtEnd) return songOver();
  if (++givenUp < 2) {
    toast(`“${t.title || 'This song'}” stopped loading. On to the next one`);
    return void next();
  }
  givenUp = 0;
  pause();
  toast('YouTube Music keeps stopping songs partway. Press Refresh, or sign in again');
}
export function initPlayer() {
  onLocalEvent((e) => engine === 'local' && onPlayerEvent(e));
  bridge.onYtmEvent((e) => (engine === 'ytm' || e.type === 'eq') && onPlayerEvent(e));
  function onPlayerEvent({ type, data }) {
    if (type === 'status') {
      const s = player.get();
      if (!data?.ready) return;
      const mine = s.current && data.videoId === s.current.videoId;
      // just jumped: a report from before it would pull the playhead back for a moment
      const jump = aimed && mine && aimed.id === data.videoId && Date.now() - aimed.at < 1500 ? aimed : (aimed = null);
      const there = !jump || Math.abs(data.time - jump.t) < 1.5;
      if (there && data.state !== 3) scrubArrived();
      // `of`: the song this position belongs to (the player may still be reporting the last one)
      const status = { ...data, of: mine ? data.videoId : s.status.of, buffered: mine ? data.buffered : 0, time: mine ? data.time : s.status.time, duration: mine && data.duration ? data.duration : s.current?.durationSec || data.duration };
      if (!there) Object.assign(status, { time: s.status.time, at: s.status.at });
      const patch = { status, ready: true };
      // (a jump while paused loads for a moment too: that isn't playing)
      if (mine && (data.state === 1 || (data.state === 3 && !(jump || scrub))) && !s.playing && !data.ad) patch.playing = true;
      // (held: YouTube's page paused it, not you. It goes on in a moment)
      if (mine && data.state === 2 && s.playing && !s.loading && !data.held) patch.playing = false;
      if (mine && data.state === 1) errorSkips = 0;
      if (mine && data.state === 1 && s.notice && !s.notice.ask) patch.notice = null;
      player.set(patch);
      if (mine && data.state === 1 && Date.now() - placeAt > 4000) savePlace();
      if (mine && data.state === 1 && !data.ad) (heardIt(s.current, data.time), getReady(status));
    } else if (type === 'ended') {
      givenUp = 0;
      if (scrub && data?.videoId === scrub.id) return void (scrub.ended = true); // you're holding the playhead: what's next is up to you
      if (sleepAtEnd || data?.videoId === player.get().current?.videoId) songOver();
    } else if (type === 'stalled') {
      const t = player.get().current;
      if (t && data?.videoId === t.videoId) unstick(t, data.time || 0);
    } else if (type === 'asking') {
      // YouTube wants to know whether anyone is still there. That's for you to answer, not for the app
      if (data?.videoId === player.get().current?.videoId) player.set({ notice: { ask: true, text: 'Still listening?', sub: 'YouTube Music wants to know before it plays on.', button: 'Keep playing' } });
    } else if (type === 'paused') {
      if (data?.on || data?.videoId !== player.get().current?.videoId) return;
      player.set({ playing: false, notice: { text: 'YouTube paused the music', sub: data.said || 'It did so a few times in a row.', button: 'Play' } });
    } else if (type === 'error') {
      const t = player.get().current;
      if (!t || (data?.videoId && data.videoId !== t.videoId)) return; // about a song you've already left
      if (isLocal(t.videoId)) return skipBad(t);
      // the player itself failed (not: this song isn't allowed) in the middle of a song: that can be saved
      if (data?.code === 5 && player.get().playing && (player.get().status.time || 0) > 5) return void unstick(t, player.get().status.time);
      // no internet? Then there's no use in trying the next songs
      reachable().then((ok) => player.get().current === t && (ok ? skipBad(t) : waitForNet(t)));
    } else if (type === 'remote') {
      const a = data?.action;
      if (a === 'play') play();
      else if (a === 'pause') pause();
      else if (a === 'next') next();
      else if (a === 'prev') prev();
      else if (a === 'seek') seek(data.time || 0);
    } else if (type === 'eq') {
      if (data && data.ok === false) import('./eq.js').then((m) => m.eqFailed(data));
    } else if (type === 'ready') {
      const s = player.get();
      tellAds(); // (first, so it counts for the song that's loaded below)
      import('./eq.js').then((m) => m.restoreEq());
      out('volume', s.volume).catch(() => {});
      out('mute', s.muted && s.volume > 0).catch(() => {});
      // the player started over in the middle of a song (reloaded, another account, crashed): on with it
      if (data?.fresh && engine === 'ytm' && s.playing && s.current && !s.loading && !isLocal(s.current.videoId)) {
        const goOn = () => {
          resumed = Date.now();
          loadCurrent({ startAt: player.get().status.time || 0 });
        };
        // (twice within a minute: not at once, so it can't go round in circles, but not never either)
        const wait = resumed + 60000 - Date.now();
        clearTimeout(goOnLater);
        if (wait <= 0) goOn();
        else goOnLater = setTimeout(() => engine === 'ytm' && player.get().playing && player.get().current === s.current && player.get().status.state !== 1 && goOn(), wait);
      }
    }
  }

  tellAds();

  // restore last session (paused, like Spotify)
  const sess = loadJSON('tm.player.session', null);
  const place = loadJSON('tm.player.place', null);
  if (sess?.current) {
    player.set({
      current: sess.current,
      from: sess.from,
      context: sess.context,
      contextTracks: sess.contextTracks || [],
      order: sess.order || [],
      pos: sess.pos ?? -1,
      userQueue: sess.userQueue || [],
      status: { state: 5, of: sess.current.videoId, time: (place?.videoId === sess.current.videoId ? place.time : sess.time) || 0, duration: sess.current.durationSec || 0 },
      likeStatus: sess.current.likeStatus || null,
    });
    uid = Math.max(uid, ...[sess.current, ...(sess.contextTracks || []), ...(sess.userQueue || [])].map((t) => t?._uid || 0)) + 1;
  }

  // from here on, every change of song or queue is written down
  const parts = () => {
    const s = player.get();
    return [s.current, s.contextTracks, s.order, s.pos, s.userQueue];
  };
  let was = parts();
  player.subscribe(() => {
    const now = parts();
    if (now.every((x, i) => x === was[i])) return;
    was = now;
    persistSession();
  });
  window.addEventListener('pagehide', () => persistSession(0));
}
