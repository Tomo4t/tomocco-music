import { Component, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TopBar, Sidebar, PlayerBar, RightPanel, ContextMenu, Toasts, Modal } from './components/Layout.jsx';
import { HomeView, CollectionView, ArtistView, SearchView, BrowseView, LyricsView, ExploreView, ImportView, LocalView } from './views/Views.jsx';
import { VibeView } from './views/Vibe.jsx';
import { HistoryView } from './views/History.jsx';
import { resumeIfNeeded, holdImport, releaseImport } from './lib/importer.js';
import { ownedPlaylists } from './lib/library.js';
import { openModal, toast } from './lib/ui.js';
import { isLocal } from './lib/localplayer.js';
import * as Icon from './components/Icons.jsx';
import { useStore } from './lib/store.js';
import { nav, back, forward, go, keepPlace, cameBy } from './lib/nav.js';
import { ui } from './lib/ui.js';
import { bridge, isMock } from './lib/api.js';
import * as P from './lib/player.js';
import { player, initPlayer } from './lib/player.js';
import * as api from './lib/api.js';
import { initSync, sync } from './lib/sync.js';
import { isPhone, DEVICE } from './lib/phone.js';
import { PhoneShell } from './Phone.jsx';
import { loadLocal } from './lib/local.js';
import { library, refreshLibrary, refreshOthers, resetForNewMain, currentMain, noteAccounts, forgetMain } from './lib/library.js';

initPlayer();
initSync();
if (isMock) window.__dev = { go, ui, player, openModal, P, sync }; // only in a plain browser: lets the layout check (scripts/uicheck.js) walk through the app

/** A drawing error in one part shows a message there instead of emptying the whole window. */
class Safe extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error) {
    console.error('drawing failed:', error);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="error-box">
        <h3>This part couldn't be shown</h3>
        <p>{String(this.state.error?.message || this.state.error)}</p>
        <button className="pill-btn" onClick={() => this.setState({ error: null })}>
          Try again
        </button>
      </div>
    );
  }
}

/** Back and forward return to where you were on the page; a page you open starts at the top. */
const places = new Map();
function useScrollPlace(ref, index, key) {
  useLayoutEffect(() => {
    const el = ref.current;
    const id = index + '|' + key;
    const want = cameBy.history ? places.get(id) || 0 : 0;
    let timer = null;
    const settle = () => (clearInterval(timer), (timer = null));
    const save = () => timer === null && places.set(id, el.scrollTop);
    if (want) {
      // the page fills in bit by bit: follow until it's long enough
      const until = Date.now() + 4000;
      timer = setInterval(() => {
        el.scrollTo({ top: want, behavior: 'instant' });
        if (Math.abs(el.scrollTop - want) < 2 || Date.now() > until) settle();
      }, 60);
    } else places.delete(id);
    el.addEventListener('scroll', save, { passive: true });
    el.addEventListener('wheel', settle, { passive: true });
    el.addEventListener('pointerdown', settle);
    return () => (settle(), el.removeEventListener('scroll', save));
  }, [index, key]);
}

function Router() {
  const r = useStore(nav, (s) => s.stack[s.index]);
  const index = useStore(nav, (s) => s.index);
  const [who, setWho] = useState(0); // another main account: build the open page again
  useEffect(() => {
    const f = () => setWho((x) => x + 1);
    window.addEventListener('tm:account', f);
    return () => window.removeEventListener('tm:account', f);
  }, []);
  const key = JSON.stringify(r) + who;
  let view;
  switch (r.name) {
    case 'playlist':
    case 'album':
      view = <CollectionView id={r.id} kind={r.name} />;
      break;
    case 'artist':
      view = <ArtistView id={r.id} />;
      break;
    case 'search':
      view = <SearchView q={r.q} filter={r.filter} />;
      break;
    case 'browse':
      view = <BrowseView id={r.id} params={r.params} title={r.title} />;
      break;
    case 'lyrics':
      view = <LyricsView />;
      break;
    case 'explore':
      view = <ExploreView />;
      break;
    case 'library':
      view = <Sidebar />; // (a phone: Your Library is a page of its own)
      break;
    case 'local':
      view = <LocalView />;
      break;
    case 'vibe':
      view = <VibeView q={r.q} />;
      break;
    case 'history':
      view = <HistoryView />;
      break;
    case 'import':
      view = <ImportView />;
      break;
    default:
      view = <HomeView />;
  }
  const box = useRef();
  useScrollPlace(box, index, key);
  return (
    <main className="mainview panel" key={key} id="mainview" ref={box}>
      <Safe>{view}</Safe>
    </main>
  );
}

