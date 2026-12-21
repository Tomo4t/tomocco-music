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
  useEffect(() => {
    if (!dragging.current && vol != null) setV(vol);
  }, [vol]);
  const set = (n) => {
    const x = Math.max(0, Math.min(100, Math.round(n)));
    setV(x);
    const now = performance.now();
    if (now - last.current > 30) {
      last.current = now;
      c('volume', x);
    } else {
      clearTimeout(set.t);
      set.t = setTimeout(() => c('volume', x), 35);
    }
  };
  return { v, set, dragging };
}

function VolIcon({ v, size = 14 }) {
  return <Icon.Volume size={size} level={v === 0 ? 0 : v < 34 ? 1 : v < 67 ? 2 : 3} />;
}

function Slider({ value, onChange, dragging, className = '' }) {
  const ref = useRef(null);
  const down = (e) => {
    const el = ref.current;
    el.setPointerCapture(e.pointerId);
    dragging.current = true;
    const r = el.getBoundingClientRect();
    const go = (ev) => onChange(((ev.clientX - r.left) / r.width) * 100);
    go(e);
    const up = () => {
      dragging.current = false;
      el.removeEventListener('pointermove', go);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', go);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  return (
    <div
      ref={ref}
      className={'m-vol-track ' + className}
      onPointerDown={down}
      role="slider"
      aria-label="Volume"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') onChange(value + 5);
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') onChange(value - 5);
      }}
    >
      <i className="m-vol-fill" style={{ width: value + '%' }} />
      <i className="m-vol-knob" style={{ left: value + '%' }} />
    </div>
  );
}

/** Speaker button in the options bar: click for a slider, scroll to change, double-click to mute. */
export function VolumeButton({ vol }) {
  const { v, set, dragging } = useVolume(vol);
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const before = useRef(70);
  useEffect(() => {
    if (!open) return;
    const close = (e) => wrap.current && !wrap.current.contains(e.target) && setOpen(false);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  const wheel = (e) => set(v - Math.sign(e.deltaY) * 5);
  return (
    <div className="m-volbtn" ref={wrap} onWheel={wheel}>
      <button
        className={'mb' + (open ? ' on' : '')}
        title={`Volume ${v}% · scroll to change · double-click to mute`}
        onClick={() => setOpen((o) => !o)}
        onDoubleClick={() => (v > 0 ? ((before.current = v), set(0)) : set(before.current || 70))}
      >
        <VolIcon v={v} />
      </button>
      {open && (
        <div className="m-vol-pop">
          <button className="mb" title={v ? 'Mute' : 'Unmute'} onClick={() => (v > 0 ? ((before.current = v), set(0)) : set(before.current || 70))}>
            <VolIcon v={v} size={13} />
          </button>
          <Slider value={v} onChange={set} dragging={dragging} />
          <em>{v}</em>
        </div>
      )}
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
export function PlaylistPanel({ onClose }) {
  const [data, setData] = useState(null);
  const [q, setQ] = useState('');
  const listRef = useRef(null);
  const [scroll, setScroll] = useState(0);
  const [height, setHeight] = useState(300);
  useEffect(() => {
    const off = bridge.onMiniList?.((d) => setData(d));
    c('list');
    c('list-size', true);
    const refresh = setInterval(() => c('list'), 4000); // keeps "now playing" marked as songs change
    return () => {
      off?.();
      clearInterval(refresh);
      c('list-size', false);
    };
  }, []);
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
  useEffect(() => {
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
        <input placeholder="Find in this playlist" value={q} onChange={(e) => setQ(e.target.value)} spellCheck={false} />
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
