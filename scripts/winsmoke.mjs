// Runs the built Windows app for real (on GitHub's Windows machine) and checks that it starts, that the whole-screen
// lyrics come up, see the open windows and notice a click. Leaves a picture in release/check.
import { spawn, execSync } from 'child_process';
import fs from 'fs';
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const ps = (s) => execSync(`powershell -NoProfile -Command "${s.replace(/"/g, '\\"')}"`, { encoding: 'utf8' });
fs.mkdirSync('release/check', { recursive: true });
const log = [];
const say = (...a) => (console.log(...a), log.push(a.join(' ')));
spawn('notepad.exe', { detached: true, stdio: 'ignore' }).unref();
const app = spawn('release/win-unpacked/Tomocco Music.exe', ['--remote-debugging-port=9333', '--user-data-dir=' + process.cwd() + '\\release\\ud'], { stdio: 'pipe', env: { ...process.env, TM_DEBUG: '1' } });
let out = '';
app.stdout.on('data', (d) => (out += d));
app.stderr.on('data', (d) => (out += d));
let exited = null;
app.on('exit', (c) => (exited = c));
const targets = () => fetch('http://127.0.0.1:9333/json').then((r) => r.json()).catch(() => []);
async function page(end) {
  for (let i = 0; i < 40; i++) {
    const t = (await targets()).find((x) => x.type === 'page' && x.url.endsWith(end));
    if (t) {
      const ws = new WebSocket(t.webSocketDebuggerUrl);
      await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
      let id = 0;
      const wait = new Map();
      ws.onmessage = (m) => ((m = JSON.parse(m.data)), wait.get(m.id)?.(m.result));
      return (expression) => new Promise((r) => (wait.set(++id, (x) => r(x?.exceptionDetails ? 'ERR ' + x.exceptionDetails.exception?.description : x?.result?.value)), ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }))));
    }
    await W(1000);
  }
  throw new Error('no window ' + end);
}
const fails = [];
const ok = (name, v, info = '') => (say(v ? 'ok  ' : 'FAIL', name, info), v || fails.push(name));
try {
  const pic = (n) => ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('release/check/${n}.png')`);
  await W(2500);
  pic('0-before');
  const main = await page('index.html');
  await W(6000);
  pic('1-app');
  ok('app is running', exited === null);
  ok('main window drew something', (await main('document.body.innerText.length')) > 20);
  await main('tm.toggleLyrics(true)');
  const ly = await page('#lyrics');
  await W(1500);
  await ly('window.__w=0;window.__c=0;window.__p=0;window.__sc=0;tm.onLyricsSpace(s=>{if(s.windows)(window.__w=s.windows.length,window.__a=s.windows.map(x=>x.app).filter(Boolean)[0]);if(s.cursor)window.__p++;if(s.click)window.__c++});tm.onLyricsScene(()=>window.__sc++);1');
  pic('2-lyrics-box');
  say('main bg', await main('getComputedStyle(document.body).backgroundColor+" / "+document.body.innerText.slice(0,80)'));
  await main('tm.setLyrics({roam:true,locked:true})');
  await W(1200);
  pic('3-show-quiet');
  say('lyrics page', await ly('[getComputedStyle(document.documentElement).backgroundColor,getComputedStyle(document.body).backgroundColor,document.body.className].join(" / ")'));
  await main(`tm.sendPlayerState({track:{title:'Hello from Windows',artists:[{name:'Tomocco'}],videoId:'x'},playing:true,time:0,at:Date.now(),duration:200,volume:1,upNext:[],playlists:[]})`);
  await W(3500);
  pic('4-show');
  const kb = (n) => fs.statSync(`release/check/${n}.png`).size / 1024;
  ok('you can see your desktop through the show', kb('4-show') > kb('1-app') * 0.4, Math.round(kb('4-show')) + ' KB');
  ps(`Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern void mouse_event(int f,int x,int y,int d,int e); [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y);' -Name U -Namespace W; [W.U]::SetCursorPos(400,500); Start-Sleep -m 300; [W.U]::SetCursorPos(30,300); Start-Sleep -m 300; [W.U]::mouse_event(2,0,0,0,0); Start-Sleep -m 120; [W.U]::mouse_event(4,0,0,0,0)`);
  await W(500);
  const r = JSON.parse(await ly('JSON.stringify({stage:!!document.querySelector(".stage"),size:innerWidth+"x"+innerHeight,screen:screen.width+"x"+screen.height,wins:__w,app:window.__a,look:document.querySelector(".stage")?.dataset.look,clicks:__c,pointer:__p,scenes:__sc,words:document.querySelectorAll(".st-w").length})'));
  say(JSON.stringify(r));
  ok('show covers the screen', r.stage && r.size === r.screen, r.size);
  ok('sees open windows', r.wins > 0, r.wins);
  ok('knows the app in front', !!r.app, r.app);
  ok('follows the pointer', r.pointer > 0);
  ok('notices a click', r.clicks > 0);
  ok('sees the screen', r.scenes > 0, r.scenes);
  await main('tm.setLyrics({roam:false})');
  await W(1200);
  pic('5-after');
  await main("tm.setLyrics({bgStyle:'glass'})");
  await W(1500);
  pic('6-glass');
  await main("tm.setLyrics({bgStyle:'shadow'})");
  await W(3500);
  await main(`tm.sendPlayerState({track:{title:'Glass is off again',artists:[{name:'Tomocco'}],videoId:'y'},playing:true,time:0,at:Date.now(),duration:200,volume:1,upNext:[],playlists:[]})`);
  await W(1500);
  pic('7-glass-off');
  // the Refresh button: every window comes back, the app keeps running
  await main('tm.setLyrics({roam:true,locked:true})');
  await W(1500);
  await main('window.__old=1; tm.refreshApp(); 1');
  await W(9000);
  const again = await page('index.html');
  ok('refresh: main window is back', (await again('window.__old ? 0 : document.body.innerText.length')) > 20);
  const ly2 = await page('#lyrics');
  ok('refresh: the show is back', await ly2("!!document.querySelector('.stage .beatshow')"));
  pic('8-refreshed');
  ok('still running at the end', exited === null);
  // closing the window: goes on while music plays, really quits when nothing does
  const state = (playing) => again(`tm.sendPlayerState({track:{title:'Background song',artists:[{name:'Tomocco'}],videoId:'z'},playing:${playing},time:0,at:Date.now(),duration:200,volume:1,upNext:[],playlists:[]})`);
  // (what the X button sends; window.close() in the page takes another way)
  const pressX = (close = true) => ps(`Add-Type -TypeDefinition 'using System; using System.Text; using System.Runtime.InteropServices; public class X { delegate bool P(IntPtr h, IntPtr l); [DllImport("user32.dll")] static extern bool EnumWindows(P p, IntPtr l); [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p); [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n); [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i); [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h); [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l); public static int Go(uint pid, bool close) { int n = 0; EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); var t = new StringBuilder(99); GetWindowText(h, t, 99); if (p == pid && t.ToString() == "Tomocco Music" && (GetWindowLong(h, -16) & 0x00020000) != 0) { if (IsWindowVisible(h)) n++; if (close) PostMessage(h, 0x10, IntPtr.Zero, IntPtr.Zero); } return true; }, IntPtr.Zero); return n; } }'; [X]::Go(${app.pid}, $${close})`).trim();
  await again('tm.toggleLyrics(false)');
  await W(1500);
  await state(true);
  await W(300);
  say('windows told to close', pressX());
  await W(2500);
  ok('closed while playing: still running', exited === null);
  ok('closed while playing: the window is gone', pressX(false) === '0');
  pic('9-background');
  await state(false);
  await W(300);
  pressX();
  await W(4000);
  ok('closed with nothing playing: really quits', exited !== null);
} catch (e) {
  ok('test finished', false, e.stack);
}
say('guard', (() => { try { return fs.readFileSync('release/ud/winwin-guard.json', 'utf8'); } catch { return 'none'; } })());
fs.writeFileSync('release/check/log.txt', log.join('\n') + '\n\n' + out.slice(-6000));
// (one of its helpers may be gone before its turn comes: that's fine)
const kill = (pid) => { try { execSync(`taskkill /F /T /PID ${pid}`, { stdio: 'ignore' }); } catch {} };
kill(app.pid);
await W(2500);
// auto-update, for real: pretend to be an old version, let it fetch the newest release, then start again on what it fetched
try {
  const ud = process.cwd() + '\\release\\ud2';
  const start = (env) => spawn('release/win-unpacked/Tomocco Music.exe', ['--remote-debugging-port=9333', '--user-data-dir=' + ud], { stdio: 'ignore', env: { ...process.env, ...env } });
  let a = start({ TM_BUNDLE_VERSION: '1.0.0', TM_NO_AUTORESTART: '1' });
  let m = await page('index.html');
  let u = null;
  for (let i = 0; i < 60; i++) {
    await W(2000);
    u = JSON.parse(await m('tm.info().then((x)=>JSON.stringify(x.update||{}))'));
    if (u.status === 'ready' || u.status === 'error') break;
  }
  ok('update: the newest version is fetched by itself', u.status === 'ready', `${u.status} ${u.latest || ''} ${u.error || ''}`);
  kill(a.pid);
  await W(2500);
  const f = ud + '\\updates\\current.json';
  const cur = JSON.parse(fs.readFileSync(f, 'utf8'));
  fs.writeFileSync(f, JSON.stringify({ ...cur, version: '99.0.0' })); // (newer than the installed one)
  a = start({ TM_NO_AUTORESTART: '1' });
  m = await page('index.html');
  await W(3000);
  const v = JSON.parse(await m('tm.info().then((x)=>JSON.stringify([x.version,x.shell]))'));
  ok('update: the next start runs the fetched version', v[0] === '99.0.0' && v[1] !== v[0], v.join(' on '));
  kill(a.pid);
} catch (e) {
  ok('update test finished', false, e.stack);
}
fs.writeFileSync('release/check/log.txt', log.join('\n') + '\n\n' + out.slice(-6000));
process.exit(fails.length ? 1 : 0);
