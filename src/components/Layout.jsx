import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { dragBar } from '../lib/dragbar.js';
import * as Icon from './Icons.jsx';
import { ColorPicker } from './ColorPicker.jsx';
import { EqualizerModal } from './EqualizerModal.jsx';
import { Thumb, ArtistLinks, itemMenu, trackMenu, addSuggestionOrPick } from './common.jsx';
import { isPhone, DEVICE } from '../lib/phone.js';
import { useStore, loadJSON, saveJSON } from '../lib/store.js';
import { local } from '../lib/local.js';
import { nav, go, back, forward, route, openItem } from '../lib/nav.js';
import { library } from '../lib/library.js';
import { usePerms } from '../lib/perms.js';
import { ui, openMenu, closeMenu, setPanel, toggleSidebar, openModal, closeModal, toast, setSettings } from '../lib/ui.js';
import * as P from '../lib/player.js';
import { player } from '../lib/player.js';
import { secToDuration } from '../lib/parse.js';
import { bridge } from '../lib/api.js';
import * as api from '../lib/api.js';
import { refreshLibrary, hideAccount, forgetAccount } from '../lib/library.js';
import { holdImport } from '../lib/importer.js';
import { forgetVibe } from '../lib/vibes.js';
import { useSlidePill } from '../lib/slide.js';
import { useHistory } from '../views/History.jsx';
import { DevicesModal, DevicesButton, Elsewhere } from './Devices.jsx';
import { sync } from '../lib/sync.js';

const isMac = navigator.userAgent.includes('Mac');

// ---------------- top bar ----------------
/** The menu under your picture. */
export const accountMenu = (account, accounts) => [
  // every account, with the one you're in marked; another one: click to switch to it
  ...(accounts.length
    ? accounts.filter((a) => a.main || !a.hidden).map((a) => ({
        label: a.name,
        note: a.main ? 'You’re here' : a.handle || '',
        on: a.main,
        icon: a.photo ? <img className="ctx-pic" src={a.photo} alt="" /> : <Icon.User />,
        onClick: () => (a.main || !a.signin ? openModal({ type: 'accounts' }) : switchTo(a)),
      }))
    : [{ label: account?.name || 'Signed in', on: true }]),
  { label: 'Accounts…', icon: <Icon.User />, onClick: () => openModal({ type: 'accounts' }) },
  sync.get().ready && { label: 'Your devices', icon: <Icon.Devices />, onClick: () => openModal({ type: 'devices' }) },
  { sep: true },
  !isPhone && { label: 'Settings', icon: <Icon.Settings />, onClick: () => openModal({ type: 'settings' }) },
  { label: 'Import from Spotify', icon: <Icon.Import />, onClick: () => go({ name: 'import' }) },
  { label: 'Refresh library', onClick: () => refreshLibrary().then((ok) => toast(ok ? 'Library refreshed' : "Couldn't refresh everything. Showing what was there before")) },
  isPhone && { label: 'Refresh the app', icon: <Icon.Refresh />, onClick: () => bridge.refreshApp() },
  { label: 'Open in YouTube Music website', onClick: () => bridge.openExternal('https://music.youtube.com/') },
  { label: 'Offline downloads (YouTube Music website)', onClick: () => bridge.openExternal('https://music.youtube.com/library') },
  { sep: true },
  { label: accounts.length > 1 ? 'Sign out of all accounts' : 'Sign out', onClick: signOut },
];

export function TopBar() {
  const n = useStore(nav, (s) => ({ index: s.index, len: s.stack.length, r: s.stack[s.index] }));
  const account = useStore(library, (s) => s.account);
  const accounts = useStore(library, (s) => s.accounts);
  const miniOpen = useStore(ui, (s) => s.miniOpen);
  const [q, setQ] = useState(n.r.name === 'search' ? n.r.q || '' : '');
  const [sugs, setSugs] = useState([]);
  const [focus, setFocus] = useState(false);
  const inputRef = useRef();

  useEffect(() => {
    if (n.r.name === 'search' && !n.r.q && document.activeElement === inputRef.current) return; // (just opened: keep what's typed already)
    setQ(n.r.name === 'search' ? n.r.q || '' : '');
  }, [n.r]);

  useEffect(() => {
    const f = () => inputRef.current?.focus();
    window.addEventListener('tm:focus-search', f);
    return () => window.removeEventListener('tm:focus-search', f);
  }, []);

  useEffect(() => {
    if (!focus || q.trim().length < 2) return setSugs([]);
    let live = true;
    const t = setTimeout(() => api.suggestions(q.trim()).then((s) => live && setSugs(s.slice(0, 8))).catch(() => {}), 180);
    return () => ((live = false), clearTimeout(t));
  }, [q, focus]);

  const submit = (text) => {
    const v = (text ?? q).trim();
    setSugs([]);
    inputRef.current?.blur();
    if (v) go({ name: 'search', q: v });
  };

  return (
    <header className={'topbar' + (isMac ? ' mac' : ' win')}>
      <div className="topbar-left">
        <button className="circle-btn" disabled={n.index === 0} onClick={back} title="Go back">
          <Icon.Back />
        </button>
        <button className="circle-btn" disabled={n.index >= n.len - 1} onClick={forward} title="Go forward">
          <Icon.Fwd />
        </button>
      </div>
      <div className="topbar-center">
        <button className={'home-btn' + (n.r.name === 'home' ? ' on' : '')} onClick={() => go({ name: 'home' })} title="Home">
          {n.r.name === 'home' ? <Icon.HomeFill size={22} /> : <Icon.Home size={22} />}
        </button>
        <button className={'home-btn' + (n.r.name === 'explore' ? ' on' : '')} onClick={() => go({ name: 'explore' })} title="Explore">
          <Icon.Compass size={22} />
        </button>
        <div className={'searchbox' + (focus ? ' focus' : '')}>
          <Icon.Search size={20} />
          <input
            ref={inputRef}
            value={q}
            placeholder="What do you want to play?"
            onChange={(e) => {
              setQ(e.target.value);
              if (!e.target.value) go({ name: 'search' });
            }}
            onFocus={() => {
              setFocus(true);
              if (n.r.name !== 'search') go({ name: 'search', q: q || undefined });
            }}
            onBlur={() => setTimeout(() => setFocus(false), 150)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') submit();
              if (e.key === 'Escape') inputRef.current.blur();
            }}
          />
          {q && (
            <button className="icon-btn" onClick={() => (setQ(''), go({ name: 'search' }), inputRef.current.focus())}>
              <Icon.Close size={18} />
            </button>
          )}
          {focus && sugs.length > 0 && (
            <div className="suggest">
              {sugs.map((s, i) =>
                s.kind === 'query' ? (
                  <div key={i} className="sug" onMouseDown={() => (setQ(s.text), submit(s.text))}>
                    <Icon.Search size={16} /> {s.text}
                  </div>
                ) : (
                  <div key={i} className="sug item" onMouseDown={() => (s.videoId ? P.playTrack(s) : openItem(s))}>
                    <Thumb src={s.thumb} size={36} round={s.kind === 'artist'} />
                    <div>
                      <div className="t">{s.title}</div>
                      <div className="s">{s.kind === 'track' ? 'Song' : s.kind[0].toUpperCase() + s.kind.slice(1)} {s.artists?.length ? '• ' + s.artists.map((a) => a.name).join(', ') : ''}</div>
                    </div>
                  </div>
                ),
              )}
            </div>
          )}
        </div>
        <RefreshButton />
      </div>
      <div className="topbar-right">
        <Elsewhere />
        <UpdatePill />
        <button className={'icon-btn' + (miniOpen ? ' on' : '')} title="Mini player (⌘/Ctrl+Shift+M · ⌃⌥M / Ctrl+Alt+M from anywhere)" onClick={() => bridge.toggleMini()}>
          <Icon.Mini size={20} />
        </button>
        <button
          className="avatar-btn"
          title={account?.name || 'Account'}
          onClick={(e) =>
            openMenu(e, accountMenu(account, accounts))
          }
        >
          {account?.photo ? <img src={account.photo} alt="" /> : <Icon.User size={18} />}
        </button>
      </div>
    </header>
  );
}

