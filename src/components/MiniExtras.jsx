// Mini player extras: volume (button + popover, or inline) and the playlist panel.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as Icon from './Icons.jsx';
import { bridge } from '../lib/api.js';
import { sizedThumb, secToDuration } from '../lib/parse.js';

const c = (cmd, arg) => bridge.miniCmd(cmd, arg);

/** Volume value that follows the player but never jumps under your finger. */
function useVolume(vol) {
  const [own, setV] = useState(vol ?? null);
  const v = own ?? vol ?? null; // null: not known yet, so nothing is drawn (it used to show 100 and slide down)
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
    if (v == null) return;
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
  return <Icon.Volume size={size} level={v == null ? 2 : v === 0 ? 0 : v < 34 ? 1 : v < 67 ? 2 : 3} />;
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
      aria-valuenow={value ?? undefined}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') onChange(value + 5);
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') onChange(value - 5);
      }}
    >
      {value != null && <i className="m-vol-fill" style={{ [vertical ? 'height' : 'width']: value + '%' }} />}
      {value != null && <i className="m-vol-knob" style={{ [vertical ? 'bottom' : 'left']: value + '%' }} />}
    </div>
  );
}

/** Ask the app to open / close a pop-out at this button. */
export function askPop(kind, el) {
  const r = el.getBoundingClientRect();
  c('pop', { kind, x: r.x, y: r.y, w: r.width, h: r.height });
}

/** Scrolling over the volume: a mouse wheel notch is 5 %, a touchpad's many tiny steps are added up first. */
function useVolumeWheel(v, set) {
  const left = useRef(0);
  return (e) => {
    if (e.deltaMode || Math.abs(e.deltaY) >= 50) return (left.current = 0), set(v - Math.sign(e.deltaY) * 5);
    if (Math.sign(e.deltaY) !== Math.sign(left.current)) left.current = 0;
    left.current += e.deltaY;
    const steps = Math.trunc(left.current / 50);
    if (!steps) return;
    left.current -= steps * 50;
    set(v - steps * 5);
  };
}

/** Speaker button next to the playback controls: click for the slider, scroll to change. */
export function VolumeButton({ vol, open }) {
  const { v, set } = useVolume(vol);
  const wheel = useVolumeWheel(v, set);
  return (
    <button className={'mb m-volbtn' + (open ? ' on' : '')} title={v == null ? 'Volume' : `Volume ${v}% · scroll to change`} onClick={(e) => askPop('vol', e.currentTarget)} onWheel={wheel}>
      <VolIcon v={v} />
    </button>
  );
}

function VolumePanel({ vol }) {
  const { v, set, dragging } = useVolume(vol);
  const wheel = useVolumeWheel(v, set);
  const before = useRef(70);
  return (
    <div className="m-volpanel" onWheel={wheel}>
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
  const [lists, setLists] = useState(null);
  const [browse, setBrowse] = useState(null);
  const [hits, setHits] = useState(null); // songs found on YouTube Music: { q, tracks, error }
  const [st, setSt] = useState({ kind: null, side: 'above' });
  const [shown, setShown] = useState(null); // stays while it fades out
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const offs = [bridge.onPlayerState(setS), bridge.onMiniList?.((d) => (d.kind === 'lists' ? setLists(d) : d.kind === 'browse' ? setBrowse(d) : d.kind === 'found' ? setHits(d) : setData(d))), bridge.onMiniPop?.(setSt)];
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
      {shown === 'list' && <PlaylistPanel data={data} lists={lists} browse={browse} hits={hits} songKey={songKey} onClose={() => c('pop-close')} />}
    </div>
  );
}

/** Always-visible slider for the bigger layouts. */
export function InlineVolume({ vol }) {
  const { v, set, dragging } = useVolume(vol);
  const wheel = useVolumeWheel(v, set);
  const before = useRef(70);
  return (
    <div className="m-vol-inline" onWheel={wheel}>
      <button className="mb" title={v ? 'Mute' : 'Unmute'} onClick={() => (v > 0 ? ((before.current = v), set(0)) : set(before.current || 70))}>
        <VolIcon v={v} size={14} />
      </button>
      <Slider value={v} onChange={set} dragging={dragging} />
    </div>
  );
}

