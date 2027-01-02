// Your devices, in real browsers: a computer and a phone (two separate profiles) link up, see each other, work each other's controls
// and hand the music over, through the relay. Example library, made-up player.
//   npx vite build && (cd dist && python3 -m http.server 8765 &) && CHROME=... node scripts/synctest.mjs <out> [address of a relay that runs already]
import { createRequire } from 'module';
import fs from 'fs';
import { host } from './relayhost.mjs';
const p = createRequire(import.meta.url)('puppeteer-core');
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });
const own = process.argv[3] ? null : await host(8799);
const url = process.argv[3] || own.url;
let bad = 0;
const t0 = Date.now();
const ok = (n, v, i = '') => (console.log(`${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s ${v ? 'ok  ' : 'FAIL'} ${n} ${typeof i === 'string' ? i : JSON.stringify(i)}`), v || bad++);
const b = await p.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
async function device(name, hash, size) {
  const c = await b.createBrowserContext();
  const m = await c.newPage();
  m.on('pageerror', (e) => errs.push(name + ': ' + e.message));
  m.on('console', (x) => x.type() === 'error' && !/Failed to load resource/.test(x.text()) && errs.push(name + ': ' + x.text()));
  await m.evaluateOnNewDocument((u) => { try { localStorage.setItem('tm.relay', u); } catch {} }, url);
  await m.setViewport(size);
  await m.goto('http://localhost:8765/index.html' + hash, { waitUntil: 'networkidle0' });
  await W(800);
  let n = 0;
  return {
    m,
    name,
    js: (f, ...a) => m.evaluate(f, ...a),
    shot: (what) => m.screenshot({ path: `${out}/${name}-${String(++n).padStart(2, '0')}-${what}.png` }),
    click: async (text, sel = 'button') => {
      const h = await m.evaluateHandle((t, s) => [...document.querySelectorAll(s)].reverse().find((x) => x.offsetWidth && (x.textContent.trim() === t || x.getAttribute('aria-label') === t || x.title === t)), text, sel);
      const e = h.asElement();
      if (!e) return false;
      await e.evaluate((x) => x.scrollIntoView({ block: 'nearest', behavior: 'instant' }));
      await W(350);
      await e.click();
      return true;
    },
    until: async (f, ms = 8000, ...a) => {
      const t = Date.now();
      for (;;) {
        const v = await m.evaluate(f, ...a);
        if (v) return v;
        if (Date.now() - t > ms) return v;
        await W(40);
      }
    },
  };
}
process.on('uncaughtException', (e) => (console.log('FAIL it broke off:', e.message, [...new Set(errs)].slice(0, 6)), process.exit(1)));
const pc = await device('pc', '', { width: 1280, height: 800 });
const ph = await device('phone', '#phone', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1.5 });
const song = (i) => ({ videoId: `mv${i}`.padEnd(11, 'x'), title: `Song ${i}`, artists: [{ name: 'Someone' }], durationSec: 200, duration: '3:20' });
const state = (d) => d.js(() => { const s = __dev.player.get(); return { id: s.current?.videoId, t: s.status.time, playing: s.playing, pos: s.pos, n: s.contextTracks.length, sh: s.shuffle, vol: s.volume, q: s.userQueue.length, title: s.context?.title }; });