/** Everything fresh when the app hangs or acts up; the song goes on where it was. */
function RefreshButton() {
  const [busy, setBusy] = useState(false);
  const go = () => {
    setBusy(true);
    setTimeout(() => setBusy(false), 6000);
    bridge.refreshApp?.();
  };
  return (
    <button className={'home-btn refresh-btn' + (busy ? ' busy' : '')} onClick={go} title="Refresh the app if something lags or breaks. Your song goes on where it was. Press it again right after for a full restart." aria-label="Refresh">
      <Icon.Refresh size={20} />
    </button>
  );
}

function EqButton() {
  const on = useStore(ui, (s) => !!s.settings.eq?.on);
  return (
    <button className={'icon-btn toggle' + (on ? ' on' : '')} title="Equalizer" onClick={() => openModal({ type: 'eq' })}>
      <Icon.Equalizer size={18} />
    </button>
  );
}

function DesktopLyricsBtn() {
  const lp = useStore(ui, (s) => s.lyricsPrefs);
  const on = !!lp?.open;
  const editing = on && lp?.locked === false;
  return (
    <div className={'lyr-group lg-md' + (on ? ' open' : '')} role="group" aria-label="Desktop lyrics">
      <button className={'lg-main' + (on ? ' on' : '')} title={on ? 'Hide desktop lyrics (⌘/Ctrl+Shift+L)' : 'Show lyrics on your screen (⌘/Ctrl+Shift+L)'} onClick={() => bridge.toggleLyrics?.()}>
        <Icon.LyricsScreen size={18} />
      </button>
      <button className={'lg-edit' + (editing ? ' on' : '')} tabIndex={on ? 0 : -1} title={editing ? 'Done editing lyrics' : 'Edit how the lyrics look and where they sit'} onClick={() => bridge.setLyrics?.({ locked: editing })}>
        {editing ? 'Done' : 'Edit'}
      </button>
    </div>
  );
}

export function UpdatePill() {
  const u = useStore(ui, (s) => s.update);
  // it keeps failing: say so, instead of staying silently on an old version
  if (u?.status === 'error' && u.fails >= 2 && navigator.onLine)
    return (
      <button className="update-pill" onClick={() => bridge.checkUpdate()} title={`Couldn't get updates: ${u.error}`}>
        Can’t update · Try again
      </button>
    );
  if (!u || (u.status !== 'ready' && u.status !== 'downloading')) return null;
  if (u.status === 'downloading')
    return (
      <div className="update-pill busy" title="Downloading update">
        <span className="spinner" /> Updating {Math.round((u.progress || 0) * 100)}%
      </div>
    );
  return (
    <button className="update-pill" onClick={() => bridge.restartToUpdate()} title={u.notes || ''}>
      {isPhone ? 'Update' : `Update ${u.latest} ready · Restart`}
    </button>
  );
}

