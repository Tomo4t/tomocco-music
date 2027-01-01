// The app's own controls in the real app, pressed and dragged with a real pointer, with a stand-in player and an example library.
//   npx vite build && node scripts/controlcheck.mjs <out> [folder of the app, to try another version]
import { spawn } from 'child_process';
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { page, signedIn } from './standin.mjs';
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const out = path.resolve(process.argv[2] || 'controls');
const dir = path.resolve(process.argv[3] || '.');
fs.mkdirSync(out, { recursive: true });
const ud = path.join(out, '..', 'controlcheck-data-' + path.basename(out));
const bin = createRequire(import.meta.url)('electron');
globalThis.window = globalThis;
const { mockBridge } = await import('../src/lib/mock.js');
const t0 = Date.now();
const log = [];
const say = (...a) => {
  const l = `${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s ${a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}`;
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
const guard = setTimeout(() => (say('FAIL took too long'), app.kill(), process.exit(1)), 15 * 60000);
/** Which of the app's windows are open: 'index.html', '#mini', '#mini-pop', '#lyrics', ... */
const windows = async () => (await fetch('http://127.0.0.1:9333/json').then((r) => r.json())).filter((x) => x.type === 'page' && !x.url.startsWith('http')).map((x) => x.url.split('/').pop().replace(/^index\.html#/, '#'));
const at = async (w, sel) => JSON.parse(await w(`(() => { const e = ${sel.startsWith('(') ? sel : `document.querySelector(${JSON.stringify(sel)})`}; if (!e) return 'null'; const r = e.getBoundingClientRect(); return JSON.stringify({ x: r.x, y: r.y, w: r.width, h: r.height }); })()`));
const mouse = (w, type, x, y, buttons = 0) => w.cmd('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1, pointerType: 'mouse' });
const press = async (w, sel) => {
  if (!sel.startsWith('(')) await w(`document.querySelector(${JSON.stringify(sel)})?.scrollIntoView({ block: 'nearest', behavior: 'instant' }); 1`);
  const r = await at(w, sel);
  if (!r) return false;
  const [x, y] = [r.x + r.w / 2, r.y + r.h / 2];
  await mouse(w, 'mouseMoved', x, y);
  await mouse(w, 'mousePressed', x, y, 1);
  await mouse(w, 'mouseReleased', x, y);
  return true;
};
const shot = async (w, name, clip) => {
  const s = await w.cmd('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { x: clip.x, y: clip.y, width: clip.w, height: clip.h, scale: 2 } } : {}) });
  if (s?.data) fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(s.data, 'base64'));
};
try {
  const main = await page((u) => u.endsWith('index.html'));
  const yt = await page((u) => u.startsWith('https://music.youtube.com'));
  const asked = await signedIn(yt, (e, b) => mockBridge.api(e, b));
  await main('tm.reloadPlayer(); 1');
  for (let i = 0; i < 60 && (await main(`!!document.querySelector('.playerbar') && document.querySelectorAll('.lib-item').length > 3`)) !== true; i++) await W(1000);
  say('windows', await windows(), 'library', await main(`document.querySelectorAll('.lib-item').length`));
  await press(main, '.lib-item[title="study"]');
  for (let i = 0; i < 20 && !(await at(main, '.actionbar .play-btn')); i++) await W(500);
  await press(main, '.actionbar .play-btn');
  await W(4000);
  const now = async () => JSON.parse(await yt(`JSON.stringify((() => { const p = document.querySelector('#movie_player'); return { id: p?.getVideoData?.()?.video_id, st: p?.getPlayerState?.(), t: p?.getCurrentTime?.() || 0 }; })())`));
  ok('a song plays', (await now()).st === 1, await now());
  await shot(main, 'main');

  // ---------- the volume bar ----------
  const level = () => yt(`+window.__heard.call(document.querySelector('video')).toFixed(4)`);
  const bar = await at(main, '.progress.volume');
  const y = bar.y + bar.h / 2;
  await yt(`window.__vol = []; clearInterval(window.__volT); window.__volT = setInterval(() => { const x = window.__heard.call(document.querySelector('video')); if (!__vol.length || __vol[__vol.length - 1][1] !== x) __vol.push([Date.now(), x]); }, 4); 1`);
  await mouse(main, 'mouseMoved', bar.x + bar.w * 0.9, y);
  await mouse(main, 'mousePressed', bar.x + bar.w * 0.9, y, 1);
  const d0 = Date.now();
  for (let i = 1; i <= 40; i++) (await mouse(main, 'mouseMoved', bar.x + bar.w * (0.9 - i * 0.02), y, 1), await W(16));
  const d1 = Date.now();
  await W(400);
  const before = JSON.parse(await yt('JSON.stringify(window.__vol)'));
  const shown = await main(`document.querySelector('.progress.volume .fill').style.width`);
  await mouse(main, 'mouseReleased', bar.x + bar.w * 0.1, y);
  await W(400);
  const steps = before.filter((v) => v[0] >= d0 - 50);
  say(`volume: dragged for ${d1 - d0} ms; heard ${steps.length} different levels before letting go, first after ${steps[0]?.[0] - d0} ms, longest without a change ${Math.max(0, ...steps.slice(1).map((v, i) => v[0] - steps[i][0]))} ms; bar shows ${shown}, heard ${await level()} (10% is 0.01)`);
  ok('the volume follows the bar while it is dragged', steps.length > 12 && Math.abs(steps[steps.length - 1][1] - 0.01) < 0.004, steps.map((v) => `${v[0] - d0}:${v[1].toFixed(3)}`).join(' '));

  // ---------- Smart Shuffle from the bar ----------
  const inBar = () => main(`JSON.stringify([...document.querySelectorAll('.playerbar button')].map((b) => b.title))`).then(JSON.parse);
  say('buttons in the bar', await inBar());
  const smart = `([...document.querySelectorAll('.playerbar button')].find((b) => /^Smart Shuffle/.test(b.title)))`;
  ok('Smart Shuffle has its own button in the main window', !!(await at(main, smart)));
  const marks = () => main(`document.querySelectorAll('.q-row.smart').length`);
  await press(main, '[title="Queue"]');
  await W(600);
  say('suggestions in the queue before', await marks());
  if (await at(main, smart)) await press(main, smart);
  else for (let i = 0; i < 2; i++) (await press(main, `([...document.querySelectorAll('.playerbar .pb-controls button')][0])`), await W(1500), say(`shuffle pressed ${i + 1}x:`, (await inBar()).slice(0, 2), 'suggestions', await marks()));
  await W(2500);
  ok('pressed: suggestions are mixed in', (await marks()) > 0, `${await marks()} in the queue`);
  await shot(main, 'smart-on');

  // ---------- lyrics without the pop-out ----------
  say('windows before the lyrics', await windows());
  await press(main, '.playerbar .lyr-group .lg-main');
  await W(5000);
  const w1 = await windows();
  ok('the lyrics come up', w1.includes('#lyrics'), w1);
  ok('without the pop-out window', !w1.includes('#mini'), w1);
} catch (e) {
  ok('test finished', false, e.stack);
}
say(fails.length ? 'FAILED: ' + fails.join('; ') : 'ALL GOOD');
fs.writeFileSync(path.join(out, 'app.txt'), text.slice(-20000));
clearTimeout(guard);
app.kill();
await W(1500);
process.exit(0);
