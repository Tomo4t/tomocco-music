// "Your devices": what each of them plays, working its controls from here, moving the music, and linking a new one.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as Icon from './Icons.jsx';
import { Thumb } from './common.jsx';
import { ProgressBar } from './Layout.jsx';
import { useStore } from '../lib/store.js';
import { secToDuration } from '../lib/parse.js';
import { isPhone } from '../lib/phone.js';
import { openModal, closeModal } from '../lib/ui.js';
import { player } from '../lib/player.js';
import { isLocal } from '../lib/localplayer.js';
import { sync, placeOf, elsewhere, work, playHere, playThere, rename, showCode, typeCode, forget } from '../lib/sync.js';
import { CODE_MINUTES, tidyCode } from '../lib/link.js';

const KINDS = { phone: Icon.PhoneIcon, mac: Icon.Laptop, pc: Icon.Screen };
const KindIcon = ({ kind, ...p }) => {
  const I = KINDS[kind] || Icon.Screen;
  return <I {...p} />;
};
const buzz = () => window.tm?.haptic?.();

/** As tall as what's in it, gliding from one height to the next. */
function Glide({ children }) {
  const box = useRef();
  const inner = useRef();
  useLayoutEffect(() => {
    const fit = () => (box.current.style.height = inner.current.offsetHeight + 'px');
    fit();
    const t = setTimeout(() => box.current?.classList.add('ready'), 60);
    const ro = new ResizeObserver(fit);
    ro.observe(inner.current);
    return () => (clearTimeout(t), ro.disconnect());
  }, []);
  return (
    <div className="dv-glide" ref={box}>
      <div ref={inner}>{children}</div>
    </div>
  );
}