// ---------------- sidebar (Your Library) ----------------
export function Sidebar() {
  const lib = useStore(library, (s) => ({ playlists: s.playlists, albums: s.albums, artists: s.artists, loaded: s.loaded, likedCount: s.likedCount, others: s.others, account: s.account }));
  const files = useStore(local, (s) => s.tracks.length);
  const collapsed = useStore(ui, (s) => s.sidebarCollapsed) && !isPhone;
  const r = useStore(nav, (s) => s.stack[s.index]);
  const playingCtx = useStore(player, (s) => ({ id: s.context?.id, playing: s.playing }));
  const [filter, setFilter] = useState(null);
  const [find, setFind] = useState('');
  const [finding, setFinding] = useState(false);
  const [sort, setSortNow] = useState(() => (loadJSON('tm.lib.sort', 'recents') === 'alpha' ? 'alpha' : 'recents'));
  const setSort = (v) => (setSortNow(v), saveJSON('tm.lib.sort', v));

  const arrange = (l) => {
    let items = [
      ...l.playlists.map((p) => ({ ...p, _type: 'Playlist' })),
      ...l.artists.map((p) => ({ ...p, _type: 'Artist' })),
      ...l.albums.map((p) => ({ ...p, _type: 'Album' })),
    ];
    // (folded up, the filter and the search box aren't visible, so they don't hide anything either)
    if (filter && !collapsed) items = items.filter((i) => i._type === filter);
    if (find && !collapsed) items = items.filter((i) => (i.title + ' ' + (i.subtitle || '')).toLowerCase().includes(find.toLowerCase()));
    if (sort === 'alpha') items = [...items].sort((a, b) => a.title.localeCompare(b.title));
    const liked = items.find((i) => i.id.startsWith('VLLM'));
    return liked ? [liked, ...items.filter((i) => i !== liked)] : items;
  };
  // one group per signed-in account; each can be folded away
  const [folded, setFolded] = useState(() => loadJSON('tm.foldedAccounts', []));
  const fold = (key) => {
    const next = folded.includes(key) ? folded.filter((k) => k !== key) : [...folded, key];
    setFolded(next);
    saveJSON('tm.foldedAccounts', next);
  };
  const groups = [{ key: 'main', name: lib.account?.name || 'My library', photo: lib.account?.photo, items: arrange(lib) }, ...lib.others.map((o) => ({ key: o.key, name: o.name, photo: o.photo, failed: o.failed, items: arrange(o) }))];
  const grouped = groups.length > 1;
  const items = groups[0].items;

  const isOpen = (i) => (r.name === 'playlist' || r.name === 'album' || r.name === 'artist') && r.id === i.id;

  return (
    <aside className={'sidebar panel' + (collapsed ? ' collapsed' : '')}>
      <div className="lib-head">
        <button className="lib-title" onClick={toggleSidebar} title={collapsed ? 'Expand Your Library' : 'Collapse Your Library'}>
          <Icon.Library size={24} />
          {!collapsed && <span>Your Library</span>}
        </button>
        {!collapsed && (
          <button
            className="icon-btn round"
            title="Create or import"
            onClick={(e) =>
              openMenu(e, [
                { label: 'New playlist', icon: <Icon.Plus />, onClick: () => openModal({ type: 'newPlaylist', videoIds: [] }) },
                { label: 'Playlist from a vibe', icon: <Icon.Sparkle />, onClick: () => go({ name: 'vibe' }) },
                { label: 'Import from Spotify', icon: <Icon.Import />, onClick: () => go({ name: 'import' }) },
              ])
            }
          >
            <Icon.Plus size={18} />
          </button>
        )}
      </div>
      {!collapsed && (
        <>
          <div className="chips">
            {filter && (
              <button className="chip x" onClick={() => setFilter(null)}>
                <Icon.Close size={14} />
              </button>
            )}
            {['Playlist', 'Artist', 'Album'].map((f) =>
              !filter || filter === f ? (
                <button key={f} className={'chip' + (filter === f ? ' on' : '')} onClick={() => setFilter(filter === f ? null : f)}>
                  {f}s
                </button>
              ) : null,
            )}
          </div>
          <div className="lib-tools">
            {finding ? (
              <div className="lib-find">
                <Icon.Search size={14} />
                <input autoFocus value={find} placeholder="Search in Your Library" onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && (setFind(''), setFinding(false))} onBlur={() => !find && setFinding(false)} />
              </div>
            ) : (
              <button className="icon-btn" onClick={() => setFinding(true)} title="Search in Your Library">
                <Icon.Search size={16} />
              </button>
            )}
            <button className="sort-btn" onClick={() => setSort(sort === 'recents' ? 'alpha' : 'recents')}>
              {sort === 'recents' ? 'Recents' : 'Alphabetical'} <Icon.List size={14} />
            </button>
          </div>
        </>
      )}
      <div className="lib-list">
        <div className={'lib-item' + (r.name === 'local' ? ' open' : '') + (playingCtx.id === 'local' ? ' playing' : '')} onClick={() => go({ name: 'local' })} title={`On this ${DEVICE}`}>
          <div className="liked-art local-art">
            <Icon.Note size={20} />
          </div>
          {!collapsed && (
            <div className="lib-text">
              <div className="t">On this {DEVICE}</div>
              <div className="s">{files ? `${files} songs • works offline` : 'Your own music files'}</div>
            </div>
          )}
        </div>
        <div className={'lib-item' + (r.name === 'history' ? ' open' : '') + (String(playingCtx.id).startsWith('history:') ? ' playing' : '')} onClick={() => go({ name: 'history' })} title="History">
          <div className="liked-art hist-art">
            <Icon.Clock size={20} />
          </div>
          {!collapsed && (
            <div className="lib-text">
              <div className="t">History</div>
              <div className="s">What you played last</div>
            </div>
          )}
        </div>
        {!lib.loaded &&
          Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="lib-item skeleton">
              <div className="thumb" style={{ width: 48, height: 48 }} />
              {!collapsed && (
                <div className="lib-text">
                  <div className="bar" />
                  <div className="bar short" />
                </div>
              )}
            </div>
          ))}
        {groups.map((g) => (
          <div className="lib-group" key={g.key}>
            {grouped && (
              <button className={'lib-acct' + (folded.includes(g.key) ? ' folded' : '')} onClick={() => fold(g.key)} title={g.name + (g.key === 'main' ? ' · plays the music' : '')}>
                <Thumb src={g.photo} size={22} round />
                {!collapsed && <span>{g.name}</span>}
                {!collapsed && g.key === 'main' && <em>Main</em>}
                {!collapsed && <Icon.Fwd size={14} />}
              </button>
            )}
            <div className={'lib-fold' + (grouped && folded.includes(g.key) ? ' folded' : '')} inert={grouped && folded.includes(g.key)}>
              <div>
                {g.items.map((i) => {
          const active = playingCtx.id === i.id;
          return (
            <div
              key={i._type + i.id}
              className={'lib-item' + (isOpen(i) ? ' open' : '') + (active ? ' playing' : '')}
              onClick={() => openItem(i)}
              onContextMenu={(e) => openMenu(e, itemMenu(i))}
              title={i.title}
            >
              {i.id.startsWith('VLLM') ? (
                <div className="liked-art">
                  <Icon.HeartFill size={20} />
                </div>
              ) : (
                <Thumb src={i.thumb} size={48} round={i._type === 'Artist'} />
              )}
              {!collapsed && (
                <div className="lib-text">
                  <div className="t">{i.id.startsWith('VLLM') ? 'Liked Music' : i.title}</div>
                  <div className="s">
                    {i.id.startsWith('VLLM') ? `Playlist${i.id === 'VLLM' && lib.likedCount ? ` • ${lib.likedCount} songs` : ''}` : i._type === 'Artist' ? 'Artist' : `${i._type} • ${(i.artists || []).map((a) => a.name).join(', ') || i.subtitle}`}
                  </div>
                </div>
              )}
              {!collapsed && active && playingCtx.playing && <Icon.Volume size={16} className="lib-playing" />}
            </div>
          );
        })}
                {grouped && !g.items.length && lib.loaded && !collapsed && <div className="empty">{g.failed ? "Couldn't load this account." : 'Nothing here yet.'}</div>}
              </div>
            </div>
          </div>
        ))}
        {lib.loaded && !grouped && !items.length && !collapsed && <div className="empty">Nothing here yet.</div>}
      </div>
    </aside>
  );
}

// ---------------- player bar ----------------
/** Takes effect while you drag. onSeek(v) for every step, onDone(v) at letting go, onDrag(v | null) to show it elsewhere. */
export function ProgressBar({ value, max, onSeek, onDone = onSeek, onDrag, buffered = 0, className = '' }) {
  const ref = useRef();
  const [drag, setDrag] = useState(null);
  const pct = max ? Math.min(100, ((drag ?? value) / max) * 100) : 0;
  const show = (v) => (setDrag(v), onDrag?.(v));
  const down = (e) => {
    let last = 0;
    let later = 0;
    const now = (x) => {
      clearTimeout(later);
      const wait = 30 - (performance.now() - last);
      if (wait <= 0) ((last = performance.now()), onSeek(x));
      else later = setTimeout(() => ((last = performance.now()), onSeek(x)), wait);
    };
    dragBar(e, max, (v) => (show(v), now(v)), (v) => (clearTimeout(later), onDone(v), show(null)));
  };
  return (
    <div className={'progress ' + className + (drag != null ? ' dragging' : '')} ref={ref} onPointerDown={down}>
      <div className="track">
        <div className="buf" style={{ width: (max ? Math.min(100, (buffered / max) * 100) : 0) + '%' }} />
        <div className="fill" style={{ width: pct + '%' }} />
      </div>
      <div className="knob" style={{ left: pct + '%' }} />
    </div>
  );
}

export function useSmoothTime() {
  const st = useStore(player, (s) => ({ id: s.current?.videoId, time: s.status.time || 0, state: s.status.state, playing: s.playing, dur: s.status.duration || s.current?.durationSec || 0, buffered: s.status.buffered || 0 }));
  // the counted-on time only counts for the report it started from: anything new shows right away, never for one frame next to
  // the length of another song (that drew the bar full)
  const [run, setRun] = useState(null);
  const from = st.id + '|' + st.time;
  const base = useRef({ time: st.time, at: performance.now() });
  useEffect(() => {
    base.current = { time: st.time, at: performance.now() };
  }, [st.time]);
  useEffect(() => {
    if (!(st.playing && st.state === 1)) return;
    // (it was paused or loading: count on from now; four steps a second are less than a pixel each)
    base.current = { time: st.time, at: performance.now() };
    const iv = setInterval(() => setRun({ from, t: Math.min(st.dur || Infinity, base.current.time + (performance.now() - base.current.at) / 1000) }), 250);
    return () => clearInterval(iv);
  }, [st.playing, st.state, st.dur, from]);
  return { time: run?.from === from ? run.t : st.time, duration: st.dur, buffered: st.buffered };
}

