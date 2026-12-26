// Plays your own files with a plain <audio> element, and reports to the app exactly like the hidden
// YouTube Music player does, so the queue, pop-out player and lyrics don't need to know the difference.
import { isPhone, localURL } from './phone.js';
import { listenTo } from './locallisten.js';

let el = null;
let id = null;
let report = () => {};
let timer = null;
export const isLocal = (videoId) => String(videoId || '').startsWith('local:');
export const onLocalEvent = (fn) => (report = fn);

function status(state) {
  if (!el || !id) return;
  const s = state ?? (el.ended ? 0 : el.paused ? 2 : el.readyState < 3 ? 3 : 1);
  report({ type: 'status', data: { ready: true, videoId: id, state: s, time: el.currentTime || 0, at: Date.now(), duration: Number.isFinite(el.duration) ? el.duration : 0, buffered: Number.isFinite(el.duration) ? el.duration : 0, ad: false } });
}
function make() {
  if (el) return;
  el = new Audio();
  el.preload = 'auto';
  el.crossOrigin = 'anonymous'; // (or its sound may not be listened to)
  el.addEventListener('playing', () => listenTo(el));
  for (const ev of ['play', 'playing', 'pause', 'seeked', 'waiting', 'loadedmetadata']) el.addEventListener(ev, () => status());
  el.addEventListener('ended', () => (status(0), report({ type: 'ended', data: { videoId: id } })));
  el.addEventListener('error', () => id && report({ type: 'error', data: { videoId: id } }));
  timer = setInterval(() => !el.paused && status(), 500);
}
function session(m) {
  if (!('mediaSession' in navigator) || isPhone) return; // (the Android app has its own)
  const ms = navigator.mediaSession;
  ms.metadata = m ? new MediaMetadata({ title: m.title || '', artist: m.artist || '', album: m.album || '' }) : null;
  const act = (a, action) => ms.setActionHandler(a, m ? (d) => report({ type: 'remote', data: { action, time: d?.seekTime } }) : null);
  act('play', 'play');
  act('pause', 'pause');
  act('nexttrack', 'next');
  act('previoustrack', 'prev');
  act('seekto', 'seek');
}
export async function localCmd(name, ...a) {
  make();
  if (name === 'load' || name === 'cue') {
    id = a[0];
    el.src = localURL('track', id.slice(6));
    if (a[2]) el.currentTime = a[2];
    session(a[1]);
    if (name === 'load') await el.play();
    else status(5);
  } else if (name === 'play') await el.play();
  else if (name === 'pause') el.pause();
  else if (name === 'seek') el.currentTime = a[0];
  else if (name === 'volume') el.volume = Math.max(0, Math.min(1, a[0] / 100)) ** 2;
  else if (name === 'mute') el.muted = !!a[0];
  else if (name === 'stop') {
    id = null;
    el.pause();
    el.removeAttribute('src');
    session(null);
  }
}
