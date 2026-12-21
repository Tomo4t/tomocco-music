// Mini player extras: volume (button + popover, or inline) and the playlist panel.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as Icon from './Icons.jsx';
import { bridge } from '../lib/api.js';
import { sizedThumb, secToDuration } from '../lib/parse.js';

const c = (cmd, arg) => bridge.miniCmd(cmd, arg);

/** Volume value that follows the player but never jumps under your finger. */
function useVolume(vol) {
  const [v, setV] = useState(vol ?? 100);
  const dragging = useRef(false);
  const last = useRef(0);
  const trail = useRef(0);
  const touched = useRef(-1e9);
  useEffect(() => {
    if (vol == null) return;
    // right after you change it, older values are still on their way back: wait for them to pass
    const wait = 600 - (performance.now() - touched.current);
    const take = () => !dragging.current && setV(vol);
    if (wait <= 0) return take();
    const t = setTimeout(take, wait);
    return () => clearTimeout(t);
  }, [vol]);
  const set = (n) => {
    const x = Math.max(0, Math.min(100, Math.round(n)));
    setV(x);
    const now = performance.now();
    touched.current = now;
    clearTimeout(trail.current); // an older value must never land after a newer one
    if (now - last.current > 30) {
      last.current = now;
      c('volume', x);
    } else trail.current = setTimeout(() => c('volume', x), 35);
  };
  return { v, set, dragging };
}

function VolIcon({ v, size = 14 }) {
  return <Icon.Volume size={size} level={v === 0 ? 0 : v < 34 ? 1 : v < 67 ? 2 : 3} />;
}

function Slider({ value, onChange, dragging, vertical = false }) {
  const ref = useRef(null);
  const [held, setHeld] = useState(false);
  const hold = (on) => {
    dragging.current = on;
    setHeld(on);
    if (vertical) c('pop-hold', on);
  };
  const down = (e) => {
    const el = ref.current;
    el.setPointerCapture(e.pointerId);
    const r = el.getBoundingClientRect();
    const go = (ev) => onChange(vertical ? ((r.bottom - ev.clientY) / r.height) * 100 : ((ev.clientX - r.left) / r.width) * 100);
    go(e); // a click glides there; dragging follows the pointer exactly
    const move = (ev) => {
      if (!dragging.current) hold(true);
      go(ev);
    };
    const up = () => {
      hold(false);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  return (
    <div
      ref={ref}
      className={'m-vol-track' + (vertical ? ' v' : '') + (held ? ' held' : '')}
      onPointerDown={down}
      role="slider"
      aria-label="Volume"
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') onChange(value + 5);
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') onChange(value - 5);
      }}
    >
      <i className="m-vol-fill" style={{ [vertical ? 'height' : 'width']: value + '%' }} />
      <i className="m-vol-knob" style={{ [vertical ? 'bottom' : 'left']: value + '%' }} />
    </div>
  );
}

/** Ask the app to open / close a pop-out at this button. */
export function askPop(kind, el) {
  const r = el.getBoundingClientRect();
  c('pop', { kind, x: r.x, y: r.y, w: r.width, h: r.height });
}

/** Speaker button next to the playback controls: click for the slider, scroll to change. */
export function VolumeButton({ vol, open }) {
  const { v, set } = useVolume(vol);
  return (
    <button className={'mb m-volbtn' + (open ? ' on' : '')} title={`Volume ${v}% · scroll to change`} onClick={(e) => askPop('vol', e.currentTarget)} onWheel={(e) => set(v - Math.sign(e.deltaY) * 5)}>
      <VolIcon v={v} />
    </button>
  );
}

function VolumePanel({ vol }) {
  const { v, set, dragging } = useVolume(vol);
  const before = useRef(70);
  return (
    <div className="m-volpanel" onWheel={(e) => set(v - Math.sign(e.deltaY) * 5)}>
      <em>{v}</em>
      <Slider value={v} onChange={set} dragging={dragging} vertical />
      <button className="mb" title={v ? 'Mute' : 'Unmute'} onClick={() => (v > 0 ? ((before.current = v), set(0)) : set(before.current || 70))}>
        <VolIcon v={v} />
      </button>
    </div>
  );
}

/** The pop-out window: holds the volume or the song list, and animates it in and out. */
export function MiniPop() {
  const [s, setS] = useState(null);
  const [data, setData] = useState(null);
  const [st, setSt] = useState({ kind: null, side: 'above' });
  const [shown, setShown] = useState(null); // stays while it fades out
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const offs = [bridge.onPlayerState(setS), bridge.onMiniList?.(setData), bridge.onMiniPop?.(setSt)];
    const esc = (e) => e.key === 'Escape' && c('pop-close');
    window.addEventListener('keydown', esc);
    return () => (offs.forEach((f) => f?.()), window.removeEventListener('keydown', esc));
  }, []);
  useEffect(() => {
    document.documentElement.style.setProperty('--accent', s?.accent || '#D9553F');
  }, [s?.accent]);
  useEffect(() => {
    if (st.kind) {
      // draw it closed first, then let it glide open
      setShown(st.kind);
      let r = requestAnimationFrame(() => (r = requestAnimationFrame(() => setOpen(true))));
      return () => cancelAnimationFrame(r);
    }
    setOpen(false);
    const t = setTimeout(() => setShown(null), 230);
    return () => clearTimeout(t);
  }, [st.kind]);
  const songKey = (s?.track?.videoId || '') + '|' + (s?.upNext || []).map((n) => n.uid).join();
  return (
    <div className={`m-pop from-${st.side} is-${shown || 'none'}` + (open ? ' open' : '')} inert={!open}>
      {shown === 'vol' && <VolumePanel vol={s?.volume} />}
      {shown === 'list' && <PlaylistPanel data={data} songKey={songKey} onClose={() => c('pop-close')} />}
    </div>
  );
}