export function PlayerBar() {
  const s = useStore(player, (x) => ({ current: x.current, playing: x.playing, shuffle: x.shuffle, smart: x.smart, smartBusy: x.smartBusy, repeat: x.repeat, volume: x.volume, muted: x.muted, ad: x.status.ad, likeStatus: x.likeStatus, loading: x.loading, state: x.status.state, context: x.context }));
  const canSmart = P.canSmart(s.context);
  const likedV = useStore(library, (x) => x.version);
  const panel = useStore(ui, (x) => x.panel);
  const r = useStore(nav, (x) => x.stack[x.index]);
  const { time, duration, buffered } = useSmoothTime();
  const [held, setHeld] = useState(null); // where the playhead is while you drag it
  void likedV;
  const t = s.current;
  const liked = t && (library.get().liked.has(t.videoId) || s.likeStatus === 'LIKE');
  const vol = s.muted ? 0 : s.volume;
  const buffering = s.playing && (s.state === 3 || s.loading);

  return (
    <footer className="playerbar">
      <div className="pb-left">
        {t && (
          <>
            <div className="pb-art" onClick={() => setPanel('nowplaying')} onContextMenu={(e) => openMenu(e, trackMenu(t))}>
              <Thumb src={t.thumb} size={56} />
            </div>
            <div className="pb-text">
              <div className="t">
                <a onClick={() => (t.album?.id ? go({ name: 'album', id: t.album.id }) : P.player.get().context?.route && go(P.player.get().context.route))}>{t.title}</a>
              </div>
              <div className="s">
                {s.ad ? <span className="ad-badge">Ad</span> : null}
                {t.explicit && <Icon.Explicit />}
                <ArtistLinks artists={t.artists} />
              </div>
            </div>
            {t.smart ? (
              <button className="smart-add" title="Smart Shuffle suggestion — add it to this playlist" onClick={(e) => addSuggestionOrPick(t, e)}>
                <Icon.Sparkle size={12} /> Add
              </button>
            ) : (
              <button className={'icon-btn heart' + (liked ? ' on' : '')} title={liked ? 'Remove from Liked Music' : 'Save to Liked Music'} onClick={() => P.toggleLike()}>
                {liked ? <Icon.HeartFill size={18} /> : <Icon.Heart size={18} />}
              </button>
            )}
          </>
        )}
      </div>
      <div className="pb-center">
        <div className="pb-controls">
          <button
            className={'icon-btn toggle' + (s.smart ? ' on' : '') + (s.smartBusy ? ' pulse' : '')}
            title={s.smart ? 'Smart Shuffle is on' : canSmart ? 'Smart Shuffle: mix in new songs that fit this playlist' : 'Smart Shuffle works in playlists'}
            aria-pressed={s.smart}
            onClick={() => (s.smart ? P.disableSmart() : P.enableSmart())}
            disabled={!s.smart && !canSmart}
          >
            <Icon.Sparkle size={18} />
          </button>
          <button className={'icon-btn toggle' + (s.shuffle || s.smart ? ' on' : '')} title={s.shuffle || s.smart ? 'Disable shuffle' : 'Enable shuffle'} onClick={() => P.toggleShuffle({ cycle: false })}>
            <Icon.Shuffle size={18} />
          </button>
          <button className="icon-btn" title="Previous" onClick={P.prev} disabled={!t}>
            <Icon.Prev size={18} />
          </button>
          <button className={'pb-play' + (buffering ? ' busy' : '')} title={s.playing ? 'Pause' : 'Play'} onClick={P.togglePlay} disabled={!t}>
            {s.playing ? <Icon.Pause size={18} /> : <Icon.Play size={18} />}
          </button>
          <button className="icon-btn" title="Next" onClick={() => P.next()} disabled={!t}>
            <Icon.Next size={18} />
          </button>
          <button className={'icon-btn toggle' + (s.repeat !== 'off' ? ' on' : '')} title={s.repeat === 'off' ? 'Enable repeat' : s.repeat === 'all' ? 'Enable repeat one' : 'Disable repeat'} onClick={P.cycleRepeat}>
            <Icon.Repeat size={18} />
            {s.repeat === 'one' && <span className="one">1</span>}
          </button>
        </div>
        <div className="pb-progress">
          <span className="time">{secToDuration(held ?? time)}</span>
          <ProgressBar value={time} max={duration} buffered={buffered} onSeek={P.scrubTo} onDone={P.scrubEnd} onDrag={setHeld} />
          <span className="time">{secToDuration(duration)}</span>
        </div>
      </div>
      <div className="pb-right">
        <button className={'icon-btn toggle' + (panel === 'nowplaying' ? ' on' : '')} title="Now playing view" onClick={() => setPanel('nowplaying')}>
          <Icon.NowPlaying size={18} />
        </button>
        <button className={'icon-btn toggle' + (r.name === 'lyrics' ? ' on' : '')} title="Lyrics" onClick={() => (r.name === 'lyrics' ? back() : go({ name: 'lyrics' }))} disabled={!t}>
          <Icon.Mic size={18} />
        </button>
        <DesktopLyricsBtn />
        <EqButton />
        <DevicesButton />
        <button className={'icon-btn toggle' + (panel === 'queue' ? ' on' : '')} title="Queue" onClick={() => setPanel('queue')}>
          <Icon.Queue size={18} />
        </button>
        <button className="icon-btn" title={vol === 0 ? 'Unmute' : 'Mute'} onClick={P.toggleMute}>
          <Icon.Volume size={18} level={vol === 0 ? 0 : vol < 50 ? 1 : 2} />
        </button>
        <ProgressBar className="volume" value={vol} max={100} onSeek={P.setVolume} />
        <button className="icon-btn" title="Mini player (⌃⌥M / Ctrl+Alt+M from anywhere)" onClick={() => bridge.toggleMini()}>
          <Icon.Mini size={18} />
        </button>
      </div>
    </footer>
  );
}

// ---------------- right panel: now playing / queue ----------------
export function RightPanel() {
  const panel = useStore(ui, (s) => s.panel);
  if (!panel) return null;
  return <aside className="rightpanel panel">{panel === 'queue' ? <QueuePanel /> : <NowPlayingPanel />}</aside>;
}

function NowPlayingPanel() {
  const s = useStore(player, (x) => ({ current: x.current, context: x.context, likeStatus: x.likeStatus, pos: x.pos, order: x.order, userQueue: x.userQueue, ctx: x.contextTracks }));
  useStore(library, (x) => x.version);
  const t = s.current;
  if (!t)
    return (
      <div className="rp-empty">
        <Icon.Note size={40} />
        <p>Play something and it'll show up here.</p>
      </div>
    );
  const liked = library.get().liked.has(t.videoId) || s.likeStatus === 'LIKE';
  const nextTrack = s.userQueue[0] || s.ctx[s.order[s.pos + 1]];
  return (
    <div className="np">
      <div className="rp-head">
        <span className="rp-title" onClick={() => s.context?.route && go(s.context.route)}>
          {s.context?.title || 'Now playing'}
        </span>
        <button className="icon-btn" onClick={(e) => openMenu(e, trackMenu(t))}>
          <Icon.More />
        </button>
        <button className="icon-btn" onClick={() => setPanel('nowplaying')} title="Close">
          <Icon.Close />
        </button>
      </div>
      <div className="np-art">
        <Thumb src={t.thumb} size="100%" radius={8} big />
      </div>
      <div className="np-meta">
        <div>
          <div className="np-title" onClick={() => t.album?.id && go({ name: 'album', id: t.album.id })}>
            {t.title}
          </div>
          <div className="np-artist">
            <ArtistLinks artists={t.artists} />
          </div>
        </div>
        <button className={'icon-btn heart' + (liked ? ' on' : '')} title={liked ? 'Remove from Liked Music' : 'Save to Liked Music'} onClick={() => P.toggleLike()}>
          {liked ? <Icon.HeartFill size={20} /> : <Icon.Heart size={20} />}
        </button>
      </div>
      {t.album?.name && (
        <div className="np-card" onClick={() => t.album.id && go({ name: 'album', id: t.album.id })}>
          <div className="np-card-label">From the album</div>
          <div className="np-card-title">{t.album.name}</div>
        </div>
      )}
      <RelatedCard videoId={t.videoId} />
      <div className="np-card">
        <div className="np-card-row">
          <span className="np-card-label">Next in queue</span>
          <a onClick={() => setPanel('queue')}>Open queue</a>
        </div>
        {nextTrack ? (
          <QueueRow track={nextTrack} onPlay={() => P.next()} />
        ) : (
          <div className="muted small">{s.context ? 'Autoplay will keep the music going' : 'Nothing queued'}</div>
        )}
      </div>
    </div>
  );
}

