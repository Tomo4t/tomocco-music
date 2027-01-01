// Tomocco Music — Electron main process.
// Architecture:
//   mainWin  : our Spotify-style UI (React, src/)
//   ytmWin   : hidden music.youtube.com page that does the actual playback with the user's account
//   miniWin  : floating mini player (always on top, can follow you across macOS Spaces / full-screen apps)
//   loginWin : visible Google sign-in window (shares the ytm session)
const { app, BrowserWindow, ipcMain, session, shell, Menu, screen, nativeTheme, globalShortcut, desktopCapturer, systemPreferences, protocol, dialog, Tray, crashReporter, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const { createUpdater, notStarting, cleanEnv } = require('./updater.cjs');
const discord = require('./discord.cjs');
const macwin = require('./macwin.cjs');
const winwin = require('./winwin.cjs');
const { palette } = require('./palette.cjs');
const { createLocalMusic } = require('./localmusic.cjs');
const APP_VERSION = process.env.TM_BUNDLE_VERSION || app.getVersion();

const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';
const DEV_URL = process.env.VITE_DEV_SERVER_URL;
const YTM_URL = 'https://music.youtube.com/';
const PARTITION = 'persist:ytm';
const LOGIN_URL =
  'https://accounts.google.com/ServiceLogin?ltmpl=music&service=youtube&continue=' +
  encodeURIComponent('https://www.youtube.com/signin?action_handle_signin=true&next=' + encodeURIComponent(YTM_URL));

const ADD_URL = LOGIN_URL.replace('/ServiceLogin?', '/AddSession?passive=false&');

app.setName('Tomocco Music');
let updater = null;
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (isWin) {
  // The main window picks and starts the next song. Minimised, Windows would run it at its very lowest priority (a game or a
  // busy PC then holds up the music), and after five minutes let it do something only once a minute.
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.commandLine.appendSwitch('disable-features', [app.commandLine.getSwitchValue('disable-features'), 'IntensiveWakeUpThrottling'].filter(Boolean).join(','));
  // the name the installer gave the app: with it Windows knows whose song that is, and which taskbar button is ours
  if (app.isPackaged) app.setAppUserModelId('com.tomocco.music');
}
// What goes wrong is written down (on this computer only), so a crash that happens "for no reason" leaves a reason behind.
const troubleLog = () => path.join(app.getPath('userData'), 'trouble.log');
function trouble(what, detail) {
  const line = `${new Date().toISOString()} ${APP_VERSION} ${process.platform} ${what}: ${String(detail?.stack || detail || '').slice(0, 3000)}\n`;
  console.error(line.trim());
  try {
    const f = troubleLog();
    if (fs.existsSync(f) && fs.statSync(f).size > 256 * 1024) fs.renameSync(f, f + '.old');
    fs.appendFileSync(f, line);
  } catch {}
}
// How YouTube's servers answered the player lately: only the kind of request and the answer, never the full address
const answers = []; // [when, 'song data 200']
const checks = {}; // YouTube's own check runs when the player starts, long before a song stops: kept for the whole run
function watchAnswers(ses) {
  const kind = (url) => {
    const u = new URL(url);
    const h = u.hostname;
    if (h.endsWith('.googlevideo.com')) return 'song data';
    if (h === 'jnn-pa.googleapis.com' || u.pathname.startsWith('/youtubei/v1/att/')) return "YouTube's check";
    if (u.pathname === '/youtubei/v1/player') return 'song request';
    return null;
  };
  const note = (d, answer, bad) => {
    try {
      const k = kind(d.url) || (bad ? `other (${new URL(d.url).hostname})` : null);
      if (!k) return;
      if (k === "YouTube's check") checks[answer] = { n: (checks[answer]?.n || 0) + 1, at: Date.now() };
      answers.push([Date.now(), `${k} ${answer}`]);
      if (answers.length > 300) answers.splice(0, 100);
    } catch {}
  };
  ses.webRequest.onCompleted((d) => note(d, d.statusCode, d.statusCode >= 400));
  // (ERR_ABORTED: the player itself didn't need it any more)
  ses.webRequest.onErrorOccurred((d) => note(d, d.error, d.error !== 'net::ERR_ABORTED'));
}
/** { 'song data 200': '12x, last 3s ago' } over the last two minutes */
function answersLately() {
  const now = Date.now();
  const out = {};
  for (const [at, k] of answers) if (now - at < 120000) out[k] = { n: (out[k]?.n || 0) + 1, at };
  return Object.fromEntries(Object.entries(out).slice(-20).map(([k, v]) => [k, `${v.n}x, last ${Math.round((now - v.at) / 1000)}s ago`]));
}
const checksSoFar = () => Object.fromEntries(Object.entries(checks).map(([k, v]) => [k, `${v.n}x, last ${Math.round((Date.now() - v.at) / 1000)}s ago`]));
function songTrouble(what, d) {
  trouble(what, JSON.stringify({ song: d?.videoId, at: Math.round(d?.time) || 0, of: Math.round(d?.duration) || undefined, loadedAhead: d?.ahead, state: d?.state, code: d?.code, ...d?.why, check: checksSoFar(), answers: answersLately() }));
}
let accountRoles = null; // for the log: what YouTube says about each account in the list, without names
/** One file to send to whoever helps. Nothing is sent by the app itself. */
function logText() {
  const os = require('os');
  const read = (f) => {
    try {
      return fs.readFileSync(f, 'utf8');
    } catch {
      return '';
    }
  };
  const home = os.homedir();
  let past = read(troubleLog() + '.old') + read(troubleLog());
  // your name can be in the path of your home folder, however it's written
  for (const h of new Set([home, home.replace(/\\/g, '\\\\'), home.replace(/\\/g, '/'), encodeURI(home.replace(/\\/g, '/'))])) if (h.length > 3) past = past.replace(new RegExp(h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), () => '~');
  past = past.replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"']*/g, '$1').replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '(email)');
  return [
    `Tomocco Music ${APP_VERSION} (shell ${app.getVersion()}, Electron ${process.versions.electron})`,
    `${process.platform} ${os.release()} ${process.arch}`,
    `Saved ${new Date().toISOString()}, time zone ${Intl.DateTimeFormat().resolvedOptions().timeZone}`,
    `YouTube's check since the app started: ${JSON.stringify(checksSoFar())}`,
    `YouTube's answers in the last two minutes: ${JSON.stringify(answersLately())}`,
    `Accounts, as YouTube lists them (no names): ${accountRoles ? JSON.stringify(accountRoles) : 'not asked yet'}`,
    '',
    past.trim() || 'Nothing went wrong so far.',
    '',
  ].join('\n');
}
ipcMain.handle('log:save', async (e) => {
  if (!fromMain(e)) return { ok: false };
  const r = await dialog.showSaveDialog(mainWin, { title: 'Save log file', defaultPath: path.join(app.getPath('downloads'), 'Tomocco Music log.txt') });
  if (r.canceled || !r.filePath) return { ok: false };
  try {
    fs.writeFileSync(r.filePath, logText());
  } catch (err) {
    return { ok: false, error: String(err?.code || err) };
  }
  shell.showItemInFolder(r.filePath);
  return { ok: true };
});
// one slip in the background must not stop the music with an error box
process.on('uncaughtException', (e) => trouble('error', e));
process.on('unhandledRejection', (e) => trouble('promise', e));
app.on('child-process-gone', (_e, d) => d.reason !== 'clean-exit' && trouble('helper gone', JSON.stringify(d)));
try {
  crashReporter.start({ uploadToServer: false }); // reports stay in the app's own folder
} catch {}
// When the whole app goes down it can't write anything any more. So a small file says "running", and is taken away on the way
// out: still there at the next start = the last run ended without quitting (a crash, a power cut, or stopped by force).
const runFile = () => path.join(app.getPath('userData'), 'running.json');
function endedWell() {
  try {
    fs.rmSync(runFile(), { force: true });
  } catch {}
}
function noteRun() {
  try {
    const last = JSON.parse(fs.readFileSync(runFile(), 'utf8'));
    const dir = app.getPath('crashDumps');
    const reports = fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.dmp') && fs.statSync(path.join(dir, f)).mtimeMs > last.at) : [];
    trouble('last run ended without quitting', `version ${last.version}, started ${new Date(last.at).toISOString()}, crash reports since then: ${reports.join(', ') || 'none'}`);
  } catch {}
  try {
    fs.writeFileSync(runFile(), JSON.stringify({ version: APP_VERSION, at: Date.now() }));
  } catch {}
  app.on('quit', endedWell);
}

let mainWin = null;
let ytmWin = null;
let miniWin = null;
let loginWin = null;
let wasIn = false; // signed in at the last page load
const within = (ms, p, other) => Promise.race([p, new Promise((r) => setTimeout(() => r(other), ms))]);
let offline = false;
let ytmReady = null; // { promise, resolve }
let lastPlayerState = null;

// ---------------- settings ----------------
const settingsPath = () => path.join(app.getPath('userData'), 'window-settings.json');
const LYRICS_DEFAULT = { open: false, locked: true, fontSize: 34, textOpacity: 1, bgOpacity: 0.35, color: 'white', lines: 2, align: 'center', weight: 800, shadow: true, bounds: null, follow: true };
let settings = { discord: { on: false, id: '', showPaused: false }, mini: { pin: 'all', onTop: true, locked: false, opacity: 1, fixed: true, boundsByDisplay: {}, lastDisplay: null, open: false }, lyrics: { ...LYRICS_DEFAULT }, main: null };
function loadSettings() {
  try {
    settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsPath(), 'utf8')) };
    settings.mini = { pin: 'all', onTop: true, locked: false, opacity: 1, fixed: true, boundsByDisplay: {}, lastDisplay: null, open: false, ...(settings.mini || {}) };
    settings.mini.onTop = true; // the mini player always floats above everything
    settings.discord = { on: false, id: '', showPaused: false, ...(settings.discord || {}) };
    settings.lyrics = { ...LYRICS_DEFAULT, ...(settings.lyrics || {}) };
  } catch {}
}
let saveTimer = null;
let quitting = false;
function saveSettingsNow() {
  try {
    // write next to it, then swap: a crash halfway can never leave a broken settings file
    const tmp = settingsPath() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(settings, null, 2));
    fs.renameSync(tmp, settingsPath());
  } catch {}
}
function saveSettings() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveSettingsNow, 300);
}

// ---------------- hidden YouTube Music player ----------------
function newReady() {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  ytmReady = { promise, resolve, done: false };
}

const injectSource = fs
  .readFileSync(path.join(__dirname, 'ytm-inject.js'), 'utf8')
  .replace(/\/\*EARS[^*]*\*\//, () => fs.readFileSync(path.join(__dirname, 'ears.js'), 'utf8').replace('export function', 'function'));

function createYtmWindow() {
  setUpSession();
  newReady();
  ytmWin = new BrowserWindow({
    show: false,
    width: 1100,
    height: 800,
    title: 'YouTube Music (player)',
    webPreferences: {
      partition: PARTITION,
      preload: path.join(__dirname, 'preload-ytm.cjs'),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });
  ytmWin.webContents.setAudioMuted(false);
  // The page is usable long before its very last file has arrived, and one file that hangs must never leave the app on
  // "Connecting…": go on when it has finished, or 7 s after its text is there; if that didn't work either, load it again.
  const wc = ytmWin.webContents;
  let visit = 0; // which page load we're in
  let done = 0; // the last one that got connected
  let retries = 0;
  let soon = null;
  let watch = null;
  const connect = async (n) => {
    if (n !== visit || done === n || wc.isDestroyed()) return;
    const url = wc.getURL();
    if (!url.startsWith('http')) return; // the browser's own "no internet" page
    done = n;
    // YouTube Music keeps a copy of its page and shows it even without internet, so ask the network itself
    // (no answer in time = slow, not offline). mainFrame.executeJavaScript, because the one on webContents waits for the whole page
    const online = await within(5000, wc.mainFrame.executeJavaScript("fetch('/generate_204?' + Date.now(), { cache: 'no-store' }).then((r) => r.status < 500, () => false)", true).catch(() => false), true);
    if (n !== visit) return;
    offline = !online;
    if (offline) return (clearTimeout(watch), sendToMain('ytm:auth', { loggedIn: false, offline: true }));
    if (!url.startsWith('https://music.youtube.com')) {
      // consent pages etc. -> show auth state to the UI
      clearTimeout(watch);
      sendToMain('ytm:auth', { loggedIn: false, url });
      return;
    }
    try {
      const loggedIn = await within(8000, wc.mainFrame.executeJavaScript(injectSource, true).then(() => wc.mainFrame.executeJavaScript('window.__tm.cmd("loggedIn")', true)), 'slow');
      if (n !== visit) return;
      if (loggedIn === 'slow') return; // the watch below loads it again
      clearTimeout(watch);
      retries = 0;
      ytmReady.done = true;
      ytmReady.resolve(true);
      if (wasIn && !loggedIn) trouble('signed out', 'YouTube Music no longer knows this account'); // (not with the button: that one says so itself)
      wasIn = !!loggedIn;
      sendToMain('ytm:auth', { loggedIn, url });
    } catch (e) {
      clearTimeout(watch);
      sendToMain('ytm:auth', { loggedIn: false, error: String(e) });
    }
  };
  wc.on('did-start-navigation', (d) => {
    if (!d.isMainFrame || d.isSameDocument) return;
    visit++;
    clearTimeout(soon);
    clearTimeout(watch);
    watch = setTimeout(() => {
      if (wc.isDestroyed() || ytmReady.done || offline || retries >= 3) return;
      retries++;
      wc.loadURL(YTM_URL);
    }, 25000);
  });
  // (the page before could still finish while this one was on its way: what got connected then is gone now)
  wc.on('did-navigate', () => void (done = 0));
  wc.on('dom-ready', () => {
    const n = visit;
    clearTimeout(soon);
    soon = setTimeout(() => connect(n), 7000);
  });
  wc.on('did-finish-load', () => connect(visit));
  ytmWin.webContents.on('did-fail-load', (_e, code, _d, _u, isMainFrame) => {
    // no internet: the app still opens, with the music that's on this computer
    if (isMainFrame && code !== -3) ((offline = true), sendToMain('ytm:auth', { loggedIn: false, offline: true }));
  });
  ytmWin.webContents.on('render-process-gone', () => {
    newReady();
    retries = 0;
    setTimeout(() => ytmWin && !ytmWin.isDestroyed() && ytmWin.loadURL(YTM_URL), Date.now() - refreshedAt < 3000 ? 60 : 1000);
  });
  ytmWin.webContents.on('will-prevent-unload', (e) => e.preventDefault()); // ("leave this page?" while a song plays: yes)
  ytmWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const me = ytmWin;
  // it can be shown from the View menu. Closing it there only puts it away again: the music comes from it
  ytmWin.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    hidePlayerWindow();
  });
  ytmWin.on('query-session-end', () => (quitting = true));
  ytmWin.on('closed', () => {
    clearTimeout(soon);
    clearTimeout(watch);
    if (ytmWin !== me) return;
    ytmWin = null;
    // gone some other way: a new one, which goes on with the song
    if (!quitting) setTimeout(() => !quitting && !ytmWin && createYtmWindow(), 500);
  });
  ytmWin.loadURL(YTM_URL);
}

function hidePlayerWindow() {
  const w = ytmWin;
  if (w.isFullScreen()) (w.once('leave-full-screen', () => !w.isDestroyed() && w.hide()), w.setFullScreen(false));
  else w.hide();
}
function togglePlayerWindow() {
  if (!ytmWin || ytmWin.isDestroyed()) return;
  ytmWin.isVisible() ? hidePlayerWindow() : ytmWin.show();
}

// ---------------- refresh: everything fresh, same song, same second ----------------
const allWindows = () => [mainWin, miniWin, popWin, badgeWin, lyricsWin, lyrBadge, lyrEdit].filter((w) => w && !w.isDestroyed());
let refreshedAt = 0;
let askingHung = false;
let resume = null; // what to go on with after a refresh: { videoId, time, playing, at }
/** Reload one of our windows, even one that doesn't answer any more. */
async function reloadWindow(w) {
  const wc = w.webContents;
  const alive = await Promise.race([wc.executeJavaScript('1', true).catch(() => 0), new Promise((r) => setTimeout(() => r(0), 1200))]);
  if (w.isDestroyed()) return;
  if (!alive && !wc.isCrashed()) wc.forcefullyCrashRenderer();
  wc.reload();
}
/**
 * The Refresh button: a brand-new hidden player and every window loaded again, then on with the song where it was.
 * Pressed again within 25 s (so that didn't help): the whole app restarts.
 */