function SignIn({ state, onFiles }) {
  return (
    <div className="signin">
      <div className="signin-card">
        <div className="logo-mark">
          <Icon.Play size={34} />
        </div>
        <h1>Welcome to Tomocco Music</h1>
        <p>Sign in with the Google account that has your YouTube Music (Premium) to get your library, mixes and ad-free playback.</p>
        <button className="pill-btn big" onClick={() => bridge.login()}>
          Sign in with Google
        </button>
        <p className="muted small">Google’s own sign-in page {isPhone ? 'opens here' : 'opens in a small window'} and closes by itself when you’re done. You stay signed in on this {DEVICE}.</p>
        <button className="pill-btn ghost" onClick={onFiles}>
          Just play my own files
        </button>
        {state?.url && !state.url.startsWith('https://music.youtube.com') && (
          <p className="muted small">
            YouTube showed a page we didn't expect. <a onClick={() => bridge.showPlayerWindow()}>Open it</a> to accept it, then{' '}
            <a onClick={() => bridge.reloadPlayer()}>reload</a>.
          </p>
        )}
        {state?.error && <p className="muted small">Player error: {state.error}</p>}
      </div>
    </div>
  );
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e) => {
      const typing = /input|textarea|select/i.test(e.target.tagName) || e.target.isContentEditable;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && (e.key === 'k' || e.key === 'l')) {
        e.preventDefault();
        window.dispatchEvent(new Event('tm:focus-search'));
        return;
      }
      if (typing) return;
      // a button reached with Tab: Space presses it (one that was clicked doesn't count)
      if (e.code === 'Space' && e.target.matches?.('button:focus-visible')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        P.togglePlay();
      } else if (mod && e.key === 'ArrowRight') {
        e.preventDefault();
        P.next();
      } else if (mod && e.key === 'ArrowLeft') {
        e.preventDefault();
        P.prev();
      } else if (mod && e.key === 'ArrowUp') {
        e.preventDefault();
        P.setVolume(player.get().volume + 10);
      } else if (mod && e.key === 'ArrowDown') {
        e.preventDefault();
        P.setVolume(player.get().volume - 10);
      } else if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        P.toggleShuffle();
      } else if (mod && e.key.toLowerCase() === 'r' && !e.shiftKey) {
        e.preventDefault();
        P.cycleRepeat();
      } else if (e.altKey && e.key === 'ArrowLeft') back();
      else if (e.altKey && e.key === 'ArrowRight') forward();
      else if (e.shiftKey && e.key === 'ArrowRight') P.seek((player.get().status.time || 0) + 5);
      else if (e.shiftKey && e.key === 'ArrowLeft') P.seek(Math.max(0, (player.get().status.time || 0) - 5));
    };
    const onMouse = (e) => {
      if (e.button === 3) back();
      if (e.button === 4) forward();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mouseup', onMouse);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mouseup', onMouse);
    };
  }, []);
}

/** Keep the mini player in sync and obey its buttons. */
// the playlist being looked at in the pop-out list (not necessarily the one playing)
let miniOpened = null;
async function openForMini(id) {
  miniOpened = null;
  const send = (c, more) =>
    bridge.sendMiniList?.({ kind: 'browse', id, title: c?.title, more, error: !c, tracks: (c?.tracks || []).map((t, i) => ({ i, title: t.title, artists: (t.artists || []).map((a) => a.name).join(', '), thumb: t.thumb, dur: t.durationSec || 0 })) });
  try {
    const first = await api.getCollection(id);
    const opened = { ...first, id, tracks: [...first.tracks] };
    miniOpened = opened;
    send(opened, !!first.continuation);
    let token = first.continuation;
    while (token && miniOpened === opened && opened.tracks.length < 3000) {
      const m = await api.getCollectionMore(token);
      if (!m.tracks.length) break;
      opened.tracks = opened.tracks.concat(m.tracks);
      token = m.continuation;
    }
    if (miniOpened === opened && first.continuation) send(opened, false);
  } catch {
    send(miniOpened, false);
  }
}

// songs found for the words typed in the pop-out list
let miniFound = { q: '', tracks: [] };
async function searchForMini(q) {
  const tracks = await api.searchSongs(q).then((l) => l.slice(0, 30), () => null);
  miniFound = { q, tracks: tracks || [] };
  bridge.sendMiniList?.({ kind: 'found', q, error: !tracks, tracks: miniFound.tracks.map((t, i) => ({ i, title: t.title, artists: (t.artists || []).map((a) => a.name).join(', '), thumb: t.thumb, dur: t.durationSec || 0 })) });
}

