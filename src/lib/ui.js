// UI-level global state: toasts, context menu, modals, right panel.
import { createStore, loadJSON, saveJSON } from './store.js';

export const ui = createStore({
  toasts: [],
  menu: null, // { x, y, items }
  modal: null, // { type, ...props }
  panel: loadJSON('tm.panel', 'nowplaying'), // 'nowplaying' | 'queue' | null
  sidebarCollapsed: loadJSON('tm.sidebar.collapsed', false),
  settings: migrate(loadJSON('tm.settings', { lang: 'en', accent: '#D9553F', v: 2 })),
});

function migrate(s) {
  if (!s || typeof s !== 'object') s = { lang: 'en' }; // damaged: start over instead of an empty window
  // v2: Still look — switch the old default green to Still red
  if (!s.v || s.v < 2) {
    if (!s.accent || s.accent === '#1ed760') s.accent = '#D9553F';
    s.v = 2;
    saveJSON('tm.settings', s);
  }
  return s;
}

let tid = 1;
export function toast(text) {
  const id = tid++;
  ui.set({ toasts: [...ui.get().toasts.slice(-2), { id, text }] });
  setTimeout(() => ui.set({ toasts: ui.get().toasts.filter((t) => t.id !== id) }), 2800);
}

export function openMenu(e, items) {
  e.preventDefault();
  e.stopPropagation();
  // opened with the keyboard there's no pointer position: put it at the button
  const r = e.clientX || e.clientY ? null : e.currentTarget?.getBoundingClientRect?.();
  const x = r ? r.left : e.clientX || 0;
  const y = r ? r.bottom : e.clientY || 0;
  ui.set({ menu: { x, y, items: items.filter(Boolean), head: items.head } });
  if (e.type === 'contextmenu') window.tm?.haptic?.(); // (held down on a phone)
}
export const closeMenu = () => ui.set({ menu: null });

export function setPanel(p) {
  const cur = ui.get().panel;
  const next = cur === p ? null : p;
  ui.set({ panel: next });
  saveJSON('tm.panel', next);
}
export function toggleSidebar() {
  const v = !ui.get().sidebarCollapsed;
  ui.set({ sidebarCollapsed: v });
  saveJSON('tm.sidebar.collapsed', v);
}
export function setSettings(patch) {
  const settings = { ...ui.get().settings, ...patch };
  ui.set({ settings });
  saveJSON('tm.settings', settings);
}
export const openModal = (m) => ui.set({ modal: m });
export const closeModal = () => ui.set({ modal: null });
