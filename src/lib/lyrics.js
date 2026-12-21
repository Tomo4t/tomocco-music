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

export async function getLyrics(track) {
  if (!track?.videoId) return null;
  if (cache.has(track.videoId)) return cache.get(track.videoId);
  const p = (async () => {
    const l = await lrclib(track);
    if (l?.syncedLyrics) return { synced: parseLRC(l.syncedLyrics), plain: l.plainLyrics || null, source: 'LRCLIB' };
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
