// Whole-screen lyrics: connects the song's timeline and the listening data to the stage.
import { useEffect, useRef, useState } from 'react';
import { bridge } from '../lib/api.js';
import { onFeatures, onHits } from '../lib/audiofx.js';
import { BeatShow } from '../lib/beatshow.js';
import { coverHues } from '../lib/color.js';
import { sizedThumb } from '../lib/parse.js';
import { LOOKS, loadLooks } from '../lib/looks.js';
import { Stage } from '../lib/stage.js';

/** How much of the beat show there is right now: all of it without words, a lot in a break, little or none under the singing. */
function beatAmount(mode, entry, wordless) {
  if (mode === 'off') return 0;
  if (wordless) return 1;
  if (entry?.kind === 'line') return mode === 'always' ? 0.45 : 0;
  if (entry?.kind === 'end') return 1;
  if (entry?.kind === 'gap' && entry.end - entry.t > 4) return 0.85;
  return mode === 'always' ? 0.45 : 0;
}

export function StageView({ rootRef, wordless, entry, epoch, nowFn, running, look, title, artist }) {
  const stage = useRef(null);
  const now = useRef(nowFn);
  now.current = nowFn;
  useEffect(() => {
    const st = (stage.current = new Stage(rootRef.current, look, { grab: (on) => bridge.stageGrab?.(on), own: (l) => bridge.stageOwn?.(l) }));
    const offs = [bridge.onLyricsScene?.((s) => st.setScene(s)), bridge.onLyricsSpace?.((s) => st.setSpace(s)), onFeatures((f) => 'o' in f && st.feel(f)), onHits((f) => st.beat.hits(f))];
    return () => (offs.forEach((f) => f?.()), st.destroy(), (stage.current = null));
  }, []);
  useEffect(() => void stage.current?.setPrefs(look), [JSON.stringify(look)]);
  // the beat show comes in when the words stop, and bows out just before they're back
  const beats = look.beats;
  useEffect(() => {
    const st = stage.current;
    const amount = beatAmount(beats, entry, wordless);
    st?.beat.set(amount);
    if (entry?.kind !== 'gap' || amount < 0.6) return;
    const out = setTimeout(() => stage.current?.beat.set(beats === 'always' ? 0.45 : 0), Math.max(0, (entry.end - now.current() - 0.9) * 1000));
    return () => clearTimeout(out);
  }, [entry, epoch, wordless, beats, running]);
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
    let raf = 0;
    if (!running) {
      // paused: the bars sink and everything fades, then it rests
      const until = performance.now() + 2500;
      const rest = (t) => {
        const b = stage.current?.beat;
        if (b?.awake && t < until) ((raf = requestAnimationFrame(rest)), b.frame(t));
      };
      raf = requestAnimationFrame(rest);
      return () => cancelAnimationFrame(raf);
    }
    const loop = (t) => {
      raf = requestAnimationFrame(loop);
      const st = stage.current;
      if (!st) return;
      st.tick(now.current());
      if (st.beat.awake) st.beat.frame(t || performance.now());
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [running]);
  return (
    <div ref={rootRef} className={'stage' + (look.glow ? ' glow' : '') + (running ? '' : ' paused') + (look.pulse ? ' pulse' : '')} style={{ '--to': look.opacity, '--fxk': look.power }}>
      <i className="st-edge" />
    </div>
  );
}

