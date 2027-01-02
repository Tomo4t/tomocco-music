// The phone layout: tabs at the bottom, a bar with the song above them, and full-screen sheets you pull up and down.
// Everything that moves follows the finger and lands on a spring, so nothing ever snaps.
import './phone.css';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as Icon from './components/Icons.jsx';
import { Thumb, ArtistLinks, trackMenu, addSuggestionOrPick } from './components/common.jsx';
import { Toasts, ModalBody, QueuePanel, ProgressBar, useSmoothTime, UpdatePill, accountMenu } from './components/Layout.jsx';
import { DevicesButton, Elsewhere } from './components/Devices.jsx';
import { sync, elsewhere } from './lib/sync.js';
import { LyricsView } from './views/Views.jsx';
import { useStore } from './lib/store.js';
import { nav, go, back, openItem } from './lib/nav.js';
import { ui, openMenu, closeMenu, closeModal, openModal, toast } from './lib/ui.js';
import { library } from './lib/library.js';
import * as P from './lib/player.js';
import * as api from './lib/api.js';
import { bridge } from './lib/api.js';
import { player } from './lib/player.js';
import { secToDuration, sizedThumb } from './lib/parse.js';
import { dominantColor, fallbackColor } from './lib/color.js';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const buzz = () => bridge.haptic?.();

// ---------------- sheets ----------------
/**
 * A sheet that slides up. `full`: as tall as the screen; otherwise as tall as what's in it, over a dimmed page.
 * Pull it down anywhere to close it (a list inside scrolls first). grab(touchEvent) lets something else pull it up.
 */