function RelatedCard({ videoId }) {
  const [rel, setRel] = useState(null);
  useEffect(() => {
    let live = true;
    setRel(null);
    const t = setTimeout(() => api.getRelated(videoId).then((r) => live && setRel(r)).catch(() => {}), 600);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [videoId]);
  const songs = rel?.shelves?.find((s) => s.items.some((i) => i.videoId))?.items.filter((i) => i.videoId).slice(0, 4) || [];
  if (!songs.length) return null;
  return (
    <div className="np-card fade-in">
      <div className="np-card-row">
        <span className="np-card-label">You might also like</span>
      </div>
      {songs.map((t) => (
        <QueueRow key={t.videoId} track={t} onPlay={() => P.playTrack(t)} />
      ))}
    </div>
  );
}

function QueueRow({ track, onPlay, onRemove, active }) {
  return (
    <div className={'q-row' + (active ? ' active' : '') + (track.smart ? ' smart' : '')} onClick={onPlay} onContextMenu={(e) => openMenu(e, trackMenu(track))}>
      <Thumb src={track.thumb} size={44} />
      <div className="q-text">
        <div className="t">
          {track.smart && <Icon.Sparkle size={12} className="smart-mark" />}
          {track.title}
        </div>
        <div className="s">
          {track.explicit && <Icon.Explicit />}
          {(track.artists || []).map((a) => a.name).join(', ')}
        </div>
      </div>
      {track.smart && (
        <button className="icon-btn smart-plus" title="Add to this playlist" onClick={(e) => (e.stopPropagation(), addSuggestionOrPick(track, e))}>
          <Icon.PlusCircle size={18} />
        </button>
      )}
      {track.smart && !active && (
        <button className="icon-btn hover-show" title="Not for me" onClick={(e) => (e.stopPropagation(), P.dropSuggestion(track._uid))}>
          <Icon.Close size={14} />
        </button>
      )}
      {onRemove && (
        <button className="icon-btn hover-show" title="Remove from queue" onClick={(e) => (e.stopPropagation(), onRemove())}>
          <Icon.Close size={14} />
        </button>
      )}
    </div>
  );
}

/** The queue's second tab: what you played last. A press plays it again; your queue goes on after it. */
function RecentList() {
  const { days, loading } = useHistory();
  let left = 60;
  return (
    <div className="queue-scroll sheet-scroll" key="recent">
      {days.map((d, k) => {
        const tracks = d.tracks.slice(0, left);
        left -= tracks.length;
        if (!tracks.length) return null;
        return (
          <div key={d.title + k}>
            <h4>{d.title}</h4>
            {tracks.map((t, i) => (
              <QueueRow key={t.videoId + i} track={t} onPlay={() => P.playNow(t)} />
            ))}
          </div>
        );
      })}
      {loading && <div className="empty">Loading…</div>}
      {!loading && !days.length && <div className="empty">Songs show up here once you’ve listened to them for a bit.</div>}
      {days.length > 0 && !isPhone && (
        <button className="pill-btn ghost small hist-all" onClick={() => go({ name: 'history' })}>
          Show all
        </button>
      )}
    </div>
  );
}

export function QueuePanel({ onClose = () => setPanel('queue') }) {
  const [tab, setTab] = useState('queue');
  const tabs = useRef();
  useSlidePill(tabs, tab);
  const s = useStore(player, (x) => ({ current: x.current, context: x.context, userQueue: x.userQueue, pos: x.pos, order: x.order, ctx: x.contextTracks, autoplay: x.autoplay, smart: x.smart, shuffle: x.shuffle }));
  const up = s.order.slice(s.pos + 1, s.pos + 61).map((i, k) => ({ t: s.ctx[i], pos: s.pos + 1 + k })).filter((x) => x.t);
  return (
    <div className="queue">
      <div className="rp-head">
        <div className="seg slide" role="tablist" ref={tabs}>
          {[['queue', 'Queue'], ['recent', 'History']].map(([k, label]) => (
            <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
              {label}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <button className="icon-btn" onClick={onClose} title="Close">
          <Icon.Close />
        </button>
      </div>
      {tab === 'recent' && <RecentList />}
      <div className="queue-scroll sheet-scroll" key="queue" style={tab === 'recent' ? { display: 'none' } : undefined}>
        <h4>Now playing</h4>
        {s.current ? <QueueRow track={s.current} active onPlay={P.togglePlay} /> : <div className="muted small">Nothing playing</div>}
        {s.userQueue.length > 0 && (
          <>
            <div className="q-section">
              <h4>Next in queue</h4>
              <a onClick={P.clearQueue}>Clear queue</a>
            </div>
            {s.userQueue.map((t) => (
              <QueueRow key={t._uid} track={t} onPlay={() => P.jumpToQueue(t._uid)} onRemove={() => P.removeFromQueue(t._uid)} />
            ))}
          </>
        )}
        {up.length > 0 && (
          <>
            <div className="q-section">
              <h4>{up[0].t.autoplay ? 'Autoplay — similar songs' : `Next from: ${s.context?.title || 'your music'}`}</h4>
            </div>
            {P.canSmart(s.context) && (
              <button className={'smart-banner' + (s.smart ? ' on' : '')} onClick={() => (s.smart ? P.disableSmart() : P.enableSmart())}>
                <Icon.SmartShuffle size={18} />
                <span>
                  <b>Smart Shuffle</b>
                  <br />
                  <span className="small">{s.smart ? 'On — suggestions marked ✦. Tap + to add them.' : 'Mix new songs that fit this playlist into your shuffle'}</span>
                </span>
              </button>
            )}
            {up.map(({ t, pos }) => (
              <QueueRow key={t._uid ?? pos} track={t} onPlay={() => P.jumpToContext(pos)} />
            ))}
          </>
        )}
        <label className="autoplay-toggle">
          <span>
            <b>Autoplay</b>
            <br />
            <span className="muted small">Keep playing similar songs when your queue ends</span>
          </span>
          <input type="checkbox" checked={s.autoplay} onChange={(e) => P.setAutoplay(e.target.checked)} />
          <i className="switch" />
        </label>
      </div>
    </div>
  );
}

// ---------------- overlays ----------------
/** Where the window's own buttons are on Windows (they're drawn over the page, top right): { left, bottom }. Null on a Mac. */
function windowButtons() {
  const o = navigator.windowControlsOverlay;
  const r = !isMac && o?.visible ? o.getTitlebarAreaRect() : null;
  return r && r.width && r.right < window.innerWidth - 1 ? { left: r.right, bottom: r.bottom } : null;
}
/** Opens beside its row, moved up as far as needed to fit in the window. */
function SubMenu({ items, left }) {
  const ref = useRef();
  const [top, setTop] = useState(-4);
  useLayoutEffect(() => {
    // (its layout size: the box itself is still growing in)
    const y = ref.current.parentElement.getBoundingClientRect().top - 4;
    const over = y + ref.current.offsetHeight - (window.innerHeight - 8);
    const min = (windowButtons()?.bottom ?? 4) + 4;
    if (over > 0) setTop(-4 - Math.max(0, Math.min(over, y - min)));
  }, [items]);
  return (
    <div className={'ctx sub' + (left ? ' left' : '')} ref={ref} style={{ top }}>
      {items.map((s2, k) =>
        s2.sep ? (
          <div key={k} className="ctx-sep" />
        ) : (
          <div key={k} className="ctx-item" onClick={(e) => (e.stopPropagation(), closeMenu(), s2.onClick?.())}>
            <span className="ctx-icon">{s2.icon}</span>
            <span className="ctx-label">{s2.label}</span>
          </div>
        ),
      )}
    </div>
  );
}

export function ContextMenu() {
  const menu = useStore(ui, (s) => s.menu);
  const ref = useRef();
  const [sub, setSub] = useState(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  useEffect(() => {
    if (!menu) return;
    setSub(null);
    const close = (e) => !ref.current?.contains(e.target) && closeMenu();
    const esc = (e) => e.key === 'Escape' && closeMenu();
    window.addEventListener('mousedown', close, true);
    window.addEventListener('keydown', esc);
    window.addEventListener('blur', closeMenu);
    return () => {
      window.removeEventListener('mousedown', close, true);
      window.removeEventListener('keydown', esc);
      window.removeEventListener('blur', closeMenu);
    };
  }, [menu]);
  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    const w = ref.current.offsetWidth; // (its layout size: the box itself is still growing in)
    const h = ref.current.offsetHeight;
    let x = Math.min(menu.x, window.innerWidth - w - 8);
    let y = Math.max(8, Math.min(menu.y, window.innerHeight - h - 8));
    // clear of the window's own buttons on Windows: under them, or beside them when there's no room below
    const b = windowButtons();
    if (b && y < b.bottom + 4 && x + w > b.left - 8) {
      if (b.bottom + 4 + h <= window.innerHeight - 8) y = b.bottom + 4;
      else x = Math.max(8, b.left - 8 - w);
    }
    setPos({ x, y });
  }, [menu]);
  if (!menu) return null;
  const items = menu.items;
  const run = (it) => {
    if (it.disabled || it.submenu?.length) return;
    closeMenu();
    it.onClick?.();
  };
  return (
    <div className="ctx" ref={ref} style={{ left: pos.x, top: pos.y, ...(items.some((it) => it.submenu?.length) ? {} : { maxHeight: 'calc(100vh - 16px)', overflowY: 'auto' }) }}>
      {items.map((it, i) =>
        it.sep ? (
          <div key={i} className="ctx-sep" />
        ) : (
          <div
            key={i}
            className={'ctx-item' + (it.disabled ? ' disabled' : '') + (it.on ? ' on' : '')}
            onMouseEnter={(e) => setSub(it.submenu?.length ? { i, top: e.currentTarget.offsetTop } : null)}
            onClick={() => run(it)}
          >
            <span className="ctx-icon">{it.icon}</span>
            <span className="ctx-label">{it.label}</span>
            {it.note && <span className="ctx-note">{it.note}</span>}
            {it.submenu?.length ? <Icon.Fwd size={14} /> : null}
            {sub?.i === i && it.submenu?.length > 0 && (
              <SubMenu items={it.submenu} left={pos.x > window.innerWidth - 480} />
            )}
          </div>
        ),
      )}
    </div>
  );
}

export function Toasts() {
  const toasts = useStore(ui, (s) => s.toasts);
  const notice = useStore(player, (s) => s.notice);
  return (
    <div className="toasts">
      {notice && (
        <div className="toast notice" role="alert">
          <div>
            {notice.text}
            <div className="muted small">{notice.sub}</div>
          </div>
          <button className="pill-btn small" onClick={P.play}>
            {notice.button}
          </button>
        </div>
      )}
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          {t.text}
        </div>
      ))}
    </div>
  );
}

