// Hook: keeps line-synced lyrics locked to the singer (see makeCalibrator).
import { useEffect, useRef, useState } from 'react';
import { onFeatures } from './audiofx.js';
import { getAutoOffset, makeCalibrator } from './lyricsync.js';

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