// ---------- linking ----------
await pc.js(() => __dev.openModal({ type: 'devices' }));
await W(500);
await pc.shot('start');
ok('the computer shows a code', await pc.click('Show a code'));
const code = await pc.until(() => document.querySelector('.dv-code')?.getAttribute('aria-label')?.replace(/ /g, ''));
await W(700);
await pc.shot('code');
await ph.js(() => __dev.openModal({ type: 'devices' }));
await W(900);
await ph.shot('start');
await ph.click('Type a code');
await W(700);
await ph.shot('type');
await ph.m.type('.dv-type input', 'ABCDEFGH');
ok('a wrong code is looked for', await ph.until(() => /Looking/.test(document.querySelector('[role=status]')?.textContent)));
await ph.js(() => { const i = document.querySelector('.dv-type input'); i.focus(); i.select(); });
await ph.m.keyboard.press('Backspace');
await ph.m.type('.dv-type input', code.toLowerCase(), { delay: 30 });
const t1 = Date.now();
ok('the phone is linked', await ph.until(() => __dev.sync.get().linked, 15000), `${Date.now() - t1} ms after the last letter`);
ok('the computer too', await pc.until(() => __dev.sync.get().linked && /is linked/.test(document.querySelector('.dv-say')?.textContent)));
await W(300);
await pc.shot('linked');
await W(1800);
const see = (d, who) => d.until((w) => __dev.sync.get().devices.some((x) => x.name === w && x.online), 8000, who);
const names = [await pc.js(() => __dev.sync.get().me.name), await ph.js(() => __dev.sync.get().me.name)];
ok('they see each other', (await see(pc, names[1])) && (await see(ph, names[0])), names);

// ---------- seeing and working it ----------
await pc.js((l) => __dev.P.playContext(l, 2, { type: 'playlist', id: 'VLx', playlistId: 'x', title: 'study' }), Array.from({ length: 40 }, (_, i) => song(i)));
ok('the phone sees what plays on the computer', await ph.until(() => __dev.sync.get().devices[0]?.s?.p && __dev.sync.get().devices[0].s.v.t === 'Song 2'));
await W(900);
await ph.shot('sees');
await ph.js(() => __dev.ui.set({ modal: null }));
await W(900);
await ph.shot('strip');
ok('a strip says so', await ph.js(() => /Playing on/.test(document.querySelector('.dv-strip.on')?.textContent)));
await ph.js(() => document.querySelector('.dv-strip-in .dv-text').click());
await W(900);
const D = `[data-device="${names[0]}"] `;
await ph.click(`Next on ${names[0]}`);
ok('next, from the phone', await pc.until(() => __dev.player.get().current.title === 'Song 3', 3000));
await ph.click(`Pause on ${names[0]}`);
ok('pause', await pc.until(() => !__dev.player.get().playing, 3000));
ok('and the phone shows that', await ph.until((n) => !!document.querySelector(`[aria-label="Play on ${n}"]`), 3000, names[0]));
await W(600);
ok('the computer stays paused', !(await state(pc)).playing);
await ph.click(`Play on ${names[0]}`);
ok('play', await pc.until(() => __dev.player.get().playing, 3000));
const drag = async (d, sel, from, to) => {
  const r = await d.js((s) => { const e = document.querySelector(s); e.scrollIntoView({ block: 'nearest', behavior: 'instant' }); const q = e.getBoundingClientRect(); return [q.x, q.y + q.height / 2, q.width]; }, sel);
  await d.m.mouse.move(r[0] + r[2] * from, r[1]);
  await d.m.mouse.down();
  for (let i = 1; i <= 12; i++) (await d.m.mouse.move(r[0] + r[2] * (from + ((to - from) * i) / 12), r[1]), await W(30));
  await d.m.mouse.up();
};
await drag(ph, D + '.dv-seek .progress', 0.1, 0.5);
ok('jumping in the song', await pc.until(() => Math.abs(__dev.player.get().status.time - __dev.player.get().status.duration / 2) < 6, 3000), await state(pc));
await W(800);
ok('the phone shows the same place', await ph.js(() => { const s = __dev.sync.get().devices[0].s; return Math.abs(s.t - s.d / 2) < 8; }), await ph.js(() => __dev.sync.get().devices[0].s.t));
await drag(ph, D + '.dv-vol .progress', 0.7, 0.3);
ok('the volume', await pc.until(() => Math.abs(__dev.player.get().volume - 30) <= 3, 3000), (await state(pc)).vol);
await ph.click(`Shuffle on ${names[0]}`);
ok('shuffle', await pc.until(() => __dev.player.get().shuffle, 3000));
await pc.js((s) => __dev.P.addToQueue([s]), song(77));
await W(600);