function Sheet({ open, onClose, onOpen, full = false, keep = false, className = '', handle, onP, sideways, children }) {
  const el = useRef(null);
  const dim = useRef(null);
  const s = useRef({ y: null, v: 0, to: 0, raf: 0, last: 0 }).current;
  const [shown, setShown] = useState(open || keep);
  const props = useRef({});
  props.current = { onClose, onOpen, onP, sideways, open };
  const H = () => (full ? window.innerHeight : el.current?.offsetHeight || window.innerHeight);

  const paint = () => {
    const n = el.current;
    if (!n) return;
    const p = 1 - clamp(s.y / H());
    n.style.transform = `translate3d(0,${Math.max(0, s.y).toFixed(1)}px,0)`;
    n.style.visibility = p <= 0.002 ? 'hidden' : 'visible';
    if (dim.current) ((dim.current.style.opacity = (p * 0.6).toFixed(3)), (dim.current.style.pointerEvents = p > 0.05 && s.to === 0 ? 'auto' : 'none'));
    props.current.onP?.(p);
  };
  const run = (to, v = s.v) => {
    s.to = to;
    s.v = v;
    cancelAnimationFrame(s.raf);
    s.last = 0;
    const tick = (t) => {
      const dt = Math.min(0.12, s.last ? (t - s.last) / 1000 : 0.016);
      s.last = t;
      // in steps of at most 8 ms: just as long, and as smooth as it can be, on a phone that draws few frames
      const n = Math.max(2, Math.ceil(dt / 0.008));
      for (let i = 0; i < n; i++) {
        s.v += (-340 * (s.y - s.to) - 35 * s.v) * (dt / n);
        s.y += s.v * (dt / n);
      }
      if (Math.abs(s.y - s.to) < 0.5 && Math.abs(s.v) < 12) {
        s.y = s.to;
        s.v = 0;
        paint();
        if (s.to > 0 && !keep) setShown(false);
        return;
      }
      paint();
      s.raf = requestAnimationFrame(tick);
    };
    s.raf = requestAnimationFrame(tick);
  };
  useLayoutEffect(() => {
    if (open && !shown) return setShown(true);
    if (!el.current) return;
    if (s.y === null) ((s.y = H()), paint());
    if (s.held) return;
    run(open ? 0 : H());
  }, [open, shown]);
  useEffect(() => {
    const f = () => el.current && !props.current.open && !s.held && ((s.y = H()), paint());
    window.addEventListener('resize', f);
    return () => (window.removeEventListener('resize', f), cancelAnimationFrame(s.raf));
  }, []);

  // the finger: which way it goes decides what it moves
  const begin = (e, up = false) => {
    if (e.touches.length > 1 || e.target.closest('[data-nodrag], input, textarea, select')) return;
    const t0 = e.touches[0];
    const from = { x: t0.clientX, y: t0.clientY };
    const scroller = up ? null : e.target.closest('.sheet-scroll');
    const inPager = e.target.closest('.np-pager, .mb-song');
    let way = null;
    let y0 = 0;
    let pts = [];
    const move = (ev) => {
      const t = ev.touches[0];
      const dx = t.clientX - from.x;
      const dy = t.clientY - from.y;
      if (!way) {
        if (Math.hypot(dx, dy) < 9) return;
        if (Math.abs(dx) > Math.abs(dy) * 1.1) way = inPager && props.current.sideways ? 'x' : 'no';
        else if (up ? dy < 0 : dy > 0 && !(scroller && scroller.scrollTop > 0)) way = 'y';
        else way = 'no';
        if (way === 'y') {
          s.held = true;
          cancelAnimationFrame(s.raf);
          if (up) props.current.onOpen?.();
          y0 = s.y - dy;
        }
        if (way === 'x') props.current.sideways.start(from.x + (dx > 0 ? 9 : -9));
      }
      if (way === 'no') return end();
      if (ev.cancelable) ev.preventDefault();
      if (way === 'x') return props.current.sideways.move(t.clientX);
      s.y = clamp(y0 + dy, 0, H());
      const now = performance.now();
      pts.push([now, t.clientY]);
      while (pts.length > 2 && now - pts[0][0] > 90) pts.shift();
      paint();
    };
    const end = () => {
      window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', end);
      window.removeEventListener('touchcancel', end);
      if (way === 'x') props.current.sideways.end();
      if (way !== 'y') return;
      s.held = false;
      const a = pts[0];
      const b = pts[pts.length - 1];
      const v = a && b && b[0] > a[0] ? ((b[1] - a[1]) / (b[0] - a[0])) * 1000 : 0;
      const close = v > 500 ? true : v < -500 ? false : s.y > H() * (up ? 0.72 : 0.3);
      run(close ? H() : 0, v);
      if (close) props.current.onClose?.();
      else props.current.onOpen?.();
    };
    window.addEventListener('touchmove', move, { passive: false });
    window.addEventListener('touchend', end);
    window.addEventListener('touchcancel', end);
  };
  if (handle) handle.current = (e) => begin(e, true);
  if (!shown && !keep) return null;
  return (
    <>
      {!full && <div className="sheet-dim" ref={dim} onClick={() => onClose?.()} />}
      <div className={'sheet ' + (full ? 'full ' : 'auto ') + className} ref={el} onTouchStart={(e) => begin(e)} aria-hidden={!open}>
        {!full && <i className="sheet-grip" />}
        {children}
      </div>
    </>
  );
}

/** Left / right on the cover: the next or the last song comes in under your finger. */
function usePager(strip, { prev, next, onPrev, onNext }) {
  const st = useRef({ x: 0, v: 0, raf: 0 }).current;
  const now = useRef({});
  now.current = { prev, next, onPrev, onNext };
  const W = () => strip.current?.parentElement.offsetWidth || window.innerWidth;
  const paint = () => strip.current && (strip.current.style.transform = `translate3d(${st.x.toFixed(1)}px,0,0)`);
  const run = (to, done) => {
    cancelAnimationFrame(st.raf);
    let last = 0;
    const tick = (t) => {
      const dt = Math.min(0.12, last ? (t - last) / 1000 : 0.016);
      last = t;
      const n = Math.max(2, Math.ceil(dt / 0.008));
      for (let i = 0; i < n; i++) ((st.v += (-420 * (st.x - to) - 38 * st.v) * (dt / n)), (st.x += st.v * (dt / n)));
      if (Math.abs(st.x - to) < 0.6 && Math.abs(st.v) < 14) return ((st.x = to), (st.v = 0), paint(), done?.());
      paint();
      st.raf = requestAnimationFrame(tick);
    };
    st.raf = requestAnimationFrame(tick);
  };
  const reset = () => (cancelAnimationFrame(st.raf), (st.x = 0), (st.v = 0), paint());
  return {
    reset,
    start: (x) => (cancelAnimationFrame(st.raf), (st.from = x - st.x), (st.pts = [])),
    move: (x) => {
      let d = x - st.from;
      if ((d > 0 && !now.current.prev) || (d < 0 && !now.current.next)) d *= 0.25; // nothing there: it gives a little
      st.x = d;
      const t = performance.now();
      st.pts.push([t, x]);
      while (st.pts.length > 2 && t - st.pts[0][0] > 90) st.pts.shift();
      paint();
    },
    end: () => {
      const a = st.pts[0];
      const b = st.pts[st.pts.length - 1];
      st.v = a && b && b[0] > a[0] ? ((b[1] - a[1]) / (b[0] - a[0])) * 1000 : 0;
      const w = W();
      const far = st.x + st.v * 0.12;
      if (far < -w * 0.4 && now.current.next) run(-w, () => now.current.onNext());
      else if (far > w * 0.4 && now.current.prev) run(w, () => now.current.onPrev());
      else run(0);
    },
  };
}

