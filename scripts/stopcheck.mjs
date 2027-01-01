// Everything that can stop a song by itself, done on purpose in the real app: does the music come back?
// YouTube doesn't play songs on a test machine without signing in, so a stand-in player with a made-up sound takes the place of
// YouTube's own on its page. Everything of the app itself is real, and so is YouTube's "Continue watching?" window.
//   npx vite build && node scripts/stopcheck.mjs <out> [folder of the app, to try another version]
import { spawn } from 'child_process';
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const out = path.resolve(process.argv[2] || 'stops');
const dir = path.resolve(process.argv[3] || '.');
fs.mkdirSync(out, { recursive: true });
const ud = path.join(out, '..', 'stopcheck-data-' + path.basename(out));
const bin = createRequire(import.meta.url)('electron');
const t0 = Date.now();
const log = [];
const say = (...a) => {
  const l = `${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s ${a.join(' ')}`;
  console.log(l);
  log.push(l);
  fs.writeFileSync(path.join(out, 'log.txt'), log.join('\n') + '\n');
};

const FAKE = `(() => {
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
    const F = (window.__fake = { lag: 0, hold: false, loads: [], id: null, st: -1, ads: false });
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
          setTimeout(() => my === turn && ((F.busy = false), v.play()), F.lag * 1000);
        }, 150);
      },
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
const fails = [];
const ok = (n, v, i = '') => (say(v ? 'ok  ' : 'FAIL', n, i), v || fails.push(n));
let text = '';
const app = spawn(bin, [dir, '--remote-debugging-port=9333', '--user-data-dir=' + ud, '--mute-audio'], { env: { ...process.env, TM_DEBUG: '1', TM_NO_AUTORESTART: '1', TM_NO_UPDATES: '1' } });
app.stdout.on('data', (d) => (text += d));
app.stderr.on('data', (d) => (text += d));
async function page(match) {
  for (let i = 0; i < 60; i++) {
    const l = await fetch('http://127.0.0.1:9333/json').then((r) => r.json()).catch(() => []);
    const t = l.find((x) => x.type === 'page' && match(x.url));
    if (t) {
      const ws = new WebSocket(t.webSocketDebuggerUrl);
      await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
      let id = 0;
      const wait = new Map();
      ws.onmessage = (m) => ((m = JSON.parse(m.data)), wait.get(m.id)?.(m.result ?? m.error), wait.delete(m.id));
      const cmd = (method, params = {}) => Promise.race([new Promise((r) => (wait.set(++id, r), ws.send(JSON.stringify({ id, method, params })))), W(20000)]);
      const ev = async (expression) => {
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
try {
  const main = await page((u) => u.endsWith('index.html'));
  const yt = await page((u) => u.startsWith('https://music.youtube.com'));
  const there = async () => {
    for (let i = 0; i < 60 && (await yt('!!(window.__tm && window.__fake)')) !== true; i++) await W(500);
    await yt('window.__tm.api = async () => ({}); 1');
  };
  await yt.cmd('Page.enable');
  await yt.cmd('Page.addScriptToEvaluateOnNewDocument', { source: FAKE });
  await main('tm.reloadPlayer(); 1');
  await W(4000);
  await there();
  const tracks = Array.from({ length: 30 }, (_, i) => ({ videoId: 'checksong' + String(i).padStart(2, '0'), title: 'Song ' + (i + 1), artists: [{ name: 'Check' }], durationSec: 90, _uid: i + 1, available: true }));
  await main(`localStorage.setItem('tm.player.session', ${JSON.stringify(JSON.stringify({ current: tracks[0], from: 'context', context: { type: 'mix', id: 'check', title: 'Check' }, contextTracks: tracks, order: tracks.map((_, i) => i), pos: 0, userQueue: [], time: 0 }))}); localStorage.removeItem('tm.player.place'); sessionStorage.setItem('tm.files', '1'); 1`);
  await main.cmd('Page.reload');
  await W(4000);
  const press = () => main(`document.querySelector('.pb-play').click(); 1`);
  const now = async () => JSON.parse(await yt(`JSON.stringify((() => { const p = document.querySelector('#movie_player'); return { id: p?.getVideoData?.()?.video_id, st: p?.getPlayerState?.(), t: p?.getCurrentTime?.() || 0, d: p?.getDuration?.() || 0 }; })())`));
  const ui = () => main(`document.querySelector('.pb-play').title + ' | ' + [...document.querySelectorAll('.toast')].map((x) => x.innerText.replace(/\\s+/g, ' ')).join(' / ')`);
  /** Is the music going on? (within so many seconds) */
  const plays = async (secs) => {
    for (let i = 0; i < secs; i++) {
      const a = await now();
      await W(1000);
      const b = await now();
      if (b.st === 1 && b.id === a.id && b.t > a.t + 0.3) return i + 1;
    }
    return 0;
  };
  /** Playing again before the next try, whatever came of the last one. */
  const steady = async () => {
    await yt(`document.querySelectorAll('ytmusic-you-there-renderer').forEach((q) => q.remove()); document.querySelector('#movie_player').classList.remove('ad-showing'); __fake.lag = 0; __fake.ads = false; 1`);
    for (let i = 0; i < 4 && !(await plays(4)); i++) await main(i ? `document.querySelector('[title="Next"]').click(); 1` : `document.querySelector('.pb-play').title === 'Play' && document.querySelector('.pb-play').click(); 1`);
  };
  const info = async () => JSON.stringify(await now()) + ' ' + (await ui());
  await press();
  ok('a song plays', await plays(40), await info());

  // YouTube's own window, with its own button, put over its page the way it does it itself
  say('YouTube opens its own window:', await yt(`(() => { const say = (t) => ({ runs: [{ text: t }] }); const q = document.createElement('ytmusic-you-there-renderer'); q.data = { configData: { youThereData: { promptDelaySec: 1, lactThresholdMs: 1, userPromptText: say('Still watching?'), userPromptAfterPauseText: say('Video paused. Continue watching?'), actionButton: { buttonRenderer: { style: 'STYLE_BLUE_TEXT', text: say('Yes'), isDisabled: false } } } } }; q.style.cssText = 'display:block;position:fixed;z-index:9999;top:50px;left:50px;background:#333'; document.body.append(q); const real = !!q.querySelector('button, tp-yt-paper-button'); if (!real) { q.textContent = 'Video paused. Continue watching? '; q.append(Object.assign(document.createElement('button'), { textContent: 'Yes' })); } q.addEventListener('click', () => ((window.__yes = (window.__yes || 0) + 1), q.remove())); document.querySelector('#movie_player').pauseVideo(); return real ? 'theirs' : 'a copy of it (theirs had no button yet)'; })()`));
  const asks = () => yt(`(() => { const q = [...document.querySelectorAll('ytmusic-you-there-renderer')].find((e) => e.getClientRects().length); return q ? q.innerText.replace(/\\s+/g, ' ') + ' | buttons: ' + [...q.querySelectorAll('button, tp-yt-paper-button')].map((b) => b.tagName + ' ' + b.innerText.trim()).join(', ') : ''; })()`);
  await W(1000);
  say('their window says:', await asks());
  await W(6000);
  ok('YouTube asks "Continue watching?": the app asks you and waits', (await now()).st === 2 && /Still listening/.test(await ui()) && !!(await asks()), await info());
  const shot = await main.cmd('Page.captureScreenshot', { format: 'png' });
  if (shot?.data) fs.writeFileSync(path.join(out, 'asking.png'), Buffer.from(shot.data, 'base64'));
  await main(`(document.querySelector('.toast.notice button') || document.querySelector('.pb-play')).click(); 1`);
  ok('Keep playing: YouTube gets the answer and the song goes on', (await plays(10)) && !(await asks()) && (await yt('window.__yes')) === 1, (await info()) + ' ' + (await asks()));


  await steady();
  await yt(`document.querySelector('#movie_player').pauseVideo()`);
  let n = (await W(2500), await plays(8));
  ok("YouTube's page pauses the song: it goes on", n, await info());
  await yt(`document.querySelector('video').pause()`);
  n = (await W(2500), await plays(8));
  ok('the same once more, another way', n, await info());
  await yt(`document.querySelector('#movie_player').pauseVideo()`);
  await W(6000);
  ok('a third time within a minute: it stays off, and the app says so', (await now()).st === 2 && /YouTube paused/.test(await ui()), await info());
  await press();
  ok('Play brings it back', await plays(10), await info());

  await W(2000);
  await press();
  await W(7000);
  ok('your own pause stays a pause', (await now()).st === 2 && /^Play/.test(await ui()), await info());
  await press();
  ok('and play goes on', await plays(10), await info());
  for (let i = 0; i < 5; i++) (await press(), await W(180));
  await W(5000);
  ok('play and pause pressed fast: ends the way you left it (off)', (await now()).st === 2 && /^Play/.test(await ui()), await info());
  await press();
  await plays(10);

  await steady();
  let was = (await now()).id;
  await yt(`document.querySelector('#movie_player').classList.add('ad-showing'); window.__tm.cmd('seek', document.querySelector('#movie_player').getDuration() - 4)`);
  await W(16000);
  await yt(`document.querySelector('#movie_player').classList.remove('ad-showing')`);
  ok('the song ends while an ad is still marked: the next one starts', (await plays(25)) && (await now()).id !== was, was + ' -> ' + (await info()));

  // an ad that never goes on
  await steady();
  await W(1500);
  let n0 = await yt('__fake.loads.length');
  await yt(`document.querySelector('#movie_player').classList.add('ad-showing'); __fake.dry(); 1`);
  await W(17000);
  ok('an ad that hangs is noticed, and the song is loaded again', (await yt('__fake.loads.length')) > n0);
  await yt(`document.querySelector('#movie_player').classList.remove('ad-showing')`);
  ok('and the music comes back', await plays(20), await info());

  // the music dries up in the middle of a song
  await steady();
  await W(3000);
  await yt('__fake.dry(); 1');
  await W(11000);
  ok('no more music comes in: loaded again after 12 seconds, same place', await plays(12), await info());

  // without Premium, ads left out: every song is kept back for 30 seconds
  await steady();
  await W(2000);
  n0 = await yt('__fake.loads.length');
  await yt('__fake.lag = 30; __fake.ads = true; 1');
  await main(`document.querySelector('[title="Next"]').click(); 1`);
  was = await (await W(1500), now());
  const first = await plays(50);
  ok('a song that YouTube keeps back for 30 seconds is waited for, once', first && (await now()).id === was.id && (await yt('__fake.loads.length')) === n0 + 1, `${first}s, loaded ${(await yt('__fake.loads.length')) - n0} times, ${was.id} -> ${await info()}`);
  await yt('__fake.lag = 0; __fake.ads = false; 1');
  await main(`document.querySelector('[title="Next"]').click(); 1`);
  await plays(20);

  // the hidden player starts over twice within a minute
  await steady();
  await main('tm.reloadPlayer(); 1');
  await W(5000);
  await there();
  await plays(25);
  await main('tm.reloadPlayer(); 1');
  await W(5000);
  await there();
  ok('the player starts over twice within a minute: the song goes on', await plays(75), await info());
} catch (e) {
  ok('test finished', false, e.stack);
}
say(fails.length ? 'FAILED: ' + fails.join('; ') : 'ALL GOOD');
try {
  fs.copyFileSync(path.join(ud, 'trouble.log'), path.join(out, 'trouble.txt'));
} catch {}
fs.writeFileSync(path.join(out, 'app.txt'), text.slice(-20000));
app.kill();
await W(1500);
process.exit(0);
