// Your devices together: what each one plays, working its controls from another, and going on with the music somewhere else.
// How it travels and how it's locked: link.js. Only what's in `does` below can be asked for from another device.
import { createStore, loadJSON, saveJSON } from './store.js';
import { isPhone } from './phone.js';
import { isLocal } from './localplayer.js';
import { library } from './library.js';
import { toast, ui } from './ui.js';
import * as P from './player.js';
import { player } from './player.js';
import { connect, keysOf, newId, newSecret, newCode, offer, accept } from './link.js';

/** Where the relay runs. Empty: this version has none yet, and nothing of this shows. */
const RELAY = '';
export const relay = () => localStorage.getItem('tm.relay') || RELAY;
const KEY = 'tm.sync'; // { id, name, secret }

const saved = loadJSON(KEY, null);
export const sync = createStore({
  ready: !!relay(),
  linked: !!saved?.secret,
  link: 'off', // off | wait | on
  me: { id: saved?.id || newId(), name: saved?.name || (isPhone ? 'Phone' : navigator.userAgent.includes('Mac') ? 'Mac' : 'Windows PC'), kind: isPhone ? 'phone' : navigator.userAgent.includes('Mac') ? 'mac' : 'pc' },
  devices: loadJSON(KEY + '.devices', []).map((d) => ({ ...d, online: false })), // { id, name, kind, online, seen, s: what it plays }
  busy: null, // the device the music is on its way to or from
});
const me = () => sync.get().me;
let secret = saved?.secret || null;
const write = () => saveJSON(KEY, { id: me().id, name: me().name, secret });

const devOf = (id) => sync.get().devices.find((d) => d.id === id);
function setDev(id, patch) {
  const l = sync.get().devices;
  const d = l.find((x) => x.id === id);
  const next = { id, name: 'Device', kind: 'pc', online: false, seen: Date.now(), s: null, ...d, ...patch };
  sync.set({ devices: d ? l.map((x) => (x === d ? next : x)) : [...l, next] });
  if (!d || patch.name || patch.online === false) saveJSON(KEY + '.devices', sync.get().devices.map(({ id, name, kind, seen, s }) => ({ id, name, kind, seen, s: s && { ...s, p: false } })));
}
/** Where the song of that device is now. */
export const placeOf = (d) => (!d?.s ? 0 : Math.min(d.s.d || Infinity, d.s.t + (d.online && d.s.p && !d.s.b ? Math.max(0, Date.now() - d.s.rt) / 1000 : 0)));

// ---------- saying what this one plays ----------
const boot = newId();
const proof = newId(); // whoever wants something from this device has to know this: it's new each time the app starts, so an old message can't be used again
let count = 0;
let conn = null;
const post = (k, more = {}, kind = 0) => conn?.send({ k, b: boot, n: ++count, ...more }, kind) ?? Promise.resolve(false);

function mine() {
  const s = player.get();
  const t = s.current;
  return {
    v: t && { id: t.videoId, t: t.title, a: (t.artists || []).map((a) => a.name).join(', ').slice(0, 120), c: isLocal(t.videoId) || !/^https:/.test(t.thumb || '') ? null : t.thumb, local: isLocal(t.videoId) || undefined },
    w: (s.context?.title || '').slice(0, 80),
    p: s.playing,
    b: (s.playing && s.status.state === 3) || undefined, // (loading: the time stands still)
    d: Math.round(s.status.of === t?.videoId && s.status.duration ? s.status.duration : t?.durationSec || 0),
    sh: s.shuffle || s.smart,
    r: s.repeat,
    vo: isPhone ? null : s.muted ? 0 : s.volume,
    l: !!t && (library.get().liked.has(t.videoId) || s.likeStatus === 'LIKE'),
  };
}
let told = { sig: '', t: 0, at: 0, p: false };
let tellT = 0;
function tell(force) {
  if (sync.get().link !== 'on') return;
  const s = mine();
  const t = P.placeNow();
  const sig = JSON.stringify(s);
  const should = told.t + (told.p ? (Date.now() - told.at) / 1000 : 0);
  // something changed, it jumped, or it's a while ago
  if (!force && sig === told.sig && Math.abs(should - t) < 2.5 && (!s.p || Date.now() - told.at < 15000)) return;
  const wait = told.at + 300 - Date.now();
  clearTimeout(tellT);
  if (wait > 0) return void (tellT = setTimeout(() => tell(force), wait));
  told = { sig, t, at: Date.now(), p: s.p && !s.b };
  const { name, kind } = me();
  post('state', { c: proof, me: { name, kind }, s: { ...s, t: Math.round(t * 10) / 10, at: Date.now() } }, 1);
}
let queueT = 0;
let queueWas = [];
function tellQueue() {
  const s = player.get();
  const now = [s.current?.videoId, s.contextTracks, s.order, s.userQueue];
  if (now.every((x, i) => x === queueWas[i])) return;
  queueWas = now;
  clearTimeout(queueT);
  queueT = setTimeout(() => {
    const x = P.packSession();
    if (x && sync.get().link === 'on') post('queue', { x }, 2);
  }, 4000);
}

