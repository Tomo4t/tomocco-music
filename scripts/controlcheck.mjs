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
  await w(`(${sel.startsWith('(') ? sel : `document.querySelector(${JSON.stringify(sel)})`})?.scrollIntoView({ block: 'nearest', behavior: 'instant' }); 1`);
  await W(60);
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
  if (w1.includes('#lyrics')) await shot(await page((u) => u.endsWith('#lyrics')), 'lyrics');
  if (fs.existsSync(path.join(dir, 'src/lib/vibe.js'))) await theRest();

  async function theRest() {
    const say1 = (code) => main(code).then((x) => JSON.parse(x ?? 'null'));
    const key = (w, k, code = k, more = {}) => w.cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, ...more }).then(() => w.cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code }));
    const enter = (w) => key(w, 'Enter', 'Enter', { windowsVirtualKeyCode: 13, text: '\r' });
    const button = (w, text) => press(w, `([...document.querySelectorAll('button')].find((b) => b.textContent.trim() === ${JSON.stringify(text)} && b.offsetWidth))`);
    const until = async (f, secs = 15) => {
      for (let i = 0; i < secs * 4; i++) {
        const v = await f();
        if (v && !String(v).startsWith('ERR')) return v;
        await W(250);
      }
      return null;
    };
    // ---------- the pop-out: lyrics stay when it closes, its volume moves the main slider, its list finds any song ----------
    await press(main, '.topbar [title^="Mini player"]');
    const mini = await page((u) => u.endsWith('#mini'));
    await W(2500);
    await mini(`tm.miniCmd('volume', 35); 1`);
    await W(900);
    ok('the main slider follows the pop-out', (await main(`document.querySelector('.progress.volume .fill').style.width`)) === '35%', await main(`document.querySelector('.progress.volume .fill').style.width`));
    await mini(`[...document.querySelectorAll('[title="All songs in this playlist"], [title="Every song in this playlist"]')].find((b) => b.offsetWidth)?.click(); 1`);
    const popw = await page((u) => u.endsWith('#mini-pop'));
    await until(() => popw(`!!document.querySelector('.m-pop.open .m-list-row')`));
    await W(700);
    await shot(popw, 'pop-list');
    await popw(`document.querySelector('.m-list-search input').focus(); 1`);
    await popw.cmd('Input.insertText', { text: 'love' });
    ok('the pop-out finds songs on YouTube Music', await until(() => popw(`document.querySelectorAll('.m-list-row.yt:not(.old)').length`)), await popw(`[...document.querySelectorAll('.m-list-sec, .m-list-row')].slice(0, 9).map((e) => e.textContent).join(' | ')`));
    await W(500);
    await shot(popw, 'pop-search');
    const wasQ = await say1(`JSON.stringify(document.querySelectorAll('.q-row').length)`);
    await press(popw, '.m-list-row.yt .mb');
    await W(600);
    ok('+ puts it in the queue', (await say1(`JSON.stringify([...document.querySelectorAll('.queue h4')].some((h) => h.textContent === 'Next in queue'))`)) === true, `${wasQ} rows before`);
    const second = await popw(`document.querySelectorAll('.m-list-row.yt')[1].querySelector('.t').textContent`);
    const songBefore = (await now()).id;
    await press(popw, `(document.querySelectorAll('.m-list-row.yt')[1].querySelector('.m-list-text'))`);
    await W(1500);
    ok('a press plays it', (await now()).id !== songBefore && (await main(`document.querySelector('.playerbar .pb-text')?.textContent`))?.includes(second), [songBefore, (await now()).id, second]);
    await shot(popw, 'pop-after');
    await popw(`tm.miniCmd('pop-close'); 1`);
    await W(500);
    await mini(`tm.miniCmd('close'); 1`);
    await W(2500);
    const w2 = await windows();
    ok('closing the pop-out leaves the lyrics you turned on here', w2.includes('#lyrics') && !w2.includes('#mini'), w2);
    await press(main, '.playerbar .lyr-group .lg-main');
    await W(2000);
    ok('and the button turns them off', !(await windows()).includes('#lyrics'), await windows());

    // ---------- the next song is got ready ----------
    const ready = async () => JSON.parse(await yt('JSON.stringify(__fake.ready)'));
    const loads = async () => JSON.parse(await yt('JSON.stringify(__fake.loads)'));
    await press(main, '.playerbar .pb-controls [title^="Next"]');
    await W(7500);
    const r1 = await ready();
    const before1 = (await loads()).length;
    await shot(main, 'queue');
    await press(main, '.playerbar .pb-controls [title^="Next"]');
    await W(1200);
    const l1 = (await loads()).slice(before1);
    ok('the next song was ready before it was needed', r1.length > 0 && l1[0]?.[1] === r1[r1.length - 1][1], { ready: r1.slice(-2), then: l1 });
