// What you played. YouTube Music keeps the history of your account (all your devices in one list); the app keeps its own short
// list for what that one doesn't have yet, for your own files, and for when there's no internet.
import { createStore, loadJSON, saveJSON } from './store.js';

const KEY = 'tm.history';
const saved = loadJSON(KEY, []);
export const played = createStore({ items: Array.isArray(saved) ? saved : [] }); // { t: track, at }, newest first

export function noteHeard(t) {
  const { videoId, title, artists, album, thumb, duration, durationSec, explicit, local } = t;
  const items = [{ t: { videoId, title, artists, album, thumb, duration, durationSec, explicit, local }, at: Date.now() }, ...played.get().items.filter((x, i) => i || x.t.videoId !== videoId)].slice(0, 300);
  played.set({ items });
  saveJSON(KEY, items);
}
export function forgetPlayed() {
  played.set({ items: [] });
  localStorage.removeItem(KEY);
}

const dayOf = (ms) => new Date(new Date(ms).setHours(0, 0, 0, 0)).getTime();
/** "Today", "Yesterday", "Monday", then the date. */
export function dayName(ms, now = Date.now()) {
  const days = Math.round((dayOf(now) - dayOf(ms)) / 86400000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  const d = new Date(ms);
  return days < 7 ? d.toLocaleDateString('en', { weekday: 'long' }) : d.toLocaleDateString('en', { day: 'numeric', month: 'long', ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) });
}

/**
 * One list out of both: [{ title, tracks }]. shelves: YouTube Music's own history, newest first (null: it couldn't be read).
 * What was played here in the last day and isn't in there yet goes on top.
 */
export function joinHistory(shelves, items, now = Date.now()) {
  const theirs = (shelves || []).map((s) => ({ title: s.title, tracks: s.items.filter((t) => t.videoId) })).filter((s) => s.tracks.length);
  if (theirs.length) {
    const has = new Set(theirs.flatMap((s) => s.tracks).slice(0, 200).map((t) => t.videoId));
    const mine = new Set();
    const only = items.filter((x) => now - x.at < 86400000 && !has.has(x.t.videoId) && !mine.has(x.t.videoId) && mine.add(x.t.videoId)).map((x) => x.t);
    return only.length ? [{ title: 'Just now, on this device', tracks: only }, ...theirs] : theirs;
  }
  const out = [];
  for (const x of items) {
    const title = dayName(x.at, now);
    if (out[out.length - 1]?.title !== title) out.push({ title, tracks: [] });
    out[out.length - 1].tracks.push(x.t);
  }
  return out;
}