// ---------- going on here, and back ----------
const a = await state(pc);
ok('"Go on here" on the phone', await ph.click('Go on here'));
ok('the same song plays on the phone', await ph.until((id) => __dev.player.get().playing && __dev.player.get().current.videoId === id, 6000, a.id));
ok('and stops on the computer', await pc.until(() => !__dev.player.get().playing, 4000));
await W(500);
const q = await state(ph);
ok('at the same place, with the same queue', Math.abs(q.t - a.t) < 6 && q.n === 40 && q.q === 1 && q.sh === true && q.title === 'study', { a, q });
ok('only once: nothing starts again by itself', (await W(1500), !(await state(pc)).playing && (await state(ph)).playing));
await ph.js(() => __dev.ui.set({ modal: null }));
await pc.js(() => __dev.ui.set({ modal: null }));
await W(700);
await pc.shot('pill');
ok('the computer says where it plays', await pc.js(() => !!document.querySelector('.dv-else.on')));
await pc.js(() => document.querySelector('.dv-pill').click());
await W(700);
await pc.shot('list');
await ph.js(() => __dev.openModal({ type: 'devices' }));
await W(900);
await ph.click('Move my music there');
ok('"Move my music there": back on the computer', await pc.until((id) => __dev.player.get().playing && __dev.player.get().current.videoId === id, 6000, a.id));
ok('and the phone stops', await ph.until(() => !__dev.player.get().playing, 4000));
await W(500);
await ph.shot('moved');

// ---------- playing here stops the other one ----------
await ph.js((l) => (__dev.ui.set({ modal: null }), __dev.P.playContext(l, 0, { type: 'playlist', id: 'VLy', playlistId: 'y', title: 'phone list' })), [song(50), song(51)]);
ok('a song started on the phone pauses the computer', await pc.until(() => !__dev.player.get().playing, 4000));
await W(1000);
ok('and the phone plays on', (await state(ph)).playing);

// ---------- one that's off ----------
await ph.js(() => __dev.P.seek(42));
await W(5200);
await ph.m.close();
ok('closing the phone is noticed', await pc.until(() => __dev.sync.get().devices[0]?.online === false, 5000));
await W(600);
await pc.shot('off');
await pc.click('Go on here');
ok('its music goes on from where it was', await pc.until(() => __dev.player.get().playing && __dev.player.get().current.title === 'Song 50', 5000));
await W(400);
const late = await state(pc);
ok('at about the right second', late.t > 40 && late.t < 62, late);

// ---------- after a restart, and a break ----------
await pc.m.reload({ waitUntil: 'networkidle0' });
ok('still linked after a restart', await pc.until(() => __dev.sync.get().linked && __dev.sync.get().link === 'on', 8000));
ok('and it still knows the phone', (await pc.js(() => __dev.sync.get().devices[0]?.name)) === names[1]);
if (own) {
  own.cut();
  await W(300);
  ok('a break: it comes back by itself', await pc.until(() => __dev.sync.get().link === 'on', 10000));
}
await pc.js(() => __dev.openModal({ type: 'devices' }));
await W(600);
await pc.click('Unlink this device');
await W(400);
await pc.shot('unlink');
await pc.click('Yes');
ok('unlinking', await pc.until(() => !__dev.sync.get().linked, 3000));
await W(700);
await pc.shot('unlinked');
if (own) console.log('the relay passed on', own.stats.messages, 'messages,', Math.round(own.stats.bytes / 1024), 'KB, and wrote', [...own.rooms.values()].reduce((n, r) => n + r.state.storage.writes, 0), 'times');
const real = [...new Set(errs)].filter((e) => !/WebSocket/.test(e));
ok('no page errors', !real.length, real.join(' | '));
console.log(bad ? `${bad} FAILED` : 'ALL GOOD');
await b.close();
own?.close();
process.exit(bad ? 1 : 0);
