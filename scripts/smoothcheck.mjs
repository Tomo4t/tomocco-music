// Is the whole-screen show smooth? Runs one or more builds of the app one after the other, several rounds, on the same
// machine, with the same made-up song (words, drums and all), and counts every frame that came late and why.
//   node scripts/smoothcheck.mjs <out> name=folder [name=folder ...]        (each folder: the app with dist/ built)
import { spawn } from 'child_process';
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const out = path.resolve(process.argv[2]);
const builds = process.argv.slice(3).map((x) => x.split('='));
const ROUNDS = +(process.env.ROUNDS || 2);
const SEC = +(process.env.SEC || 9);
fs.mkdirSync(out, { recursive: true });
const bin = createRequire(import.meta.url)('electron');
const log = [];
const say = (...a) => (console.log(...a), log.push(a.join(' ')), fs.writeFileSync(path.join(out, 'result.txt'), log.join('\n')));
const J = (p) => fetch('http://127.0.0.1:9333' + p).then((r) => r.json());
async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
  let id = 0;
  const wait = new Map();
  const on = {};
  ws.onmessage = (m) => ((m = JSON.parse(m.data)), m.id ? (wait.get(m.id)?.(m.result), wait.delete(m.id)) : on[m.method]?.(m.params));
  const cmd = (method, params = {}) => new Promise((r) => (wait.set(++id, r), ws.send(JSON.stringify({ id, method, params }))));
  return { cmd, on, close: () => ws.close() };
}
async function page(end) {
  for (let i = 0; i < 60; i++) {
    const t = (await J('/json').catch(() => [])).find((x) => x.type === 'page' && x.url.endsWith(end));
    if (t) {
      const c = await connect(t.webSocketDebuggerUrl);
      const f = async (expression) => {
        const x = await c.cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (x?.exceptionDetails) throw new Error(x.exceptionDetails.exception?.description);
        return x?.result?.value;
      };
      return Object.assign(f, c);
    }
    await W(500);
  }
  throw new Error('no window ' + end);
}
const SONG = ['Neon rain is falling down', 'we dance until the morning light', 'your fire in the dark', 'set the whole night free', 'Love me like a shooting star', 'fly so high and never fall', 'Love me like a shooting star', 'jump into the blue'];
/** In the main window: plays the song (what the player and your own files would send). */
const PLAY = `(id, title) => {
  clearInterval(window.__drum);
  const at = Date.now();
  tm.sendPlayerState({ track: { title, artists: [{ name: 'The Testers' }], videoId: id }, playing: true, time: 0.5, at, duration: 60, volume: 1, upNext: [], playlists: [] });
  let beat = -1;
  window.__drum = setInterval(() => {
    const t = 0.5 + (Date.now() - at) / 1000;
    const b = Math.floor(t * 4);
    const hit = b !== beat;
    if (hit) {
      beat = b;
      const hits = [{ k: 'h', s: 0.5 }];
      if (b % 4 === 0) hits.push({ k: 'k', s: 0.95 });
      if (b % 8 === 4) hits.push({ k: 's', s: 0.85 });
      SEND({ hits, p: 0.5, at: Date.now(), lat: 0 });
    }
    SEND({ e: 0.6, v: 0.5, b: hit && b % 4 === 0 ? 1 : 0, o: 0.4, s: 0, bpm: 120, lift: 0, q: [], lv: Array.from({ length: 28 }, (_, k) => Math.max(0, Math.min(99, 45 + 30 * Math.sin(t * 5 + k * 0.8) + 20 * Math.sin(t * 11 + k * 1.7)))), p: 0.5, lat: 0, t, at: Date.now() });
  }, 40);
}`;
/** In the lyrics window: notes every late frame, and what our own code was doing in it. */
const WATCH = `(sec) => new Promise((done) => {
  const late = [];
  const loaf = [];
  const ob = new PerformanceObserver((l) => l.getEntries().forEach((e) => loaf.push({ at: e.startTime, ms: e.duration, block: e.blockingDuration, style: e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0, js: e.scripts.reduce((a, s) => a + s.duration, 0), who: e.scripts.map((s) => s.invoker + ' ' + s.sourceFunctionName + ' ' + Math.round(s.duration)).slice(0, 4) })));
  try { ob.observe({ type: 'long-animation-frame', buffered: false }); } catch {}
  const t0 = performance.now();
  let p = 0, n = 0;
  const f = (t) => {
    if (p) { n++; if (t - p > 25) late.push({ at: Math.round(p - t0), ms: Math.round(t - p) }); }
    p = t;
    if (performance.now() - t0 < sec * 1000) return requestAnimationFrame(f);
    ob.disconnect();
    done(JSON.stringify({ n, late, loaf: loaf.map((x) => ({ ...x, at: Math.round(x.at - t0), ms: Math.round(x.ms), js: Math.round(x.js), style: Math.round(x.style) })), t0 }));
  };
  requestAnimationFrame(f);
})`;
const all = {};
const add = (build, what, r) => {
  const k = (all[what] ??= {});
  const c = (k[build] ??= { n: 0, sec: 0, late: [], loaf: [] });
  c.n += r.n;
  c.sec += SEC;
  c.late.push(...r.late);
  c.loaf.push(...r.loaf);
};
async function run(name, dir, round) {
  const ud = path.join(path.dirname(out), 'smooth-' + name);
  const app = spawn(bin, [dir, '--remote-debugging-port=9333', '--user-data-dir=' + ud], { env: { ...process.env, TM_NO_AUTORESTART: '1' }, stdio: 'ignore' });
  try {
    const main = await page('index.html');
    await W(2500);
    await main('tm.toggleLyrics(true)');
    const ly = await page('#lyrics');
    const has = (k) => fs.readFileSync(path.join(dir, 'src/lib/looks.js'), 'utf8').includes('  ' + k + ': {');
    await main(`(() => { const l = ${JSON.stringify(SONG)}.map((text, i) => ({ t: 1 + i * 3, end: 3.6 + i * 3, text })); for (let i = 0; i < 40; i++) localStorage.setItem('tm.lyr.local:s' + i, JSON.stringify({ synced: l, plain: null, source: 'test (timed)' })); })()`);
    await main('tm.setLyrics({roam:true,locked:true,beats:"auto"})');
    await W(3000);
    let n = 0;
    if (round === 0) say(`  ${name}: got ready for the looks:`, await ly(`new Promise((r) => { const a = performance.now(); const f = () => { const l = document.querySelector('.st-warm'); if (performance.now() - a > 30000 || (!l && performance.now() - a > 1500)) return r(Math.round(performance.now() - a) + ' ms, ' + localStorage.getItem('tm.warm')); setTimeout(f, 200); }; f(); })`));
    const cases = [['nothing playing', null]];
    for (const k of ['neon', 'bubble', 'sticker']) cases.push([k + ', no pattern', { style: k, patterns: 'off' }]);
    if (has('comic')) {
      cases.push(['neon + pattern', { style: 'neon', patterns: 'pick', pats: ['horizon'] }], ['sticker + pattern', { style: 'sticker', patterns: 'pick', pats: ['halftone'] }]);
      for (const [k, p] of [['comic', 'echoes'], ['karaoke', 'lasers'], ['chrome', 'warp'], ['groovy', 'bloom'], ['graffiti', 'wallpaper'], ['led', 'rain']]) cases.push([k + ' + pattern', { style: k, patterns: 'pick', pats: [p] }]);
      cases.push(['surprise me', { style: 'surprise', patterns: 'auto' }]);
    }
    for (const [what, prefs] of cases) {
      if (prefs) {
        await main(`tm.setLyrics(${JSON.stringify(prefs)})`);
        await main(`(${PLAY.replaceAll('SEND', 'tm.' + SENDER)})('local:s${n++}', 'Neon Rain ${n}')`);
        await W(700);
      }
      const trace = round === 0 && process.env.TRACE && new RegExp(process.env.TRACE).test(what);
      let bro;
      const parts = [];
      if (trace) {
        bro = await connect((await J('/json/version')).webSocketDebuggerUrl);
        bro.on['Tracing.dataCollected'] = (p) => parts.push(...p.value);
        await bro.cmd('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'toplevel', 'viz', 'cc', 'gpu', 'blink.user_timing', '__metadata'], excludedCategories: ['*'] } });
      }
      const r = JSON.parse(await ly(`(${WATCH})(${SEC})`));
      if (trace) {
        const end = new Promise((r) => (bro.on['Tracing.tracingComplete'] = r));
        await bro.cmd('Tracing.end');
        await Promise.race([end, W(20000)]);
        fs.writeFileSync(path.join(out, `trace-${name}-${what.replace(/\W+/g, '_')}.json.gz`), zlib.gzipSync(JSON.stringify(parts.filter((e) => e.ph === 'M' || e.dur > 1500 || /DrawFrame|BeginMainThreadFrame|DroppedFrame|BeginFrame$/.test(e.name)))));
        bro.close();
      }
      if (prefs) r.look = await ly("document.querySelector('.stage')?.dataset.look");
      add(name, what, r);
      const w = Math.max(0, ...r.late.map((x) => x.ms));
      say(`  round ${round + 1} ${name.padEnd(5)} ${what.padEnd(22)} ${(r.n / SEC).toFixed(0)} a second, ${r.late.length} late, worst ${w} ms`, r.late.filter((x) => x.ms > 60).map((x) => `${x.at}:${x.ms}`).slice(0, 8).join(' '), r.loaf.length ? '| ours: ' + r.loaf.sort((a, b) => b.ms - a.ms).slice(0, 3).map((x) => `${x.at}:${x.ms} (js ${x.js}, layout ${x.style}) ${x.who.join('; ')}`).join(' / ') : '');
    }
  } catch (e) {
    say('FAIL', name, e.stack);
  }
  app.kill();
  await W(2500);
}
const SENDER = (fs.readFileSync(path.join(builds[0][1], 'electron/preload-app.cjs'), 'utf8').match(/(\w+):[^\n]*'local:af'/) || [])[1];
say('machine', process.platform, process.arch, (await import('os')).default.cpus()[0]?.model, (await import('os')).default.cpus().length, 'cores');
for (let r = 0; r < ROUNDS; r++) for (const [n, d] of r % 2 ? [...builds].reverse() : builds) await run(n, path.resolve(d), r);
say('\nTOGETHER (late = a frame that took over 25 ms, stall = over 60 ms)');
for (const [what, by] of Object.entries(all)) for (const [b, c] of Object.entries(by)) say(`${what.padEnd(22)} ${b.padEnd(5)} ${(c.n / c.sec).toFixed(1)} frames/s  late ${((c.late.length / c.sec) * 10).toFixed(1)} per 10 s  stalls ${((c.late.filter((x) => x.ms > 60).length / c.sec) * 10).toFixed(1)} per 10 s  worst ${Math.max(0, ...c.late.map((x) => x.ms))} ms  our own slowest ${Math.max(0, ...c.loaf.map((x) => x.js + x.style))} ms`);
process.exit(log.some((l) => l.startsWith('FAIL')) ? 1 : 0);
