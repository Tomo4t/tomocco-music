// Lyrics: time-synced from LRCLIB (free, open) when available, otherwise YouTube Music's own lyrics.
import * as api from './api.js';
import { parseLRC } from './lyricsync.js';

const cache = new Map();

const clean = (s = '') => s.replace(/\s*[([](feat|ft|with|prod)[^)\]]*[)\]]/gi, '').replace(/\s*-\s*(remaster|live|official).*$/i, '').trim();

async function lrclib(track) {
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
  } catch {}
  try {
    const r = await fetch('https://lrclib.net/api/search?' + new URLSearchParams({ track_name: clean(track.title), artist_name: artist }).toString());
    if (r.ok) {
      const list = await r.json();
      const dur = track.durationSec || 0;
      const best = list
        .filter((x) => x.syncedLyrics || x.plainLyrics)
        .sort((a, b) => Math.abs((a.duration || 0) - dur) - Math.abs((b.duration || 0) - dur) || (b.syncedLyrics ? 1 : 0) - (a.syncedLyrics ? 1 : 0))[0];
      if (best && (!dur || Math.abs((best.duration || dur) - dur) < 8)) return best;
    }
  } catch {}
  return null;
}

const norm = (x) => String(x || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/**
 * Line up a word-timed file to the recording's own line timing: find lines with the same words,
 * take the typical gap and shift by it. Returns null if they don't agree (a different version).
 */
export function alignTo(lrc, ytm) {
  const ref = ytm.filter((x) => x.text);
  const diffs = [];
  const ends = new Map();
  let j = 0;
  for (let i = 0; i < lrc.length; i++) {
    const n = norm(lrc[i].text);
    if (!n) continue;
    for (let k = j; k < Math.min(ref.length, j + 4); k++) {
      if (norm(ref[k].text) === n) {
        diffs.push(ref[k].t - lrc[i].t);
        if (ref[k].end) ends.set(i, ref[k].end);
        j = k + 1;
        break;
      }
    }
  }
  if (diffs.length < 3) return lrc; // can't compare: trust the word file as it is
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
  const p = (async () => {
    // ask both at once (faster), then pick the best timing
    const [t, l] = await Promise.all([api.getTimedLyricsYTM(track.videoId).catch(() => null), lrclib(track).catch(() => null)]);
    const ytm = t?.lines?.some((x) => x.text) ? t.lines : null;
    const lrc = l?.syncedLyrics ? parseLRC(l.syncedLyrics) : null;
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
      y = await api.getLyricsYTM(track.videoId);
    } catch {}
    if (y?.text) return { synced: null, plain: y.text, source: y.source || 'YouTube Music' };
    if (l?.plainLyrics) return { synced: null, plain: l.plainLyrics, source: 'LRCLIB' };
    return { synced: null, plain: null, source: null };
  })();
  cache.set(track.videoId, p);
  return p;
}