// ---------------- the song ----------------
function useSong() {
  const s = useStore(player, (x) => ({ current: x.current, playing: x.playing, shuffle: x.shuffle, smart: x.smart, smartBusy: x.smartBusy, repeat: x.repeat, ad: x.status.ad, likeStatus: x.likeStatus, loading: x.loading, state: x.status.state, context: x.context, pos: x.pos, order: x.order, ctx: x.contextTracks, userQueue: x.userQueue, from: x.from }));
  useStore(library, (x) => x.version);
  const t = s.current;
  return {
    ...s,
    t,
    liked: !!t && (library.get().liked.has(t.videoId) || s.likeStatus === 'LIKE'),
    busy: s.playing && (s.state === 3 || s.loading),
    nextT: s.userQueue[0] || s.ctx[s.order[s.pos + 1]] || null,
    prevT: s.pos > 0 ? s.ctx[s.order[s.pos - 1]] : null,
  };
}
/** Really the last song (the button first goes back to the start of this one). */
const goPrev = () => (player.get().pos > 0 ? P.jumpToContext(player.get().pos - 1) : P.prev());

function useSongColor(t) {
  const [c, setC] = useState('#2D2D30');
  useEffect(() => {
    let live = true;
    if (t) dominantColor(t.thumb).then((x) => live && setC(x || fallbackColor(t.title || '')));
    return () => (live = false);
  }, [t?.thumb, t?.videoId]);
  return c;
}

function Heart({ s, size = 26 }) {
  const { t, liked } = s;
  if (!t || t.local) return null;
  if (t.smart)
    return (
      <button className="smart-add" onClick={(e) => (buzz(), addSuggestionOrPick(t, e))}>
        <Icon.Sparkle size={13} /> Add
      </button>
    );
  return (
    <button className={'icon-btn heart' + (liked ? ' on' : '')} aria-label={liked ? 'Remove from Liked Music' : 'Save to Liked Music'} onClick={() => (buzz(), P.toggleLike())}>
      {liked ? <Icon.HeartFill size={size} /> : <Icon.Heart size={size} />}
    </button>
  );
}

