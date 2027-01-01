// Everything that can stop a song by itself, done on purpose to a real song in the real app: does the music come back?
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
    for (let i = 0; i < 40 && (await yt('!!(window.__tm && document.querySelector("#movie_player")?.getPlayerState)')) !== true; i++) await W(1000);
  };
  await there();
  const songs = JSON.parse(await yt(`(async () => {
    const j = await window.__tm.api('next', { videoId: 'kJQP7kiw5Fk', playlistId: 'RDAMVMkJQP7kiw5Fk', isAudioOnly: true });
    const out = []; const walk = (o) => { if (!o || typeof o !== 'object') return; const r = o.playlistPanelVideoRenderer; if (r?.videoId && !out.some((x) => x.videoId === r.videoId)) out.push({ videoId: r.videoId, title: r.title?.runs?.[0]?.text || r.videoId, artists: [], durationSec: (r.lengthText?.runs?.[0]?.text || '').split(':').reduce((a, b) => a * 60 + +b, 0) }); for (const k in o) walk(o[k]); };
    walk(j); return JSON.stringify(out);
  })()`));
  say(songs.length, 'songs');
  const tracks = songs.slice(0, 30).map((t, i) => ({ ...t, _uid: i + 1, available: true }));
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
  const info = async () => JSON.stringify(await now()) + ' ' + (await ui());
  await press();
  ok('a song plays', await plays(40), await info());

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

  await W(61000); // (the count of pauses starts over)
  await yt(`(() => { const q = document.createElement('ytmusic-you-there-renderer'); q.id = 'check-q'; q.style.cssText = 'display:block;position:fixed;z-index:9999;top:50px;left:50px;background:#333;color:#fff'; q.innerHTML = 'Video paused. Continue watching?'; const b = document.createElement('button'); b.textContent = 'Yes'; b.onclick = () => (window.__yes = (window.__yes || 0) + 1, q.remove()); q.append(b); document.body.append(q); document.querySelector('#movie_player').pauseVideo(); return 1; })()`);
  await W(6000);
  ok('YouTube asks "Continue watching?": the app asks you and waits', (await now()).st === 2 && /Still listening/.test(await ui()) && !(await yt('window.__yes || 0')), await info());
  const shot = await main.cmd('Page.captureScreenshot', { format: 'png' });
  if (shot?.data) fs.writeFileSync(path.join(out, 'asking.png'), Buffer.from(shot.data, 'base64'));
  await main(`(document.querySelector('.toast.notice button') || document.querySelector('.pb-play')).click(); 1`);
  ok('Keep playing: YouTube gets the answer and the song goes on', (await plays(10)) && (await yt('window.__yes')) === 1, await info());
  await yt(`document.querySelector('#check-q')?.remove()`);

  let was = (await now()).id;
  await yt(`document.querySelector('#movie_player').classList.add('ad-showing'); window.__tm.cmd('seek', document.querySelector('#movie_player').getDuration() - 4)`);
  await W(16000);
  await yt(`document.querySelector('#movie_player').classList.remove('ad-showing')`);
  ok('the song ends while an ad is still marked: the next one starts', (await plays(25)) && (await now()).id !== was, was + ' -> ' + (await info()));

  // an ad that never loads: marked as an ad, and no more data comes in
  await plays(20);
  await W(3000);
  await yt.cmd('Network.enable');
  await yt(`document.querySelector('#movie_player').classList.add('ad-showing'); 1`);
  await yt.cmd('Network.setBlockedURLs', { urls: ['*googlevideo.com*'] });
  was = await now();
  await yt(`document.querySelector('video').currentTime = ${Math.round(was.d * 0.7)}; 1`);
  await W(23000);
  const tried = fs.existsSync(path.join(ud, 'trouble.log')) ? (fs.readFileSync(path.join(ud, 'trouble.log'), 'utf8').match(/ad stuck/g) || []).length : 0;
  await yt.cmd('Network.setBlockedURLs', { urls: [] });
  await yt(`document.querySelector('#movie_player').classList.remove('ad-showing')`);
  ok('an ad that hangs is noticed', tried > 0, tried + ' times');
  ok('and the music comes back', await plays(40), await info());

  // the hidden player starts over twice within a minute
  await main('tm.reloadPlayer(); 1');
  await W(12000);
  await there();
  await plays(25);
  await main('tm.reloadPlayer(); 1');
  await W(8000);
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
