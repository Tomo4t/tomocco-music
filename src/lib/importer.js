// Spotify -> YouTube Music importer.
// Reads an Exportify CSV (or Spotify's own data-export JSON), finds each song on YouTube Music,
// then likes it and/or adds it to a playlist. Runs in the background and survives restarts.
import { createStore, loadJSON, saveJSON } from './store.js';
import * as api from './api.js';
import { toast } from './ui.js';
import { library, refreshLibrary, currentMain } from './library.js';

const KEY = 'tm.import.job';

export const importer = createStore({
  job: loadJSON(KEY, null), // { name, items:[{src, status, match, score, alts}], options, pos, phase, startedAt }
  running: false,
});

let stopFlag = false;
let run = 0; // which run is the current one: an older one, still waiting for an answer, stops by itself
let held = false;
/** While the player reloads (maybe as another account) nothing is added, until it's clear who's signed in. */
export const holdImport = () => void (held = true);
export const releaseImport = () => void (held = false);
/** May the import go on adding? Only into the account it was started for. */
async function mayAdd() {
  while (held && !stopFlag) await sleep(200);
  if (stopFlag) return false;
  const job = importer.get().job;
  if (!job) return false;
  if ((job.account?.key || null) === (currentMain()?.key || null)) return true;
  toast(job.account ? `This import belongs to ${job.account.name}. Make that account the main one to go on.` : 'Import paused: the account changed');
  return false;
}
const save = () => {
  const job = importer.get().job;
  // there's room for about 2,500 songs with their alternatives: a bigger import keeps those only where you have to choose
  saveJSON(KEY, job && job.items.length > 1500 ? { ...job, items: job.items.map((it) => (it.status === 'matched' || it.status === 'skipped' ? { ...it, alts: undefined } : it)) } : job);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- file parsing ----------
export function parseCSV(text, sep = ',') {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim()));
}

function col(header, ...names) {
  const h = header.map((x) => x.trim().toLowerCase());
  for (const n of names) {
    const i = h.indexOf(n.toLowerCase());
    if (i >= 0) return i;
  }
  for (const n of names) {
    const i = h.findIndex((x) => x.includes(n.toLowerCase()));
    if (i >= 0) return i;
  }
  return -1;
}