function MiniBar({ grab, onOpen, bar }) {
  const s = useSong();
  const { time, duration } = useSmoothTime();
  const color = useSongColor(s.t);
  const strip = useRef(null);
  const pager = usePager(strip, { prev: s.prevT, next: s.nextT, onNext: () => (buzz(), P.next()), onPrev: () => (buzz(), goPrev()) });
  useLayoutEffect(() => void pager.reset(), [s.t?.videoId, s.t?._uid]);
  // sideways skips, up opens the player
  const touch = (e) => {
    if (e.target.closest('button')) return;
    const x0 = e.touches[0].clientX;
    const y0 = e.touches[0].clientY;
    let way = null;
    const move = (ev) => {
      const dx = ev.touches[0].clientX - x0;
      const dy = ev.touches[0].clientY - y0;
      if (!way && Math.hypot(dx, dy) > 9) {
        way = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        if (way === 'x') pager.start(x0 + (dx > 0 ? 9 : -9));
      }
      if (way === 'x') (ev.cancelable && ev.preventDefault(), pager.move(ev.touches[0].clientX));
    };
    const end = () => {
      window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', end);
      window.removeEventListener('touchcancel', end);
      if (way === 'x') pager.end();
    };
    window.addEventListener('touchmove', move, { passive: false });
    window.addEventListener('touchend', end);
    window.addEventListener('touchcancel', end);
    grab.current?.(e);
  };
  if (!s.t) return null;
  const cell = (t, k) => (
    <div className="mb-cell" key={k}>
      {t && (
        <>
          <div className="t">{t.title}</div>
          <div className="s">{(t.artists || []).map((a) => a.name).join(', ')}</div>
        </>
      )}
    </div>
  );
  return (
    <div className="minibar" ref={bar} style={{ '--c': color }} onTouchStart={touch} onClick={(e) => !e.target.closest('button') && onOpen()}>
      <Thumb src={s.t.thumb} size={42} radius={8} />
      <div className="mb-song">
        <div className="mb-strip" ref={strip}>
          {cell(s.prevT, 'p')}
          {cell(s.t, 'c')}
          {cell(s.nextT, 'n')}
        </div>
      </div>
      <Heart s={s} size={22} />
      <button className={'icon-btn mb-play' + (s.busy ? ' pulse' : '')} aria-label={s.playing ? 'Pause' : 'Play'} onClick={() => (buzz(), P.togglePlay())}>
        {s.playing ? <Icon.Pause size={24} /> : <Icon.Play size={24} />}
      </button>
      <i className="mb-line" style={{ transform: `scaleX(${duration ? clamp(time / duration) : 0})` }} />
    </div>
  );
}

function Seek({ thin = false }) {
  const { time, duration, buffered } = useSmoothTime();
  const [held, setHeld] = useState(null);
  return (
    <div className={'np-seek' + (thin ? ' thin' : '')} data-nodrag>
      <ProgressBar value={time} max={duration} buffered={buffered} onSeek={P.scrubTo} onDone={P.scrubEnd} onDrag={setHeld} />
      <div className="np-times">
        <span>{secToDuration(held ?? time)}</span>
        <span>{secToDuration(duration)}</span>
      </div>
    </div>
  );
}

const SLEEP = [
  [10, '10 minutes'],
  [20, '20 minutes'],
  [30, '30 minutes'],
  [45, '45 minutes'],
  [60, '1 hour'],
  ['song', 'When this song ends'],
];
export const sleepUntil = { at: 0, v: null };
function sleepMenu(e, changed) {
  const set = (v) => {
    P.setSleep(v);
    Object.assign(sleepUntil, { v, at: Number(v) ? Date.now() + v * 60000 : 0 });
    changed();
    toast(!v ? 'Sleep timer off' : v === 'song' ? 'Stops after this song' : `Stops in ${SLEEP.find((x) => x[0] === v)[1]}`);
  };
  const items = [...SLEEP.map(([v, label]) => ({ label, on: sleepUntil.v === v, onClick: () => set(v) })), sleepUntil.v && { sep: true }, sleepUntil.v && { label: 'Turn off', onClick: () => set(null) }].filter(Boolean);
  items.head = { title: 'Sleep timer', sub: 'The music fades out and stops' };
  openMenu(e, items);
}
function useSleepLeft() {
  const [, tick] = useState(0);
  useEffect(() => {
    const off = P.onSleepEnd?.(() => (Object.assign(sleepUntil, { v: null, at: 0 }), tick((x) => x + 1)));
    const t = setInterval(() => sleepUntil.at && tick((x) => x + 1), 20000);
    return () => (off?.(), clearInterval(t));
  }, []);
  const left = sleepUntil.at ? Math.max(1, Math.ceil((sleepUntil.at - Date.now()) / 60000)) : 0;
  return [sleepUntil.v ? (left ? left + ' min' : 'This song') : null, () => tick((x) => x + 1)];
}