/** A song found on YouTube Music: a click plays it now (your list goes on after it), + puts it in the queue. */
function FoundRow({ t, q, old, style, flow }) {
  const [added, setAdded] = useState(false);
  const play = () => c('play-found', { q, i: t.i });
  return (
    <div className={'m-list-row yt' + (flow ? ' flow' : '') + (old ? ' old' : '')} style={style} role="button" tabIndex={0} title={'Play ' + t.title + ' · ' + t.artists} onClick={play} onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && play()}>
      <span className="m-list-art">{t.thumb ? <img src={sizedThumb(t.thumb, 60)} alt="" loading="lazy" draggable={false} /> : null}</span>
      <span className="m-list-text">
        <span className="t">{t.title}</span>
        <span className="s">{t.artists}</span>
      </span>
      <span className="m-list-dur">{t.dur ? secToDuration(t.dur) : ''}</span>
      <button className={'mb' + (added ? ' done' : '')} title={added ? 'In the queue' : 'Add to queue'} onClick={(e) => (e.stopPropagation(), added || (c('queue-found', { q, i: t.i }), setAdded(true)))}>
        {added ? <Icon.Check size={14} /> : <Icon.Plus size={15} />}
      </button>
    </div>
  );
}

/** Every song in the playlist you're playing from (plus your queue). Click one to play it. Typing also looks on YouTube Music. */
function PlaylistPanel({ data: playing, lists, browse, hits, onClose, songKey }) {
  const [q, setQ] = useState('');
  const ask = q.trim();
  const wanted = useRef(null); // Enter was pressed before the answer was there
  useEffect(() => {
    wanted.current = null;
    if (ask.length < 2) return;
    const t = setTimeout(() => c('search', ask), 300);
    return () => clearTimeout(t);
  }, [ask]);
  useEffect(() => {
    if (!hits || hits.q !== wanted.current) return;
    wanted.current = null;
    if (hits.tracks[0]) c('play-found', { q: hits.q, i: 0 });
  }, [hits]);
  // (until the new answer is there, the last one stays, paler)
  const old = hits?.q !== ask;
  const more = ask.length < 2 ? null : hits && !hits.error && (hits.tracks.length || !old) ? hits.tracks : [];
  const note = !more || more.length ? '' : old ? 'Looking on YouTube Music…' : hits.error ? "Couldn't search YouTube Music just now" : 'Nothing found on YouTube Music';
  // 'now': what's playing · 'lists': pick another playlist · an id: looking inside one
  const [view, setView] = useState('now');
  const open = (v) => {
    setQ('');
    setView(v);
    if (v === 'lists') c('playlists');
    else if (v !== 'now') c('open-playlist', v);
  };
  const inside = view !== 'now' && view !== 'lists';
  const data = inside ? (browse?.id === view ? { queue: [], current: -1, ...browse } : null) : playing;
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
  useEffect(() => setScroll(0), [view]);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [!!data, view]);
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
    if (more) {
      if (out.length && !out[0].head) out.unshift({ head: 'In this list' });
      out.push({ head: 'On YouTube Music' });
      for (const t of more) out.push({ ...t, kind: 'yt' });
      if (note) out.push({ note });
    }
    return out;
  }, [data, q, hits]);
  const play = (r) => (r.kind === 'yt' ? c('play-found', { q: hits.q, i: r.i }) : inside ? (c('play-playlist', { id: view, i: r.i }), open('now')) : r.kind === 'queue' ? c('jump', r.uid) : c('playIndex', r.i));
  // jump to the playing song when the list first opens
  const jumped = useRef(false);
  useLayoutEffect(() => {
    if (inside || !data || jumped.current || !listRef.current) return;
    const idx = rows.findIndex((r) => r.kind === 'ctx' && r.i === data.current);
    if (idx > 2) listRef.current.scrollTop = (idx - 2) * ROW;
    jumped.current = true;
  }, [rows]);
  const found = (lists?.groups || []).map((g) => ({ ...g, items: g.items.filter((p) => !q.trim() || p.title.toLowerCase().includes(q.trim().toLowerCase())) })).filter((g) => g.items.length);
  // only the rows on screen are drawn (playlists can have thousands of songs)
  const first = Math.max(0, Math.floor(scroll / ROW) - 6);
  const last = Math.min(rows.length, Math.ceil((scroll + height) / ROW) + 6);
  return (
    <div className="m-list" role="dialog" aria-label="Songs in this playlist">
      <div className="m-list-head">
        {view === 'now' ? (
          <button className="m-list-title pick" title="Switch to another playlist" onClick={() => open('lists')}>
            <b>
              <span>{data?.title || 'Loading…'}</span> <Icon.Fwd size={13} />
            </b>
            {data && <em>{data.tracks.length} songs · tap to switch playlist</em>}
          </button>
        ) : (
          <>
            <button className="mb" title="Back" onClick={() => open(inside ? 'lists' : 'now')}>
              <Icon.Back size={15} />
            </button>
            <div className="m-list-title">
              <b>
                <span>{inside ? data?.title || 'Loading…' : 'Your playlists'}</span>
              </b>
              {inside && data && <em>{data.error ? "Couldn't open it" : `${data.tracks.length}${data.more ? '+' : ''} songs`}</em>}
            </div>
            {inside && data?.tracks.length > 0 && (
              <>
                <button className="mb" title="Shuffle play" onClick={() => (c('play-playlist', { id: view, shuffle: true }), open('now'))}>
                  <Icon.Shuffle size={15} />
                </button>
                <button className="m-play sm" title="Play this playlist" onClick={() => (c('play-playlist', { id: view }), open('now'))}>
                  <Icon.Play size={13} />
                </button>
              </>
            )}
          </>
        )}
        <button className="mb" title="Close" onClick={onClose}>
          <Icon.Close size={13} />
        </button>
      </div>
      <div className="m-list-search">
        <Icon.Search size={13} />
        <input placeholder={view === 'lists' ? 'Find a playlist or any song' : 'Find any song'} aria-label="Search" value={q} onChange={(e) => {
            setQ(e.target.value);
            if (listRef.current) listRef.current.scrollTop = 0;
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || !ask) return;
            // yours first, then the best one on YouTube Music (as soon as it's there)
            const p = view === 'lists' && found[0]?.items[0];
            const r = view !== 'lists' && rows.find((x) => x.kind === 'queue' || x.kind === 'ctx');
            if (p) open(p.id);
            else if (r) play(r);
            else if (!old && more?.[0]) c('play-found', { q: ask, i: 0 });
            else if (ask.length > 1) wanted.current = ask;
          }}
          spellCheck={false} />
      </div>
      {view === 'lists' && (
        <div className="m-list-body pls" key="pls">
          {!lists && <div className="m-list-empty">Loading…</div>}
          {found.map((g, gi) => (
            <div key={gi}>
              {lists.groups.length > 1 && <div className="m-pl-group">{g.name}</div>}
              {g.items.map((p) => (
                <button key={p.id} className={'m-list-row flow' + (lists.now === p.id ? ' now' : '')} onClick={() => open(p.id)} title={p.title}>
                  <span className={'m-list-art' + (p.liked ? ' liked' : '')}>{p.liked ? <Icon.HeartFill size={15} /> : p.thumb ? <img src={sizedThumb(p.thumb, 60)} alt="" loading="lazy" draggable={false} /> : null}</span>
                  <span className="m-list-text">
                    <span className="t">{p.title}</span>
                    <span className="s">{lists.now === p.id ? 'Playing now' : p.sub}</span>
                  </span>
                  <Icon.Fwd size={13} />
                </button>
              ))}
            </div>
          ))}
          {lists && !found.length && !more && <div className="m-list-empty">No playlists match</div>}
          {more && (
            <>
              <div className="m-list-sec flow">Songs on YouTube Music</div>
              {more.map((t) => (
                <FoundRow key={hits.q + t.i} t={t} q={hits.q} old={old} flow />
              ))}
              {note && <div className="m-list-note flow">{note}</div>}
            </>
          )}
        </div>
      )}
      <div className="m-list-body" key={view} style={view === 'lists' ? { display: 'none' } : undefined} ref={listRef} onScroll={(e) => setScroll(e.currentTarget.scrollTop)}>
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
            if (r.note)
              return (
                <div key="note" className="m-list-note" style={style}>
                  {r.note}
                </div>
              );
            if (r.kind === 'yt') return <FoundRow key={'yt' + hits.q + r.i} t={r} q={hits.q} old={old} style={style} />;
            const playing = r.kind === 'ctx' && r.i === data.current;
            return (
              <button key={r.kind + (r.uid || r.i)} className={'m-list-row' + (playing ? ' now' : '')} style={style} onClick={() => play(r)} title={r.title + ' · ' + r.artists}>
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
        {data && !data.error && !rows.length && <div className="m-list-empty">{q ? 'No songs match' : 'Nothing here yet'}</div>}
      </div>
    </div>
  );
}
const ROW = 46;
