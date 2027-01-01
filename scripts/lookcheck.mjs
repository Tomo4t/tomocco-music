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
  await code('/preloadVideo|queueNextVideo|cueNextVideo|gapless/gi', 'code-preload.txt', 500, 40);
  await code('/ai_?playlist|generat(e|ive)_?playlist|ask_?music|playlist_?generat|promptText|playlistPrompt/gi', 'code-ai-playlist.txt', 300, 30);
  const api = (e, b) => yt(`window.__tm.api(${JSON.stringify(e)}, ${JSON.stringify(b)}).then((j) => JSON.stringify(j))`);
  save('moods.json', String(await api('browse', { browseId: 'FEmusic_moods_and_genres' })));
  for (const q of ['rainy night study lofi', 'sad arabic songs', 'boss fight epic', 'cozy winter morning']) {
    const r = String(await api('search', { query: q }));
    const k = q.replace(/ /g, '-');
    save(`search-${k}.json`, r);
    try {
      const chips = [...r.matchAll(/"searchEndpoint":\{"query":"[^"]*","params":"([^"]+)"/g)].map((m) => decodeURIComponent(m[1]));
      const labels = [...r.matchAll(/"chipCloudChipRenderer":\{[^}]*?"text":\{"runs":\[\{"text":"([^"]+)"/g)].map((m) => m[1]);
      save(`chips-${k}.txt`, labels.join(' | ') + '\n' + chips.join('\n'));
      const pl = [...new Set(chips)].filter((c) => /^EgeKAQ|^EgWKAQI/.test(c));
      for (const [i, c] of pl.entries()) save(`search-${k}-${i}-${c.slice(0, 14)}.json`, String(await api('search', { query: q, params: c })));
    } catch (e) {
      save(`err-${k}.txt`, String(e));
    }
  }
  // does getting a song ready ahead work at all here (a song itself isn't played without signing in)?
  save('preload-try.txt', String(await yt(`(async () => { const p = document.querySelector('#movie_player'); const o = []; for (const k of ['preloadVideoById', 'preloadVideoByPlayerVars', 'queueNextVideo', 'queuePlayerVars']) o.push(k + ': ' + typeof p[k] + (p[k] ? ' ' + String(p[k]).slice(0, 300) : '')); return o.join('\\n'); })()`)));
} catch (e) {
  save('fail.txt', e.stack);
}
save('app.txt', text.slice(-20000));
app.kill();
await W(1000);
process.exit(0);
