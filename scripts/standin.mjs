// For the checks: a stand-in for YouTube's player (YouTube doesn't play songs on a test machine without signing in), and the way into the app's windows.
const W = (ms) => new Promise((r) => setTimeout(r, ms));
/** Put on YouTube's page before its own code runs: a made-up sound takes the place of every song. */
export const FAKE = `(() => {
  if (window.top !== window) return;
  const put = () => {
    if (!document.body) return setTimeout(put, 5);
    const wav = (secs) => { const r = 8000, n = r * secs, b = new DataView(new ArrayBuffer(44 + n)); const w = (o, t) => [...t].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0))); w(0, 'RIFF'); b.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, r, true); b.setUint32(28, r, true); b.setUint16(32, 1, true); b.setUint16(34, 8, true); w(36, 'data'); b.setUint32(40, n, true); for (let i = 0; i < n; i++) b.setUint8(44 + i, 128 + Math.round(20 * Math.sin(i * 0.3))); return new Blob([b.buffer], { type: 'audio/wav' }); };
    const url = URL.createObjectURL(wav(90));
    const p = document.createElement('div');
    p.id = 'movie_player';
    p.style.cssText = 'position:fixed;left:-900px;width:10px;height:10px';
    const v = document.createElement('video');
    p.append(v);
    document.body.prepend(p);
    const F = (window.__fake = { lag: 0, hold: false, loads: [], ready: [], id: null, st: -1, ads: false });
    const on = { onStateChange: [], onError: [] };
    const to = (s) => { if (F.st !== s) { F.st = s; on.onStateChange.forEach((f) => f(s)); } };
    v.addEventListener('playing', () => to(1));
    v.addEventListener('pause', () => v.ended || F.hold || F.busy || to(2));
    v.addEventListener('waiting', () => to(3));
    v.addEventListener('ended', () => to(0));
    let turn = 0;
    Object.assign(p, {
      loadVideoById({ videoId, startSeconds }) {
        const my = ++turn;
        F.loads.push([Date.now(), videoId, startSeconds]);
        F.busy = true;
        v.pause();
        F.id = videoId;
        F.hold = false;
        // (the answer goes through the page's own reader, as with a real song)
        JSON.parse(JSON.stringify({ videoDetails: { videoId }, playabilityStatus: { status: 'OK' }, ...(F.ads ? { adPlacements: [{}], adSlots: [{}] } : {}) }));
        to(-1);
        setTimeout(() => {
          if (my !== turn) return;
          v.src = url;
          v.currentTime = startSeconds || 0;
          to(3);
          // (kept back, it starts slowly: the app gets to look while it's only just begun)
          setTimeout(() => my === turn && ((F.busy = false), F.lag && ((v.playbackRate = 0.0625), setTimeout(() => (v.playbackRate = 1), 700)), v.play()), F.lag * 1000);
        }, 150);
      },
      preloadVideoByPlayerVars({ video_id }) { F.ready.push([Date.now(), video_id, +v.currentTime.toFixed(1)]); },
      cueVideoById({ videoId, startSeconds }) { turn++; F.id = videoId; v.src = url; v.currentTime = startSeconds || 0; to(5); },
      playVideo() { F.busy || v.play(); },
      pauseVideo() { v.pause(); },
      stopVideo() { turn++; v.pause(); to(5); },
      seekTo(t) { v.currentTime = t; },
      getPlayerState: () => F.st,
      getVideoData: () => ({ video_id: F.id }),
      getCurrentTime: () => v.currentTime,
      getDuration: () => v.duration || 0,
      getVolume: () => 100,
      isMuted: () => v.muted,
      mute() { v.muted = true; },
      unMute() { v.muted = false; },
      getPlayerResponse: () => ({ playabilityStatus: { status: 'OK' } }),
      setPlaybackQualityRange() {},
      addEventListener(k, f) { on[k] ? on[k].push(f) : 0; },
    });
    /** No more music comes in, and the player says nothing about it. */
    F.dry = () => { F.hold = true; v.pause(); to(3); };
  };
  put();
})()`;
/** A window of the running app (started with --remote-debugging-port=9333): f(code) runs there, f.cmd(...) is the debugger itself. */
export async function page(match) {
  for (let i = 0; i < 60; i++) {
    const l = await fetch('http://127.0.0.1:9333/json').then((r) => r.json()).catch(() => []);
    const t = l.find((x) => x.type === 'page' && match(x.url));
    if (t) {
      const ws = new WebSocket(t.webSocketDebuggerUrl);
      await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
      let id = 0;
      const wait = new Map();
      let ev = null;
      ws.onmessage = (m) => ((m = JSON.parse(m.data)), m.method ? ev?.event?.(m) : wait.get(m.id)?.(m.result ?? m.error), wait.delete(m.id));
      const cmd = (method, params = {}) => Promise.race([new Promise((r) => (wait.set(++id, r), ws.send(JSON.stringify({ id, method, params })))), W(20000)]);
      ev = async (expression) => {
        const x = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        return x?.exceptionDetails ? 'ERR ' + (x.exceptionDetails.exception?.description || '').slice(0, 300) : x?.result?.value;
      };
      ev.cmd = cmd;
      return ev;
    }
    await W(1000);
  }
  throw new Error('no window');
}
/** The same page as if someone were signed in, with an example library (src/lib/mock.js) in place of theirs. Nothing of it goes to YouTube. */
export const SIGNED_IN = `(() => {
  if (window.top !== window) return;
  window.__heard = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume').get;
  const open = {};
  let n = 0;
  window.__answer = (id, json) => (open[id]?.(JSON.parse(json)), delete open[id]);
  let tm;
  Object.defineProperty(window, '__tm', {
    configurable: true,
    get: () => tm,
    set(v) {
      v.api = (e, b) => new Promise((r) => ((open[++n] = r), window.__toTest(JSON.stringify([n, e, b]))));
      const cmd = v.cmd;
      v.cmd = (k, ...a) => (k === 'loggedIn' ? true : cmd(k, ...a));
      v.accounts = async () => [{ u: 0, p: null, key: 'a|', name: 'Tomo', handle: '@tomo', main: true, signin: '/signin?x' }];
      v.timedLyrics = async () => null;
      tm = v;
    },
  });
})()`;
/** Turns YouTube's page into the stand-in, signed in. asked: everything the app asked YouTube Music for. */
export async function signedIn(yt, answer) {
  const asked = [];
  yt.event = async (m) => {
    if (m.method !== 'Runtime.bindingCalled' || m.params.name !== '__toTest') return;
    const [id, e, b] = JSON.parse(m.params.payload);
    asked.push([e, b]);
    const j = await answer(e, b).catch(() => ({}));
    yt(`window.__answer(${id}, ${JSON.stringify(JSON.stringify(j ?? {}))})`);
  };
  await yt.cmd('Runtime.enable');
  await yt.cmd('Runtime.addBinding', { name: '__toTest' });
  await yt.cmd('Page.enable');
  await yt.cmd('Page.addScriptToEvaluateOnNewDocument', { source: FAKE });
  await yt.cmd('Page.addScriptToEvaluateOnNewDocument', { source: SIGNED_IN });
  return asked;
}