function NowPlaying({ sheet, onLyrics, onQueue }) {
  const s = useSong();
  const color = useSongColor(s.t);
  const [sleep, sleepChanged] = useSleepLeft();
  const eqOn = useStore(ui, (x) => !!x.settings.eq?.on);
  const { t } = s;
  if (!t) return null;
  const art = (x, k) => (
    <div className="np-cell" key={k}>
      {x && (
        <div className={'np-cover' + (k === 'c' && !s.playing ? ' rest' : '')}>
          <Thumb src={x.thumb} size="100%" radius={16} big />
        </div>
      )}
    </div>
  );
  const leave = (r) => (sheet.close(), go(r));
  return (
    <div className="np-page" style={{ '--np': color }}>
      <div className="np-top">
        <button className="icon-btn" onClick={sheet.close} aria-label="Close">
          <Icon.Back size={24} className="down" />
        </button>
        <button className="np-from" onClick={() => s.context?.route && leave(s.context.route)}>
          <span>Playing from</span>
          <b>{s.context?.title || 'Your music'}</b>
        </button>
        <button className="icon-btn" onClick={(e) => openMenu(e, trackMenu(t))} aria-label="More">
          <Icon.More size={24} />
        </button>
      </div>
      <div className="np-pager">
        <div className="np-strip" ref={sheet.strip}>
          {art(s.prevT, 'p')}
          {art(t, 'c')}
          {art(s.nextT, 'n')}
        </div>
      </div>
      <div className="np-body">
        <div className="np-name">
          <div>
            <div className="np-t" onClick={() => t.album?.id && leave({ name: 'album', id: t.album.id })}>
              {t.title}
            </div>
            <div className="np-a" onClickCapture={(e) => e.target.tagName === 'A' && sheet.close()}>
              {s.ad && <span className="ad-badge">Ad</span>}
              {t.explicit && <Icon.Explicit />}
              <ArtistLinks artists={t.artists} />
            </div>
          </div>
          <Heart s={s} size={28} />
        </div>
        <Seek />
        <div className="np-ctl">
          <button className={'icon-btn' + (s.shuffle || s.smart ? ' on' : '') + (s.smartBusy ? ' pulse' : '')} aria-label="Shuffle" onClick={() => (buzz(), P.toggleShuffle())}>
            {s.smart ? <Icon.SmartShuffle size={24} /> : <Icon.Shuffle size={24} />}
          </button>
          <button className="icon-btn" aria-label="Previous" onClick={() => (buzz(), P.prev())}>
            <Icon.Prev size={34} />
          </button>
          <button className={'np-play' + (s.busy ? ' busy' : '')} aria-label={s.playing ? 'Pause' : 'Play'} onClick={() => (buzz(), P.togglePlay())}>
            {s.playing ? <Icon.Pause size={30} /> : <Icon.Play size={30} />}
          </button>
          <button className="icon-btn" aria-label="Next" onClick={() => (buzz(), P.next())}>
            <Icon.Next size={34} />
          </button>
          <button className={'icon-btn' + (s.repeat !== 'off' ? ' on' : '')} aria-label="Repeat" onClick={() => (buzz(), P.cycleRepeat())}>
            <Icon.Repeat size={24} />
            {s.repeat === 'one' && <span className="one">1</span>}
          </button>
        </div>
        <div className="np-more">
          <button className="np-pill" onClick={onLyrics}>
            <Icon.Mic size={18} /> Lyrics
          </button>
          <span className="spacer" />
          <button className={'icon-btn' + (sleep ? ' on' : '')} aria-label="Sleep timer" onClick={(e) => sleepMenu(e, sleepChanged)}>
            <Icon.Clock size={21} />
            {sleep && <em>{sleep}</em>}
          </button>
          <button className={'icon-btn' + (eqOn ? ' on' : '')} aria-label="Equalizer" onClick={() => openModal({ type: 'eq' })}>
            <Icon.Equalizer size={21} />
          </button>
          <DevicesButton size={22} />
          <button className="icon-btn" aria-label="Queue" onClick={onQueue}>
            <Icon.Queue size={22} />
          </button>
        </div>
      </div>
    </div>
  );
}

function LyricsPage({ close }) {
  const s = useSong();
  const color = useSongColor(s.t);
  return (
    <div className="lyp" style={{ '--np': color }}>
      <div className="np-top">
        <button className="icon-btn" onClick={close} aria-label="Close">
          <Icon.Back size={24} className="down" />
        </button>
        <div className="lyp-name">
          <b>{s.t?.title}</b>
          <span>{(s.t?.artists || []).map((a) => a.name).join(', ')}</span>
        </div>
        <button className={'icon-btn' + (s.busy ? ' pulse' : '')} aria-label={s.playing ? 'Pause' : 'Play'} onClick={() => (buzz(), P.togglePlay())}>
          {s.playing ? <Icon.Pause size={26} /> : <Icon.Play size={26} />}
        </button>
      </div>
      <div className="lyp-scroll sheet-scroll">
        <LyricsView />
      </div>
      <div className="lyp-foot">
        <Seek thin />
      </div>
    </div>
  );
}

