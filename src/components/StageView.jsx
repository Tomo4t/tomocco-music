// Whole-screen lyrics: connects the song's timeline and the listening data to the stage.
import { useEffect, useRef } from 'react';
import { bridge } from '../lib/api.js';
import { onFeatures } from '../lib/audiofx.js';
import { Stage } from '../lib/stage.js';

export function StageView({ rootRef, entry, epoch, nowFn, running, look, title, artist }) {
  const stage = useRef(null);
  const now = useRef(nowFn);
  now.current = nowFn;
  useEffect(() => {
    const st = (stage.current = new Stage(rootRef.current, look, { grab: (on) => bridge.stageGrab?.(on), own: (l) => bridge.stageOwn?.(l) }));
    const offs = [bridge.onLyricsScene?.((s) => st.setScene(s)), bridge.onLyricsSpace?.((s) => st.setSpace(s)), onFeatures((f) => 'o' in f && st.feel(f))];
    return () => (offs.forEach((f) => f?.()), st.destroy(), (stage.current = null));
  }, []);
  useEffect(() => void stage.current?.setPrefs(look), [JSON.stringify(look)]);
  // a new line, a jump in the song, or a break
  const shown = useRef(null);
  useEffect(() => {
    const st = stage.current;
    if (!st) return;
    const jump = shown.current?.epoch !== epoch;
    shown.current = { epoch };
    if (jump) st.clear();
    if (entry?.kind === 'line') st.show(entry, now.current());
    else if (title && (!entry || (entry.kind === 'gap' && entry.intro))) {
      // before the singing starts, or a song without lyrics: introduce the song
      const wait = entry ? 0 : 1500; // (lyrics may still be on their way)
      let out = 0;
      const go = setTimeout(() => {
        const t = Math.max(entry ? entry.t + 0.4 : 0, now.current());
        const words = title.split(' ').filter(Boolean).map((text, i) => ({ text, t: t + 0.3 + i * 0.16 }));
        const by = (artist || '').split(' ').filter(Boolean).map((text, i) => ({ text, t: t + 0.7 + words.length * 0.16 + i * 0.12 }));
        const left = entry ? entry.end - t : 9;
        if (left > 2.5) stage.current?.show({ kind: 'line', text: title, t, words: [...words, ...by].slice(0, 14), sungEnd: t + 3 }, now.current());
        out = setTimeout(() => stage.current?.exitLine(), Math.max(0, Math.min(5200, (left - 0.6) * 1000)));
      }, wait);
      return () => (clearTimeout(go), clearTimeout(out));
    } else st.exitLine();
  }, [entry, epoch, title]);
  useEffect(() => {
    if (!running) return;
    let raf = 0;
    const loop = () => ((raf = requestAnimationFrame(loop)), stage.current?.tick(now.current()));
    loop();
    return () => cancelAnimationFrame(raf);
  }, [running]);
  return (
    <div ref={rootRef} className={'stage' + (look.glow ? ' glow' : '') + (running ? '' : ' paused') + (look.pulse ? ' pulse' : '')} style={{ '--to': look.opacity, '--fxk': look.power }}>
      <i className="st-edge" />
    </div>
  );
}
