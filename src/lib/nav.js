// Simple history-based router (back / forward like Spotify).
import { createStore } from './store.js';

export const nav = createStore({ stack: [{ name: 'home' }], index: 0 });

/** A refresh brings you back to the page you were on. */
export const keepPlace = () => {
  try {
    localStorage.setItem('tm.place', JSON.stringify({ nav: nav.get(), files: sessionStorage.getItem('tm.files'), at: Date.now() }));
  } catch {}
};
try {
  const kept = JSON.parse(localStorage.getItem('tm.place') || 'null');
  if (kept) localStorage.removeItem('tm.place');
  if (kept && Date.now() - kept.at < 60000) {
    if (kept.nav?.stack?.[kept.nav.index]?.name) nav.set(kept.nav);
    if (kept.files) sessionStorage.setItem('tm.files', '1');
  }
} catch {}

export const route = () => {
  const s = nav.get();
  return s.stack[s.index];
};

/** How the open page was reached: with back / forward, or opened. */
export const cameBy = { history: false };

export function go(r) {
  const s = nav.get();
  const cur = s.stack[s.index];
  if (cur && JSON.stringify(cur) === JSON.stringify(r)) return;
  cameBy.history = false;
  const stack = s.stack.slice(0, s.index + 1).concat([r]).slice(-60);
  nav.set({ stack, index: stack.length - 1 });
}
export function replace(r) {
  const s = nav.get();
  const stack = s.stack.slice();
  stack[s.index] = r;
  nav.set({ stack });
}
export function back() {
  const s = nav.get();
  cameBy.history = true;
  if (s.index > 0) nav.set({ index: s.index - 1 });
}
export function forward() {
  const s = nav.get();
  cameBy.history = true;
  if (s.index < s.stack.length - 1) nav.set({ index: s.index + 1 });
}

export function openItem(item) {
  if (!item) return;
  if (item.kind === 'artist' || item.kind === 'profile') return go({ name: 'artist', id: item.id });
  if (item.kind === 'album') return go({ name: 'album', id: item.id });
  if (item.kind === 'playlist') return go({ name: 'playlist', id: item.id });
  if (item.kind === 'category' || item.kind === 'page') return go({ name: 'browse', id: item.id, params: item.params, title: item.title });
}
