// Discord "Listening to" status over Discord's local IPC socket (no extra dependencies).
// Protocol: frames of [op:int32le][len:int32le][json]. op 0 = handshake, 1 = frame, 2 = close, 3 = ping, 4 = pong.
const net = require('net');
const path = require('path');

let sock = null;
let ready = false;
let clientId = '';
let enabled = false;
let retryT = null;
let offT = null;
let trying = null; // a connection being made
let shown = null; // when the song began, as Discord shows it
let lastKey = '';
let pending = null; // activity waiting for the connection
let lastSent = 0;
let sendT = null;
let status = 'off';
let onStatus = () => {};

function setStatus(s) {
  if (s === status) return;
  status = s;
  onStatus(s);
}

function ipcPath(i) {
  if (process.platform === 'win32') return '\\\\?\\pipe\\discord-ipc-' + i;
  const base = process.env.XDG_RUNTIME_DIR || process.env.TMPDIR || process.env.TMP || process.env.TEMP || '/tmp';
  return path.join(base.replace(/\/$/, ''), 'discord-ipc-' + i);
}

function frame(op, data) {
  const json = Buffer.from(JSON.stringify(data), 'utf8');
  const head = Buffer.alloc(8);
  head.writeInt32LE(op, 0);
  head.writeInt32LE(json.length, 4);
  return Buffer.concat([head, json]);
}

function cleanup() {
  ready = false;
  if (sock) {
    sock.removeAllListeners();
    try {
      sock.destroy();
    } catch {}
  }
  sock = null;
}

function scheduleRetry() {
  clearTimeout(retryT);
  if (!enabled || !clientId) return;
  retryT = setTimeout(connect, 15000); // Discord not running yet? try again quietly
}

function connect(i = 0) {
  clearTimeout(retryT);
  if (!enabled || !clientId || sock || trying) return;
  if (i > 9) {
    setStatus('no-discord');
    return scheduleRetry();
  }
  const s = net.createConnection(ipcPath(i));
  const id = clientId;
  trying = s;
  let buf = Buffer.alloc(0);
  s.once('error', () => {
    trying = null;
    s.removeAllListeners();
    try {
      s.destroy();
    } catch {}
    if (sock === s) sock = null;
    connect(i + 1);
  });
  s.once('connect', () => {
    trying = null;
    s.removeAllListeners('error');
    s.on('error', () => {});
    if (!enabled || id !== clientId) return s.destroy(), connect(); // changed in the meantime
    sock = s;
    s.on('close', () => {
      cleanup();
      setStatus(enabled ? 'no-discord' : 'off');
      scheduleRetry();
    });
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 8) {
        const op = buf.readInt32LE(0);
        const len = buf.readInt32LE(4);
        if (buf.length < 8 + len) break;
        let msg = null;
        try {
          msg = JSON.parse(buf.slice(8, 8 + len).toString('utf8'));
        } catch {}
        buf = buf.slice(8 + len);
        if (op === 3) s.write(frame(4, msg));
        else if (op === 2) {
          // Discord hangs up and says why. 4000 = no such application: asking again won't help
          cleanup();
          if (msg && msg.code === 4000) return setStatus('bad-id');
          setStatus('no-discord');
          return scheduleRetry();
        }
        else if (msg && msg.evt === 'READY') {
          ready = true;
          setStatus('connected');
          lastKey = '';
          shown = null;
          if (pending !== null) flush();
        } else if (msg && msg.cmd === 'SET_ACTIVITY' && !msg.evt) setStatus('connected');
        else if (msg && msg.evt === 'ERROR') setStatus('error: ' + (msg.data && msg.data.message ? msg.data.message : 'unknown'));
      }
    });
    s.write(frame(0, { v: 1, client_id: clientId }));
  });
}

function flush() {
  if (!ready || !sock) return;
  const now = Date.now();
  // Discord allows ~5 updates / 20 s: never send more than one every 4 s
  const wait = Math.max(0, lastSent + 4000 - now);
  clearTimeout(sendT);
  sendT = setTimeout(() => {
    if (!ready || !sock) return;
    lastSent = Date.now();
    const activity = pending;
    sock.write(frame(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid, activity: activity || undefined }, nonce: String(Date.now()) + Math.random().toString(16).slice(2) }));
  }, wait);
}

/** Discord wants 2 to 128 characters. */
const fit = (s) => (s.length < 2 ? `“${s}”` : s).slice(0, 128).replace(/[\ud800-\udbff]$/, ''); // (never half an emoji)

/** Feed it the player state; it decides when Discord needs an update. */
function update(st, opts = {}) {
  if (!enabled) return;
  const tr = st && st.track;
  let activity = null;
  if (tr && !st.ad && (st.playing || opts.showPaused)) {
    const artists = (tr.artists || []).map((a) => a.name).join(', ');
    const thumb = tr.thumb && /^https:\/\//.test(tr.thumb) ? tr.thumb.replace(/=w\d+-h\d+[^&]*/, '=w512-h512-l90-rj') : undefined;
    const elapsed = (st.time || 0) + (st.playing ? (Date.now() - (st.at || Date.now())) / 1000 : 0);
    activity = {
      type: 2, // "Listening to"
      details: fit(String(tr.title || 'Unknown')),
      state: (st.playing ? 'by ' + (artists || 'Unknown artist') : 'Paused · ' + (artists || '')).slice(0, 128).replace(/[\ud800-\udbff]$/, ''),
      assets: thumb ? { large_image: thumb, large_text: fit(String(tr.title || 'Unknown')) } : undefined,
      buttons: tr.videoId && !String(tr.videoId).startsWith('local:') ? [{ label: 'Listen on YouTube Music', url: 'https://music.youtube.com/watch?v=' + tr.videoId }] : undefined,
      instance: false,
    };
    if (st.playing && st.duration > 0) {
      const start = Math.round(Date.now() - elapsed * 1000);
      activity.timestamps = { start, end: Math.round(start + st.duration * 1000) };
    }
  }
  // only talk to Discord when something a viewer would notice changed (song, play/pause, a seek)
  const start = activity && activity.timestamps ? activity.timestamps.start : 0;
  const key = activity ? [tr.videoId, st.playing ? 1 : 0, start ? 1 : 0].join('|') : 'none';
  if (key === lastKey && Math.abs(start - (shown || 0)) < 3000) return;
  lastKey = key;
  shown = start;
  pending = activity;
  if (ready) flush();
  else if (status !== 'bad-id') connect();
}

function configure({ on, id, onStatus: cb }) {
  if (cb) onStatus = cb;
  clearTimeout(offT);
  const idChanged = (id || '') !== clientId;
  enabled = !!on && !!id;
  clientId = id || '';
  if (!enabled) {
    if (sock && ready) {
      try {
        sock.write(frame(1, { cmd: 'SET_ACTIVITY', args: { pid: process.pid }, nonce: 'clear' + Date.now() }));
      } catch {}
    }
    offT = setTimeout(cleanup, 200);
    clearTimeout(retryT);
    lastKey = '';
    setStatus(on && !id ? 'needs-id' : 'off');
    return;
  }
  lastKey = '';
  if (idChanged) cleanup();
  if (ready) return setStatus('connected');
  setStatus('connecting');
  connect();
}

function getStatus() {
  return status;
}

module.exports = { configure, update, getStatus };
