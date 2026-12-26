// In the app's own screens, before anything else: window.tm, the same functions the computer version has.
(() => {
  const port = window.__tmPort;
  if (!port || window.tm) return;
  let n = 0;
  const waiting = new Map();
  const subs = {};
  const parse = (s) => {
    try {
      return JSON.parse(s);
    } catch {
      return null;
    }
  };
  const fire = (ch, data) => (subs[ch] || []).slice().forEach((f) => f(data));
  port.onmessage = (e) => {
    const m = String(e.data);
    const cut = m.indexOf('|', 2);
    const key = m.slice(2, cut);
    if (m[0] === 'e') return fire(key, parse(m.slice(cut + 1)));
    const w = waiting.get(+key);
    waiting.delete(+key);
    const v = parse(m.slice(cut + 2));
    m[cut + 1] === '1' ? w?.[0](v) : w?.[1](new Error(v));
  };
  const ask = (name, ...a) =>
    new Promise((ok, no) => {
      waiting.set(++n, [ok, no]);
      port.postMessage(n + '|' + name + '|' + JSON.stringify(a));
    });
  const tell = (name, ...a) => port.postMessage('0|' + name + '|' + JSON.stringify(a));
  const page = (f, ...a) => ask('page', f, a);
  const on = (ch) => (f) => {
    (subs[ch] ||= []).push(f);
    return () => (subs[ch] = subs[ch].filter((x) => x !== f));
  };
  const nothing = () => () => {};

  // channels you only work on aren't your accounts (the same rule as on a computer)
  const worksOn = (a) => !a.main && !!a.role && !/OWNER/i.test(a.role) && /(EDITOR|MANAGER|VIEWER|MODERATOR|ANALYST)/i.test(a.role);
  // who wants to hear the music (the lyrics and the beat move to it)
  const ears = new Set();
  const listen = () => page('cmd', 'listen', ears.size > 0).catch(() => {});
  on('ytm:event')((e) => e?.type === 'ready' && ears.size && setTimeout(listen, 800));

  let last = null; // what the notification shows: only sent when something in it changed
  const RESUME = 'tm.resume';

  window.tm = {
    phone: true,
    haptic: () => tell('haptic'),
    edge: (top, bottom) => tell('edge', top ?? null, bottom ?? null),
    reachable: () => ask('online'),
    api: async (endpoint, body, acct) => {
      if (typeof endpoint !== 'string' || !/^[a-z_/]+(\?[\w=&%.-]*)?$/i.test(endpoint)) throw new Error('bad endpoint');
      const who = acct && Number.isInteger(acct.u) ? { u: acct.u, p: /^\d+$/.test(acct.p || '') ? acct.p : null } : null;
      return page('api', endpoint, body || {}, who);
    },
    accounts: async () => {
      const l = await page('accounts');
      return Array.isArray(l) ? l.filter((a) => !worksOn(a)) : l;
    },
    switchAccount: (link) => ask('switch', link),
    onAccountsChanged: on('accounts:changed'),
    cmd: (name, ...a) => page('cmd', name, ...a),
    timedLyrics: (id) => (/^MPLY[\w-]+$/.test(String(id || '')) ? page('timedLyrics', id) : Promise.resolve(null)),
    authState: () => ask('auth'),
    onAuth: on('ytm:auth'),
    login: (o) => ask('login', !!o?.add, o?.back || null),
    logout: () => ask('logout'),
    reloadPlayer: () => ask('reload'),
    showPlayerWindow: () => ask('showPage'),
    onYtmEvent: on('ytm:event'),
    audioWant: (who, want) => {
      want ? ears.add(who) : ears.delete(who);
      listen();
    },
    onAudioFeatures: on('audio:features'),
    sendLocalAF: () => {},
    refreshApp: async () => {
      const s = last;
      if (s?.track) {
        const now = Date.now();
        localStorage.setItem(RESUME, JSON.stringify({ videoId: s.track.videoId, time: (s.time || 0) + (s.playing && !s.buffering ? Math.max(0, now - s.at) / 1000 : 0), playing: s.playing, asked: now }));
      }
      fire('app:refreshing');
      setTimeout(() => tell('refresh'), 250);
    },
    onRefreshing: on('app:refreshing'),
    takeResume: async () => {
      const r = parse(localStorage.getItem(RESUME) || 'null');
      localStorage.removeItem(RESUME);
      return r && Date.now() - r.asked < 120000 ? r : null;
    },
    sendPlayerState: (s) => {
      const t = s.track;
      last = { track: t && { videoId: t.videoId, title: t.title, artist: (t.artists || []).map((a) => a.name).join(', '), album: t.album?.name || '', thumb: t.thumb || '' }, playing: s.playing, buffering: s.buffering, time: s.time, at: s.at, duration: s.duration, liked: s.liked, ad: s.ad };
      tell('state', last);
    },
    onPlayerState: nothing,
    onMiniCmd: on('mini:cmd'),
    miniPrefs: async () => null,
    onMiniPrefs: nothing,
    toggleMini: async () => {},
    localList: () => ask('localList'),
    localScan: () => ask('localList'),
    localAdd: () => ask('localAdd'),
    localRemove: () => ask('localList'),
    onLocalProgress: nothing,
    saveLog: () => ask('log'),
    info: () => ask('info'),
    openExternal: (url) => ask('open', url),
    checkUpdate: () => ask('updateCheck'),
    restartToUpdate: () => ask('updateInstall'),
    onUpdate: on('update:state'),
  };
  try {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t) => ask('copy', String(t)) }, configurable: true });
  } catch {}
  addEventListener('error', (e) => tell('trouble', 'screen', `${e.message} ${String(e.filename || '').split('/').pop()}:${e.lineno}`));
  addEventListener('unhandledrejection', (e) => tell('trouble', 'screen promise', String(e.reason?.stack || e.reason).slice(0, 500)));
  tell('hello');
})();