async function refreshApp() {
  const now = Date.now();
  if (now - refreshedAt < 1500) return; // a double-click is one refresh
  const again = now - refreshedAt < 25000;
  refreshedAt = now;
  const s = lastPlayerState;
  // (asked for a second time before the song was back? then the first answer still counts)
  if (s?.track && !(resume?.playing && now - resume.asked < 25000)) resume = { videoId: s.track.videoId, time: (s.time || 0) + (s.playing && !s.buffering ? Math.max(0, now - (s.at || now)) / 1000 : 0), playing: !!s.playing, asked: now };
  sendToMain('app:refreshing');
  await new Promise((r) => setTimeout(r, 250)); // the window writes down its queue and page
  if (again) {
    settings.resume = resume;
    saveSettingsNow();
    quitting = true;
    session.defaultSession.flushStorageData(); // (the queue it just wrote down)
    await new Promise((r) => setTimeout(r, 400));
    cleanEnv();
    app.relaunch();
    return app.exit(0);
  }
  // the hidden player gets a brand-new process and loads again (see render-process-gone above)
  if (!ytmWin || ytmWin.isDestroyed()) createYtmWindow();
  else if (ytmWin.webContents.isCrashed()) (newReady(), ytmWin.loadURL(YTM_URL));
  else ytmWin.webContents.forcefullyCrashRenderer();
  // drawn at once, even while the window is on another Space or behind something
  const main = mainWin && !mainWin.isDestroyed() ? mainWin.webContents : null;
  main?.setBackgroundThrottling(false);
  setTimeout(() => mainWin && !mainWin.isDestroyed() && fullSpeed(!mainWin.isVisible()), 9000);
  await Promise.all(allWindows().map((w) => reloadWindow(w).catch(() => {})));
}
ipcMain.handle('app:refresh', (e) => (fromMain(e) ? void refreshApp() : null));
ipcMain.handle('app:resume', (e) => {
  if (!fromMain(e)) return null;
  const r = resume || settings.resume;
  resume = null;
  if (settings.resume) ((settings.resume = null), saveSettings());
  return r && Date.now() - r.asked < 120000 ? r : null;
});
// a window that crashed comes back by itself (but not over and over)
const crashes = [];
app.on('web-contents-created', (_e, wc) => {
  wc.on('render-process-gone', (_x, d) => {
    if (quitting || d.reason === 'clean-exit' || Date.now() - refreshedAt < 4000) return;
    trouble('page gone', `${wc.getURL().split(/[?#]/)[0].split('/').pop()}${/#[\w-]+$/.exec(wc.getURL())?.[0] || ''} ${d.reason} ${d.exitCode}`);
    const w = allWindows().find((q) => q.webContents === wc);
    if (!w) return;
    const now = Date.now();
    crashes.push(now);
    if (crashes.filter((t) => now - t < 60000).length <= 4) setTimeout(() => !w.isDestroyed() && w.webContents.reload(), 500);
  });
});

async function ytmExec(code) {
  if (!ytmWin || ytmWin.isDestroyed()) throw new Error('player window missing');
  await Promise.race([ytmReady.promise, new Promise((_, rej) => setTimeout(() => rej(new Error('YouTube Music did not load')), 30000))]);
  return ytmWin.webContents.mainFrame.executeJavaScript(code, true);
}

let sessionReady = false;
/**
 * The YouTube Music session: the player and Google's sign-in page. The app says what it really is there, everywhere the same
 * (Electron's own name for it, untouched). Under another browser's name YouTube stops sending music after about a minute,
 * and Google can refuse the sign-in.
 */
function setUpSession() {
  if (sessionReady) return;
  sessionReady = true;
  const ses = session.fromPartition(PARTITION);
  watchAnswers(ses);
  ses.setUserAgent(app.userAgentFallback, 'en-US,en;q=0.9'); // (the name as it is; this sets the language)
}

/** YouTube's own "switch to this account" link, made to land on YouTube Music. */
function signinURL(link) {
  if (typeof link !== 'string' || !link.startsWith('/signin?')) return null;
  const u = new URL(link, 'https://www.youtube.com');
  if (u.origin !== 'https://www.youtube.com' || u.pathname !== '/signin') return null;
  u.searchParams.set('next', YTM_URL);
  return u.toString();
}
/** Play from another signed-in account (reloads the hidden player). */
function switchAccount(link) {
  const url = signinURL(link);
  if (!url || !ytmWin || ytmWin.isDestroyed()) return false;
  newReady();
  const ready = ytmReady;
  ytmWin.loadURL(url).catch(() => {});
  setTimeout(() => ready === ytmReady && !ready.done && ytmWin && !ytmWin.isDestroyed() && ytmWin.loadURL(YTM_URL).catch(() => {}), 15000);
  return true;
}

