// Floating desktop lyrics. Click-through while locked; unlock to move / resize it.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { readRetime, clearRetime } from './lib/lyricsync.js';
import { buildTimeline, entryAt, getNowShowing, getOffset, makeClock, nextChange, onNowShowing, onOffsets, setNowShowing, setOffset, deviceOffset, setDeviceOffset } from './lib/lyricsync.js';
import * as Icon from './components/Icons.jsx';
import { bridge } from './lib/api.js';
import { useSlidePill } from './lib/slide.js';
import { ColorPicker } from './components/ColorPicker.jsx';
import { useAudioReactive, useFakeGroove, onFeatures } from './lib/audiofx.js';
import { useRetimed, useLearnedWords, readWords } from './lib/autocal.js';
import { StageView, StagePreview, BeatLine } from './components/StageView.jsx';
import { coverHues } from './lib/color.js';
import { sizedThumb } from './lib/parse.js';
import { LOOKS, loadLooks } from './lib/looks.js';
import { PATTERNS } from './lib/patterns.js';
import { LAYOUTS } from './lib/stagelayout.js';
import { usePerms } from './lib/perms.js';
import { SungLine } from './components/SungLine.jsx';
import { useAutoSync, plainToLines } from './lib/autosync.js';
import { getLyrics } from './lib/lyrics.js';
import { css, hex, lum, readable } from './lib/contrast.js';

