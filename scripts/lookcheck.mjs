// What YouTube Music's own page offers (signed out): can its player get the next song ready, and what does it answer to a mood?
//   npx vite build && node scripts/lookcheck.mjs <out>
import { spawn } from 'child_process';
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const out = path.resolve(process.argv[2] || 'look');
fs.mkdirSync(out, { recursive: true });
const ud = path.join(out, '..', 'lookcheck-data');
const bin = createRequire(import.meta.url)('electron');
const app = spawn(bin, ['.', '--remote-debugging-port=9333', '--user-data-dir=' + ud, '--mute-audio', '--no-sandbox'], { env: { ...process.env, TM_DEBUG: '1', TM_NO_AUTORESTART: '1', TM_NO_UPDATES: '1' } });
let text = '';
app.stdout.on('data', (d) => (text += d));
app.stderr.on('data', (d) => (text += d));
const save = (n, t) => fs.writeFileSync(path.join(out, n), typeof t === 'string' ? t : JSON.stringify(t, null, 1));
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
      const cmd = (method, params = {}) => Promise.race([new Promise((r) => (wait.set(++id, r), ws.send(JSON.stringify({ id, method, params })))), W(60000)]);
      return async (expression) => {
        const x = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        return x?.exceptionDetails ? 'ERR ' + (x.exceptionDetails.exception?.description || '').slice(0, 600) : x?.result?.value;
      };
    }
    await W(1000);
  }
  throw new Error('no window');
}
try {
  const main = await page((u) => u.endsWith('index.html'));
  const yt = await page((u) => u.startsWith('https://music.youtube.com'));
  for (let i = 0; i < 40 && (await yt('!!(window.__tm && document.querySelector("#movie_player")?.getPlayerState)')) !== true; i++) await W(1500);
  save('where.txt', String(await yt('location.href + " " + document.title')));
  save('player-methods.txt', String(await yt(`(() => { const p = document.querySelector('#movie_player'); const s = new Set(); for (let o = p; o && o !== HTMLElement.prototype; o = Object.getPrototypeOf(o)) Object.getOwnPropertyNames(o).forEach((k) => { try { typeof p[k] === 'function' && s.add(k); } catch {} }); return [...s].sort().join('\\n'); })()`)));
  const code = async (re, file, around = 420, max = 30) => {
    const x = await yt(`(async () => { const got = []; for (const s of [...document.scripts].map((x) => x.src).filter((x) => x && new URL(x).hostname === 'music.youtube.com')) { const t = await (await fetch(s)).text(); let last = -1e9; for (const m of t.matchAll(${re})) { if (m.index - last < ${around}) continue; last = m.index; got.push(s.split('/').pop().slice(0, 30) + ' @' + m.index + ': ' + t.slice(Math.max(0, m.index - ${around}), m.index + ${around})); } } return got.slice(0, ${max}).join('\\n\\n----\\n\\n'); })()`);
    save(file, String(x));
  };
  const src = async (which, re, file, around, max) => save(file, String(await yt(`(async () => { const got = []; const urls = [...new Set([...document.scripts].map((x) => x.src).concat(performance.getEntriesByType('resource').map((e) => e.name)).filter((x) => /\\.js|\\/_\\/|rs=/.test(x) && new URL(x).hostname.endsWith('youtube.com')))].filter((x) => ${which}.test(x)); for (const s of urls) { const t = await (await fetch(s)).text(); let last = -1e9; for (const m of t.matchAll(${re})) { if (m.index - last < ${around}) continue; last = m.index; got.push(s.split('/').pop().slice(0, 24) + ' @' + m.index + ': ' + t.slice(Math.max(0, m.index - ${around}), m.index + ${around})); } } return urls.join('\\n') + '\\n\\n' + got.slice(0, ${max}).join('\\n\\n----\\n\\n'); })()`)));
  await src('/rs=/', '/AI_PLAYLIST|create_playlist|ENTRY_POINT_[A-Z_]*AI|generateMusic|music_ai|FEmusic_[a-z_]+/g', 'ytm-pages.txt', 60, 200);
  // asked for ahead: what goes over the network, and is it asked for again when the song starts?
  await yt(`window.__n0 = performance.now(); 1`);
  const net = () => yt(`performance.getEntriesByType('resource').filter((e) => e.startTime > __n0 && /youtubei\\/v1\\/player|videoplayback/.test(e.name)).map((e) => Math.round(e.startTime - __n0) + 'ms ' + e.name.replace(/\\?.*/, '') + ' ' + e.encodedBodySize).join('\\n')`);
  const info = () => yt(`JSON.stringify((() => { const p = document.querySelector('#movie_player'); return { st: p.getPlayerState(), id: p.getVideoData()?.video_id, ok: p.getPlayerResponse()?.playabilityStatus?.status, videos: document.querySelectorAll('video').length }; })())`);
  let o = '';
  await yt(`performance.setResourceTimingBufferSize(3000); window.__st = []; document.querySelector('#movie_player').addEventListener('onStateChange', (s) => __st.push(s)); 1`);
  const P = `document.querySelector('#movie_player')`;
  const go = async (name, code) => {
    await yt(`window.__n0 = performance.now(); window.__st.length = 0; 1`);
    const r = await yt(`(() => { const r = ${code}; return String(r); })()`);
    await W(5000);
    o += `${name}: ${r}\n${await net()}\nstates ${await yt('JSON.stringify(__st)')} ${await info()}\n\n`;
  };
  await go('first song', `${P}.loadVideoById({ videoId: 'kJQP7kiw5Fk' })`);
  await go('get the next ready', `${P}.preloadVideoByPlayerVars({ video_id: '9bZkp7q19f0', start: 0 })`);
  await go('start it', `${P}.loadVideoById({ videoId: '9bZkp7q19f0', startSeconds: 0 })`);
  await go('get another ready', `${P}.preloadVideoByPlayerVars({ video_id: 'JGwWNGJdvx8', start: 0 })`);
  await go('start one that was not got ready', `${P}.loadVideoById({ videoId: 'fJ9rUzIMcZQ', startSeconds: 0 })`);
  await go('then the ready one', `${P}.loadVideoById({ videoId: 'JGwWNGJdvx8', startSeconds: 0 })`);
  o += 'gapless: ' + (await yt(`${P}.supportsGaplessAudio()`)) + ' subscriber: ' + (await yt(`window.ytcfg.get('IS_SUBSCRIBER')`)) + '\n';
  save('preload-net.txt', o);
  save('preload-try.txt', String(await yt(`(async () => { const p = document.querySelector('#movie_player'); const o = []; for (const k of ['preloadVideoById', 'preloadVideoByPlayerVars', 'queueNextVideo', 'queuePlayerVars']) o.push(k + ': ' + typeof p[k] + (p[k] ? ' ' + String(p[k]).slice(0, 300) : '')); return o.join('\\n'); })()`)));
} catch (e) {
  save('fail.txt', e.stack);
}
save('app.txt', text.slice(-20000));
app.kill();
await W(1000);
process.exit(0);
