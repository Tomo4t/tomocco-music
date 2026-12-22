// Floating desktop lyrics. Click-through while locked; unlock to move / resize it.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { readRetime, clearRetime } from './lib/lyricsync.js';
import { buildTimeline, entryAt, getNowShowing, getOffset, makeClock, nextChange, onNowShowing, onOffsets, setNowShowing, setOffset } from './lib/lyricsync.js';
import * as Icon from './components/Icons.jsx';
import { bridge } from './lib/api.js';
import { useSlidePill } from './lib/slide.js';
import { ColorPicker } from './components/ColorPicker.jsx';
import { useAudioReactive, useFakeGroove, onFeatures } from './lib/audiofx.js';
import { useRetimed, useLearnedWords, readWords } from './lib/autocal.js';
import { StageView } from './components/StageView.jsx';
import { coverHues } from './lib/color.js';
import { sizedThumb } from './lib/parse.js';
import { LOOKS } from './lib/looks.js';
import { usePerms } from './lib/perms.js';
import { SungLine } from './components/SungLine.jsx';
import { useAutoSync, plainToLines } from './lib/autosync.js';
import { getLyrics } from './lib/lyrics.js';
import { css, hex, lum, readable } from './lib/contrast.js';

const COLORS = { white: '#ECECF0', yellow: '#F5D76E', cyan: '#7FD8F5', pink: '#F59AC8', mint: '#8BE3B5', lilac: '#B9A6F5' };
const FONTS = {
  system: '-apple-system, BlinkMacSystemFont, "Segoe UI", Inter, sans-serif',
  rounded: 'ui-rounded, "SF Pro Rounded", "Nunito", "Varela Round", -apple-system, sans-serif',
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
    getLyrics({ ...s.track, durationSec: Math.round(s.duration || 0) })
      .then((l) => live && setLyr(l || { none: true }))
      .catch(() => live && setLyr({ none: true }));
    return () => {
      live = false;
    };
  }, [trackId]);

  useEffect(() => {
    document.documentElement.style.setProperty('--accent', s?.accent || '#D9553F');
  }, [s?.accent]);

  const editing = !prefs.locked;
  const rootRef = useRef(null);
  useAudioReactive(rootRef, 'lyrics', prefs.glow !== false || prefs.karaoke !== false);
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

  // Re-render only when the entry changes: sleep until the next line / break is due.
  useEffect(() => {
    if (!tl.length) return setIdx(-1);
    let timer;
    const tick = () => {
      const t = now();
      const i = entryAt(tl, t);
      setIdx(i);
      if (!running) return;
      let at = nextChange(tl, i);
      if (demo && at == null) at = DEMO_LEN; // loop the example
      if (at == null) return;
      timer = setTimeout(() => {
        if (demo && at >= DEMO_LEN) setEpoch((e) => e + 1);
        tick();
      }, Math.max(16, (at - t) * 1000 + 6));
    };
    tick();
    return () => clearTimeout(timer);
  }, [tl, running, epoch, off, autoOff, s?.time, s?.at, demo]);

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
    shown = [{ key: 'title', role: 'now', kind: 'text', text: lyr?.loading ? '…' : `♪  ${title}` }];
    if ((prefs.lines ?? 2) > 1 && !lyr?.loading) shown.push({ key: 'sub', role: 'next', kind: 'text', text: lyr?.plain ? 'Listening to sync the lyrics…' : artist });
  }

  const renderSlot = (l) => {
    if (l.kind === 'blank') return <div key={l.key} className={'lyo-line ' + l.role} aria-hidden />;
    if (l.kind === 'text')
      return (
        <div key={l.key} className={'lyo-line ' + l.role}>
          {l.text}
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
        <div key={l.key} className={'lyo-line ' + l.role}>
          {e.text}
        </div>
      );
    }
    return (
      <div key={l.key} className={'lyo-line now' + (e.chorus ? ' chorus' : '')}>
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
        epoch={epoch}
        nowFn={now}
        running={running}
        title={title}
        artist={artist}
        look={{
          size: prefs.fontSize ?? 34,
          weight: prefs.weight ?? 800,
          font: FONTS[prefs.font] || FONTS.system,
          track: (prefs.tracking ?? -1) * 0.01,
          palette: prefs.palette || 'screen',
          style: prefs.style || 'auto',
          hues,
          accent: accentHex,
          color: /^#/.test(color) ? color : accentHex,
          hl: /^#/.test(hl) ? hl : accentHex,
          upper: caps === 'upper',
          lower: caps === 'lower',
          opacity: prefs.textOpacity ?? 1,
          where: prefs.where || 'anywhere',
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
          <div className="lyo-out" key={'out' + outgoing.key} aria-hidden>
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
const LOOK_DEFAULTS = { fontSize: 34, weight: 800, font: 'system', color: 'white', hl: 'same', textOpacity: 1, bgOpacity: 0.35, bgColor: 'dark', bgStyle: 'shadow', adapt: 'off', textCase: 'normal', tracking: -1, radius: 18, lines: 2, align: 'center', lineGap: 4, karaoke: true, glow: true, shadow: true, sparks: true, echo: true, pulse: true, rings: true, fx: 'normal', motion: 'smooth' };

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

function SyncTab() {
  const [nowS, setNowS] = useState(getNowShowing());
  const [off, setOff] = useState(getOffset(nowS?.id));
  useEffect(() => onNowShowing((n) => (setNowS(n), setOff(getOffset(n?.id)))), []);
  useEffect(() => onOffsets(() => setOff(getOffset(nowS?.id))), [nowS?.id]);
  if (!nowS?.id) return <span className="lyo-note">Play a song to adjust its timing.</span>;
  const nudge = (d) => setOffset(nowS.id, off + d);
  return (
    <>
      <Field label={'Timing for “' + (nowS.title || 'this song') + '”'}>
        <div className="lyo-nudge">
          <button onClick={() => nudge(-0.5)} title="Show lyrics 0.5s later">−0.5</button>
          <button onClick={() => nudge(-0.1)} title="Show lyrics 0.1s later">−0.1</button>
          <em className={off ? 'set' : ''}>{off === 0 ? 'In sync' : (off > 0 ? '+' : '') + off.toFixed(1) + 's'}</em>
          <button onClick={() => nudge(0.1)} title="Show lyrics 0.1s earlier">+0.1</button>
          <button onClick={() => nudge(0.5)} title="Show lyrics 0.5s earlier">+0.5</button>
          <button className="ghost" disabled={!off} onClick={() => setOffset(nowS.id, 0)}>
            Reset
          </button>
        </div>
      </Field>
      <AutoTuned id={nowS.id} />
      <LearnedNote id={nowS.id} />
      <span className="lyo-note">Lyrics late? Press +. Early? Press −. Saved for this song.</span>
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

const TABS = [
  ['text', 'Text'],
  ['color', 'Colour'],
  ['layout', 'Layout'],
  ['fx', 'Effects'],
  ['sync', 'Sync'],
];

/** The lyrics editor: tabs on top, the settings for that tab below. */
export function EditBar({ prefs, onLocal }) {
  const [tab, setTab] = useState('text');
  const [picking, setPicking] = useState(null); // 'color' | 'hl' | 'bg'
  const [adapt, setAdapt] = useState(null);
  useEffect(() => bridge.onLyricsAdapt?.((a) => setAdapt(a)) || undefined, []);
  const set = (p) => {
    onLocal?.(p);
    sendLyr(p);
  };
  const p = { ...LOOK_DEFAULTS, ...prefs };
  return (
    <div className="lyo-edit v2">
      <div className="lyo-head">
        <Seg value={tab} options={TABS} onPick={setTab} label="Settings" />
        <span className="grow" />
        <button className="ghost" onClick={() => set({ ...LOOK_DEFAULTS })} title="Back to the default look (keeps position)">
          Reset look
        </button>
        <button className="primary" onClick={() => bridge.lyricsCmd('lock')} title="Lock it in place (clicks go through again)">
          <Icon.Lock size={12} /> Done
        </button>
        <button className="icon" onClick={() => bridge.lyricsCmd('close')} title="Turn off desktop lyrics">
          <Icon.Close size={12} />
        </button>
      </div>
      <div className="lyo-stack">
        <div className={"lyo-body" + (tab === 'text' ? ' on' : '')} aria-hidden={tab !== 'text'}>
            <Range label="Size" value={p.fontSize} min={14} max={96} onChange={(v) => set({ fontSize: v })} fmt={(v) => v + 'px'} />
            <Range label="Weight" value={p.weight} min={300} max={900} step={100} onChange={(v) => set({ weight: v })} />
            <Field label="Font">
              <Seg
                value={p.font}
                onPick={(k) => set({ font: k })}
                label="Font"
                options={[
                  ['system', 'Clean', { fontFamily: FONTS.system }],
                  ['rounded', 'Rounded', { fontFamily: FONTS.rounded }],
                  ['serif', 'Serif', { fontFamily: FONTS.serif }],
                  ['mono', 'Mono', { fontFamily: FONTS.mono }],
                ]}
              />
            </Field>
            <Field label="Case">
              <Seg
                value={p.textCase || 'normal'}
                onPick={(k) => set({ textCase: k })}
                label="Case"
                options={[['normal', 'Aa'], ['upper', 'AA'], ['lower', 'aa']]}
              />
            </Field>
            <Range label="Letters" value={p.tracking ?? -1} min={-4} max={12} onChange={(v) => set({ tracking: v })} fmt={(v) => (v > 0 ? '+' : '') + v} />
        </div>
        <div className={"lyo-body" + (tab === 'color' ? ' on' : '')} aria-hidden={tab !== 'color'}>
          {picking ? (
            <ColorPicker
              key={picking}
              title={picking === 'hl' ? 'Sung words' : picking === 'bg' ? 'Backdrop colour' : 'Text colour'}
              value={picking === 'hl' ? p.hl : picking === 'bg' ? (/^#/.test(p.bgColor) ? p.bgColor : '#18181b') : p.color}
              onChange={(c) => set(picking === 'hl' ? { hl: c } : picking === 'bg' ? { bgColor: c } : { color: c })}
              onClose={() => setPicking(null)}
              backLabel="← Colours"
            />
          ) : (
            <>
              <Field label="Text">
                <Swatches value={p.color} onPick={(c) => set({ color: c })} onCustom={() => setPicking('color')} />
              </Field>
              <Field label="Sung words">
                <Swatches value={p.hl} onPick={(c) => set({ hl: c })} withSame onCustom={() => setPicking('hl')} />
              </Field>
              <Field label="Backdrop">
                <Seg
                  value={p.bgStyle || 'shadow'}
                  onPick={(k) => set({ bgStyle: k })}
                  label="Backdrop"
                  options={[
                    ['shadow', 'Shadow'],
                    ['faded', 'Faded box'],
                    ['box', 'Box'],
                    ...(p.canGlass ? [['glass', 'Glass']] : []),
                    ['bar', 'Bar'],
                    ['outline', 'Outline'],
                    ['none', 'None'],
                  ]}
                />
              </Field>
              <Field label="Colour">
                <div className="lyo-row">
                  <Seg
                    value={/^#/.test(p.bgColor) ? 'custom' : p.bgColor}
                    onPick={(k) => (k === 'custom' ? setPicking('bg') : set({ bgColor: k }))}
                    label="Backdrop colour"
                    options={[
                      ['dark', 'Dark'],
                      ['light', 'Light'],
                      ['accent', 'Accent'],
                      ['custom', /^#/.test(p.bgColor) ? <span className="lyo-cdot" style={{ background: p.bgColor }} /> : 'Pick…'],
                    ]}
                  />
                </div>
              </Field>
              <Field label="Adaptive">
                <div className="lyo-row">
                  <Toggle
                    on={p.adapt === 'match'}
                    onClick={() => set({ adapt: p.adapt === 'match' ? 'off' : 'match' })}
                    title="Watches what's behind the lyrics and changes the text and backdrop so they always look right"
                  >
                    Match what's behind
                  </Toggle>
                  {p.adapt === 'match' && adapt?.status === 'needs-permission' && (
                    <span className="lyo-note">
                      Needs Screen Recording access{' '}
                      <button className="ghost" onClick={() => bridge.openScreenPrefs?.()}>
                        Open settings
                      </button>
                    </span>
                  )}
                  {p.adapt === 'match' && adapt?.status === 'ok' && <span className="lyo-note ok"><span className="lyo-cdot" style={{ background: `rgb(${adapt.rgb.join(',')})` }} /> On</span>}
                </div>
              </Field>
              <Range label="Corners" value={p.radius ?? 18} min={0} max={40} onChange={(v) => set({ radius: v })} fmt={(v) => v + 'px'} />
              <Range label="Back" value={Math.round(p.bgOpacity * 100)} min={0} max={90} onChange={(v) => set({ bgOpacity: v / 100 })} fmt={(v) => v + '%'} />
              <Range label="Text" value={Math.round(p.textOpacity * 100)} min={20} max={100} onChange={(v) => set({ textOpacity: v / 100 })} fmt={(v) => v + '%'} />
            </>
          )}
        </div>
        <div className={"lyo-body" + (tab === 'layout' ? ' on' : '')} aria-hidden={tab !== 'layout'}>
            <Field label="Lines">
              <Seg value={p.lines} onPick={(n) => set({ lines: n })} label="Lines" options={[[1, '1'], [2, '2'], [3, '3']]} />
            </Field>
            <Field label="Align">
              <Seg value={p.align} onPick={(k) => set({ align: k })} label="Align" options={[['left', 'Left'], ['center', 'Center'], ['right', 'Right']]} />
            </Field>
            <Range label="Spacing" value={p.lineGap} min={0} max={24} onChange={(v) => set({ lineGap: v })} fmt={(v) => v + 'px'} />
            <Toggle on={!!p.roam} onClick={() => set({ roam: !p.roam })} title="The whole screen becomes the stage: words pop up anywhere there's room, land on your windows and slide out from behind them. Drag any word to move it; clicks anywhere else go to your apps.">
              Whole screen show (experimental)
            </Toggle>
            {p.roam && (
              <Field label="Words go">
                <Seg value={p.where || 'anywhere'} onPick={(k) => set({ where: k })} label="Where words may go" options={[['anywhere', 'Anywhere calm'], ['empty', 'Only empty space']]} />
              </Field>
            )}
            {p.roam && (
              <Field label="Colours">
                <Seg value={p.palette || 'screen'} onPick={(k) => set({ palette: k })} label="Word colours" options={[['screen', 'From the app I’m in'], ['song', 'From the song'], ['mine', 'My colours']]} />
              </Field>
            )}
            {p.roam && (
              <Field label="Style">
                <select className="lyo-select" value={p.style || 'auto'} onChange={(e) => set({ style: e.target.value })} title="Typeface, decoration and motion of the words">
                  <option value="auto">Match the app I’m in</option>
                  {Object.entries(LOOKS).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l.name}
                    </option>
                  ))}
                  <option value="mine">My own text settings</option>
                </select>
              </Field>
            )}
            {p.roam && <ScreenAccess />}
            {p.roam && (p.palette || 'screen') === 'screen' && <StageSees />}
            {p.roam && <span className="lyo-note">Press Done to start the show.</span>}
            <button className="ghost" onClick={() => set({ reset: true })} title="Move it back to the bottom of the screen">
              Default spot
            </button>
        </div>
        <div className={"lyo-body" + (tab === 'fx' ? ' on' : '')} aria-hidden={tab !== 'fx'}>
            <Toggle on={p.karaoke !== false} onClick={() => set({ karaoke: !(p.karaoke !== false) })} title="Words light up as they're sung">
              Karaoke
            </Toggle>
            <Toggle on={p.glow !== false} onClick={() => set({ glow: !(p.glow !== false) })} title="Soft glow when a line arrives">
              Glow
            </Toggle>
            <Toggle on={p.shadow !== false} onClick={() => set({ shadow: !(p.shadow !== false) })} title="Shadow so text reads on any background">
              Shadow
            </Toggle>
            <Toggle on={p.sparks !== false} onClick={() => set({ sparks: !(p.sparks !== false) })} title="Little sparks fly off words as they're sung">
              Sparks
            </Toggle>
            <Toggle on={p.echo !== false} onClick={() => set({ echo: !(p.echo !== false) })} title="Held notes leave a glowing echo trail. In the whole screen show, ghost letters float around and react to your clicks">
              Echo
            </Toggle>
            <Toggle on={p.pulse !== false} onClick={() => set({ pulse: !(p.pulse !== false) })} title="The line breathes with the beat">
              Beat pulse
            </Toggle>
            <Toggle on={p.rings !== false} onClick={() => set({ rings: !(p.rings !== false) })} title="Rings of light when the song lifts">
              Rings
            </Toggle>
            <Field label="Motion">
              <Seg value={p.motion} onPick={(k) => set({ motion: k })} label="Motion" options={[['smooth', 'Smooth'], ['calm', 'Calm'], ['off', 'Off']]} />
            </Field>
            <Field label="Strength">
              <Seg value={p.fx || 'normal'} onPick={(k) => set({ fx: k })} label="Effect strength" options={[['subtle', 'Subtle'], ['normal', 'Normal'], ['max', 'Max']]} />
            </Field>
        </div>
        <div className={"lyo-body" + (tab === 'sync' ? ' on' : '')} aria-hidden={tab !== 'sync'}>
          <SyncTab />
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
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const report = () => bridge.lyricsEditSize?.(el.offsetWidth, el.offsetHeight);
    const ro = new ResizeObserver(report);
    ro.observe(el);
    report();
    return () => ro.disconnect();
  }, [!!prefs]);
  useEffect(() => {
    const off = bridge.onLyricsPrefs((p) => setPrefs((x) => ({ ...(x || {}), ...p })));
    bridge.lyricsPrefs().then((p) => p && setPrefs((x) => ({ ...(x || {}), ...p })));
    return off;
  }, []);
  if (!prefs) return null;
  return (
    <div className="lyo-editwin">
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
