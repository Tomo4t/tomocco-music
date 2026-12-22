// Lyrics: time-synced from LRCLIB (free, open) when available, otherwise YouTube Music's own lyrics.
import * as api from './api.js';
import { parseLRC } from './lyricsync.js';

const cache = new Map();

const clean = (s = '') => s.replace(/\s*[([](feat|ft|with|prod)[^)\]]*[)\]]/gi, '').replace(/\s*-\s*(remaster|live|official).*$/i, '').trim();

async function lrclib(track, problem) {
  const artist = track.artists?.[0]?.name || '';
  const q = new URLSearchParams({ track_name: clean(track.title), artist_name: artist });
  if (track.album?.name) q.set('album_name', track.album.name);
  if (track.durationSec) q.set('duration', String(track.durationSec));
  try {
    const r = await fetch('https://lrclib.net/api/get?' + q.toString());
    if (r.ok) {
      const j = await r.json();
      if (j.syncedLyrics || j.plainLyrics) return j;
    }
    else if (r.status !== 404) problem();
  } catch {
    problem();
  }
  try {
    const r = await fetch('https://lrclib.net/api/search?' + new URLSearchParams({ track_name: clean(track.title), artist_name: artist }).toString());
    if (r.ok) {
      const list = await r.json();
      const dur = track.durationSec || 0;
      const best = list
        .filter((x) => x.syncedLyrics || x.plainLyrics)
        .sort((a, b) => Math.abs((a.duration || 0) - dur) - Math.abs((b.duration || 0) - dur) || (b.syncedLyrics ? 1 : 0) - (a.syncedLyrics ? 1 : 0))[0];
      if (best && (!dur || Math.abs((best.duration || dur) - dur) < 8)) return best;
    } else if (r.status !== 404) problem();
  } catch {
    problem();
  }
  return null;
}

const norm = (x) => String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/**
 * Line up a word-timed file to the recording's own line timing: find lines with the same words,
 * take the typical gap and shift by it. Returns null if they don't agree (a different version).
 */
export function alignTo(lrc, ytm) {
  const ref = ytm.filter((x) => x.text);
  const src = lrc.map((x, i) => ({ i, n: norm(x.text) })).filter((x) => x.n);
  const rn = ref.map((x) => norm(x.text));
  // longest run of lines both files share, in order (extra or missing lines on either side are fine)
  const N = src.length;
  const M = rn.length;
  const L = Array.from({ length: N + 1 }, () => new Uint16Array(M + 1));
  for (let i = N - 1; i >= 0; i--) for (let k = M - 1; k >= 0; k--) L[i][k] = src[i].n === rn[k] ? L[i + 1][k + 1] + 1 : Math.max(L[i + 1][k], L[i][k + 1]);
  const diffs = [];
  const ends = new Map();
  for (let i = 0, k = 0; i < N && k < M; ) {
    if (src[i].n === rn[k]) {
      diffs.push(ref[k].t - lrc[src[i].i].t);
      if (ref[k].end) ends.set(src[i].i, ref[k].end);
      i++;
      k++;
    } else if (L[i + 1][k] >= L[i][k + 1]) i++;
    else k++;
  }
  // too little in common to prove it's the same song: use the recording's own timing instead
  if (diffs.length < 3 || diffs.length < Math.min(N, M) * 0.5) return null;
  const sorted = [...diffs].sort((a, b) => a - b);
  const med = sorted[sorted.length >> 1];
  const spread = [...diffs.map((d) => Math.abs(d - med))].sort((a, b) => a - b)[diffs.length >> 1];
  if (spread > 0.6) return null; // timings disagree line to line: not the same recording
  const d = Math.abs(med) > 0.08 ? med : 0;
  return lrc.map((x, i) => ({ ...x, t: x.t + d, end: ends.get(i) ?? x.end, words: x.words ? x.words.map((w) => ({ ...w, t: w.t + d })) : x.words }));
}

export async function getLyrics(track) {
  if (!track?.videoId) return null;
  if (cache.has(track.videoId)) return cache.get(track.videoId);
  const isFile = track.videoId.startsWith('local:');
  let failed = false; // no answer (no internet, asked too often), which isn't the same as no lyrics
  const p = (async () => {
    // your own files: remember their lyrics, so they work without internet too
    if (isFile) {
      try {
        const kept = JSON.parse(localStorage.getItem('tm.lyr.' + track.videoId) || 'null');
        if (kept) return kept;
      } catch {}
    }
    // ask both at once (faster), then pick the best timing
    const [t, l] = await Promise.all([api.getTimedLyricsYTM(track.videoId).catch(() => null), lrclib(track, () => (failed = true)).catch(() => null)]);
    const ytm = t?.lines?.some((x) => x.text) ? t.lines : null;
    const timed = l?.syncedLyrics ? parseLRC(l.syncedLyrics) : null;
    const lrc = timed?.length ? timed : null;
    if (l && !l.plainLyrics && !lrc && l.syncedLyrics) l.plainLyrics = l.syncedLyrics; // "synced" without any times
    const plainOf = (ls) => ls.filter((x) => x.text).map((x) => x.text).join('\n');
    // 1) word-by-word timing (some LRCLIB files have it): exact words, lined up to this recording
    if (lrc && lrc.some((x) => x.words)) {
      const w = ytm ? alignTo(lrc, ytm) : lrc;
      if (w) return { synced: w, plain: l.plainLyrics || plainOf(w), source: ytm ? 'LRCLIB words + ' + t.source + ' (timed)' : 'LRCLIB (words)' };
    }
    // 2) timed lyrics made for this exact recording (best line timing)
    if (ytm) return { synced: ytm, plain: plainOf(ytm), source: t.source + ' (timed)' };
    // 3) LRCLIB synced (often right, but sometimes for a different version of the song)
    if (lrc) return { synced: lrc, plain: l.plainLyrics || null, source: 'LRCLIB' };
    let y = null;
    try {
      if (!isFile) y = await api.getLyricsYTM(track.videoId);
    } catch {}
    if (y?.text) return { synced: null, plain: y.text, source: y.source || 'YouTube Music' };
    if (l?.plainLyrics) return { synced: null, plain: l.plainLyrics, source: 'LRCLIB' };
    return { synced: null, plain: null, source: null };
  })();
  cache.set(track.videoId, p);
  p.then((r) => failed && !r?.synced && cache.get(track.videoId) === p && cache.delete(track.videoId)).catch(() => cache.delete(track.videoId)); // ask again next time
  if (isFile)
    p.then((l) => {
      if (l?.synced || l?.plain) localStorage.setItem('tm.lyr.' + track.videoId, JSON.stringify(l));
      else cache.delete(track.videoId); // maybe there was no internet: try again next time
    }).catch(() => {});
  return p;
}