/** The beat show inside the app: fills its parent, in the colours of the song's cover. */
export function BeatPanel({ track, dark = true, playing = true }) {
  const ref = useRef(null);
  const on = useRef(playing);
  const wake = useRef(null);
  on.current = playing;
  useEffect(() => void (playing && wake.current?.()), [playing]);
  const [hues, setHues] = useState([]);
  const h = useRef([]);
  h.current = hues;
  useEffect(() => {
    let live = true;
    coverHues(track?.thumb ? sizedThumb(track.thumb, 120) : null).then((x) => live && setHues(x));
    return () => (live = false);
  }, [track?.thumb]);
  useEffect(() => {
    const el = ref.current;
    loadLooks();
    const names = Object.keys(LOOKS);
    // every song keeps its own style
    const look = names[[...String(track?.videoId || 'x')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % names.length];
    const show = new BeatShow(el, {
      size: () => ({ w: el.clientWidth, h: el.clientHeight }),
      hues: () => {
        const [a = 12, b = (a + 40) % 360, c = (a + 180) % 360] = h.current;
        return [a, b, c].map((x) => ({ h: x, C: 0.2 }));
      },
      dark: () => dark,
      look: () => look,
      // the kick beats behind the title, the rest plays below it
      spots: () => {
        const flip = Math.random() < 0.5;
        return [[0.5, 0.36], [0.2, 0.7], [0.8, 0.68]].map(([x, y]) => ({ x: el.clientWidth * (flip ? 1 - x : x), y: el.clientHeight * y, r: Math.min(el.clientWidth, el.clientHeight) * 0.26, calm: true }));
      },
    });
    show.set(1);
    const offs = [onFeatures((f) => 'o' in f && show.level(f)), onHits((f) => show.hits(f))];
    const xy = (e) => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    const host = el.parentElement;
    const down = (e) => show.click(...xy(e));
    const move = (e) => show.pointer(...xy(e), e.movementX, e.movementY);
    host.addEventListener('pointerdown', down);
    host.addEventListener('pointermove', move);
    let raf = 0;
    // paused: it fades (styles.css), then stops drawing until the music goes on
    let pausedAt = 0;
    const loop = (t) => {
      if (on.current) pausedAt = 0;
      else pausedAt ||= t;
      raf = pausedAt && t - pausedAt > 600 ? 0 : requestAnimationFrame(loop);
      if (raf && !document.hidden) show.frame(t);
    };
    raf = requestAnimationFrame(loop);
    wake.current = () => (raf ||= requestAnimationFrame(loop));
    return () => {
      wake.current = null;
      cancelAnimationFrame(raf);
      offs.forEach((f) => f());
      host.removeEventListener('pointerdown', down);
      host.removeEventListener('pointermove', move);
      show.destroy();
    };
  }, [track?.videoId, dark]);
  return <div className={'beatpanel' + (playing ? '' : ' rest')} ref={ref} aria-hidden />;
}

/** A small row of bars that moves with the song, for the lyrics bar when there are no words. */
export function BeatLine() {
  const ref = useRef(null);
  useEffect(() => {
    const bars = [...ref.current.children];
    const n = bars.length;
    const v = new Float32Array(n);
    let to = null;
    let at = 0;
    let bump = 0;
    let raf = 0;
    let last = 0;
    const draw = (t) => {
      const dt = Math.min(0.05, (t - (last || t)) / 1000);
      last = t;
      const quiet = performance.now() - at > 450;
      bump *= Math.exp(-dt * 7);
      let top = 0;
      for (let i = 0; i < n; i++) {
        // deep in the middle, high to the sides
        const k = Math.abs(i - (n - 1) / 2) / ((n - 1) / 2);
        const x = quiet || !to ? 0 : to[Math.round(k * 25)] / 99;
        v[i] += (x - v[i]) * (1 - Math.exp(-dt * (x > v[i] ? 34 : 9)));
        top = Math.max(top, v[i]);
        bars[i].style.transform = `scaleY(${Math.min(1, 0.09 + v[i] * (0.72 + bump * 0.3)).toFixed(3)})`;
      }
      raf = quiet && top < 0.01 ? 0 : requestAnimationFrame(draw);
      if (!raf) last = 0;
    };
    const wake = () => (raf ||= requestAnimationFrame(draw));
    const offs = [onFeatures((f) => f.lv && ((to = f.lv), (at = performance.now()), wake())), onHits((f) => f.hits.some((h) => h.k === 'k') && ((bump = 1), wake()))];
    return () => (offs.forEach((f) => f()), cancelAnimationFrame(raf));
  }, []);
  return (
    <span className="beatline" ref={ref} aria-hidden>
      {Array.from({ length: 33 }, (_, i) => (
        <i key={i} />
      ))}
    </span>
  );
}
