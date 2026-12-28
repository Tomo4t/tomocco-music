// Whole-screen lyrics: connects the song's timeline and the listening data to the stage.
import { useEffect, useRef, useState } from 'react';
import { bridge } from '../lib/api.js';
import { onFeatures, onHits } from '../lib/audiofx.js';
import { BeatShow } from '../lib/beatshow.js';
import { coverHues } from '../lib/color.js';
import { sizedThumb } from '../lib/parse.js';
import { LOOKS, loadLooks } from '../lib/looks.js';
import { PATTERNS } from '../lib/patterns.js';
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

/**
 * The first time the graphics card meets a new kind of glow, edge or blur it needs a moment to get ready for it, and
 * everything stands still meanwhile. So every look is performed once, too faint to see, while nobody is singing:
 * once after an install or update, then the computer remembers. free: is this a good moment?
 */
function warmUp(free) {
  const id = [Object.keys(LOOKS).length, Object.keys(PATTERNS).length, (navigator.userAgent.match(/Chrome\/[\d.]+/) || [''])[0]].join('|');
  let from = 0;
  try {
    const [was, n] = (localStorage.getItem('tm.warm') || '').split('#');
    if (was === id) from = +n || 0;
  } catch {}
  const list = Object.keys(LOOKS);
  const pats = Object.keys(PATTERNS);
  if (from >= list.length) return () => {};
  const el = document.createElement('div');
  el.className = 'stage glow st-warm';
  el.setAttribute('aria-hidden', 'true');
  document.body.appendChild(el);
  const look = (i) => ({
    demo: true, size: 40, weight: 800, font: 'sans-serif', track: 0, palette: 'song', style: list[i], loved: [], pins: {}, patterns: 'pick', pats: [pats[i % pats.length]], lays: ['poster'], amount: 'line', act: true, words: i % 3 ? '' : 'star',
    hues: [22, 205, 62], accent: '#D9553F', color: '#7FD8F5', hl: '#F5D76E', opacity: 1, where: 'anywhere', beats: 'off', calm: false, power: 1, glow: true, sparks: true, echo: true, rings: false, pulse: false,
  });
  const ACTS = ['fire', 'rain', 'love', 'cold', 'dream', 'gone', 'ghost', 'light', 'break'];
  let st = null;
  let raf = 0;
  let i = from;
  let t0 = 0;
  let wait = 0;
  const stop = () => (cancelAnimationFrame(raf), st?.destroy(), el.remove());
  const step = (ms) => {
    if (!t0) {
      if (i >= list.length) return void stop();
      if (!free()) return void (wait = setTimeout(() => (raf = requestAnimationFrame(step)), 250));
      if (!st) st = new Stage(el, look(i));
      else st.setPrefs(look(i));
      st.wasDark = i % 3 !== 0; // (glowing on dark, solid on light)
      st.beat.set(i % 4 === 0 ? 0.6 : 0);
      st.show({ kind: 'line', text: 'x' + i, t: 0, words: [{ text: 'Sing', t: 0.02 }, { text: ACTS[i % ACTS.length], t: 0.1 }, { text: 'star', t: 0.17 }], sungEnd: 0.6 }, 0);
      t0 = ms;
    }
    raf = requestAnimationFrame(step);
    const t = (ms - t0) / 1000;
    st.tick(t);
    const p = st.beat.pat;
    if (p.key !== p.want) Object.assign(p, { key: p.want, st: {}, held: null });
    p.fade = p.now = p.mix = 1;
    if (st.beat.awake) st.beat.frame(ms);
    if (t < 0.3) return;
    st.exitLine();
    t0 = 0;
    i++;
    try {
      localStorage.setItem('tm.warm', id + '#' + i);
    } catch {}
  };
  // (the lettering has to be there first)
  wait = setTimeout(() => (raf = requestAnimationFrame(step)), 900);
  return () => (clearTimeout(wait), stop());
}

