// Hooks that keep line-synced lyrics locked to the singer.
import { useEffect, useMemo, useRef, useState } from 'react';
import { onFeatures } from './audiofx.js';
import { alignWords } from './align.js';
import { getAutoOffset, makeCalibrator, makeRetimer, onRetimeReset } from './lyricsync.js';

export function useAutoOffset(videoId, timeline, manualOff, enabled) {
  const [auto, setAuto] = useState(() => getAutoOffset(videoId));
  const tlRef = useRef(timeline);
  tlRef.current = timeline;
  const manRef = useRef(manualOff);
  manRef.current = manualOff;
  useEffect(() => {
    setAuto(getAutoOffset(videoId));
    if (!enabled || !videoId) return;
    const feed = makeCalibrator(videoId, () => tlRef.current, () => manRef.current, (o) => setAuto(o));
    return onFeatures((f) => 'o' in f && feed(f));
  }, [videoId, enabled]);
  return enabled ? auto : 0;
}

/** Synced lines, re-timed by listening when the file's timing is off. Returns { lines, fixed, n }. */
export function useRetimed(videoId, synced, trusted = false) {
  const [out, setOut] = useState({ lines: synced, fixed: false, n: 0 });
  useEffect(() => {
    if (!videoId || !synced?.length) return setOut({ lines: synced, fixed: false, n: 0 });
    const base = synced.filter((l) => l.text);
    const empties = synced.filter((l) => !l.text);
    let feed;
    const start = () => (feed = makeRetimer(videoId, base, (adj, st) => {
      // keep the file's empty lines (instrumental breaks) where they were, relative to their neighbours
      const merged = [...adj, ...empties].sort((a, b) => a.t - b.t);
      setOut({ lines: merged, fixed: st.fixed, n: st.n });
    }, { trusted }));
    start();
    const off1 = onRetimeReset(videoId, start);
    const off2 = onFeatures((f) => 'o' in f && feed(f));
    return () => (off1(), off2());
  }, [videoId, synced, trusted]);
  return out;
}

