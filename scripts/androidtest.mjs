// Uses the Android app on a real Android system (an emulator) and writes down what happens: pictures, logs, and checks.
// node scripts/androidtest.mjs <apk> <out folder>   (adb on the PATH, one device running)
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [apk, out] = process.argv.slice(2);
const PKG = 'com.tomocco.music';
fs.mkdirSync(out, { recursive: true });
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 1 << 28, timeout: 120000 });
const sh = (c) => { try { return adb('shell', c); } catch (e) { return String(e.stdout || e.message); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const shot = (name) => { try { fs.writeFileSync(path.join(out, `${String(++n).padStart(2, '0')}-${name}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 })); } catch (e) { console.log('no picture', e.message); } };
let bad = 0;
const check = (ok, what, more = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${what} ${more}`); if (!ok) bad++; return ok; };
const note = (what, v) => console.log(`     ${what}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);

// ---------- the pages inside the app ----------
let links = {};
async function connect() {
  const pid = sh(`pidof ${PKG}`).trim();
  if (!pid) return false;
  try { adb('forward', 'tcp:9333', `localabstract:webview_devtools_remote_${pid}`); } catch {}
  let list = [];
  for (let i = 0; i < 20; i++) {
    list = await fetch('http://127.0.0.1:9333/json').then((r) => r.json()).catch(() => []);
    if (list.length >= 2) break;
    await wait(500);
  }
  for (const k in links) links[k].ws.close();
  links = {};
  for (const t of list) {
    const k = t.url.startsWith('https://appassets') ? 'ui' : /youtube|google/.test(t.url) ? 'yt' : null;
    if (!k || links[k]) continue;
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
    const l = { ws, id: 0, w: new Map(), log: [] };
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) l.w.get(m.id)?.(m); else if (m.method === 'Runtime.exceptionThrown') l.log.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text); else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') l.log.push(m.params.args.map((a) => a.value ?? a.description).join(' ')); };
    links[k] = l;
    await send(k, 'Runtime.enable');
  }
  return list.map((t) => t.url);
}
const send = (k, method, params = {}) => new Promise((r, j) => { const l = links[k]; if (!l) return j(new Error('no page ' + k)); const id = ++l.id; const t = setTimeout(() => j(new Error('no answer from ' + k)), 45000); l.w.set(id, (m) => (clearTimeout(t), r(m))); l.ws.send(JSON.stringify({ id, method, params })); });
async function js(k, expression) {
  try {
    const m = await send(k, 'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    return m.result?.exceptionDetails ? 'ERROR ' + (m.result.exceptionDetails.exception?.description || m.result.exceptionDetails.text) : m.result?.result?.value;
  } catch (e) { return 'ERROR ' + e.message; }
}
/** Really touches the screen, at the middle of something on the page. */
async function tap(sel, i = 0) {
  const r = await js('ui', `(() => { const e = document.querySelectorAll(${JSON.stringify(sel)})[${i}]; if (!e) return null; const b = e.getBoundingClientRect(); return [(b.left + b.width / 2) * devicePixelRatio, (b.top + b.height / 2) * devicePixelRatio] })()`);
  if (!Array.isArray(r)) return check(false, 'something to tap: ' + sel, String(r));
  sh(`input tap ${Math.round(r[0])} ${Math.round(r[1])}`);
}
/** A sheet has arrived (the emulator draws slowly). */
async function settled(sel = '.np-sheet') {
  let was = null;
  for (let i = 0; i < 30; i++) { const y = await js('ui', `document.querySelector('${sel}')?.getBoundingClientRect().top`); if (y === was && Math.abs(y) < 1) return true; was = y; await wait(300); }
  return false;
}
const size = () => sh('wm size').match(/(\d+)x(\d+)/).slice(1).map(Number);
const session = () => { const d = sh('dumpsys media_session'); const at = d.indexOf(PKG); const s = at < 0 ? '' : d.slice(at, at + 2500); return { state: (s.match(/state=PlaybackState \{state=(?:[A-Z]+\()?(\d)/) || [])[1], pos: +(s.match(/position=(\d+)/) || [])[1], speed: (s.match(/speed=([\d.]+)/) || [])[1], meta: (s.match(/description=([^\n]*)/) || [])[1], active: /active=true/.test(s) }; };
const playing = () => js('ui', `(() => { const a = JSON.parse(localStorage.getItem('tm.player.session') || 'null'); return { t: document.querySelector('.mb-cell:nth-child(2) .t')?.textContent, line: document.querySelector('.mb-line')?.style.transform } })()`);

// ---------- start ----------
// the test phone's own home screen can freeze on a slow machine and cover everything
sh('settings put global hide_error_dialogs 1');
sh('am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS');
adb('install', '-r', '-g', apk);
sh('appops set com.tomocco.music REQUEST_INSTALL_PACKAGES allow');
note('WebView', sh('dumpsys webviewupdate').match(/Current WebView package[^\n]*/)?.[0] || '?');
sh('settings put global window_animation_scale 1');
adb('logcat', '-c');
sh(`am start -W -n ${PKG}/.MainActivity`);
await wait(1500);
shot('start');
let urls;
for (let i = 0; i < 15 && !(links.ui && links.yt); i++) { urls = await connect(); if (!(links.ui && links.yt)) await wait(2000); }
note('pages', urls);
check(!!links.ui, 'the screens are there');
check(!!links.yt, 'the hidden player page is there');
note('bridge', await js('ui', 'typeof window.tm + " phone=" + window.tm?.phone + " " + document.documentElement.className'));
let auth;
for (let i = 0; i < 40; i++) { auth = await js('ui', 'window.tm.authState()'); if (auth && auth.loggedIn !== null) break; await wait(1000); }
note('sign-in state', auth);
check(auth?.loggedIn === false && !auth.offline && !auth.error, 'YouTube Music answered: not signed in');
shot('signin');
note('player page', await js('yt', `({ url: location.href, ua: navigator.userAgent, tm: window.__tm?.version, call: typeof window.__tmCall, client: window.ytcfg?.get?.('INNERTUBE_CONTEXT_CLIENT_NAME') + ' ' + window.ytcfg?.get?.('INNERTUBE_CLIENT_VERSION'), app: !!document.querySelector('ytmusic-app'), mp: !!document.querySelector('#movie_player'), size: [innerWidth, innerHeight], vis: document.visibilityState, title: document.title })`));
note('insets', await js('ui', `getComputedStyle(document.documentElement).getPropertyValue('--sat') + ' ' + getComputedStyle(document.documentElement).getPropertyValue('--sab') + ' ' + innerWidth + 'x' + innerHeight + ' @' + devicePixelRatio`));

// ---------- the library's data path, without an account ----------
const home = await js('ui', `window.tm.api('browse', { browseId: 'FEmusic_home' }).then((r) => Object.keys(r).join() + ' ' + JSON.stringify(r).length)`);
check(/contents/.test(String(home)), 'YouTube Music answers questions from the app', String(home).slice(0, 200));

// ---------- Google's sign-in page ----------
await js('ui', 'void window.tm.login()');
await wait(9000);
shot('google-signin');
note('front window', sh('dumpsys activity activities').match(/topResumedActivity[^\n]*/)?.[0] || '');
check(/PageActivity/.test(sh('dumpsys activity activities').match(/topResumedActivity[^\n]*/)?.[0] || ''), 'the sign-in window opened');
const all = await fetch('http://127.0.0.1:9333/json').then((r) => r.json()).catch(() => []);
note('sign-in page', all.filter((t) => t.url.includes('accounts.google')).map((t) => t.title + ' ' + t.url.slice(0, 80)));
const top = () => sh('dumpsys activity activities').match(/topResumedActivity[^\n]*/)?.[0] || '';
let backs = 0;
while (/PageActivity/.test(top()) && backs < 6) { sh('input keyevent 4'); backs++; await wait(1800); }
check(/MainActivity/.test(top()), 'back closes the sign-in window', `after ${backs}`);

// ---------- a song from YouTube Music, not signed in ----------
await js('ui', `(window.__seen = [], window.tm.onYtmEvent((e) => window.__seen.push(e)), 1)`);
note('load', await js('ui', `window.tm.cmd('load', 'lYBUbBu4W08', { title: 'test' }, 0)`));
await wait(12000);
const st = await js('ui', `(() => { const s = window.__seen.filter((e) => e.type === 'status').map((e) => e.data); const l = s.at(-1); return { n: s.length, first: s[0]?.time, last: l && { state: l.state, time: l.time, dur: l.duration, ad: l.ad }, other: window.__seen.filter((e) => e.type !== 'status').slice(0, 5) } })()`);
note('YouTube song', st);
note('its element', await js('yt', `(() => { const v = document.querySelector('video'); return v ? { t: v.currentTime, paused: v.paused, ready: v.readyState, err: v.error?.code, vol: v.volume, muted: v.muted } : 'none' })()`));
note('what YouTube says', await js('yt', `document.querySelector('#movie_player')?.getPlayerResponse?.()?.playabilityStatus?.status + ' ' + (document.querySelector('#movie_player')?.getPlayerResponse?.()?.playabilityStatus?.reason || '')`));
if (st?.last?.time > 3) {
  note('audio focus', sh('dumpsys audio').match(/Audio Focus stack[\s\S]{0,900}/)?.[0]);
  sh('input keyevent 3');
  const a = (await js('yt', `document.querySelector('video').currentTime`));
  await wait(15000);
  const b = (await js('yt', `document.querySelector('video').currentTime`));
  check(b - a > 12, 'YouTube song plays on in the background', `${a} -> ${b}`);
  sh('input keyevent 26'); await wait(15000);
  const c = (await js('yt', `document.querySelector('video').currentTime`));
  check(c - b > 12, 'and with the screen off', `${b} -> ${c}`);
  sh('input keyevent 224'); sh('wm dismiss-keyguard'); await wait(1000);
  sh(`am start -n ${PKG}/.MainActivity`); await wait(1500);
}
await js('ui', `window.tm.cmd('stop')`);

// ---------- your own files ----------
await js('ui', `[...document.querySelectorAll('button')].find((b) => /own files/.test(b.textContent))?.click()`);
await wait(2500);
shot('own-files');
const list = await js('ui', `window.tm.localList().then((l) => ({ n: l.tracks.length, first: l.tracks[0], folders: l.folders }))`);
note('files', list);
check(list?.n >= 3, 'your files are found');
if (process.env.PART === 'new') { await newer(); finish(); }
if (process.env.PART === 'sync') { await together(); finish(); }
await tap('.tl-row .t', 0);
await wait(3500);
shot('playing');
const s1 = session();
note('media session', s1); note('screen', await playing());
check(s1.state === '3', 'Android knows music is playing');
note('audio focus', sh('dumpsys audio').match(/Audio Focus stack[\s\S]{0,900}/)?.[0]);
await tap('.minibar .mb-cell:nth-child(2) .t');
check(await settled(), 'the player slides up');
shot('player');
check((await js('ui', `getComputedStyle(document.querySelector('.np-sheet')).visibility`)) === 'visible', 'tapping the bar opens the player');
// seek: drag along the bar, from the screen's edge
await wait(1500);
const bar = await js('ui', `(() => { const b = document.querySelector('.np-seek .progress').getBoundingClientRect(); return [b.left, b.top + b.height / 2, b.width].map((x) => x * devicePixelRatio) })()`);
await js('ui', `window.__fingers = []; for (const t of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'touchcancel']) window.addEventListener(t, (e) => window.__fingers.push(t.slice(5) + ' ' + Math.round(e.clientX) + ',' + Math.round(e.clientY) + ' ' + (e.target.className || e.target.tagName)), true); 1`);
const t0 = await js('ui', `document.querySelector('.np-times span')?.textContent`);
sh(`input swipe ${Math.round(bar[0] + 10)} ${Math.round(bar[1])} ${Math.round(bar[0] + bar[2] * 0.6)} ${Math.round(bar[1])} 700`);
await wait(1500);
const s2 = session();
const t2 = await js('ui', `document.querySelector('.np-times span')?.textContent`);
const sec = (t) => { const [m, x] = String(t).split(':'); return m * 60 + +x; };
if (!check(sec(t2) >= 14 && sec(t2) <= 20 && s2.pos > 13000, 'dragging the seek bar, from the very edge', `${t0} -> ${t2} ${JSON.stringify(s2)}`)) note('kept free', sh('dumpsys window').match(/[^\n]*xclusion[^\n]*/g)?.slice(0, 6)), note('fingers', [bar, await js('ui', 'window.__fingers')]);
shot('after-seek');
if (process.env.QUICK) { fs.writeFileSync(path.join(out, 'logcat.txt'), adb('logcat', '-d', '-v', 'time')); process.exit(0); }
await tap('.np-pill'); await wait(2500); shot('beat');
sh('input keyevent 4'); await wait(900);
await tap('.np-more .icon-btn', 2); await wait(1200); shot('queue');
sh('input keyevent 4'); await wait(900);
// home: plays on, next song by itself
sh('input keyevent 3'); await wait(1500);
sh('cmd statusbar expand-notifications'); await wait(5000); shot('notification');
sh('cmd statusbar collapse'); await wait(500);
const before = session();
sh('input keyevent 26');
await wait(28000);
const after = session();
check(after.state === '3' && after.meta !== before.meta, 'screen off: it goes on to the next song by itself', `${before.meta} -> ${after.meta}`);
sh('input keyevent 224'); await wait(1500); shot('lockscreen');
sh('wm dismiss-keyguard'); sh('input keyevent 82'); await wait(1000);
// headset / lock screen buttons
sh('cmd media_session dispatch pause'); await wait(1200);
check(session().state === '2', 'pause from outside');
sh('cmd media_session dispatch play'); await wait(1500);
check(session().state === '3', 'play from outside');
const m0 = session().meta;
sh('cmd media_session dispatch next'); await wait(2000);
check(session().meta !== m0 && session().state === '3', 'next from outside', session().meta);
sh('cmd media_session dispatch pause'); await wait(1000);
note('own service', sh(`dumpsys activity services ${PKG}`).match(/isForeground=[^\n]*/)?.[0]);
// a call comes in, and ends
sh('cmd media_session dispatch play'); await wait(1500);
adb('emu', 'gsm', 'call', '5551234'); await wait(5000);
shot('call'); check(session().state === '2', 'a call pauses it', JSON.stringify(session()));
adb('emu', 'gsm', 'cancel', '5551234'); await wait(5000);
check(session().state === '3', 'after the call it goes on', JSON.stringify(session()));
// headphones pulled out
sh('am broadcast -a android.media.AUDIO_BECOMING_NOISY'); await wait(1200);
note('headphones out (only Android itself may say so, so this may be refused)', session().state);
sh('cmd media_session dispatch pause'); await wait(800);
// swiped away while it plays
sh('cmd media_session dispatch play'); await wait(1200);
note('taken away', sh(`am stack remove ${(sh('dumpsys activity activities').match(/com\.tomocco\.music\/\.MainActivity t(\d+)/) || [])[1]}`));
await wait(3000);
check(!/MainActivity/.test(sh('dumpsys activity activities')), 'its window is gone');
const s3 = session();
check(s3.state === '3', 'swiped away from the recent apps: plays on', JSON.stringify(s3));
sh(`am start -n ${PKG}/.MainActivity`); await wait(2500); shot('opened-again');
await connect();
check(!!(await playing())?.t, 'opened again: the same screens, the same song', JSON.stringify(await playing()));
// back: closes things, then leaves the app without stopping it
sh('input keyevent 4'); await wait(500); sh('input keyevent 4'); await wait(500); sh('input keyevent 4'); await wait(1500);
note('after back', sh('dumpsys activity activities').match(/topResumedActivity[^\n]*/)?.[0] || '');
check(session().state === '3', 'back leaves the app, the music goes on');
sh('cmd media_session dispatch pause');
// a long time with the screen off, in Android's deepest sleep: the queue must go on by itself
sh(`am start -n ${PKG}/.MainActivity`); await wait(1500); await connect();
await js('ui', `void window.__openPlayer()`); await settled();
await tap('.np-ctl .icon-btn', 3); await wait(900);
check(await js('ui', `document.querySelectorAll('.np-ctl .icon-btn')[3].classList.contains('on')`), 'repeat is on');
sh('cmd media_session dispatch play'); await wait(800);
sh('input keyevent 26'); sh('dumpsys battery unplug'); sh('dumpsys deviceidle force-idle'); await wait(1000);
const heard = [];
for (let i = 0; i < 26; i++) { const s = session(); heard.push(`${(s.meta || '').split(',')[0]}${s.state === '3' ? '' : ' (stopped)'}`); await wait(15000); }
note('heard', heard);
check(new Set(heard).size === 4 && !heard.some((x) => /stopped/.test(x)), '6 minutes with the screen off: every song followed the last');
sh('dumpsys deviceidle unforce'); sh('dumpsys battery reset'); sh('input keyevent 224'); sh('wm dismiss-keyguard'); await wait(1000);
await connect();
await js('ui', `void window.__back()`); await wait(700);
sh('cmd media_session dispatch pause');
// on its side, and with the keyboard
sh(`am start -n ${PKG}/.MainActivity`); await wait(1000);
sh('settings put system accelerometer_rotation 0'); sh('settings put system user_rotation 1'); await wait(2500); shot('landscape');
sh('settings put system user_rotation 0'); await wait(2000);
await tap('.tabs button', 2); await wait(1200); await tap('.ptop input'); await wait(2500); shot('keyboard');
note('with keyboard', await js('ui', `innerHeight + ' ' + document.querySelector('.minibar')?.getBoundingClientRect().bottom`));
sh('input keyevent 4'); await wait(800);
// no internet
sh('svc wifi disable'); sh('svc data disable'); sh('cmd connectivity airplane-mode enable'); await wait(2500);
sh(`am force-stop ${PKG}`); sh(`am start -n ${PKG}/.MainActivity`); await wait(9000); shot('no-internet');
await connect();
note('no internet', await js('ui', 'window.tm.authState()'));
check((await js('ui', `document.body.innerText`))?.includes?.('No internet'), 'without internet it opens on your own files');
sh('cmd connectivity airplane-mode disable'); sh('svc wifi enable'); sh('svc data enable');
finish();
function finish() {
for (const k in links) note('errors in ' + k, links[k].log.slice(0, 12));
fs.writeFileSync(path.join(out, 'logcat.txt'), adb('logcat', '-d', '-v', 'time'));
fs.writeFileSync(path.join(out, 'trouble.txt'), sh(`run-as ${PKG} cat files/trouble.log`));
const crash = fs.readFileSync(path.join(out, 'logcat.txt'), 'utf8').split('\n').filter((l) => /FATAL EXCEPTION|ANR in com.tomocco/.test(l));
check(!crash.length, 'no crashes', crash.join(' / '));
note('written down by the app', fs.readFileSync(path.join(out, 'trouble.txt'), 'utf8').slice(0, 2500));
console.log(bad ? `${bad} problem(s)` : 'all good');
process.exit(0);
process.exit(0);
}

/** Vibe playlists, the next song got ready (and not over mobile data), history. The lists are YouTube Music's real answers; the songs are a stand-in. */
/** Your devices: the phone and a made-up computer (scripts/partner.mjs), through a relay on this machine. */
async function together() {
  const { host } = await import('./relayhost.mjs');
  const { partner } = await import('./partner.mjs');
  const until = async (f, secs = 15) => { for (let i = 0; i < secs * 4; i++) { const v = await f(); if (v && !String(v).startsWith('ERROR')) return v; await wait(250); } return null; };
  const relay = await host(8799);
  adb('reverse', 'tcp:8799', 'tcp:8799');
  const { FAKE } = await import('./standin.mjs');
  await send('yt', 'Page.enable');
  await send('yt', 'Page.addScriptToEvaluateOnNewDocument', { source: FAKE });
  await js('ui', `(localStorage.setItem('tm.relay', 'ws://127.0.0.1:8799'), setTimeout(() => location.reload(), 50), 1)`);
  await wait(4000);
  await js('ui', 'void window.tm.reloadPlayer()');
  check(await until(() => js('yt', '!!(window.__fake && window.__tm && document.querySelector("#movie_player")?.loadVideoById)'), 60), 'the stand-in player is there');
  await wait(3000);
  const click = (text) => js('ui', `(() => { const b = [...document.querySelectorAll('.modal button')].reverse().find((x) => x.textContent.trim() === ${JSON.stringify(text)} || x.getAttribute('aria-label') === ${JSON.stringify(text)}); b?.scrollIntoView({ block: 'nearest' }); b?.click(); return !!b; })()`);
  const has = (code) => until(() => js('ui', code));
  await has(`!!document.querySelector('.tabs button')`); await wait(1500);
  await tap('.tabs button', 0); await wait(1000);
  await has(`!!document.querySelector('.ptop [aria-label="Settings"]')`);
  await js('ui', `document.querySelector('.ptop [aria-label="Settings"]').click()`); await wait(1500); shot('settings');
  check(await click('Open'), 'Settings has "Your devices"'); await wait(1200); shot('start');
  await click('Show a code');
  const code = await has(`document.querySelector('.dv-code')?.getAttribute('aria-label')?.replace(/ /g, '')`);
  await wait(900); shot('code');
  const pc = await partner('ws://127.0.0.1:8799', code, { name: 'Made-up PC', kind: 'pc' });
  if (!check(!!pc, 'the phone and the computer link up', pc?.other)) return note('errors', links.ui?.log.slice(-5));
  await wait(3000); shot('linked');
  check(await until(() => pc.seen().online), 'the computer sees the phone');
  const list = (k) => Array.from({ length: 12 }, (_, i) => ({ videoId: `${k}${i}xxxxxxxxxx`.slice(0, 11), title: `${k} song ${i}`, artists: [{ name: 'Somebody' }], durationSec: 90 }));
  const mine = { current: list('pc')[3], from: 'context', context: { type: 'playlist', id: 'VLq', playlistId: 'q', title: 'From the PC' }, contextTracks: list('pc'), order: [...Array(12).keys()], pos: 3, userQueue: [], shuffle: false, repeat: 'off', time: 31 };
  pc.play(mine);
  await wait(1500); shot('sees');
  check(await has(`/pc song 3/.test(document.querySelector('.dv-card.plays')?.textContent)`), 'the phone sees what plays on the computer');
  await click('Pause on Made-up PC');
  check(await until(() => pc.asked.some((x) => x.a === 'pause')), 'and can pause it', pc.asked.map((x) => x.a));
  pc.play(mine);
  await wait(600);
  await click('Go on here');
  const now = () => js('yt', `({ id: window.__fake.id, st: window.__fake.st, t: document.querySelector('#movie_player').getCurrentTime() })`);
  check(await until(async () => { const x = await now(); return x?.id === mine.current.videoId && x.st === 1 && x.t > 30 && x.t < 45; }), 'the music of the computer goes on on the phone, at the same place', await now());
  check(await until(() => pc.told('mine')), 'and the computer hears it has to stop');
  await wait(1200); shot('here');
  check(await until(() => pc.seen().s?.p && pc.seen().s.v.id === mine.current.videoId), 'the computer sees the phone playing');
  // the phone in a pocket: home screen, screen off
  sh('input keyevent 4'); await wait(900); shot('playing');
  sh('input keyevent 3'); await wait(1500); sh('input keyevent 223'); await wait(45000);
  const t1 = pc.seen();
  note('with the screen off for 45 s', { online: t1.online, last: t1.s && { p: t1.s.p, t: t1.s.t, ago: Date.now() - t1.s.rt } });
  pc.ask('next');
  check(await until(() => pc.seen().s?.v.id === mine.contextTracks[4].videoId), 'next, from the computer, with the phone’s screen off', pc.seen().s?.v);
  pc.ask('pause');
  check(await until(() => pc.seen().s?.p === false), 'pause too');
  await wait(60000);
  note('a minute after that', { online: pc.seen().online });
  pc.ask('play');
  check(await until(() => pc.seen().s?.p === true, 10), 'and play, a minute later');
  sh('input keyevent 224'); sh('wm dismiss-keyguard'); await wait(800);
  sh(`am start -n ${PKG}/.MainActivity`); await wait(2000); shot('back');
  check(await until(() => pc.seen().online), 'back in front: still linked');
  const x = await pc.take();
  check(x?.contextTracks?.length === 12 && x.current.videoId === mine.contextTracks[4].videoId, 'the computer can go on with the music of the phone', x && { t: x.time, n: x.contextTracks.length });
  pc.say('mine');
  check(await until(async () => (await now())?.st === 2), 'then the phone stops', await now());
  pc.give({ ...mine, pos: 7, current: mine.contextTracks[7], time: 12 });
  check(await until(async () => { const y = await now(); return y?.id === mine.contextTracks[7].videoId && y.st === 1; }), 'and the computer can move its music to the phone', await now());
  pc.close();
  relay.close();
}
async function newer() {
  const until = async (k, code, secs = 30) => {
    for (let i = 0; i < secs * 2; i++) { const v = await js(k, code); if (v && !String(v).startsWith('ERROR')) return v; await wait(500); }
    return null;
  };
  const count = (sel) => `document.querySelectorAll('${sel}').length`;
  await tap('.tabs button', 1); await until('ui', count('.explore-tile')); await wait(1200); shot('explore');
  const at = await js('ui', `[...document.querySelectorAll('.explore-tile')].findIndex((e) => e.textContent.includes('vibe'))`);
  await tap('.explore-tile', at); await until('ui', count('.vibe-box')); await wait(900); shot('vibe');
  await tap('.vibe-box input'); await wait(1200);
  await send('ui', 'Input.insertText', { text: 'rainy night lofi' }); await wait(500); shot('vibe-typed');
  const t0 = Date.now();
  await tap('.vibe-box .pill-btn'); await wait(350); shot('vibe-making');
  const made = await until('ui', count('.vibe-made .tl-row'), 40);
  check(made >= 20, 'a few words make a playlist, with what YouTube Music really answers', `${made} songs in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await wait(1800); shot('vibe-made');
  note('songs', await js('ui', `[...document.querySelectorAll('.vibe-made .tl-row')].slice(0, 8).map((e) => e.querySelector('.t').textContent + ' / ' + e.querySelector('.s')?.textContent)`));

  // the stand-in player (YouTube plays nothing here without signing in)
  const { FAKE } = await import('./standin.mjs');
  await send('yt', 'Page.enable');
  await send('yt', 'Page.addScriptToEvaluateOnNewDocument', { source: FAKE });
  await js('ui', 'void window.tm.reloadPlayer()');
  await wait(4000);
  check(await until('yt', '!!(window.__fake && window.__tm && document.querySelector("#movie_player")?.loadVideoById)', 60), 'the stand-in player is there', String(await js('yt', 'location.href + " " + window.__tm?.version')));
  await wait(3000);
  const ready = () => js('yt', 'window.__fake.ready.map((x) => x[1])');
  const loads = () => js('yt', 'window.__fake.loads.map((x) => x[1])');
  const net = () => js('ui', 'navigator.connection?.type');
  note('connection', await net());
  await tap('.vibe-acts .play-btn');
  check(await until('yt', 'window.__fake.st === 1', 20), 'it plays', await loads());
  await wait(9000); shot('vibe-playing');
  const r1 = await ready();
  check(r1?.length === 1, 'on Wi-Fi the next song is got ready', r1);
  sh('cmd media_session dispatch next'); await wait(2500);
  check((await loads())?.at(-1) === r1?.[0], 'and that one plays next', await loads());
  await wait(8000);
  const n1 = (await ready())?.length;

  sh('svc data enable'); sh('settings put global mobile_data_always_on 1'); await wait(5000); sh('svc wifi disable');
  for (let i = 0; i < 45 && (await net()) !== 'cellular'; i++) await wait(1000);
  note('connection', await net());
  sh('cmd media_session dispatch next'); await wait(11000);
  const n2 = (await ready())?.length;
  if ((await net()) === 'cellular') check(n2 === n1, 'over mobile data nothing is loaded ahead', `${n1} then ${n2}`);
  else note('no mobile data on this test phone', `${n1} then ${n2}`);

  await tap('.tabs button', 0); await wait(1200);
  await js('ui', `document.querySelector('.ptop [aria-label="Settings"]')?.click()`); await wait(1800);
  await js('ui', `[...document.querySelectorAll('.setting b')].find((e) => e.textContent === 'Load the next song early')?.scrollIntoView({ block: 'center' })`); await wait(900); shot('settings');
  const choice = `[...document.querySelectorAll('.setting')].find((e) => e.querySelector('b')?.textContent === 'Load the next song early')?.querySelector('select')`;
  check((await js('ui', `${choice}?.value`)) === 'wifi', 'the setting says "Only on Wi-Fi" from the start');
  await js('ui', `(() => { const s = ${choice}; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'on'); s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`); await wait(7000);
  check((await ready())?.length > n2, '"Always" loads ahead over mobile data too', await net());
  await js('ui', `(() => { const s = ${choice}; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, 'off'); s.dispatchEvent(new Event('change', { bubbles: true })); return 1; })()`);
  sh('input keyevent 4'); await wait(1200);
  sh('svc wifi enable'); for (let i = 0; i < 20 && (await net()) !== 'wifi'; i++) await wait(1000);
  const n3 = (await ready())?.length;
  sh('cmd media_session dispatch next'); await wait(12000);
  check((await ready())?.length === n3, '"Never" loads nothing ahead, on Wi-Fi either', await net());

  await tap('.tabs button', 3); await until('ui', count('.lib-item')); await wait(1000); shot('library');
  await tap('.lib-item[title="History"]');
  const rows = await until('ui', count('.hist-day .tl-row'), 20); await wait(900); shot('history');
  check(rows >= 2, 'the history lists what was played', `${rows} ${await js('ui', `document.querySelector('.hist-head p')?.textContent`)}`);
  await tap('.minibar .mb-cell:nth-child(2) .t'); await settled(); await wait(600); shot('player');
  await js('ui', `document.querySelector('.np-sheet [aria-label="Queue"]')?.click()`); await wait(1800); shot('queue');
  const tall = await js('ui', `Math.round(document.querySelector('.queue-sheet').getBoundingClientRect().top)`);
  await tap('.queue .seg button', 1); await until('ui', count('.queue-scroll:not([style*="none"]) .q-row'), 10); await wait(900); shot('queue-history');
  check((await js('ui', count('.queue-scroll:not([style*="none"]) .q-row'))) >= 2, 'and so does the tab next to the queue');
  check(Math.abs((await js('ui', `Math.round(document.querySelector('.queue-sheet').getBoundingClientRect().top)`)) - tall) < 2, 'the sheet keeps its height between the tabs', tall);
  sh('input keyevent 4'); await wait(900); sh('input keyevent 4'); await wait(1200);
  check(/MainActivity/.test(top()), 'back closes them one by one');
}