export const ModalBody = ({ modal }) => (modal.type === 'newPlaylist' ? <NewPlaylist {...modal} /> : modal.type === 'settings' ? <SettingsModal /> : modal.type === 'accounts' ? <AccountsModal /> : modal.type === 'eq' ? <EqualizerModal /> : modal.type === 'devices' ? <DevicesModal /> : null);

export function Modal() {
  const modal = useStore(ui, (s) => s.modal);
  useEffect(() => {
    if (!modal) return;
    const esc = (e) => e.key === 'Escape' && !e.defaultPrevented && closeModal();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [!!modal]);
  if (!modal) return null;
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && closeModal()}>
      <div className={'modal' + (modal.type === 'eq' ? ' wide' : '')}>
        <ModalBody modal={modal} />
      </div>
    </div>
  );
}

function NewPlaylist({ videoIds = [] }) {
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [busy, setBusy] = useState(false);
  const accounts = useStore(library, (x) => x.accounts).filter((a) => !a.hidden);
  const [who, setWho] = useState('');
  const sent = useRef(false); // at once, so pressing Enter twice doesn't make two
  const create = async () => {
    if (sent.current || !title.trim()) return;
    sent.current = true;
    setBusy(true);
    const target = accounts.find((a) => a.key === who && !a.main);
    try {
      const id = await api.createPlaylist(title.trim(), desc.trim(), videoIds, target ? { u: target.u, p: target.p } : null);
      toast('Playlist created');
      closeModal();
      await refreshLibrary();
      if (id) go({ name: 'playlist', id: 'VL' + id });
    } catch {
      toast("Couldn't create playlist");
      sent.current = false;
      setBusy(false);
    }
  };
  return (
    <>
      <h2>Create playlist</h2>
      <input className="field" autoFocus placeholder="Name" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} />
      <textarea className="field" placeholder="Add an optional description" value={desc} onChange={(e) => setDesc(e.target.value)} />
      {accounts.length > 1 && (
        <select className="field" aria-label="Account" value={who} onChange={(e) => setWho(e.target.value)}>
          {accounts.map((a) => (
            <option key={a.key} value={a.main ? '' : a.key}>
              Save to {a.name}
              {a.main ? ' (main)' : ''}
            </option>
          ))}
        </select>
      )}
      <p className="muted small">New playlists are private. They’re saved to your YouTube Music account.</p>
      <div className="modal-actions">
        <button className="pill-btn ghost" onClick={closeModal}>
          Cancel
        </button>
        <button className="pill-btn" disabled={busy || !title.trim()} onClick={create}>
          Create
        </button>
      </div>
    </>
  );
}

function Slider({ label, value, min, max, step = 1, onChange, fmt = (v) => v }) {
  return (
    <label className="slider-row">
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
      <span className="slider-val">{fmt(value)}</span>
    </label>
  );
}

