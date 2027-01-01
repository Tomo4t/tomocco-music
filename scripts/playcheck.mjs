// Real songs in the real app, signed out (as close to "no Premium" as a test machine gets): does the music ever stop by itself?
//   npx vite build && node scripts/playcheck.mjs <out> <minutes> <blockAds: on|off> <soak|hops>
// soak: nobody touches anything. hops: each song plays 80 s, then jumps to just before its end (many changes of song).
import { spawn } from 'child_process';
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const [, , outArg = 'play', mins = '10', block = 'on', mode = 'soak', dir = '.'] = process.argv;
const out = path.resolve(outArg);
fs.mkdirSync(out, { recursive: true });
const ud = path.join(path.dirname(out), 'playcheck-data');
const bin = createRequire(import.meta.url)('electron');
const t0 = Date.now();
const log = [];
const say = (...a) => {
  const l = `${((Date.now() - t0) / 1000).toFixed(0).padStart(5)}s ${a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}`;
  console.log(l);
  log.push(l);
  fs.writeFileSync(path.join(out, 'log.txt'), log.join('\n') + '\n');
};
let text = '';
const app = spawn(bin, [path.resolve(dir), '--remote-debugging-port=9333', '--user-data-dir=' + ud, '--mute-audio'], { env: { ...process.env, TM_DEBUG: '1', TM_NO_AUTORESTART: '1', TM_NO_UPDATES: '1' } });
app.stdout.on('data', (d) => (text += d));
app.stderr.on('data', (d) => (text += d));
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
      const cmd = (method, params = {}) => Promise.race([new Promise((r) => (wait.set(++id, r), ws.send(JSON.stringify({ id, method, params })))), W(20000)]);
      const ev = async (expression) => {
        const x = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        return x?.exceptionDetails ? 'ERR ' + (x.exceptionDetails.exception?.description || '').slice(0, 300) : x?.result?.value;
      };
      ev.cmd = cmd;
      return ev;
    }
    await W(1000);
  }
  throw new Error('no window');
}
// in YouTube's page, before its own code: who pauses the song, which questions are put over it, what comes along with a song
const SPY = `(() => {
  const P = (window.__pc = { ev: [], say(k, d) { this.ev.push([Date.now(), k, d]); if (this.ev.length > 400) this.ev.shift(); } });
  const pause = HTMLMediaElement.prototype.pause;
  HTMLMediaElement.prototype.pause = function () {
    if (!this.paused) P.say('pause()', (new Error().stack || '').split('\\n').slice(2, 9).map((l) => l.trim().replace(/https?:[^ )]*\\//, '')).join(' < '));
    return pause.call(this);
  };
  const seen = new WeakSet();
  const look = () => {
    for (const el of document.querySelectorAll('ytmusic-you-there-renderer, ytmusic-popup-container > *, tp-yt-paper-dialog, yt-notification-action-renderer, ytmusic-mealbar-promo-renderer, [class*=enforcement], ytmusic-player-error-message-renderer')) {
      const shown = el.getClientRects().length > 0;
      if (shown && !seen.has(el)) (seen.add(el), P.say('over the page', el.tagName.toLowerCase() + ': ' + (el.innerText || '').replace(/\\s+/g, ' ').slice(0, 220)));
      if (!shown) seen.delete(el);
    }
  };
  setInterval(look, 500);
})()`;
const fails = [];
try {
  const main = await page((u) => u.endsWith('index.html'));
  let yt = await page((u) => u.startsWith('https://music.youtube.com') || u.startsWith('https://consent.'));
  await yt.cmd('Page.enable');
  await yt.cmd('Page.addScriptToEvaluateOnNewDocument', { source: SPY });
  await yt.cmd('Page.reload');
  await W(15000);
  say('youtube page:', await yt('location.href.split("?")[0] + " | " + document.title'), 'tm:', await yt('typeof window.__tm'));
  for (let i = 0; i < 20 && (await yt('!!(window.__tm && document.querySelector("#movie_player")?.getPlayerState)')) !== true; i++) await W(2000);
  const lists = await yt(`(async () => {
    const j = await window.__tm.api('next', { videoId: 'kJQP7kiw5Fk', playlistId: 'RDAMVMkJQP7kiw5Fk', isAudioOnly: true });
    const out = []; const walk = (o) => { if (!o || typeof o !== 'object') return; const r = o.playlistPanelVideoRenderer; if (r?.videoId && !out.some((x) => x.videoId === r.videoId)) out.push({ videoId: r.videoId, title: r.title?.runs?.[0]?.text || r.videoId, artists: [{ name: r.shortBylineText?.runs?.[0]?.text || '' }], durationSec: (r.lengthText?.runs?.[0]?.text || '').split(':').reduce((a, b) => a * 60 + +b, 0) }); for (const k in o) walk(o[k]); };
    walk(j); return JSON.stringify(out);
  })()`);
  const songs = String(lists).startsWith('[') ? JSON.parse(lists) : [];
  say('songs:', songs.length, songs.slice(0, 3).map((x) => x.title), songs.length ? '' : String(lists).slice(0, 300));
  // how YouTube's own code decides to ask "are you still there?"
  say('their code on "you there":', await yt(`(async () => {
    const got = []; for (const s of [...document.scripts].map((x) => x.src).filter((x) => x && new URL(x).hostname === 'music.youtube.com')) { try { const t = await (await fetch(s)).text(); for (const m of t.matchAll(/youThere|lactThreshold|you-there/gi)) { if (!got.length || m.index - got[got.length - 1].i > 350 || got[got.length - 1].s !== s) got.push({ s, i: m.index, t: t.slice(Math.max(0, m.index - 160), m.index + 380) }); } } catch (e) { got.push({ s, i: 0, t: String(e) }); } }
    return JSON.stringify(got.slice(0, 24).map((g) => g.s.split('/').pop().slice(0, 30) + ' @' + g.i + ': ' + g.t));
  })()`).then((x) => (fs.writeFileSync(path.join(out, 'you-there.txt'), String(x).startsWith('[') ? JSON.parse(x).join('\n\n----\n\n') : String(x)), String(x).length + ' characters, in you-there.txt')));
  // the app's own queue, through its own saved session: the whole way from one song to the next is the app's
  const tracks = songs.slice(0, 50).map((t, i) => ({ ...t, _uid: i + 1, available: true }));
  await main(`localStorage.setItem('tm.player.session', ${JSON.stringify(JSON.stringify({ current: tracks[0], from: 'context', context: { type: 'mix', id: 'check', title: 'Check' }, contextTracks: tracks, order: tracks.map((_, i) => i), pos: 0, userQueue: [], time: 0 }))}); localStorage.removeItem('tm.player.place'); sessionStorage.setItem('tm.files', '1'); 1`);
  const sk = await main(`Object.keys(localStorage).join()`);
  await main.cmd('Page.reload');
  await W(5000);
  await main(`tm.cmd('blockAds', ${block === 'on'})`);
  say('app:', await main('document.body.innerText.replace(/\\s+/g, " ").slice(0, 160)'), '| kept:', sk);
  say('press play:', await main(`(() => { const b = document.querySelector('.pb-play'); if (!b) return 'no button'; b.click(); return b.title; })()`));
  let ended = 0;
  let last = null;
  let quiet = 0;
  let stops = 0;
  let pressed = 0;
  let evAt = 0;
  let songAt = Date.now();
  let hopped = null;
  let heardS = 0;
  let adS = 0;
  const asked = new Set();
  const until = Date.now() + Number(mins) * 60000;
  while (Date.now() < until) {
    await W(1000);
    const s = JSON.parse((await yt(`JSON.stringify((() => { const p = document.querySelector('#movie_player'); const v = document.querySelector('video'); const r = p?.getPlayerResponse?.() || {}; return { id: p?.getVideoData?.()?.video_id, st: p?.getPlayerState?.(), t: +(v?.currentTime || 0).toFixed(1), d: Math.round(p?.getDuration?.() || 0), paused: v?.paused, ad: !!p?.classList.contains('ad-showing'), ok: r.playabilityStatus?.status, why: r.playabilityStatus?.reason, keys: Object.keys(r).join(), msg: r.messages && JSON.stringify(r.messages).slice(0, 1500), ev: (window.__pc?.ev || []).filter((e) => e[0] > ${evAt}) }; })())`)) || '{}');
    const ui = await main(`(() => { const b = document.querySelector('.pb-play'); return (b?.title || '?') + '|' + (document.querySelector('.toast, .toasts')?.innerText || '').replace(/\\s+/g, ' ').slice(0, 120); })()`);
    for (const e of s.ev || []) {
      evAt = Math.max(evAt, e[0]);
      say('   ', e[1], e[2]);
    }
    if (s.id !== last?.id) {
      songAt = Date.now();
      say(`song ${s.id} ${s.ok || ''} ${s.why || ''} length ${s.d}`);
      if (last) ended++;
    }
    if (s.id && !asked.has(s.id) && s.ok) (asked.add(s.id), asked.size <= 3 && say('    what came along:', s.keys), s.msg && say('    messages:', s.msg));
    if (last && (s.st !== last.st || s.ad !== last.ad || ui !== last.ui)) say(`  state ${s.st}${s.ad ? ' AD' : ''} at ${s.t} of ${s.d}, button says ${ui}`);
    if (s.st === 1 && !s.ad && s.t !== last?.t) heardS++;
    if (s.ad) adS++;
    quiet = last && s.id === last.id && Math.abs(s.t - last.t) < 0.05 ? quiet + 1 : 0;
    if (quiet === 45) {
      stops++;
      say('STOPPED', { song: s.id, at: s.t, of: s.d, state: s.st, ad: s.ad, button: ui }, '| player says:', await yt(`JSON.stringify({ shown: [...document.querySelectorAll('ytmusic-popup-container *')].filter((e) => e.getClientRects().length && e.children.length === 0 && e.innerText).map((e) => e.innerText).slice(0, 12), tm: window.__tm?.cmd('status') })`));
      const shot = await yt.cmd('Page.captureScreenshot', { format: 'jpeg', quality: 60 });
      if (shot?.data) fs.writeFileSync(path.join(out, `stop-${stops}.jpg`), Buffer.from(shot.data, 'base64'));
    }
    // someone notices after two minutes and presses play again
    if (quiet === 120 && pressed++ < 6) say('press play again:', await main(`(() => { const b = document.querySelector('.pb-play'); b.click(); return b.title; })()`));
    if (mode === 'hops' && s.id && hopped !== s.id + songAt && s.st === 1 && !s.ad && s.t > 78 && s.d > 110) {
      hopped = s.id + songAt;
      await yt(`window.__tm.cmd('seek', ${s.d - 9})`);
    }
    last = { ...s, ui };
  }
  say('RESULT', { mode, block, minutes: mins, songs: ended + 1, 'seconds heard': heardS, 'seconds of ads': adS, stops });
} catch (e) {
  fails.push(e);
  say('FAIL', e.stack);
}
try {
  const f = path.join(ud, 'trouble.log');
  if (fs.existsSync(f)) fs.copyFileSync(f, path.join(out, 'trouble.txt'));
} catch {}
fs.writeFileSync(path.join(out, 'app.txt'), text.slice(-20000));
app.kill();
await W(1500);
process.exit(fails.length ? 1 : 0);