/** Always-visible slider for the bigger layouts. */
export function InlineVolume({ vol }) {
  const { v, set, dragging } = useVolume(vol);
  const before = useRef(70);
  return (
    <div className="m-vol-inline" onWheel={(e) => set(v - Math.sign(e.deltaY) * 5)}>
      <button className="mb" title={v ? 'Mute' : 'Unmute'} onClick={() => (v > 0 ? ((before.current = v), set(0)) : set(before.current || 70))}>
        <VolIcon v={v} size={14} />
      </button>
      <Slider value={v} onChange={set} dragging={dragging} />
    </div>
  );
}

/** Every song in the playlist you're playing from (plus your queue). Click one to play it. */
function PlaylistPanel({ data, onClose, songKey }) {
  const [q, setQ] = useState('');
  const listRef = useRef(null);
  const [scroll, setScroll] = useState(0);
  const [height, setHeight] = useState(300);
  useEffect(() => {
    const refresh = setInterval(() => c('list'), 20000); // safety net; song changes refresh it right away (below)
    return () => {
      clearInterval(refresh);
    };
  }, []);
  useEffect(() => void c('list'), [songKey]);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [!!data]);
  const rows = useMemo(() => {
    if (!data) return [];
    const ql = q.trim().toLowerCase();
    const match = (t) => !ql || (t.title + ' ' + t.artists).toLowerCase().includes(ql);
    const out = [];
    const queue = data.queue.filter(match);
    if (queue.length) {
      out.push({ head: 'Next in queue' });
      for (const t of queue) out.push({ ...t, kind: 'queue' });
      out.push({ head: data.title });
    }
    for (const t of data.tracks) if (match(t)) out.push({ ...t, kind: 'ctx' });
    return out;
  }, [data, q]);
  // jump to the playing song when the list first opens
  const jumped = useRef(false);
  useLayoutEffect(() => {
    if (!data || jumped.current || !listRef.current) return;
    const idx = rows.findIndex((r) => r.kind === 'ctx' && r.i === data.current);
    if (idx > 2) listRef.current.scrollTop = (idx - 2) * ROW;
    jumped.current = true;
  }, [rows]);
  // only the rows on screen are drawn (playlists can have thousands of songs)
  const first = Math.max(0, Math.floor(scroll / ROW) - 6);
  const last = Math.min(rows.length, Math.ceil((scroll + height) / ROW) + 6);
  return (
    <div className="m-list" role="dialog" aria-label="Songs in this playlist">
      <div className="m-list-head">
        <div className="m-list-title">
          <b>{data?.title || 'Loading…'}</b>
          {data && <span>{data.tracks.length} songs</span>}
        </div>
        <button className="mb" title="Close" onClick={onClose}>
          <Icon.Close size={13} />
        </button>
      </div>
      <div className="m-list-search">
        <Icon.Search size={13} />
        <input placeholder="Find in this playlist" value={q} onChange={(e) => {
            setQ(e.target.value);
            if (listRef.current) listRef.current.scrollTop = 0;
          }}
          onKeyDown={(e) => {
            const r = e.key === 'Enter' && q.trim() && rows.find((x) => !x.head);
            if (r) r.kind === 'queue' ? c('jump', r.uid) : c('playIndex', r.i);
          }}
          spellCheck={false} />
      </div>
      <div className="m-list-body" ref={listRef} onScroll={(e) => setScroll(e.currentTarget.scrollTop)}>
        <div style={{ height: rows.length * ROW, position: 'relative' }}>
          {rows.slice(first, last).map((r, k) => {
            const i = first + k;
            const style = { top: i * ROW };
            if (r.head)
              return (
                <div key={'h' + i} className="m-list-sec" style={style}>
                  {r.head}
                </div>
              );
            const playing = r.kind === 'ctx' && r.i === data.current;
            return (
              <button key={r.kind + (r.uid || r.i)} className={'m-list-row' + (playing ? ' now' : '')} style={style} onClick={() => (r.kind === 'queue' ? c('jump', r.uid) : c('playIndex', r.i))} title={r.title + ' · ' + r.artists}>
                <span className="m-list-art">{r.thumb ? <img src={sizedThumb(r.thumb, 60)} alt="" loading="lazy" draggable={false} /> : null}</span>
                <span className="m-list-text">
                  <span className="t">
                    {playing && <i className="m-eq" aria-hidden><i /><i /><i /></i>}
                    {r.title}
                  </span>
                  <span className="s">{r.artists}</span>
                </span>
                {r.smart && <Icon.Sparkle size={11} />}
                <span className="m-list-dur">{r.dur ? secToDuration(r.dur) : ''}</span>
              </button>
            );
          })}
        </div>
        {data && !rows.length && <div className="m-list-empty">{q ? 'No songs match' : 'Nothing here yet'}</div>}
      </div>
    </div>
  );
}
const ROW = 46;
