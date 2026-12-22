// Equalizer settings + presets. Audio work happens in the hidden player (ytm-inject.js).
import { bridge } from './api.js';
import { ui, setSettings, toast } from './ui.js';

export const EQ_FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const EQ_LABELS = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];
export const PRESETS = [
  ['flat', 'Flat', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ['bass', 'Bass boost', [6, 5, 4, 2, 0, 0, 0, 0, 0, 0]],
  ['warm', 'Warm', [3, 3, 2, 1, 0, -1, -1, 0, 1, 1]],
  ['vocal', 'Vocal', [-2, -2, -1, 1, 3, 4, 3, 1, 0, -1]],
  ['bright', 'Bright', [-1, -1, 0, 0, 0, 1, 2, 3, 4, 4]],
  ['acoustic', 'Acoustic', [3, 3, 2, 1, 1, 1, 2, 2, 2, 1]],
  ['electronic', 'Electronic', [5, 4, 1, 0, -2, 1, 0, 1, 4, 5]],
  ['night', 'Late night', [-3, -2, -1, 0, 1, 1, 1, 0, -2, -3]],
];
const DEFAULT = { on: false, pre: 0, gains: PRESETS[0][2].slice(), preset: 'flat' };

export const getEq = () => ({ ...DEFAULT, ...(ui.get().settings.eq || {}) });

let sendT = null;
/** Save + send to the player (at most ~30 times a second while dragging). */
export function setEq(patch) {
  const next = { ...getEq(), ...patch };
  if (patch.gains && !patch.preset) {
    const match = PRESETS.find(([, , g]) => g.every((v, i) => v === next.gains[i]));
    next.preset = match ? match[0] : 'custom';
  }
  setSettings({ eq: next });
  if (sendT) return;
  sendT = setTimeout(() => {
    sendT = null;
    bridge.cmd('eq', getEq()).catch(() => {});
  }, 33);
}

/** On player (re)load: put the user's EQ back. */
export function restoreEq() {
  const e = getEq();
  if (e.on) bridge.cmd('eq', e).catch(() => {});
}

/** The player reported the EQ can't work (e.g. silence): switch off and reload the player cleanly. */
export function eqFailed(info) {
  const was = getEq().on;
  setSettings({ eq: { ...getEq(), on: false } });
  if (was || info?.error !== 'silent') toast(info?.error === 'silent' ? 'Equalizer turned off: audio went quiet through it. Player reloaded.' : 'Equalizer isn’t available right now.');
  bridge.reloadPlayer?.();
}
