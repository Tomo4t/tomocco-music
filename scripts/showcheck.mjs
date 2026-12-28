// The whole-screen lyrics in a real browser with a made-up song: pictures of every look, pattern and layout, short
// clips, how long a frame takes, and any error on the way. Nothing here needs an account or the internet.
//   npx vite build && node scripts/showcheck.mjs out [looks,patterns,layouts,editor,clips,speed]
import { spawn, execFileSync } from 'child_process';
import http from 'http';
import fs from 'fs';
import path from 'path';
const out = process.argv[2] || 'show';
const parts = (process.argv[3] || 'looks,patterns,layouts,editor,personal,clips,speed').split(',');
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const CHROME = process.env.CHROME || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : '/usr/bin/google-chrome');
fs.mkdirSync(out, { recursive: true });
const log = [];
const say = (...a) => (console.log(...a), log.push(a.join(' ')));

// ---------- the built app, over http ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png' };
const root = path.resolve('dist');
const server = http
  .createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return void ((r.statusCode = 404), r.end());
    r.setHeader('content-type', TYPES[path.extname(f)] || 'application/octet-stream');
    fs.createReadStream(f).pipe(r);
  })
  .listen(8799);

// ---------- the browser ----------
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=9444', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--force-color-profile=srgb', '--autoplay-policy=no-user-gesture-required', ...(process.platform === 'linux' ? ['--no-sandbox', '--enable-unsafe-swiftshader'] : []), '--user-data-dir=' + path.resolve(out, '.profile'), 'about:blank'], { stdio: 'ignore' });
const J = (u, o) => fetch('http://127.0.0.1:9444' + u, o).then((r) => r.json());
for (let i = 0; i < 60; i++) if (await J('/json/version').then(() => true, () => false)) break; else await W(500);
const errs = new Set();
async function open({ w = 1600, h = 900, scale = 1, slow = 1, hash = '#lyrics', init = {}, desk = 'code' } = {}) {
  const t = await J('/json/new?about:blank', { method: 'PUT' });
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const wait = new Map();
  const on = new Map();
  ws.onmessage = (m) => {
    m = JSON.parse(m.data);
    if (m.id) (wait.get(m.id)?.(m.error ? { error: m.error } : m.result), wait.delete(m.id));
    else on.get(m.method)?.(m.params);
  };
  const cmd = (method, params = {}) => new Promise((r) => (wait.set(++id, r), ws.send(JSON.stringify({ id, method, params }))));
  on.set('Runtime.exceptionThrown', (p) => errs.add(p.exceptionDetails.exception?.description?.split('\n').slice(0, 3).join(' | ') || p.exceptionDetails.text));
  on.set('Runtime.consoleAPICalled', (p) => p.type === 'error' && errs.add('console: ' + p.args.map((a) => a.value || a.description || '').join(' ').slice(0, 300)));
  await cmd('Runtime.enable');
  await cmd('Page.enable');
  await cmd('Network.enable');
  await cmd('Network.setBlockedURLs', { urls: ['*lrclib.net*', '*googleapis*'] });
  await cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile: false });
  await cmd('Page.addScriptToEvaluateOnNewDocument', { source: `(${pageSetup})(${JSON.stringify({ slow, init, desk })})` });
  if (slow !== 1) (await cmd('Animation.enable'), await cmd('Animation.setPlaybackRate', { playbackRate: 1 / slow }));
  await cmd('Page.navigate', { url: 'http://localhost:8799/index.html' + hash });
  await W(1200);
  const run = async (f, ...a) => {
    const r = await cmd('Runtime.evaluate', { expression: `(${f})(${a.map((x) => JSON.stringify(x)).join(',')})`, awaitPromise: true, returnByValue: true });
    if (r?.exceptionDetails) errs.add('test: ' + r.exceptionDetails.exception?.description?.split('\n')[0]);
    return r?.result?.value;
  };
  const shot = async (name) => fs.writeFileSync(path.join(out, name + '.jpg'), Buffer.from((await cmd('Page.captureScreenshot', { format: 'jpeg', quality: 86 })).data, 'base64'));
  const film = async (name, sec) => {
    const dir = path.join(out, '.f-' + name);
    fs.mkdirSync(dir, { recursive: true });
    const at = [];
    on.set('Page.screencastFrame', (p) => {
      cmd('Page.screencastFrameAck', { sessionId: p.sessionId });
      fs.writeFileSync(path.join(dir, at.length + '.jpg'), Buffer.from(p.data, 'base64'));
      at.push(p.metadata.timestamp);
    });
    await cmd('Page.startScreencast', { format: 'jpeg', quality: 88, everyNthFrame: 1 });
    await W(sec * slow * 1000);
    await cmd('Page.stopScreencast');
    await W(200);
    if (at.length < 5) return say('no film of', name, at.length);
    let list = '';
    at.forEach((x, i) => (list += `file '${i}.jpg'\nduration ${Math.max(0.001, ((at[i + 1] ?? x + 0.03) - x) / slow).toFixed(4)}\n`));
    fs.writeFileSync(path.join(dir, 'l.txt'), list);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', path.join(dir, 'l.txt'), '-vf', 'fps=30,scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-crf', '21', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(out, name + '.mp4')]);
    say('film', name, at.length, 'pictures,', (at.length / ((at.at(-1) - at[0]) / slow)).toFixed(0), 'a second');
    fs.rmSync(dir, { recursive: true });
  };
  return { cmd, run, shot, film, close: () => (cmd('Page.close'), W(100)) };
}