/** Returns [{ title, artists:[..], album, durationSec, isrc }] */
export function parseSpotifyFile(name, text) {
  text = text.replace(/^\uFEFF/, '');
  if (/\.json$/i.test(name) || /^\s*[[{]/.test(text)) {
    const j = JSON.parse(text);
    // Spotify's own export: YourLibrary.json (tracks), Playlist1.json (playlists), StreamingHistory (a log of everything you played)
    const list = Array.isArray(j) ? j : j.playlists ? j.playlists.flatMap((p) => p.items || []) : j.tracks || j.items || j.likedSongs || [];
    const log = list.some((t) => t && ('msPlayed' in t || 'ms_played' in t));
    const seen = new Set();
    const once = (t) => {
      const k = (t.title + '|' + t.artists[0]).toLowerCase();
      return !seen.has(k) && seen.add(k);
    };
    return list
      .filter(Boolean)
      .map((t) => {
        const tr = t.track && typeof t.track === 'object' ? t.track : t;
        const artists = tr.artists ? tr.artists.map((a) => a.name || a) : [tr.artist || tr.artistName || tr.master_metadata_album_artist_name || ''].filter(Boolean);
        return {
          title: tr.name || tr.track || tr.trackName || tr.master_metadata_track_name || tr.title || '',
          artists,
          album: tr.album?.name || tr.album || tr.albumName || '',
          durationSec: Math.round((tr.duration_ms || 0) / 1000) || 0, // (msPlayed is how long you listened, not how long the song is)
          isrc: tr.external_ids?.isrc || '',
        };
      })
      .filter((t) => t.title && (!(log || j.playlists) || once(t)));
  }
  // Excel saves CSV with ; in many countries
  const top = text.slice(0, 5000).split(/\r?\n/)[0].replace(/"[^"]*"/g, '');
  const sep = [',', ';', '\t'].map((c) => [top.split(c).length, c]).sort((a, b) => b[0] - a[0])[0][1];
  const rows = parseCSV(text, sep);
  const header = rows.shift() || [];
  const iT = col(header, 'Track Name', 'Titelname', 'Name', 'Title', 'Titel', 'Song');
  const iA = col(header, 'Artist Name(s)', 'Artist Names', 'Artist Name', 'Artists', 'Artist', 'Künstlername', 'Künstler', 'Interpret');
  const iAl = col(header, 'Album Name', 'Albumname', 'Album');
  const iD = col(header, 'Duration (ms)', 'Track Duration (ms)', 'Duration', 'Titeldauer', 'Dauer');
  const iI = col(header, 'ISRC');
  if (iT < 0) throw new Error("This file doesn't look like a Spotify export (no track name column).");
  return rows
    .map((r) => ({
      title: (r[iT] || '').trim(),
      artists: iA >= 0 ? (r[iA] || '').split(/\s*[,;]\s*/).filter(Boolean) : [],
      album: iAl >= 0 ? (r[iAl] || '').trim() : '',
      durationSec: iD >= 0 ? Math.round((parseFloat(r[iD]) || 0) / (parseFloat(r[iD]) > 10000 ? 1000 : 1)) : 0,
      isrc: iI >= 0 ? (r[iI] || '').trim() : '',
    }))
    .filter((t) => t.title);
}

// ---------- matching ----------
const norm = (s = '') =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s*[([][^)\]]*?\b(feat|ft|with|prod|remaster|version|edit|from)[^)\]]*[)\]]/g, '')
    .replace(/\s+-\s+.*(remaster|version|edit|mix|live).*$/g, '')
    .replace(/&/g, 'and')
    .replace(/[^\p{L}\p{N} ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

function sim(a, b) {
  a = norm(a);
  b = norm(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.85;
  const A = new Set(a.split(' '));
  const B = new Set(b.split(' '));
  let inter = 0;
  A.forEach((x) => B.has(x) && inter++);
  return inter / Math.max(A.size, B.size);
}

function score(src, cand) {
  const t = sim(src.title, cand.title);
  const srcArtists = src.artists.map(norm);
  const candArtists = (cand.artists || []).map((a) => norm(a.name));
  let a = 0;
  for (const sa of srcArtists) for (const ca of candArtists) a = Math.max(a, sa === ca ? 1 : sa && ca && (sa.includes(ca) || ca.includes(sa)) ? 0.8 : 0);
  if (!srcArtists.length) a = 0.6;
  let d = 0.5;
  if (src.durationSec && cand.durationSec) {
    const diff = Math.abs(src.durationSec - cand.durationSec);
    d = diff <= 3 ? 1 : diff <= 8 ? 0.7 : diff <= 20 ? 0.3 : 0;
  }
  const albumBonus = src.album && cand.album?.name && sim(src.album, cand.album.name) > 0.8 ? 0.05 : 0;
  const songBonus = cand.kind === 'track' ? 0.05 : 0;
  return t * 0.5 + a * 0.32 + d * 0.18 + albumBonus + songBonus;
}

let songsParams = null;
async function findOnYTM(src) {
  const q = `${src.title} ${src.artists.slice(0, 2).join(' ')}`.trim();
  if (!songsParams) {
    const first = await api.search(q);
    songsParams = api.songsFilterParams(first) || 'none';
    if (songsParams === 'none') return rank(src, first.items.filter((i) => i.videoId));
  }
  const res = await api.search(q, songsParams === 'none' ? null : songsParams);
  return rank(src, res.items.filter((i) => i.videoId));
}

function rank(src, cands) {
  const scored = cands
    .slice(0, 8)
    .map((c) => ({ c, s: score(src, c) }))
    .sort((a, b) => b.s - a.s);
  return scored;
}

// ---------- job ----------
export function newJob(name, tracks, options) {
  // Spotify lists newest first; import oldest first so the newest end up on top in YouTube Music too.
  const items = [...tracks].reverse().map((src) => ({ src, status: 'pending' }));
  importer.set({ job: { name, items, options, pos: 0, phase: 'match', startedAt: Date.now(), playlistId: null } });
  save();
}

export function clearJob() {
  stopFlag = true;
  run++;
  importer.set({ job: null, running: false });
  save();
}

export function stopJob() {
  stopFlag = true;
}

export function setItem(i, patch) {
  const job = importer.get().job;
  if (!job) return;
  const items = job.items.slice();
  items[i] = { ...items[i], ...patch };
  importer.set({ job: { ...job, items } });
  save();
}

export async function runJob() {
  if (importer.get().running) return;
  stopFlag = false;
  const my = ++run;
  const gone = () => stopFlag || my !== run;
  importer.set({ running: true });
  try {
    // 1) match everything
    let job = importer.get().job;
    for (let i = 0; i < job.items.length; i++) {
      if (gone()) return;
      const it = importer.get().job.items[i];
      if (it.status !== 'pending') continue;
      try {
        const ranked = await findOnYTM(it.src);
        if (my !== run) return;
        const best = ranked[0];
        const alts = ranked.slice(0, 4).map((x) => ({ ...slim(x.c), score: +x.s.toFixed(2) }));
        if (best && best.s >= 0.78) setItem(i, { status: 'matched', match: slim(best.c), score: +best.s.toFixed(2), alts });
        else if (best && best.s >= 0.5) setItem(i, { status: 'review', match: slim(best.c), score: +best.s.toFixed(2), alts });
        else setItem(i, { status: 'missing', alts });
      } catch (e) {
        if (my !== run) return;
        setItem(i, { status: 'pending', error: String(e.message || e) });
        await sleep(3000);
        i--; // retry same one after a pause
        continue;
      }
      importer.set({ job: { ...importer.get().job, pos: i + 1 } });
      await sleep(350);
    }
    if (my !== run) return;
    job = importer.get().job;
    importer.set({ job: { ...job, phase: 'ready' } });
    save();
    toast('Spotify import: matching done. Review and press “Add to YouTube Music”.');
  } finally {
    if (my === run) importer.set({ running: false });
  }
}

function slim(c) {
  return { videoId: c.videoId, title: c.title, artists: c.artists, album: c.album, duration: c.duration, durationSec: c.durationSec, thumb: c.thumb, kind: c.kind };
}

/** 2) apply: like and/or add to a playlist. Only "matched" (and reviewed->matched) items. */
export async function applyJob() {
  if (importer.get().running) return;
  stopFlag = false;
  const my = ++run;
  const gone = () => stopFlag || my !== run;
  const ok = async () => !gone() && (await mayAdd()) && !gone();
  importer.set({ running: true });
  try {
    let job = importer.get().job;
    const { like, playlist, playlistName } = job.options;
    if (job.account === undefined) {
      while (held && !stopFlag) await sleep(200);
      const me = currentMain();
      job = { ...importer.get().job, account: me ? { key: me.key, name: me.name } : null };
      importer.set({ job });
    }
    if (!(await ok())) return;
    job = { ...importer.get().job, phase: 'adding' };
    importer.set({ job });
    save();
    if (playlist && !job.playlistId) {
      const id = await api.createPlaylist(playlistName || 'Liked from Spotify', 'Imported from Spotify with Tomocco Music').catch(() => null);
      if (my !== run) return;
      if (!id) return void toast("Couldn't make the playlist. Press Continue to try again.");
      job = { ...importer.get().job, playlistId: id };
      importer.set({ job });
      save();
    }
    const todo = importer
      .get()
      .job.items.map((it, i) => ({ it, i }))
      .filter(({ it }) => it.status === 'matched' && !it.done);
    // playlist adds in batches of 50 (fast), likes one by one (gentle on YouTube)
    if (playlist && importer.get().job.playlistId) {
      const add = async (list) => {
        const r = await api.addToPlaylist(importer.get().job.playlistId, list.map(({ it }) => it.match.videoId));
        if (r?.status === 'STATUS_FAILED') throw new Error('refused');
        if (my === run) list.forEach(({ i }) => setItem(i, { inPlaylist: true, error: undefined }));
      };
      const left = todo.filter(({ it }) => !it.inPlaylist);
      let tries = 0;
      for (let k = 0; k < left.length; k += 50) {
        if (!(await ok())) return;
        const batch = left.slice(k, k + 50);
        try {
          await add(batch);
          tries = 0;
        } catch {
          if (++tries < 3) {
            await sleep(4000);
            k -= 50;
            continue;
          }
          // one song can spoil the whole batch: one by one, then
          let good = 0;
          let bad = 0;
          for (const x of batch) {
            if (!(await ok())) return;
            try {
              await add([x]);
              good++;
            } catch {
              if (my !== run) return;
              setItem(x.i, { error: 'playlist add failed' });
              if (++bad >= 3 && !good) return void toast("Couldn't add to the playlist. Press Continue to try again.");
            }
            await sleep(300);
          }
          tries = 0;
          if (!good && !importer.get().job.items.some((x) => x.inPlaylist)) return void toast("Couldn't add to the playlist. Press Continue to try again.");
        }
        await sleep(600);
      }
    }
    for (const { it, i } of todo) {
      if (!(await ok())) return;
      if (like) {
        if (!library.get().liked.has(it.match.videoId)) {
          try {
            await api.rate(it.match.videoId, 'LIKE');
            library.get().setLiked(it.match.videoId, true);
          } catch {
            await sleep(5000);
            if (!(await ok())) return;
            try {
              await api.rate(it.match.videoId, 'LIKE');
              library.get().setLiked(it.match.videoId, true);
            } catch {
              if (my !== run) return;
              setItem(i, { error: 'like failed' });
              continue;
            }
          }
          await sleep(700);
        }
      }
      if (!like && playlist && !importer.get().job.items[i].inPlaylist) continue; // (it didn't get anywhere)
      setItem(i, { done: true });
    }
    if (gone()) return;
    importer.set({ job: { ...importer.get().job, phase: 'done', finishedAt: Date.now() } });
    save();
    toast('Spotify import finished');
    refreshLibrary();
  } finally {
    if (my === run) importer.set({ running: false });
  }
}

export function resumeIfNeeded() {
  const job = importer.get().job;
  if (job && job.phase === 'match' && job.items.some((i) => i.status === 'pending')) runJob();
}