function useMiniBridge() {
  const settings = useStore(ui, (s) => s.settings);
  useEffect(() => {
    const send = () => {
      const s = player.get();
      const ctx = s.context;
      const upNext = [...s.userQueue.slice(0, 6), ...s.order.slice(s.pos + 1, s.pos + 8).map((i) => s.contextTracks[i])]
        .filter(Boolean)
        .slice(0, 6)
        .map((t) => ({ title: t.title, artists: t.artists, thumb: t.thumb, videoId: t.videoId, smart: !!t.smart, uid: t._uid }));
      bridge.sendPlayerState({
        track: s.current ? { title: s.current.title, artists: s.current.artists, thumb: s.current.thumb, videoId: s.current.videoId, album: s.current.album, smart: !!s.current.smart } : null,
        smart: !!s.current?.smart,
        smartOn: s.smart,
        canSmart: P.canSmart(ctx),
        contextTitle: ctx?.title || null,
        contextPlaylist: ctx?.owned && ctx.playlistId ? { id: ctx.playlistId, title: ctx.title } : ctx?.type === 'liked' ? { id: 'LM', title: 'Liked Music' } : null,
        playlists: ownedPlaylists().map((p) => ({ id: p.id, title: p.title })),
        upNext,
        playing: s.playing,
        // (just skipped: until the new song is being loaded, the position is still the last song's)
        time: s.status.of && s.status.of !== s.current?.videoId ? 0 : s.status.time || 0,
        at: s.status.at || Date.now(),
        buffering: s.status.state === 3,
        // (until the player has the new song, its status is still about the last one)
        duration: (s.status.videoId && s.status.videoId !== s.current?.videoId ? 0 : s.status.duration) || s.current?.durationSec || 0,
        shuffle: s.shuffle,
        repeat: s.repeat,
        ad: !!s.status.ad,
        liked: !!s.current && (library.get().liked.has(s.current.videoId) || s.likeStatus === 'LIKE'),
        accent: ui.get().settings.accent,
        volume: s.muted ? 0 : s.volume,
      });
    };
    let last = 0;
    let timer = null;
    const throttled = () => {
      const now = Date.now();
      clearTimeout(timer);
      if (now - last > 200) {
        last = now;
        send();
      } else timer = setTimeout(send, 200);
    };
    const u1 = player.subscribe(throttled);
    const u2 = library.subscribe(throttled);
    send();
    const off = bridge.onMiniCmd(({ cmd, arg }) => {
      if (cmd === 'toggle') P.togglePlay();
      else if (cmd === 'play') player.get().playing || P.play();
      else if (cmd === 'pause') player.get().playing && P.pause();
      else if (cmd === 'keep') player.get().notice && P.play();
      else if (cmd === 'next') P.next();
      else if (cmd === 'prev') P.prev();
      else if (cmd === 'shuffle') P.toggleShuffle({ cycle: arg !== 'plain' });
      else if (cmd === 'repeat') P.cycleRepeat();
      else if (cmd === 'like') P.toggleLike();
      else if (cmd === 'seek') P.seek(Number(arg) || 0);
      else if (cmd === 'scrub') P.scrubTo(Number(arg) || 0);
      else if (cmd === 'scrubEnd') P.scrubEnd(Number(arg) || 0);
      else if (cmd === 'sleep') P.setSleep(arg);
      else if (cmd === 'volume') P.setVolume(Number(arg) || 0);
      else if (cmd === 'addTo') {
        const cur = player.get().current;
        const ctx = player.get().context;
        if (!cur) return;
        if (arg === 'LM') P.addToCurrentPlaylist(cur);
        else if (ctx?.playlistId && (arg === ctx.playlistId || arg === 'VL' + ctx.playlistId)) P.addToCurrentPlaylist(cur);
        else {
          const p = ownedPlaylists().find((x) => x.id === arg);
          P.addToPlaylistId(arg, p?.title, cur);
        }
      } else if (cmd === 'newPlaylist') {
        const cur = player.get().current;
        openModal({ type: 'newPlaylist', videoIds: cur ? [cur.videoId] : [] });
      } else if (cmd === 'jump') {
        const s = player.get();
        const qi = s.userQueue.findIndex((t) => t._uid === arg);
        if (qi >= 0) P.jumpToQueue(arg);
        else {
          const ci = s.contextTracks.findIndex((t) => t._uid === arg);
          const pos = s.order.indexOf(ci);
          if (pos >= 0) P.jumpToContext(pos);
        }
      } else if (cmd === 'smart') (player.get().smart ? P.disableSmart() : P.enableSmart());
      else if (cmd === 'list') {
        // the whole playlist / album the mini is playing from, in its own order, plus the queue
        const s = player.get();
        const curIdx = s.order[s.pos];
        bridge.sendMiniList?.({
          title: s.context?.title || 'Now playing',
          current: s.from === 'queue' ? -1 : curIdx ?? -1,
          queue: s.userQueue.slice(0, 50).map((t) => ({ uid: t._uid, title: t.title, artists: (t.artists || []).map((a) => a.name).join(', '), thumb: t.thumb, dur: t.durationSec || 0 })),
          tracks: s.contextTracks.slice(0, 3000).map((t, i) => ({ i, title: t.title, artists: (t.artists || []).map((a) => a.name).join(', '), thumb: t.thumb, dur: t.durationSec || 0, smart: !!t.smart })),
        });
      } else if (cmd === 'playlists') {
        // every playlist you have, one group per account
        const l = library.get();
        const row = (p) => ({ id: p.id, title: p.id.startsWith('VLLM') ? 'Liked Music' : p.title, sub: p.subtitle || '', thumb: p.thumb, liked: p.id.startsWith('VLLM') });
        bridge.sendMiniList?.({
          kind: 'lists',
          now: player.get().context?.id || null,
          groups: [{ name: l.account?.name || 'My playlists', items: l.playlists.map(row) }, ...l.others.map((o) => ({ name: o.name, items: o.playlists.map(row) }))].filter((g) => g.items.length),
        });
      } else if (cmd === 'search') {
        searchForMini(String(arg));
      } else if (cmd === 'play-found' || cmd === 'queue-found') {
        const t = miniFound.q === arg?.q && miniFound.tracks[arg.i];
        if (t) (cmd === 'play-found' ? P.playNow : P.addToQueue)(t);
      } else if (cmd === 'open-playlist') {
        openForMini(String(arg));
      } else if (cmd === 'play-playlist') {
        const c = miniOpened;
        if (!c || c.id !== arg?.id || !c.tracks.length) return;
        P.playContext(c.tracks, Number(arg.i) || 0, { type: c.id === 'VLLM' ? 'liked' : c.kind, id: c.id, title: c.title, playlistId: c.playlistId, owned: c.owned, route: { name: 'playlist', id: c.id } }, arg.shuffle ? { shuffle: true, randomStart: true } : arg.i == null ? { shuffle: false } : {});
      } else if (cmd === 'playIndex') {
        const s = player.get();
        const i = Number(arg);
        const pos = s.order.indexOf(i);
        if (pos >= 0) P.jumpToContext(pos);
        else if (s.contextTracks[i]) P.playContext(s.contextTracks, i, s.context);
      }
    });
    const off2 = bridge.onMiniPrefs((p) => ui.set({ miniPrefs: p, miniOpen: !!p.open }));
    const off3 = bridge.onUpdate ? bridge.onUpdate((u) => ui.set({ update: u })) : () => {};
    const off4 = bridge.onLyricsPrefs ? bridge.onLyricsPrefs((p) => ui.set({ lyricsPrefs: p })) : () => {};
    bridge.lyricsPrefs?.().then((p) => p && ui.set({ lyricsPrefs: p }));
    bridge.miniPrefs().then((p) => p && ui.set({ miniPrefs: { ...(ui.get().miniPrefs || {}), ...p }, miniOpen: !!p.open }));
    return () => {
      u1();
      u2();
      off();
      off2();
      off3();
      off4();
    };
  }, [settings.accent]);
}