const COLORS = { white: '#ECECF0', yellow: '#F5D76E', cyan: '#7FD8F5', pink: '#F59AC8', mint: '#8BE3B5', lilac: '#B9A6F5' };
const FONTS = {
  system: '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif',
  rounded: 'ui-rounded, "SF Pro Rounded", "TM Fredoka", "Nunito", "Varela Round", -apple-system, "Segoe UI", sans-serif',
  serif: 'ui-serif, "New York", Georgia, "Times New Roman", serif',
  mono: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace',
};
export const colorOf = (c, fallback = COLORS.white) => (c === 'accent' ? 'var(--accent)' : /^#[0-9a-f]{6}$/i.test(c || '') ? c : COLORS[c] || fallback);

// Example lyrics shown while you're editing and nothing real is playing.
const DEMO_LINES = [
  { t: 0.6, text: 'This is how your lyrics will look' },
  { t: 3.6, text: 'Words light up as they are sung' },
  { t: 6.6, text: '' },
  { t: 10.2, text: 'Change the size, colour and glow' },
  { t: 13.2, text: 'and watch it update right here ✨' },
];
const DEMO_LEN = 16.5;

export default function LyricsOverlay() {
  const [s, setS] = useState(null);
  const [prefs, setPrefs] = useState({ fontSize: 34, textOpacity: 1, bgOpacity: 0.35, lines: 2, align: 'center', weight: 800, shadow: true, color: 'white', locked: true });
  const [lyr, setLyr] = useState(null);
  const [idx, setIdx] = useState(-1);
  const [epoch, setEpoch] = useState(0);
  const clock = useRef(makeClock());
  const trackId = s?.track?.videoId;
  const [off, setOff] = useState(0);

  useEffect(() => {
    const off1 = bridge.onPlayerState((st) => {
      const jump = clock.current.update(st);
      setS(st);
      if (jump > 0.8) setEpoch((e) => e + 1); // seek: restart the current line's animation in place
    });
    const off2 = bridge.onLyricsPrefs((p) => setPrefs((x) => ({ ...x, ...p })));
    bridge.lyricsPrefs().then((p) => p && setPrefs((x) => ({ ...x, ...p })));
    return () => {
      off1();
      off2();
    };
  }, []);

  useEffect(() => {
    setOff(getOffset(trackId));
    setNowShowing(s?.track || null);
    return onOffsets(() => {
      setOff(getOffset(trackId));
      setEpoch((e) => e + 1);
    });
  }, [trackId]);

  useEffect(() => {
    if (!s?.track) return setLyr(null);
    let live = true;
    setLyr({ loading: true });
    const look = () =>
      getLyrics({ ...s.track, durationSec: Math.round(s.duration || 0) })
        .then((l) => live && setLyr(l || { none: true }))
        .catch(() => live && setLyr({ none: true }));
    // the length tells versions of a song apart: wait a moment for it if it isn't known yet
    const t = s.duration ? void look() : setTimeout(look, 4000);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [trackId, !!s?.duration]);

  useEffect(() => {
    document.documentElement.style.setProperty('--accent', s?.accent || '#D9553F');
  }, [s?.accent]);

  const editing = !prefs.locked;
  // paused: everything leaves the screen (main.cjs then puts the window itself away)
  useEffect(() => {
    document.body.classList.toggle('lyr-rest', !!prefs.rest && !editing);
  }, [prefs.rest, editing]);
  const rootRef = useRef(null);
  useAudioReactive(rootRef, 'lyrics', prefs.glow !== false || prefs.karaoke !== false || !!prefs.box?.roam || prefs.beats !== 'off');
  const auto = useAutoSync(trackId, lyr?.plain, !lyr?.synced && !!lyr?.plain);
  const retimed = useRetimed(trackId, lyr?.synced || null, /timed/.test(lyr?.source || ''));
  const baseTl = useMemo(
    () => (lyr?.synced ? buildTimeline(retimed.lines || lyr.synced, s?.duration || 0) : auto?.lines?.length ? buildTimeline(auto.lines, s?.duration || 0, { open: true }) : []),
    [lyr, s?.duration > 0, auto?.lines, retimed.lines]
  );
  const realTl = useLearnedWords(trackId, baseTl, off);
  useEffect(() => onFeatures((f) => f.q && clock.current.tune(f.t, f.at)), []);
  const demo = editing && !realTl.length;
  useFakeGroove(demo);
  const tl = useMemo(() => (demo ? buildTimeline(DEMO_LINES, DEMO_LEN) : realTl), [demo, realTl]);
  const demoStart = useRef(Date.now());
  const running = demo || clock.current.running;
  const autoOff = 0; // re-timing now lives in the lines themselves (useRetimed)
  const now = () => (demo ? ((Date.now() - demoStart.current) / 1000) % DEMO_LEN : clock.current.now() + off + autoOff);
  // big moments: a ring of light goes out from the lyrics
  useEffect(
    () =>
      onFeatures((f) => {
        if (!f.lift || prefs.glow === false || prefs.motion === 'off' || prefs.rings === false) return;
        const root = rootRef.current;
        if (!root) return;
        const r = document.createElement('i');
        r.className = 'lyo-ring';
        root.appendChild(r);
        r.animate(
          [
            { opacity: 0.9, transform: 'scale(0.6)' },
            { opacity: 0, transform: 'scale(1.6)' },
          ],
          { duration: 1100, easing: 'cubic-bezier(0.2,0.7,0.3,1)' }
        ).onfinish = () => r.remove();
      }),
    [prefs.glow, prefs.motion, prefs.rings]
  );

  // instrumental breaks: little notes float up off the dots on the beat
  const motes = useRef(0);
  useEffect(
    () =>
      onFeatures((f) => {
        if (!f.b || prefs.glow === false || prefs.motion === 'off' || prefs.sparks === false) return;
        const dots = rootRef.current?.querySelector('.lyo-line.now .lyo-dots');
        if (!dots || motes.current > (prefs.fx === 'max' ? 12 : prefs.fx === 'subtle' ? 4 : 8) || Math.random() > 0.55 + f.e * 0.4) return;
        const m = document.createElement('i');
        m.className = 'lyo-mote';
        m.textContent = Math.random() < 0.55 ? '♪' : Math.random() < 0.5 ? '♫' : '✦';
        const dx = (Math.random() - 0.5) * 3;
        m.style.left = 10 + Math.random() * 80 + '%';
        m.style.fontSize = (0.42 + Math.random() * 0.3).toFixed(2) + 'em';
        motes.current++;
        dots.appendChild(m);
        const a = m.animate(
          [
            { opacity: 0, transform: 'translate(0, 0.2em) rotate(0deg) scale(0.6)' },
            { opacity: 0.9, offset: 0.2 },
            { opacity: 0, transform: `translate(${dx.toFixed(2)}em, -${(1.6 + Math.random() * 1.4).toFixed(2)}em) rotate(${((Math.random() - 0.5) * 50).toFixed(0)}deg) scale(1)` },
          ],
          { duration: 1500 + Math.random() * 900, easing: 'cubic-bezier(0.2,0.6,0.3,1)' }
        );
        a.onfinish = a.oncancel = () => (m.remove(), motes.current--);
      }),
    [prefs.glow, prefs.motion, prefs.sparks, prefs.fx]
  );

  // the full-screen show gets its lines a little sooner: words need a run-up to land on time
  const lead = prefs.box?.roam && prefs.locked ? 0.3 : 0.12;
  // Re-render only when the entry changes: sleep until the next line / break is due.
  useEffect(() => {
    if (!tl.length) return setIdx(-1);
    let timer;
    const tick = () => {
      const t = now();
      const i = entryAt(tl, t, lead);
      setIdx(i);
      if (!running) return;
      let at = nextChange(tl, i, lead);
      if (demo && at == null) at = DEMO_LEN; // loop the example
      if (at == null) return;
      timer = setTimeout(() => {
        if (demo && at >= DEMO_LEN) setEpoch((e) => e + 1);
        tick();
      }, Math.max(16, (at - t) * 1000 + 6));
    };
    tick();
    return () => clearTimeout(timer);
  }, [tl, running, epoch, off, autoOff, s?.time, s?.at, demo, lead]);

  // what's behind the lyrics (adaptive mode); dark/light switches with a little hysteresis
  const [adapt, setAdapt] = useState(null);
  const [adaptDark, setAdaptDark] = useState(true);
  useEffect(
    () =>
      bridge.onLyricsAdapt?.((a) => {
        setAdapt(a);
        if (a?.status === 'ok') setAdaptDark((d) => (d ? a.lum < 0.62 : a.lum < 0.48));
      }) || undefined,
    []
  );
  const color = colorOf(prefs.color);
  const hl = prefs.hl && prefs.hl !== 'same' ? colorOf(prefs.hl) : color;
  const fs = prefs.fontSize;
  const entry = tl[idx] || null;
  // when this entry started showing, in song time (fixes animation delays for its whole life)
  const mountNow = useMemo(() => now(), [idx, epoch, demo, off, autoOff]); // eslint-disable-line react-hooks/exhaustive-deps
  // the line that just finished drifts up and dissolves while the new one comes in
  const [outgoing, setOutgoing] = useState(null);
  const prevLine = useRef(null);
  useEffect(() => {
    const cur = entry && entry.kind === 'line' ? { key: idx + '-' + epoch, text: entry.text } : null;
    const prev = prevLine.current;
    prevLine.current = cur;
    if (prev && (!cur || prev.key !== cur.key) && running && prefs.motion !== 'off') {
      setOutgoing(prev);
      const tmo = setTimeout(() => setOutgoing((o) => (o === prev ? null : o)), 650);
      return () => clearTimeout(tmo);
    }
  }, [idx, epoch]); // eslint-disable-line react-hooks/exhaustive-deps

  const lineAt = (from, dir) => {
    for (let i = from; i >= 0 && i < tl.length; i += dir) if (tl[i].kind === 'line') return { e: tl[i], i };
    return null;
  };

  let shown = [];
  const title = s?.track?.title;
  const thumb = s?.track?.thumb;
  const [hues, setHues] = useState([]);
  useEffect(() => {
    let live = true;
    coverHues(thumb ? sizedThumb(thumb, 120) : null).then((h) => live && setHues(h));
    return () => (live = false);
  }, [thumb]);
  const artist = (s?.track?.artists || []).map((a) => a.name).join(', ');
  const allLines = useMemo(() => (lyr?.synced ? lyr.synced.map((l) => l.text) : lyr?.plain ? lyr.plain.split('\n') : []), [lyr]);
  if (tl.length) {
    const nowSlot =
      !entry || (entry.kind === 'gap' && entry.intro)
        ? { key: 'intro' + epoch, role: 'now', kind: 'intro', gap: entry }
        : entry.kind === 'gap'
        ? { key: 'gap' + idx + '-' + epoch, role: 'now', kind: 'gap', gap: entry }
        : entry.kind === 'end'
        ? { key: 'end' + epoch, role: 'now', kind: 'end' }
        : { key: 'l' + idx + '-' + epoch, role: 'now', kind: 'line', e: entry };
    const prev = lineAt(idx - 1, -1);
    const next = lineAt(entry && entry.kind === 'line' ? idx + 1 : Math.max(0, idx), 1);
    const want = prefs.lines ?? 2;
    if (want === 3) shown.push(prev ? { key: 'l' + prev.i + '-p', role: 'prev', kind: 'line', e: prev.e } : { key: 'sp', role: 'prev', kind: 'blank' });
    shown.push(nowSlot);
    // auto-syncing: we don't know *when* the next line comes yet, but we know its words
    const upcoming = !next && auto && !lyr?.synced ? plainToLines(lyr.plain)[auto.lines.length] : null;
    if (want >= 2)
      shown.push(
        next && nowSlot.kind !== 'end'
          ? { key: 'l' + next.i + '-n', role: 'next', kind: 'line', e: next.e }
          : upcoming
          ? { key: 'u' + auto.lines.length, role: 'next', kind: 'text', text: upcoming }
          : { key: 'sn', role: 'next', kind: 'blank' }
      );
  } else if (s?.track) {
    shown = [{ key: 'title', role: 'now', kind: 'text', text: lyr?.loading ? '…' : title, beat: !lyr?.loading && prefs.beats !== 'off' && prefs.motion !== 'off' }];
    if ((prefs.lines ?? 2) > 1 && !lyr?.loading) shown.push({ key: 'sub', role: 'next', kind: 'text', text: lyr?.plain ? 'Listening to sync the lyrics…' : artist });
  }

  const renderSlot = (l) => {
    if (l.kind === 'blank') return <div key={l.key} className={'lyo-line ' + l.role} aria-hidden />;
    if (l.kind === 'text')
      return (
        <div key={l.key} dir="auto" className={'lyo-line ' + l.role}>
          {l.text}
          {l.beat && <BeatLine />}
        </div>
      );
    if (l.kind === 'end')
      return (
        <div key={l.key} className="lyo-line now end">
          ♪
        </div>
      );
    if (l.kind === 'gap' || l.kind === 'intro') {
      const g = l.gap;
      const showTitle = l.kind === 'intro' && !demo && title;
      return (
        <div key={l.key} className={'lyo-line now gapline' + (showTitle ? ' intro' : '')}>
          {showTitle && (
            <div className="lyo-titlecard">
              <span>{title}</span>
              {artist && <small>{artist}</small>}
            </div>
          )}
          {g && <Dots start={g.t} end={g.end} mountNow={mountNow} />}
        </div>
      );
    }
    const e = l.e;
    if (l.role !== 'now') {
      return (
        <div key={l.key} dir="auto" className={'lyo-line ' + l.role}>
          {e.text}
        </div>
      );
    }
    return (
      <div key={l.key} dir="auto" className={'lyo-line now' + (e.chorus ? ' chorus' : '')}>
        <SungLine
          entry={e}
          nowFn={now}
          chorus={!!e.chorus}
          sparkle={prefs.sparks !== false && prefs.glow !== false && prefs.motion !== 'off'}
          echo={prefs.echo !== false}
          fxk={fxk}
          sheen={prefs.glow === false || prefs.motion === 'off' ? 0 : e.chorus ? 0.85 * fxk : prefs.fx === 'subtle' ? 0 : 0.32 * fxk}
        />
      </div>
    );
  };
  // Never cut text: lines wrap, and if that's taller than the window the text shrinks to fit.
  const boxRef = useRef(null);
  const [fit, setFit] = useState(1);
  const shownKey = shown.map((l) => l.key).join('|') + (lyr?.loading ? 'L' : '');
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    let cur = Number(el.style.getPropertyValue('--fit')) || 1;
    const room = () => (rootRef.current?.clientHeight || window.innerHeight) - 6; // the lyrics box, not the wider window
    // measure the plain text only: singing effects (stretch, echoes, sparks, pulses) never change the fit
    const fits = (f) => {
      if (f !== cur) el.style.setProperty('--fit', (cur = f));
      if (el.offsetHeight > room()) return false;
      // each line's own text must fit its width (the backdrop haze / glow may spill out on purpose)
      for (const ln of el.children) if (ln.classList.contains('lyo-line') && ln.scrollWidth > ln.clientWidth + 1) return false;
      return true;
    };
    // Usually 1 layout pass; only when text overflows do we refine (max ~4 passes, not 9).
    const measure = () => {
      el.classList.add('measuring');
      try {
        measureInner();
      } finally {
        el.classList.remove('measuring');
      }
    };
    const measureInner = () => {
      let f = 1;
      if (!fits(1)) {
        const over = el.offsetHeight / room();
        let lo = 0.15;
        let hi = Math.min(1, 1 / Math.sqrt(over) + 0.05);
        if (fits(hi)) lo = hi;
        else
          for (let i = 0; i < 4; i++) {
            const m = (lo + hi) / 2;
            if (fits(m)) lo = m;
            else hi = m;
          }
        f = lo;
        fits(f);
      }
      setFit((x) => (Math.abs(x - f) > 0.005 ? f : x));
    };
    measure();
    let raf = 0;
    const onResize = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => ((raf = 0), measure())); // at most once per frame
    };
    window.addEventListener('resize', onResize);
    return () => (window.removeEventListener('resize', onResize), cancelAnimationFrame(raf));
  }, [shownKey, fs, prefs.lines, prefs.weight, prefs.font, prefs.lineGap, prefs.tracking, prefs.textCase]);

  const box = prefs.box && prefs.box.w > 0 ? prefs.box : null;
  const bgStyle = box?.roam && prefs.bgStyle === 'glass' ? 'faded' : prefs.bgStyle || 'shadow';
  const accentHex = /^#[0-9a-f]{6}$/i.test(s?.accent || '') ? s.accent : '#D9553F';
  const rgbOf = (c) => hex(/^#/.test(c) ? c : accentHex); // 'var(--accent)' -> the real colour
  // backdrop colour: dark / light / accent / any colour you pick
  let bgc = /^#[0-9a-f]{6}$/i.test(prefs.bgColor || '') ? prefs.bgColor : prefs.bgColor === 'light' ? '#f5f5f7' : prefs.bgColor === 'accent' ? 'var(--accent)' : '#18181b';
  let lcEff = color;
  let hlEff = hl;
  let bga = prefs.bgOpacity ?? 0.35;
  // adaptive: fit in with whatever app is behind the lyrics, and work out what keeps them readable
  const ad = prefs.adapt === 'match' && adapt?.status === 'ok' ? adapt : null;
  if (ad) {
    const cover = { shadow: (a) => a * 1.4, faded: (a) => a * 1.3, glass: (a) => 0.45 + a * 0.45 }[bgStyle] || ((a) => a);
    const r = readable({ behind: ad.rgb, busy: ad.busy, dark: adaptDark, text: rgbOf(color), sung: rgbOf(hl), accent: hex(accentHex), alpha: bga, cover });
    bgc = css(r.shade);
    lcEff = css(r.lc);
    hlEff = css(r.hl);
    bga = r.alpha;
  }
  // the words' own shadow is always the opposite of the words: dark under light text, light under dark
  const lightText = ad ? adaptDark : lum(rgbOf(color)) > 0.16;
  const shc = lightText ? '0,0,0' : '255,255,255';
  const bare = bgStyle === 'none' || bgStyle === 'outline'; // nothing else behind the words: lean on the shadow
  // words pop unless you made them see-through yourself (Colour > Text below 90%)
  const pop = (prefs.textOpacity ?? 1) >= 0.9;
  const fxk = prefs.fx === 'subtle' ? 0.55 : prefs.fx === 'max' ? 1.6 : 1;
  const motion = prefs.motion || 'smooth';
  const cls = [
    'lyo',
    prefs.locked ? 'locked' : 'editing',
    'align-' + (prefs.align || 'center'),
    'motion-' + motion,
    prefs.karaoke === false ? 'nok' : 'kok',
    prefs.glow === false ? 'noglow' : 'glow',
    !running ? 'paused' : '',
    demo ? 'demo' : '',
    auto && !lyr?.synced ? 'autosync' : '',
    entry?.kind === 'line' && entry.chorus ? 'in-chorus' : '',
    'bg-' + bgStyle,
    'case-' + (prefs.textCase || 'normal'),
    prefs.pulse === false ? 'no-pulse' : '',
    ad && !adaptDark ? 'on-light' : '',
    box ? 'bleed' : '',

  ].join(' ');

  if (box?.roam && prefs.locked) {
    const caps = prefs.textCase;
    return (
      <StageView
        key="stage"
        rootRef={rootRef}
        entry={entry}
        wordless={!!s?.track && !!lyr && !lyr.loading && !tl.length}
        epoch={epoch}
        nowFn={now}
        running={running}
        title={title}
        artist={artist}
        song={trackId || ''}
        lines={allLines}
        look={{
          size: prefs.fontSize ?? 34,
          weight: prefs.weight ?? 800,
          font: FONTS[prefs.font] || FONTS.system,
          track: (prefs.tracking ?? -1) * 0.01,
          palette: prefs.palette || 'screen',
          style: prefs.style || 'auto',
          loved: prefs.loved || [],
          pins: prefs.pins || {},
          patterns: motion === 'off' ? 'off' : prefs.patterns || 'auto',
          pats: prefs.pats || [],
          lays: prefs.lays || [],
          amount: prefs.amount || 'line',
          act: prefs.act !== false,
          words: prefs.words || '',
          hues,
          accent: accentHex,
          color: /^#/.test(color) ? color : accentHex,
          hl: /^#/.test(hl) ? hl : accentHex,
          upper: caps === 'upper',
          lower: caps === 'lower',
          opacity: prefs.textOpacity ?? 1,
          where: prefs.where || 'anywhere',
          beats: motion === 'off' ? 'off' : prefs.beats || 'auto',
          calm: motion !== 'smooth',
          power: fxk,
          glow: prefs.glow !== false,
          sparks: prefs.sparks !== false && prefs.glow !== false && motion !== 'off',
          echo: prefs.echo !== false && motion !== 'off',
          rings: prefs.rings !== false && motion !== 'off',
          pulse: prefs.pulse !== false && motion !== 'off',
        }}
      />
    );
  }

  return (
    <div
      ref={rootRef}
      className={cls}
      style={{
        // locked: the window is wider than the lyrics box so glows can fade out; keep the box where it was
        ...(box ? { '--lw': box.w + 'px', '--lh': box.h + 'px', '--fx': box.fx, '--fy': box.fy } : {}),
        '--bgc': bgc,
        '--bga': bga,
        '--fxk': fxk,
        '--trk': prefs.tracking ?? -1,
        '--rad': (prefs.radius ?? 18) + 'px',
        '--shf': prefs.shadow !== false ? `drop-shadow(0 1px 1.5px rgba(${shc},${bare ? 0.9 : 0.7})) drop-shadow(0 1px ${bare ? 9 : 6}px rgba(${shc},${bare ? 0.75 : 0.5}))` : 'drop-shadow(0 0 0 transparent)',
        '--fs': fs + 'px',
        '--lc': lcEff,
        '--hl': hlEff,
        '--to': prefs.textOpacity ?? 1,
        '--fw': prefs.weight ?? 800,
        '--ff': FONTS[prefs.font] || FONTS.system,
        '--lg': (prefs.lineGap ?? 4) + 'px',
        '--dim': prefs.karaoke === false ? 1 : pop ? 0.82 : 0.42,
        '--sh': prefs.shadow !== false ? `0 1px 2px rgba(${shc},.8), 0 1px ${bare ? 12 : 8}px rgba(${shc},.6)` : 'none',
        // waiting words are a solid softer shade (see-through ones got muddied by their own shadow)
        '--dimto': pop ? `rgb(${shc})` : 'transparent',
        '--shc': shc,
        '--side': pop ? 0.86 : 0.55,
      }}
    >
      {editing && <SizeTag />}
      {editing && <span className="lyo-tip">{demo ? 'Example text · ' : auto && !lyr?.synced ? 'Auto-synced by listening · ' : ''}Drag to move · drag edges to resize</span>}
      <div className="lyo-box" ref={boxRef} style={{ '--fit': fit }}>
        {shown.map(renderSlot)}
        {outgoing && (prefs.lines ?? 2) < 3 && (
          <div dir="auto" className="lyo-out" key={'out' + outgoing.key} aria-hidden>
            <div>{outgoing.text}</div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Instrumental break: three dots that breathe and fill up as the next line gets close. */
function Dots({ start, end, mountNow }) {
  const dur = Math.max(0.6, end - start);
  const el = mountNow - start;
  const step = dur / 3;
  return (
    <div className="lyo-dots" style={{ '--out': (dur - 0.5 - el).toFixed(3) + 's' }}>
      {[0, 1, 2].map((k) => (
        <i key={k} style={{ '--dd': (k * step - el).toFixed(3) + 's', '--dl': step.toFixed(3) + 's' }} />
      ))}
    </div>
  );
}

const SWATCHES = [
  ['white', '#ECECF0'],
  ['accent', 'var(--accent)'],
  ['yellow', '#F5D76E'],
  ['cyan', '#7FD8F5'],
  ['pink', '#F59AC8'],
  ['mint', '#8BE3B5'],
  ['lilac', '#B9A6F5'],
];
/** Whether macOS lets the app see the screen, and the way to change it. */
function ScreenAccess() {
  const on = usePerms()?.find((x) => x.id === 'screen')?.on;
  if (on == null) return null;
  return (
    <span className={'lyo-note' + (on ? ' ok' : '')}>
      {on ? 'Screen access is on' : 'Can’t see your screen yet'}{' '}
      {!on && (
        <button className="ghost" onClick={() => bridge.askPerm('screen')}>
          Allow…
        </button>
      )}
    </span>
  );
}
/** Which app and colours the show last picked up (or why it couldn't). */
function StageSees() {
  const [v, setV] = useState(null);
  useEffect(() => {
    let live = true;
    const read = () => bridge.stageSees?.().then((x) => live && setV(x)).catch(() => {});
    read();
    const t = setInterval(read, 1500);
    return () => ((live = false), clearInterval(t));
  }, []);
  if (!v || (!v.at && !v.error)) return null;
  return (
    <span className="lyo-note lyo-sees" title={v.error || 'The main, second and highlight colour of the app the show was last on'}>
      {v.at ? <>Last seen: {v.app || `your screen${v.note ? ` (${v.note})` : ''}`}</> : 'Couldn’t read the colours: ' + v.error}
      {v.colours.map((c, i) => (
        <i key={i} style={{ background: `rgb(${c.join(',')})` }} />
      ))}
    </span>
  );
}
const LOOK_DEFAULTS = { fontSize: 34, weight: 800, font: 'system', color: 'white', hl: 'same', textOpacity: 1, bgOpacity: 0.35, bgColor: 'dark', bgStyle: 'shadow', adapt: 'off', textCase: 'normal', tracking: -1, radius: 18, lines: 2, align: 'center', lineGap: 4, karaoke: true, glow: true, shadow: true, sparks: true, echo: true, pulse: true, rings: true, beats: 'auto', fx: 'normal', motion: 'smooth', patterns: 'auto', pats: [], lays: [], amount: 'line', act: true };

// Sends at most once per frame; the last value always lands.
let pend = null;
let raf = 0;
function sendLyr(p) {
  pend = { ...(pend || {}), ...p };
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    const x = pend;
    pend = null;
    bridge.setLyrics(x);
  });
}

/** Slider that stays under your finger: local value while dragging, synced otherwise. */
function Range({ label, value, min, max, step = 1, onChange, fmt }) {
  const [v, setV] = useState(value);
  const dragging = useRef(false);
  useEffect(() => {
    if (!dragging.current) setV(value);
  }, [value]);
  const end = () => (dragging.current = false);
  return (
    <label className="lyo-range" title={label}>
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={v}
        onPointerDown={() => (dragging.current = true)}
        onPointerUp={end}
        onPointerCancel={end}
        onBlur={end}
        onChange={(e) => {
          const n = Number(e.target.value);
          setV(n);
          onChange(n);
        }}
      />
      <em>{fmt ? fmt(v) : v}</em>
    </label>
  );
}

/** Customize the lyrics right on the lyrics bar (shown while unlocked). */
function Seg({ value, options, onPick, label }) {
  const ref = useRef(null);
  useSlidePill(ref, value);
  return (
    <div className="lyo-seg slide" role="group" aria-label={label} ref={ref}>
      {options.map(([k, l, extra]) => (
        <button key={String(k)} className={value === k ? 'on' : ''} onClick={() => onPick(k)} style={extra}>
          {l}
        </button>
      ))}
    </div>
  );
}

function Swatches({ value, onPick, withSame, onCustom }) {
  const custom = /^#[0-9a-f]{6}$/i.test(value || '');
  return (
    <div className="lyo-swatches">
      {withSame && (
        <button className={'lyo-sw same' + (!value || value === 'same' ? ' on' : '')} onClick={() => onPick('same')} title="Same as the text">
          =
        </button>
      )}
      {SWATCHES.map(([k, c]) => (
        <button key={k} className={'lyo-sw' + (value === k ? ' on' : '')} style={{ background: c }} onClick={() => onPick(k)} title={k} />
      ))}
      <button className={'lyo-sw pick' + (custom ? ' on' : '')} title="Pick any colour" style={custom ? { background: value } : undefined} onClick={onCustom}>
        {!custom && '+'}
      </button>
    </div>
  );
}

function Toggle({ on, onClick, children, title }) {
  return (
    <button className={'lyo-toggle' + (on ? ' on' : '')} onClick={onClick} title={title}>
      <span className="knob" />
      {children}
    </button>
  );
}

function Field({ label, children }) {
  return (
    <div className="lyo-field">
      <span className="lyo-flabel">{label}</span>
      {children}
    </div>
  );
}

/** Timing of the song that's playing: − later, + earlier. */
function SongTiming({ big }) {
  const [nowS, setNowS] = useState(getNowShowing());
  const [off, setOff] = useState(getOffset(nowS?.id));
  useEffect(() => onNowShowing((n) => (setNowS(n), setOff(getOffset(n?.id)))), []);
  useEffect(() => onOffsets(() => setOff(getOffset(nowS?.id))), [nowS?.id]);
  const nudge = (d) => nowS?.id && setOffset(nowS.id, off + d);
  const ms = Math.round(off * 1000);
  return (
    <div className={'ed-nudge' + (nowS?.id ? '' : ' dim')} title={nowS?.id ? `Only for “${nowS.title || 'this song'}”` : 'Play a song to adjust its timing'}>
      {big && <button onClick={() => nudge(-0.5)} title="Half a second later">−−</button>}
      <button onClick={() => nudge(-0.05)} title="Lyrics too early? Show them a bit later">−</button>
      <em className={ms ? 'set' : ''} onDoubleClick={() => nowS?.id && setOffset(nowS.id, 0)}>{ms ? `${ms > 0 ? '+' : '−'}${Math.abs(ms) >= 1000 ? (Math.abs(ms) / 1000).toFixed(2) + ' s' : Math.abs(ms) + ' ms'}` : 'In sync'}</em>
      <button onClick={() => nudge(0.05)} title="Lyrics too late? Show them a bit earlier">+</button>
      {big && <button onClick={() => nudge(0.5)} title="Half a second earlier">++</button>}
    </div>
  );
}
/** For every song on this computer: headphones and speakers differ by a few hundredths of a second. */
function DeviceTiming() {
  const [v, setV] = useState(Math.round(deviceOffset() * 1000));
  return (
    <Range
      label="Every song"
      value={v}
      min={-300}
      max={300}
      step={10}
      onChange={(n) => (setV(n), setDeviceOffset(n / 1000))}
      fmt={(n) => (n ? (n > 0 ? '+' : '−') + Math.abs(n) + ' ms' : '0 ms')}
    />
  );
}
function TimingNotes() {
  const [nowS, setNowS] = useState(getNowShowing());
  useEffect(() => onNowShowing(setNowS), []);
  if (!nowS?.id) return <span className="lyo-note">Play a song to see how well its words are timed.</span>;
  return (
    <>
      <AutoTuned id={nowS.id} />
      <LearnedNote id={nowS.id} />
    </>
  );
}

/** How much of this song's word timing has been learned by listening. */
function LearnedNote({ id }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const read = () => setN(Object.keys(readWords(id)?.lines || {}).length);
    read();
    const iv = setInterval(read, 2000);
    return () => clearInterval(iv);
  }, [id]);
  return <span className="lyo-note">{n ? `Word timing learned for ${n} lines` : 'Word timing gets learned while the song plays'}</span>;
}