// ---------------- menus and settings from below ----------------
function MenuSheet() {
  const menu = useStore(ui, (s) => s.menu);
  const [kept, setKept] = useState(null);
  const [sub, setSub] = useState(null);
  useEffect(() => {
    if (menu) (setKept(menu), setSub(null));
  }, [menu]);
  const m = menu || kept;
  const items = sub ? sub.submenu : m?.items || [];
  const head = m?.head;
  const run = (it) => {
    if (it.disabled) return;
    if (it.submenu?.length) return setSub(it);
    closeMenu();
    it.onClick?.();
  };
  return (
    <Sheet open={!!menu} onClose={closeMenu} className="menu-sheet">
      {sub ? (
        <button className="ms-head back" onClick={() => setSub(null)}>
          <Icon.Back size={20} /> <b>{sub.label}</b>
        </button>
      ) : (
        head && (
          <div className="ms-head">
            {head.thumb !== undefined && <Thumb src={head.thumb} size={48} radius={8} />}
            <div>
              <b>{head.title}</b>
              {head.sub && <span>{head.sub}</span>}
            </div>
          </div>
        )
      )}
      <div className="ms-list sheet-scroll" key={sub ? sub.label : 'top'}>
        {items.map((it, i) =>
          it.sep ? (
            <i key={i} className="ctx-sep" />
          ) : (
            <button key={i} className={'ms-item' + (it.disabled ? ' disabled' : '') + (it.on ? ' on' : '')} onClick={() => run(it)}>
              <span className="ctx-icon">{it.icon}</span>
              <span className="ctx-label">{it.label}</span>
              {it.note && <span className="ctx-note">{it.note}</span>}
              {it.submenu?.length ? <Icon.Fwd size={16} /> : it.on ? <Icon.Check size={16} /> : null}
            </button>
          ),
        )}
      </div>
    </Sheet>
  );
}
function ModalSheet() {
  const modal = useStore(ui, (s) => s.modal);
  const [kept, setKept] = useState(null);
  useEffect(() => void (modal && setKept(modal)), [modal]);
  const m = modal || kept;
  return (
    <Sheet open={!!modal} onClose={closeModal} className="modal-sheet">
      <div className={'modal sheet-scroll' + (m?.type === 'eq' ? ' wide' : '')}>{m && <ModalBody modal={m} />}</div>
    </Sheet>
  );
}

// ---------------- top of the page ----------------
const HEROES = new Set(['playlist', 'album', 'artist']); // their picture goes up under the status bar
const ROOTS = { home: 'Home', explore: 'Explore', search: 'Search', library: 'Your Library' };

function Avatar() {
  const account = useStore(library, (s) => s.account);
  const accounts = useStore(library, (s) => s.accounts);
  return (
    <button className="avatar-btn" aria-label={account?.name || 'Account'} onClick={(e) => openMenu(e, accountMenu(account, accounts))}>
      {account?.photo ? <img src={account.photo} alt="" /> : <Icon.User size={18} />}
    </button>
  );
}