function DesktopLyricsSettings() {
  const lp = useStore(ui, (s) => s.lyricsPrefs) || {};
  const editing = !!lp.open && lp.locked === false;
  return (
    <div className="setting">
      <div>
        <b>Desktop lyrics</b>
        <div className="muted small">
          Synced lyrics floating over every app. They don’t need the mini player. Clicks pass through them. Change the look, colours, effects and timing in the lyrics editor. ⌘/Ctrl+Shift+L turns them on or off.
        </div>
      </div>
      <div className="row-gap">
        <button className="pill-btn ghost small" onClick={() => (lp.open ? bridge.setLyrics?.({ locked: editing }) : (bridge.toggleLyrics?.(true), setTimeout(() => bridge.setLyrics?.({ locked: false }), 1200)))}>
          {editing ? 'Done editing' : 'Open editor'}
        </button>
        <label className="autoplay-toggle inline">
          <input type="checkbox" checked={!!lp.open} onChange={(e) => bridge.toggleLyrics?.(e.target.checked)} />
          <i className="switch" />
        </label>
      </div>
    </div>
  );
}

function PermissionSettings() {
  const screen = usePerms()?.find((x) => x.id === 'screen');
  if (!screen) return null;
  return (
    <div className="setting">
      <div>
        <b>Permissions: see your screen</b>
        <div className="muted small">
          Lets the lyrics find empty space and fitting colours. macOS calls it Screen Recording. Nothing is saved or sent. It’s the only permission the app needs.
        </div>
        <div className="small" style={{ marginTop: 6, color: screen.on ? 'var(--ok, #6fcf97)' : 'var(--accent)' }}>{screen.on ? 'Allowed' : 'Not allowed yet'}</div>
      </div>
      <button className={'pill-btn small' + (screen.on ? ' ghost' : '')} onClick={() => bridge.askPerm('screen')}>
        {screen.on ? 'Manage…' : 'Allow…'}
      </button>
    </div>
  );
}

const DISCORD_STATUS = {
  off: ['Off', ''],
  'needs-id': ['Needs the app ID below', 'warn'],
  'bad-id': ["Discord doesn't know this app ID. Check it below", 'warn'],
  connecting: ['Connecting…', ''],
  connected: ['Connected · showing on your profile', 'ok'],
  'no-discord': ['Waiting for Discord (open the Discord app)', 'warn'],
};
function DiscordSettings() {
  const [d, setD] = useState(null);
  const [id, setId] = useState('');
  useEffect(() => {
    bridge.discordGet?.().then((x) => x && (setD(x), setId(x.id || '')));
    return bridge.onDiscordStatus?.((st) => setD((x) => (x ? { ...x, status: st } : x))) || undefined;
  }, []);
  if (!d) return null;
  const set = (p) => bridge.discordSet?.(p).then((x) => x && setD(x));
  const [label, tone] = DISCORD_STATUS[d.status] || [String(d.status || ''), String(d.status || '').startsWith('error') ? 'warn' : ''];
  return (
    <div className="setting column">
      <div className="setting-head">
        <div>
          <b>Discord status</b>
          <div className="muted small">Shows “Listening to Tomocco Music” with the song, cover and a progress bar on your Discord profile.</div>
        </div>
        <label className="autoplay-toggle inline">
          <input type="checkbox" checked={!!d.on} onChange={(e) => set({ on: e.target.checked })} />
          <i className="switch" />
        </label>
      </div>
      {d.on && (
        <div className="discord-opts">
          <span className={'discord-st ' + tone}>
            <i /> {label}
          </span>
          <label className="discord-id">
            <span>App ID</span>
            <input value={id} placeholder="Discord application ID" inputMode="numeric" onChange={(e) => setId(e.target.value)} onBlur={() => id !== d.id && set({ id })} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          </label>
          <label className="check">
            <input type="checkbox" checked={!!d.showPaused} onChange={(e) => set({ showPaused: e.target.checked })} /> Keep showing while paused
          </label>
        </div>
      )}
    </div>
  );
}

const ACCENTS = ['#D9553F', '#E8A33D', '#66C08C', '#4F9BD9', '#9B7BD9', '#D95C9B', '#1ed760', '#ECECF0'];

/** Make this account the main one (it reloads the player, so the music stops for a moment). */
function signOut() {
  holdImport();
  P.forgetSession();
  forgetAccount();
  forgetVibe();
  bridge.logout();
}

function switchTo(a) {
  P.pause();
  holdImport();
  bridge.switchAccount(a.signin);
  toast(`Switching to ${a.name}…`);
}

/** Signed-in accounts: add more, choose which one plays, hide a library. */
function AccountsModal() {
  const accounts = useStore(library, (s) => s.accounts);
  const main = accounts.find((a) => a.main);
  return (
    <>
      <h2>Accounts</h2>
      <p className="muted small">Every account's library gets its own group in Your Library. The main account plays the music, so make it the one with Premium.</p>
      {accounts.map((a) => (
        <div className={'setting acct-row' + (a.main ? ' on' : '')} key={a.key} aria-current={a.main || undefined}>
          <span className="acct-pic">
            <Thumb src={a.photo} size={40} round />
            {a.main && <i><Icon.Check size={11} /></i>}
          </span>
          <div className="acct-name">
            <b>{a.name}</b>
            <div className="muted small">{a.main ? a.handle || 'Plays the music' : a.handle || 'Library only'}</div>
          </div>
          {a.main && <span className="acct-you">You’re here</span>}
          {!a.main && (
            <div className="col-gap row">
              <button className="pill-btn ghost small" onClick={() => hideAccount(a.key, !a.hidden)}>
                {a.hidden ? 'Show' : 'Hide'}
              </button>
              {a.signin && (
                <button
                  className="pill-btn ghost small"
                  title="Reloads the player, so the music stops for a moment"
                  onClick={() => (closeModal(), switchTo(a))}
                >
                  Make main
                </button>
              )}
            </div>
          )}
        </div>
      ))}
      {!accounts.length && <p className="muted">Loading accounts…</p>}
      <div className="modal-actions">
        <button className="pill-btn ghost" onClick={() => bridge.login({ add: true, back: main?.signin })}>
          Add account
        </button>
        <button className="pill-btn" onClick={closeModal}>
          Done
        </button>
      </div>
    </>
  );
}

