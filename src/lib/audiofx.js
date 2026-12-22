// Audio-reactive visuals: energy / voice / beat from the hidden player, smoothed into CSS variables.
import { useEffect } from 'react';
import { bridge } from './api.js';
import { setOutputLatency } from './lyricsync.js';

const subs = new Set();
const hitSubs = new Set();
let off = null;
// The player analyses sound a moment before you hear it (speaker / Bluetooth delay).
// Hold each reading back by that much, so beats and words land exactly when you hear them.
function ensure() {
  if (off || !bridge.onAudioFeatures) return;
  off = bridge.onAudioFeatures(feed);
}
/** One reading (from the hidden player, or from your own files). */
export function feed(f) {
  const lat = typeof f.lat === 'number' ? f.lat : 0;
  setOutputLatency(lat);
  if (f.hits) {
    // single hits carry the exact moment they happened; ~35 ms is what the screen needs to show something
    const go = () => hitSubs.forEach((fn) => fn(f));
    const left = lat * 1000 - 35 - (Date.now() - f.at);
    return void (left > 4 ? setTimeout(go, left) : go());
  }
  // hearing a beat takes the analyser ~60 ms and showing it ~35 ms more: that comes off the wait, so it lands on the beat
  const wait = lat * 1000 - 95 - Math.max(0, Date.now() - (f.at || Date.now()));
  if (wait > 8) setTimeout(() => subs.forEach((fn) => fn(f)), wait);
  else subs.forEach((fn) => fn(f));
}
/** Single hits, right when you hear them: { hits: [{ k: 'k' kick | 's' snare | 'h' hi-hat | 'n' note, s: strength 0..1 }], p: pitch 0..1 }. */
export function onHits(fn) {
  ensure();
  hitSubs.add(fn);
  return () => hitSubs.delete(fn);
}
/** Raw features: {e, v, b, t, at} about 25 times a second while something shows lyrics. */
export function onFeatures(fn) {
  ensure();
  subs.add(fn);
  return () => subs.delete(fn);
}

/**
 * Keeps --en (energy), --vo (voice), --beat (decaying pulse) and --mood (recent average energy)
 * on `ref` (0..1). Only composited properties should use them (opacity / transform), so it stays cheap.
 */
export function useAudioReactive(ref, who, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    bridge.audioWant?.(who, true);
    let target = { e: 0, v: 0 };
    let cur = { e: 0, v: 0, beat: 0, mood: 0.35 };
    let lastAt = 0;
    let raf = 0;
    let prevT = 0;
    let avg = 16;
    let slowFor = 0;
    // if this computer can't keep up, drop the heaviest blurs (data-lite, see styles.css)
    const watch = (t) => {
      const dt = t - prevT;
      prevT = t;
      if (!(dt > 0 && dt < 200)) return;
      avg += (dt - avg) * 0.05;
      slowFor = avg > 21 ? slowFor + dt : Math.max(0, slowFor - dt);
      const el = ref.current;
      if (el && slowFor > 1200) (el.dataset.lite = '1'), (slowFor = 1200);
    };
    const set = () => {
      const el = ref.current;
      if (!el) return;
      el.style.setProperty('--en', cur.e.toFixed(3));
      el.style.setProperty('--vo', cur.v.toFixed(3));
      el.style.setProperty('--beat', cur.beat.toFixed(3));
      el.style.setProperty('--mood', cur.mood.toFixed(3));
    };
    const loop = (t) => {
      watch(t);
      const stale = performance.now() - lastAt > 450; // paused / nothing coming: settle down
      const te = stale ? 0 : target.e;
      const tv = stale ? 0 : target.v;
      cur.e += (te - cur.e) * (te > cur.e ? 0.35 : 0.12); // rise fast, fall softly
      cur.v += (tv - cur.v) * 0.25;
      cur.beat *= 0.86;
      set();
      if (stale && cur.e < 0.01 && cur.beat < 0.01) {
        raf = 0;
        return;
      }
      raf = requestAnimationFrame(loop);
    };
    const offF = onFeatures((f) => {
      target = f;
      lastAt = performance.now();
      if (f.b) cur.beat = Math.min(1, 0.55 + f.e * 0.6);
      cur.mood = cur.mood * 0.995 + f.e * 0.005; // ~8 s average
      if (!raf) raf = requestAnimationFrame(loop);
    });
    return () => {
      offF();
      cancelAnimationFrame(raf);
      bridge.audioWant?.(who, false);
    };
  }, [who, enabled]);
}

/** A soft fake groove (for the example text while editing, when nothing is playing). */
export function useFakeGroove(enabled) {
  useEffect(() => {
    if (!enabled) return;
    ensure();
    const t0 = performance.now();
    let lastBeat = 0;
    const iv = setInterval(() => {
      const t = (performance.now() - t0) / 1000;
      const e = 0.45 + 0.3 * Math.sin(t * 0.7) * Math.sin(t * 0.23) + 0.1 * Math.sin(t * 5.1);
      const beat = t - lastBeat > 0.52 ? ((lastBeat = t), 1) : 0;
      const f = { e: Math.max(0, Math.min(1, e)), v: 0.6, b: beat, t, at: Date.now() };
      subs.forEach((fn) => fn(f));
    }, 40);
    return () => clearInterval(iv);
  }, [enabled]);
}