function AutoTuned({ id }) {
  const [r, setR] = useState(readRetime(id));
  useEffect(() => {
    const iv = setInterval(() => setR(readRetime(id)), 1500);
    return () => clearInterval(iv);
  }, [id]);
  if (!r?.count) return <span className="lyo-note">Listening to the singer keeps the timing locked.</span>;
  return (
    <span className="lyo-note auto">
      {r.fixed ? `This song's lyric file was badly timed: fixed by listening (${r.count} lines)` : `Locked to the singer (${r.count} lines checked)`}
      <button
        className="ghost"
        onClick={() => {
          clearRetime(id);
          setR(null);
        }}
      >
        Reset
      </button>
    </span>
  );
}

// ---------- the lyrics editor ----------
// Ready-made looks for the lyrics bar. Each sets everything that makes the look; your size and place stay.
const BASE = { textOpacity: 1, textCase: 'normal', tracking: -1, radius: 18, glow: true, shadow: true, bgColor: 'dark', adapt: 'off' };
const PRESETS = [
  ['clean', 'Clean', { ...BASE, font: 'system', weight: 800, color: 'white', hl: 'same', bgStyle: 'shadow', bgOpacity: 0.35 }],
  ['match', 'Blend in', { ...BASE, font: 'system', weight: 800, color: 'white', hl: 'accent', bgStyle: 'shadow', bgOpacity: 0.35, adapt: 'match' }],
  ['pop', 'Pop', { ...BASE, font: 'rounded', weight: 900, color: 'yellow', hl: 'pink', bgStyle: 'outline', bgOpacity: 0.3 }],
  ['card', 'Card', { ...BASE, font: 'system', weight: 700, color: 'white', hl: 'accent', bgStyle: 'box', bgOpacity: 0.72, radius: 20 }],
  ['glass', 'Glass', { ...BASE, font: 'system', weight: 700, color: 'white', hl: 'same', bgStyle: 'glass', bgOpacity: 0.25, radius: 22 }],
  ['story', 'Storybook', { ...BASE, font: 'serif', weight: 700, tracking: 0, color: '#F3E3C3', hl: 'white', bgStyle: 'faded', bgOpacity: 0.45 }],
  ['night', 'Night', { ...BASE, font: 'rounded', weight: 700, color: 'lilac', hl: 'cyan', bgStyle: 'faded', bgOpacity: 0.55 }],
  ['mono', 'Typewriter', { ...BASE, font: 'mono', weight: 600, color: 'mint', hl: 'white', bgStyle: 'bar', bgOpacity: 0.6 }],
  ['bare', 'Bare', { ...BASE, font: 'system', weight: 800, color: 'white', hl: 'same', bgStyle: 'none', bgOpacity: 0 }],
];
const samePreset = (p, look) => Object.entries(look).every(([k, v]) => (p[k] ?? LOOK_DEFAULTS[k]) === v);
const swatch = (c, same) => (c === 'same' ? same : c === 'accent' ? 'var(--accent)' : /^#/.test(c) ? c : COLORS[c]);

/** A row of pictures to pick from; scrolls sideways, and brings the chosen one into view. */
function Gallery({ children, sel }) {
  const ref = useRef(null);
  const [ends, setEnds] = useState([false, false]);
  const look = () => {
    const e = ref.current;
    if (e) setEnds([e.scrollLeft > 4, e.scrollLeft + e.clientWidth < e.scrollWidth - 4]);
  };
  useEffect(() => {
    const e = ref.current?.querySelector('.on');
    const card = e?.closest('.ed-look') || e;
    if (card) ref.current.scrollTo({ left: card.offsetLeft - ref.current.clientWidth / 2 + card.offsetWidth / 2, behavior: 'smooth' });
    look();
  }, [sel]);
  const by = (d) => ref.current.scrollBy({ left: d * 330, behavior: 'smooth' });
  return (
    <div className={'ed-gallery' + (ends[0] ? ' l' : '') + (ends[1] ? ' r' : '')}>
      <div className="ed-scroll" ref={ref} onScroll={look} onWheel={(e) => Math.abs(e.deltaY) > Math.abs(e.deltaX) && (ref.current.scrollLeft += e.deltaY)}>
        {children}
      </div>
      <button className="ed-arrow l" tabIndex={-1} onClick={() => by(-1)} title="Back"><Icon.Back size={14} /></button>
      <button className="ed-arrow r" tabIndex={-1} onClick={() => by(1)} title="More styles"><Icon.Fwd size={14} /></button>
    </div>
  );
}

/** Switch several things on and off. None of them on means: all of them, the show picks. */
function Picks({ all, on, onChange, label }) {
  return (
    <div className="ed-chips picks" role="group" aria-label={label}>
      {Object.entries(all).map(([k, name]) => (
        <button key={k} className={'ed-chip small' + (on.includes(k) ? ' on' : '')} aria-pressed={on.includes(k)} onClick={() => onChange(on.includes(k) ? on.filter((x) => x !== k) : [...on, k])}>
          {name}
        </button>
      ))}
    </div>
  );
}
const PATTERN_NAMES = Object.fromEntries(Object.entries(PATTERNS).map(([k, v]) => [k, v.name]));

/** The song that's playing can keep a look of its own, whatever is set for the rest. */
function KeepLook({ p, set }) {
  const [song, setSong] = useState(getNowShowing());
  useEffect(() => onNowShowing(setSong), []);
  const [seen, setSeen] = useState(null);
  useEffect(() => {
    const read = () => {
      try {
        setSeen(JSON.parse(localStorage.getItem('tm.lookNow') || 'null'));
      } catch {}
    };
    read();
    window.addEventListener('storage', read);
    return () => window.removeEventListener('storage', read);
  }, []);
  if (!song?.id) return <span className="lyo-note">Play a song to keep a look just for it.</span>;
  const pin = p.pins?.[song.id];
  const save = (x) => {
    const pins = { ...(p.pins || {}) };
    delete pins[song.id];
    if (x) pins[song.id] = x;
    set({ pins, pin: { id: song.id, ...(x || {}) } });
  };
  const now = LOOKS[p.style] ? { style: p.style } : seen?.id === song.id && LOOKS[seen.style] ? { style: seen.style, ...(seen.pattern ? { pattern: seen.pattern } : {}) } : null;
  return (
    <Row label="This song" wide>
      {pin ? (
        <>
          <span className="lyo-note">Always {LOOKS[pin.style]?.name || 'its own look'}</span>
          <button className="ed-chip" onClick={() => save(null)}>Let go</button>
        </>
      ) : now ? (
        <button className="ed-chip" onClick={() => save(now)} title={`“${song.title || 'This song'}” will always look like this`}>
          Always use {LOOKS[now.style].name}
        </button>
      ) : (
        <span className="lyo-note">Start the show once, then keep its look here</span>
      )}
    </Row>
  );
}

/** Names and words that get a little crown whenever they're sung. */
function SpecialWords({ value, onChange }) {
  const [v, setV] = useState(value || '');
  const typing = useRef(false);
  useEffect(() => {
    if (!typing.current) setV(value || '');
  }, [value]);
  return (
    <input
      className="ed-input"
      dir="auto"
      value={v}
      maxLength={400}
      placeholder="Names or words, like: Recco, moon"
      aria-label="Special words"
      onFocus={() => (typing.current = true)}
      onBlur={() => (typing.current = false)}
      onChange={(e) => (setV(e.target.value), onChange(e.target.value))}
    />
  );
}

const Row = ({ label, children, wide }) => (
  <div className={'ed-row' + (wide ? ' wide' : '')}>
    <span>{label}</span>
    <div>{children}</div>
  </div>
);

export function EditBar({ prefs, onLocal }) {
  const [more, setMore] = useState(false);
  const [tab, setTab] = useState('text');
  const [picking, setPicking] = useState(null); // 'color' | 'hl' | 'bg'
  const [adapt, setAdapt] = useState(null);
  useEffect(() => bridge.onLyricsAdapt?.((a) => setAdapt(a)) || undefined, []);
  const set = (p) => {
    onLocal?.(p);
    sendLyr(p);
  };
  const p = { ...LOOK_DEFAULTS, ...prefs };
  const full = !!p.roam;
  const style = p.style || 'auto';
  const palette = p.palette || 'screen';
  const own = !full || style === 'mine'; // your own text settings are in use
  const tabs = [...(own ? [['text', 'Text']] : []), ['color', 'Colour'], ...(full ? [['patterns', 'Patterns'], ['words', 'Words'], ['place', 'Place']] : [['layout', 'Layout'], ['back', 'Backdrop']]), ['fx', 'Effects'], ['sync', 'Timing']];
  const at = tabs.some(([k]) => k === tab) ? tab : tabs[0][0];
  const flag = (k, name, title) => (
    <button key={k} className={'ed-chip' + (p[k] !== false ? ' on' : '')} onClick={() => set({ [k]: !(p[k] !== false) })} title={title}>
      {name}
    </button>
  );
  return (
    <div className="lyo-edit ed">
      <div className="ed-head">
        <Seg value={full} options={[[false, 'Lyrics bar'], [true, 'Full screen']]} onPick={(v) => set({ roam: v })} label="Where the lyrics show" />
        <span className="grow" />
        <button className="ed-icon" onClick={() => set({ ...LOOK_DEFAULTS, style: 'auto', palette: 'screen', reset: true })} title="Start over: default look, default place"><Icon.Undo size={14} /></button>
        <button className="ed-icon" onClick={() => bridge.lyricsCmd('close')} title="Turn off desktop lyrics"><Icon.Close size={13} /></button>
        <button className="ed-done" onClick={() => bridge.lyricsCmd('lock')} title={full ? 'Start the show' : 'Lock it in place (clicks go through again)'}>{full ? 'Start' : 'Done'}</button>
      </div>

      {full ? (
        <>
          <Gallery key="full" sel={style}>
            {[
              ['auto', 'Match my app', Icon.Sparkle, 'Lettering, colours and motion follow the app or game you’re in; each song gets its own from what fits there'],
              ['song', 'Match the song', Icon.Note, 'Picked by how lively the song is and what its words are about'],
              ['mix', 'My favourites', Icon.Heart, 'Only the looks you gave a heart, one per song'],
              ['surprise', 'Surprise me', Icon.Shuffle, 'Something else in every part of the song'],
            ].map(([k, name, I, title]) => (
              <button key={k} className={'ed-card auto m-' + k + (style === k ? ' on' : '')} onClick={() => set({ style: k })} title={title}>
                <div><I size={20} /></div>
                <span>{name}</span>
              </button>
            ))}
            {Object.entries(LOOKS).map(([k, l]) => {
              const fav = (p.loved || []).includes(k);
              return (
                <div key={k} className="ed-look">
                  <button className={'ed-card' + (style === k ? ' on' : '')} onClick={() => set({ style: k })} title={l.name}>
                    <div className={'lk lk-' + k} style={{ fontFamily: l.font, fontWeight: l.w, textTransform: l.upper ? 'uppercase' : 'none' }}><b>{l.cell ? [...'Sing'].map((c, i) => <i key={i}>{c}</i>) : 'Sing'}</b></div>
                    <span>{l.name}</span>
                  </button>
                  <button className={'ed-heart' + (fav ? ' on' : '')} aria-pressed={fav} onClick={() => set({ loved: fav ? p.loved.filter((x) => x !== k) : [...(p.loved || []), k] })} title={fav ? 'Take out of my favourites' : 'Add to my favourites'}>
                    {fav ? <Icon.HeartFill size={13} /> : <Icon.Heart size={13} />}
                  </button>
                </div>
              );
            })}
            <button className={'ed-card' + (style === 'mine' ? ' on' : '')} onClick={() => set({ style: 'mine' })} title="Your own typeface and weight, set under Fine-tune">
              <div className="lk" style={{ fontFamily: FONTS[p.font] || FONTS.system, fontWeight: p.weight }}><b>Mine</b></div>
              <span>My own</span>
            </button>
          </Gallery>
          {style === 'mix' && !(p.loved || []).length && <span className="lyo-note ed-hint">Press the heart on the looks you like. Until then it picks from all of them.</span>}
          <StagePreview prefs={p} font={FONTS[p.font] || FONTS.system} />
        </>
      ) : (
        <Gallery key="bar" sel={PRESETS.find((x) => samePreset(p, x[2]))?.[0]}>
          {PRESETS.filter(([k]) => k !== 'glass' || p.canGlass).map(([k, name, l]) => (
            <button key={k} className={'ed-card' + (samePreset(p, l) ? ' on' : '')} onClick={() => set(l)} title={name}>
              <div className={'pv pv-' + l.bgStyle} style={{ fontFamily: FONTS[l.font], fontWeight: l.weight, color: swatch(l.color) }}>
                <b><i style={{ color: swatch(l.hl, swatch(l.color)) }}>Sing</i> it</b>
              </div>
              <span>{name}</span>
            </button>
          ))}
        </Gallery>
      )}

      <div className="ed-quick">
        <Range label="Size" value={p.fontSize} min={14} max={96} onChange={(v) => set({ fontSize: v })} fmt={(v) => v} />
        {full ? (
          <Seg value={palette} onPick={(k) => set({ palette: k })} label="Colours" options={[['screen', 'App colours'], ['song', 'Cover colours'], ['mine', 'Mine']]} />
        ) : (
          <Swatches value={p.color} onPick={(c) => set({ color: c })} onCustom={() => (setMore(true), setTab('color'), setPicking('color'))} />
        )}
        <span className="grow" />
        <SongTiming />
      </div>

      <button className={'ed-more' + (more ? ' open' : '')} onClick={() => setMore(!more)} aria-expanded={more}>
        Fine-tune <Icon.Fwd size={12} />
      </button>
      <div className={'ed-drawer' + (more ? ' open' : '')} aria-hidden={!more}>
        <div className="ed-inner">
          <Seg value={at} options={tabs} onPick={(k) => (setTab(k), setPicking(null))} label="Fine-tune" />
          <div className="ed-pane" key={at + (picking || '')}>
            {at === 'text' && (
              <>
                <Row label="Font" wide>
                  <Seg value={p.font} onPick={(k) => set({ font: k })} label="Font" options={[['system', 'Clean', { fontFamily: FONTS.system }], ['rounded', 'Rounded', { fontFamily: FONTS.rounded }], ['serif', 'Serif', { fontFamily: FONTS.serif }], ['mono', 'Mono', { fontFamily: FONTS.mono }]]} />
                  <Seg value={p.textCase || 'normal'} onPick={(k) => set({ textCase: k })} label="Capitals" options={[['normal', 'Aa'], ['upper', 'AA'], ['lower', 'aa']]} />
                </Row>
                <Range label="Weight" value={p.weight} min={300} max={900} step={100} onChange={(v) => set({ weight: v })} />
                <Range label="Letter gap" value={p.tracking ?? -1} min={-4} max={12} onChange={(v) => set({ tracking: v })} fmt={(v) => (v > 0 ? '+' : '') + v} />
              </>
            )}
            {at === 'color' &&
              (picking ? (
                <ColorPicker
                  key={picking}
                  title={picking === 'hl' ? 'Sung words' : picking === 'bg' ? 'Backdrop colour' : 'Text colour'}
                  value={picking === 'hl' ? p.hl : picking === 'bg' ? (/^#/.test(p.bgColor) ? p.bgColor : '#18181b') : p.color}
                  onChange={(c) => set(picking === 'hl' ? { hl: c } : picking === 'bg' ? { bgColor: c } : { color: c })}
                  onClose={() => setPicking(null)}
                  backLabel="← Colours"
                />
              ) : full && palette !== 'mine' ? (
                <>
                  {palette === 'screen' && <StageSees />}
                  <ScreenAccess />
                  <span className="lyo-note">{palette === 'screen' ? 'Words take the colours of the app or game you’re in.' : 'Words take the colours of the song’s cover.'}</span>
                </>
              ) : (
                <>
                  <Row label="Text" wide><Swatches value={p.color} onPick={(c) => set({ color: c })} onCustom={() => setPicking('color')} /></Row>
                  <Row label="Sung words" wide><Swatches value={p.hl} onPick={(c) => set({ hl: c })} withSame onCustom={() => setPicking('hl')} /></Row>
                </>
              ))}
            {at === 'patterns' && (
              <>
                <Row label="Behind the words" wide>
                  <Seg value={p.patterns || 'auto'} onPick={(k) => set({ patterns: k })} label="Patterns" options={[['auto', 'Fit the song'], ['pick', 'I’ll pick'], ['off', 'Off']]} />
                </Row>
                {p.patterns === 'pick' ? (
                  <Picks all={PATTERN_NAMES} on={p.pats || []} onChange={(l) => set({ pats: l })} label="Which patterns" />
                ) : (
                  <span className="lyo-note">{p.patterns === 'off' ? 'Only the words, nothing moving behind them.' : 'Every part of a song gets its own pattern, and the chorus always brings the same one back.'}</span>
                )}
              </>
            )}
            {at === 'words' && (
              <>
                <Row label="On the screen" wide>
                  <Seg value={p.amount || 'line'} onPick={(k) => set({ amount: k })} label="How many words" options={[['word', 'One word'], ['line', 'One line'], ['stay', 'Two lines']]} />
                </Row>
                <Row label="Words act out what they mean" wide>
                  <button className={'ed-chip' + (p.act !== false ? ' on' : '')} aria-pressed={p.act !== false} onClick={() => set({ act: p.act === false })} title="“Fall” falls, “fire” burns, “love” beats like a heart">
                    {p.act !== false ? 'On' : 'Off'}
                  </button>
                </Row>
                <Row label="Special to me" wide><SpecialWords value={p.words} onChange={(v) => set({ words: v })} /></Row>
                <KeepLook p={p} set={set} />
              </>
            )}
            {at === 'place' && (
              <>
              <Row label="Words may cover" wide>
                <Seg value={p.where || 'anywhere'} onPick={(k) => set({ where: k })} label="Where words may go" options={[['anywhere', 'Any calm spot'], ['empty', 'Only empty space']]} />
              </Row>
              <span className="lyo-note">{(p.lays || []).length ? 'Lines only appear in the ways you picked.' : 'How lines appear. Pick the ones you like, or none for all of them.'}</span>
              <Picks all={LAYOUTS} on={p.lays || []} onChange={(l) => set({ lays: l })} label="How lines appear" />
              </>
            )}
            {at === 'layout' && (
              <>
                <Row label="Lines"><Seg value={p.lines} onPick={(n) => set({ lines: n })} label="Lines" options={[[1, '1'], [2, '2'], [3, '3']]} /></Row>
                <Row label="Align"><Seg value={p.align} onPick={(k) => set({ align: k })} label="Align" options={[['left', 'Left'], ['center', 'Center'], ['right', 'Right']]} /></Row>
                <Range label="Line gap" value={p.lineGap} min={0} max={24} onChange={(v) => set({ lineGap: v })} fmt={(v) => v} />
              </>
            )}
            {at === 'back' && (
              <>
                <Row label="Shape" wide>
                  <Seg value={p.bgStyle || 'shadow'} onPick={(k) => set({ bgStyle: k })} label="Backdrop" options={[['shadow', 'Shadow'], ['faded', 'Faded'], ['box', 'Box'], ...(p.canGlass ? [['glass', 'Glass']] : []), ['bar', 'Bar'], ['outline', 'Outline'], ['none', 'None']]} />
                </Row>
                <Row label="Colour" wide>
                  <Seg
                    value={/^#/.test(p.bgColor) ? 'custom' : p.bgColor}
                    onPick={(k) => (k === 'custom' ? (setTab('color'), setPicking('bg')) : set({ bgColor: k }))}
                    label="Backdrop colour"
                    options={[['dark', 'Dark'], ['light', 'Light'], ['accent', 'Accent'], ['custom', /^#/.test(p.bgColor) ? <span className="lyo-cdot" style={{ background: p.bgColor }} /> : 'Pick…']]}
                  />
                  <button className={'ed-chip' + (p.adapt === 'match' ? ' on' : '')} onClick={() => set({ adapt: p.adapt === 'match' ? 'off' : 'match' })} title="Watches what's behind the lyrics and adjusts text and backdrop so they always look right">
                    Match what’s behind
                  </button>
                  {p.adapt === 'match' && adapt?.status === 'needs-permission' && <ScreenAccess />}
                </Row>
                <Range label="Strength" value={Math.round(p.bgOpacity * 100)} min={0} max={90} onChange={(v) => set({ bgOpacity: v / 100 })} fmt={(v) => v + '%'} />
                <Range label="Corners" value={p.radius ?? 18} min={0} max={40} onChange={(v) => set({ radius: v })} fmt={(v) => v} />
              </>
            )}
            {at === 'fx' && (
              <>
                <div className="ed-chips">
                  {!full && flag('karaoke', 'Karaoke', 'Words light up as they’re sung')}
                  {flag('glow', 'Glow', 'Soft light around the words')}
                  {!full && flag('shadow', 'Shadow', 'Keeps text readable on any background')}
                  {flag('sparks', 'Sparks', 'Little sparks fly off the words')}
                  {flag('echo', full ? 'Ghost letters' : 'Echo', full ? 'See-through letters float off the words and react to your clicks' : 'Held notes leave a trail')}
                  {flag('pulse', 'Beat', 'Moves with the beat')}
                  {flag('rings', 'Rings', 'Rings of light when the song lifts')}
                </div>
                {full ? (
                  <Row label="Beat show"><Seg value={p.beats || 'auto'} onPick={(k) => set({ beats: k })} label="Beat show" options={[['auto', 'No vocals'], ['always', 'Always'], ['off', 'Off']]} /></Row>
                ) : (
                  <Row label="Songs without lyrics"><Seg value={p.beats === 'off' ? 'off' : 'auto'} onPick={(k) => set({ beats: k })} label="Songs without lyrics" options={[['auto', 'Show the beat'], ['off', 'Just the title']]} /></Row>
                )}
                <Row label="Motion"><Seg value={p.motion} onPick={(k) => set({ motion: k })} label="Motion" options={[['smooth', 'Full'], ['calm', 'Calm'], ['off', 'Off']]} /></Row>
                <Row label="Strength"><Seg value={p.fx || 'normal'} onPick={(k) => set({ fx: k })} label="Effect strength" options={[['subtle', 'Less'], ['normal', 'Normal'], ['max', 'More']]} /></Row>
                <Range label="Text solid" value={Math.round(p.textOpacity * 100)} min={20} max={100} onChange={(v) => set({ textOpacity: v / 100 })} fmt={(v) => v + '%'} />
              </>
            )}
            {at === 'sync' && (
              <>
                <Row label="This song"><SongTiming big /></Row>
                <DeviceTiming />
                <TimingNotes />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Small "customize" button that appears when you hover the locked lyrics. */
export function LyricsBadge() {
  return (
    <button className="lyo-editpill" title="Customize / move the lyrics" onClick={() => bridge.lyricsBadgeClick?.()}>
      <Icon.Settings size={13} /> Edit
    </button>
  );
}

/** Editor toolbar window (lives just above / below the lyrics). */
export function LyricsEditorWindow() {
  const [prefs, setPrefs] = useState(null);
  const ready = prefs?.fontSize != null; // (the first message can be about its place only: sliders would start at made-up values)
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let shrink = 0;
    let sent = 0;
    // growing: the window makes room first, then the card glides into it. Shrinking: the other way round.
    const report = () => {
      const d = el.querySelector('.ed-drawer');
      const want = el.offsetHeight - (d ? d.offsetHeight : 0) + (d?.classList.contains('open') ? d.firstElementChild.scrollHeight : 0);
      clearTimeout(shrink);
      const go = () => bridge.lyricsEditSize?.(el.offsetWidth, (sent = want));
      if (want >= sent) go();
      else shrink = setTimeout(go, 320);
    };
    const ro = new ResizeObserver(report);
    ro.observe(el);
    const inner = el.querySelector('.ed-inner');
    if (inner) ro.observe(inner);
    const mo = new MutationObserver(report);
    mo.observe(el, { attributes: true, attributeFilter: ['class'], subtree: true });
    report();
    return () => (ro.disconnect(), mo.disconnect(), clearTimeout(shrink));
  }, [ready]);
  useEffect(() => void loadLooks(), []);
  useEffect(() => {
    const off = bridge.onLyricsPrefs((p) => setPrefs((x) => ({ ...(x || {}), ...p })));
    bridge.lyricsPrefs().then((p) => p && setPrefs((x) => ({ ...(x || {}), ...p })));
    return off;
  }, []);
  if (!ready) return null;
  return (
    <div className={'lyo-editwin' + (prefs.editSide === 'above' ? ' above' : '')}>
      <div ref={ref} className="lyo-editwrap">
        <EditBar prefs={prefs} onLocal={(p) => !p.reset && setPrefs((x) => ({ ...x, ...p }))} />
      </div>
    </div>
  );
}

function SizeTag() {
  const [sz, setSz] = useState([window.innerWidth, window.innerHeight]);
  useEffect(() => {
    let raf = 0;
    const f = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => ((raf = 0), setSz([window.innerWidth, window.innerHeight])));
    };
    window.addEventListener('resize', f);
    return () => (window.removeEventListener('resize', f), cancelAnimationFrame(raf));
  }, []);
  return (
    <span className="lyo-size">
      {sz[0]} × {sz[1]}
    </span>
  );
}