export function StageView({ rootRef, wordless, entry, epoch, nowFn, running, look, title, artist, song, lines }) {
  const stage = useRef(null);
  const now = useRef(nowFn);
  now.current = nowFn;
  useEffect(() => {
    const st = (stage.current = new Stage(rootRef.current, look, { grab: (on) => bridge.stageGrab?.(on), own: (l) => bridge.stageOwn?.(l) }));
    const offs = [bridge.onLyricsScene?.((s) => st.setScene(s)), bridge.onLyricsSpace?.((s) => st.setSpace(s)), onFeatures((f) => 'o' in f && st.feel(f)), onHits((f) => st.beat.hits(f))];
    const cold = warmUp(() => !st.line && !st.leaving.size);
    return () => (cold(), offs.forEach((f) => f?.()), st.destroy(), (stage.current = null));
  }, []);
  useEffect(() => void stage.current?.setPrefs(look), [JSON.stringify(look)]);
  // what's playing, and its words: they help choose the looks and patterns
  useEffect(() => void stage.current?.setSong({ id: song, title, artist, lines }), [song, title, artist, lines]);
  useEffect(() => void stage.current?.setWordless(wordless), [wordless]);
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

// What the little preview in the editor sings.
const TRY = [
  { text: 'Turn it up and dance', chorus: true },
  { text: 'we fall like the rain' },
  { text: 'fire under the stars' },
  { text: 'all my love is yours', chorus: true },
  { text: 'fly away with me tonight' },
];
const LEN = 2.9;
/** The full-screen show, small, with a made-up song: whatever you pick in the editor, you see at once. */
export function StagePreview({ prefs: p, font }) {
  const ref = useRef(null);
  const stage = useRef(null);
  const restart = useRef(null);
  const look = {
    demo: true, size: p.fontSize ?? 34, weight: p.weight ?? 800, font, track: (p.tracking ?? -1) * 0.01, palette: p.palette === 'mine' ? 'mine' : 'song', style: p.style || 'auto', loved: p.loved || [], pins: {},
    patterns: p.motion === 'off' ? 'off' : p.patterns || 'auto', pats: p.pats || [], lays: (p.lays || []).filter((k) => !/perch|peek/.test(k)), amount: p.amount || 'line', act: p.act !== false, words: p.words || '',
    hues: [22, 205, 62], accent: '#D9553F', color: /^#/.test(p.color) ? p.color : '#7FD8F5', hl: /^#/.test(p.hl) ? p.hl : '#F5D76E', upper: p.textCase === 'upper', lower: p.textCase === 'lower', opacity: p.textOpacity ?? 1, where: 'anywhere', beats: 'off',
    calm: p.motion === 'calm' || p.motion === 'off', power: p.fx === 'subtle' ? 0.55 : p.fx === 'max' ? 1.6 : 1, glow: p.glow !== false, sparks: p.sparks !== false && p.motion !== 'off', echo: p.echo !== false && p.motion !== 'off', rings: false, pulse: p.pulse !== false && p.motion !== 'off',
  };
  useEffect(() => {
    const root = ref.current;
    loadLooks();
    const st = (stage.current = new Stage(root, look));
    const [cols, rows] = [60, 14];
    st.setScene({ cols, rows, d: new Uint8Array(cols * rows), m: new Uint8Array(cols * rows), rgb: new Uint8Array(cols * rows * 3).fill(26), inset: { l: 0, t: 0, r: 0, b: 0 } });
    st.setSong({ id: 'preview', title: '', lines: TRY.map((x) => x.text) });
    let raf = 0;
    let t0 = performance.now() + 250; // (fonts are on their way)
    let n = -1;
    let beat = -1;
    let step = 0;
    restart.current = () => {
      st.clear();
      t0 = performance.now() + 60 - Math.max(0, n + 1) * LEN * 1000;
    };
    const loop = (ms) => {
      raf = requestAnimationFrame(loop);
      if (document.hidden || !root.clientWidth) return;
      const t = (performance.now() - t0) / 1000;
      if (t < 0) return;
      const i = Math.floor(t / LEN);
      if (i !== n) {
        n = i;
        const line = TRY[i % TRY.length];
        const words = line.text.split(' ');
        const each = (LEN - 0.75) / words.length;
        st.show({ kind: 'line', text: line.text, chorus: line.chorus, t: i * LEN, words: words.map((text, k) => ({ text, t: i * LEN + 0.3 + k * each })), sungEnd: i * LEN + LEN - 0.4 }, t);
      }
      st.tick(t);
      // a drummer to go with it
      const b = Math.floor(t * 4);
      const hit = b !== beat;
      if (hit) {
        beat = b;
        const hits = [{ k: 'h', s: 0.5 }];
        if (b % 4 === 0) hits.push({ k: 'k', s: 0.9 });
        if (b % 8 === 4) hits.push({ k: 's', s: 0.8 });
        st.beat.hits({ hits, p: 0.5 });
      }
      if (step++ % 3 === 0) st.feel({ e: 0.55, v: 0.5, b: hit && b % 4 === 0 ? 1 : 0, lv: Array.from({ length: 28 }, (_, k) => 45 + 32 * Math.sin(t * 5 + k * 0.8) + 18 * Math.sin(t * 11 + k * 1.7)) });
      root.style.setProperty('--beat', Math.exp(-(t % 1) * 6).toFixed(3));
      if (st.beat.awake) st.beat.frame(ms);
    };
    raf = requestAnimationFrame(loop);
    return () => (cancelAnimationFrame(raf), st.destroy(), (stage.current = null));
  }, []);
  const seen = JSON.stringify(look);
  const first = useRef(true);
  useEffect(() => {
    stage.current?.setPrefs(look);
  }, [seen]);
  // another look, pattern or layout: show it right away, not after the line
  const big = JSON.stringify([look.style, look.patterns, look.pats, look.lays, look.amount]);
  useEffect(() => {
    if (!first.current) restart.current?.();
    first.current = false;
  }, [big]);
  return (
    <div className="ed-preview" data-show aria-hidden>
      <div ref={ref} className={'stage' + (look.glow ? ' glow' : '') + (look.pulse ? ' pulse' : '')} style={{ '--to': look.opacity, '--fxk': look.power }} />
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