function SearchField({ r }) {
  const [q, setQ] = useState(r.q || '');
  const [focus, setFocus] = useState(false);
  const [sugs, setSugs] = useState([]);
  const input = useRef(null);
  useEffect(() => void (document.activeElement !== input.current && setQ(r.q || '')), [r.q]);
  useEffect(() => {
    if (!focus || q.trim().length < 2) return setSugs([]);
    let live = true;
    const t = setTimeout(() => api.suggestions(q.trim()).then((s) => live && setSugs(s.slice(0, 9))).catch(() => {}), 160);
    return () => ((live = false), clearTimeout(t));
  }, [q, focus]);
  const submit = (v) => {
    v = v.trim();
    input.current?.blur();
    setFocus(false);
    if (v) (setQ(v), go({ name: 'search', q: v }));
  };
  return (
    <>
      <div className={'searchbox' + (focus ? ' focus' : '')}>
        {focus || r.q ? (
          <button className="icon-btn" aria-label="Back" onClick={() => (focus ? (input.current.blur(), setFocus(false)) : (setQ(''), go({ name: 'search' })))}>
            <Icon.Back size={20} />
          </button>
        ) : (
          <Icon.Search size={20} />
        )}
        <input ref={input} value={q} placeholder="What do you want to play?" enterKeyHint="search" autoCapitalize="off" autoCorrect="off" onFocus={() => setFocus(true)} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit(q)} />
        {q && (
          <button className="icon-btn" aria-label="Clear" onClick={() => (setQ(''), input.current.focus())}>
            <Icon.Close size={18} />
          </button>
        )}
      </div>
      {focus && (
        <div className="suggest-page" onPointerDown={() => sugs.length || input.current.blur()}>
          {sugs.map((s, i) =>
            s.kind === 'query' ? (
              <button key={i} className="sug" onClick={() => submit(s.text)}>
                <Icon.Search size={18} /> <span className="t">{s.text}</span>
              </button>
            ) : (
              <button key={i} className="sug item" onClick={() => (setFocus(false), input.current.blur(), s.videoId ? P.playTrack(s) : openItem(s))}>
                <Thumb src={s.thumb} size={44} round={s.kind === 'artist'} radius={6} />
                <span>
                  <span className="t">{s.title}</span>
                  <span className="s">{(s.kind === 'track' ? 'Song' : s.kind[0].toUpperCase() + s.kind.slice(1)) + (s.artists?.length ? ' • ' + s.artists.map((a) => a.name).join(', ') : '')}</span>
                </span>
              </button>
            ),
          )}
        </div>
      )}
    </>
  );
}

function Top({ r, index }) {
  const root = ROOTS[r.name];
  const [solid, setSolid] = useState(false);
  const [title, setTitle] = useState('');
  useEffect(() => {
    const el = document.getElementById('mainview');
    if (!el) return;
    const f = () => {
      const h = el.querySelector('.hero-title, .page-title, .local-head h1');
      const past = h ? h.getBoundingClientRect().bottom < 60 : el.scrollTop > 120;
      setSolid(root ? el.scrollTop > 6 : past);
      if (h) setTitle(h.textContent);
    };
    f();
    el.addEventListener('scroll', f, { passive: true });
    return () => el.removeEventListener('scroll', f);
  }, [JSON.stringify(r), index]);
  if (r.name === 'search')
    return (
      <header className={'ptop root search'}>
        <SearchField r={r} />
      </header>
    );
  if (root)
    return (
      <header className={'ptop root' + (solid ? ' solid' : '')}>
        <Avatar />
        <h1>{root}</h1>
        <UpdatePill />
        <button className="icon-btn" aria-label="Settings" onClick={() => openModal({ type: 'settings' })}>
          <Icon.Settings size={22} />
        </button>
      </header>
    );
  return (
    <header className={'ptop sub' + (solid ? ' solid' : '')}>
      <button className="round-btn" aria-label="Back" onClick={() => (nav.get().index ? back() : go({ name: 'home' }))}>
        <Icon.Back size={20} />
      </button>
      <b className="ptop-title">{title}</b>
      <span style={{ width: 40 }} />
    </header>
  );
}

