// Auto-sync: when a song only has plain lyrics, follow the singing (voice activity from the
// audio) to time each line as it plays, and remember those times for next time.
import { useEffect, useRef, useState } from 'react';
import { onFeatures } from './audiofx.js';

const KEY = (id) => 'tm.autosync.' + id;
export function plainToLines(plain) {
  return String(plain || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^\[.*\]$/.test(l) && !/^\(.*\)$/.test(l)); // drop [Chorus] / (instrumental) tags
}
function load(id) {
  try {
    return JSON.parse(localStorage.getItem(KEY(id)) || 'null');
  } catch {
    return null;
  }
}
function save(id, data) {
  try {
    localStorage.setItem(KEY(id), JSON.stringify(data));
  } catch {}
}

/** Returns { lines: [{t, text}] known so far, auto: true } or null when not in use. */
export function useAutoSync(videoId, plain, enabled) {
  const [lines, setLines] = useState(null);
  const st = useRef(null);
  useEffect(() => {
    if (!enabled || !videoId || !plain) {
      setLines(null);
      return;
    }
    const texts = plainToLines(plain);
    if (!texts.length) return setLines(null);
    const saved = load(videoId);
    const times = saved && saved.n === texts.length ? saved.times.slice() : new Array(texts.length).fill(null);
    const emit = () => setLines(texts.map((text, i) => ({ t: times[i], text })).filter((l) => l.t != null));
    st.current = { active: false, quietFor: 0, lastT: 0, phraseStart: 0 };
    emit();
    const next = () => times.findIndex((x) => x == null);
    const prevTime = (i) => {
      for (let k = i - 1; k >= 0; k--) if (times[k] != null) return times[k];
      return -1;
    };
    const assign = (i, t) => {
      times[i] = Math.max(0, +(t - 0.06).toFixed(2));
      save(videoId, { n: texts.length, times });
      emit();
    };
    const off = onFeatures((f) => {
      const s = st.current;
      const dt = Math.max(0, Math.min(0.2, f.t - s.lastT));
      const jumped = Math.abs(f.t - s.lastT) > 1.5;
      s.lastT = f.t;
      if (jumped) return (s.active = false), (s.quietFor = 0);
      const i = next();
      if (i < 0) return; // all lines known
      const singing = s.active ? f.v > 0.22 && f.e > 0.08 : f.v > 0.42 && f.e > 0.14;
      if (singing && !s.active) {
        // a new phrase starts after a pause -> next line (if the previous line had time to be sung)
        const pt = prevTime(i);
        const need = i > 0 ? Math.max(1.1, texts[i - 1].length * 0.05) : 0;
        if (pt < 0 || f.t - pt >= need) assign(i, f.t);
        s.active = true;
        s.phraseStart = f.t;
        s.quietFor = 0;
      } else if (singing) {
        s.quietFor = 0;
        // one long phrase can hold several lines: move on when this line has clearly been sung
        const pt = prevTime(i);
        if (pt >= 0 && i > 0 && f.t - pt > texts[i - 1].length * 0.085 + 1.4) assign(i, f.t);
      } else if (s.active) {
        s.quietFor += dt;
        if (s.quietFor > 0.32) s.active = false;
      }
    });
    return off;
  }, [videoId, plain, enabled]);
  return lines ? { lines, auto: true } : null;
}

export function clearAutoSync(videoId) {
  try {
    localStorage.removeItem(KEY(videoId));
  } catch {}
}
