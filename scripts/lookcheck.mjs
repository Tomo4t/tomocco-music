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
      let on = null;
      ws.onmessage = (m) => ((m = JSON.parse(m.data)), m.method ? on?.(m) : wait.get(m.id)?.(m.result ?? m.error), wait.delete(m.id));
      const cmd = (method, params = {}) => Promise.race([new Promise((r) => (wait.set(++id, r), ws.send(JSON.stringify({ id, method, params })))), W(60000)]);
      const run = async (expression) => {
        const x = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        return x?.exceptionDetails ? 'ERR ' + (x.exceptionDetails.exception?.description || '').slice(0, 600) : x?.result?.value;
      };
      return Object.assign(run, { cmd, on: (f) => (on = f) });
    }
    await W(1000);
  }
  throw new Error('no window');
}
process.on('uncaughtException', (e) => (save('fail.txt', e.stack), app.kill(), process.exit(1)));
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
  // asked for ahead: is the song asked for again when it starts? YouTube doesn't play songs on a test machine, so here each question for a song
  // gets a made-up answer ("fine, the sound is there"), and the sound itself never comes. Only what the player asks for, and when, is looked at.
  let o = '';
  const t0 = Date.now();
  let net = [];
  let about = '';
  const song = (id) => ({ responseContext: {}, playabilityStatus: { status: 'OK', playableInEmbed: true }, videoDetails: { videoId: id, title: 'Test ' + id, lengthSeconds: '200', channelId: 'UC' + 'x'.repeat(22), author: 'Test', isLiveContent: false, thumbnail: { thumbnails: [] }, musicVideoType: 'MUSIC_VIDEO_TYPE_ATV' }, streamingData: { expiresInSeconds: '21540', adaptiveFormats: [[140, 'audio/mp4; codecs="mp4a.40.2"'], [251, 'audio/webm; codecs="opus"']].map(([itag, mimeType]) => ({ itag, mimeType, url: `https://rr1---sn-test.googlevideo.com/videoplayback?expire=1999999999&itag=${itag}&id=${id}&source=youtube&mime=audio&clen=3200000&dur=200`, bitrate: 130000, averageBitrate: 129000, initRange: { start: '0', end: '722' }, indexRange: { start: '723', end: '1010' }, lastModified: '1700000000000000', contentLength: '3200000', quality: 'tiny', projectionType: 'RECTANGULAR', approxDurationMs: '200000', audioQuality: 'AUDIO_QUALITY_MEDIUM', audioSampleRate: '44100', audioChannels: 2 })) } });
  yt.on((m) => {
    if (m.method !== 'Fetch.requestPaused') return;
    const { requestId, request } = m.params;
    if (/youtubei\/v1\/player/.test(request.url)) {
      // (the question is sent squeezed: then it's the song this step is about)
      const id = request.postData?.match(/"videoId":"([\w-]{11})"/)?.[1] || about;
      net.push([Date.now(), 'asks for song ' + id]);
      yt.cmd('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'application/json' }], body: Buffer.from(JSON.stringify(song(id))).toString('base64') });
    } else net.push([Date.now(), 'asks for the sound of ' + (request.url.match(/[?&]id=([^&]+)/)?.[1] || request.url.slice(0, 80))]); // (and waits for it)
  });
  await yt.cmd('Fetch.enable', { patterns: [{ urlPattern: '*youtubei/v1/player*' }, { urlPattern: '*googlevideo.com/videoplayback*' }] });
  await yt(`window.__st = []; document.querySelector('#movie_player').addEventListener('onStateChange', (s) => __st.push(s)); 1`);
  const P = `document.querySelector('#movie_player')`;
  const go = async (name, code) => {
    net = [];
    const a = Date.now();
    about = code.match(/'([\w-]{11})'/)[1];
    await yt(`window.__st.length = 0; 1`);
    const r = await yt(`(() => { const r = ${code}; return String(r); })()`);
    await W(5000);
    o += `${name}: ${r}\n${net.map(([t, x]) => `  ${t - a} ms  ${x}`).join('\n') || '  nothing'}\nstates ${await yt('JSON.stringify(__st)')} ${await yt(`JSON.stringify({ st: ${P}.getPlayerState(), id: ${P}.getVideoData()?.video_id, ok: ${P}.getPlayerResponse()?.playabilityStatus?.status })`)}\n\n`;
  };
  await go('first song', `${P}.loadVideoById({ videoId: 'kJQP7kiw5Fk' })`);
  await go('get the next ready', `${P}.preloadVideoByPlayerVars({ video_id: '9bZkp7q19f0', start: 0 })`);
  await go('start it', `${P}.loadVideoById({ videoId: '9bZkp7q19f0', startSeconds: 0 })`);
  await go('the app: start one', `__tm.cmd('load', 'JGwWNGJdvx8', null, 0)`);
  await go('the app: get the next ready', `__tm.cmd('preload', 'fJ9rUzIMcZQ')`);
  await go('the app: start it', `__tm.cmd('load', 'fJ9rUzIMcZQ', null, 0)`);
  await go('the app: start one that was not got ready', `__tm.cmd('load', 'OPf0YbXqDm0', null, 0)`);
  save('preload-net.txt', o);
  // real playlists from a vibe, made by the app's own code with what YouTube Music really answers
  await yt.cmd('Fetch.disable');
  globalThis.window = globalThis;
  const keep = {};
  globalThis.localStorage = { getItem: (k) => keep[k] ?? null, setItem: (k, v) => (keep[k] = v), removeItem: (k) => delete keep[k] };
  globalThis.tm = { api: async (e, b) => JSON.parse(await yt(`__tm.api(${JSON.stringify(e)}, ${JSON.stringify(b)}).then((r) => JSON.stringify(r))`)) };
  const { makeVibe } = await import('../src/lib/vibe.js');
  const { searchSongs } = await import('../src/lib/api.js');
  const done = await Promise.all(
    ['rainy night study', 'sad Arabic songs', 'boss fight', 'gym, hype', 'rain, piano, sad', 'late night drive', 'أغاني هادئة'].map(async (q) => {
      const a = Date.now();
      const r = await makeVibe(q, { size: 50 }).catch((e) => ({ title: q, tracks: [], from: [String(e)] }));
      return `== ${q}: ${r.tracks.length} songs in ${((Date.now() - a) / 1000).toFixed(1)} s (all at once)\nfrom: ${r.from.join(' | ')}\n${r.tracks.map((t) => `${t.title} - ${t.artists?.map((x) => x.name).join(', ')} ${t.duration || t.durationSec || ''}`).join('\n')}\n`;
    }),
  );
  save('vibes.txt', done.join('\n'));
  save('songs.txt', (await searchSongs('blinding lights')).slice(0, 8).map((t) => t.title + ' - ' + t.artists?.map((x) => x.name).join(', ')).join('\n'));
} catch (e) {
  save('fail.txt', e.stack);
}
save('app.txt', text.slice(-20000));
app.kill();
await W(1000);
process.exit(0);