// ---------- what another one may ask for ----------
const num = (v, max) => Math.max(0, Math.min(max, Number(v) || 0));
const does = {
  play: () => player.get().playing || P.play(),
  pause: () => player.get().playing && P.pause(),
  next: () => P.next(),
  prev: () => P.prev(),
  seek: (a) => P.seek(num(a, 86400)),
  volume: (a) => isPhone || P.setVolume(num(a, 100)),
  shuffle: () => P.toggleShuffle({ cycle: false }),
  repeat: () => P.cycleRepeat(),
  like: () => P.toggleLike(),
};
const queues = new Map(); // device -> the newest queue it told
const waitFor = new Map(); // question -> who waits for the answer
const last = new Map(); // device -> { b, n }: nothing is taken twice
let started = 0;

function heard(from, m) {
  if (from === me().id || !m || typeof m !== 'object') return;
  const l = last.get(from);
  if (l?.b === m.b && m.n <= l.n) return;
  last.set(from, { b: m.b, n: m.n });
  const d = devOf(from);
  if (m.k === 'state') {
    const s = m.s || {};
    setDev(from, { name: String(m.me?.name || d?.name || 'Device').slice(0, 40), kind: ['phone', 'mac', 'pc'].includes(m.me?.kind) ? m.me.kind : 'pc', c: m.c, seen: d?.online ? Date.now() : s.at || Date.now(), s: { ...s, t: Number(s.t) || 0, rt: Date.now() } });
  } else if (m.k === 'queue') queues.set(from, m.x);
  else if (m.k === 'bye') {
    queues.delete(from);
    sync.set({ devices: sync.get().devices.filter((x) => x.id !== from) });
    saveJSON(KEY + '.devices', sync.get().devices);
  } else if (m.k === 'mine') {
    // it started playing: one at a time, like YouTube Music itself wants it
    if (!player.get().playing || (Date.now() - started < 400 && me().id < from)) return;
    P.pause();
    if (ui.get().modal?.type !== 'devices') toast(`Playing on ${d?.name || 'your other device'} now`);
  } else if (m.to !== me().id) return;
  else if (m.k === 'answer') waitFor.get(m.q)?.(m.x);
  else if (m.c !== proof) return;
  else if (m.k === 'do') {
    if (Object.hasOwn(does, m.a)) does[m.a](m.v);
  } else if (m.k === 'ask') post('answer', { to: from, q: m.q, x: P.packSession() });
  else if (m.k === 'give') {
    const ok = P.takeSession(m.x);
    post('answer', { to: from, q: m.q, x: ok });
    if (ok) (post('mine'), toast(`Going on from ${d?.name || 'your other device'}`));
  } else if (m.k === 'end') forget(false);
}
function asked(to, k, more, ms = 5000) {
  const d = devOf(to);
  const q = newId();
  return new Promise((ok) => {
    const over = (x) => (clearTimeout(t), waitFor.delete(q), ok(x));
    const t = setTimeout(over, ms);
    waitFor.set(q, over);
    post(k, { to, c: d?.c, q, ...more }).then((went) => went || over());
  });
}