// ---------- learned word timing ----------
const WKEY = 'tm.words.';
const LIST = 'tm.wordsList';
const normLine = (x) => String(x || '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
export function readWords(id) {
  try {
    return JSON.parse(localStorage.getItem(WKEY + id) || 'null');
  } catch {
    return null;
  }
}
function saveWords(id, data) {
  try {
    localStorage.setItem(WKEY + id, JSON.stringify(data));
    const list = [id, ...JSON.parse(localStorage.getItem(LIST) || '[]').filter((x) => x !== id)];
    for (const old of list.splice(400)) localStorage.removeItem(WKEY + old); // keep the last 400 songs
    localStorage.setItem(LIST, JSON.stringify(list));
  } catch {}
}

/** Put learned word times into a timeline. Lines that didn't change keep their identity (no flicker). */
export function applyWords(tl, known, off, cache) {
  if (!known) return tl;
  const byText = new Map();
  for (const k of Object.values(known.lines)) if (!byText.has(k.x) || byText.get(k.x).s < k.s) byText.set(k.x, k);
  // is this file always a bit early or late? What the heard lines agree on also goes for the ones still to come
  const ds = Object.values(known.lines).filter((k) => k.s >= 0.7).map((k) => k.d).sort((a, b) => a - b);
  const mid = ds[ds.length >> 1] || 0;
  const spread = ds.map((d) => Math.abs(d - mid)).sort((a, b) => a - b)[ds.length >> 1];
  const always = ds.length >= 4 && spread < 0.09 && Math.abs(mid) > 0.03 ? Math.max(-0.35, Math.min(0.35, mid)) : 0;
  return tl.map((e) => {
    if (e.kind !== 'line' || e.real) return e;
    const x = normLine(e.text);
    const start = e.t - off;
    // this very line if we heard it, else the same words sung elsewhere (a chorus) moved here
    let own = null;
    for (const k of Object.values(known.lines)) if (k.x === x && Math.abs(k.w[0] - start) < 1 && (!own || Math.abs(k.w[0] - start) < Math.abs(own.w[0] - start))) own = k;
    const k = own || byText.get(x);
    if (!k || k.w.length !== e.words.length) {
      if (!always) return e;
      const key = e.t + '|always|' + always;
      const hit = cache.get(e.t + e.text);
      if (hit?.key === key) return hit.e;
      const ne = { ...e, words: e.words.map((w) => ({ ...w, t: Math.min(w.t + always, e.end - 0.05) })) };
      cache.set(e.t + e.text, { key, e: ne });
      return ne;
    }
    const shift = (own ? 0 : start + k.d - k.w[0]) + off;
    const key = e.t + '|' + e.end + '|' + shift.toFixed(3) + '|' + k.w.join();
    const hit = cache.get(e.t + e.text);
    if (hit?.key === key) return hit.e;
    const words = e.words.map((w, i) => ({ ...w, t: Math.min(k.w[i] + shift, e.end - 0.05) }));
    const ne = { ...e, words, learned: own ? 2 : 1, sungEnd: Math.max(e.sungEnd, words[words.length - 1].t + 0.2) };
    cache.set(e.t + e.text, { key, e: ne });
    return ne;
  });
}

/** Listens along, works out when each word was really sung, and hands back the improved timeline. */
export function useLearnedWords(videoId, tl, off = 0) {
  const [known, setKnown] = useState(null);
  const cache = useRef(new Map());
  const ref = useRef({});
  ref.current = { tl, off };
  useEffect(() => {
    cache.current = new Map();
    let data = videoId ? readWords(videoId) : null;
    setKnown(data);
    if (!videoId) return;
    let buf = [];
    let done = new Set();
    return onFeatures((f) => {
      if (!f.q?.length) return;
      const t = f.q[f.q.length - 1][0];
      const last = buf.length ? buf[buf.length - 1][0] : t;
      if (t < last - 0.05 || t > last + 1) ((buf = []), (done = new Set())); // seek or new song
      buf.push(...f.q.filter((x) => Math.abs(x[0] - t) < 1)); // (a jump can leave a few old readings in the batch)
      while (buf.length && buf[0][0] < t - 20) buf.shift();
      const { tl, off } = ref.current;
      for (const e of tl) {
        if (e.kind !== 'line' || e.real || done.has(e.t)) continue;
        const t0 = e.t - off;
        const t1 = e.sungEnd - off;
        if (t < t1 + 0.6 || t > t1 + 3) continue;
        done.add(e.t);
        if (!buf.length || buf[0][0] > t0 - 0.35) continue; // joined in the middle
        const r = alignWords(e.text.split(' ').filter(Boolean), t0, t1, buf, e.end - off);
        if (!r || r.score < 0.6) continue;
        const x = normLine(e.text);
        data = data || { lines: {} };
        const key = Math.round(t0 * 2) + '';
        const old = data.lines[key];
        let w = r.times;
        let c = 1;
        if (old && old.x === x && old.w.length === w.length) {
          // heard before: average the listens, unless they disagree (then keep the clearer one)
          const apart = w.reduce((a, v, i) => a + Math.abs(v - old.w[i]), 0) / w.length;
          if (apart < 0.15) ((c = Math.min(4, old.c + 1)), (w = w.map((v, i) => old.w[i] + (v - old.w[i]) / c)));
          else if (old.s >= r.score) continue;
        }
        data = { lines: { ...data.lines, [key]: { x, c, s: +r.score.toFixed(2), d: +(w[0] - t0).toFixed(3), w: w.map((v) => +v.toFixed(3)) } } };
        saveWords(videoId, data);
        setKnown(data);
      }
    });
  }, [videoId]);
  return useMemo(() => applyWords(tl, known, off, cache.current), [tl, known, off]);
}