// test hooks (browser preview only; the real app has window.tm)
if (isMock) window.__t = { go, P, player, ui, library, openModal };

function setUpPlayer() {
  bridge.cmd('setLanguage', ui.get().settings.lang ?? 'en').catch(() => {});
  bridge.cmd('dataSaver', ui.get().settings.dataSaver !== false).catch(() => {});
}

// "Just play my own files": a refresh keeps you there
const OWN_FILES = { loggedIn: false, offline: true, choice: true };
const onFiles = () => !!sessionStorage.getItem('tm.files');

export default function App() {
  const [auth, setAuth] = useState(isMock ? { loggedIn: true } : onFiles() ? OWN_FILES : { loggedIn: null });
  const settings = useStore(ui, (s) => s.settings);
  const panel = useStore(ui, (s) => s.panel);
  const collapsed = useStore(ui, (s) => s.sidebarCollapsed);
  useShortcuts();
  useMiniBridge();

  useEffect(() => {
    document.documentElement.style.setProperty('--accent', settings.accent || '#1ed760');
  }, [settings.accent]);

  useEffect(() => {
    let was = null;
    const off = bridge.onAuth((a) => {
      setAuth(a.loggedIn || !onFiles() ? a : OWN_FILES);
      // the hidden player reloaded (maybe as another account): set it up again and refresh
      if (!a.loggedIn) holdImport();
      if (a.loggedIn && was) {
        const before = currentMain()?.key;
        holdImport(); // until it's clear who this is
        setUpPlayer();
        Promise.resolve(bridge.accounts?.())
          .catch(() => null)
          .then((l) => {
            const now = l?.find((x) => x.main)?.key;
            if (now) {
              if (before && now !== before) {
                resetForNewMain();
                window.dispatchEvent(new Event('tm:account'));
              }
              noteAccounts(l);
            } else forgetMain();
            releaseImport();
            refreshLibrary();
            window.dispatchEvent(new Event('tm:reload'));
          });
      } else if (a.loggedIn) releaseImport();
      if (a.loggedIn) was = true;
      if (a.loggedIn) sessionStorage.removeItem('tm.files');
    });
    const off2 = bridge.onAccountsChanged?.(() => refreshOthers());
    const off3 = bridge.onRefreshing?.(() => (P.flushSession(), keepPlace()));
    bridge.authState().then((a) => a && a.loggedIn !== null && (a.loggedIn || !onFiles()) && (setAuth(a), a.loggedIn && (was = true)));
    return () => (off(), off2?.(), off3?.());
  }, []);

  useEffect(() => {
    if (!auth.loggedIn) return;
    setUpPlayer();
    refreshLibrary();
    setTimeout(resumeIfNeeded, 4000);
  }, [auth.loggedIn]);

  const ownFiles = () => (sessionStorage.setItem('tm.files', '1'), setAuth(OWN_FILES));
  // after a refresh: the song goes on (without internet only if it's one of your own files)
  const known = auth.loggedIn || auth.offline;
  useEffect(() => {
    if (!known) return;
    bridge.takeResume?.().then((r) => {
      if (!r) return;
      P.resumeAt(auth.loggedIn || isLocal(r.videoId) ? r : { ...r, playing: false });
      toast('Refreshed');
    }).catch(() => {});
  }, [!!known]);

  useEffect(() => void loadLocal(), []);
  // no internet: open anyway, on your own files; reconnect by itself when it's back
  const offline = !!auth.offline;
  useEffect(() => {
    if (!offline) return;
    library.set({ loaded: true });
    if (nav.get().stack[nav.get().index].name !== 'local') go({ name: 'local' });
    if (auth.choice) return; // signed out on purpose: nothing to reconnect
    const retry = () => bridge.reloadPlayer();
    window.addEventListener('online', retry);
    const iv = setInterval(() => navigator.onLine && retry(), 30000);
    return () => (window.removeEventListener('online', retry), clearInterval(iv));
  }, [offline]);

  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 8000);
    return () => clearTimeout(t);
  }, []);

  if (auth.loggedIn === null)
    return (
      <div className="boot">
        <div className="logo-mark pulse">
          <Icon.Play size={34} />
        </div>
        <p className="muted">Connecting to YouTube Music…</p>
        {slow && (
          <button className="pill-btn ghost small" onClick={ownFiles}>
            Just play my own files
          </button>
        )}
      </div>
    );
  if (!auth.loggedIn && !offline) return <SignIn state={auth} onFiles={ownFiles} />;

  const pill = offline && <div className="offline-pill">{auth.choice ? <button onClick={() => (sessionStorage.removeItem('tm.files'), setAuth({ loggedIn: false }))}>Sign in to YouTube Music</button> : `No internet · playing from this ${DEVICE}`}</div>;
  if (isPhone)
    return (
      <Safe>
        <PhoneShell offline={pill} router={<Router />} />
      </Safe>
    );
  return (
    <div className={'app' + (panel ? ' with-panel' : '') + (collapsed ? ' sidebar-collapsed' : '')}>
      <TopBar />
      <Safe>
        <Sidebar />
      </Safe>
      {pill}
      <Router />
      <Safe>
        <RightPanel />
      </Safe>
      <Safe>
        <PlayerBar />
      </Safe>
      <ContextMenu />
      <Toasts />
      <Safe>
        <Modal />
      </Safe>
    </div>
  );
}
