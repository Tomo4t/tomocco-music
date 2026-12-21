// Simple history-based router (back / forward like Spotify).
import { createStore } from './store.js';

export const nav = createStore({ stack: [{ name: 'home' }], index: 0 });

export const route = () => {
  const s = nav.get();
  return s.stack[s.index];
};

export function go(r) {
  const s = nav.get();
  const cur = s.stack[s.index];
  if (cur && JSON.stringify(cur) === JSON.stringify(r)) return;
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
  if (s.index > 0) nav.set({ index: s.index - 1 });
}
export function forward() {
  const s = nav.get();
  if (s.index < s.stack.length - 1) nav.set({ index: s.index + 1 });
}

export function openItem(item) {
  if (!item) return;
  if (item.kind === 'artist' || item.kind === 'profile') return go({ name: 'artist', id: item.id });
  if (item.kind === 'album') return go({ name: 'album', id: item.id });
  if (item.kind === 'playlist') return go({ name: 'playlist', id: item.id });
  if (item.kind === 'category' || item.kind === 'page') return go({ name: 'browse', id: item.id, params: item.params, title: item.title });
}