/** add: sign in to one more account; back: link that makes the current account the main one again. */
function openLogin({ add = false, back = null } = {}) {
  if (loginWin && !loginWin.isDestroyed()) {
    loginWin.focus();
    return;
  }
  setUpSession();
  loginWin = new BrowserWindow({
    width: 480,
    height: 720,
    title: 'Sign in to YouTube Music',
    parent: mainWin || undefined,
    modal: false,
    autoHideMenuBar: true,
    backgroundColor: '#ffffff',
    webPreferences: {
      partition: PARTITION,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  let backURL = add ? signinURL(back) : null;
  const done = (url) => {
    if (url.startsWith('https://music.youtube.com')) {
      if (add) {
        // signing in makes the new account the default: hand that back, and keep the music playing
        if (backURL) {
          const next = backURL;
          backURL = null;
          setTimeout(() => loginWin && !loginWin.isDestroyed() && loginWin.loadURL(next).catch(() => {}), 50);
          setTimeout(() => loginWin && !loginWin.isDestroyed() && loginWin.close(), 10000);
          return;
        }
        loginWin?.close();
        sendToMain('accounts:changed');
        return;
      }
      loginWin?.close();
      newReady();
      ytmWin?.loadURL(YTM_URL);
    }
  };
  loginWin.webContents.on('did-navigate', (_e, url) => done(url));
  loginWin.webContents.on('did-redirect-navigation', (_e, url) => done(url));
  loginWin.on('closed', () => ((loginWin = null), add && sendToMain('accounts:changed')));
  // no internet, or Google said no: say so and offer another go, instead of leaving an empty or stuck window
  const me = loginWin;
  const start = () => me.loadURL(add ? ADD_URL : LOGIN_URL).catch(() => {});
  // which pages the sign-in went through (never what's typed, and never the part of the address after "?")
  const steps = [];
  const note = (what) => steps.length < 40 && steps.at(-1) !== what && steps.push(what);
  const place = (url) => {
    const u = new URL(url);
    return u.hostname + u.pathname.replace(/[^/]{25,}/g, '…').replace(/\/[^/]*(@|%40)[^/]*/g, '/…').slice(0, 80);
  };
  for (const ev of ['did-navigate', 'did-navigate-in-page']) me.webContents.on(ev, (_e, url) => note(place(url)));
  me.on('closed', () => trouble('sign-in window closed', steps.join(' > ')));
  let asking = false;
  const tell = async (message, detail) => {
    if (asking || me.isDestroyed()) return;
    asking = true;
    const r = await dialog.showMessageBox(me, { type: 'info', message, detail, buttons: ['Try again', 'Close'], defaultId: 0, cancelId: 1 }).catch(() => ({ response: 1 }));
    asking = false;
    if (me.isDestroyed()) return;
    r.response === 0 ? start() : me.close();
  };
  me.webContents.on('did-fail-load', (_e, code, _d, _u, isMainFrame) => {
    if (isMainFrame && code !== -3) (note(`didn't load: ${code}`), tell('The sign-in page didn’t load', 'Check your internet connection, then try again.')); // (-3: replaced by another page)
  });
  me.webContents.on('did-navigate', (_e, url) => {
    if (/^https:\/\/accounts\.google\.com\/[^?#]*signin\/rejected/.test(url)) tell('Google didn’t allow this sign-in', 'This happens now and then. Trying again a little later usually helps.');
  });
  start();
}

async function logout() {
  trouble('signed out', 'with the button in the app');
  wasIn = false;
  const s = session.fromPartition(PARTITION);
  await s.clearStorageData();
  newReady();
  ytmWin?.loadURL(YTM_URL);
}

// ---------------- main window ----------------
function rendererURL(hash = '') {
  if (DEV_URL) return DEV_URL + (hash ? '#' + hash : '');
  return 'file://' + path.join(__dirname, '..', 'dist', 'index.html').replace(/\\/g, '/') + (hash ? '#' + hash : '');
}

// ---------------- playing on with the window closed ----------------
let tray = null;
const fullSpeed = (on) => mainWin && !mainWin.isDestroyed() && mainWin.webContents.setBackgroundThrottling(!on);
function toBackground() {
  fullSpeed(true); // it still runs the queue: the next song must start on time
  if (mainWin.isFullScreen()) (mainWin.once('leave-full-screen', () => mainWin.hide()), mainWin.setFullScreen(false));
  else mainWin.hide();
  if (isMac || tray) return;
  const img = require('electron').nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png'));
  tray = new Tray(img.resize({ width: 32, height: 32, quality: 'best' }));
  tray.setToolTip('Tomocco Music');
  tray.on('click', () => showMain());
  tray.on('double-click', () => showMain());
  // (built when you open it, so it always says the right thing)
  tray.on('right-click', () => tray.popUpContextMenu(trayMenu()));
  if (!settings.toldTray) {
    settings.toldTray = true;
    saveSettings();
    tray.displayBalloon?.({ title: 'Still playing', content: 'Tomocco Music goes on in the background. Click its icon down here to open it, right-click it to quit.', iconType: 'none' });
  }
}
const trayMenu = () => {
  const t = lastPlayerState?.track;
  return Menu.buildFromTemplate([
    ...(t ? [{ label: `${t.title}`.slice(0, 50).replace(/&/g, '&&'), enabled: false }, { type: 'separator' }] : []),
    { label: lastPlayerState?.playing ? 'Pause' : 'Play', click: () => sendToMain('mini:cmd', { cmd: 'toggle' }) },
    { label: 'Next', click: () => sendToMain('mini:cmd', { cmd: 'next' }) },
    { label: 'Previous', click: () => sendToMain('mini:cmd', { cmd: 'prev' }) },
    { type: 'separator' },
    { label: 'Open Tomocco Music', click: () => showMain() },
    { label: 'Quit', click: () => app.quit() },
  ]);
};
function dropTray() {
  tray?.destroy();
  tray = null;
}

/**
 * On a 125 / 150 / 175 % display Windows gives a window's size back slightly bigger than it was set.
 * Saving that made the windows grow every time they opened, so the size only changes when it really was changed.
 */
function keepSize(win, start) {
  let size = { width: start.width, height: start.height };
  let byHand = false;
  win.on('will-resize', () => (byHand = true));
  return {
    get: () => size,
    set: (width, height) => (size = { width, height }),
    read(now) {
      if (isMac || byHand || Math.abs(now.width - size.width) > 12 || Math.abs(now.height - size.height) > 12) size = { width: now.width, height: now.height };
      byHand = false;
      return size;
    },
  };
}

/** Is enough of a window on a display that's connected, so it can be seen and dragged? */
function reachable(b) {
  return screen.getAllDisplays().some(({ workArea: a }) => {
    const w = Math.min(b.x + b.width, a.x + a.width) - Math.max(b.x, a.x);
    const h = Math.min(b.y + b.height, a.y + a.height) - Math.max(b.y, a.y);
    return w >= 100 && h >= 50 && b.y >= a.y - 20;
  });
}

function createMainWindow() {
  let b = { width: 1280, height: 820, ...settings.main };
  // the display it was on is gone: in the middle of the main one
  if (typeof b.x !== 'number' || typeof b.y !== 'number' || !reachable(b)) {
    const a = screen.getPrimaryDisplay().workArea;
    const width = Math.min(b.width, a.width);
    const height = Math.min(b.height, a.height);
    b = { ...b, width, height, x: Math.round(a.x + (a.width - width) / 2), y: Math.round(a.y + (a.height - height) / 2) };
  }
  mainWin = new BrowserWindow({
    width: b.width || 1280,
    height: b.height || 820,
    x: b.x,
    y: b.y,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#18181B',
    title: 'Tomocco Music',
    titleBarStyle: 'hidden',
    ...(isMac ? { trafficLightPosition: { x: 16, y: 22 } } : {}),
    ...(!isMac ? { titleBarOverlay: { color: '#18181B', symbolColor: '#949498', height: 64 } } : {}),
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload-app.cjs'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  const mainSize = keepSize(mainWin, b);
  if (b.maximized) mainWin.maximize();
  mainWin.once('ready-to-show', () => mainWin && !mainWin.isDestroyed() && mainWin.show());
  // this version works once its page really shows something
  let looks = 0;
  const w0 = mainWin;
  const drawn = async () => {
    if (w0.isDestroyed() || looks++ > 100) return;
    const n = await w0.webContents.executeJavaScript("document.getElementById('root')?.childElementCount || 0").catch(() => 0);
    n ? updater?.markBootOk() : setTimeout(drawn, 100);
  };
  mainWin.webContents.once('did-finish-load', drawn);
  lockNavigation(mainWin);
  const remember = () => {
    if (!mainWin || mainWin.isDestroyed()) return;
    if (mainWin.isMinimized()) return;
    const now = mainWin.getNormalBounds();
    settings.main = { ...now, ...mainSize.read(now), maximized: mainWin.isMaximized() };
    saveSettings();
  };
  // after a refresh or a crash the page starts over: tell it how long the sleep timer still has
  let loads = 0;
  mainWin.webContents.on('did-finish-load', () => loads++ && setTimeout(resendSleep, 1000));
  // frozen for a while: offer to refresh (the button itself can't be pressed then)
  mainWin.on('unresponsive', async () => {
    if (askingHung) return;
    askingHung = true;
    const r = await dialog.showMessageBox({ type: 'warning', message: 'Tomocco Music isn’t responding', detail: 'Refreshing brings it back, and your song goes on where it was.', buttons: ['Refresh', 'Wait'], defaultId: 0, cancelId: 1 }).catch(() => ({ response: 1 }));
    askingHung = false;
    if (r.response === 0) refreshApp();
  });
  mainWin.on('resize', remember);
  for (const ev of ['show', 'restore', 'focus', 'enter-full-screen', 'leave-full-screen']) mainWin.on(ev, () => setTimeout(raiseFloaters, ev.includes('full') ? 400 : 60));
  mainWin.on('move', remember);
  mainWin.on('closed', () => {
    mainWin = null;
    if (!isMac) app.quit();
  });
  // closing the window doesn't stop the music: the app goes on in the background (a Mac app always does)
  mainWin.on('close', (e) => {
    if (quitting) return;
    if (isMac || lastPlayerState?.playing) {
      e.preventDefault();
      return toBackground();
    }
    quitting = true; // (else the mini player and lyrics would count as closed by you, and not come back)
    miniWin?.destroy();
  });
  mainWin.on('show', () => (fullSpeed(false), dropTray()));
  // Windows is shutting down or you sign out: don't hold it up
  mainWin.on('query-session-end', () => (quitting = true));
  mainWin.on('session-end', endedWell);
  mainWin.loadURL(rendererURL());
}

function lockNavigation(win) {
  win.webContents.on('will-navigate', (e, url) => {
    if (DEV_URL && url.startsWith(DEV_URL)) return;
    e.preventDefault();
    if (/^https:\/\//.test(url)) shell.openExternal(url);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
}

function sendToMain(channel, data) {
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send(channel, data);
}

// ---------------- mini player ----------------
// A floating, resizable NSPanel (macOS) / always-on-top window (Windows).
// Pin modes on macOS:
//   'all'  -> same spot on every Space and over full-screen apps
//   'here' -> lives only on the Space (or full-screen app) it was pinned on
const MINI_DEFAULT = { width: 380, height: 120 };
const MINI_MIN = { width: 240, height: 84 };
const MINI_MAX = { width: 1000, height: 1000 };
let lastPlaylists = [];

function displayForMini() {
  const id = settings.mini.lastDisplay;
  const all = screen.getAllDisplays();
  return all.find((d) => String(d.id) === String(id)) || screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
}

function savedBoundsFor(display) {
  const s = settings.mini.boundsByDisplay[String(display.id)];
  const wa = display.workArea;
  const width = Math.min(MINI_MAX.width, Math.max(MINI_MIN.width, s?.width || MINI_DEFAULT.width));
  const height = Math.min(MINI_MAX.height, Math.max(MINI_MIN.height, s?.height || MINI_DEFAULT.height));
  const b = s && typeof s.x === 'number' ? { x: s.x, y: s.y, width, height } : { x: wa.x + wa.width - width - 24, y: wa.y + wa.height - height - 24, width, height };
  return clampToDisplay(b, display);
}

function clampToDisplay(b, display) {
  const wa = display.workArea;
  const width = Math.min(b.width, wa.width);
  const height = Math.min(b.height, wa.height);
  const x = Math.min(Math.max(b.x, wa.x), wa.x + wa.width - width);
  const y = Math.min(Math.max(b.y, wa.y), wa.y + wa.height - height);
  return { x, y, width, height };
}

function applyMiniPin({ repinHere = false } = {}) {
  if (!miniWin || miniWin.isDestroyed()) return;
  const { pin, onTop } = settings.mini;
  if (isMac && macwin.applyMode(miniWin, pin === 'all' ? 'follow' : 'pin', onTop !== false)) {
    applyMiniLook();
    sendMiniPrefs();
    const repin = repinHere || (pin === 'here' && !pinnedSpace);
    setTimeout(() => updateSticky({ repin }), pin === 'all' ? 150 : 350);
    return;
  }
  if (isMac) {
    const opts = { visibleOnFullScreen: true, skipTransformProcessType: true };
    if (pin === 'all') {
      miniWin.setVisibleOnAllWorkspaces(true, opts);
    } else {
      // Join the Space that's showing right now (also a full-screen app's Space),
      // then stop following: the window stays put on that Space.
      if (repinHere || !miniWin.isVisible()) miniWin.setVisibleOnAllWorkspaces(true, opts);
      setTimeout(() => {
        if (!miniWin || miniWin.isDestroyed()) return;
        miniWin.setVisibleOnAllWorkspaces(false, opts);
      }, 120);
    }
    // 'screen-saver' level is what lets it sit above full-screen apps
    miniWin.setAlwaysOnTop(true, 'screen-saver', 1);
  } else {
    miniWin.setAlwaysOnTop(true, 'screen-saver', 1);
  }
  applyMiniLook();
  sendMiniPrefs();
}

/** How solid the mini player is: clearly see-through while locked, and nearly gone while the pointer is over it. */
let miniUnder = false; // locked, and the pointer is on it
function miniOpacity() {
  const op = Math.max(0.15, Math.min(1, Number(settings.mini.opacity) || 1));
  if (!settings.mini.locked) return op;
  return miniUnder ? Math.min(op, 0.18) : Math.min(op, 0.5);
}
let glideT = null;
function glideOpacity(to) {
  clearInterval(glideT);
  if (!miniWin || miniWin.isDestroyed()) return;
  const from = miniWin.getOpacity();
  if (Math.abs(from - to) < 0.01) return miniWin.setOpacity(to);
  const t0 = Date.now();
  glideT = setInterval(() => {
    if (!miniWin || miniWin.isDestroyed()) return clearInterval(glideT);
    const k = Math.min(1, (Date.now() - t0) / 220);
    miniWin.setOpacity(from + (to - from) * (1 - (1 - k) ** 3));
    if (k >= 1) clearInterval(glideT);
  }, 16);
}
/** See-through + click-through ("locked") mode. */
let badgeWin = null;
function applyMiniLook() {
  if (!miniWin || miniWin.isDestroyed()) return;
  glideOpacity(miniOpacity());
  // locked: every click goes straight through to whatever is underneath.
  // The unlock button lives in its own tiny always-clickable window (badgeWin).
  miniWin.setIgnoreMouseEvents(!!settings.mini.locked);
  if (settings.mini.locked) closePop();
  syncBadge();
}

/** Follow mode + "fixed while swiping": move our floating windows into the above-all-Spaces layer. */
// The lyrics (and their Edit button / toolbar) follow you or stay pinned like the mini player does, also while it's closed.
const lyrFollow = () => settings.mini.pin !== 'here';
let pinnedSpace = 0; // the Space the mini player is pinned to (mac)
const lyrWins = () => [lyricsWin, lyrBadge, lyrEdit, popWin].filter((w) => w && !w.isDestroyed());

/** Mini player: only touch its Space when its own mode changes (never on lyrics changes). */
function updateSticky({ repin = false } = {}) {
  if (!isMac) return;
  const wins = [];
  if (miniWin && !miniWin.isDestroyed()) wins.push(miniWin);
  if (badgeWin && !badgeWin.isDestroyed()) wins.push(badgeWin);
  if (settings.mini.pin === 'all') {
    pinnedSpace = 0;
    if (wins.length) {
      macwin.setSticky(wins, settings.mini.fixed !== false);
      // apply once more a moment later: the first pass can land before macOS settles the new behaviour
      setTimeout(() => {
        if (settings.mini.pin !== 'all') return;
        const again = [miniWin, badgeWin].filter((w) => w && !w.isDestroyed());
        if (again.length) macwin.setSticky(again, settings.mini.fixed !== false);
      }, 450);
    }
  } else if (repin || !pinnedSpace) {
    // pin to the Space showing right now
    const r = wins.length ? macwin.setSticky(wins, false) : 0;
    pinnedSpace = typeof r === 'number' ? r : macwin.activeSpace() || 0;
  } else if (badgeWin && !badgeWin.isDestroyed()) {
    macwin.setSticky([badgeWin], false, pinnedSpace); // keep the unlock button with the pinned mini
  }
  syncLyricsSpace();
  setTimeout(buildMenu, 200);
}

/** Put the lyrics windows with the mini player: follow along, or pinned to the same Space. */
function syncLyricsSpace(only) {
  if (!isMac) return;
  const wins = only ? [only].filter((w) => w && !w.isDestroyed()) : lyrWins();
  if (!wins.length) return;
  // pinned, without a mini player: the Space they were switched on in
  if (!lyrFollow() && !pinnedSpace && (!miniWin || miniWin.isDestroyed())) pinnedSpace = macwin.activeSpace() || 0;
  for (const w of wins) {
    const lvl = w === lyricsWin ? 2 : w === lyrBadge ? 3 : 4;
    if (!macwin.applyMode(w, lyrFollow() ? 'follow' : 'pin', true)) {
      w.setVisibleOnAllWorkspaces(lyrFollow(), { visibleOnFullScreen: true, skipTransformProcessType: true });
      w.setAlwaysOnTop(true, 'screen-saver', lvl);
    }
  }
  if (lyrFollow()) macwin.setSticky(wins, settings.mini.fixed !== false);
  else macwin.setSticky(wins, false, pinnedSpace || undefined);
}

function placeBadge() {
  if (!badgeWin || badgeWin.isDestroyed() || !miniWin || miniWin.isDestroyed()) return;
  const b = miniWin.getBounds();
  badgeWin.setBounds({ x: b.x + b.width - 34, y: b.y + 6, width: 28, height: 28 });
}

function syncBadge() {
  const need = miniWin && !miniWin.isDestroyed() && !!settings.mini.locked;
  if (!need) {
    if (badgeWin && !badgeWin.isDestroyed()) badgeWin.destroy();
    badgeWin = null;
    return;
  }
  if (!badgeWin || badgeWin.isDestroyed()) {
    badgeWin = new BrowserWindow({
      width: 28,
      height: 28,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
      alwaysOnTop: true,
      backgroundColor: '#00000000',
      ...(isMac ? { type: 'panel', acceptFirstMouse: true, hiddenInMissionControl: true } : {}),
      webPreferences: { preload: path.join(__dirname, 'preload-app.cjs'), contextIsolation: true, sandbox: true },
    });
    comeBack(badgeWin);
    lockNavigation(badgeWin);
    badgeWin.loadURL(rendererURL('badge'));
    badgeWin.once('ready-to-show', () => {
      if (!badgeWin || badgeWin.isDestroyed()) return;
      placeBadge();
      const mode = settings.mini.pin === 'all' ? 'follow' : 'pin';
      if (!(isMac && macwin.applyMode(badgeWin, mode, true))) {
        if (isMac) badgeWin.setVisibleOnAllWorkspaces(settings.mini.pin === 'all', { visibleOnFullScreen: true, skipTransformProcessType: true });
        badgeWin.setAlwaysOnTop(true, 'screen-saver', 1);
      }
      badgeWin.showInactive();
      setTimeout(updateSticky, 300);
    });
    badgeWin.on('closed', () => (badgeWin = null));
  }
  placeBadge();
}

function sendMiniPrefs() {
  const displays = screen.getAllDisplays().map((d, i) => ({ id: String(d.id), label: d.label || `Display ${i + 1}`, primary: d.id === screen.getPrimaryDisplay().id }));
  const open = !!(miniWin && !miniWin.isDestroyed());
  const cur = open ? String(screen.getDisplayMatching(miniWin.getBounds()).id) : null;
  const prefs = { native: isMac ? macwin.status().available : false, pin: settings.mini.pin, onTop: settings.mini.onTop, locked: !!settings.mini.locked, opacity: settings.mini.opacity ?? 1, displays, display: cur, isMac, open };
  if (open) miniWin.webContents.send('mini:prefs', prefs);
  sendToMain('mini:prefs', prefs);
}

/** "Show desktop" minimises the floating windows too. They have no taskbar button, so they'd be lost: put them back. */
function comeBack(w, wanted = () => true) {
  w.on('minimize', () => setTimeout(() => !w.isDestroyed() && w.isMinimized() && wanted() && w.showInactive(), 250));
}

let miniSize = null;
function sizeMini(b) {
  miniSize?.set(b.width, b.height);
  miniWin.setBounds(b, true);
}
function createMiniWindow() {
  if (miniWin && !miniWin.isDestroyed()) {
    miniWin.showInactive();
    return;
  }
  const display = displayForMini();
  const b = savedBoundsFor(display);
  miniWin = new BrowserWindow({
    ...b,
    minWidth: MINI_MIN.width,
    minHeight: MINI_MIN.height,
    maxWidth: MINI_MAX.width,
    maxHeight: MINI_MAX.height,
    frame: false,
    resizable: true,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: true,
    show: false,
    alwaysOnTop: true,
    backgroundColor: '#1E1E21',
    roundedCorners: true,
    ...(isMac ? { type: 'panel', hiddenInMissionControl: true, acceptFirstMouse: true } : { thickFrame: true }),
    webPreferences: {
      preload: path.join(__dirname, 'preload-app.cjs'),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  lockNavigation(miniWin);
  miniWin.loadURL(rendererURL('mini'));
  const me = miniWin;
  miniSize = keepSize(miniWin, b);
  // also after its page crashed or was refreshed
  miniWin.webContents.on('did-finish-load', () =>
    setTimeout(() => {
      if (miniWin !== me || me.isDestroyed()) return;
      if (lastPlayerState) me.webContents.send('player:state', lastPlayerState);
      sendMiniPrefs();
    }, 250),
  );
  comeBack(miniWin);
  if (isWin) {
    // almost all of it can be dragged; there Windows takes the right-click and the double-click for itself
    miniWin.on('system-context-menu', (e) => {
      e.preventDefault();
      if (!settings.mini.locked) showMiniMenu();
    });
    miniWin.hookWindowMessage(0x00a3, () => !settings.mini.locked && showMain()); // WM_NCLBUTTONDBLCLK
  }
  miniWin.once('ready-to-show', () => {
    if (miniWin !== me || me.isDestroyed()) return; // closed again before it was ready
    applyMiniPin({ repinHere: true });
    miniHoverWatch();
    setTimeout(buildMenu, 500);
    miniWin.showInactive();
    if (lastPlayerState) miniWin.webContents.send('player:state', lastPlayerState);
    sendMiniPrefs();
    if (settings.lyrics.withMini) {
      settings.lyrics.withMini = false;
      setTimeout(() => toggleLyrics(true, { withMini: true }), 450); // after the mini has settled on this Space
    }
  });
  let saveT = null;
  const remember = () => {
    clearTimeout(saveT);
    saveT = setTimeout(() => {
      if (!miniWin || miniWin.isDestroyed()) return;
      const bounds = miniWin.getBounds();
      const d = screen.getDisplayMatching(bounds);
      settings.mini.boundsByDisplay[String(d.id)] = { ...bounds, ...miniSize.read(bounds) };
      settings.mini.lastDisplay = String(d.id);
      saveSettings();
      sendMiniPrefs();
    }, 250);
  };
  miniWin.on('show', () => raiseFloaters());
  createPop();
  miniWin.on('move', () => (placeBadge(), placePop(), remember()));
  let popSize = [b.width, b.height];
  miniWin.on('resize', () => {
    // (while it's being moved the size can jump by 1 from rounding: that's no resize)
    const [w, h] = me.getSize();
    const real = Math.abs(w - popSize[0]) > 2 || Math.abs(h - popSize[1]) > 2;
    placeBadge();
    if (real) ((popSize = [w, h]), closePop());
    remember();
  });
  miniWin.on('closed', () => {
    miniWin = null;
    destroyPop();
    syncBadge();
    pinnedSpace = 0; // next time it opens, it lands on the Space you're on
    if (!quitting) {
      settings.mini.open = false;
      // lyrics switched on from the mini player go and come back with it; switched on anywhere else, they stay
      if (lyricsWin && !lyricsWin.isDestroyed() && !settings.lyrics.alone) {
        settings.lyrics.withMini = true;
        lyricsWin.close();
      }
    }
    saveSettings();
    sendMiniPrefs();
  });
  settings.mini.open = true;
  saveSettings();
}

// ---------------- mini pop-outs: volume + song list ----------------
// One transparent window that is always there but invisible and click-through while closed.
// It's moved into place first, then its page animates the panel in and out, so nothing ever snaps,
// flashes or resizes the mini player. Short players open it above, taller ones beside them.
let popWin = null;
let pop = { kind: null, anchor: null, side: 'above' };
let popTimer = null;
let popAwayAt = 0;
let popClosedAt = 0;
let popHeld = false; // dragging the slider
const POP_PAD = 16; // room for the panel's shadow
const POP_OUT_MS = 240; // matches the close animation in styles.css

function createPop() {
  destroyPop();
  popWin = new BrowserWindow({
    width: 80,
    height: 200,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    ...(isMac ? { type: 'panel', acceptFirstMouse: true, hiddenInMissionControl: true } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload-app.cjs'), contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  const w = popWin;
  comeBack(w);
  w.excludedFromShownWindowsMenu = true;
  w.setIgnoreMouseEvents(true);
  lockNavigation(w);
  w.loadURL(rendererURL('mini-pop'));
  w.once('ready-to-show', () => {
    if (w.isDestroyed()) return;
    if (!isMac) w.setAlwaysOnTop(true, 'screen-saver', 5);
    if (lastPlayerState) w.webContents.send('player:state', lastPlayerState);
    // after the mini has settled on its Space
    setTimeout(() => {
      if (w.isDestroyed()) return;
      w.showInactive();
      syncLyricsSpace(w);
    }, 700);
  });
  w.on('closed', () => popWin === w && (popWin = null));
}
function destroyPop() {
  clearTimeout(popTimer);
  pop = { kind: null, anchor: null, side: 'above' };
  if (popWin && !popWin.isDestroyed()) popWin.destroy();
  popWin = null;
}
function sendPop() {
  const st = { kind: pop.kind, side: pop.side };
  for (const w of [miniWin, popWin]) if (w && !w.isDestroyed()) w.webContents.send('mini:pop', st);
}
/** Where the panel goes: { side, bounds }. Falls back to another side when there's no room. */
function popPlacement(kind, a, b, wa) {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const gap = 8;
  const tall = b.height >= 240;
  const vol = kind === 'vol';
  const w = vol ? 46 : clamp(b.width, 300, 360);
  const want = vol ? 176 : tall ? clamp(b.height, 320, 460) : 380;
  const min = vol ? 176 : 240;
  const room = { above: b.y - wa.y - gap, below: wa.y + wa.height - b.y - b.height - gap, right: wa.x + wa.width - b.x - b.width - gap, left: b.x - wa.x - gap };
  const fits = (s) => (s === 'above' || s === 'below' ? room[s] >= min : room[s] >= w);
  const order = tall ? ['right', 'left', 'above', 'below'] : ['above', 'below', 'right', 'left'];
  const side = order.find(fits) || order[0];
  const beside = side === 'right' || side === 'left';
  const h = Math.round(clamp(want, min, beside ? wa.height - 8 : Math.max(min, room[side])));
  const cx = b.x + a.x + a.w / 2;
  const cy = b.y + a.y + a.h / 2;
  let x = beside ? (side === 'right' ? b.x + b.width + gap : b.x - gap - w) : vol ? cx - w / 2 : b.x + b.width / 2 - w / 2;
  let y = !beside ? (side === 'above' ? b.y - gap - h : b.y + b.height + gap) : vol ? cy - h / 2 : b.y + b.height - h;
  x = clamp(x, wa.x + 2, wa.x + wa.width - w - 2);
  y = clamp(y, wa.y + 2, wa.y + wa.height - h - 2);
  return { side, bounds: { x: Math.round(x) - POP_PAD, y: Math.round(y) - POP_PAD, width: Math.round(w) + POP_PAD * 2, height: h + POP_PAD * 2 } };
}
function placePop() {
  if (!pop.kind || !popWin || popWin.isDestroyed() || !miniWin || miniWin.isDestroyed()) return;
  const b = miniWin.getBounds();
  const p = popPlacement(pop.kind, pop.anchor, b, screen.getDisplayMatching(b).workArea);
  pop.side = p.side;
  popWin.setBounds(p.bounds);
}
function openPop(kind, anchor) {
  if (!popWin || popWin.isDestroyed()) return;
  pop = { kind, anchor, side: 'above' };
  popAwayAt = Date.now() + 1500;
  placePop();
  popWin.setIgnoreMouseEvents(false);
  sendPop();
}
function closePop(then) {
  if (typeof then !== 'function') then = null;
  if (!pop.kind) return then?.();
  pop.kind = null;
  popHeld = false;
  popClosedAt = Date.now();
  sendPop();
  if (popWin && !popWin.isDestroyed()) popWin.setIgnoreMouseEvents(true);
  clearTimeout(popTimer);
  if (then) popTimer = setTimeout(then, POP_OUT_MS);
}
function togglePop(arg) {
  const kind = arg?.kind;
  if (kind !== 'vol' && kind !== 'list') return;
  const n = (v) => Math.max(0, Math.min(2000, Number(v) || 0));
  const anchor = { x: n(arg.x), y: n(arg.y), w: n(arg.w), h: n(arg.h) };
  clearTimeout(popTimer);
  if (pop.kind === kind) return closePop();
  // let whatever is open (or still fading out) leave before the window moves
  if (pop.kind) return closePop(() => openPop(kind, anchor));
  const left = POP_OUT_MS - (Date.now() - popClosedAt);
  if (left > 0) popTimer = setTimeout(() => openPop(kind, anchor), left);
  else openPop(kind, anchor);
}
/** The volume panel leaves by itself a moment after the pointer does. */
function watchPop(p, mini) {
  if (pop.kind !== 'vol' || !popWin || popWin.isDestroyed()) return;
  const over = (r) => p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height;
  if (popHeld || over(mini) || over(popWin.getBounds())) popAwayAt = Date.now() + 900;
  else if (Date.now() > popAwayAt) closePop();
}

// Hover detection done here (not in the page): macOS doesn't send mouse moves to the page over
// draggable areas or to unfocused windows, so the options bar would not appear there.
let miniHoverTimer = null;
let miniHoverState = false;
let miniHoverOffAt = 0;
function miniHoverWatch() {
  clearInterval(miniHoverTimer);
  miniHoverTimer = setInterval(() => {
    if (!miniWin || miniWin.isDestroyed()) return clearInterval(miniHoverTimer);
    const p = screen.getCursorScreenPoint();
    const b = miniWin.getBounds();
    watchPop(p, b);
    const under = !!settings.mini.locked && p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
    if (under !== miniUnder) {
      miniUnder = under;
      glideOpacity(miniOpacity());
    }
    const inside = !settings.mini.locked && p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
    // gesture: the bar only comes up when the pointer reaches the bottom edge;
    // once up, it stays while the pointer is over the mini player
    const atEdge = inside && p.y >= b.y + b.height - 24;
    let want;
    if (miniHoverState) {
      if (inside) miniHoverOffAt = Date.now() + 450;
      want = inside || Date.now() < miniHoverOffAt;
    } else {
      want = atEdge;
      if (want) miniHoverOffAt = Date.now() + 450;
    }
    if (want !== miniHoverState) {
      miniHoverState = want;
      miniWin.webContents.send('mini:hover', want);
    }
  }, 90);
}

function toggleMini(force) {
  const open = miniWin && !miniWin.isDestroyed();
  const want = typeof force === 'boolean' ? force : !open;
  if (want && !open) createMiniWindow();
  else if (!want && open) miniWin.close();
}

/** Global shortcut: bring the mini player to the Space / screen you're on right now. */
function summonMini() {
  if (!miniWin || miniWin.isDestroyed()) return createMiniWindow();
  if (isMac && settings.mini.pin === 'here') applyMiniPin({ repinHere: true });
  const cursorDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const curDisplay = screen.getDisplayMatching(miniWin.getBounds());
  if (cursorDisplay.id !== curDisplay.id) moveMiniToDisplay(cursorDisplay.id);
  miniWin.showInactive();
  if (settings.mini.pin === 'here') setTimeout(() => syncLyricsSpace(), 500);
  setTimeout(raiseFloaters, 80);
}

function moveMiniToDisplay(id) {
  if (!miniWin) return;
  const d = screen.getAllDisplays().find((x) => String(x.id) === String(id));
  if (!d) return;
  miniWin.setBounds(clampToDisplay({ ...savedBoundsFor(d), ...miniSize.get() }, d), true);
  settings.mini.lastDisplay = String(d.id);
  saveSettings();
  sendMiniPrefs();
  if (lyricsWin && !lyricsWin.isDestroyed()) setTimeout(() => lyricsWin && !lyricsWin.isDestroyed() && syncLyrPad(lyricsBoundsHere()), 50);
}

// sleep timer: the player fades the music out, then pauses
let sleepSel = 0; // minutes, 'song' or 0
let sleepReset = null;
let sleepEnd = 0;
function resendSleep() {
  if (sleepSel) sendToMain('mini:cmd', { cmd: 'sleep', arg: sleepSel === 'song' ? 'song' : Math.max(0.01, (sleepEnd - Date.now()) / 60000) });
}
function setSleep(v) {
  sleepSel = v;
  sleepEnd = Date.now() + (Number(v) || 0) * 60000;
  clearTimeout(sleepReset);
  if (typeof v === 'number' && v > 0) sleepReset = setTimeout(() => ((sleepSel = 0), buildMenu()), v * 60000);
  sendToMain('mini:cmd', { cmd: 'sleep', arg: v });
  setTimeout(buildMenu, 100);
}
ipcMain.on('sleep:done', (e) => {
  if (!mainWin || e.sender !== mainWin.webContents) return;
  clearTimeout(sleepReset);
  sleepSel = 0;
  buildMenu();
});
function sleepItems() {
  return [['Off', 0], ['15 minutes', 15], ['30 minutes', 30], ['45 minutes', 45], ['1 hour', 60], ['End of this song', 'song']].map(([label, v]) => ({ label, type: 'radio', checked: sleepSel === v, click: () => setSleep(v) }));
}

let miniMenuAt = 0;
function showMiniMenu() {
  if (!miniWin || Date.now() - miniMenuAt < 300) return; // (a right-click can arrive both ways)
  miniMenuAt = Date.now();
  const displays = screen.getAllDisplays();
  const cur = screen.getDisplayMatching(miniWin.getBounds());
  const tpl = [
    ...(isMac
      ? [
          { label: 'Show on all Spaces & full-screen apps', type: 'radio', checked: settings.mini.pin === 'all', click: () => setMiniPref({ pin: 'all' }) },
          { label: 'Pin to this Space / app only', type: 'radio', checked: settings.mini.pin === 'here', click: () => setMiniPref({ pin: 'here' }, { repinHere: true }) },
          { label: 'Tip: ⌃⌥M brings it to the Space you’re on', enabled: false },
          { type: 'separator' },
        ]
      : []),
    { label: 'Lock (clicks pass through)   ⌃⌥L', type: 'checkbox', checked: !!settings.mini.locked, click: (i) => setMiniPref({ locked: i.checked }) },
    {
      label: 'See-through',
      submenu: [1, 0.85, 0.7, 0.55, 0.4, 0.25].map((v) => ({ label: v === 1 ? 'Solid' : `${Math.round(v * 100)}%`, type: 'radio', checked: Math.abs((settings.mini.opacity ?? 1) - v) < 0.01, click: () => setMiniPref({ opacity: v }) })),
    },
    ...(displays.length > 1
      ? [
          {
            label: 'Move to display',
            submenu: displays.map((d, i) => ({
              label: (d.label || `Display ${i + 1}`) + (d.id === screen.getPrimaryDisplay().id ? ' (main)' : ''),
              type: 'radio',
              checked: d.id === cur.id,
              click: () => moveMiniToDisplay(d.id),
            })),
          },
        ]
      : []),
    { label: 'Sleep timer', submenu: sleepItems() },
    {
      label: 'Size',
      submenu: [
        ['Small bar', 340, 96],
        ['Bar', 420, 120],
        ['Square', 300, 300],
        ['Big', 380, 520],
      ].map(([label, w, h]) => ({ label, click: () => miniWin && sizeMini(clampToDisplay({ ...miniWin.getBounds(), width: w, height: h }, cur)) })),
    },
    {
      label: 'Reset position',
      click: () => {
        delete settings.mini.boundsByDisplay[String(cur.id)];
        sizeMini(savedBoundsFor(cur));
        saveSettings();
      },
    },
    { type: 'separator' },
    { label: 'Open Tomocco Music', click: () => showMain() },
    { label: 'Close mini player', click: () => toggleMini(false) },
  ];
  Menu.buildFromTemplate(tpl).popup({ window: miniWin });
}

function showAddMenu(win) {
  const s = lastPlayerState || {};
  const items = [];
  if (s.contextPlaylist && s.smart) items.push({ label: `Add to “${s.contextPlaylist.title}”`, click: () => sendToMain('mini:cmd', { cmd: 'addTo', arg: s.contextPlaylist.id }) });
  items.push({ label: s.liked ? 'Remove from Liked Music' : 'Save to Liked Music', click: () => sendToMain('mini:cmd', { cmd: 'like' }) });
  items.push({ type: 'separator' });
  items.push({ label: 'Add to playlist', enabled: false });
  for (const p of lastPlaylists.slice(0, 40)) items.push({ label: p.title, click: () => sendToMain('mini:cmd', { cmd: 'addTo', arg: p.id }) });
  items.push({ type: 'separator' });
  items.push({ label: 'New playlist…', click: () => (showMain(), sendToMain('mini:cmd', { cmd: 'newPlaylist' })) });
  Menu.buildFromTemplate(items).popup({ window: win });
}

function setMiniPref(p, opts) {
  settings.mini = { ...settings.mini, ...p };
  saveSettings();
  applyMiniPin(opts);
  setTimeout(buildMenu, 400);
}

/** Keep every floating window (mini, its unlock button, lyrics + their tools) above everything. */
function raiseFloaters() {
  const list = [
    [miniWin, 1],
    [badgeWin, 2],
    [lyricsWin, 2],
    [lyrBadge, 3],
    [lyrEdit, 4],
    [popWin, 5],
  ];
  const native = isMac && macwin.ready();
  for (const [w, rel] of list) {
    if (!w || w.isDestroyed() || !w.isVisible()) continue;
    if (native) macwin.keepOnTop(w);
    else {
      if (!w.isAlwaysOnTop()) w.setAlwaysOnTop(true, 'screen-saver', rel);
      w.moveTop();
    }
  }
}
let floatTimer = null;
function startFloatWatch() {
  clearInterval(floatTimer);
  floatTimer = setInterval(raiseFloaters, 2000);
  const soon = () => setTimeout(raiseFloaters, 60);
  app.on('browser-window-focus', soon);
  app.on('browser-window-blur', soon);
  app.on('activate', soon);
  screen.on('display-added', soon);
  screen.on('display-removed', soon);
  screen.on('display-metrics-changed', soon);
}

/** Start again on the new version, if that disturbs nobody. Once per version, so a bad one can never go round in circles. */
function updateNow() {
  const u = updater?.get();
  if (u?.status !== 'ready' || lastPlayerState?.playing || settings.autoUpdated === u.latest || process.env.TM_NO_AUTORESTART) return false;
  settings.autoUpdated = u.latest;
  saveSettingsNow();
  sendToMain('app:refreshing'); // (it writes down the page you're on and the queue)
  setTimeout(() => {
    session.defaultSession.flushStorageData();
    quitting = true;
    setTimeout(() => updater.restart(), 300);
  }, 250);
  return true;
}

function showMain() {
  if (mainWin && !mainWin.isDestroyed() && !mainWin.isVisible() && updateNow()) return; // back from the background: come back as the new version
  if (!mainWin || mainWin.isDestroyed()) createMainWindow();
  else {
    if (mainWin.isMinimized()) mainWin.restore();
    if (!mainWin.isMaximized() && !mainWin.isFullScreen() && !reachable(mainWin.getBounds())) mainWin.center();
    if (mainWin.webContents.isCrashed()) mainWin.webContents.reload();
    mainWin.show();
    mainWin.focus();
  }
}

// ---------------- desktop lyrics overlay ----------------
let lyricsWin = null;

function lyricsDisplay() {
  if (miniWin && !miniWin.isDestroyed()) return screen.getDisplayMatching(miniWin.getBounds());
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
}
/** Saved spot if it's on the same screen as the mini player, else the default spot on that screen. */
function lyricsBoundsHere() {
  const d = lyricsDisplay();
  const b = settings.lyrics.bounds;
  if (b) {
    const wa = d.workArea;
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    if (cx >= wa.x && cx <= wa.x + wa.width && cy >= wa.y && cy <= wa.y + wa.height) return b;
    // same relative spot on this screen
    const src = screen.getDisplayMatching(b).workArea;
    const rx = (b.x - src.x) / Math.max(1, src.width);
    const ry = (b.y - src.y) / Math.max(1, src.height);
    const width = Math.min(b.width, wa.width - 20);
    const height = Math.min(b.height, wa.height - 20);
    // (never half on the next screen)
    const x = Math.min(Math.round(wa.x + rx * wa.width), wa.x + wa.width - width);
    const y = Math.min(Math.round(wa.y + ry * wa.height), wa.y + wa.height - height);
    return { x: Math.max(wa.x, x), y: Math.max(wa.y, y), width, height };
  }
  return lyricsDefaultBounds(d);
}
// The lyrics box (what you place and resize) vs. the window: while locked, the window reaches further
// out on every side so glows and shadows can fade away instead of being cut at the edge.
const LYR_BLEED = 96;
let lyrPad = { l: 0, t: 0, r: 0, b: 0 };
let lyrPadTimer = null;
let lyrSet = null; // the box as it was chosen, and where the window ended up (Windows rounds a little)
const sameRect = (a, b) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
function lyrBox() {
  const b = lyricsWin.getBounds();
  if (lyrSet?.win === lyricsWin && sameRect(b, lyrSet.at)) return { ...lyrSet.box };
  return { x: b.x + lyrPad.l, y: b.y + lyrPad.t, width: b.width - lyrPad.l - lyrPad.r, height: b.height - lyrPad.t - lyrPad.b };
}
function lyrPadFor(b) {
  if (roaming()) {
    // whole-screen show: the window covers the display (your lyrics box stays remembered)
    // (enableLargerThanScreen lets it reach under the menu bar too, which full-screen apps and games hide)
    const s = roamDisplay().bounds;
    return { l: b.x - s.x, t: b.y - s.y, r: s.x + s.width - b.x - b.width, b: s.y + s.height - b.y - b.height };
  }
  if (!settings.lyrics.locked || settings.lyrics.bgStyle === 'glass') return { l: 0, t: 0, r: 0, b: 0 }; // glass frosts the whole window
  const d = screen.getDisplayMatching(b).bounds; // never past the screen: macOS may push the window back
  const c = (v) => Math.max(0, Math.min(LYR_BLEED, Math.round(v)));
  return { l: c(b.x - d.x), t: c(b.y - screen.getDisplayMatching(b).workArea.y), r: c(d.x + d.width - b.x - b.width), b: c(d.y + d.height - b.y - b.height) };
}
function setLyrBox(b, animate = false) {
  lyrPad = lyrPadFor(b);
  const p = lyrPad;
  lyricsWin.setBounds({ x: b.x - p.l, y: b.y - p.t, width: b.width + p.l + p.r, height: b.height + p.t + p.b }, animate);
  lyrSet = animate && isMac ? null : { win: lyricsWin, box: { x: b.x, y: b.y, width: b.width, height: b.height }, at: lyricsWin.getBounds() };
}
/** The page centres the box by these shares, so growing the window never moves the words. */
function lyrBoxInfo(b, p) {
  return { roam: roaming(), w: b.width, h: b.height, fx: p.l + p.r ? p.l / (p.l + p.r) : 0.5, fy: p.t + p.b ? p.t / (p.t + p.b) : 0.5 };
}
/** Grow / shrink the window around the box. The page is told first when growing, last when shrinking. */
function syncLyrPad(to) {
  clearTimeout(lyrPadTimer);
  if (!lyricsWin || lyricsWin.isDestroyed()) return;
  const b = to || lyrBox(); // `to`: glide the box to a new place
  const next = lyrPadFor(b);
  const send = (box) => lyricsWin && !lyricsWin.isDestroyed() && lyricsWin.webContents.send('lyrics:prefs', { box });
  if (next.l + next.t + next.r + next.b) {
    send(lyrBoxInfo(b, next));
    lyrPadTimer = setTimeout(() => {
      if (!lyricsWin || lyricsWin.isDestroyed() || !settings.lyrics.locked) return;
      setLyrBox(b, !!to);
      send(lyrBoxInfo(b, lyrPad)); // (once more: just opened, the page may not have been listening yet)
    }, 60);
  } else {
    setLyrBox(b, !!to);
    lyrPadTimer = setTimeout(() => send(null), 80);
  }
}

function lyricsDefaultBounds(display) {
  const d = (display || lyricsDisplay()).workArea;
  const width = Math.min(1000, Math.round(d.width * 0.62));
  const height = 170;
  return { x: d.x + Math.round((d.width - width) / 2), y: d.y + d.height - height - 40, width, height };
}

let lastLyrState = '';
let lyrOthersTimer = null;
function sendLyricsPrefs({ styleOnly = false } = {}) {
  const prefs = { ...settings.lyrics, open: !!(lyricsWin && !lyricsWin.isDestroyed()), isMac };
  if (lyricsWin && !lyricsWin.isDestroyed()) lyricsWin.webContents.send('lyrics:prefs', prefs);
  if (lyrEdit && !lyrEdit.isDestroyed() && !styleOnly) lyrEdit.webContents.send('lyrics:prefs', prefs); // editor already knows what it just set
  const state = prefs.open + '|' + !!prefs.locked;
  const toOthers = () => {
    if (miniWin && !miniWin.isDestroyed()) miniWin.webContents.send('lyrics:prefs', prefs);
    sendToMain('lyrics:prefs', prefs);
  };
  clearTimeout(lyrOthersTimer);
  if (state !== lastLyrState) {
    lastLyrState = state;
    toOthers(); // on/off and editing changes: right away
  } else lyrOthersTimer = setTimeout(toOthers, 400); // look changes: once, after you stop dragging
}

function applyLyricsLook() {
  if (!lyricsWin || lyricsWin.isDestroyed()) return;
  const L = settings.lyrics;
  syncLyricsEditor();
  lyricsWin.setIgnoreMouseEvents(!!L.locked && !grabbing);
  lyricsWin.setResizable(!L.locked);
  lyricsWin.setMovable(!L.locked);
  if (isMac) setTimeout(() => syncLyricsSpace(lyricsWin), 120);
  else lyricsWin.setAlwaysOnTop(true, 'screen-saver', 2);
  sendLyricsPrefs();
  syncLyrPad();
  syncLyrRest(); // editing brings them back, finishing while paused puts them away again
}

// Paused (or nothing on): the lyrics, the whole-screen show and the beat show leave your screen, and everything that feeds
// them rests too. They're back the moment the music is. While you edit the lyrics they stay.
let lyrResting = false;
let lyrRestT = null;
let lyrPeek = 0; // you just switched them on yourself: show them for a moment, even when paused
const lyrWanted = () => !!lastPlayerState?.playing || !settings.lyrics.locked;
function lyrPutAway() {
  lyrRestT = null;
  if (!lyricsWin || lyricsWin.isDestroyed() || lyrWanted() || !lyrResting) return;
  if (isMac) lyricsWin.setOpacity(0); // (hiding it would make macOS forget which Space it's on)
  else lyricsWin.hide();
}
function syncLyrRest({ now = false } = {}) {
  if (!lyricsWin || lyricsWin.isDestroyed()) return;
  const w = lyricsWin;
  const tell = () => w.webContents.send('lyrics:prefs', { rest: lyrResting });
  if (lyrWanted()) {
    if (lastPlayerState?.playing) lyrPeek = 0; // a pause from here on is a real one
    clearTimeout(lyrRestT);
    lyrRestT = null;
    if (!lyrResting) return;
    lyrResting = false;
    sceneAt = 0; // the screen may look different by now
    spaceSent = '';
    tell();
    if (isMac) w.setOpacity(1);
    else {
      w.showInactive();
      w.setAlwaysOnTop(true, 'screen-saver', 2);
    }
    return;
  }
  if (lyrResting || (lyrRestT && !now)) return;
  clearTimeout(lyrRestT);
  const rest = () => {
    lyrRestT = null;
    if (w.isDestroyed() || w !== lyricsWin || lyrWanted()) return;
    lyrResting = true;
    if (grabbing) setGrab(false);
    hideLyrBadge(true);
    tell(); // the page fades out first
    lyrRestT = setTimeout(lyrPutAway, now ? 0 : 320);
  };
  if (now) rest();
  else lyrRestT = setTimeout(rest, Math.max(120, lyrPeek - Date.now()));
}

function createLyricsWindow() {
  if (lyricsWin && !lyricsWin.isDestroyed()) return syncLyrRest();
  clearTimeout(lyrRestT);
  lyrRestT = null;
  lyrResting = false;
  const b = lyricsBoundsHere();
  settings.lyrics.locked = true;
  winGlass = false;
  lyrPad = { l: 0, t: 0, r: 0, b: 0 };
  lyricsWin = new BrowserWindow({
    ...b,
    minWidth: 260,
    minHeight: 60,
    frame: false,
    transparent: true,
    resizable: isMac,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    focusable: true,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    ...(isMac ? { type: 'panel', acceptFirstMouse: true, hiddenInMissionControl: true, enableLargerThanScreen: true } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload-app.cjs'), contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  comeBack(lyricsWin, () => !lyrResting);
  const me = lyricsWin;
  lockNavigation(lyricsWin);
  lyricsWin.loadURL(rendererURL('lyrics'));
  lyricsWin.once('ready-to-show', () => {
    if (lyricsWin !== me || me.isDestroyed()) return; // closed again before it was ready
    applyLyricsLook();
    applyLyricsGlass();
    if (lyricsWin !== me) return;
    if (lyrWanted() || lyrPeek > Date.now()) lyricsWin.showInactive();
    else if (isMac) (lyricsWin.setOpacity(0), lyricsWin.showInactive());
    syncLyrRest({ now: !lyrWanted() && lyrPeek <= Date.now() });
    setTimeout(syncAdaptive, 600);
    if (settings.lyrics.roam) {
      setTimeout(setRoam, 900);
      setTimeout(() => askScreenAccess('The whole screen show'), 4000); // only if it's missing
    }
    if (lastPlayerState) lyricsWin.webContents.send('player:state', lastPlayerState);
  });
  const remember = () => {
    if (!lyricsWin || lyricsWin.isDestroyed()) return;
    if (roaming() || Date.now() < roamQuiet) return; // your own spot stays saved while the lyrics roam
    settings.lyrics.bounds = lyrBox();
    saveSettings();
  };
  lyricsWin.on('moved', () => (remember(), placeLyrBadge(), placeLyricsEditor()));
  lyricsWin.on('resized', () => (remember(), placeLyrBadge(), placeLyricsEditor()));
  let placeT = null;
  const placeSoon = () => {
    if (placeT) return;
    placeT = setTimeout(() => ((placeT = null), placeLyricsEditor()), 16);
  };
  lyricsWin.on('move', placeSoon);
  lyricsWin.on('resize', placeSoon);
  lyricsWin.on('closed', () => {
    lyricsWin = null;
    clearTimeout(lyrRestT);
    lyrRestT = null;
    lyrResting = false;
    clearInterval(adaptTimer);
    clearInterval(roamTimer);
    clearInterval(mouseTimer);
    grabWant = grabbing = false;
    roamOn = false;
    if (listeners.delete('lyrics')) syncListening();
    syncLyricsEditor();
    clearInterval(lyrHoverTimer);
    hideLyrBadge(true);
    if (!quitting) settings.lyrics.open = false;
    saveSettings();
    sendLyricsPrefs();
    setTimeout(buildMenu, 100);
  });
  settings.lyrics.open = true;
  saveSettings();
  setTimeout(buildMenu, 300);
}

// While the lyrics are locked (click-through), watch the pointer: hovering them shows a
// small "customize" button in their corner (its own clickable window).
let lyrBadge = null;
let lyrHoverTimer = null;
let lyrHideAt = 0;
function lyricsHoverWatch() {
  clearInterval(lyrHoverTimer);
  lyrHoverTimer = setInterval(() => {
    const open = lyricsWin && !lyricsWin.isDestroyed();
    if (!open || !settings.lyrics.locked || roaming() || lyrResting) return hideLyrBadge(true); // roaming lyrics step aside instead
    const p = screen.getCursorScreenPoint();
    const b = lyrBox();
    const inside = p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height;
    if (inside) {
      lyrHideAt = Date.now() + 1400;
      showLyrBadge();
    } else if (Date.now() > lyrHideAt) hideLyrBadge();
  }, 160);
}
function placeLyrBadge() {
  if (!lyrBadge || lyrBadge.isDestroyed() || !lyricsWin || lyricsWin.isDestroyed()) return;
  const b = lyrBox();
  lyrBadge.setBounds({ x: b.x + b.width - 84, y: b.y + 6, width: 78, height: 32 });
}
function showLyrBadge() {
  if (lyrBadge && !lyrBadge.isDestroyed()) {
    placeLyrBadge();
    if (!lyrBadge.isVisible()) lyrBadge.showInactive();
    return;
  }
  lyrBadge = new BrowserWindow({
    width: 78,
    height: 32,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    ...(isMac ? { type: 'panel', acceptFirstMouse: true, hiddenInMissionControl: true } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload-app.cjs'), contextIsolation: true, sandbox: true },
  });
  lockNavigation(lyrBadge);
  lyrBadge.loadURL(rendererURL('lbadge'));
  lyrBadge.once('ready-to-show', () => {
    if (!lyrBadge || lyrBadge.isDestroyed()) return;
    placeLyrBadge();
    if (isMac) syncLyricsSpace(lyrBadge);
    else lyrBadge.setAlwaysOnTop(true, 'screen-saver', 3);
    lyrBadge.showInactive();
  });
  lyrBadge.on('closed', () => (lyrBadge = null));
}
function hideLyrBadge(destroy) {
  if (!lyrBadge || lyrBadge.isDestroyed()) return;
  if (destroy) lyrBadge.destroy();
  else if (lyrBadge.isVisible()) lyrBadge.hide();
}

// Editor toolbar: its own small window next to the lyrics, so the lyrics area shows its true size.
let lyrEdit = null;
let EDIT_W = 676;
let EDIT_H = 240;
function placeLyricsEditor() {
  if (!lyrEdit || lyrEdit.isDestroyed() || !lyricsWin || lyricsWin.isDestroyed()) return;
  const b = lyrBox();
  const wa = screen.getDisplayMatching(b).workArea;
  const w = Math.min(EDIT_W, wa.width - 16);
  let x = Math.round(b.x + b.width / 2 - w / 2);
  x = Math.max(wa.x + 8, Math.min(x, wa.x + wa.width - w - 8));
  let y = b.y - EDIT_H - 10;
  // the side is chosen for the opened-up editor, so it never jumps when "Fine-tune" opens
  const above = b.y - (settings.lyrics.roam ? 600 : 430) > wa.y || b.y - wa.y > wa.y + wa.height - b.y - b.height;
  if (!above) y = b.y + b.height + 10;
  y = Math.max(wa.y + 4, y);
  if (lyrEdit.side !== above) {
    lyrEdit.side = above;
    lyrEdit.webContents.send('lyrics:prefs', { editSide: above ? 'above' : 'below' });
  }
  if (y + EDIT_H > wa.y + wa.height) y = Math.max(wa.y + 4, Math.min(b.y + 10, wa.y + wa.height - EDIT_H - 4));
  lyrEdit.setBounds({ x, y, width: w, height: EDIT_H });
}
function syncLyricsEditor() {
  const need = lyricsWin && !lyricsWin.isDestroyed() && !settings.lyrics.locked;
  if (!need) {
    if (lyrEdit && !lyrEdit.isDestroyed()) lyrEdit.destroy();
    lyrEdit = null;
    return;
  }
  if (lyrEdit && !lyrEdit.isDestroyed()) return placeLyricsEditor();
  lyrEdit = new BrowserWindow({
    width: EDIT_W,
    height: EDIT_H,
    frame: false,
    transparent: true,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    ...(isMac ? { type: 'panel', acceptFirstMouse: true, hiddenInMissionControl: true } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload-app.cjs'), contextIsolation: true, sandbox: true },
  });
  lockNavigation(lyrEdit);
  lyrEdit.loadURL(rendererURL('lyrics-edit'));
  lyrEdit.once('ready-to-show', () => {
    if (!lyrEdit || lyrEdit.isDestroyed()) return;
    placeLyricsEditor();
    if (isMac) syncLyricsSpace(lyrEdit);
    else lyrEdit.setAlwaysOnTop(true, 'screen-saver', 4);
    setTimeout(() => lyrEdit && !lyrEdit.isDestroyed() && !lyrEdit.isVisible() && lyrEdit.showInactive(), 400);
    lyrEdit.webContents.send('lyrics:prefs', { ...settings.lyrics, open: true, isMac, editSide: lyrEdit.side ? 'above' : 'below' });
  });
  lyrEdit.on('closed', () => (lyrEdit = null));
}

/** withMini: switched on from the mini player, so they close with it. Anywhere else they need no mini player at all. */
function toggleLyrics(force, { byHand = false, withMini = false } = {}) {
  if (byHand) lyrPeek = Date.now() + 5000;
  const open = lyricsWin && !lyricsWin.isDestroyed();
  const want = typeof force === 'boolean' ? force : !open;
  settings.lyrics.withMini = false; // (on already, or not wanted: nothing left to bring back)
  if (want && !open) {
    settings.lyrics.alone = !withMini;
    createLyricsWindow();
  } else if (!want && open) lyricsWin.close();
  sendLyricsPrefs();
}

let winGlass = false;
function renewLyricsWindow() {
  const locked = settings.lyrics.locked;
  lyricsWin.once('closed', () =>
    setTimeout(() => {
      createLyricsWindow();
      if (!locked) setTimeout(() => setLyricsPref({ locked: false }), 900);
    }, 60),
  );
  lyricsWin.close();
}
// Frosted glass behind the lyrics: the OS blurs whatever is behind the window.
function applyLyricsGlass() {
  if (!lyricsWin || lyricsWin.isDestroyed()) return;
  const on = settings.lyrics.bgStyle === 'glass' && !roaming(); // glass would frost the whole screen
  try {
    if (isMac) {
      lyricsWin.setVibrancy(on ? 'hud' : null);
      macwin.roundWindow(lyricsWin, on ? settings.lyrics.radius ?? 18 : 0);
    }
    else if (process.platform === 'win32' && lyricsWin.setBackgroundMaterial && on !== winGlass) {
      // switching glass off leaves the window solid instead of see-through: start with a fresh one
      if (on) lyricsWin.setBackgroundMaterial('acrylic');
      else renewLyricsWindow();
      winGlass = on;
    }
  } catch {}
}

// Adaptive: look at what's on screen right around the lyrics (never under them, so we never
// read our own text) and tell the lyrics how bright it is and what colour it leans to.
let adaptTimer = null;
let adaptBusy = false;
let adaptLast = null;
function sendAdapt(a) {
  adaptLast = a;
  for (const w of [lyricsWin, lyrEdit]) if (w && !w.isDestroyed()) w.webContents.send('lyrics:adapt', a);
}
function syncAdaptive() {
  clearInterval(adaptTimer);
  adaptTimer = null;
  if (settings.lyrics.adapt !== 'match' || !lyricsWin || lyricsWin.isDestroyed()) {
    if (adaptLast) sendAdapt(null);
    return;
  }
  adaptTimer = setInterval(sampleBehindLyrics, 1500);
  sampleBehindLyrics();
}
// ---------- asking for Screen Recording (macOS) ----------
const canSeeScreen = () => !isMac || systemPreferences.getMediaAccessStatus('screen') === 'granted';
let askingScreen = false;
/** Explain, send the person to the right switch, notice when it's on, and offer the restart macOS needs. */
async function askScreenAccess(what) {
  if (canSeeScreen() || askingScreen) return;
  askingScreen = true;
  try {
    const over = mainWin && !mainWin.isDestroyed() && mainWin.isVisible() && !mainWin.isMinimized() ? [mainWin] : [];
    const r = await dialog.showMessageBox(...over, {
      type: 'info',
      message: `${what} needs to see your screen`,
      detail: 'macOS calls this “Screen Recording”. Tomocco Music looks at a tiny copy of your screen to find empty space and matching colours. Nothing is saved or sent anywhere.\n\nIn the settings window, switch on Tomocco Music.',
      buttons: ['Allow…', 'Not now'],
      defaultId: 0,
      cancelId: 1,
    });
    if (r.response !== 0) return;
    // asking for a picture once puts the app on macOS's list (and shows its own question the first time)
    await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 16, height: 16 } }).catch(() => {});
    shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
    for (let i = 0; i < 150 && !canSeeScreen(); i++) await new Promise((f) => setTimeout(f, 2000));
    if (!canSeeScreen()) return;
    const again = await dialog.showMessageBox({ type: 'info', message: 'Access is on', detail: 'Tomocco Music needs to restart once to use it. Your song and place are kept.', buttons: ['Restart now', 'Later'], defaultId: 0, cancelId: 1 });
    if (again.response === 0) {
      saveSettingsNow();
      cleanEnv();
      app.relaunch();
      app.quit();
    }
  } catch {
  } finally {
    askingScreen = false;
  }
}
// what the app may do on this computer, shown under Settings > Permissions and next to the show's switch
ipcMain.handle('perm:list', () => (isMac ? [{ id: 'screen', on: canSeeScreen() }] : []));
ipcMain.handle('perm:ask', (_e, id) => {
  if (id !== 'screen' || !isMac) return;
  if (canSeeScreen()) shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture');
  else askScreenAccess('The whole screen show and matching colours');
});

// one small screenshot shared by the adaptive colours and the whole-screen mode
let grabbed = { at: 0, id: 0, p: null };
function grabScreen(d) {
  if (grabbed.p && grabbed.id === d.id && Date.now() - grabbed.at < 700) return grabbed.p;
  const W = 480;
  const H = Math.round((d.bounds.height * W) / d.bounds.width);
  const slow = () =>
    desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: W, height: H } }).then((sources) => {
      const src = sources.find((x) => String(x.display_id) === String(d.id)) || sources[0];
      if (!src || src.thumbnail.isEmpty()) throw new Error('no capture');
      return src.thumbnail;
    });
  const p = isWin
    ? winwin.picture(screen.dipToScreenRect(null, d.bounds), W, H, path.join(app.getPath('userData'), 'picture-guard.json')).then((px) => (px ? { getSize: () => ({ width: W, height: H }), toBitmap: () => px, isEmpty: () => false } : slow()))
    : slow();
  grabbed = { at: Date.now(), id: d.id, p };
  p.catch(() => (grabbed.p = null));
  return p;
}

// ---------- whole-screen lyrics (experimental) ----------
// The page runs the show (src/lib/stage.js). This part is its eyes: a coarse map of the screen (where
// there's detail, what moves, colours), the open windows and the pointer. All of it stays in memory.
let roamTimer = null;
let roamOn = false;
let roamDisplayId = null;
let roamQuiet = 0;
let roamAway = 0;
let sceneAt = 0;
let sceneBusy = false;
let scenePrev = null;
let spaceSent = '';
let spaceAt = 0;
let mouseTimer = null;
let mouseAt = '';
let mouseDown = false;
let grabWant = false; // the pointer is on a word
let grabbing = false; // ...and the show has the mouse, so the word can be dragged
let winsAt = 0;
let winsLast = [];
const buttonDown = () => (isMac ? macwin.buttonDown() : winwin.buttonDown());
const optionDown = () => (isMac ? macwin.optionDown() : winwin.optionDown());
/** Open windows in screen points, front to back. */
function openWindows() {
  if (isMac) return macwin.listWindows(process.pid);
  if (Date.now() - winsAt < 200) return winsLast;
  winsAt = Date.now();
  try {
    winsLast = winwin.list(process.pid).map((w) => ({ id: w.id, app: w.app, ...screen.screenToDipRect(null, w) }));
  } catch {
    winsLast = [];
  }
  return winsLast;
}
function setGrab(on) {
  if (on === grabbing || !lyricsWin || lyricsWin.isDestroyed()) return;
  grabbing = on;
  lyricsWin.setIgnoreMouseEvents(!on);
}
let ownRects = []; // where our own words are, so their colours aren't mistaken for the app's
ipcMain.on('stage:own', (e, l) => {
  if (lyricsWin && !lyricsWin.isDestroyed() && e.sender === lyricsWin.webContents && Array.isArray(l)) ownRects = l.slice(0, 80);
});
/** The window you're really looking at: the first one that shows a good part of itself on this screen. */
function frontWindow(S) {
  const list = openWindows();
  if (isMac) {
    // macOS says which app it is; its windows say how much of the screen it takes
    const a = macwin.frontApp();
    if (a.name) {
      const mine = list.filter((f) => f.pid === a.pid && f.x < S.x + S.width && f.y < S.y + S.height && f.x + f.width > S.x && f.y + f.height > S.y);
      const big = mine.sort((p, q) => q.width * q.height - p.width * p.height)[0];
      if (big) return { ...big, app: a.name, full: big.x <= S.x + 2 && big.y <= S.y + 2 && big.x + big.width >= S.x + S.width - 2 && big.y + big.height >= S.y + S.height - 2 };
      // no window to be found: the app draws straight to the screen (or has only its desktop, like Finder)
      if (!list.length || !/^finder$/i.test(a.name)) return { app: a.name, id: 0, x: S.x, y: S.y, width: S.width, height: S.height, full: !list.length };
    }
  }
  for (const f of list) {
    const vw = Math.min(f.x + f.width, S.x + S.width) - Math.max(f.x, S.x);
    const vh = Math.min(f.y + f.height, S.y + S.height) - Math.max(f.y, S.y);
    if (vw > 0 && vh > 0 && (vw * vh) / (S.width * S.height) > 0.12) return { ...f, full: vw >= S.width - 2 && vh >= S.height - 2 };
  }
  return null;
}
let stageSees = { app: '', colours: [], at: 0, error: '' }; // shown in the lyrics editor
/** Colour scheme of the window in front (the whole screen if that can't be told). */
function screenPalette(bmp, w, h, k, S, front) {
  const skip = new Uint8Array(w * h);
  for (const r of ownRects) {
    const xa = Math.max(0, Math.floor((r[0] - 24) * k)), xb = Math.min(w, Math.ceil((r[0] + r[2] + 24) * k));
    if (!(xb > xa)) continue;
    for (let y = Math.max(0, Math.floor((r[1] - 24) * k)); y < Math.min(h, (r[1] + r[3] + 24) * k); y++) skip.fill(1, y * w + xa, y * w + xb);
  }
  // the mini player isn't part of the app either
  for (const m of [miniWin, popWin]) {
    if (!m || m.isDestroyed() || !m.isVisible()) continue;
    const b = m.getBounds();
    const xa = Math.max(0, Math.floor((b.x - S.x - 6) * k)), xb = Math.min(w, Math.ceil((b.x - S.x + b.width + 6) * k));
    if (xb > xa) for (let y = Math.max(0, Math.floor((b.y - S.y - 6) * k)); y < Math.min(h, (b.y - S.y + b.height + 6) * k); y++) skip.fill(1, y * w + xa, y * w + xb);
  }
  const box = front && !front.full ? [front.x - S.x, front.y - S.y, front.x - S.x + front.width, front.y - S.y + front.height].map((v) => v * k) : [0, 0, w, h];
  const p = palette(bmp, w, h, box, skip) || palette(bmp, w, h, [0, 0, w, h], skip) || palette(bmp, w, h, [0, 0, w, h], null);
  return p && { ...p, app: front?.app || '', full: !!front?.full };
}
ipcMain.handle('stage:sees', () => ({ ...stageSees, note: isMac && !stageSees.app ? macwin.status().error || 'no name from macOS' : '' }));
ipcMain.on('stage:grab', (e, on) => {
  if (!lyricsWin || lyricsWin.isDestroyed() || e.sender !== lyricsWin.webContents) return;
  grabWant = on;
  if (roaming()) mouseTick();
});
/** Follows the pointer for the show, and notices clicks (they still go to whatever you clicked). */
function mouseTick() {
  if (!roaming() || lyrResting) return;
  const down = buttonDown();
  // the show never takes your mouse by itself: every click goes to the app you're in. Only while you hold Option (Alt)
  // on a word does it, so the word can be dragged (never halfway through a drag in another app)
  if (!down) setGrab(grabWant && optionDown());
  const c = screen.getCursorScreenPoint();
  const at = c.x + ',' + c.y;
  const clicked = down && !mouseDown && !grabbing;
  mouseDown = down;
  if (at === mouseAt && !clicked) return;
  mouseAt = at;
  const D = lyricsWin.getBounds();
  const p = { x: c.x - D.x, y: c.y - D.y };
  lyricsWin.webContents.send('lyrics:space', clicked ? { cursor: p, click: p } : { cursor: p });
}
const roaming = () => !!(roamOn && settings.lyrics.roam && settings.lyrics.locked && lyricsWin && !lyricsWin.isDestroyed());
const roamDisplay = () => screen.getAllDisplays().find((d) => d.id === roamDisplayId) || screen.getPrimaryDisplay();
/** Start / stop the show to match the settings (it rests while you edit the lyrics). */
function setRoam() {
  if (!lyricsWin || lyricsWin.isDestroyed()) return;
  const want = !!(settings.lyrics.roam && settings.lyrics.locked);
  if (want === roamOn) return;
  const home = lyrBox();
  roamQuiet = Date.now() + 1500;
  clearInterval(roamTimer);
  scenePrev = null;
  spaceSent = '';
  if (want) {
    if (!settings.lyrics.bounds) settings.lyrics.bounds = home;
    roamDisplayId = screen.getDisplayMatching(home).id;
    roamOn = true;
    sceneAt = 0;
    roamTimer = setInterval(roamTick, 70);
    if (!isMac) winwin.load(path.join(app.getPath('userData'), 'winwin-guard.json'));
    clearInterval(mouseTimer);
    mouseTimer = setInterval(mouseTick, 30);
    if (!isMac) lyricsWin.setFocusable(false); // picking up a word must not take the keyboard from your game or app
  } else {
    roamOn = false;
    clearInterval(mouseTimer);
    grabWant = grabbing = false;
    if (!isMac) lyricsWin.setFocusable(true);
    lyricsWin.setIgnoreMouseEvents(!!settings.lyrics.locked);
  }
  syncLyrPad(want ? home : settings.lyrics.bounds || home);
  applyLyricsGlass();
}
function roamTick() {
  if (!roaming() || lyrResting) return;
  const cursor = screen.getCursorScreenPoint();
  const d = roamDisplay();
  const there = screen.getDisplayNearestPoint(cursor);
  // working on another screen for a while? the show moves there
  roamAway = there.id !== d.id ? roamAway + 1 : 0;
  if (roamAway > 40) {
    roamAway = 0;
    roamDisplayId = there.id;
    scenePrev = null;
    sceneAt = 0;
    const w = Math.min(lyrBox().width, there.bounds.width - 40);
    return syncLyrPad({ x: there.bounds.x + 20, y: there.bounds.y + 40, width: w, height: 170 });
  }
  const D = { ...lyricsWin.getBounds() }; // where the stage really is
  const rel = (b) => ({ x: b.x - D.x, y: b.y - D.y, w: b.width, h: b.height });
  const ours = [miniWin, badgeWin, pop.kind ? popWin : null].filter((w) => w && !w.isDestroyed() && w.isVisible());
  const space = { avoid: ours.map((w) => rel(w.getBounds())), windows: openWindows().map((w) => ({ id: w.id, app: w.app, ...rel(w) })).filter((w) => w.x < D.width && w.y < D.height && w.x + w.w > 0 && w.y + w.h > 0) };
  const key = JSON.stringify(space);
  // (repeated now and then, in case the page wasn't ready for the first one)
  if (key !== spaceSent || Date.now() - spaceAt > 2500) {
    spaceSent = key;
    spaceAt = Date.now();
    lyricsWin.webContents.send('lyrics:space', space);
  }
  if (lastPlayerState?.playing && !sceneBusy && Date.now() - sceneAt > 1100) lookAtScreen(d);
}
const inTime = (ms, p) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('no picture in time')), ms))]);
// Asking for a window's own picture holds up the whole app on Windows (a quarter of a second each time), and many full-screen
// programs give a black one there too: then it's asked for only now and then. The quick picture is still tried every time.
let askedWin = { id: 0, next: 0 };
/** A small picture of the screen; if macOS won't give one (some full-screen games), of the game's own window. */
async function lookAt(d, front) {
  try {
    const img = await inTime(4000, grabScreen(d));
    const bmp = img.toBitmap();
    let some = false;
    for (let i = 0; i < bmp.length && !some; i += 404) some = bmp[i] > 6 || bmp[i + 1] > 6 || bmp[i + 2] > 6;
    if (some || !front?.full) return img;
    throw new Error('black picture');
  } catch (e) {
    grabbed.p = null;
    if (!front?.full) throw e;
    if (isWin) {
      if (askedWin.id === front.id && Date.now() < askedWin.next) throw e;
      askedWin = { id: front.id, next: Date.now() + 120000 };
    }
    const list = await inTime(4000, desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 480, height: Math.round((d.bounds.height * 480) / d.bounds.width) } }));
    const src = list.find((x) => x.id.split(':')[1] === String(front.id)) || list.find((x) => front.app && x.name === front.app);
    if (!src || src.thumbnail.isEmpty()) throw e;
    const own = src.thumbnail.resize({ width: 480, height: Math.round((d.bounds.height * 480) / d.bounds.width) });
    if (isWin && own.toBitmap().some((v, i) => i % 4 < 3 && v > 6)) askedWin.next = Date.now() + 15000; // (it works: a little more often)
    return own;
  }
}
async function lookAtScreen(d) {
  sceneBusy = true;
  sceneAt = Date.now();
  try {
    const front = frontWindow(d.bounds);
    const img = await lookAt(d, front);
    if (!roaming()) return;
    const { width: w, height: fullH } = img.getSize();
    // the part of the screen the stage covers
    const D = d.bounds;
    const S = lyricsWin.getBounds();
    const k = w / D.width;
    const skip = Math.max(0, Math.min(fullH - 40, Math.round((S.y - D.y) * k)));
    const h = Math.min(fullH - skip, Math.round(S.height * k));
    const bmp = img.toBitmap().subarray(skip * w * 4); // BGRA
    const C = 8;
    const cols = Math.floor(w / C);
    const rows = Math.floor(h / C);
    const grey = new Uint8Array(w * h);
    for (let i = 0; i < grey.length; i++) grey[i] = (bmp[i * 4] * 29 + bmp[i * 4 + 1] * 150 + bmp[i * 4 + 2] * 77) >> 8;
    const dd = new Uint8Array(cols * rows);
    const mm = new Uint8Array(cols * rows);
    const rgb = new Uint8Array(cols * rows * 3);
    const prev = scenePrev && scenePrev.length === grey.length ? scenePrev : null;
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        let e = 0;
        let mv = 0;
        let r = 0;
        let g = 0;
        let b = 0;
        for (let py = y * C; py < (y + 1) * C; py++)
          for (let px = x * C; px < (x + 1) * C; px++) {
            const q = py * w + px;
            if (px + 1 < w) e += Math.abs(grey[q] - grey[q + 1]);
            if (py + 1 < h) e += Math.abs(grey[q] - grey[q + w]);
            if (prev) mv += Math.abs(grey[q] - prev[q]);
            b += bmp[q * 4];
            g += bmp[q * 4 + 1];
            r += bmp[q * 4 + 2];
          }
        const i = y * cols + x;
        const n = C * C;
        dd[i] = Math.min(255, (e / n / 26) * 255);
        mm[i] = Math.min(255, (mv / n / 12) * 255);
        rgb[i * 3] = r / n;
        rgb[i * 3 + 1] = g / n;
        rgb[i * 3 + 2] = b / n;
      }
    scenePrev = grey;
    // an all-black picture means macOS hasn't given permission: say nothing rather than guess
    if (!process.env.TM_BLACK_OK && !grey.some((v) => v > 4) && !(isMac && systemPreferences.getMediaAccessStatus('screen') === 'granted')) return;
    // a full-screen app hides the menu bar and the Dock
    const wa = front?.full ? S : d.workArea;
    let look = null;
    try {
      look = screenPalette(bmp, w, h, k, S, front);
    } catch (e) {
      stageSees = { ...stageSees, error: String(e?.message || e).slice(0, 120) };
    }
    if (look) stageSees = { app: look.app, colours: [look.main, look.second, look.accent].filter(Boolean), at: Date.now(), error: '' };
    lyricsWin.webContents.send('lyrics:scene', { cols, rows, d: dd, m: mm, rgb, look, inset: { l: Math.max(0, wa.x - S.x), t: Math.max(0, wa.y - S.y), r: Math.max(0, S.x + S.width - wa.x - wa.width), b: Math.max(0, S.y + S.height - wa.y - wa.height) } });
  } catch (e) {
    stageSees = { ...stageSees, error: String(e?.message || e).slice(0, 120) };
    if (process.env.TM_DEBUG) console.log('scene:', e);
  } finally {
    sceneBusy = false;
  }
}

async function sampleBehindLyrics() {
  if (roaming() || lyrResting) return; // the show works out its own colours, spot by spot
  if (adaptBusy || !lyricsWin || lyricsWin.isDestroyed() || !lyricsWin.isVisible()) return;
  if (isMac && systemPreferences.getMediaAccessStatus && systemPreferences.getMediaAccessStatus('screen') === 'denied') {
    sendAdapt({ status: 'needs-permission' });
    return;
  }
  adaptBusy = true;
  try {
    const lb = lyrBox();
    const d = screen.getDisplayMatching(lb);
    const scale = 480 / d.bounds.width;
    const img = await grabScreen(d);
    const { width: iw, height: ih } = img.getSize();
    const bmp = img.toBitmap(); // BGRA
    // a band around the lyrics window, in thumbnail pixels
    const pad = Math.max(6, Math.round(40 * scale));
    // (leaving out our own haze, or the lyrics would keep reacting to themselves)
    const hazy = settings.lyrics.locked && (settings.lyrics.bgStyle || 'shadow') === 'shadow';
    const ox = hazy ? 72 : 14;
    const oy = hazy ? 44 : 14;
    const x0 = Math.round((lb.x - ox - d.bounds.x) * scale);
    const y0 = Math.round((lb.y - oy - d.bounds.y) * scale);
    const x1 = Math.round((lb.x + lb.width + ox - d.bounds.x) * scale);
    const y1 = Math.round((lb.y + lb.height + oy - d.bounds.y) * scale);
    const e0 = lyrEdit && !lyrEdit.isDestroyed() && lyrEdit.isVisible() ? lyrEdit.getBounds() : null;
    const eb = e0 && [Math.round((e0.x - d.bounds.x) * scale), Math.round((e0.y - d.bounds.y) * scale), Math.round((e0.x + e0.width - d.bounds.x) * scale), Math.round((e0.y + e0.height - d.bounds.y) * scale)];
    let n = 0, r = 0, g = 0, b = 0, lum2 = 0, lumS = 0;
    for (let y = Math.max(0, y0 - pad); y < Math.min(ih, y1 + pad); y += 2) {
      for (let x = Math.max(0, x0 - pad); x < Math.min(iw, x1 + pad); x += 2) {
        if (x >= x0 && x < x1 && y >= y0 && y < y1) continue; // skip the lyrics themselves
        if (eb && x >= eb[0] && x < eb[2] && y >= eb[1] && y < eb[3]) continue; // and our own editor bar
        const i = (y * iw + x) * 4;
        const B = bmp[i], G = bmp[i + 1], R = bmp[i + 2];
        const L = (0.2126 * R + 0.7152 * G + 0.0722 * B) / 255;
        r += R; g += G; b += B; lumS += L; lum2 += L * L; n++;
      }
    }
    if (!n) throw new Error('nothing to sample');
    const lum = lumS / n;
    const busy = Math.sqrt(Math.max(0, lum2 / n - lum * lum)); // how busy/contrasty the area is
    const blank = isMac && r + g + b === 0 && !(systemPreferences.getMediaAccessStatus('screen') === 'granted'); // no permission yet: macOS hands back a black picture
    sendAdapt(blank ? { status: 'needs-permission' } : { status: 'ok', lum, busy, rgb: [Math.round(r / n), Math.round(g / n), Math.round(b / n)] });
  } catch {
    sendAdapt({ status: 'unavailable' });
  } finally {
    adaptBusy = false;
  }
}
ipcMain.on('lyrics:openScreenPrefs', () => {
  askScreenAccess('This lyrics feature');
});

function setLyricsPref(p) {
  const L = settings.lyrics;
  const clean = {};
  const num = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v)));
  if (typeof p.locked === 'boolean') clean.locked = p.locked;
  if (typeof p.follow === 'boolean') clean.follow = p.follow;
  if (typeof p.shadow === 'boolean') clean.shadow = p.shadow;
  if (p.fontSize != null) clean.fontSize = num(p.fontSize, 14, 96);
  if (p.textOpacity != null) clean.textOpacity = num(p.textOpacity, 0.2, 1);
  if (p.bgOpacity != null) clean.bgOpacity = num(p.bgOpacity, 0, 0.9);
  if (p.lines != null) clean.lines = num(p.lines, 1, 3);
  if (p.weight != null) clean.weight = num(p.weight, 300, 900);
  const okColor = (c) => ['white', 'accent', 'yellow', 'cyan', 'pink', 'mint', 'lilac'].includes(c) || /^#[0-9a-f]{6}$/i.test(c || '');
  if (okColor(p.color)) clean.color = p.color;
  if (p.hl === 'same' || okColor(p.hl)) clean.hl = p.hl;
  if (['dark', 'light', 'accent'].includes(p.bgColor) || /^#[0-9a-f]{6}$/i.test(p.bgColor || '')) clean.bgColor = p.bgColor;
  if (['shadow', 'faded', 'box', 'glass', 'bar', 'outline', 'none'].includes(p.bgStyle)) clean.bgStyle = p.bgStyle;
  if (['off', 'match'].includes(p.adapt)) clean.adapt = p.adapt;
  if (typeof p.roam === 'boolean') clean.roam = p.roam;
  if (['anywhere', 'empty'].includes(p.where)) clean.where = p.where;
  if (['screen', 'song', 'mine'].includes(p.palette)) clean.palette = p.palette;
  if (typeof p.style === 'string' && /^[a-z]{2,12}$/.test(p.style)) clean.style = p.style;
  // the full-screen show, made personal: favourite looks, patterns, layouts, special words, and looks kept for single songs
  const names = (l, max) => [...new Set(l.filter((k) => typeof k === 'string' && /^[a-z]{2,12}$/.test(k)))].slice(0, max);
  if (Array.isArray(p.loved)) clean.loved = names(p.loved, 60);
  if (Array.isArray(p.pats)) clean.pats = names(p.pats, 60);
  if (Array.isArray(p.lays)) clean.lays = names(p.lays, 40);
  if (['auto', 'pick', 'off'].includes(p.patterns)) clean.patterns = p.patterns;
  if (['word', 'line', 'stay'].includes(p.amount)) clean.amount = p.amount;
  if (typeof p.act === 'boolean') clean.act = p.act;
  if (typeof p.words === 'string') clean.words = p.words.slice(0, 400);
  if (p.pin && typeof p.pin.id === 'string' && /^[\w:.-]{1,120}$/.test(p.pin.id)) {
    const pins = { ...(L.pins || {}) };
    delete pins[p.pin.id];
    const ok = (k) => typeof k === 'string' && /^[a-z]{2,12}$/.test(k);
    if (ok(p.pin.style) || ok(p.pin.pattern)) pins[p.pin.id] = { ...(ok(p.pin.style) ? { style: p.pin.style } : {}), ...(ok(p.pin.pattern) ? { pattern: p.pin.pattern } : {}) };
    clean.pins = Object.fromEntries(Object.entries(pins).slice(-500)); // the newest 500 songs
  }
  if (['normal', 'upper', 'lower'].includes(p.textCase)) clean.textCase = p.textCase;
  if (p.tracking != null) clean.tracking = num(p.tracking, -4, 12);
  if (p.radius != null) clean.radius = num(p.radius, 0, 40);
  if (['subtle', 'normal', 'max'].includes(p.fx)) clean.fx = p.fx;
  if (['auto', 'always', 'off'].includes(p.beats)) clean.beats = p.beats;
  for (const k of ['sparks', 'echo', 'pulse', 'rings']) if (typeof p[k] === 'boolean') clean[k] = p[k];
  if (['system', 'rounded', 'serif', 'mono'].includes(p.font)) clean.font = p.font;
  if (['smooth', 'calm', 'off'].includes(p.motion)) clean.motion = p.motion;
  if (typeof p.karaoke === 'boolean') clean.karaoke = p.karaoke;
  if (typeof p.glow === 'boolean') clean.glow = p.glow;
  if (p.lineGap != null) clean.lineGap = num(p.lineGap, 0, 24);
  if (['center', 'left', 'right'].includes(p.align)) clean.align = p.align;
  const winChange = ('locked' in clean && clean.locked !== L.locked) || ('follow' in clean && clean.follow !== L.follow);
  const glassChange = 'bgStyle' in clean && (clean.bgStyle === 'glass') !== (L.bgStyle === 'glass');
  const adaptChange = 'adapt' in clean && clean.adapt !== L.adapt;
  settings.lyrics = { ...L, ...clean };
  saveSettings();
  if ('roam' in clean || 'locked' in clean) setRoam();
  if (clean.roam && !L.roam) askScreenAccess('The whole screen show');
  else if (clean.adapt === 'match' && L.adapt !== 'match') askScreenAccess('Matching what’s behind the lyrics');
  if (glassChange) syncLyrPad();
  if (glassChange || ('radius' in clean && settings.lyrics.bgStyle === 'glass')) applyLyricsGlass();
  if (adaptChange) syncAdaptive();
  if (winChange) applyLyricsLook();
  else sendLyricsPrefs({ styleOnly: true });
  if (p.reset && !roaming() && lyricsWin && !lyricsWin.isDestroyed()) {
    settings.lyrics.bounds = null;
    syncLyrPad(lyricsDefaultBounds());
  }
}

// ---------------- IPC ----------------
const ALLOWED_ENDPOINT = /^[a-z_/]+(\?[\w=&%.-]*)?$/i;

ipcMain.handle('ytm:timedLyrics', async (_e, browseId) => {
  if (!/^MPLY[\w-]+$/.test(String(browseId || ''))) return null;
  return ytmExec(`window.__tm.timedLyrics && window.__tm.timedLyrics(${JSON.stringify(browseId)})`);
});
// Channels you only work on (editor, manager…) aren't your accounts, so they aren't listed. Only YouTube's own word counts: one
// without a role, or with one that isn't known here, stays in the list. So does the one that plays.
const WORKS_ON = /(EDITOR|MANAGER|VIEWER|MODERATOR|ANALYST)/i;
const onlyWorksOn = (a) => !a.main && !!a.role && !/OWNER/i.test(a.role) && WORKS_ON.test(a.role);
ipcMain.handle('ytm:accounts', async () => {
  const list = await ytmExec('window.__tm.accounts()');
  if (!Array.isArray(list)) return list;
  accountRoles = list.map((a) => `${a.main ? 'main ' : ''}${a.p ? 'channel' : 'account'}: ${a.role || 'no role given'}${onlyWorksOn(a) ? ' (not shown)' : ''}`);
  return list.filter((a) => !onlyWorksOn(a));
});
// does YouTube Music answer right now? (asked by the hidden player, from its own site)
ipcMain.handle('ytm:reachable', async (e) => {
  if (!fromMain(e) || !ytmWin || ytmWin.isDestroyed()) return true;
  const ask = "fetch('/generate_204?' + Date.now(), { cache: 'no-store' }).then((r) => r.status < 500, () => false)";
  // (no answer within 5 seconds counts as no internet here)
  return within(5000, ytmWin.webContents.mainFrame.executeJavaScript(ask, true).catch(() => false), false);
});
ipcMain.handle('ytm:api', async (_e, endpoint, body, acct) => {
  if (typeof endpoint !== 'string' || !ALLOWED_ENDPOINT.test(endpoint)) throw new Error('bad endpoint');
  const who = acct && Number.isInteger(acct.u) ? { u: acct.u, p: /^\d+$/.test(acct.p || '') ? acct.p : null } : null;
  return ytmExec(`window.__tm.api(${JSON.stringify(endpoint)}, ${JSON.stringify(body || {})}, ${JSON.stringify(who)})`);
});
function applyDiscord() {
  discord.configure({ on: settings.discord.on, id: settings.discord.id, onStatus: (st) => sendToMain('discord:status', st) });
  if (lastPlayerState) setTimeout(() => discord.update(lastPlayerState, { showPaused: !!settings.discord.showPaused }), 300);
}
ipcMain.handle('discord:get', () => ({ ...settings.discord, status: discord.getStatus() }));
ipcMain.handle('discord:set', (_e, p) => {
  const d = settings.discord;
  if (p && typeof p.on === 'boolean') d.on = p.on;
  if (p && typeof p.showPaused === 'boolean') d.showPaused = p.showPaused;
  if (p && typeof p.id === 'string') d.id = p.id.replace(/\D/g, '').slice(0, 24);
  saveSettings();
  applyDiscord();
  return { ...d, status: discord.getStatus() };
});

ipcMain.handle('ytm:cmd', async (_e, name, ...args) => {
  if (typeof name !== 'string' || !/^[a-zA-Z]+$/.test(name)) throw new Error('bad command');
  return ytmExec(`window.__tm.cmd(${JSON.stringify(name)}, ...${JSON.stringify(args)})`);
});
ipcMain.handle('ytm:auth-state', async () => {
  if (offline) return { loggedIn: false, offline: true };
  if (!ytmReady?.done) return { loggedIn: null };
  try {
    return { loggedIn: await ytmExec('window.__tm.cmd("loggedIn")') };
  } catch {
    return { loggedIn: false };
  }
});
ipcMain.handle('auth:login', (_e, o) => openLogin({ add: !!o?.add, back: o?.back }));
ipcMain.handle('auth:switch', (_e, link) => switchAccount(link));
ipcMain.handle('auth:logout', () => logout());
ipcMain.handle('ytm:reload', () => {
  newReady();
  ytmWin?.loadURL(YTM_URL);
});
ipcMain.handle('ytm:show-debug', () => togglePlayerWindow());

// events from the hidden YTM page
const YTM_EVENTS = new Set(['status', 'ended', 'error', 'ready', 'remote', 'eq', 'stalled', 'asking', 'paused']);
// "listening" (audio features for the lyrics): switched on only while something shows lyrics
const listeners = new Set();
function syncListening() {
  const want = listeners.size > 0;
  ytmExec(`window.__tm && window.__tm.cmd('listen', ${want ? 'true' : 'false'})`).catch(() => {});
}
ipcMain.on('audio:want', (e, who, on) => {
  const key = String(who || '').slice(0, 20);
  if (on) listeners.add(key);
  else listeners.delete(key);
  syncListening();
});
// your own files play in our window, so what's heard in them comes from there
ipcMain.on('local:af', (e, data) => {
  if (fromMain(e) && lyricsWin && !lyricsWin.isDestroyed()) lyricsWin.webContents.send('audio:features', data);
});
ipcMain.on('ytm:event', (e, type, data) => {
  if (!ytmWin || e.sender !== ytmWin.webContents) return;
  if (type === 'af') {
    if (lyricsWin && !lyricsWin.isDestroyed()) lyricsWin.webContents.send('audio:features', data);
    if (listeners.has('app')) sendToMain('audio:features', data);
    return;
  }
  if (type === 'message') return songTrouble('YouTube says', data);
  if (type === 'slow') return trouble('song started late', JSON.stringify({ song: data?.videoId, ...data?.why }));
  if (!YTM_EVENTS.has(type)) return;
  if (type === 'error') songTrouble('song error', data);
  if (type === 'stalled') songTrouble(data?.ad ? 'ad stuck' : 'song stuck', data);
  if (type === 'asking') songTrouble('YouTube asks whether you still listen', data);
  if (type === 'paused') songTrouble(data?.on ? 'paused by itself, went on' : 'paused by itself', data);
  if (type === 'asking' || (type === 'paused' && !data?.on)) sayOutside(type);
  else if (outside && (type === 'ended' || (type === 'status' && data?.state === 1 && !data.asking))) outside.close();
  if (type === 'ready' && listeners.size) setTimeout(syncListening, 800); // fresh player: listen again
  sendToMain('ytm:event', { type, data });
});

/** The music stopped and it's your turn, but the app isn't in front: say it where you can see it. */
let outside = null;
function sayOutside(type) {
  if (!Notification.isSupported() || (mainWin && !mainWin.isDestroyed() && mainWin.isVisible() && mainWin.isFocused())) return;
  outside?.close();
  const n = (outside = new Notification({ title: type === 'asking' ? 'Still listening?' : 'YouTube paused the music', body: 'Click here to keep playing', silent: true }));
  n.on('click', () => sendToMain('mini:cmd', { cmd: 'keep' }));
  n.on('close', () => outside === n && (outside = null));
  n.show();
}

// main window -> mini window: what's playing
ipcMain.on('player:state', (e, state) => {
  if (!mainWin || e.sender !== mainWin.webContents) return;
  lastPlayerState = state;
  discord.update(state, { showPaused: !!settings.discord.showPaused });
  if (Array.isArray(state?.playlists)) lastPlaylists = state.playlists;
  for (const w of [miniWin, popWin]) if (w && !w.isDestroyed()) w.webContents.send('player:state', state);
  if (lyricsWin && !lyricsWin.isDestroyed()) lyricsWin.webContents.send('player:state', state);
  syncLyrRest();
});
// mini -> main: control commands
ipcMain.on('mini:cmd', (e, cmd, arg) => {
  const fromPop = popWin && !popWin.isDestroyed() && e.sender === popWin.webContents;
  if (!miniWin || (e.sender !== miniWin.webContents && !fromPop)) return;
  if (cmd === 'pop') return togglePop(arg);
  if (cmd === 'pop-close') return closePop();
  if (cmd === 'pop-hold') return void (popHeld = !!arg);
  if (cmd === 'open-main') return showMain();
  if (cmd === 'menu') return showMiniMenu();
  if (cmd === 'add-menu') return showAddMenu(miniWin);
  if (cmd === 'lyrics') return toggleLyrics(undefined, { byHand: true, withMini: true });
  if (cmd === 'close') return toggleMini(false);
  sendToMain('mini:cmd', { cmd, arg });
});
// the app answers the mini's "show me the whole playlist" request
ipcMain.on('mini:list', (e, payload) => {
  if (!mainWin || e.sender !== mainWin.webContents) return;
  if (popWin && !popWin.isDestroyed()) popWin.webContents.send('mini:list', payload);
});
ipcMain.handle('mini:toggle', (_e, force) => toggleMini(force));
ipcMain.handle('lyrics:toggle', (_e, force) => toggleLyrics(force, { byHand: true }));
ipcMain.handle('lyrics:set', (_e, p) => setLyricsPref(p || {}));
ipcMain.handle('lyrics:prefs', (e) => {
  // (the page is listening now: what was sent while it was still loading got lost)
  if (lyricsWin && !lyricsWin.isDestroyed() && e.sender === lyricsWin.webContents && lastPlayerState) e.sender.send('player:state', lastPlayerState);
  return { ...settings.lyrics, open: !!(lyricsWin && !lyricsWin.isDestroyed()), isMac, rest: lyrResting, canGlass: isMac || (process.platform === 'win32' && Number(require('os').release().split('.')[2]) >= 22621), ...(lyricsWin && !lyricsWin.isDestroyed() && lyrPad.l + lyrPad.t + lyrPad.r + lyrPad.b ? { box: lyrBoxInfo(lyrBox(), lyrPad) } : {}) };
});
ipcMain.on('lbadge:click', (e) => {
  if (!lyrBadge || e.sender !== lyrBadge.webContents) return;
  hideLyrBadge(true);
  setLyricsPref({ locked: false });
});
ipcMain.on('lyrics:editsize', (e, w, h) => {
  if (!lyrEdit || lyrEdit.isDestroyed() || e.sender !== lyrEdit.webContents) return;
  const nw = Math.max(200, Math.min(1400, Math.ceil(Number(w) || 0) + 16));
  const nh = Math.max(40, Math.min(660, Math.ceil(Number(h) || 0) + 16));
  if (nw !== EDIT_W || nh !== EDIT_H) {
    EDIT_W = nw;
    EDIT_H = nh;
    placeLyricsEditor();
  }
  if (!lyrEdit.isVisible()) lyrEdit.showInactive();
});
ipcMain.on('lyrics:cmd', (e, cmd) => {
  const fromLyr = lyricsWin && e.sender === lyricsWin.webContents;
  const fromEdit = lyrEdit && !lyrEdit.isDestroyed() && e.sender === lyrEdit.webContents;
  if (!fromLyr && !fromEdit) return;
  if (cmd === 'lock') setLyricsPref({ locked: true });
  if (cmd === 'close') toggleLyrics(false);
});
ipcMain.on('badge:unlock', (e) => {
  if (!badgeWin || e.sender !== badgeWin.webContents) return;
  setMiniPref({ locked: false });
});
ipcMain.handle('mini:set', (_e, p) => {
  const clean = {};
  if (p && (p.pin === 'all' || p.pin === 'here')) clean.pin = p.pin;
  if (p && typeof p.locked === 'boolean') clean.locked = p.locked;
  if (p && typeof p.opacity === 'number') clean.opacity = Math.max(0.15, Math.min(1, p.opacity));
  setMiniPref(clean, { repinHere: clean.pin === 'here' });
  if (p?.display) moveMiniToDisplay(p.display);
});
ipcMain.handle('mini:prefs', () => {
  sendMiniPrefs();
  return { pin: settings.mini.pin, onTop: settings.mini.onTop, open: !!(miniWin && !miniWin.isDestroyed()), isMac };
});
ipcMain.handle('app:info', () => ({ platform: process.platform, version: APP_VERSION, shell: app.getVersion(), update: updater?.get() }));
ipcMain.handle('update:check', () => updater?.check({ manual: true }));
ipcMain.handle('update:restart', () => {
  // the song goes on in the new version
  const s = lastPlayerState;
  if (s?.track) settings.resume = { videoId: s.track.videoId, time: (s.time || 0) + (s.playing ? Math.max(0, Date.now() - (s.at || Date.now())) / 1000 : 0), playing: !!s.playing, asked: Date.now() };
  saveSettingsNow();
  sendToMain('app:refreshing');
  setTimeout(() => (session.defaultSession.flushStorageData(), (quitting = true), setTimeout(() => updater?.restart(), 300)), 250);
});
ipcMain.handle('app:open-external', (_e, url) => {
  if (typeof url === 'string' && /^https:\/\//.test(url)) shell.openExternal(url);
});

// ---------------- app menu ----------------
function buildMenu() {
  const tpl = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { role: 'fileMenu' },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { label: 'Mini Player', accelerator: 'CmdOrCtrl+Shift+M', click: () => toggleMini() },
        { label: 'Show Mini Player Here (from anywhere)', accelerator: 'Control+Alt+M', registerAccelerator: false, click: () => summonMini() },
        { label: 'Desktop Lyrics', type: 'checkbox', checked: !!(lyricsWin && !lyricsWin.isDestroyed()), accelerator: 'CmdOrCtrl+Shift+L', click: () => toggleLyrics() },
        { label: 'Desktop Lyrics: Move / resize', enabled: !!(lyricsWin && !lyricsWin.isDestroyed()), click: () => setLyricsPref({ locked: false }) },
        ...(isMac
          ? [
              (() => {
                const st = macwin.status();
                const label = st.available
                  ? `Mini player engine: native (behavior ${st.behavior ?? '-'}${st.sticky ? ', fixed layer on' : ''}${st.stickyBlocked ? ', fixed layer off after a crash' : ''}${st.error ? ' — ' + st.error : ''})`
                  : `Mini player engine: basic — ${st.error || 'unavailable'}`;
                return { label, enabled: false };
              })(),
              { label: 'Mini player: Pin to this Space', type: 'radio', checked: settings.mini.pin === 'here', click: () => setMiniPref({ pin: 'here' }, { repinHere: true }) },
              { label: 'Mini player: Follow me everywhere', type: 'radio', checked: settings.mini.pin === 'all', click: () => setMiniPref({ pin: 'all' }) },
              {
                label: 'Mini player: Stay fixed while swiping (experimental)',
                type: 'checkbox',
                checked: settings.mini.fixed !== false,
                click: (i) => {
                  settings.mini.fixed = i.checked;
                  saveSettings();
                  updateSticky();
                },
              },
              { label: 'Mini player: Lock (click-through)', type: 'checkbox', checked: !!settings.mini.locked, click: (i) => setMiniPref({ locked: i.checked }) },
              { label: 'Retry native mini player engine', click: () => (macwin.reset(), applyMiniPin({ repinHere: true }), buildMenu()) },
            ]
          : []),
        { type: 'separator' },
        { label: 'Refresh', accelerator: 'CmdOrCtrl+Shift+R', click: () => refreshApp() },
        { label: 'Refresh', accelerator: 'F5', visible: false, acceleratorWorksWhenHidden: true, click: () => refreshApp() },
        { role: 'toggleDevTools' },
        { label: 'Show hidden YouTube Music window', click: () => togglePlayerWindow() },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Playback',
      submenu: [
        { label: 'Play / Pause', click: () => sendToMain('mini:cmd', { cmd: 'toggle' }) },
        { label: 'Next', click: () => sendToMain('mini:cmd', { cmd: 'next' }) },
        { label: 'Previous', click: () => sendToMain('mini:cmd', { cmd: 'prev' }) },
        { type: 'separator' },
        { label: 'Sleep timer', submenu: sleepItems() },
      ],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(tpl));
}

// ---------------- boot ----------------
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) (notStarting(), app.exit(0)); // (quit would first build the whole app)
app.on('second-instance', () => showMain());

// ---------- your own music files ----------
protocol.registerSchemesAsPrivileged([{ scheme: 'tmlocal', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } }]);
let localMusic = null;
const localFolders = () => (Array.isArray(settings.localFolders) ? settings.localFolders : []);
const localState = () => ({ tracks: localMusic.list(), folders: localFolders() });
const localScan = () => localMusic.scan(localFolders(), (done, total) => sendToMain('local:progress', { done, total })).then(localState);
const fromMain = (e) => mainWin && !mainWin.isDestroyed() && e.sender === mainWin.webContents;
ipcMain.handle('local:list', (e) => (fromMain(e) ? localState() : null));
ipcMain.handle('local:scan', (e) => (fromMain(e) ? localScan() : null));
ipcMain.handle('local:add', async (e) => {
  if (!fromMain(e)) return null;
  const r = await dialog.showOpenDialog(mainWin, { title: 'Choose a folder with music', properties: ['openDirectory', 'multiSelections'], defaultPath: app.getPath('music') });
  if (r.canceled) return null;
  settings.localFolders = [...new Set([...localFolders(), ...r.filePaths])];
  saveSettings();
  return localScan();
});
ipcMain.handle('local:remove', (e, f) => {
  if (!fromMain(e)) return null;
  settings.localFolders = localFolders().filter((x) => x !== f);
  saveSettings();
  return localScan();
});

app.whenReady().then(() => {
  noteRun();
  localMusic = createLocalMusic(app.getPath('userData'));
  protocol.handle('tmlocal', (r) => localMusic.handle(r));
  // new icon in the Dock right away (macOS can keep showing a cached old one)
  if (isMac && app.dock) {
    try {
      const img = require('electron').nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png'));
      if (!img.isEmpty()) app.dock.setIcon(img);
    } catch {}
  }
  startFloatWatch();
  setTimeout(applyDiscord, 2500);
  nativeTheme.themeSource = 'dark';
  loadSettings();
  // Let our UI read pixels of cover art (for the Spotify-style colour gradients).
  session.defaultSession.webRequest.onHeadersReceived(
    { urls: ['https://*.googleusercontent.com/*', 'https://*.ggpht.com/*', 'https://i.ytimg.com/*', 'https://*.ytimg.com/*'] },
    (details, cb) => {
      const h = details.responseHeaders || {};
      for (const k of Object.keys(h)) if (k.toLowerCase() === 'access-control-allow-origin') delete h[k];
      h['Access-Control-Allow-Origin'] = ['*'];
      cb({ responseHeaders: h });
    },
  );
  buildMenu();
  const started = Date.now();
  updater = createUpdater({
    currentVersion: APP_VERSION,
    onState: (st) => {
      sendToMain('update:state', st);
      // found while the app is only just open and nothing plays yet: put it in place right away
      if (st.status === 'ready' && Date.now() - started < 25000) updateNow();
    },
  });
  setTimeout(() => updater.check(), 2500);
  // new versions arrive quickly: looked for every 20 minutes, and when you come back to the app
  let looked = Date.now();
  const look = () => ((looked = Date.now()), updater.check());
  setInterval(look, 20 * 60 * 1000);
  app.on('browser-window-focus', () => Date.now() - looked > 5 * 60 * 1000 && look());
  createYtmWindow();
  createMainWindow();
  if (settings.mini.open) setTimeout(() => toggleMini(true), 1500);
  if (settings.lyrics.open) setTimeout(() => toggleLyrics(true, { withMini: !settings.lyrics.alone }), 1800);
  screen.on('display-removed', () => miniWin && moveMiniToDisplay(screen.getPrimaryDisplay().id));
  // Bring the mini player to whatever Space / screen you're on (works from any app).
  try {
    globalShortcut.register('Control+Alt+M', summonMini);
    globalShortcut.register('Control+Alt+K', () => {
      if (!lyricsWin || lyricsWin.isDestroyed()) return toggleLyrics(true);
      setLyricsPref({ locked: !settings.lyrics.locked });
    });
    globalShortcut.register('Control+Alt+L', () => {
      if (!miniWin || miniWin.isDestroyed()) return;
      setMiniPref({ locked: !settings.mini.locked });
    });
  } catch {}

  app.on('activate', () => showMain());
});

app.on('window-all-closed', () => {
  if (!isMac) app.quit();
});
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('before-quit', () => {
  quitting = true;
  dropTray();
  saveSettingsNow();
  try {
    ytmWin?.destroy();
  } catch {}
});
