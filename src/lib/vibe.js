// A playlist from a few words. YouTube Music's own version of this only exists in its phone apps, for Premium, so this is ours:
// it asks YouTube Music for playlists and songs that go by those words, and keeps the songs that fit best. Nothing else is asked.
import * as api from './api.js';

const SMALL = new Set('a an and are as at be but by for from i in is it me my of on or some something that the this to with music songs song playlist vibes vibe like'.split(' '));
const plain = (s) => String(s || '').normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f\u064b-\u0652]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const wordsOf = (s) => plain(s).split(' ').filter((w) => w && !SMALL.has(w));
/** The same song again, as a live version, a remaster or an upload by someone else? */
const songKey = (t) => plain(String(t.title).replace(/[([][^)\]]*[)\]]/g, '').replace(/\s[-|].*$/, '')) + '|' + plain(t.artists?.[0]?.name);

/** How well a title goes with the words: 0 to 1. ("rain" counts for "rainy") */
export function fits(title, words) {
  if (!words.length) return 0;
  const have = wordsOf(title);
  const stem = (w) => (w.length > 4 ? w.slice(0, Math.max(4, w.length - 2)) : w);
  return words.filter((w) => have.some((h) => h === w || (w.length > 3 && h.length > 3 && (h.startsWith(stem(w)) || w.startsWith(stem(h)))))).length / words.length;
}

/** Playlists that go by these words, best first. */
export function rankPlaylists(found, words) {
  const seen = new Set();
  return found
    .map(({ item, at, featured }) => ({ item, score: fits(item.title, words) + (featured ? 0.25 : 0) - at * 0.03 }))
    .filter((x) => x.item.kind === 'playlist' && x.item.id && x.score > 0.12 && !seen.has(x.item.id) && seen.add(x.item.id))
    .sort((a, b) => b.score - a.score);
}

/**
 * The songs. sources: [{ tracks, score }]. mix: 'new' | 'both' | 'known' (songs and artists you already have).
 * not: leave these out. shown: rather others than these. Hours-long mixes, doubles and too much of one artist are left out.
 */
export function pick(sources, { size, mix = 'both', known = () => false, not = new Set(), shown = new Set(), random = Math.random }) {
  const all = new Map();
  for (const s of sources)
    s.tracks.forEach((t, i) => {
      if (!t?.videoId || t.available === false || !t.title || (t.kind && !['track', 'video'].includes(t.kind))) return;
      if (t.durationSec && (t.durationSec < 70 || t.durationSec > 600)) return;
      if (/#\s?shorts?/i.test(t.title)) return; // (clips, not songs)
      const key = songKey(t);
      const points = s.score * (1 - Math.min(0.4, i * 0.006));
      const had = all.get(key);
      if (had) had.points += points * 0.6; // (in several lists: it really belongs to this)
      else all.set(key, { t, points, key });
    });
  const ranked = [...all.values()].filter((x) => !not.has(x.t.videoId));
  for (const x of ranked) {
    const yours = known(x.t);
    x.yours = yours;
    if (shown.has(x.t.videoId)) x.points -= 0.6; // ("other songs")
    x.points += (mix === 'known' ? (yours ? 1.2 : 0) : mix === 'new' ? (yours ? -1.2 : 0) : yours ? 0.2 : 0) + (x.t.kind === 'video' ? -0.15 : 0) + random() * 0.35;
  }
  ranked.sort((a, b) => b.points - a.points);
  const perArtist = Math.max(2, Math.ceil(size / 12));
  const count = new Map();
  const out = [];
  const spare = [];
  for (const x of ranked) {
    const who = plain(x.t.artists?.[0]?.name);
    const n = count.get(who) || 0;
    if ((who && n >= perArtist) || (mix === 'new' && x.yours)) spare.push(x);
    else (count.set(who, n + 1), out.push(x.t));
    if (out.length === size) break;
  }
  // (better a few more of one artist than a short list; what you already have comes last when you asked for new songs)
  if (mix === 'new') spare.sort((a, b) => a.yours - b.yours);
  return apart([...out, ...spare.slice(0, Math.max(0, size - out.length)).map((x) => x.t)]);
}
/** Never the same artist twice in a row, as far as that goes. */
function apart(list) {
  const left = [...list];
  const out = [];
  while (left.length) {
    const last = out[out.length - 1]?.artists?.[0]?.name;
    const i = left.findIndex((t) => t.artists?.[0]?.name !== last);
    out.push(left.splice(Math.max(0, i), 1)[0]);
  }
  return out;
}

export const vibeTitle = (text) => {
  const t = String(text).replace(/\s+/g, ' ').replace(/\s*,\s*/g, ', ').trim().slice(0, 80);
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** text: a mood, a moment or keywords (commas between them are fine). Answers { title, tracks, from: [names of the playlists used] }. */
export async function makeVibe(text, opts = {}) {
  const { size = 50, step = () => {} } = opts;
  const whole = text.replace(/[,;+]+/g, ' ').replace(/\s+/g, ' ').trim();
  const words = wordsOf(whole);
  // several keywords: also each on its own, so "rain, piano, sad" isn't only what has all three in its name
  const parts = text.split(/[,;+]/).map((x) => x.trim()).filter(Boolean);
  const asks = [whole, ...(parts.length > 1 ? parts.slice(0, 3) : [])];
  step('search');
  const answers = await Promise.all(asks.map((q, i) => api.searchKinds(q, ['songs', 'featured', 'community']).catch((e) => (i ? null : Promise.reject(e)))));
  const found = answers.flatMap((a, k) => (a ? [...a.featured.map((item, at) => ({ item, at: at + k * 4, featured: true })), ...a.community.map((item, at) => ({ item, at: at + k * 4 })), ...a.all.items.filter((i) => i.kind === 'playlist').map((item, at) => ({ item, at: at + k * 4 }))] : []));
  const lists = rankPlaylists(found, words.length ? words : [plain(whole)]).slice(0, size > 50 ? 7 : 5);
  step('listen');
  const opened = (await Promise.all(lists.map((l) => api.getCollection(l.item.id).then((c) => ({ tracks: c.tracks, score: 0.5 + l.score, name: l.item.title }), () => null)))).filter((x) => x?.tracks.length);
  const sources = [...opened, ...answers.map((a, k) => a && { tracks: a.songs.slice(0, 20), score: 0.8 - k * 0.1 }).filter(Boolean)];
  let tracks = pick(sources, { ...opts, size });
  // too few? what YouTube Music plays after the best ones
  if (tracks.length < size && tracks.length) {
    step('more');
    const more = (await Promise.all(tracks.slice(0, 3).map((t) => api.getRadio(t.videoId, 50).catch(() => [])))).filter((l) => l.length);
    tracks = pick([...sources, ...more.map((l) => ({ tracks: l, score: 0.3 }))], { ...opts, size });
  }
  return { title: vibeTitle(text), tracks, from: opened.map((x) => x.name) };
}
