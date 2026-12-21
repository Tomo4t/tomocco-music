// Hooks that keep line-synced lyrics locked to the singer.
import { useEffect, useRef, useState } from 'react';
import { onFeatures } from './audiofx.js';
import { getAutoOffset, makeCalibrator, makeRetimer } from './lyricsync.js';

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
    const feed = makeRetimer(videoId, base, (adj, st) => {
      // keep the file's empty lines (instrumental breaks) where they were, relative to their neighbours
      const merged = [...adj, ...empties].sort((a, b) => a.t - b.t);
      setOut({ lines: merged, fixed: st.fixed, n: st.n });
    }, { trusted });
    return onFeatures((f) => 'o' in f && feed(f));
  }, [videoId, synced, trusted]);
  return out;
}
