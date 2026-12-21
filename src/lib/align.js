// Learns when each word is really sung. While a line plays, the player reports how strongly a new sound
// starts in the voice range, moment by moment. Once the line is over we know all of it, so instead of
// guessing word by word we find the set of word starts that fits best overall (dynamic programming):
// on strong sound starts, in order, and with believable word lengths.
import { syllables } from './lyricsync.js';

const DT = 0.02;
const HISS = /^(?:s|z|sh|ch|j|x|c(?=[eiy])|t(?=r|i|u)|ts|f|th)/;
const VOWELS = /[aeiouyà-ÿ]+/g;
/** What a word sounds like, roughly, from its letters: per syllable { on: hissy start?, off: hissy end? }. */
export function sounds(word) {
  const w = String(word).toLowerCase().replace(/[^a-zà-ÿ']/g, '');
  const n = syllables(word);
  const groups = [...w.matchAll(VOWELS)].map((m) => ({ i: m.index, v: m[0] }));
  while (groups.length > n && groups.length > 1) groups.pop(); // silent endings
  const out = [];
  for (let k = 0; k < n; k++) {
    const g = groups[Math.min(k, groups.length - 1)];
    if (!g) {
      out.push({ on: 0, off: 0 });
      continue;
    }
    const prevEnd = k && groups[k - 1] ? groups[k - 1].i + groups[k - 1].v.length : 0;
    const head = w.slice(prevEnd, g.i);
    const tail = w.slice(g.i + g.v.length, groups[k + 1]?.i ?? w.length);
    out.push({ on: HISS.test(head) || /^[^aeiou]?s/.test(head) ? 1 : 0, off: k === n - 1 && /^(?:[a-z]?[szx]|sh|ch|st|ght|ce|se|t|f|th|ge)/.test(tail) ? 1 : 0 });
  }
  return out;
}
/** Tuned against synthetic songs with known word times (see README, "Lyrics that feel the song"). */
export const TUNE = { onset: 1.5, dur: 0.6, start: 0.6, skip: 0.2, back: 0.06, hiss: 0.35 };

/**
 * parts: words (text), t0 / t1: when the line is sung (from the file), next: when the next line starts,
 * samples: [[time, strength, hiss]] covering the line, in song time. Returns { times, score } or null.
 */
export function alignWords(parts, t0, t1, samples, next = Infinity, k = TUNE) {
  // one step per syllable: "beautiful" makes three sounds, and only the first is the word's start
  const units = parts.flatMap((p, i) => {
    const c = syllables(p);
    const snd = sounds(p);
    return Array.from({ length: c }, (_, j) => ({ word: i, snd: snd[j], first: j === 0, w: j ? 0.95 : 1.1, tail: j === c - 1 && /[,.;:!?…]$/.test(p) ? 0.35 : 0 }));
  });
  const n = units.length;
  const from = t0 - 0.4;
  const to = Math.min(t1 + 0.35, next + 0.1);
  const N = Math.round((to - from) / DT);
  if (n < 1 || N < n * 3 || N > 900) return null;
  // onto a fixed grid; note how much of the line we actually heard
  const g = new Float32Array(N).fill(-1);
  for (const [t, v] of samples) {
    const i = Math.round((t - from) / DT);
    if (i >= 0 && i < N) g[i] = Math.max(g[i], v);
  }
  let missing = 0;
  let gap = 0;
  let last = 0;
  for (let i = 0; i < N; i++) {
    if (g[i] < 0) ((g[i] = last * 0.5), gap++, gap > 5 && missing++);
    else ((last = g[i]), (gap = 0));
  }
  if (missing > N * 0.12) return null; // skipped or paused: don't learn from half a line
  // hiss, relative to this line (so the band's own sound cancels out)
  const track = (c) => {
    const x = new Float32Array(N);
    const seen = new Uint8Array(N);
    for (const q of samples) {
      const i = Math.round((q[0] - from) / DT);
      if (i >= 0 && i < N) ((x[i] = q[c] || 0), (seen[i] = 1));
    }
    for (let i = 1; i < N; i++) if (!seen[i]) x[i] = x[i - 1];
    const o = [...x].sort((a, b) => a - b);
    const m = o[N >> 1];
    const r = Math.max(1e-6, (o[Math.floor(N * 0.9)] - o[Math.floor(N * 0.1)]) / 2);
    const sum = new Float32Array(N + 1);
    for (let i = 0; i < N; i++) sum[i + 1] = sum[i] + Math.max(-1.5, Math.min(1.5, (x[i] - m) / r));
    return (a, b) => {
      a = Math.max(0, a);
      b = Math.min(N, b);
      return b > a ? (sum[b] - sum[a]) / (b - a) : 0;
    };
  };
  const hissy = track(2);
  // how well the sound between two starts matches syllable j
  const match = (j, a, b) => {
    const u = units[j].snd;
    const head = Math.min(b, a + 5);
    const tail = Math.max(head, b - 6);
    let v = k.hiss * (u.on ? hissy(a - 1, head) : -0.6 * hissy(a, head));
    v += k.hiss * 0.7 * (u.off ? hissy(tail, b + 1) : -0.4 * hissy(tail, b));
    return v;
  };
  // strength relative to this line: loud lines and soft lines count the same
  const sorted = [...g].sort((a, b) => a - b);
  const mid = sorted[N >> 1];
  const top = Math.max(mid + 1e-6, sorted[Math.floor(N * 0.96)]);
  const s = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const v = Math.max(0, Math.min(1.25, (g[i] - mid) / (top - mid)));
    // only the peak of a rise is a start
    const peak = v >= Math.max(0, (g[i - 1] - mid) / (top - mid) || 0) && v >= ((g[i + 1] - mid) / (top - mid) || 0);
    s[i] = peak ? v : v * 0.35;
  }
  // sound starts nobody claims are suspicious: running total, to price skipping over them
  const loud = new Float32Array(N + 1);
  for (let i = 0; i < N; i++) loud[i + 1] = loud[i] + (s[i] > 0.45 ? s[i] : 0);
  const w = units.map((u, i) => u.w + u.tail + (i === n - 1 ? 0.5 : 0));
  const sum = w.reduce((a, b) => a + b, 0);
  const len = w.map((x) => Math.max(3, ((t1 - t0) * x) / sum / DT)); // expected lengths, in steps
  const cost = (steps, i) => {
    const r = Math.log(steps / len[i]);
    return k.dur * r * r * (r > 0 ? 0.6 : 1); // holding a word is more common than rushing it
  };
  let prev = new Float64Array(N).fill(-Infinity);
  const back = [];
  const s0 = (t0 - from) / DT;
  for (let i = 0; i < N; i++) {
    const d = ((i - s0) * DT) / 0.16;
    prev[i] = k.onset * s[i] - k.start * d * d;
  }
  for (let j = 1; j < n; j++) {
    const cur = new Float64Array(N).fill(-Infinity);
    const bp = new Int16Array(N).fill(-1);
    const lo = 3;
    const hi = Math.min(N, Math.ceil(len[j - 1] * 5) + 10);
    for (let i = j * lo; i < N; i++) {
      let b = -Infinity;
      let bi = -1;
      for (let q = Math.max(0, i - hi); q <= i - lo; q++) {
        if (prev[q] === -Infinity) continue;
        const v = prev[q] + match(j - 1, q, i) - cost(i - q, j - 1) - k.skip * (i - 1 > q + 2 ? loud[i - 1] - loud[q + 2] : 0);
        if (v > b) ((b = v), (bi = q));
      }
      cur[i] = b + k.onset * s[i] * (units[j].first ? 1 : 0.8);
      bp[i] = bi;
    }
    back.push(bp);
    prev = cur;
  }
  const endStep = (t1 - from) / DT;
  let best = -Infinity;
  let at = -1;
  for (let i = 0; i < N; i++) {
    const v = prev[i] + match(n - 1, i, Math.max(i + 4, Math.round(endStep))) - 0.5 * cost(Math.max(2, endStep - i), n - 1) - k.skip * (endStep - 3 > i + 3 ? loud[Math.min(N, Math.round(endStep) - 3)] - loud[i + 3] : 0);
    if (v > best) ((best = v), (at = i));
  }
  if (at < 0) return null;
  const idx = new Array(n);
  for (let j = n - 1; j >= 0; j--) {
    idx[j] = at;
    if (j) at = back[j - 1][at];
    if (at < 0) return null;
  }
  const hit = idx.reduce((a, i) => a + Math.min(1, s[i]), 0) / n; // how many words landed on a real start
  return { times: idx.filter((_, j) => units[j].first).map((i) => from + i * DT - k.back), score: hit };
}