const ago = (ms) => {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 2) return 'just now';
  if (m < 60) return `${m} minutes ago`;
  const h = Math.round(m / 60);
  if (h < 24) return h === 1 ? 'an hour ago' : `${h} hours ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
};

function usePlace(d) {
  const [, tick] = useState(0);
  const runs = d.online && d.s?.p && !d.s.b;
  useEffect(() => {
    if (!runs) return;
    const iv = setInterval(() => tick((x) => x + 1), 250);
    return () => clearInterval(iv);
  }, [runs]);
  return placeOf(d);
}

function Controls({ d }) {
  const t = usePlace(d);
  const [held, setHeld] = useState(null);
  const loud = useRef(0); // (a volume drag: a few times a second is enough to hear it follow)
  const s = d.s;
  const act = (a, v) => (buzz(), work(d.id, a, v));
  return (
    <div className="dv-ctl">
      <div className="dv-btns">
        <button className={'icon-btn toggle' + (s.sh ? ' on' : '')} title="Shuffle" aria-label={`Shuffle on ${d.name}`} onClick={() => act('shuffle')}>
          <Icon.Shuffle size={18} />
        </button>
        <button className="icon-btn" title="Previous" aria-label={`Previous on ${d.name}`} onClick={() => act('prev')}>
          <Icon.Prev size={20} />
        </button>
        <button className="pb-play" title={s.p ? 'Pause' : 'Play'} aria-label={`${s.p ? 'Pause' : 'Play'} on ${d.name}`} onClick={() => act(s.p ? 'pause' : 'play')}>
          {s.p ? <Icon.Pause size={18} /> : <Icon.Play size={18} />}
        </button>
        <button className="icon-btn" title="Next" aria-label={`Next on ${d.name}`} onClick={() => act('next')}>
          <Icon.Next size={20} />
        </button>
        {s.v.local ? (
          <span className="dv-gap" />
        ) : (
          <button className={'icon-btn heart' + (s.l ? ' on' : '')} title={s.l ? 'Remove from Liked Music' : 'Save to Liked Music'} onClick={() => act('like')}>
            {s.l ? <Icon.HeartFill size={18} /> : <Icon.Heart size={18} />}
          </button>
        )}
      </div>
      <div className="dv-seek" data-nodrag>
        <span className="time">{secToDuration(held ?? t)}</span>
        <ProgressBar value={t} max={s.d} onSeek={() => {}} onDone={(v) => work(d.id, 'seek', v)} onDrag={setHeld} />
        <span className="time">{secToDuration(s.d)}</span>
      </div>
      {s.vo != null && (
        <div className="dv-vol" data-nodrag title={`Volume of ${d.name}`}>
          <Icon.Volume size={18} level={s.vo === 0 ? 0 : s.vo < 50 ? 1 : 2} />
          <ProgressBar
            value={s.vo}
            max={100}
            onSeek={(v) => Date.now() - loud.current > 120 && ((loud.current = Date.now()), work(d.id, 'volume', Math.round(v)))}
            onDone={(v) => work(d.id, 'volume', Math.round(v))}
          />
        </div>
      )}
    </div>
  );
}

function Device({ d, can, busy }) {
  const s = d.s;
  const song = s?.v;
  return (
    <div className={'dv-card' + (d.online ? '' : ' off') + (d.online && s?.p ? ' plays' : '')} data-device={d.name}>
      <div className="dv-head">
        <span className="dv-icon">
          <KindIcon kind={d.kind} size={22} />
        </span>
        <div className="dv-text">
          <b>{d.name}</b>
          <span>{d.online ? (!song ? 'Ready' : s.p ? 'Playing' : 'Paused') : `Off · last seen ${ago(d.seen)}`}</span>
        </div>
      </div>
      {song && (
        <div className="dv-song">
          <Thumb src={song.c} size={44} radius={8} />
          <div className="dv-text">
            <b>{song.t}</b>
            <span>{[song.a, d.online ? null : s.t > 5 && `at ${secToDuration(s.t)}`].filter(Boolean).join(' · ')}</span>
          </div>
        </div>
      )}
      <div className={'dv-open' + (d.online && song ? ' on' : '')}>
        <div>{d.online && song && <Controls d={d} />}</div>
      </div>
      {((song && !song.local) || (d.online && can)) && (
        <div className="dv-move">
          {song && !song.local && (
            <button className="pill-btn small" disabled={!!busy} onClick={() => playHere(d.id)}>
              {busy === d.id ? 'One moment…' : 'Go on here'}
            </button>
          )}
          {d.online && can && (
            <button className="pill-btn ghost small" disabled={!!busy} onClick={() => playThere(d.id)}>
              Move my music there
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Name({ me }) {
  const [v, setV] = useState(me.name);
  const done = () => (v.trim() ? rename(v) : setV(me.name));
  return <input className="dv-name" aria-label="Name of this device" value={v} maxLength={40} onChange={(e) => setV(e.target.value)} onBlur={done} onKeyDown={(e) => e.key === 'Enter' && e.target.blur()} />;
}

function List({ s, go }) {
  const can = useStore(player, (x) => !!x.current && !isLocal(x.current.videoId));
  const [sure, setSure] = useState(false);
  const devices = [...s.devices].sort((a, b) => b.online - a.online || (b.s?.p && b.online ? 1 : 0) - (a.s?.p && a.online ? 1 : 0) || b.seen - a.seen);
  return (
    <div className="dv-view" key="list">
      <div className="dv-head dv-me">
        <span className="dv-icon">
          <KindIcon kind={s.me.kind} size={22} />
        </span>
        <div className="dv-text">
          <Name me={s.me} />
          <span>This device{s.link === 'on' ? '' : ' · connecting…'}</span>
        </div>
      </div>
      {devices.map((d) => (
        <Device key={d.id} d={d} can={can} busy={s.busy} />
      ))}
      {!devices.length && <p className="muted small">No other device is linked any more.</p>}
      <div className="dv-foot">
        <button className="pill-btn ghost small" onClick={() => go('show')}>
          Link another device
        </button>
        <span className="spacer" />
        {sure ? (
          <span className="dv-sure">
            Unlink this one?
            <button className="pill-btn small" onClick={() => forget(false)}>
              Yes
            </button>
            <button className="pill-btn ghost small" onClick={() => setSure(false)}>
              No
            </button>
          </span>
        ) : (
          <button className="dv-link" onClick={() => setSure(true)}>
            Unlink this device
          </button>
        )}
      </div>
      <p className="muted small dv-note">One device plays at a time. A phone can be worked from here while it plays; when it has been quiet for a while, Android puts it to sleep.</p>
    </div>
  );
}

function ShowCode({ go }) {
  const [round, setRound] = useState(0);
  const [st, setSt] = useState({ code: '', until: 0, who: null, over: false });
  const [, tick] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    const { code, other } = showCode(stop.signal);
    setSt({ code, until: Date.now() + CODE_MINUTES * 60000, who: null, over: false });
    other.then(
      (d) => {
        if (stop.signal.aborted) return;
        setSt((x) => ({ ...x, who: d, over: !d }));
        if (d) (buzz(), setTimeout(() => stop.signal.aborted || go('list'), 1500));
      },
      () => stop.signal.aborted || setSt((x) => ({ ...x, over: true })),
    );
    const iv = setInterval(() => tick((x) => x + 1), 1000);
    return () => (stop.abort(), clearInterval(iv));
  }, [round]);
  const left = Math.max(0, Math.round((st.until - Date.now()) / 1000));
  return (
    <div className="dv-view" key="show">
      <p className="dv-say">
        {st.who ? `${st.who.name} is linked` : 'On your other device, open Your devices and press Type a code.'}
      </p>
      <div className={'dv-code' + (st.who ? ' good' : st.over ? ' over' : '')} aria-label={st.code.split('').join(' ')}>
        {st.who ? (
          <span className="dv-tick">
            <Icon.Check size={44} />
          </span>
        ) : (
          [0, 4].map((k) => (
            <span key={k + st.code}>
              {st.code.slice(k, k + 4).split('').map((c, i) => (
                <b key={i} style={{ '--i': k + i }}>
                  {c}
                </b>
              ))}
            </span>
          ))
        )}
      </div>
      <p className="muted small dv-say">{st.who ? 'They stay linked from now on.' : st.over ? 'That code is over.' : `Works once, for ${secToDuration(left)} more`}</p>
      <div className="dv-foot">
        <button className="pill-btn ghost small" onClick={() => go('back')}>
          Back
        </button>
        <span className="spacer" />
        {st.over ? (
          <button className="pill-btn small" onClick={() => setRound((x) => x + 1)}>
            New code
          </button>
        ) : (
          <button className="dv-link" onClick={() => go('type')}>
            Type a code instead
          </button>
        )}
      </div>
    </div>
  );
}

function TypeCode({ go }) {
  const [v, setV] = useState('');
  const [st, setSt] = useState('');
  const stop = useRef(null);
  const input = useRef();
  useEffect(() => {
    const t = setTimeout(() => input.current?.focus(), 250); // (once it has come up: the phone's keyboard moves everything)
    return () => (clearTimeout(t), stop.current?.abort());
  }, []);
  const change = (e) => {
    const code = tidyCode(e.target.value);
    setV(code);
    stop.current?.abort();
    setSt('');
    if (code.length < 8) return;
    const my = (stop.current = new AbortController());
    setSt('wait');
    const late = setTimeout(() => my.abort(), 20000);
    typeCode(code, my.signal).then(
      (d) => {
        clearTimeout(late);
        if (stop.current !== my) return;
        setSt(d ? 'good' : 'none');
        if (d) (buzz(), input.current?.blur(), setTimeout(() => go('list'), 1200));
      },
      () => stop.current === my && setSt('none'),
    );
  };
  return (
    <div className="dv-view" key="type">
      <p className="dv-say">Type the code that your other device shows.</p>
      <div className={'dv-type ' + st}>
        <input ref={input} className="field" aria-label="Code" placeholder="ABCD EFGH" autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} value={v.length > 4 ? v.slice(0, 4) + ' ' + v.slice(4) : v} onChange={change} disabled={st === 'good'} />
        <span className="dv-mark">{st === 'wait' ? <span className="spinner" /> : st === 'good' ? <Icon.Check size={22} /> : null}</span>
      </div>
      <p className="muted small dv-say" role="status">
        {st === 'wait' ? 'Looking for your other device…' : st === 'good' ? 'Linked' : st === 'none' ? 'Nothing answers to that code. Check the letters, and keep it open on the other device.' : 'Eight letters and numbers. There is no O, I, L, 0 or 1 in it.'}
      </p>
      <div className="dv-foot">
        <button className="pill-btn ghost small" onClick={() => go('back')}>
          Back
        </button>
      </div>
    </div>
  );
}

const Start = ({ go }) => (
  <div className="dv-view" key="start">
    <div className="dv-trio" aria-hidden="true">
      <Icon.PhoneIcon size={34} />
      <i />
      <Icon.Laptop size={46} />
      <i />
      <Icon.Screen size={42} />
    </div>
    <p className="dv-say">Link your phone, Mac and PC. Then you can see what plays on each, work its controls from any of them, and go on with the same song where you left it.</p>
    <div className="dv-two">
      <button className="pill-btn" onClick={() => go('show')}>
        Show a code
      </button>
      <button className="pill-btn ghost" onClick={() => go('type')}>
        Type a code
      </button>
    </div>
    <p className="muted small dv-say">You do this once. What your devices tell each other is locked with a key that only they have: the relay in between can’t read it.</p>
  </div>
);

export function DevicesModal() {
  const s = useStore(sync);
  const [view, setView] = useState('list');
  const go = (v) => setView(v === 'back' ? 'list' : v);
  return (
    <div className="dv">
      <div className="dv-title">
        <h2>Your devices</h2>
        <button className="icon-btn big" onClick={closeModal} title="Close" aria-label="Close">
          <Icon.Close size={20} />
        </button>
      </div>
      <Glide>{view === 'show' ? <ShowCode go={go} /> : view === 'type' ? <TypeCode go={go} /> : s.linked ? <List s={s} go={go} /> : <Start go={go} />}</Glide>
    </div>
  );
}

const open = () => openModal({ type: 'devices' });

/** In the player: opens your devices. Coloured while another one plays. */
export function DevicesButton({ size = 18 }) {
  const ready = useStore(sync, (s) => s.ready);
  const playing = useStore(player, (x) => x.playing);
  const other = useStore(sync, (s) => elsewhere(s, playing)?.name);
  if (!ready) return null;
  return (
    <button className={'icon-btn toggle dv-button' + (other ? ' on' : '')} title={other ? `Playing on ${other}` : 'Your devices'} aria-label="Your devices" onClick={() => (buzz(), open())}>
      <Icon.Devices size={size} />
    </button>
  );
}

/** "Playing on ...": something plays on another device and not here. */
export function Elsewhere() {
  const playing = useStore(player, (x) => x.playing);
  const d = useStore(sync, (s) => elsewhere(s, playing));
  const kept = useRef(null); // (what it said, while it slides away)
  if (d) kept.current = d;
  const x = d || kept.current;
  if (!x) return null;
  if (!isPhone)
    return (
      <div className={'dv-else' + (d ? ' on' : '')} inert={!d}>
        <button className="dv-pill" onClick={open} title={`${x.s?.v?.t} · on ${x.name}`}>
          <KindIcon kind={x.kind} size={16} />
          <span>Playing on {x.name}</span>
        </button>
      </div>
    );
  return (
    <div className={'dv-strip' + (d ? ' on' : '')} inert={!d}>
      <div>
        <div className="dv-strip-in" onClick={(e) => !e.target.closest('button') && open()}>
          <KindIcon kind={x.kind} size={20} />
          <div className="dv-text">
            <b>{x.s?.v?.t}</b>
            <span>Playing on {x.name}</span>
          </div>
          <button className="icon-btn" aria-label={`Pause on ${x.name}`} onClick={() => (buzz(), work(x.id, 'pause'))}>
            <Icon.Pause size={22} />
          </button>
        </div>
      </div>
    </div>
  );
}