function SettingsModal() {
  const settings = useStore(ui, (s) => s.settings);
  const mini = useStore(ui, (s) => s.miniPrefs);
  const autoplay = useStore(player, (s) => s.autoplay);
  const smartLevel = useStore(player, (s) => s.smartLevel);
  const upd = useStore(ui, (s) => s.update);
  const [info, setInfo] = useState(null);
  const [pickAccent, setPickAccent] = useState(false);
  useEffect(() => {
    bridge.info().then(setInfo);
  }, []);
  return (
    <>
      <h2>Settings</h2>
      {sync.get().ready && (
        <div className="setting">
          <div>
            <b>Your devices</b>
            <div className="muted small">See and control what plays on your phone, Mac and PC, and go on with it here.</div>
          </div>
          <button className="pill-btn ghost small" onClick={() => openModal({ type: 'devices' })}>
            Open
          </button>
        </div>
      )}
      <div className="setting">
        <div>
          <b>Content language</b>
          <div className="muted small">Shelf titles like “Quick picks” come from YouTube Music in this language.</div>
        </div>
        <select
          value={settings.lang}
          onChange={(e) => {
            setSettings({ lang: e.target.value });
            bridge.cmd('setLanguage', e.target.value).then(() => (api.clearCache(), window.dispatchEvent(new Event('tm:reload'))));
          }}
        >
          <option value="en">English</option>
          <option value="ar">العربية</option>
          <option value="">Same as my YouTube account</option>
        </select>
      </div>
      <div className="setting">
        <div>
          <b>Accent colour</b>
          <div className="muted small">Play buttons, active songs and toggles.</div>
        </div>
        <div className="swatches">
          {ACCENTS.map((c) => (
            <button key={c} className={'swatch' + (settings.accent === c ? ' on' : '')} style={{ background: c }} onClick={() => setSettings({ accent: c })} />
          ))}
          <button className={'swatch pick' + (ACCENTS.includes(settings.accent) ? '' : ' on')} title="Pick any colour" style={ACCENTS.includes(settings.accent) ? undefined : { background: settings.accent }} onClick={() => setPickAccent((x) => !x)}>
            {ACCENTS.includes(settings.accent) && '+'}
          </button>
        </div>
      </div>
      {pickAccent && (
        <div className="setting picker-row">
          <ColorPicker title="Accent colour" value={settings.accent} onChange={(c) => setSettings({ accent: c })} onClose={() => setPickAccent(false)} />
        </div>
      )}
      <div className="setting">
        <div>
          <b>Smart Shuffle mix</b>
          <div className="muted small">How often a suggestion is slipped in while Smart Shuffle is on.</div>
        </div>
        <select value={smartLevel} onChange={(e) => P.setSmartLevel(Number(e.target.value))}>
          <option value={5}>Light (1 in 6)</option>
          <option value={3}>Balanced (1 in 4)</option>
          <option value={2}>Lots (1 in 3)</option>
          <option value={1}>Discovery (every other song)</option>
        </select>
      </div>
      <div className="setting">
        <div>
          <b>Autoplay</b>
          <div className="muted small">Keep playing similar songs after your queue ends.</div>
        </div>
        <label className="autoplay-toggle inline">
          <input type="checkbox" checked={autoplay} onChange={(e) => P.setAutoplay(e.target.checked)} />
          <i className="switch" />
        </label>
      </div>
      <div className="setting">
        <div>
          <b>Block ads</b>
          <div className="muted small">Songs play without YouTube's ads. If songs stop or won't start, turn this off and try again. Changes start with the next song.</div>
        </div>
        <label className="autoplay-toggle inline">
          <input
            type="checkbox"
            checked={settings.blockAds !== false}
            onChange={(e) => {
              setSettings({ blockAds: e.target.checked });
              bridge.cmd('blockAds', e.target.checked).catch(() => {});
            }}
          />
          <i className="switch" />
        </label>
      </div>
      <div className="setting">
        <div>
          <b>Data saver</b>
          <div className="muted small">Music videos stream the smallest picture, since you never see it. The sound isn't lowered.</div>
        </div>
        <label className="autoplay-toggle inline">
          <input
            type="checkbox"
            checked={settings.dataSaver !== false}
            onChange={(e) => {
              setSettings({ dataSaver: e.target.checked });
              bridge.cmd('dataSaver', e.target.checked).catch(() => {});
            }}
          />
          <i className="switch" />
        </label>
      </div>
      <div className="setting">
        <div>
          <b>Load the next song early</b>
          <div className="muted small">Songs follow each other without a wait. It uses a bit more data when you skip around, so {isPhone ? 'pick “Never” to save the most.' : 'turn it off to save data, for example on a phone’s hotspot.'}</div>
        </div>
        {isPhone ? (
          <select value={P.readyMode()} onChange={(e) => setSettings({ ready: e.target.value })}>
            <option value="on">Always</option>
            <option value="wifi">Only on Wi-Fi</option>
            <option value="off">Never</option>
          </select>
        ) : (
          <label className="autoplay-toggle inline">
            <input type="checkbox" aria-label="Load the next song early" checked={P.readyMode() !== 'off'} onChange={(e) => setSettings({ ready: e.target.checked ? 'on' : 'off' })} />
            <i className="switch" />
          </label>
        )}
      </div>
      {!isPhone && (
        <>
          <div className="setting">
            <div>
              <b>Mini player</b>
              <div className="muted small">
                {mini?.isMac ? 'Choose whether it follows you across Spaces and full-screen apps, or stays pinned to one.' : 'Floating window that stays on top.'} Right-click the mini player for more options.
              </div>
            </div>
            <div className="col-gap">
              {mini?.isMac && (
                <select value={mini?.pin || 'all'} onChange={(e) => bridge.setMini({ pin: e.target.value })}>
                  <option value="all">All Spaces & full-screen apps</option>
                  <option value="here">Pinned to one Space / app</option>
                </select>
              )}
              {mini?.displays?.length > 1 && (
                <select value={mini.display || ''} onChange={(e) => bridge.setMini({ display: e.target.value })}>
                  {mini.displays.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.label}
                      {d.primary ? ' (main)' : ''}
                    </option>
                  ))}
                </select>
              )}
              <button className="pill-btn ghost small" onClick={() => bridge.toggleMini()}>
                {mini?.open ? 'Close mini player' : 'Open mini player'}
              </button>
            </div>
          </div>
          <DesktopLyricsSettings />
          <PermissionSettings />
        </>
      )}
      <div className="setting">
        <div>
          <b>Equalizer</b>
          <div className="muted small">Bass, vocals, presets and your own curve.</div>
        </div>
        <button className="pill-btn ghost small" onClick={() => openModal({ type: 'eq' })}>
          Open equalizer
        </button>
      </div>
      <DiscordSettings />
      <div className="setting">
        <div>
          <b>Player troubleshooting</b>
          <div className="muted small">If playback gets stuck, reload the hidden YouTube Music player.</div>
          <div className="muted small">
            If it keeps happening, save the log file and send it to whoever helps you. It says what went wrong and when, which songs stopped, and your app version, system and time zone. It has no passwords or sign-in in it, and the app never sends it by itself.
          </div>
        </div>
        <div className="col-gap">
          <button className="pill-btn ghost small" onClick={() => bridge.reloadPlayer()}>
            Reload player
          </button>
          {!isPhone && (
            <button className="pill-btn ghost small" onClick={() => bridge.showPlayerWindow()}>
              Show / hide player window
            </button>
          )}
          <button className="pill-btn ghost small" onClick={async () => (await bridge.saveLog())?.error && toast("The log file couldn't be saved there. Try another folder")}>
            {isPhone ? 'Send log file' : 'Save log file'}
          </button>
        </div>
      </div>
      <div className="setting">
        <div>
          <b>Updates</b>
          <div className="muted small">
            Version {info?.version || '…'} · {upd?.status === 'ready' ? `${upd.latest} is ready` : upd?.status === 'downloading' ? 'downloading…' : upd?.status === 'checking' ? 'checking…' : upd?.status === 'error' ? `couldn't check (${upd.error})` : upd?.note || 'updates install themselves in the background'}
          </div>
        </div>
        <div className="col-gap">
          {upd?.status === 'ready' ? (
            <button className="pill-btn small" onClick={() => bridge.restartToUpdate()}>
              {isPhone ? 'Install update' : 'Restart to update'}
            </button>
          ) : (
            <button className="pill-btn ghost small" onClick={() => bridge.checkUpdate()}>
              Check for updates
            </button>
          )}
        </div>
      </div>
      <div className="modal-actions">
        <button className="pill-btn" onClick={closeModal}>
          Done
        </button>
      </div>
    </>
  );
}
