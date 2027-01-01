// Injected into the hidden music.youtube.com page (main world).
// It exposes window.__tm: an authenticated InnerTube client + a thin player controller,
// and reports player state back to Electron through window.__tmBridge (set by preload-ytm.cjs).
(() => {
  if (window.__tm && window.__tm.version === 19) return 'already';

  const bridge = window.__tmBridge || { emit() {} };
  const emit = (type, data) => {
    try {
      bridge.emit(type, data);
    } catch {}
  };

  let hl = 'en';

  async function sha1(s) {
    const b = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
    return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
  }

  function cfg(k) {
    try {
      return window.ytcfg?.get?.(k);
    } catch {
      return undefined;
    }
  }

  // Google keeps several sign-ins in one session, numbered 0, 1, 2… `acct` picks whose library a
  // request is about ({ u: number, p: brand channel id }). Without it: the account that plays.
  async function api(endpoint, body = {}, acct = null) {
    const ctx = JSON.parse(JSON.stringify(cfg('INNERTUBE_CONTEXT') || {}));
    if (ctx.client && hl) ctx.client.hl = hl;
    if (acct) delete ctx.user;
    const origin = location.origin;
    const headers = {
      'Content-Type': 'application/json',
      'X-Origin': origin,
      'X-Goog-AuthUser': String(acct ? Number(acct.u) || 0 : cfg('SESSION_INDEX') ?? 0),
      'X-Youtube-Client-Name': String(cfg('INNERTUBE_CONTEXT_CLIENT_NAME') ?? 67),
      'X-Youtube-Client-Version': String(cfg('INNERTUBE_CLIENT_VERSION') ?? ''),
    };
    const m = document.cookie.match(/(?:^|; )(?:SAPISID|__Secure-3PAPISID)=([^;]+)/);
    if (m) {
      const ts = Math.floor(Date.now() / 1000);
      headers.Authorization = `SAPISIDHASH ${ts}_${await sha1(`${ts} ${m[1]} ${origin}`)}`;
    }
    const pageId = acct ? acct.p : cfg('DELEGATED_SESSION_ID');
    if (pageId) headers['X-Goog-PageId'] = pageId;
    const url = `/youtubei/v1/${endpoint}${endpoint.includes('?') ? '&' : '?'}prettyPrint=false`;
    try {
      const r = await fetch(url, { method: 'POST', credentials: 'include', headers, body: JSON.stringify({ context: ctx, ...body }) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    } catch (e) {
      if (acct) throw e; // the page's own layer only knows the main account
      // fall back to the page's own network layer
      const app = document.querySelector('ytmusic-app');
      if (app?.networkManager?.fetch) return app.networkManager.fetch('/' + endpoint, body);
      throw e;
    }
  }

  /** Every signed-in account, as YouTube's own account switcher lists them. */
  async function accounts() {
    const r = await fetch('/getAccountSwitcherEndpoint', { credentials: 'include' });
    if (!r.ok) return [];
    const j = JSON.parse((await r.text()).replace(/^[^{]*/, ''));
    const txt = (o) => o?.simpleText || (o?.runs || []).map((x) => x.text).join('') || '';
    const mainU = Number(cfg('SESSION_INDEX') ?? 0);
    const out = [];
    const walk = (o, d) => {
      if (!o || typeof o !== 'object' || d > 40) return;
      const it = o.accountItem;
      if (it) {
        const s = JSON.stringify(it);
        const u = (s.match(/authuser=(\d+)/) || [])[1];
        const p = (s.match(/pageid=(\d+)/i) || [])[1] || null;
        // channels someone else owns and only lets you manage can't be addressed separately
        if (u != null && !it.isDisabled && (p || !it.channelDelegationRole)) {
          const th = it.accountPhoto?.thumbnails || [];
          const name = txt(it.accountName);
          const handle = txt(it.channelHandle);
          out.push({
            u: Number(u),
            p,
            name,
            handle,
            photo: th.length ? th[th.length - 1].url.replace(/^\/\//, 'https://') : null,
            key: (handle || txt(it.accountByline) || name) + '|' + (p || ''),
            signin: (s.match(/"signinUrl":"(\/signin\?[^"]+)"/) || [])[1] || null,
            role: it.channelDelegationRole ? String(it.channelDelegationRole).slice(0, 80) : null, // what YouTube says you are on it
          });
        }
        return;
      }
      for (const k in o) walk(o[k], d + 1);
    };
    walk(j.data || j, 0);
    const pg = cfg('DELEGATED_SESSION_ID') || null;
    const main = out.find((a) => a.u === mainU && a.p === pg) || out.find((a) => a.u === mainU);
    return out.map((a) => ({ ...a, main: a === main }));
  }

  // The picture is never shown, so ask for the smallest one: music videos otherwise stream full
  // video in the background. Sound quality is chosen separately by YouTube Music.
  let saver = true;
  function saveData() {
    try {
      player()?.setPlaybackQualityRange?.(saver ? 'tiny' : 'auto', saver ? 'tiny' : 'auto');
    } catch {}
  }

  // Timed lyrics (start + end per line, made for this exact recording). YouTube Music's phone
  // client has them; the web client only has plain text. Returns compact lines or null.
  async function timedLyrics(browseId) {
    if (!/^MPLY[\w-]+$/.test(String(browseId || ''))) return null;
    const ctx = { client: { clientName: 'ANDROID_MUSIC', clientVersion: '7.21.50', androidSdkVersion: 30, hl: hl || 'en', gl: (cfg('INNERTUBE_CONTEXT') || {}).client?.gl || 'US' } };
    const r = await fetch('/youtubei/v1/browse?prettyPrint=false', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-YouTube-Client-Name': '21', 'X-YouTube-Client-Version': '7.21.50' },
      body: JSON.stringify({ context: ctx, browseId }),
    });
    if (!r.ok) return null;
    const j = await r.json();
    let model = null;
    const walk = (o, d) => {
      if (model || !o || typeof o !== 'object' || d > 40) return;
      if (o.timedLyricsModel) return (model = o.timedLyricsModel);
      for (const k in o) if (k !== 'frameworkUpdates') walk(o[k], d + 1);
    };
    walk(j.contents, 0);
    const data = model?.lyricsData?.timedLyricsData;
    if (!Array.isArray(data) || !data.length) return null;
    return {
      source: String(model.lyricsData.sourceMessage || '').replace(/^Source:\s*/i, '') || 'YouTube Music',
      lines: data.map((x) => ({
        t: Number(x.cueRange?.startTimeMilliseconds || 0) / 1000,
        end: Number(x.cueRange?.endTimeMilliseconds || 0) / 1000,
        text: /^[♪♫\s]*$/.test(x.lyricLine || '') ? '' : String(x.lyricLine || '').trim(),
      })),
    };
  }

  const player = () => document.querySelector('#movie_player');
  const video = () => document.querySelector('#movie_player video') || document.querySelector('video');

  let expected = null; // videoId we asked for
  let meta = null; // our metadata for mediaSession
  let lastSent = '';

  function isAd() {
    const p = player();
    return !!p && (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting'));
  }

  function snapshot() {
    const p = player();
    if (!p || !p.getPlayerState) return { ready: false };
    const vd = p.getVideoData?.() || {};
    return {
      ready: true,
      videoId: vd.video_id || null,
      state: p.getPlayerState(),
      time: p.getCurrentTime?.() || 0,
      at: Date.now(),
      duration: p.getDuration?.() || 0,
      buffered: (() => {
        const v = video();
        try {
          return v && v.buffered.length ? v.buffered.end(v.buffered.length - 1) : 0;
        } catch {
          return 0;
        }
      })(),
      volume: p.getVolume?.() ?? 100,
      muted: !!p.isMuted?.(),
      ad: isAd(),
      held: flow.held > 0 || undefined, // paused, but not by you: about to go on again
      asking: !!asking || undefined,
    };
  }

  // The play, pause and skip keys always go to the app. (YouTube's page puts its own answers on them at every song: a pause from
  // there would look like one that nobody asked for.)
  const keys = window.MediaSession?.prototype.setActionHandler;
  if (keys) MediaSession.prototype.setActionHandler = function () {};
  function setMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (meta && !isAd()) {
      try {
        const cur = ms.metadata;
        if (!cur || cur.title !== meta.title || cur.artist !== meta.artist) {
          ms.metadata = new MediaMetadata({
            title: meta.title || '',
            artist: meta.artist || '',
            album: meta.album || '',
            artwork: meta.artwork ? [{ src: meta.artwork, sizes: '544x544', type: 'image/jpeg' }] : [],
          });
        }
      } catch {}
    }
    const h = (a, fn) => {
      try {
        keys.call(ms, a, fn);
      } catch {}
    };
    h('play', () => emit('remote', { action: 'play' }));
    h('pause', () => emit('remote', { action: 'pause' }));
    h('nexttrack', () => emit('remote', { action: 'next' }));
    h('previoustrack', () => emit('remote', { action: 'prev' }));
    h('seekto', (d) => emit('remote', { action: 'seek', time: d.seekTime }));
    h('stop', () => emit('remote', { action: 'pause' }));
  }

  function onState(s) {
    if (s === 2) notMe();
    else if (s === 1) (flow.held = 0), expected && performance.now() - touched < 2000 && (flow.want = true);
    const snap = snapshot();
    step(`state ${s}${snap.ad ? ' (ad)' : ''}${snap.held ? ' (by itself)' : ''}`);
    if (s === 0 && expected && snap.videoId === expected && !snap.ad) songEnded();
    // if YouTube Music tries to auto-advance to something we didn't ask for, stop it
    if (expected === null && snap.videoId && (s === 1 || s === 3) && !snap.ad && !window.__tmAllowForeign) {
      try {
        player().pauseVideo();
      } catch {}
    }
    if (s === 1 && expected && snap.videoId && snap.videoId !== expected && !snap.ad) {
      try {
        player().loadVideoById(expected);
      } catch {}
    }
    setMediaSession();
    push(true);
  }

  /** Our track ended: hand control back to the app's queue. */
  function songEnded() {
    const id = expected;
    expected = null;
    flow.held = 0;
    emit('ended', { videoId: id });
  }

  function push(force) {
    const snap = snapshot();
    const key = JSON.stringify([snap.videoId, snap.state, Math.round(snap.time * 4), snap.volume, snap.muted, snap.ad, snap.held, Math.round(snap.duration)]);
    if (!force && key === lastSent) return;
    lastSent = key;
    emit('status', snap);
  }

  let hooked = null;
  function hook() {
    const p = player();
    if (!p || !p.addEventListener || hooked === p) return !!p;
    hooked = p;
    p.addEventListener('onStateChange', onState);
    p.addEventListener('onError', (code) => (step(`error ${code}`), emit('error', { code, videoId: expected, why: why() })));
    emit('ready', { loggedIn: !!cfg('LOGGED_IN'), fresh: !expected });
    return true;
  }

  setInterval(() => {
    hook();
    push(false);
    keepMute();
    keepLevel();
    watchFlow();
    watchPause();
    watchMessage();
    const v = eq.cfg.on || af.on ? video() : null;
    if (v && v !== eq.el) (eqApply(), af.on && afStart()); // the player swapped its <video>: re-attach
  }, 250);
  setInterval(setMediaSession, 2000);

  // ---------- does the song really go on? ----------
  // The stream can dry up in the middle of a song, and YouTube's player then stays on "loading" for ever without an error.
  // Neither playing on nor loading anything for a while = stuck: the app is told, and decides what to do.
  const flow = { want: false, time: -1, end: -1, moved: 0, tick: 0, slept: -1e9, held: 0, again: [], over: 0, song: 0, asked: 0, heard: true };
  const ON_PHONE = !!window.__tmPort; // (a phone pauses the music itself for a call or another app: that's how it should be)
  function watchFlow() {
    const now = performance.now();
    const p = player();
    const v = video();
    const s = p?.getPlayerState?.();
    const ad = isAd();
    const late = now - flow.tick > 5000; // the computer slept, or was very busy: start counting again
    if (late) flow.slept = now;
    flow.tick = now;
    const time = v ? v.currentTime : 0;
    let end = 0;
    try {
      end = v && v.buffered.length ? v.buffered.end(v.buffered.length - 1) : 0;
    } catch {}
    if (!ad && s === 1 && time > 0 && p.getVideoData?.()?.video_id === expected) {
      flow.song = time; // (during an ad the time is the ad's)
      const waited = Math.round((now - flow.asked) / 1000);
      if (!flow.heard && waited >= 8) emit('slow', { videoId: expected, time, why: { waited: waited + 's for the first sound', blockAds: ads.had.has(expected) ? 'on, this song had ads' : ads.block ? 'on, no ads in this song' : 'off' } });
      if (!flow.heard) flow.moved = now; // (the wait is over: from here on it counts as a playing song)
      flow.heard = true;
    }
    // the song is over, but the player said so while it still thought of an ad: nobody heard it
    flow.over = s === 0 && flow.want && expected && p.getVideoData?.()?.video_id === expected ? flow.over || now : 0;
    if (flow.over && now - flow.over > 3000) return (step('over, unheard'), songEnded());
    const active = flow.want && expected && v && (s === 1 || s === 3 || s === -1 || s === 5);
    if (!active || late || Math.abs(time - flow.time) > 0.05 || Math.abs(end - flow.end) > 0.05) {
      Object.assign(flow, { time, end, moved: now });
      return;
    }
    // Without Premium and with its ads left out, YouTube can keep a song back for about as long as its ads would have taken. That
    // isn't stuck. Loading it again only starts that wait over, and after a few songs the app gave up: so wait it out.
    const patience = !flow.heard && ads.had.has(expected) ? 45000 : s === 1 || s === 3 ? 12000 : 20000;
    if (now - flow.moved < patience) return;
    flow.moved = now;
    if (eq.ctx && eq.ctx.state !== 'running') eq.ctx.resume().catch(() => {});
    emit('stalled', { videoId: expected, time: ad ? flow.song : p.getCurrentTime?.() || 0, duration: ad ? 0 : p.getDuration?.() || 0, ahead: Math.max(0, +(end - time).toFixed(1)), state: s, ad: ad || undefined, why: why() });
  }

  // ---------- a pause nobody asked for ----------
  // YouTube's page can pause the song itself, and nobody sees that page. Before, the app took that for your own pause and the
  // music just stayed off. Now: if YouTube asks something ("Continue watching?"), the app asks you, and your answer goes back to
  // it. If it says why, the app tells you. A pause without any reason goes on by itself, twice a minute at most.
  let touched = -1e9; // the player window can be opened from the View menu: a click or key there is you
  for (const ev of ['pointerdown', 'keydown']) window.addEventListener(ev, (e) => e.isTrusted && (touched = performance.now()), true);
  const question = () => [...document.querySelectorAll('ytmusic-you-there-renderer')].find((el) => el.getClientRects().length > 0);
  function notMe() {
    const now = performance.now();
    const you = now - touched < 2000 || now - flow.slept < 15000 || now - flow.tick > 5000; // (or the computer going to sleep)
    if (you) flow.want = false;
    flow.held = !flow.want || !expected || ON_PHONE || isAd() || player()?.getVideoData?.()?.video_id !== expected ? 0 : now;
  }
  let asking = null;
  function watchPause() {
    const q = ON_PHONE ? null : question();
    if (q && expected && (q !== asking || flow.held)) {
      flow.want = false; // (from here on it's up to you)
      flow.held = 0;
      emit('asking', { videoId: expected, time: player()?.getCurrentTime?.() || 0, why: why() });
    }
    asking = q || null;
    if (!flow.held) return;
    const now = performance.now();
    const p = player();
    if (!flow.want || !expected || p?.getPlayerState?.() !== 2) return void (flow.held = 0);
    if (now - flow.held < 1500) return; // (also how a song ends, and how the next one starts)
    flow.held = 0;
    const d = p.getDuration?.() || 0;
    if (d && p.getCurrentTime() > d - 1.5) return songEnded();
    flow.again = flow.again.filter((t) => now - t < 60000);
    const said = message();
    const on = !said && flow.again.length < 2;
    emit('paused', { videoId: expected, time: p.getCurrentTime?.() || 0, on, said: said || undefined, why: why() });
    if (!on) return void (flow.want = false);
    flow.again.push(now);
    step('on again');
    p.playVideo();
  }

  // ---------- why did it stop? (for the log file) ----------
  const trail = []; // what the player did lately: seconds ago, what, where in the song
  function step(what) {
    trail.push([Date.now(), what, Math.round(video()?.currentTime || 0)]);
    if (trail.length > 14) trail.shift();
  }
  // The last pieces of song data that came in. An answer can be "fine" and still hold no music: the size tells
  const pieces = [];
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) {
        if (!/^https:\/\/[^/]+\.googlevideo\.com\/videoplayback/.test(e.name)) continue;
        pieces.push([e.responseEnd, e.encodedBodySize || e.transferSize, e.responseStatus]);
        if (pieces.length > 16) pieces.shift();
      }
    }).observe({ type: 'resource', buffered: true });
  } catch {}
  /** The message YouTube's player shows over the song, if any. */
  function message() {
    for (const el of document.querySelectorAll('.ytp-error-content, .ytp-error, ytmusic-player-error-message-renderer, yt-playability-error-supported-renderers')) {
      const t = el.offsetParent !== null || el.getClientRects().length ? (el.innerText || '').replace(/\s+/g, ' ').trim() : '';
      if (t) return t.replace(/\(?playback id:?[^)]*\)?/i, '').slice(0, 200);
    }
    return '';
  }
  function why() {
    const r = {};
    try {
      const v = video();
      const play = player()?.getPlayerResponse?.()?.playabilityStatus;
      Object.assign(r, {
        message: message() || undefined,
        allowed: play?.status, // what YouTube said when the song was asked for
        reason: play?.reason ? String(play.reason).slice(0, 160) : undefined,
        media: v ? { error: v.error ? `${v.error.code} ${String(v.error.message || '').split(/https?:/)[0].slice(0, 120)}` : undefined, ready: v.readyState, network: v.networkState } : 'no video element',
        signedIn: !!cfg('LOGGED_IN'),
        equalizer: !!eq.ctx,
        blockAds: ads.block ? `on, ${ads.cut} left out` : 'off',
        page: Math.round(performance.now() / 1000) + 's old',
        pieces: pieces.map(([at, size, status]) => `-${Math.round((performance.now() - at) / 1000)}s ${Math.round(size / 1024)}KB ${status || '?'}`),
        before: trail.map(([t, w, at]) => `-${Math.round((Date.now() - t) / 1000)}s ${w} @${at}`),
      });
    } catch {}
    return r;
  }
  let said = '';
  let looked = 0;
  function watchMessage() {
    if (performance.now() - looked < 1000) return;
    looked = performance.now();
    const m = message();
    if (m && m !== said) emit('message', { videoId: expected, time: player()?.getCurrentTime?.() || 0, why: why() });
    said = m;
  }

  // ---------- ads ----------
  // YouTube sends the list of a song's ads along with the song. With "Block ads" on, the player gets the song without that list.
  // Everything else in the answer stays as it is.
  const ads = { block: true, cut: 0, had: new Set() }; // had: the songs that came with ads
  const AD_LISTS = ['adPlacements', 'adSlots', 'playerAds', 'adBreakHeartbeatParams'];
  function withoutAds(o) {
    if (!ads.block || !o || typeof o !== 'object') return o;
    try {
      for (const r of [o, o.playerResponse]) {
        if (!r?.videoDetails || !r.playabilityStatus) continue;
        if (r.adPlacements?.length || r.adSlots?.length) ads.had.add(r.videoDetails.videoId);
        for (const k of AD_LISTS) if (k in r) (delete r[k], ads.cut++);
      }
    } catch {}
    return o;
  }
  const parse = JSON.parse;
  JSON.parse = function (...a) {
    return withoutAds(parse.apply(this, a));
  };
  const readJson = Response.prototype.json;
  Response.prototype.json = async function () {
    return withoutAds(await readJson.call(this));
  };

  // ---------- volume ----------
  // Ears hear loudness by ratio, so the slider follows a curve: half way sounds about half as loud, and the low end gets
  // really quiet. It's set on the <video> itself (YouTube's own volume only has whole steps), and only the app sets it: the page
  // puts its own volume (100) back when a song starts, and that was heard as a jump to full. What the page sets is kept for the
  // page to read, and never reaches the speakers.
  const level = { v: null, quiet: false };
  const sound = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume');
  const heard = (el) => sound.get.call(el); // how loud it really is
  const pages = new WeakMap(); // <video> -> what the page thinks it is
  Object.defineProperty(HTMLMediaElement.prototype, 'volume', {
    ...sound,
    get() {
      return pages.get(this) ?? heard(this);
    },
    set(x) {
      if (level.v == null) return sound.set.call(this, x); // (the app hasn't said yet)
      const n = Number(x);
      if (!(n >= 0 && n <= 1)) return sound.set.call(this, x); // (not a volume: the usual error)
      pages.set(this, n);
      setSound(this);
    },
  });
  // every player the page has ever started, also one that isn't on the page (the next song can wait in one of its own)
  const sounding = new Set();
  const start = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    if (![...sounding].some((r) => r.deref() === this)) sounding.add(new WeakRef(this));
    if (level.v != null) setSound(this);
    return start.call(this);
  };
  function setSound(el) {
    const to = Math.max(0, Math.min(1, wanted()));
    if (Math.abs(heard(el) - to) > 0.00002) sound.set.call(el, to);
  }
  // a new song or a new <video> is at the right loudness before it makes a sound
  for (const ev of ['loadstart', 'loadedmetadata', 'play', 'playing']) document.addEventListener(ev, (e) => level.v != null && e.target instanceof HTMLMediaElement && setSound(e.target), true);
  /** Muted or not is the app's say. (Only when it really changes: unmuting makes YouTube jump to its own full volume for a moment.) */
  function keepMute() {
    const p = player();
    if (!p?.isMuted || p.isMuted() === level.quiet) return;
    level.quiet ? p.mute() : p.unMute();
    keepLevel();
  }
  function wanted() {
    let db = 0;
    try {
      const r = player()?.getPlayerResponse?.();
      db = r?.playerConfig?.audioConfig?.loudnessDb ?? r?.streamingData?.adaptiveFormats?.find((f) => f.loudnessDb != null)?.loudnessDb ?? 0;
    } catch {}
    return (level.v / 100) ** 2 * (db > 0 ? Math.pow(10, -db / 20) : 1); // loud masters are turned down, like YouTube does
  }
  function keepLevel() {
    if (level.v == null) return;
    const el = video();
    if (el) setSound(el);
    for (const r of sounding) {
      const x = r.deref();
      if (!x) sounding.delete(r);
      else if (x !== el) setSound(x);
    }
  }
  /** What the listening parts hear, as if the volume were all the way up. */
  function listen(an, into) {
    an.getFloatFrequencyData(into);
    const k = eq.el && heard(eq.el);
    if (k > 0 && k < 0.95) {
      const up = -20 * Math.log10(k);
      for (let i = 0; i < into.length; i++) into[i] += up;
    }
  }

  // ---------- equalizer (Web Audio between the player and your speakers) ----------
  const EQ_FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  const eq = { ctx: null, src: null, el: null, pre: null, bands: [], cfg: { on: false, pre: 0, gains: EQ_FREQS.map(() => 0) }, guard: null };
  const HOLD = 0.12;
  const dbToGain = (db) => Math.pow(10, db / 20);
  function eqBuild() {
    const v = video();
    if (!v) return false;
    if (eq.el === v && eq.ctx) return true;
    try {
      if (!eq.ctx) {
        eq.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
        eq.pre = eq.ctx.createGain();
        eq.bands = EQ_FREQS.map((f, i) => {
          const b = eq.ctx.createBiquadFilter();
          b.type = i === 0 ? 'lowshelf' : i === EQ_FREQS.length - 1 ? 'highshelf' : 'peaking';
          b.frequency.value = f;
          b.Q.value = 1.05;
          b.gain.value = 0;
          return b;
        });
        eq.limiter = eq.ctx.createDynamicsCompressor(); // stops boosted bands from clipping
        eq.limiter.threshold.value = -1.5;
        eq.limiter.knee.value = 0;
        eq.limiter.ratio.value = 20;
        eq.limiter.attack.value = 0.002;
        eq.limiter.release.value = 0.12;
        eq.analyser = eq.ctx.createAnalyser();
        eq.analyser.fftSize = 512;
        let node = eq.pre;
        for (const b of eq.bands) node = (node.connect(b), b);
        node.connect(eq.limiter);
        eq.trim = eq.ctx.createGain();
        eq.trim.gain.value = dbToGain(-0.85); // (the limiter makes everything that much louder by itself)
        eq.limiter.connect(eq.trim);
        eq.trim.connect(eq.analyser);
        // you hear everything 0.12 s after the app does: too short to notice, and enough to show beats right on time
        eq.hold = eq.ctx.createDelay(1);
        eq.hold.delayTime.value = HOLD;
        eq.analyser.connect(eq.hold);
        eq.hold.connect(eq.ctx.destination);
      }
      eq.src = eq.ctx.createMediaElementSource(v);
      eq.src.connect(eq.pre);
      eq.el = v;
      v.addEventListener('play', () => eq.ctx.state !== 'running' && eq.ctx.resume());
      if (!v.paused) eq.ctx.resume();
      eqWatch();
      return true;
    } catch (e) {
      emit('eq', { ok: false, error: String(e && e.message ? e.message : e) });
      return false;
    }
  }
  // Safety net: if audio goes through the EQ but comes out silent, tell the app (it reloads without EQ).
  function eqWatch() {
    clearInterval(eq.guard);
    let silentFor = 0;
    const buf = new Float32Array(512);
    eq.guard = setInterval(() => {
      const v = eq.el;
      if (!v || v.paused || v.muted || !heard(v) || !eq.analyser) return (silentFor = 0);
      eq.analyser.getFloatTimeDomainData(buf);
      // a sound that isn't let through is exactly zero; quiet music never is. Heard anything at all: it works.
      if (buf.some((x) => x !== 0)) return clearInterval(eq.guard);
      silentFor = v.currentTime > 3 ? silentFor + 1 : 0;
      if (silentFor >= 16) {
        clearInterval(eq.guard);
        emit('eq', { ok: false, error: 'silent' });
      }
    }, 500);
  }
  // ---------- listening: energy, beat and voice activity for the lyrics (~25 times a second) ----------
  const af = { on: false, an: null, timer: null, freq: null, time: null, peak: { e: 1e-6, lo: 1e-9, vo: 1e-9, hi: 1e-9 }, prevLo: 0, fluxAvg: 0, lastBeat: 0, voS: 0, eS: 0,
    prevVo: 0, vfAvg: 0, lastOn: 0, steady: 0, beats: [], bpm: 0, eShort: 0, eLong: 0, lastLift: 0 };
  function afStart() {
    if (!eqBuild()) return 'unavailable';
    if (!af.an) {
      af.an = eq.ctx.createAnalyser();
      af.an.fftSize = 2048;
      af.an.smoothingTimeConstant = 0.55;
      eq.pre.connect(af.an); // a tap: listens, changes nothing you hear
      af.freq = new Float32Array(af.an.frequencyBinCount);
      af.time = new Float32Array(af.an.fftSize);
    }
    if (!fine.an) {
      fine.an = eq.ctx.createAnalyser();
      fine.an.fftSize = 1024;
      fine.an.smoothingTimeConstant = 0;
      eq.pre.connect(fine.an);
      fine.f = new Float32Array(fine.an.frequencyBinCount);
    }
    clearInterval(fine.timer);
    fine.timer = setInterval(fineTick, 20);
    clearInterval(af.timer);
    af.timer = setInterval(afTick, 40);
    beatStart();
    return 'ok';
  }
  function afStop() {
    clearInterval(fine.timer);
    clearInterval(af.timer);
    clearInterval(beat.timer);
    af.timer = null;
  }
  function band(lo, hi) {
    const hz = eq.ctx.sampleRate / 2 / af.freq.length;
    let sum = 0;
    for (let i = Math.max(1, Math.floor(lo / hz)); i <= Math.min(af.freq.length - 1, Math.ceil(hi / hz)); i++) sum += Math.pow(10, af.freq[i] / 10);
    return sum;
  }
  // Fine listening for word timing (50 times a second): how strongly a new sound starts in the voice
  // range, and how hissy it is (s, sh, t). Only these two numbers leave the page, never the audio.
  const fine = { an: null, f: null, timer: null, hist: [], out: [] };
  function fineTick() {
    const v = eq.el;
    if (!v || v.paused || !fine.an) return void (fine.hist = []);
    listen(fine.an, fine.f);
    const hz = eq.ctx.sampleRate / fine.an.fftSize;
    const sum = (lo, hi) => {
      let s = 0;
      for (let i = Math.floor(lo / hz); i <= hi / hz && i < fine.f.length; i++) s += Math.pow(10, fine.f[i] / 10);
      return s;
    };
    const B = 22;
    const e = new Float32Array(B);
    for (let b = 0; b < B; b++) {
      const a = Math.floor((220 * Math.pow(5000 / 220, b / B)) / hz);
      const z = Math.max(a + 1, Math.floor((220 * Math.pow(5000 / 220, (b + 1) / B)) / hz));
      let s = 0;
      for (let i = a; i < z; i++) s += Math.pow(10, fine.f[i] / 10);
      e[b] = Math.log10(s / (z - a) + 1e-8);
    }
    fine.hist.push(e);
    if (fine.hist.length > 3) fine.hist.shift();
    if (fine.hist.length < 3) return;
    let up = 0;
    for (let b = 0; b < B; b++) up += Math.max(0, Math.min(1.5, e[b] - fine.hist[0][b]));
    const hiss = Math.log10(sum(4500, 9500) + 1e-9) - Math.log10(sum(250, 3500) + 1e-9);
    fine.out.push([+v.currentTime.toFixed(3), +(up / B).toFixed(4), +hiss.toFixed(2)]);
  }
  /*EARS: makeEars() from ears.js goes here*/
  const beat = { deep: null, D: null, P: null, hear: null, timer: null };
  function beatStart() {
    if (!beat.deep) {
      beat.deep = eq.ctx.createAnalyser();
      beat.deep.fftSize = 2048;
      beat.deep.smoothingTimeConstant = 0;
      eq.pre.connect(beat.deep);
      beat.D = new Float32Array(1024);
      beat.P = new Float32Array(512);
      beat.hear = makeEars(eq.ctx.sampleRate, 512, 1024);
    }
    clearInterval(beat.timer);
    beat.timer = setInterval(() => {
      const v = eq.el;
      if (!v || v.paused) return;
      listen(fine.an, beat.P);
      listen(beat.deep, beat.D);
      const now = performance.now();
      const hits = beat.hear(beat.P, beat.D, now);
      // hearing one takes ~13 ms: "at" is when it really happened
      if (hits.length) emit('af', { hits: hits.map((h) => ({ k: h.k, s: h.s })), at: Date.now() - Math.round(now - hits[0].t) - 13, lat: latency(), p: tone() });
    }, 10);
  }
  /** The clearest note right now, 0..1 from low to high (0 = nothing clear). */
  function tone() {
    const hz = eq.ctx.sampleRate / af.an.fftSize;
    const a = Math.ceil(150 / hz);
    const z = Math.floor(2400 / hz);
    let best = a;
    let sum = 0;
    for (let i = a; i < z; i++) {
      sum += af.freq[i];
      if (af.freq[i] - i * 0.03 > af.freq[best] - best * 0.03) best = i;
    }
    if (!(af.freq[best] > sum / (z - a) + 9)) return 0;
    return +(Math.log2((best * hz) / 150) / 4).toFixed(3);
  }
  // how long until what we just analysed comes out of the speakers (Bluetooth headphones can be 0.2 s+)
  const latency = () => +(HOLD + Math.max(0, Math.min(0.5, (eq.ctx.baseLatency || 0) + (eq.ctx.outputLatency || 0)))).toFixed(3);
  function afTick() {
    const v = eq.el;
    if (!v || v.paused || !af.an) return;
    listen(af.an, af.freq);
    af.an.getFloatTimeDomainData(af.time);
    let rms = 0;
    for (let i = 0; i < af.time.length; i++) rms += af.time[i] * af.time[i];
    rms = Math.sqrt(rms / af.time.length) / Math.max(1e-4, heard(v));
    const lo = band(35, 160);
    const vo = band(280, 3400);
    const hi = band(4500, 12000);
    // auto-gain: everything 0..1 relative to what this song has done recently
    const P = af.peak;
    P.e = Math.max(rms, P.e * 0.997);
    P.lo = Math.max(lo, P.lo * 0.997);
    P.vo = Math.max(vo, P.vo * 0.997);
    P.hi = Math.max(hi, P.hi * 0.997);
    const e = Math.min(1, rms / P.e);
    const loN = lo / P.lo;
    // beat: a jump in the low end well above its recent average
    const flux = Math.max(0, loN - af.prevLo);
    af.prevLo = loN;
    af.fluxAvg = af.fluxAvg * 0.92 + flux * 0.08;
    const now = performance.now();
    let b = 0;
    if (flux > af.fluxAvg * 2.2 + 0.04 && now - af.lastBeat > 170 && e > 0.2) {
      b = 1;
      af.lastBeat = now;
    }
    // voice: mid band strong relative to the rest (crude, but follows singing well in most mixes)
    const ratio = vo / (lo + vo + hi + 1e-12);
    const voRaw = Math.min(1, (vo / P.vo) * Math.min(1, ratio * 1.6));
    af.voS = af.voS * 0.6 + voRaw * 0.4;
    af.eS = af.eS * 0.7 + e * 0.3;
    // syllables: a sudden rise in the voice band = a new sung syllable / word
    const vflux = Math.max(0, voRaw - af.prevVo);
    af.prevVo = voRaw;
    af.vfAvg = af.vfAvg * 0.9 + vflux * 0.1;
    let o = 0;
    if (vflux > af.vfAvg * 2.4 + 0.05 && voRaw > 0.22 && now - af.lastOn > 110) {
      o = 1;
      af.lastOn = now;
    }
    // held note: the voice stays strong and steady (no new syllable)
    af.steady = voRaw > 0.32 && vflux < 0.06 ? af.steady + 1 : 0;
    const sus = af.steady >= 4 ? 1 : 0; // ~160 ms of steady voice
    // tempo: median gap between recent beats
    if (b) {
      af.beats.push(now);
      while (af.beats.length && now - af.beats[0] > 8000) af.beats.shift();
      if (af.beats.length >= 6) {
        const gaps = af.beats.slice(1).map((x, i) => x - af.beats[i]).filter((g) => g > 250 && g < 1500).sort((a, c) => a - c);
        if (gaps.length >= 4) af.bpm = Math.round(60000 / gaps[gaps.length >> 1]);
      }
    }
    // big moments: energy jumps well above the recent level (a drop, the chorus hitting)
    af.eShort = af.eShort * 0.8 + e * 0.2;
    af.eLong = af.eLong * 0.985 + e * 0.015;
    let lift = 0;
    if (af.eShort > 0.62 && af.eShort > af.eLong * 1.55 && now - af.lastLift > 6000) {
      lift = 1;
      af.lastLift = now;
    }
    emit('af', { e: +af.eS.toFixed(3), v: +af.voS.toFixed(3), b, o, s: sus, bpm: af.bpm, lift, q: fine.out.splice(0), lv: beat.hear ? beat.hear.spec() : null, p: tone(), lat: latency(), t: +v.currentTime.toFixed(3), at: Date.now() });
  }

  function eqApply(cfg) {
    eq.cfg = { ...eq.cfg, ...(cfg || {}) };
    if (!eq.cfg.on && !eq.ctx) return 'off'; // never touch audio until the EQ is first switched on
    if (!eqBuild()) return 'unavailable';
    const t = eq.ctx.currentTime;
    const on = !!eq.cfg.on;
    eq.bands.forEach((b, i) => b.gain.setTargetAtTime(on ? Number(eq.cfg.gains[i]) || 0 : 0, t, 0.06)); // glide, no clicks
    eq.pre.gain.setTargetAtTime(on ? dbToGain(Number(eq.cfg.pre) || 0) : 1, t, 0.06);
    return 'ok';
  }

  const cmd = {
    eq(cfg) {
      return eqApply(cfg);
    },
    listen(on) {
      af.on = !!on;
      return on ? afStart() : (afStop(), 'off');
    },
    load(videoId, m, startAt = 0) {
      const p = player();
      if (!p) throw new Error('player not ready');
      expected = videoId;
      flow.want = true;
      flow.held = flow.over = 0;
      flow.song = startAt || 0;
      flow.heard = false;
      flow.asked = performance.now();
      flow.moved = performance.now();
      meta = m || null;
      try {
        keepMute();
      } catch {}
      p.loadVideoById({ videoId, startSeconds: startAt || 0 });
      saveData();
      setTimeout(saveData, 1500); // again once the song's formats are known
      setMediaSession();
      return true;
    },
    /** The next song, got ready by YouTube's own player, the way its own page does it. Nothing is kept: it's the same as a song that starts. */
    preload(videoId) {
      const p = player();
      if (!videoId || videoId === expected || !p?.preloadVideoByPlayerVars) return false;
      p.preloadVideoByPlayerVars({ video_id: videoId, start: 0 });
      step('next one got ready');
      return true;
    },
    cue(videoId, m, startAt = 0) {
      const p = player();
      if (!p) throw new Error('player not ready');
      expected = videoId;
      flow.want = false;
      meta = m || null;
      p.cueVideoById({ videoId, startSeconds: startAt || 0 });
      saveData();
      setMediaSession();
      return true;
    },
    play() {
      flow.want = true;
      flow.held = 0;
      flow.moved = performance.now();
      // YouTube is still waiting for an answer: you pressed play, so that's a yes
      question()?.querySelector('button, tp-yt-paper-button')?.click();
      player()?.playVideo();
    },
    pause() {
      flow.want = false;
      flow.held = 0;
      player()?.pauseVideo();
    },
    stop() {
      flow.want = false;
      expected = null;
      player()?.stopVideo?.();
    },
    seek(t) {
      player()?.seekTo(Math.max(0, t), true);
    },
    volume(v) {
      level.v = Math.max(0, Math.min(100, Number(v) || 0));
      keepLevel();
    },
    mute(on) {
      level.quiet = !!on;
      keepMute();
    },
    dataSaver(on) {
      saver = !!on;
      saveData();
      return saver;
    },
    /** From the next song on. */
    blockAds(on) {
      ads.block = !!on;
      return ads.block;
    },
    setLanguage(lang) {
      hl = lang || '';
    },
    status() {
      return snapshot();
    },
    loggedIn() {
      return !!cfg('LOGGED_IN');
    },
  };

  window.__tm = {
    version: 19,
    accounts,
    api,
    timedLyrics,
    cmd: (name, ...args) => {
      const f = cmd[name];
      if (!f) throw new Error('unknown command ' + name);
      return f(...args);
    },
  };
  hook();
  return 'ok';
})();