function Tabs({ r }) {
  // which tab a page belongs to: the last tab you were on before it
  const tab = useStore(nav, (s) => {
    for (let i = s.index; i >= 0; i--) if (ROOTS[s.stack[i].name]) return s.stack[i].name;
    return 'home';
  });
  const press = (name) => {
    if (r.name === name) {
      if (name === 'search') return r.q ? go({ name }) : document.querySelector('.ptop input')?.focus();
      return document.getElementById('mainview')?.scrollTo({ top: 0, behavior: 'smooth' });
    }
    go({ name });
  };
  const I = { home: tab === 'home' ? Icon.HomeFill : Icon.Home, explore: Icon.Compass, search: Icon.Search, library: Icon.Library };
  return (
    <nav className="tabs">
      {Object.entries({ home: 'Home', explore: 'Explore', search: 'Search', library: 'Library' }).map(([k, label]) => {
        const G = I[k];
        return (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => press(k)}>
            <G size={24} />
            <span>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}

// ---------------- everything together ----------------
export function PhoneShell({ offline, router }) {
  const r = useStore(nav, (s) => s.stack[s.index]);
  const index = useStore(nav, (s) => s.index);
  const has = useStore(player, (s) => !!s.current);
  const song = useSong();
  const other = useStore(sync, (s) => !!elsewhere(s, song.playing));
  const [np, setNp] = useState(false);
  const [ly, setLy] = useState(false);
  const [qu, setQu] = useState(false);
  const grab = useRef(null);
  const strip = useRef(null);
  const page = useRef(null);
  const bar = useRef(null);
  const pager = usePager(strip, { prev: song.prevT, next: song.nextT, onNext: () => (buzz(), P.next()), onPrev: () => (buzz(), goPrev()) });
  useLayoutEffect(() => void pager.reset(), [song.t?.videoId, song.t?._uid]);
  useEffect(() => void (!has && (setNp(false), setLy(false))), [has]);
  // the song's own page opens over everything: a link in it (artist, album) closes it first
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    (setNp(false), setLy(false), setQu(false));
  }, [JSON.stringify(r)]);

  // the seek bar you see: Android's "back" swipe from the edge keeps its hands off it
  useEffect(() => {
    if (!bridge.edge) return;
    const tell = () => {
      const e = (np || ly) && document.querySelector(ly ? '.lyp .np-seek' : '.np-page .np-seek');
      if (!e) return bridge.edge();
      // where it will be once the sheet has arrived
      const b = e.getBoundingClientRect();
      const y = b.top - e.closest('.sheet').getBoundingClientRect().top;
      bridge.edge(Math.round(y) - 8, Math.round(y + b.height));
    };
    const t = setTimeout(tell, 60);
    window.addEventListener('resize', tell);
    return () => (clearTimeout(t), window.removeEventListener('resize', tell));
  }, [np, ly]);

  // Android's back: the topmost thing closes first. False: nothing left, the app goes to the background
  const st = useRef({});
  st.current = { np, ly, qu };
  useEffect(() => {
    window.__back = () => {
      const u = ui.get();
      if (u.menu) return closeMenu(), true;
      if (u.modal) return closeModal(), true;
      if (st.current.qu) return setQu(false), true;
      if (st.current.ly) return setLy(false), true;
      if (st.current.np) return setNp(false), true;
      if (document.activeElement?.matches?.('.ptop input')) return document.activeElement.blur(), document.querySelector('.searchbox .icon-btn')?.click(), true;
      const n = nav.get();
      if (n.index > 0) return back(), true;
      if (n.stack[0].name !== 'home') return go({ name: 'home' }), true;
      return false;
    };
    window.__openPlayer = () => player.get().current && setNp(true);
    return () => (delete window.__back, delete window.__openPlayer);
  }, []);
  // the page steps back a little while the player comes up
  const onP = (p) => {
    if (bar.current) bar.current.style.opacity = clamp(1 - p * 4).toFixed(3);
    if (page.current) page.current.style.transform = p > 0.002 && p < 0.998 ? `scale(${(1 - p * 0.05).toFixed(4)})` : '';
  };
  return (
    <div className={'phone' + (has ? ' has-song' : '') + (other ? ' has-else' : '')}>
      <div className={'ppage' + (ROOTS[r.name] ? ' root' : '') + (HEROES.has(r.name) ? '' : ' pad')} ref={page}>
        {router}
        <Top r={r} index={index} />
        {offline}
      </div>
      <div className="pbottom">
        <Elsewhere />
        <MiniBar grab={grab} onOpen={() => setNp(true)} bar={bar} />
        <Tabs r={r} />
      </div>
      <Sheet full keep open={np} onClose={() => setNp(false)} onOpen={() => setNp(true)} handle={grab} onP={onP} sideways={pager} className="np-sheet">
        <NowPlaying sheet={{ close: () => setNp(false), strip }} onLyrics={() => setLy(true)} onQueue={() => setQu(true)} />
      </Sheet>
      <Sheet full open={ly} onClose={() => setLy(false)} className="ly-sheet">
        <LyricsPage close={() => setLy(false)} />
      </Sheet>
      <Sheet open={qu} onClose={() => setQu(false)} className="queue-sheet">
        <QueuePanel onClose={() => setQu(false)} />
      </Sheet>
      <ModalSheet />
      <MenuSheet />
      <Toasts />
    </div>
  );
}