const all = await loads();
    ok('never the same one twice for one song', r1.every((x, i) => !i || x[1] !== r1[i - 1][1] || all.some((l) => l[0] > r1[i - 1][0] && l[0] < x[0])), r1);

    // ---------- the switch in Settings ----------
    await press(main, '.avatar-btn');
    await W(800);
    await main(`[...document.querySelectorAll('.ctx *')].find((e) => e.textContent.trim() === 'Settings' && !e.children.length)?.click(); 1`), await W(900);
    await main(`document.querySelector('.modal [aria-label="Load the next song early"]')?.scrollIntoView({ block: 'center', behavior: 'instant' }); 1`);
    await W(400);
    await shot(main, 'settings');
    await press(main, `(document.querySelector('.modal [aria-label="Load the next song early"]')?.parentElement.querySelector('.switch'))`);
    await W(500);
    ok('the switch is off now', (await main(`document.querySelector('.modal [aria-label="Load the next song early"]')?.checked`)) === false);
    await shot(main, 'settings-off');
    await button(main, 'Done');
    await W(500);
    const n0 = (await ready()).length;
    await press(main, '.playerbar .pb-controls [title^="Next"]');
    await W(8000);
    ok('switched off: nothing is loaded ahead', (await ready()).length === n0, { before: n0, after: (await ready()).length });
    await main(`(() => { const s = JSON.parse(localStorage.getItem('tm.settings')); return s.ready; })()`).then((v) => say('saved setting', v));

    // ---------- history ----------
    await W(4000);
    await press(main, '.queue .seg button:nth-child(2)');
    await until(() => main(`document.querySelectorAll('.queue-scroll:not([style*="none"]) .q-row').length > 3`));
    await W(500);
    say('recently played', await main(`[...document.querySelectorAll('.queue-scroll:not([style*="none"]) h4, .queue-scroll:not([style*="none"]) .q-row .t')].slice(0, 6).map((e) => e.textContent).join(' | ')`));
    await shot(main, 'recent');
    await press(main, '.lib-item[title="History"]');
    ok('the history page lists what was played', await until(() => main(`document.querySelectorAll('.hist-day').length > 1 && document.querySelectorAll('.hist-day .tl-row').length`)), await main(`[...document.querySelectorAll('.hist-day h2')].map((e) => e.textContent).join(' | ')`));
    ok('with what this device just played on top', String(await main(`document.querySelector('.hist-day h2')?.textContent`)).startsWith('Just now'));
    await W(600);
    await shot(main, 'history');
    await press(main, '.queue .seg button:nth-child(1)');

    // ---------- a playlist from a vibe (with a clip) ----------
    await press(main, '[title="Explore"]');
    await until(() => at(main, '.explore-tile'));
    await W(600);
    await shot(main, 'explore');
    fs.mkdirSync(path.join(out, 'clip'), { recursive: true });
    let filming = true;
    const film = (async () => {
      for (let i = 0; filming && i < 260; i++) {
        const f = await main.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
        if (f?.data) fs.writeFileSync(path.join(out, 'clip', `${String(i).padStart(4, '0')}-${Date.now() - t0}.jpg`), Buffer.from(f.data, 'base64'));
        await W(30);
      }
    })();
    await press(main, `([...document.querySelectorAll('.explore-tile')].find((b) => b.textContent.includes('vibe')))`);
    await until(() => at(main, '.vibe-box input'));
    await W(900);
    for (const ch of 'rainy night, lofi') await main.cmd('Input.insertText', { text: ch }), await W(45);
    await W(300);
    await enter(main);
    ok('a few words make a playlist', await until(() => main(`document.querySelectorAll('.vibe-made .tl-row').length`), 25), await main(`document.querySelector('.vibe-made p')?.textContent`));
    await W(1500);
    await main(`document.querySelector('#mainview').scrollTo({ top: 260, behavior: 'smooth' }); 1`);
    await W(1200);
    filming = false;
    await film;
    await main(`document.querySelector('#mainview').scrollTo({ top: 0, behavior: 'instant' }); 1`);
    await W(300);
    await shot(main, 'vibe');
    const made = await main(`document.querySelectorAll('.vibe-made .tl-row').length`);
    await button(main, 'Save as playlist');
    await until(() => main(`[...document.querySelectorAll('.vibe-acts button')].some((b) => b.textContent.trim() === 'Open playlist')`));
    const create = asked.filter(([e]) => e === 'playlist/create').pop()?.[1];
    ok('it is saved as a private playlist with its songs', create?.videoIds?.length === Math.min(50, made) && create.privacyStatus === 'PRIVATE', { title: create?.title, songs: create?.videoIds?.length, made });
    await shot(main, 'vibe-saved');
    await press(main, '.vibe-acts .play-btn');
    await W(1500);
    ok('and plays', create?.videoIds?.includes((await now()).id), (await now()).id);
    const first = await say1(`JSON.stringify([...document.querySelectorAll('.vibe-made .tl-row .t')].map((e) => e.textContent))`);
    await button(main, 'Other songs');
    await W(4000);
    const other = await say1(`JSON.stringify([...document.querySelectorAll('.vibe-made .tl-row .t')].map((e) => e.textContent))`);
    ok('"Other songs" makes another list', other.length > 0 && other.join() !== first.join(), `${first.length} then ${other.length} (the example library is small)`);
  }
} catch (e) {
  ok('test finished', false, e.stack);
}
say(fails.length ? 'FAILED: ' + fails.join('; ') : 'ALL GOOD');
fs.writeFileSync(path.join(out, 'app.txt'), text.slice(-20000));
clearTimeout(guard);
app.kill();
await W(1500);
process.exit(0);
