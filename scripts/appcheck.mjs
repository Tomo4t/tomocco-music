// The app itself (not just its pages in a browser) on Windows or a Mac: the whole-screen show over a real desktop,
// a few looks, the new settings kept after a restart, and how many frames come. Pictures go in <out>.
//   npx vite build && node scripts/appcheck.mjs out
import { spawn, execFileSync, execSync } from 'child_process';
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const out = path.resolve(process.argv[2] || 'app');
fs.mkdirSync(out, { recursive: true });
const ud = path.join(path.dirname(out), 'appcheck-data');
const win = process.platform === 'win32';
const bin = createRequire(import.meta.url)('electron');
const log = [];
const say = (...a) => (console.log(...a), log.push(a.join(' ')));
const fails = [];
const ok = (n, v, i = '') => (say(v ? 'ok  ' : 'FAIL', n, i), v || fails.push(n));
let exited = null;
let text = '';
function start() {
  exited = null;
  const a = spawn(bin, ['.', '--remote-debugging-port=9333', '--user-data-dir=' + ud], { env: { ...process.env, TM_DEBUG: '1', TM_NO_AUTORESTART: '1' } });
  a.stdout.on('data', (d) => (text += d));
  a.stderr.on('data', (d) => (text += d));
  a.on('exit', (c) => (exited = c ?? -1));
  return a;
}
const errs = new Set();
async function page(end) {
  for (let i = 0; i < 40; i++) {
    const l = await fetch('http://127.0.0.1:9333/json').then((r) => r.json()).catch(() => []);
    const t = l.find((x) => x.type === 'page' && x.url.endsWith(end));
    if (t) {
      const ws = new WebSocket(t.webSocketDebuggerUrl);
      await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
      let id = 0;
      const wait = new Map();
      ws.onmessage = (m) => {
        m = JSON.parse(m.data);
        if (m.method === 'Runtime.exceptionThrown') errs.add(end + ': ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).split('\n').slice(0, 3).join(' | '));
        wait.get(m.id)?.(m.result);
      };
      const cmd = (method, params = {}) => new Promise((r) => (wait.set(++id, r), ws.send(JSON.stringify({ id, method, params }))));
      await cmd('Runtime.enable');
      return async (expression) => {
        const x = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        return x?.exceptionDetails ? 'ERR ' + x.exceptionDetails.exception?.description : x?.result?.value;
      };
    }
    await W(1000);
  }
  throw new Error('no window ' + end);
}
/** The real screen, with everything on it. */
function pic(n) {
  const f = path.join(out, n + '.png');
  try {
    if (win) execSync(`powershell -NoProfile -Command "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('${f}')"`);
    else execFileSync('screencapture', ['-x', f]);
  } catch (e) {
    say('no picture', n, String(e).slice(0, 120));
  }
}
const FRAMES = `new Promise((r)=>{const g=[];let p=0;const s=performance.now();const f=(t)=>{if(p)g.push(t-p);p=t;if(performance.now()-s<2500)requestAnimationFrame(f);else{g.sort((a,b)=>a-b);r(JSON.stringify({fps:Math.round(g.length/2.5),mid:+g[g.length>>1].toFixed(1),slow:+g[Math.floor(g.length*0.95)].toFixed(1),worst:+g[g.length-1].toFixed(1)}))}};requestAnimationFrame(f)})`;
let app = start();
const guard = setTimeout(() => (say('FAIL took too long'), fs.writeFileSync(path.join(out, 'result.txt'), log.join('\n')), process.exit(1)), 240000);
try {
  let main = await page('index.html');
  await W(3000);
  await main('tm.toggleLyrics(true)');
  let ly = await page('#lyrics');
  await main('tm.setLyrics({roam:true,locked:true,beats:"always"})');
  await W(1500);
  const song = (title, id) => main(`tm.sendPlayerState({track:{title:${JSON.stringify(title)},artists:[{name:'Tomocco'}],videoId:'${id}'},playing:true,time:0,at:Date.now(),duration:200,volume:1,upNext:[],playlists:[]})`);
  const looks = [['comic', 'halftone'], ['karaoke', 'lasers'], ['chrome', 'warp'], ['led', 'skyline'], ['groovy', 'bloom'], ['paper', 'petals']];
  // (first the way it was before the patterns, to compare the frames with)
  await main(`tm.setLyrics({style:'neon',patterns:'off'})`);
  await song('Just for warming up', 'checkfirst');
  await W(2500);
  await song('Just for comparing', 'checkplain');
  await W(1200);
  say('     old look, no pattern: frames', await ly(FRAMES));
  for (const [k, pat] of looks) {
    await main(`tm.setLyrics({style:'${k}',patterns:'pick',pats:['${pat}']})`);
    await song('Love me like a shooting star', 'check' + k);
    await W(1200);
    const f = await ly(FRAMES);
    await song('Love me like a shooting star', 'check' + k);
    await W(2600);
    const r = JSON.parse(await ly(`JSON.stringify({look:document.querySelector('.stage')?.dataset.look,words:document.querySelectorAll('.stage:not(.st-warm) .st-w').length,size:innerWidth+'x'+innerHeight,screen:screen.width+'x'+screen.height,now:localStorage.getItem('tm.lookNow'),font:[...document.fonts].filter(x=>x.status==='loaded').length})`));
    pic('show-' + k); // (the title leaves again after a few seconds)
    ok('look ' + k, r.look === k && r.words > 0, `${r.words} words, ${r.size} of ${r.screen}, ${r.font} fonts, frames ${f}`);
  }
  // every pattern: do the frames keep coming?
  const all = Object.keys((await import(new URL('../src/lib/patterns.js', import.meta.url))).PATTERNS);
  const short = FRAMES.replaceAll('2500', '1200').replace('2.5)', '1.2)');
  await main("tm.setLyrics({style:'sticker'})");
  const rows = [];
  for (const k of all) {
    await main(`tm.setLyrics({patterns:'pick',pats:['${k}']})`);
    await song('Every pattern once', 'check' + k);
    await W(900);
    rows.push([k, JSON.parse(await ly(short))]);
  }
  say('     patterns, frames a second: ' + rows.map(([k, f]) => `${k} ${f.fps}`).join(', '));
  say('     patterns, slow frames in ms: ' + rows.map(([k, f]) => `${k} ${f.slow}`).join(', '));
  // personal settings go in and come back after a restart
  await main(`tm.setLyrics({style:'mix',loved:['comic','chalk'],lays:['arch','tower'],amount:'stay',act:false,words:'Recco, moon',pin:{id:'checksong1',style:'gothic',pattern:'web'},pats:['web','<b>'],patterns:'auto'})`);
  await W(1200);
  await main(`tm.setLyrics({roam:true})`);
  await W(2500);
  app.kill();
  for (let i = 0; i < 20 && exited === null; i++) await W(500);
  await W(1500);
  app = start();
  main = await page('index.html');
  await W(2500);
  const p = JSON.parse(await main('tm.lyricsPrefs().then((x)=>JSON.stringify(x))'));
  ok('kept after a restart', p.style === 'mix' && p.loved?.join() === 'comic,chalk' && p.lays?.join() === 'arch,tower' && p.amount === 'stay' && p.act === false && p.words === 'Recco, moon', JSON.stringify([p.style, p.loved, p.lays, p.amount, p.act, p.words]));
  ok('a song keeps its own look', p.pins?.checksong1?.style === 'gothic', JSON.stringify(p.pins));
  ok('nonsense is not stored', p.pats?.join() === 'web', JSON.stringify(p.pats));
  await main('tm.toggleLyrics(true)');
  await W(1000);
  await main('tm.setLyrics({roam:true,locked:true,style:"song"})');
  ly = await page('#lyrics');
  await song('Kept for this one', 'checksong1');
  await W(2800);
  ok('and it is used', (await ly("document.querySelector('.stage')?.dataset.look")) === 'gothic', await ly("document.querySelector('.stage')?.dataset.look"));
  pic('pinned');
  // the editor, in its own window
  await main('tm.setLyrics({locked:false})');
  const ed = await page('#lyrics-edit');
  await W(2500);
  pic('editor');
  const e = JSON.parse(await ed(`JSON.stringify({cards:document.querySelectorAll('.ed-card').length,hearts:document.querySelectorAll('.ed-heart.on').length,words:document.querySelectorAll('.ed-preview .st-w').length,cut:document.documentElement.scrollHeight-innerHeight,size:innerWidth+'x'+innerHeight})`));
  ok('editor', e.cards > 30 && e.hearts === 2 && e.words > 0 && e.cut < 2, JSON.stringify(e));
  for (const t of ['Fine-tune', 'Patterns', 'I’ll pick']) await ed(`[...document.querySelectorAll('.ed button')].find((x)=>x.textContent.trim()===${JSON.stringify(t)})?.click()`), await W(900);
  await W(800);
  pic('editor-patterns');
  const cut = await ed(`(()=>{const r=document.querySelector('.lyo-edit').getBoundingClientRect();return Math.round(Math.max(r.bottom-innerHeight,-r.top))})()`);
  ok('all of the editor fits its window', cut < 3, cut);
  ok('still running', exited === null);
} catch (e) {
  ok('test finished', false, e.stack);
}
clearTimeout(guard);
say(errs.size ? 'ERRORS\n' + [...errs].join('\n') : 'no errors');
fs.writeFileSync(path.join(out, 'result.txt'), log.join('\n') + '\n\n' + text.slice(-4000));
app.kill();
await W(1500);
process.exit(fails.length || errs.size ? 1 : 0);
