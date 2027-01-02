// Your devices, in the real app on this computer: it links with a made-up phone (scripts/partner.mjs) through a relay on this machine.
//   TEST_RELAY='ws://127.0.0.1:*' npx vite build && node scripts/syncapp.mjs <out>
import { spawn } from 'child_process';
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { page, signedIn } from './standin.mjs';
import { host } from './relayhost.mjs';
import { partner } from './partner.mjs';
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const out = path.resolve(process.argv[2] || 'syncapp');
fs.mkdirSync(out, { recursive: true });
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
const ud = path.join(out, '..', 'syncapp-data');
let text = '';
const start = () => {
  const a = spawn(bin, ['.', '--remote-debugging-port=9333', '--user-data-dir=' + ud, '--mute-audio', ...(process.env.PLAIN ? [] : ['--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets'])], { env: { ...process.env, TM_DEBUG: '1', TM_NO_AUTORESTART: '1', TM_NO_UPDATES: '1' } });
  a.stdout.on('data', (d) => (text += d));
  a.stderr.on('data', (d) => (text += d));
  return a;
};
let app = start();
setTimeout(() => (say('FAIL took too long'), app.kill(), process.exit(1)), 8 * 60000);
const until = async (f, secs = 15) => {
  for (let i = 0; i < secs * 5; i++) {
    const v = await f();
    if (v && !String(v).startsWith('ERR')) return v;
    await W(200);
  }
  return null;
};
try {
  const relay = await host(8799);
  let main = await page((u) => u.endsWith('index.html'));
  let yt = await page((u) => u.startsWith('https://music.youtube.com'));
  await signedIn(yt, (e, b) => mockBridge.api(e, b));
  await main(`localStorage.setItem('tm.relay', 'ws://127.0.0.1:8799'); 1`);
  await main('tm.reloadPlayer(); 1');
  await until(() => main(`!!document.querySelector('.playerbar')`), 60);
  for (let i = 0; i < 5; i++) {
    await W(1500);
    await main(`localStorage.setItem('tm.relay', 'ws://127.0.0.1:8799'); 1`);
    await main.cmd('Page.reload'); // (the window doesn't let its page go anywhere by itself)
    await W(2500);
    await until(() => main(`!!document.querySelector('.avatar-btn')`), 30);
    await main(`document.querySelector('.avatar-btn').click(); 1`);
    await W(500);
    const there = await main(`/Your devices/.test(document.querySelector('.ctx')?.innerText || '')`);
    say('asked it to use the relay here', there, await main(`String(localStorage.getItem('tm.relay'))`), await main('location.href'));
    if (there === true) break;
  }
  ok('the app is there', await until(() => main(`!!document.querySelector('.playerbar') && !!document.querySelector('.lib-item[title="study"]')`), 60));
  // (a narrow window has no room for it there)
  ok('the player bar has the button', await main(`innerWidth <= 1060 || !!document.querySelector('.pb-right .dv-button')?.offsetWidth`), await main('innerWidth'));
  say('may it talk to', await main(`Promise.all(['ws://127.0.0.1:8799/r/' + '0'.repeat(32) + '?d=' + '0'.repeat(16), 'wss://tomocco-test.workers.dev/', 'wss://example.com/'].map((u) => new Promise((ok) => { const no = []; document.addEventListener('securitypolicyviolation', (e) => e.blockedURI.startsWith(new URL(u).origin) && no.push('not allowed by the page')); try { const w = new WebSocket(u); w.onopen = () => (w.close(), ok(u.slice(0, 32) + ': opens')); w.onerror = () => setTimeout(() => ok(u.slice(0, 32) + ': ' + (no[0] || 'allowed, nobody there')), 200); } catch (e) { ok(u + ' ' + e.message); } }))).then((l) => JSON.stringify(l))`));
  const click = (t) => main(`(() => { const b = [...document.querySelectorAll('button')].reverse().find((x) => x.offsetWidth && (x.textContent.trim() === ${JSON.stringify(t)} || x.getAttribute('aria-label') === ${JSON.stringify(t)})); b?.click(); return !!b; })()`);
  const shot = async (name) => {
    const s = await main.cmd('Page.captureScreenshot', { format: 'png' });
    if (s?.data) fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(s.data, 'base64'));
  };
  const now = async () => JSON.parse(await yt(`JSON.stringify((() => { const p = document.querySelector('#movie_player'); return { id: p?.getVideoData?.()?.video_id, st: p?.getPlayerState?.(), t: p?.getCurrentTime?.() || 0 }; })())`));
  // from the menu under your picture (right after the start it may be drawn again once)
  const pick = `(() => { const e = [...document.querySelectorAll('.ctx .ctx-item')].find((x) => /Your devices/.test(x.textContent)); e?.click(); return !!e; })()`;
  let there = false;
  for (let i = 0; i < 5 && !there; i++) {
    await main(`document.querySelector('.ctx') || document.querySelector('.avatar-btn')?.click(); 1`);
    await W(700);
    await shot('menu');
    there = (await main(pick)) === true;
    if (!there) (say('the menu', await main(`document.querySelector('.ctx')?.innerText || 'none'`)), await W(1500));
  }
  ok('it is in the menu', there);
  await W(600);
  await shot('start');
  await click('Show a code');
  const code = await until(() => main(`document.querySelector('.dv-code')?.getAttribute('aria-label')?.replace(/ /g, '') || ''`));
  say('code', code);
  const ph = await partner('ws://127.0.0.1:8799', code, { name: 'Made-up phone', kind: 'phone' });
  ok('the app and a phone link up', !!ph, ph?.other);
  if (!ph) (await shot('not-linked'), say('the screen says', await main(`document.querySelector('.dv')?.innerText`)));
  await W(2500);
  const list = (k) => Array.from({ length: 12 }, (_, i) => ({ videoId: `${k}${i}xxxxxxxxxx`.slice(0, 11), title: `${k} song ${i}`, artists: [{ name: 'Somebody' }], durationSec: 90 }));
  const mine = { current: list('ph')[3], from: 'context', context: { type: 'playlist', id: 'VLq', playlistId: 'q', title: 'From the phone' }, contextTracks: list('ph'), order: [...Array(12).keys()], pos: 3, userQueue: [], shuffle: false, repeat: 'off', time: 31 };
  ph.play(mine);
  ok('it shows what the phone plays', await until(() => main(`/ph song 3/.test(document.querySelector('.dv-card.plays')?.textContent || '')`)));
  await W(500);
  await shot('sees');
  await click('Pause on Made-up phone');
  ok('and can pause it', await until(() => ph.asked.some((x) => x.a === 'pause')));
  ph.play(mine);
  await W(500);
  await click('Go on here');
  ok('the music goes on here at the same place', await until(async () => { const x = await now(); return x.id === mine.current.videoId && x.st === 1 && x.t > 30 && x.t < 42; }), await now());
  ok('the phone hears it has to stop', await until(() => ph.told('mine')));
  ok('the phone sees it', await until(() => ph.seen().s?.p && ph.seen().s.v.id === mine.current.videoId), ph.seen().s?.v);
  ph.ask('next');
  ok('next, from the phone', await until(async () => (await now()).id === mine.contextTracks[4].videoId), await now());
  ph.ask('volume', 20);
  ok('the volume, from the phone', await until(async () => Math.abs((await main(`+(document.querySelector('.pb-right .volume .fill').style.width.replace('%', ''))`)) - 20) < 1));
  ph.ask('seek', 60);
  ok('a jump, from the phone', await until(async () => { const x = await now(); return x.t >= 59 && x.t < 70; }), await now());
  ph.ask('pause');
  ok('pause, from the phone', await until(async () => (await now()).st === 2), await now());
  // without knowing this app's own word nothing may be asked of it
  ph.seen().real = ph.seen().c;
  ph.seen().c = 'guess';
  ph.ask('play');
  await W(1200);
  ok("a message that doesn't know the app's word does nothing", (await now()).st === 2);
  ph.seen().c = ph.seen().real;
  ph.ask('openExternal', 'https://example.com');
  ph.ask('constructor');
  await W(500);
  const x = await ph.take();
  ok('the phone can go on with it', x?.contextTracks?.length === 12 && x.current.videoId === mine.contextTracks[4].videoId && x.time > 58, x && { t: x.time, n: x.contextTracks.length });
  ph.give({ ...mine, pos: 7, current: mine.contextTracks[7], time: 12 });
  ok('and can move its music here', await until(async () => { const y = await now(); return y.id === mine.contextTracks[7].videoId && y.st === 1; }), await now());
  // in the background
  await main(`document.querySelector('.modal .icon-btn[title="Close"]')?.click(); 1`);
  // ---------- closed, and opened again ----------
  await W(1500);
  // (closed like you'd do it: on Windows kill() is pulling the plug)
  const gone = new Promise((r) => app.on('exit', r));
  const v = await fetch('http://127.0.0.1:9333/json/version').then((r) => r.json());
  const b = new WebSocket(v.webSocketDebuggerUrl);
  b.onopen = () => b.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
  await Promise.race([gone, W(10000)]);
  say('closed, exit code', String(app.exitCode));
  app.kill();
  ok('closing the app is noticed', await until(() => !ph.seen().online, 20));
  const from = ph.seen().s;
  await W(1500);
  app = start();
  ok('opened again: still linked, by itself', await until(() => ph.seen().online, 60), { last: from && { t: from.t, id: from.v?.id } });
  main = await page((u) => u.endsWith('index.html'));
  say('it says', await main(`JSON.stringify([localStorage.getItem('tm.relay'), !!JSON.parse(localStorage.getItem('tm.sync') || '{}').secret])`));
  ok('and it stays quiet', (await W(3000), ph.seen().s?.p !== true));
  await shot('again');
  const e = text.match(/drawing failed[^\n]*|Uncaught[^\n]*/g);
  ok('no errors in the app', !e, e?.slice(0, 3) || '');
  ph.close();
  relay.close();
} catch (e) {
  ok('it ran to the end', false, String(e.stack || e));
}
say(fails.length ? `${fails.length} FAILED: ${fails.join(' | ')}` : 'ALL GOOD');
fs.writeFileSync(path.join(out, 'app.txt'), text.slice(-40000));
app.kill();
process.exit(fails.length ? 1 : 0);
