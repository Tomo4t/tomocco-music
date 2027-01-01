// Floating mini player. Resizable: the layout follows the window's size AND shape
//   bar   – slim strip over the cover                      short windows
//   wide  – titles / lyric line / controls over the cover   landscape
//   art   – cover fills the window, glass panel at the bottom  everything squarish
//   tall  – card + "Up next" list                            portrait
// Bigger layouts get an ambient glow from the cover and the line being sung right now.
// It has no playback logic: it shows state sent by the main window and sends commands back.
import { dragBar } from './lib/dragbar.js';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { VolumeButton, InlineVolume, askPop } from './components/MiniExtras.jsx';
import * as Icon from './components/Icons.jsx';
import { useSlidePill } from './lib/slide.js';
import { bridge } from './lib/api.js';
import { sizedThumb, secToDuration } from './lib/parse.js';
import { getLyrics } from './lib/lyrics.js';
import { buildTimeline, entryAt, getOffset, makeClock, nextChange, onOffsets } from './lib/lyricsync.js';

/** Soft blurred cover behind the bigger layouts. */
function Ambient({ url }) {
  if (!url) return null;
  return (
    <div className="m-ambient" aria-hidden>
      <img key={url} src={url} alt="" draggable={false} />
    </div>
  );
}

/** The lyric line being sung right now (only when the desktop lyrics are off). */
function MiniLyric({ s }) {
  const track = s?.track;
  const [tl, setTl] = useState([]);
  const [idx, setIdx] = useState(-1);
  const [off, setOff] = useState(0);
  useEffect(() => {
    setTl([]);
    if (!track?.videoId) return;
    let live = true;
    setOff(getOffset(track.videoId));
    const look = () =>
      getLyrics({ ...track, durationSec: Math.round(s?.duration || 0) })
        .then((l) => live && setTl(buildTimeline(l?.synced, s?.duration || 0)))
        .catch(() => {});
    const t = s?.duration ? void look() : setTimeout(look, 4000); // (the length tells versions of a song apart)
    const offO = onOffsets(() => setOff(getOffset(track.videoId)));
    return () => {
      live = false;
      clearTimeout(t);
      offO();
    };
  }, [track?.videoId, !!s?.duration]);
  const running = !!s?.playing && !s?.buffering;
  useEffect(() => {
    if (!tl.length) return setIdx(-1);
    let timer;
    const clock = makeClock(); // (knows your speakers' delay and the "Every song" setting)
    clock.update({ time: s?.time, at: s?.at, playing: s?.playing, buffering: s?.buffering });
    const now = () => clock.now() + off;
    const tick = () => {
      const t = now();
      const i = entryAt(tl, t);
      setIdx(i);
      const at = running ? nextChange(tl, i) : null;
      if (at != null) timer = setTimeout(tick, Math.max(16, (at - t) * 1000 + 6));
    };
    tick();
    return () => clearTimeout(timer);
  }, [tl, running, s?.time, s?.at, off]);
  const e = tl[idx];
  if (!tl.length) return null;
  const text = !e || e.kind === 'gap' ? '• • •' : e.kind === 'end' ? '♪' : e.text;
  return (
    <div dir="auto" className="m-lyric" key={idx}>
      {text}
    </div>
  );
}

let resizedAt = -1e9;
let dragging = false; // the window is being resized by hand (many steps in a row), not set to a size once
function useWinSize() {
  const [s, set] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    let done = 0;
    const root = document.documentElement.classList;
    const f = () => {
      const now = performance.now();
      if (now - resizedAt < 180) ((dragging = true), root.add('is-resizing'));
      resizedAt = now;
      clearTimeout(done);
      done = setTimeout(() => ((dragging = false), root.remove('is-resizing')), 200);
      // in the same frame as the window itself, so nothing lags behind its edge
      flushSync(() => set({ w: window.innerWidth, h: window.innerHeight }));
    };
    window.addEventListener('resize', f);
    return () => (window.removeEventListener('resize', f), clearTimeout(done));
  }, []);
  return s;
}