// ---------- in the page: a pretend desktop, a pretend song with a drummer, and a clock that can run slower ----------
function pageSetup({ slow, init, desk }) {
  if (slow !== 1) {
    const rn = performance.now.bind(performance);
    const dn = Date.now;
    const [p0, d0] = [rn(), dn()];
    performance.now = () => p0 + (rn() - p0) / slow;
    Date.now = () => Math.round(d0 + (dn() - d0) / slow);
    const [raf, st, si] = [window.requestAnimationFrame.bind(window), window.setTimeout.bind(window), window.setInterval.bind(window)];
    window.requestAnimationFrame = (f) => raf((t) => f(p0 + (t - p0) / slow));
    window.setTimeout = (f, ms, ...a) => st(f, (ms || 0) * slow, ...a);
    window.setInterval = (f, ms, ...a) => si(f, (ms || 0) * slow, ...a);
  }
  window.__cost = [];
  {
    const raf = window.requestAnimationFrame.bind(window);
    const p = performance.now.bind(performance);
    let sum = 0;
    let of = -1;
    window.requestAnimationFrame = (f) =>
      raf((t) => {
        const a = p();
        f(t);
        if (t !== of) (of >= 0 && window.__cost.push(sum), (of = t), (sum = 0));
        sum += p() - a;
      });
  }
  const box = { roam: true, w: innerWidth, h: innerHeight, x: 0, y: 0 };
  window.__base = { open: true, locked: true, isMac: true, canGlass: true, box, fontSize: 40, weight: 800, font: 'system', color: 'white', hl: 'same', palette: 'screen', style: 'auto', textOpacity: 1, bgOpacity: 0.35, beats: 'auto', fx: 'normal', motion: 'smooth', where: 'anywhere', karaoke: true, glow: true, ...init };
  window.__mockLyricsPrefs = window.__base;
  window.__song = [
    ['Neon rain is falling down', 0], ['we dance until the morning light', 0], ['your fire in the dark', 0], ['set the whole night free', 0],
    ['Love me like a shooting star', 1], ['fly so high and never fall', 1], ['Love me like a shooting star', 1], ['jump into the blue', 1],
    ['cold wind blowing through my heart', 0], ['we run and run away', 0], ['a ghost inside the mirror', 0], ['shake it all tonight', 0],
    ['Love me like a shooting star', 1], ['fly so high and never fall', 1], ['Love me like a shooting star', 1], ['jump into the blue', 1],
  ];
  const LINE = 3;
  window.__mockTimed = { source: 'test', lines: window.__song.map(([text], i) => ({ t: 1 + i * LINE, end: 1 + i * LINE + 2.6, text })) };
  let base = 0;
  let at = 0;
  let playing = false;
  let track = null;
  window.__now = () => base + (playing ? (Date.now() - at) / 1000 : 0);
  const send = () => window.__mockMini?.({ track, playing, time: window.__now(), at: Date.now(), duration: 60, volume: 1, accent: '#D9553F', upNext: [], playlists: [] });
  window.__play = (t, id = 'testsong001', title = 'Neon Rain') => ((track = { videoId: id, title, artists: [{ name: 'The Testers' }], thumb: null }), (base = t), (at = Date.now()), (playing = true), send());
  window.__pause = () => ((base = window.__now()), (playing = false), send());
  let beat = -1;
  setInterval(() => {
    if (!playing || !window.__mockAF) return;
    const t = window.__now();
    if (t > 58) return void window.__play(1);
    const line = Math.floor((t - 1) / LINE);
    const loud = window.__song[line]?.[1] ? 0.8 : 0.5;
    const b = Math.floor(t * 4);
    const hit = b !== beat;
    if (hit) {
      beat = b;
      const hits = [{ k: 'h', s: 0.5 }];
      if (b % 4 === 0) hits.push({ k: 'k', s: 0.95 });
      if (b % 8 === 4) hits.push({ k: 's', s: 0.85 });
      window.__mockAF({ hits, p: 0.5 + 0.3 * Math.sin(b), at: Date.now(), lat: 0 });
    }
    window.__mockAF({ e: loud, v: 0.55, b: hit && b % 4 === 0 ? 1 : 0, o: 0.4, s: (t % LINE) > 2.1 && loud > 0.7, bpm: 120, lift: 0, q: [], lv: Array.from({ length: 28 }, (_, k) => Math.max(0, Math.min(99, loud * (60 + 30 * Math.sin(t * 5 + k * 0.8) + 22 * Math.sin(t * 11 + k * 1.7)) * Math.exp(-(t * 2 % 1) * 0.6)))), p: 0.5, lat: 0, t, at: Date.now() });
  }, 40);

  // the pretend desktop
  const kinds = {
    code: { app: 'Visual Studio Code', bg: 'linear-gradient(160deg,#10131f,#1c2038 60%,#0d1018)', win: [[0.03, 0.08, 0.4, 0.8, '#1e1f2b', '#8fa1d8']], light: 0.12, main: [90, 110, 210], second: [70, 170, 190], accent: [230, 150, 90] },
    web: { app: 'Safari', bg: 'linear-gradient(160deg,#dfe9f3,#f7efe6)', win: [[0.56, 0.07, 0.41, 0.8, '#ffffff', '#59657a']], light: 0.9, main: [70, 120, 210], second: [240, 150, 110], accent: [220, 70, 90] },
    game: { app: 'Slay the Spire 2', bg: 'radial-gradient(circle at 50% 60%,#5b4a6d,#2a2440 45%,#120f1f)', win: [], full: true, light: 0.25, main: [150, 110, 190], second: [70, 90, 160], accent: [230, 180, 90] },
    empty: { app: 'Finder', bg: 'linear-gradient(200deg,#23324d,#3b2a4c 55%,#141a2a)', win: [], light: 0.2, main: [80, 120, 200], second: [190, 110, 170], accent: [240, 180, 110] },
  };
  window.__desk = (k) => {
    const d = kinds[k];
    document.getElementById('desk')?.remove();
    const el = document.createElement('div');
    el.id = 'desk';
    el.style.cssText = `position:fixed;inset:0;z-index:-1;background:${d.bg}`;
    const cols = 60;
    const rows = 37;
    const D = new Uint8Array(cols * rows);
    const rgb = new Uint8Array(cols * rows * 3).fill(Math.round(d.light * 255));
    for (const [x, y, w, h, c, ink] of d.win) {
      const e = document.createElement('div');
      e.style.cssText = `position:absolute;left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%;background:${c};border-radius:10px;box-shadow:0 20px 60px #0006;overflow:hidden`;
      for (let i = 0; i < 26; i++) e.innerHTML += `<i style="position:absolute;left:${5 + ((i * 7) % 4) * 4}%;top:${7 + i * 3.5}%;height:1.3%;width:${20 + ((i * 37) % 60)}%;border-radius:4px;background:${ink};opacity:.5"></i>`;
      el.appendChild(e);
      for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) if (q / cols >= x - 0.01 && q / cols < x + w && r / rows >= y - 0.02 && r / rows < y + h) D[r * cols + q] = 210;
    }
    document.body.appendChild(el);
    document.documentElement.style.background = '#000';
    window.__scene = () => ({ cols, rows, d: D.slice(), m: new Uint8Array(cols * rows), rgb: rgb.slice(), inset: { l: 0, t: 0, r: 0, b: 0 }, look: { app: d.app, light: d.light, colour: 0.5, main: d.main, second: d.second, accent: d.accent, box: [0, 0, 1, 1], full: !!d.full } });
    window.__mockScene?.(window.__scene());
    window.__mockSpace?.({ windows: d.win.map(([x, y, w, h], i) => ({ id: i + 1, app: d.app, x: x * innerWidth, y: y * innerHeight, w: w * innerWidth, h: h * innerHeight })), avoid: [] });
  };
  addEventListener('load', () => setTimeout(() => location.hash === '#lyrics' && window.__desk(desk), 400));
  setInterval(() => window.__scene && window.__mockScene?.(window.__scene()), 1000);
  window.__set = (p) => window.__mockLyr?.({ ...window.__base, pins: {}, loved: [], patterns: 'auto', pats: [], lays: [], words: '', amount: 'line', act: true, rest: false, ...p });
}