// ---------- for the screens ----------
/** Work the controls of another device. It shows here at once. */
export function work(id, a, v) {
  const d = devOf(id);
  if (!d?.online || !d.s) return;
  const t = placeOf(d);
  const now = { play: { p: true }, pause: { p: false }, seek: { t: v }, volume: { vo: v }, shuffle: { sh: !d.s.sh }, repeat: { r: { off: 'all', all: 'one', one: 'off' }[d.s.r] }, like: { l: !d.s.l } }[a];
  if (now) setDev(id, { s: { ...d.s, t, rt: Date.now(), ...now } });
  post('do', { to: id, c: d.c, a, v });
}
/** "Play here": go on with the music of that device on this one. */
export async function playHere(id) {
  const d = devOf(id);
  if (!d || sync.get().busy) return;
  sync.set({ busy: id });
  const t = placeOf(d);
  let x = d.online ? await asked(id, 'ask') : null;
  if (!x) {
    // it's off: the queue it told last, at the place where it was
    x = queues.get(id);
    if (x && d.s?.v?.id === x.current.videoId) x = { ...x, time: t };
  }
  sync.set({ busy: null });
  if (x && P.takeSession(x)) post('mine'); // (also when something else played here already)
  else toast(d.s?.v?.local ? `That song is a file on ${d.name}, so it only plays there` : `Couldn't get the music from ${d.name}`);
}
/** "Play there": the music of this device goes on on that one. */
export async function playThere(id) {
  const d = devOf(id);
  const x = P.packSession();
  if (!d || sync.get().busy) return;
  if (!x) return toast(player.get().current ? `That's a file on this device, so ${d.name} can't play it` : 'Nothing is playing here');
  sync.set({ busy: id });
  const ok = await asked(id, 'give', { x });
  sync.set({ busy: null });
  if (ok) player.get().playing && P.pause();
  else toast(`${d.name} doesn't answer`);
}
export function rename(name) {
  name = name.trim().slice(0, 40);
  if (!name || name === me().name) return;
  sync.set({ me: { ...me(), name } });
  write();
  tell(true);
}

/** Show a code. Resolves with the device that was linked, or null. */
export function showCode(signal) {
  const code = newCode();
  const s = secret || newSecret();
  const other = offer(relay(), code, { secret: s, me: me() }, signal).then((d) => {
    if (d) join(s, d);
    return d;
  });
  return { code, other };
}
export async function typeCode(code, signal) {
  const r = await accept(relay(), code, { me: me() }, signal);
  if (r?.secret) join(r.secret, r.me);
  return r && r.me;
}
function join(s, d) {
  if (secret !== s) {
    if (secret) leave();
    secret = s;
    sync.set({ devices: [] });
  }
  write();
  if (d?.id) setDev(d.id, { name: String(d.name || 'Device').slice(0, 40), kind: d.kind, online: false });
  sync.set({ linked: true });
  start();
}
async function leave() {
  const c = conn;
  conn = null;
  if (!c) return;
  c.say('forget');
  await c.send({ k: 'bye', b: boot, n: ++count });
  c.close();
}
/** Stop on this device. all: on the others that are on, too. */
export async function forget(all) {
  if (all) await Promise.all(sync.get().devices.filter((d) => d.online).map((d) => post('end', { to: d.id, c: d.c })));
  const gone = leave();
  secret = null;
  queues.clear();
  localStorage.removeItem(KEY + '.devices');
  sync.set({ linked: false, link: 'off', devices: [], me: { ...me(), id: newId() } });
  write();
  await gone;
}

async function start() {
  if (!secret || !relay() || conn) return;
  const s = secret;
  const keys = await keysOf(s);
  if (conn || secret !== s) return;
  sync.set({ link: 'wait' });
  conn = connect(relay(), keys, me().id, {
    state: (link) => {
      sync.set({ link });
      if (link === 'on') return void (queueWas = []);
      for (const d of sync.get().devices) if (d.online) off(d.id);
    },
    here: (ids) => {
      for (const d of sync.get().devices) if (d.online && !ids.includes(d.id)) off(d.id);
      for (const id of ids) setDev(id, { online: true });
      tell(true);
      tellQueue();
    },
    in: (id) => (setDev(id, { online: true }), tell(true)),
    out: off,
    msg: heard,
  });
}
const off = (id) => {
  const d = devOf(id);
  if (d) setDev(id, { online: false, seen: Date.now(), s: d.s && { ...d.s, t: placeOf(d), p: false, rt: Date.now() } });
};

export function initSync() {
  if (!relay()) return;
  start();
  let was = player.get().playing;
  player.subscribe(() => {
    const p = player.get().playing;
    if (p && !was) ((started = Date.now()), post('mine'));
    was = p;
    tell();
    tellQueue();
  });
  library.subscribe(() => tell());
  setInterval(() => player.get().playing && tell(), 5000);
  const wake = () => conn?.wake();
  window.addEventListener('online', wake);
  document.addEventListener('visibilitychange', () => document.hidden || wake());
}
/** The one that plays while this one doesn't. */
export const elsewhere = (s, playing) => (playing ? null : s.devices.find((d) => d.online && d.s?.p && d.s.v) || null);