/** Cross-fading artwork: the new cover fades in over the old one (no flash). */
function Art({ url, className = '' }) {
  const [layers, setLayers] = useState(url ? [{ url, id: 0, shown: true }] : []);
  const n = useRef(1);
  useEffect(() => {
    if (!url) return;
    setLayers((ls) => (ls[ls.length - 1]?.url === url ? ls : [...ls.slice(-1), { url, id: n.current++, shown: false }]));
  }, [url]);
  const loaded = (id) => {
    setLayers((ls) => ls.map((l) => (l.id === id ? { ...l, shown: true } : l)));
    setTimeout(() => setLayers((ls) => (ls.length > 1 ? ls.slice(-1) : ls)), 450);
  };
  return (
    <div className={'m-art ' + className}>
      {!layers.length && <Icon.Note size={28} />}
      {layers.map((l) => (
        <img key={l.id} src={l.url} alt="" draggable={false} className={l.shown ? 'in' : ''} onLoad={() => loaded(l.id)} />
      ))}
    </div>
  );
}

export default function Mini() {
  const [s, setS] = useState(null);
  const [prefs, setPrefs] = useState({ pin: 'all', onTop: true, isMac: navigator.userAgent.includes('Mac') });
  const [t, setT] = useState(0);
  const [lyrOn, setLyrOn] = useState(false);
  const [lyrEditing, setLyrEditing] = useState(false);
  useEffect(() => {
    const take = (p) => p && (setLyrOn(!!p.open), setLyrEditing(!!p.open && p.locked === false));
    const off = bridge.onLyricsPrefs?.(take) || (() => {});
    bridge.lyricsPrefs?.().then(take);
    return off;
  }, []);
  const base = useRef({ t: 0, at: 0 });
  const { w, h } = useWinSize();
  // the options bar slides up at the bottom while the pointer is over the window
  // (the app watches the pointer for us, so it works over the cover art and when unfocused)
  const [edge, setEdge] = useState(null);
  useEffect(() => {
    const off = bridge.onMiniHover?.((on) => setEdge(on ? 'bottom' : null)) || (() => {});
    // fallback for the plain-browser preview
    const enter = () => !bridge.onMiniHover && setEdge('bottom');
    const leave = () => !bridge.onMiniHover && setEdge(null);
    document.documentElement.addEventListener('mouseenter', enter);
    document.documentElement.addEventListener('mouseleave', leave);
    return () => {
      off();
      document.documentElement.removeEventListener('mouseenter', enter);
      document.documentElement.removeEventListener('mouseleave', leave);
    };
  }, []);
  const aspect = w / Math.max(1, h);
  const target =
    h < 150
      ? 'bar'
      : w >= 380 && (aspect >= 1.6 || (h < 300 && aspect >= 1.3))
      ? 'wide'
      : h >= 440 && w >= 260 && aspect < 0.8
      ? 'tall'
      : h >= 200
      ? 'art'
      : 'bar';
  // Switch layouts with a view transition: art, title, controls and progress glide to their new spots.
  const [layout, setLayout] = useState(target);
  const vtRef = useRef(null);
  useLayoutEffect(() => {
    if (target === layout) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // (a glide needs the window to hold still; while you drag its edge the new layout is simply there)
    if (!document.startViewTransition || reduce || dragging) return setLayout(target);
    try {
      vtRef.current?.skipTransition();
    } catch {}
    vtRef.current = document.startViewTransition(() => flushSync(() => setLayout(target)));
  }, [target, layout]);
  const tiny = layout === 'bar' && w < 360;
  const showTime = layout === 'bar' && w >= 430;

  useEffect(() => {
    const off1 = bridge.onPlayerState((st) => {
      setS(st);
      base.current = { t: st.time || 0, at: st.at || Date.now() };
      setT(st.time || 0);
    });
    const off2 = bridge.onMiniPrefs((p) => setPrefs((x) => ({ ...x, ...p })));
    bridge.miniPrefs().then((p) => p && setPrefs((x) => ({ ...x, ...p })));
    return () => {
      off1();
      off2();
    };
  }, []);

  useEffect(() => {
    if (!s?.playing) return;
    const tick = () => setT(Math.min(s.duration || 1e9, base.current.t + (Date.now() - base.current.at) / 1000));
    tick();
    const iv = setInterval(tick, 250); // the bar glides between updates (CSS), so 4/s is plenty
    return () => clearInterval(iv);
  }, [s?.playing, s?.duration]);

  useEffect(() => {
    document.documentElement.style.setProperty('--accent', s?.accent || '#D9553F');
  }, [s?.accent]);

  const c = (cmd, arg) => bridge.miniCmd(cmd, arg);
  const track = s?.track;
  // dragging the playhead: it stays under the pointer, the song comes along
  const [held, setHeld] = useState(null);
  const at = held ?? t;
  const pct = s?.duration ? Math.min(100, (at / s.duration) * 100) : 0;
  const art = track?.thumb ? sizedThumb(track.thumb, 720) : null;
  const big = layout !== 'bar';
  const lyricLine = big && !lyrOn && (layout !== 'art' || h >= 300) ? <MiniLyric s={s} /> : null;
  const artists = s?.ad ? 'Ad' : (track?.artists || []).map((a) => a.name).join(', ');

  const segRef = useRef(null);
  // which pop-out is open ('vol' | 'list'): they live in their own window above / beside this one
  const [popKind, setPopKind] = useState(null);
  useEffect(() => bridge.onMiniPop?.((p) => setPopKind(p.kind)) || undefined, []);
  useSlidePill(segRef, prefs.pin + (edge ? '1' : '0'));
  // volume + song list live with the playback controls, at every size
  const volBtn = <VolumeButton vol={s?.volume} open={popKind === 'vol'} />;
  const listBtn = (
    <button className={'mb m-listbtn' + (popKind === 'list' ? ' on' : '')} title="All songs in this playlist" onClick={(e) => askPop('list', e.currentTarget)} disabled={!track}>
      <Icon.List size={15} />
    </button>
  );
  const winBtns = (
    <div className="m-win">
      {prefs.isMac && (
        <div className="m-seg slide" role="group" aria-label="Where the mini player lives" ref={segRef}>
          <button className={prefs.pin === 'here' ? 'on' : ''} title="Pin to this Space / full-screen app (⌃⌥M brings it to another one)" onClick={() => bridge.setMini({ pin: 'here' })}>
            <Icon.Pin size={12} /> <span>Pin</span>
          </button>
          <button className={prefs.pin === 'all' ? 'on' : ''} title={"Follow me: same spot on every Space and full-screen app" + (prefs.native === false ? " (basic mode)" : "")} onClick={() => bridge.setMini({ pin: 'all' })}>
            <Icon.PinAll size={12} /> <span>Follow</span>
          </button>
        </div>
      )}
      <div className={'lyr-group lg-sm' + (lyrOn ? ' open' : '')} role="group" aria-label="Desktop lyrics">
        <button className={'lg-main' + (lyrOn ? ' on' : '')} title={lyrOn ? 'Hide desktop lyrics' : 'Show lyrics on your screen'} onClick={() => c('lyrics')}>
          <Icon.LyricsScreen size={14} />
        </button>
        <button className={'lg-edit' + (lyrEditing ? ' on' : '')} tabIndex={lyrOn ? 0 : -1} title={lyrEditing ? 'Done editing lyrics' : 'Edit how the lyrics look and where they sit'} onClick={() => bridge.setLyrics({ locked: lyrEditing })}>
          {lyrEditing ? 'Done' : 'Edit'}
        </button>
      </div>
      <button className="mb" title="Lock: see-through and click-through (⌃⌥L)" onClick={() => bridge.setMini({ locked: true })}>
        <Icon.Lock size={13} />
      </button>
      <button className="mb" title="More options" onClick={() => c('menu')}>
        <Icon.More size={14} />
      </button>
      <button className="mb m-expand" title="Open Tomocco Music" onClick={() => c('open-main')}>
        <Icon.Expand size={13} />
      </button>
      <button className="mb" title="Close mini player (lyrics you switched on here close with it) · ⌃⌥M brings it back" onClick={() => c('close')}>
        <Icon.Close size={13} />
      </button>
    </div>
  );

  const addBtn = (big) =>
    s?.smart ? (
      <button className={'m-smart-add' + (big ? ' big' : '')} title="Smart Shuffle suggestion — add it to this playlist" onClick={() => (s.contextPlaylist ? c('addTo', s.contextPlaylist.id) : c('add-menu'))} disabled={!track}>
        <Icon.Sparkle size={12} /> <span>Add</span>
      </button>
    ) : (
      <button className="mb" title="Add to playlist / Liked Music" onClick={() => c('add-menu')} disabled={!track}>
        <Icon.PlusCircle size={17} />
      </button>
    );

  const smartBtn = (
    <button className={'mb m-smartbtn' + (s?.smartOn ? ' accent' : '')} title={s?.smartOn ? 'Smart Shuffle is on' : s?.canSmart ? 'Smart Shuffle: mix in new songs that fit this playlist' : 'Smart Shuffle works in playlists'} onClick={() => c('smart')} disabled={!s?.canSmart && !s?.smartOn}>
      <Icon.Sparkle size={16} />
    </button>
  );

  const controls = (
    <div className="m-ctl">
      <button className={'mb m-mode' + (s?.shuffle ? ' accent' : '')} title={s?.shuffle ? 'Shuffle is on' : 'Shuffle'} onClick={() => c('shuffle', 'plain')}>
        <Icon.Shuffle size={15} />
      </button>
      <button className="mb" title="Previous" onClick={() => c('prev')} disabled={!track}>
        <Icon.Prev size={16} />
      </button>
      <button className="m-play" title={s?.playing ? 'Pause' : 'Play'} onClick={() => c('toggle')} disabled={!track}>
        {s?.playing ? <Icon.Pause size={16} /> : <Icon.Play size={16} />}
      </button>
      <button className="mb" title="Next" onClick={() => c('next')} disabled={!track}>
        <Icon.Next size={16} />
      </button>
        <button className={'mb m-mode' + (s?.repeat && s.repeat !== 'off' ? ' accent' : '')} title="Repeat" onClick={() => c('repeat')}>
          <Icon.Repeat size={15} />
          {s?.repeat === 'one' && <span className="one">1</span>}
        </button>
    </div>
  );

  const progress = (
    <div
      className={'m-prog' + (held != null ? ' dragging' : '')}
      onPointerDown={(e) => {
        const move = (v) => (setHeld(v), c('scrub', v));
        dragBar(e, s?.ad ? 0 : s?.duration, move, (v) => {
          c('scrubEnd', v);
          base.current = { t: v, at: Date.now() };
          setT(v);
          setHeld(null);
        });
      }}
    >
      <div className="m-prog-track">
        <div className="m-prog-fill" style={{ transform: `scaleX(${pct / 100})` }} />
      </div>
    </div>
  );

  const locked = !!prefs.locked;
  const lockBadge = null;
  const titles = (
    <div className="m-text m-main-text">
      <div className="t">
        {s?.smart && <Icon.Sparkle size={11} className="smart-mark" />}
        {track?.title || 'Nothing playing'}
      </div>
      <div className="s">{track ? artists : 'Pick something in Tomocco Music'}</div>
    </div>
  );

  const times = (
    <>
      <span className="m-time">{secToDuration(at)}</span>
      <span className="m-time right">{secToDuration(s?.duration || 0)}</span>
    </>
  );

  // roomy layouts: times beside the controls + a volume row; small ones: volume and list beside the controls
  const roomy = layout === 'tall' || (layout === 'art' && w >= 360 && h >= 360);
  const volRow = (
    <div className="m-volrow">
      <InlineVolume vol={s?.volume} />
      {listBtn}
    </div>
  );
  const ctlRow = (
    <div className="m-card-row">
      {roomy ? <span className="m-time">{secToDuration(at)}</span> : volBtn}
      {controls}
      {roomy ? <span className="m-time right">{secToDuration(s?.duration || 0)}</span> : listBtn}
    </div>
  );
  const progRow = roomy || locked ? progress : (
    <div className="m-progrow">
      <span className="m-time">{secToDuration(at)}</span>
      {progress}
      <span className="m-time">{secToDuration(s?.duration || 0)}</span>
    </div>
  );

  if (layout === 'wide')
    return (
      <Shell edge={locked ? null : edge} bar={winBtns} className={'wide' + (locked ? ' locked' : '')} onMenu={() => !locked && c('menu')} cover={art}>
        <div className="m-wide">
          <div className="m-wide-main">
            <div className="m-wide-top">
              {titles}
              {!locked && smartBtn}
              {!locked && addBtn(true)}
            </div>
            {lyricLine}
            {!locked && (
              <div className="m-wide-ctl">
                {controls}
                <span className="m-side">
                  <InlineVolume vol={s?.volume} />
                  {listBtn}
                </span>
              </div>
            )}
            <div className="m-wide-prog">
              {progress}
              <div className="m-wide-times">{times}</div>
            </div>
          </div>
        </div>
      </Shell>
    );

  if (layout === 'art')
    return (
      <Shell edge={locked ? null : edge} bar={winBtns} className={'art' + (locked ? ' locked' : '')} onMenu={() => !locked && c('menu')}>
        <div className="m-artlay">
          <Art url={art} className="m-artlay-art" />
          <div className="m-glass">
            <div className="m-wide-top">
              {titles}
              {!locked && smartBtn}
              {!locked && addBtn(true)}
            </div>
            {lyricLine}
            {progRow}
            {!locked && ctlRow}
            {!locked && roomy && volRow}
          </div>
        </div>
      </Shell>
    );

  if (layout === 'bar')
    return (
      <Shell edge={locked ? null : edge} bar={winBtns} className={'bar' + (tiny ? ' tiny' : '') + (locked ? ' locked' : '')} onMenu={() => !locked && c('menu')} cover={art}>
        <div className="m-bar-main">
          <div className="m-bar-top">
            {titles}
            {!locked && (
              <span className="m-side">
                {smartBtn}
                {tiny ? addBtn(false) : volBtn}
                {!tiny && listBtn}
              </span>
            )}
          </div>
          {!locked && (
            <div className="m-bar-row">
              {tiny ? volBtn : addBtn(false)}
              {controls}
              {tiny && listBtn}
              {showTime && (
                <span className="m-time">
                  {secToDuration(at)} / {secToDuration(s?.duration || 0)}
                </span>
              )}
            </div>
          )}
          {progress}
        </div>
      </Shell>
    );

  return (
    <Shell edge={locked ? null : edge} bar={winBtns} className={layout + (locked ? ' locked' : '')} onMenu={() => !locked && c('menu')} ambient={art}>
      <div className="m-card">
        <div className="m-card-artwrap">
          <Art url={art} className="m-tile m-card-art" />
          {lockBadge}
        </div>
        <div className="m-card-info">
          <div className="m-card-titles">
            {titles}
            {!locked && addBtn(true)}
          </div>
          {lyricLine}
          {progRow}
          {!locked && ctlRow}
          {!locked && layout === 'tall' && volRow}
        </div>
      </div>
      {layout === 'tall' && !locked && (
        <div className="m-next">
          <div className="m-next-head">
            <span>Up next{s?.contextTitle ? ` · ${s.contextTitle}` : ''}</span>
            <button className="m-chip" onClick={(e) => askPop('list', e.currentTarget)} title="Every song in this playlist">
              <Icon.List size={11} /> All
            </button>
            {s?.canSmart && (
              <button className={'m-chip' + (s?.smartOn ? ' on' : '')} onClick={() => c('smart')} title="Mix in new songs that fit this playlist">
                <Icon.Sparkle size={11} /> Smart Shuffle
              </button>
            )}
          </div>
          <div className="m-next-list">
            {(s?.upNext || []).map((n) => (
              <div key={n.uid ?? n.videoId} className={'m-next-row' + (n.smart ? ' smart' : '')} onClick={() => c('jump', n.uid)}>
                {n.thumb ? <img src={sizedThumb(n.thumb, 96)} alt="" draggable={false} /> : <span className="m-next-ph" />}
                <div className="m-text">
                  <div className="t">
                    {n.smart && <Icon.Sparkle size={10} className="smart-mark" />}
                    {n.title}
                  </div>
                  <div className="s">{(n.artists || []).map((a) => a.name).join(', ')}</div>
                </div>
              </div>
            ))}
            {!s?.upNext?.length && <div className="m-empty">Nothing queued</div>}
          </div>
        </div>
      )}
    </Shell>
  );
}

/** Window shell: content in the middle, options bar slides in at the top or bottom edge. */
function Shell({ edge, bar, className, onMenu, children, ambient, cover }) {
  return (
    <div className={'mini ' + className + (edge ? ' edge-' + edge : '')} onContextMenu={(e) => (e.preventDefault(), onMenu())}>
      <Ambient url={ambient} />
      {cover !== undefined && (
        <div className="m-cover" aria-hidden>
          <Art url={cover} />
        </div>
      )}
      <div className="m-content" key={className.split(' ')[0]}>
        {children}
      </div>
      <div className="m-edge bottom" aria-hidden={edge !== 'bottom'}>
        {bar}
      </div>
    </div>
  );
}

/** The tiny always-clickable unlock button shown while the mini player is locked. */
export function Badge() {
  return (
    <button className="m-badge" title="Unlock the mini player (⌃⌥L)" onClick={() => bridge.badgeUnlock?.()}>
      <Icon.Lock size={13} />
    </button>
  );
}