/** Words that stick out of the screen or lie over each other, and what's on. */
const inspect = () => {
  const ws = [...document.querySelectorAll('.stage:not(.st-warm) .st-w:not(.old)')].filter((e) => !e.getAnimations().length && +getComputedStyle(e).opacity > 0.5).map((e) => ({ t: e.querySelector('.st-t')?.textContent, r: e.getBoundingClientRect() }));
  const off = ws.filter(({ r }) => r.left < -3 || r.top < -3 || r.right > innerWidth + 3 || r.bottom > innerHeight + 3).map((x) => x.t);
  const s = document.querySelector('.stage');
  return { look: s?.dataset.look, mode: s?.dataset.mode, words: ws.length, off, now: localStorage.getItem('tm.lookNow'), font: s && getComputedStyle(s).getPropertyValue('--ff').slice(0, 30) };
};
const src = (f, name) => [...fs.readFileSync(f, 'utf8').matchAll(name)].map((m) => m[1]);
const LOOKS = src('src/lib/looks.js', /^  ([a-z]+): \{ name:/gm);
const PATS = Object.keys((await import(new URL('../src/lib/patterns.js', import.meta.url))).PATTERNS);
const LAYS = Object.keys((await import(new URL('../src/lib/stagelayout.js', import.meta.url))).LAYOUTS);
say(LOOKS.length, 'looks,', PATS.length, 'patterns,', LAYS.length, 'layouts');
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : /./;

try {
  if (parts.includes('looks')) {
    const p = await open({ desk: 'empty' });
    for (const k of LOOKS.filter((x) => only.test(x))) {
      await p.run((k) => (__set({ style: k }), __play(0.9)), k);
      await W(2700);
      await p.shot('look-' + k + '-1');
      const i = await p.run(inspect);
      await p.run(() => __play(12.95));
      await W(2500);
      await p.shot('look-' + k + '-2');
      const j = await p.run(inspect);
      say(i?.look === k && !i.off.length && !j.off.length ? 'ok  ' : 'FAIL', 'look', k, i?.mode, j?.mode, i?.words, j?.words, [...(i?.off || []), ...(j?.off || [])].join(' '), JSON.parse(j?.now || '{}').pattern || '');
    }
    await p.close();
  }
  if (parts.includes('patterns')) {
    const p = await open({ desk: 'empty' });
    for (const k of PATS.filter((x) => only.test(x))) {
      await p.run((k) => (__set({ style: 'sticker', patterns: 'pick', pats: [k] }), __play(12.95)), k);
      await W(2600);
      await p.shot('pat-' + k);
    }
    await p.close();
  }
  if (parts.includes('layouts')) {
    const p = await open({ desk: 'empty' });
    for (const k of LAYS.filter((x) => only.test(x))) {
      await p.run((k) => (__desk(/perch|peek/.test(k) ? 'web' : 'empty'), __set({ style: 'neon', patterns: 'off', lays: [k] }), __play(15.95)), k);
      await W(2600);
      await p.shot('lay-' + k);
      const i = await p.run(inspect);
      say(i.off.length ? 'FAIL' : 'ok  ', 'layout', k, i.mode, i.words, i.off.join(' '));
    }
    await p.close();
  }
  if (parts.includes('personal')) {
    const p = await open({ desk: 'code' });
    const cases = { auto: {}, web: { desk: 'web' }, game: { desk: 'game' }, song: { style: 'song' }, mix: { style: 'mix', loved: ['comic', 'chalk'] }, one: { style: 'song', amount: 'word' }, stay: { style: 'song', amount: 'stay' }, special: { style: 'marker', words: 'star, love' }, noact: { style: 'marker', act: false }, calm: { motion: 'calm' }, off: { motion: 'off' }, pinned: { style: 'neon', pins: { testsong001: { style: 'gothic', pattern: 'web' } } } };
    for (const [k, v] of Object.entries(cases)) {
      const { desk = 'code', ...pr } = v;
      await p.run((d, v) => (__desk(d), __set(v), __play(12.95)), desk, pr);
      await W(5300);
      await p.shot('own-' + k);
      const i = await p.run(inspect);
      say(i.off.length ? 'FAIL' : 'ok  ', 'personal', k, i.look, i.mode, i.words, JSON.parse(i.now || '{}').pattern, i.off.join(' '));
    }
    // another look for the next line: the words still leaving keep the lettering they came with
    await p.run(() => (__set({ style: 'neon' }), __play(12.95)));
    await W(2700);
    const kept = await p.run(async () => {
      const w = [...document.querySelectorAll('.stage:not(.st-warm) .st-w')].slice(-3);
      const font = (e) => getComputedStyle(e.querySelector('.st-t')).fontFamily;
      const was = w.map(font);
      __set({ style: 'gothic' });
      let changed = 0;
      let seen = 0;
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 25));
        w.forEach((e, k) => e.isConnected && (seen++, font(e) !== was[k] && changed++));
      }
      return { seen, changed, now: document.querySelector('.stage').dataset.look };
    });
    say(kept.seen > 5 && !kept.changed && kept.now === 'gothic' ? 'ok  ' : 'FAIL', 'no lettering changes in plain sight', JSON.stringify(kept));
    // paused: everything leaves
    await p.run(() => (__set({ style: 'song' }), __play(12.95)));
    await W(2500);
    await p.run(() => __pause());
    await p.run(() => __mockLyr({ rest: true }));
    await W(3000);
    await p.shot('own-paused');
    await p.close();
  }
  if (parts.includes('editor')) {
    const p = await open({ w: 676, h: 660, scale: 2, hash: '#lyrics-edit', init: { locked: false, roam: true, box: undefined, loved: ['comic', 'neon'] } });
    await p.run(() => localStorage.setItem('tm.lyrNow', JSON.stringify({ id: 'abc', title: 'Neon Rain' })));
    await W(1500);
    await p.shot('edit-0');
    const press = (t) => p.run((t) => { const x = [...document.querySelectorAll('.ed button')].find((x) => x.textContent.trim() === t); x?.click(); return !!x; }, t);
    for (const t of ['Fine-tune', 'Patterns', 'I’ll pick', 'Words', 'Place', 'Effects', 'Timing']) {
      const did = await press(t);
      await W(900);
      await p.shot('edit-' + t.replace(/\W+/g, '_'));
      say(did ? 'ok  ' : 'FAIL', 'editor', t);
    }
    await p.run(() => document.querySelector('.ed-gallery, .ed-cards, .ed-look')?.scrollIntoView());
    for (let i = 1; i < 8; i++) {
      await p.run(() => { const g = document.querySelector('.ed-look').parentElement; g.scrollLeft += 560; });
      await W(500);
      await p.shot('edit-gallery-' + i);
    }
    await p.close();
  }
  if (parts.includes('speed')) {
    // how long our own code takes for a frame, and how many frames really came
    const p = await open({ desk: 'empty', w: 1920, h: 1080 });
    const rows = [];
    for (const k of ['off', ...PATS]) {
      await p.run((k) => (__set({ style: 'song', patterns: k === 'off' ? 'off' : 'pick', pats: [k] }), __play(12.95)), k);
      await W(1200);
      await p.run(() => (__cost.length = 0));
      await W(3000);
      const c = (await p.run(() => __cost.slice())) || [];
      c.sort((a, b) => a - b);
      rows.push([k, c.length / 3, c[c.length >> 1], c[Math.floor(c.length * 0.95)]]);
    }
    for (const r of rows) say('speed', r[0].padEnd(12), r[1].toFixed(0).padStart(4), 'frames/s', (r[2] ?? 0).toFixed(1).padStart(6), 'ms typical', (r[3] ?? 0).toFixed(1).padStart(6), 'ms slow ones');
    await p.close();
  }
  if (parts.includes('clips')) {
    const slow = +(process.env.SLOW || 3);
    for (const [name, pr, from, sec, desk] of [
      ['clip-1-match-the-song', { style: 'song' }, 0.9, 12, 'empty'],
      ['clip-2-surprise-me', { style: 'surprise' }, 9.9, 18, 'empty'],
      ['clip-3-over-an-app', { style: 'auto' }, 9.9, 12, 'code'],
      ['clip-4-comic', { style: 'comic' }, 12.9, 6, 'empty'],
      ['clip-5-karaoke', { style: 'karaoke' }, 12.9, 6, 'empty'],
      ['clip-6-graffiti', { style: 'graffiti' }, 12.9, 6, 'empty'],
      ['clip-7-stars', { style: 'stars' }, 24.9, 6, 'empty'],
      ['clip-8-flap', { style: 'flap' }, 12.9, 6, 'empty'],
    ].filter((c) => only.test(c[0]))) {
      const p = await open({ w: 1280, h: 720, slow, desk });
      await W(1500);
      await p.run((pr, t) => (__set(pr), __play(t)), pr, from);
      await p.film(name, sec);
      await p.close();
    }
  }
} catch (e) {
  errs.add('test stopped: ' + (e.stack || e));
}
say(errs.size ? 'ERRORS\n' + [...errs].join('\n') : 'no errors');
fs.writeFileSync(path.join(out, 'result.txt'), log.join('\n'));
chrome.kill();
server.close();
await W(500);
fs.rmSync(path.join(out, '.profile'), { recursive: true, force: true, maxRetries: 5 });
process.exit(errs.size || log.some((l) => l.startsWith('FAIL')) ? 1 : 0);
