// The full-screen lyric show: puts the director's layouts (stagelayout.js) on the screen and keeps them alive.
// It knows the screen from the app: a coarse map of detail / movement / colours, the open windows, the pointer.
import { joined, rtl } from './lyricsync.js';
import { costMap, layoutLine, freeRects, outer, safeArea } from './stagelayout.js';
import { LOOKS, loadLooks, lookFor, lookForSong, lookInApp, lookReady } from './looks.js';
import { BeatShow, plainSpots } from './beatshow.js';
import { patternFor } from './patterns.js';
import { actOf, special, themesOf, topTheme } from './wordacts.js';
import { css, hex, hueOf, lch, oklab, standOut, vivid } from './contrast.js';

const EASE = { out: 'cubic-bezier(0.16, 1, 0.3, 1)', back: 'cubic-bezier(0.3, 1.7, 0.45, 1)', in: 'cubic-bezier(0.6, 0, 0.9, 0.4)' };
const hypeOf = (energy, entry) => energy + (entry.chorus ? 0.25 : 0);
const hash = (s) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
const VOWEL = /[aeiouyàáâãäåèéêëìíîïòóôõöùúûüýÿæœаеёиоуыэюяαεηιουωاويىآ]/i;
/** The letter singers hold: "love" -> o, "me" -> e. */
function heldVowel(word) {
  const c = [...word];
  const at = c.map((x, i) => (VOWEL.test(x) ? i : -1)).filter((i) => i >= 0);
  if (!at.length) return -1;
  const last = at[at.length - 1];
  return at.length > 1 && last >= c.length - 2 && /e/i.test(c[last]) && c.length > 2 ? at[at.length - 2] : last;
}
const mixn = (a, b, t) => a + (b - a) * t;
const apart = (a, b) => Math.abs(((a - b + 540) % 360) - 180); // distance between two hues
const pick = (a) => a[Math.floor(Math.random() * a.length)];
/** Small things remembered between songs: how lively each one is, and the looks of the last few. */
const kept = (key, back) => {
  try {
    return JSON.parse(localStorage.getItem(key)) || back;
  } catch {
    return back;
  }
};
const keep = (key, v) => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {}
};
/** Parts of a look that move together with the word (the others only frame the word being sung). */
const WITH = /^(tape|paper|patch|panel|ears|eyes|spray|osd|glint)$/;

/** How long (seconds) after its start each move has the word solid, sharp and in place: that moment lands on the beat. */
const len = (it) => Math.max(0.15, Math.min(0.34, it.dur * 0.7));
const HIT = {
  pop: (d) => d * 0.32,
  slam: (d) => d * 0.32,
  rise: (d) => d * 0.34,
  letters: (d) => d * 0.4,
  drop: () => 0.15,
  peek: () => 0.14,
  whip: (d) => d * 0.22,
  zoom: (d) => d * 0.2,
  glitch: () => 0.025,
  type: () => 0.045,
  flip: (d) => d * 0.4,
  step: () => 0.13,
  flicker: () => 0.06,
  flap: () => 0.2,
  print: () => 0.07,
  write: () => 0.06,
  scan: () => 0.1,
  stamp: () => 0.1,
  spin: (d) => d * 0.42,
  swing: () => 0.11,
  assemble: (d) => d * 0.5,
  haunt: (d) => d * 0.42,
  bounce: () => 0.13,
  stretch: (d) => d * 0.34,
  focus: (d) => d * 0.5,
  spray: (d) => d * 0.4,
};

export class Stage {
  constructor(root, prefs, { grab, own } = {}) {
    this.root = root;
    this.own = own; // tells the app where our own words are
    this.pal = []; // the colours of the app in front, as hues
    this.lookName = null;
    loadLooks();
    this.grab = grab; // tells the app when the pointer is on a word (so it can be picked up)
    this.ghosts = [];
    this.held = null; // the word in your hand
    root.addEventListener('pointerdown', this.onDown);
    this.prefs = prefs;
    this.scene = null;
    this.windows = [];
    this.avoid = [];
    this.cursor = null;
    this.line = null; // the line being sung
    this.leaving = new Set();
    this.recent = []; // where our own words were lately: the screen map can't be trusted there
    this.last = null;
    this.energy = 0.5;
    this.bits = 0;
    this.ctx = document.createElement('canvas').getContext('2d');
    // songs (and parts) without words: the beat show, in the same colours and style
    this.beat = new BeatShow(root, {
      size: () => ({ w: this.w, h: this.h }),
      hues: () => this.hues(),
      dark: () => this.dark,
      look: () => this.lookName || 'sticker',
      spots: () => this.spots(),
      room: (n, H) => this.room(n, H),
      mask: () => this.mask(),
      lane: () => this.lane(),
      words: () => this.said(),
      keep: () => this.live().concat((this.older?.items || []).filter((it) => it.el && !it.gone)).map((it) => (Math.abs(it.rot || 0) > 60 ? outer({ ...it.box, rot: it.rot }) : it.box)),
    });
    // a song without words: each new scene of the beat show brings another pattern
    this.beat.onScene = () => this.wordless && this.newPattern();
    this.song = { id: '', title: '', themes: {}, energy: null };
    this.part = 0; // which verse we're in
    this.styles = new Map(); // the look picked for each app and song, so it never changes halfway
  }
  /** The middle of a full-screen game is where you play: nothing big there. */
  central(x, y) {
    return this.game && Math.hypot((x / this.w - 0.5) / 0.3, (y / this.h - 0.5) / 0.34) < 1;
  }
  /** Where the beat show may be seen, 0..1 per cell of the screen map: nothing over text, buttons, pictures or the mini player. */
  mask() {
    const s = this.scene;
    if (this.maskOf === s && this.maskRev === this.sceneRev && this.maskAvoid === this.avoid) return this.maskNow;
    this.maskOf = s;
    this.maskRev = this.sceneRev;
    this.maskAvoid = this.avoid;
    const cols = s?.cols || 60;
    const rows = s?.rows || 37;
    const map = s && costMap(s, { w: this.w, h: this.h, avoid: this.avoid, inset: s.inset, art: this.game });
    const strict = this.prefs.where === 'empty' ? 0.7 : 1;
    const a = new Float32Array(cols * rows);
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const u = Math.abs((x + 0.5) / cols - 0.5) * 2;
        const v = Math.abs((y + 0.5) / rows - 0.5) * 2;
        const rim = Math.max(u, v);
        let q;
        if (!map) q = Math.max(0, Math.min(1, (rim - 0.82) / 0.1)); // nothing known about the screen: only along the edge
        else {
          const c = map.v[y * cols + x] / strict;
          q = 1 - Math.max(0, Math.min(1, (c - 0.1) / 0.16));
          // games: the play area in the middle stays clear
          if (this.game) q *= Math.max(0.12, Math.min(1, (Math.hypot(u / 0.62, v / 0.7) - 0.75) / 0.45));
        }
        a[y * cols + x] = q;
      }
    return (this.maskNow = { cols, rows, a });
  }
  /** The longest free strip on the screen, for the tune. */
  lane() {
    const s = this.scene;
    if (!s) return null;
    const map = costMap(s, { w: this.w, h: this.h, avoid: this.avoid, inset: s.inset, art: this.game });
    const floor = this.h * 0.86; // the bars live below this
    const l = freeRects(map, 0.2, { minW: this.w * 0.2, minH: 58, max: 24 })
      .map((r) => ({ ...r, h: Math.min(r.h, floor - r.y) }))
      .filter((r) => r.h >= 58)
      .map((r) => {
        const h = Math.min(r.h, this.h * 0.2);
        // tall room: along its top or bottom, not through its middle
        const y = r.h - h > 60 ? (r.y + r.h / 2 < this.h / 2 ? r.y : r.y + r.h - h) : r.y + (r.h - h) / 2;
        return { x: r.x, y, w: r.w, h };
      })
      .filter((r) => !this.central(r.x + r.w / 2, r.y + r.h / 2));
    return l.sort((p, q) => q.w * Math.sqrt(q.h) - p.w * Math.sqrt(p.h))[0] || null;
  }
  /** How tall the bars at the bottom may get, for n columns: small over text, buttons and the mini player, tall over nothing. */
  room(n, H) {
    const s = this.scene;
    if (!s) return null;
    const map = costMap(s, { w: this.w, h: this.h, avoid: this.avoid, inset: { l: 0, t: 0, r: 0, b: 0 }, art: this.game });
    const rows = Math.max(2, Math.round((H / this.h) * s.rows));
    const raw = Array.from({ length: n }, (_, i) => {
      const a = Math.floor((i / n) * s.cols);
      const b = Math.max(a + 1, Math.ceil(((i + 1) / n) * s.cols));
      // going up from the edge: free until something is in the way
      for (let k = 1; k <= rows; k++) {
        let v = 0;
        for (let x = a; x < b; x++) v = Math.max(v, map.v[(s.rows - k) * s.cols + x]);
        if (v > 0.22) return (k - 1) / rows;
      }
      return 1;
    });
    // no lonely tall bars between small ones
    return raw.map((v, i) => Math.max(0.07, (v * 2 + Math.min(v, raw[i - 1] ?? v, raw[i + 1] ?? v) * 2 + (raw[i - 2] ?? v) + (raw[i + 2] ?? v)) / 6));
  }
  /** Three places for the drums: calm spots on your screen, far apart from each other. */
  spots() {
    if (!this.line) this.chooseLook();
    const s = this.scene;
    const back = plainSpots(this.w, this.h);
    if (!s) return back;
    const far = Math.min(this.w, this.h) * 0.42;
    const a = this.area();
    const R = Math.min(this.w, this.h) * 0.15;
    const free = freeRects(costMap(s, { w: this.w, h: this.h, avoid: this.avoid, inset: s.inset, art: this.game }), 0.2, { minW: 90, minH: 80, max: 24 }).sort((p, q) => q.w * q.h - p.w * p.h);
    const out = [];
    for (const r of free) {
      // big calm areas can take more than one, anywhere inside them
      for (let i = 0; i < 4 && out.length < 3; i++) {
        const x = Math.max(a.l + 40, Math.min(a.r - 40, r.x + Math.min(r.w / 2, R) + Math.random() * Math.max(0, r.w - R * 2)));
        const y = Math.max(a.t + 40, Math.min(a.b - 60, r.y + Math.min(r.h / 2, R) + Math.random() * Math.max(0, r.h - R * 2)));
        // how much room there is around it: that's how big things here may get
        const room = Math.min(x - r.x, r.x + r.w - x, y - r.y, r.y + r.h - y);
        if (room > 34 && !this.central(x, y) && out.every((o) => Math.hypot(o.x - x, o.y - y) > far)) out.push({ x, y, r: room, calm: true });
      }
    }
    for (const b of back) if (out.length < 3 && out.every((o) => Math.hypot(o.x - b.x, o.y - b.y) > far * 0.7)) out.push({ ...b, calm: false });
    while (out.length < 3) out.push({ ...back[out.length], calm: false });
    return out;
  }
  get w() {
    return this.root.clientWidth || window.innerWidth;
  }
  get h() {
    return this.root.clientHeight || window.innerHeight;
  }
  setPrefs(p) {
    this.prefs = p;
    Object.assign(this.beat.opts, { power: p.power, calm: p.calm, opacity: Math.max(0.35, p.opacity ?? 1) });
    const was = [this.prefs_, (this.prefs_ = JSON.stringify([p.style, p.loved, p.pins]))];
    if (was[0] !== was[1]) this.styles.clear();
    this.bow = special(p.words);
    this.widths = null;
    this.lookName = null;
    if (!this.line) this.chooseLook();
    this.pattern = null;
    this.setPattern();
  }
  /** Typeface, weight and so on of the current look (or your own text settings). */
  get type() {
    const l = LOOKS[this.lookName];
    const p = this.prefs;
    return l ? { font: l.font, w: l.w, track: l.track, pad: l.pad, size: l.size, rot: l.rot, upper: l.upper, cell: l.cell } : { font: p.font, w: p.weight, track: p.track || 0, pad: 0, size: 1, rot: 1 };
  }
  /** Settle on a look for the next line. It only changes when you change app (or your setting). */
  chooseLook() {
    let k = this.styleNow();
    if (k && !lookReady(k)) k = null;
    if (k !== this.lookName) {
      this.lookName = k;
      this.widths = null;
      this.pattern = null;
    }
    const t = this.type;
    this.root.dataset.look = k || 'plain';
    // every look has a layer of its own: words of the look before keep their lettering until they've left
    const id = [k, t.font, t.w, t.track, t.pad].join('|');
    if (this.layer?.id !== id) {
      const el = document.createElement('div');
      el.className = 'st-look';
      el.dataset.look = k || 'plain';
      el.style.cssText = `--ff:${t.font};--fw:${t.w};--trk:${t.track}em;--pad:${t.pad}em`;
      this.root.appendChild(el);
      this.layers = (this.layers || []).filter((l) => l.childElementCount || l.remove());
      this.layers.push(el);
      this.layer = { id, el };
    }
    this.tell();
  }
  width(word) {
    this.widths = this.widths || new Map();
    let v = this.widths.get(word);
    if (v == null) {
      const t = this.type;
      const at = (style) => ((this.ctx.font = `${style} ${t.w} 100px ${t.font}`), this.ctx.measureText(word).width);
      // (the word being sung turns italic in the editorial look: leave room for whichever is wider)
      const w = this.lookName === 'editorial' ? Math.max(at('normal'), at('italic')) : at('normal');
      v = w / 100 + t.track * [...word].length + t.pad * 2;
      // every letter on its own piece: a piece is never narrower than its letter
      if (t.cell && !joined.test(word)) v = [...word].reduce((a, ch) => a + Math.max(t.cell, this.ctx.measureText(ch).width / 100 + 0.14) + 0.045, 0) + t.pad * 2;
      this.widths.set(word, v);
    }
    return v;
  }

  // ---------- the song ----------
  /** A new song, or its words have arrived: what it's about helps choose looks, patterns and layouts. */
  setSong({ id = '', title = '', artist = '', lines = [] }) {
    const same = this.song.id === id;
    const themes = themesOf([title, title, ...lines]);
    this.song = { id, title, artist, themes, energy: same ? this.song.energy : kept('tm.feel', {})[id] ?? null };
    if (same && !lines.length) return;
    this.theme = topTheme(themes);
    if (!same) {
      this.part = 0;
      this.said_ = null;
      this.heardFor = 0;
      this.sum = 0;
    }
    if (!same || !this.line) this.styles.clear();
    if (!this.line) this.lookName = null;
    // every song leans towards its own few layouts
    this.taste = {};
    for (const k of ['poster', 'scatter', 'spread', 'spray', 'giant', 'wave', 'hero', 'tower', 'stairs', 'arch', 'badge', 'snake', 'vortex', 'cone', 'pile', 'edge']) this.taste[k] = 0.55 + ((hash(id + k) % 100) / 100) * 1.1;
  }
  /** What the listener asked for: a look kept for this song wins over the general setting. */
  wish() {
    const pin = this.prefs.pins?.[this.song.id];
    return { style: pin?.style || this.prefs.style || 'auto', pattern: pin?.pattern || null };
  }
  /** The look for right now. */
  styleNow() {
    const want = this.wish().style;
    if (LOOKS[want]) return want;
    if (want === 'mine') return null;
    const loved = (this.prefs.loved || []).filter((k) => LOOKS[k]);
    const key = want + '|' + this.song.id + (want === 'auto' ? '|' + lookFor(this.app, this.mood) : want === 'surprise' ? '|' + this.part + (this.inChorus ? 'c' : '') : '');
    const had = this.styles.get(key);
    if (had) return had;
    const last = kept('tm.looks', []);
    const how = { loved, not: want === 'mix' ? last.slice(-Math.min(3, loved.length - 1)) : last.slice(-4) };
    const song = want === 'surprise' ? { ...this.song, id: this.song.id + key + Math.random() } : this.song;
    const k = want === 'auto' ? lookInApp(this.app, this.mood, song, how) : lookForSong(song, { ...how, from: want === 'mix' && loved.length ? loved : null });
    this.styles.set(key, k);
    if (last[last.length - 1] !== k && !this.prefs.demo) keep('tm.looks', last.concat(k).slice(-6));
    return k;
  }
  /** What's on right now, for "Keep this look for this song" in the editor. */
  tell() {
    if (this.prefs.demo || !this.song.id) return;
    const now = JSON.stringify({ id: this.song.id, style: this.lookName || 'mine', pattern: this.prefs.patterns === 'off' ? null : this.pattern });
    if (now === this.told) return;
    this.told = now;
    try {
      localStorage.setItem('tm.lookNow', now);
    } catch {}
  }
  /** The words patterns are made of. */
  said() {
    const l = this.line;
    const s = this.said_;
    const ty = this.type;
    const it = l && l.items[l.at];
    const up = this.prefs.upper || ty.upper;
    const line = s?.line || (this.song.title ? this.song.title.split(/\s+/) : []);
    // (one object, filled in again each time: this is asked for many times a frame)
    const o = (this.saidNow ??= {});
    const word = it?.text || s?.word || line[0] || '';
    Object.assign(o, { word, line, font: ty.font, w: ty.w, at: it?.el && !it.gone ? { text: it.text, x: it.box.x + it.box.w / 2, y: it.box.y + it.box.h / 2, size: it.size } : null });
    if (up && o.up !== line) ((o.up = line), (o.upper = line.map((w) => w.toUpperCase())));
    if (up) o.line = o.upper;
    return o;
  }
  /** How much pattern there is: a hint of it under a verse, more in a chorus and when nobody sings. */
  setPattern() {
    const p = this.prefs;
    const pat = this.beat.pat;
    if (p.patterns === 'off') return pat.set(null, 0);
    const base = this.wordless ? 0.8 : this.line ? (this.inChorus ? 0.85 : 0.5) : 0.7;
    if (!this.pattern) this.newPattern();
    pat.set(this.pattern, Math.min(1, base * (p.calm ? 0.55 : 1) * (0.7 + 0.3 * p.power)));
  }
  newPattern() {
    const p = this.prefs;
    this.drawn = (this.drawn || 0) + 1;
    // the chorus always brings its own pattern back
    const seed = hash(this.song.id + (this.wordless ? 'x' + this.drawn : this.inChorus ? 'chorus' : 'verse' + this.part));
    const own = this.wish().pattern;
    this.pattern = own || patternFor(this.lookName || 'sticker', { energy: this.inChorus ? Math.min(1, this.energy + 0.2) : this.energy, theme: this.theme, seed, words: !!this.said().line.length, pool: p.patterns === 'pick' ? p.pats : null });
    if (this.wordless || !this.line) this.setPattern();
    this.tell();
  }
  /** Nobody sings in this one. */
  setWordless(on) {
    if (on === !!this.wordless) return;
    this.wordless = on;
    this.pattern = null;
    if (on) this.chooseLook();
    this.setPattern();
  }

  // ---------- what the app sees ----------
  setScene(s) {
    const now = performance.now();
    this.recent = this.recent.filter((r) => r.until > now);
    if (s.look) this.read(s.look, s);
    const show = this.beat.awake ? (this.beat.pat.awake ? this.beat.drawn(now) : this.beat.boxes.map(([x, y, w, h]) => ({ x, y, w, h }))) : [];
    this.own?.(this.live().map((it) => it.box).concat(show, this.ghosts, this.recent).map((r) => [r.x, r.y, r.w, r.h].map(Math.round)));
    const old = this.scene;
    this.sceneRev = (this.sceneRev || 0) + 1;
    // another app in front: the beat show steps aside until the new screen has been seen without it
    if (this.beat.awake && s.look && this.sawApp && this.sawApp !== s.look.app) {
      this.beat.hush();
    }
    if (s.look) this.sawApp = s.look.app;
    if (!old || old.cols !== s.cols || old.rows !== s.rows) {
      this.scene = { ...s, d: Uint8Array.from(s.d), m: Uint8Array.from(s.m), rgb: Uint8Array.from(s.rgb) };
      return;
    }
    const cw = this.w / s.cols;
    const ch = this.h / s.rows;
    const mine = this.recent.concat(this.live().map((it) => it.box), this.ghosts);
    const when = performance.now();
    let seen = 0;
    let turned = 0;
    for (let y = 0; y < s.rows; y++)
      for (let x = 0; x < s.cols; x++) {
        const i = y * s.cols + x;
        const own = this.beat.inked(i, when) || mine.some((r) => (x + 1) * cw > r.x - 14 && x * cw < r.x + r.w + 14 && (y + 1) * ch > r.y - 14 && y * ch < r.y + r.h + 14);
        if (own) {
          old.m[i] *= 0.6; // that's us: keep what was there before
          continue;
        }
        seen++;
        if (Math.abs(old.d[i] - s.d[i]) > 55) turned++;
        old.d[i] = s.d[i];
        old.m[i] = Math.max(s.m[i], old.m[i] * 0.6);
        old.rgb.set(s.rgb.subarray(i * 3, i * 3 + 3), i * 3);
      }
    old.inset = s.inset;
    // the picture changed a lot (you scrolled, opened something): look again without us in it, and wait until it's calm.
    // Changing all the time is something else, a film or a game: that doesn't chase it away
    const jump = seen ? turned / seen : 0;
    this.jumps = jump > 0.16 ? (this.jumps || 0) + 1 : 0;
    if (this.beat.awake && this.jumps && this.jumps < 6) this.beat.hush();
    else this.beat.looked(when);
  }
  /** What gives the app in front its look: name, mood and strongest colours (followed slowly, so nothing flickers). */
  read(l, s) {
    this.app = l.app;
    let motion = 0;
    let n = 0;
    const [x0, y0, x1, y1] = l.box;
    for (let y = Math.floor(y0 * s.rows); y < y1 * s.rows; y++) for (let x = Math.floor(x0 * s.cols); x < x1 * s.cols; x++) ((motion += s.m[y * s.cols + x] / 255), n++);
    const m = { light: l.light, colour: l.colour, motion: n ? motion / n : 0, full: l.full };
    const o = this.mood;
    const same = o && this.moodApp === l.app;
    this.mood = same ? { light: mixn(o.light, m.light, 0.3), colour: mixn(o.colour, m.colour, 0.3), motion: mixn(o.motion, m.motion, 0.2), full: l.full } : m;
    this.moodApp = l.app;
    // main colour, second colour, highlight: { h: hue, c: how colourful it is in the app itself }
    const hues = [l.main, l.second, l.accent].map((c) => (c ? hueOf(c) : null)).map((q) => (q && q.c > 0.03 ? q : null));
    if (!hues[0]) hues.length = 0;
    // keep the palette steady: only a clearly different one replaces it
    const now = this.pal;
    const moved = hues.length !== now.length || hues.some((h, i) => !h !== !now[i] || (h && apart(h.h, now[i].h) > 22));
    if (!same || !now.length) this.pal = hues;
    else if (moved) {
      if (++this.palWait >= 3) this.pal = hues;
      else return;
    }
    this.palWait = 0;
  }
  setSpace({ windows, avoid, cursor, click }) {
    if (avoid) this.avoid = avoid;
    if (windows) {
      // words standing on (or leaning against) a window travel with it, and let go when it's gone
      for (const it of this.live()) {
        if (it.win == null) continue;
        const a = this.windows.find((x) => x.id === it.win);
        const b = windows.find((x) => x.id === it.win);
        if (!b) this.exit(it, 'fall');
        else if (a && (a.x !== b.x || a.y !== b.y)) {
          this.move(it, b.x - a.x, b.y - a.y);
          // carried to the edge of the screen: let go
          const o = outer({ ...it.box, rot: it.rot });
          if (o.x < 0 || o.y < 0 || o.x + o.w > this.w || o.y + o.h > this.h) this.exit(it, 'fade');
        }
      }
      // another app came to the front: the beat show steps aside right away, before the next look at the screen
      const top = windows[0]?.app;
      if (this.topApp && top && top !== this.topApp && this.beat.awake) this.beat.hush();
      this.topApp = top || this.topApp;
      this.windows = windows;
    }
    if (cursor) {
      const c = this.cursor;
      if (c) (this.wind(cursor, cursor.x - c.x, cursor.y - c.y), this.beat.pointer(cursor.x, cursor.y, cursor.x - c.x, cursor.y - c.y));
      this.cursor = cursor;
      this.touch();
    }
    if (click) {
      // the click itself went to your app; the word under it only feels it
      for (const it of this.live()) if (click.x > it.box.x && click.x < it.box.x + it.box.w && click.y > it.box.y && click.y < it.box.y + it.box.h) this.bump(it);
      this.shock(click.x, click.y);
      this.beat.click(click.x, click.y);
    }
  }
  live() {
    return this.line ? this.line.items.filter((it) => it.el && !it.gone) : [];
  }
  move(it, dx, dy) {
    it.box.x += dx;
    it.box.y += dy;
    it.el.style.left = it.box.x + 'px';
    it.el.style.top = it.box.y + 'px';
  }

  // ---------- picking words up ----------
  /** A word that got clicked: it jumps and throws off its letters. */
  bump(it) {
    it.tx.animate([{ transform: 'none' }, { transform: 'scale(0.82)', offset: 0.2 }, { transform: 'scale(1.14) rotate(-3deg)', offset: 0.55 }, { transform: 'none' }], { duration: 420, easing: 'ease-out' });
    this.shatter(it, 1, 260);
  }
  /** Is the pointer on a word? The app only lets it be picked up while Option (Alt) is held; clicks go to your apps. */
  touch() {
    const c = this.cursor;
    const on = !!this.held || (!!c && this.live().some((it) => c.x > it.box.x && c.x < it.box.x + it.box.w && c.y > it.box.y && c.y < it.box.y + it.box.h));
    if (on !== !!this.touching) this.grab?.((this.touching = on));
  }
  onDown = (e) => {
    const el = e.target.closest?.('.st-w');
    const it = el && this.live().find((x) => x.el === el);
    if (!it || e.button !== 0) return;
    e.preventDefault();
    this.held = it;
    it.win = null;
    el.style.clipPath = '';
    el.classList.add('held');
    el.style.zIndex = 5;
    let px = e.clientX;
    let py = e.clientY;
    let last = e.timeStamp;
    let vx = 0;
    let vy = 0;
    let far = 0;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {}
    const move = (m) => {
      const dx = m.clientX - px;
      const dy = m.clientY - py;
      const dt = Math.max(4, m.timeStamp - last);
      px = m.clientX;
      py = m.clientY;
      last = m.timeStamp;
      vx = vx * 0.6 + (dx / dt) * 400;
      vy = vy * 0.6 + (dy / dt) * 400;
      far += Math.hypot(dx, dy);
      if (far > 4) it.dragged = true;
      this.move(it, dx, dy);
      // flung fast: it leaves copies of itself behind
      if (this.prefs.echo && Math.hypot(vx, vy) > 900 && m.timeStamp - (it.trail || 0) > 45) {
        it.trail = m.timeStamp;
        this.copy(it, { op: 0.3, life: 0.45, kill: true });
      }
    };
    const up = (m) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.classList.remove('held');
      this.held = null;
      if (far <= 4) {
        this.bump(it);
        this.shock(m.clientX, m.clientY);
      } else if (m.timeStamp - last > 90) vx = vy = 0; // held still before letting go: it stays right there
      this.settle(it, vx, vy);
      if (it.after) {
        // its line is over already: a moment to look at it, then it goes
        const how = it.after;
        it.after = null;
        setTimeout(() => this.exit(it, how), 900);
      }
      this.touch();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  /** Let go: slide on a little if it was thrown, and always end up fully on the screen. */
  settle(it, vx, vy) {
    const a = this.area();
    const o = outer({ ...it.box, rot: it.rot });
    const cl = (v, lo, hi) => Math.max(Math.min(lo, hi), Math.min(Math.max(lo, hi), v));
    const dx = cl(vx * 0.16, a.l - o.x, a.r - o.x - o.w);
    const dy = cl(vy * 0.16, a.t - o.y, a.b - o.y - o.h);
    if (Math.abs(dx) + Math.abs(dy) < 1) return;
    this.move(it, dx, dy);
    it.el.animate([{ translate: `${-dx}px ${-dy}px` }, { translate: '0 0' }], { duration: 480, easing: EASE.out });
  }

  // ---------- ghost letters ----------
  // See-through letters left behind by the singing. They float over everything, never take a click,
  // and react: a click anywhere blows them away, the pointer stirs them as it passes.
  ghost(text, g) {
    if (!this.prefs.echo || this.prefs.calm) return;
    if (this.ghosts.length >= 46) this.ghosts.shift().el.remove();
    const el = document.createElement('i');
    el.className = 'st-g' + (g.line ? ' line' : '');
    el.textContent = text;
    el.style.cssText = `font-size:${g.size.toFixed(1)}px;color:${g.color}`;
    const o = { vx: 0, vy: 0, rot: 0, vr: 0, grow: 0, scale: 1, op: 0.3, life: 4, hot: 0, age: 0, w: this.width(text) * g.size, h: g.size * 1.08, ...g, el };
    const on = g.layer || this.layer.el;
    on.insertBefore(el, on.firstChild); // behind the words
    this.ghosts.push(o);
    this.draw(o);
    this.wake();
  }
  draw(o) {
    const t = o.age / o.life;
    // in fast, then slowly away; lit up for a moment when something hits them
    const op = Math.min(1, t * 14) * (1 - t) ** 0.8 * o.op + o.hot * 0.6 * (1 - t);
    o.el.style.opacity = Math.min(0.95, op).toFixed(3);
    o.el.style.transform = `translate3d(${o.x.toFixed(1)}px,${o.y.toFixed(1)}px,0) rotate(${o.rot.toFixed(1)}deg) scale(${(o.scale + o.hot * 0.25).toFixed(3)})`;
  }
  wake() {
    if (this.raf) return;
    let prev = performance.now();
    const step = (now) => {
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      const drag = Math.exp(-dt * 1.7);
      for (const o of this.ghosts) {
        o.age += dt;
        o.x += o.vx * dt;
        o.y += o.vy * dt;
        o.rot += o.vr * dt;
        o.scale += o.grow * dt;
        o.vx *= drag;
        o.vy = o.vy * drag - 9 * dt; // they rise a little
        o.vr *= drag;
        o.hot *= Math.exp(-dt * 2.6);
        // the edges of the screen bounce them back
        if ((o.x < 0 && o.vx < 0) || (o.x + o.w > this.w && o.vx > 0)) o.vx *= -0.7;
        if ((o.y < 0 && o.vy < 0) || (o.y + o.h > this.h && o.vy > 0)) o.vy *= -0.7;
        if (o.age < o.life) this.draw(o);
        else o.el.remove();
      }
      this.ghosts = this.ghosts.filter((o) => o.age < o.life);
      this.raf = this.ghosts.length ? requestAnimationFrame(step) : 0;
    };
    this.raf = requestAnimationFrame(step);
  }
  /** A click: everything see-through nearby lights up and flies off. */
  shock(x, y) {
    const R = 420;
    let hit = 0;
    for (const o of this.ghosts) {
      const dx = o.x + o.w / 2 - x;
      const dy = o.y + o.h / 2 - y;
      const d = Math.hypot(dx, dy) || 1;
      if (d > R) continue;
      const f = (1 - d / R) * 1100;
      o.vx += (dx / d) * f;
      o.vy += (dy / d) * f;
      o.vr += (Math.random() - 0.5) * f * 0.7;
      o.hot = Math.max(o.hot, 1 - d / R);
      o.life = Math.max(o.life, o.age + 1.4);
      hit++;
    }
    if (!hit || !this.prefs.rings) return;
    const r = document.createElement('i');
    r.className = 'st-tap';
    r.style.cssText = `left:${x}px;top:${y}px`;
    this.root.appendChild(r);
    r.animate([{ opacity: 0.7, transform: 'translate(-50%,-50%) scale(0.05)' }, { opacity: 0, transform: 'translate(-50%,-50%) scale(1)' }], { duration: 520, easing: EASE.out }).onfinish = () => r.remove();
  }
  /** The pointer stirs the ghosts it passes. */
  wind(c, dx, dy) {
    const v = Math.hypot(dx, dy);
    if (v < 2 || v > 600) return;
    for (const o of this.ghosts) {
      const d = Math.hypot(o.x + o.w / 2 - c.x, o.y + o.h / 2 - c.y);
      if (d > 130) continue;
      const k = (1 - d / 130) * 2.4;
      o.vx += dx * k;
      o.vy += dy * k;
      o.vr += (dx - dy) * k * 0.4;
    }
  }
  ink(it, second) {
    return it.el.style.getPropertyValue(second ? '--lc' : '--hl');
  }
  /** A see-through copy of a whole word. */
  copy(it, g = {}) {
    this.ghost(it.text, { x: it.box.x, y: it.box.y, rot: it.rot || 0, size: it.size, color: this.ink(it), layer: it.layer, ...g });
  }
  /** The letters of a word come off and float away. */
  shatter(it, share, push = 34) {
    if (joined.test(it.text)) return this.copy(it, { op: 0.24, life: 3, vy: -14, grow: 0.05 });
    const chars = [...it.text];
    const fit = it.w / (this.width(it.text) * it.size || 1); // (its look may have changed since)
    chars.forEach((ch, i) => {
      if (!/[\p{L}\p{N}]/u.test(ch) || Math.random() > share) return;
      const x = it.box.x + this.width(chars.slice(0, i).join('')) * it.size * fit;
      const a = Math.random() * Math.PI * 2;
      const v = push * (0.5 + Math.random());
      this.ghost(ch, { layer: it.layer, x, y: it.box.y, size: it.size * (0.8 + Math.random() * 0.5), rot: it.rot || 0, color: this.ink(it, i % 2), op: 0.27 + Math.random() * 0.2, life: 3.2 + Math.random() * 3, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 10, vr: (Math.random() - 0.5) * 40, grow: 0.03, line: Math.random() < 0.35 });
    });
  }
  /** Edit classic: outlined copies of a big word. Each look has its own few ways to do it, so they don't all look alike. */
  stack(it) {
    const a = this.area();
    const ways = LOOKS[this.lookName]?.echo || ['stack', 'trail', 'fan', 'sides', 'grow', 'none'];
    const how = ways[(this.turn + (hash(this.song.id) % 7)) % ways.length];
    if (how === 'none') return;
    const b = it.box;
    const put = (i, g) => {
      const x = g.x ?? b.x;
      const y = g.y ?? b.y;
      if (x < a.l - b.w * 0.5 || x + b.w > a.r + b.w * 0.5 || y < a.t || y + b.h > a.b) return;
      setTimeout(() => !it.gone && this.copy(it, { line: true, life: 1.15, op: 0.7 / (1 + i * 0.45), ...g }), 40 + i * 60);
    };
    if (how === 'trail') {
      // a slanted trail behind it
      const dir = b.x + b.w / 2 > this.w / 2 ? -1 : 1;
      const up = b.y + b.h / 2 > this.h / 2 ? -1 : 1;
      for (let i = 0; i < 5; i++) put(i, { x: b.x + dir * (i + 1) * it.size * 0.2, y: b.y + up * (i + 1) * it.size * 0.24, vx: dir * 22, vy: up * 26 });
      return;
    }
    if (how === 'fan') {
      // spread out like cards in a hand
      for (const [i, r] of [[0, -9], [0, 9], [1, -18], [1, 18]]) put(i, { rot: (it.rot || 0) + r, vr: r * 0.9, y: b.y - Math.abs(r) * it.size * 0.004, vy: 9 });
      return;
    }
    if (how === 'sides') {
      // the same word again to the left and right, all the way out
      for (const [i, k] of [[0, -1], [0, 1], [1, -2], [1, 2]]) put(i, { x: b.x + k * (b.w + it.size * 0.24), vx: k * 34, vy: 9 });
      return;
    }
    if (how === 'grow') {
      // rings of itself, each one larger
      for (let i = 0; i < 3; i++) put(i, { grow: 0.5 + i * 0.45, life: 0.95, vy: 9 });
      return;
    }
    for (const k of [-1, 1, -2, 2]) {
      const y = it.box.y + k * it.size * 0.86;
      if (y < a.t || y + it.box.h > a.b) continue;
      setTimeout(() => !it.gone && this.copy(it, { y: it.box.y + k * it.size * 0.86, line: true, op: 0.75 / Math.abs(k), life: 1.1, vy: k * 26 }), Math.abs(k) * 70);
    }
  }
  /**
   * Colours for one spot: always bright and colourful, whatever is behind.
   * Dark background: glowing colour. Light: rich, saturated colour. Mixed or in between: rich colour with a white sticker edge.
   * i: which word (some lines change colour from word to word).
   */
  colours(r, big = false, hue = null) {
    const p = this.prefs;
    const s = this.scene;
    let behind = null;
    let busy = 1;
    if (s) {
      const cw = this.w / s.cols;
      const ch = this.h / s.rows;
      let n = 0;
      let L = 0;
      let L2 = 0;
      let D = 0;
      const c = [0, 0, 0];
      for (let y = Math.max(0, Math.floor(r.y / ch)); y < Math.min(s.rows, Math.ceil((r.y + r.h) / ch)); y++)
        for (let x = Math.max(0, Math.floor(r.x / cw)); x < Math.min(s.cols, Math.ceil((r.x + r.w) / cw)); x++) {
          const k = (y * s.cols + x) * 3;
          const l = (0.2126 * s.rgb[k] + 0.7152 * s.rgb[k + 1] + 0.0722 * s.rgb[k + 2]) / 255;
          for (let q = 0; q < 3; q++) c[q] += s.rgb[k + q];
          L += l;
          L2 += l * l;
          D += s.d[k / 3] / 255;
          n++;
        }
      if (n) {
        behind = c.map((v) => v / n);
        busy = Math.sqrt(Math.max(0, L2 / n - (L / n) ** 2)) + (D / n) * 0.35;
      }
    }
    const bl = behind ? oklab(behind)[0] : 0.5;
    // plain dark -> glow, plain light -> rich; everything else gets the sticker edge
    const kind = !behind || busy > 0.11 || (bl > 0.38 && bl < 0.86) ? 'edge' : bl <= 0.38 ? 'glow' : 'rich';
    const roles = this.hues();
    // the sticker edge follows the app: a deep tone of its main colour in dark apps and games, white in light ones
    const deep = this.dark;
    const edge = deep ? lch(0.2, 0.06, this.game ? roles[1].h : roles[0].h) : [255, 255, 255];
    const make = (q, hot) => (kind === 'glow' ? vivid(q.h, behind, true, hot ? 6 : 5, q.C) : kind === 'rich' ? vivid(q.h, behind, false, 3.1, q.C) : deep ? vivid(q.h, edge, true, hot ? 7 : 6, q.C) : vivid(q.h, edge, false, 3.1, q.C));
    const h1 = hue != null ? { h: hue, C: 0.28 } : big ? roles[2] : roles[0]; // ("blue" is blue)
    const h2 = roles[1];
    const best = (h) => {
      // never the same colour as what's behind it
      let c = make(h, true);
      if (!behind || kind !== 'edge') {
        const far = (q) => (behind ? Math.hypot(...oklab(q).map((v, k) => v - oklab(behind)[k])) : 1);
        if (hue == null) for (const o of [roles[1], roles[2], { h: h.h + 180, C: 0.2 }]) if (far(c) < 0.25) c = make(o, true);
      }
      return c;
    };
    let hl = best(h1);
    let lc = best(h2);
    if (p.palette === 'mine' && kind === 'glow') {
      // your own colours, just made bright enough
      hl = standOut(hex(p.hl), behind, 5, true);
      lc = standOut(hex(p.color), behind, 5, true);
    }
    return { hl: css(hl), lc: css(lc), kind, tint: lch(0.36, 0.14, hueOf(hl).h).map(Math.round).join(','), edge: css(edge), fill: css(vivid(h1.h, [255, 255, 255], false, 3.3, h1.C)), fill2: css(vivid(h2.h, [255, 255, 255], false, 3.3, h2.C)) };
  }
  /**
   * Three colours with fixed jobs: the word being sung, the words already sung, the one big word.
   * They come from the window you're in; a colourless app gets the cover's colours. Missing ones are filled in by
   * harmony (a neighbour for the second, the opposite for the third), never at random.
   */
  hues() {
    const p = this.prefs;
    const hueFrom = (c) => {
      const q = hueOf(hex(c));
      return q.c > 0.035 ? q.h : null;
    };
    const base = hueFrom(p.accent || '#D9553F') ?? 32;
    const cover = p.hues || [];
    // from the app: its own hues, and about as strong as they are there (a painted game stays painterly, a neon app neon)
    if (p.palette !== 'mine' && p.palette !== 'song' && this.pal[0]) {
      const as = (q) => q && { h: q.h, C: Math.max(0.12, Math.min(0.26, q.c * 1.45)) };
      const [m, sec, acc] = this.pal.map(as);
      const other = acc || sec || { h: (m.h + 180) % 360, C: 0.17 };
      // in a full-screen game the sung word takes the highlight colour, like the game's own titles; the rest its main colour
      if (this.game) return [{ ...other, C: Math.max(0.15, other.C) }, m, { ...other, C: Math.max(0.15, other.C) }];
      return [m, sec || { h: (m.h + 330) % 360, C: m.C }, other];
    }
    let set;
    if (p.palette === 'mine') set = [hueFrom(p.hl) ?? base, hueFrom(p.color) ?? hueFrom(p.hl) ?? base];
    else set = cover.length ? cover : [base];
    const a = set[0];
    const b = set[1] ?? (a + 34) % 360;
    return [a, b, set[2] ?? (a + 180) % 360].map((h) => ({ h, C: 0.26 }));
  }
  /** Playing a game (or something else that fills the screen)? Then art may be covered and the highlight colour leads. */
  get game() {
    return !!this.mood?.full || this.lookName === 'quest' || this.lookName === 'arcade' || /^(quest|arcade)$/.test(lookFor(this.app, this.mood));
  }
  /** Is the app in front a dark one? (with some slack, so it doesn't flip back and forth) */
  get dark() {
    const l = this.mood?.light;
    if (l == null) return this.wasDark ?? true;
    return (this.wasDark = this.wasDark ? l < 0.55 : l < 0.45);
  }

  // ---------- the show ----------
  /** A new line: decide its look now, words come in when they're sung. */
  show(entry, t) {
    const old = this.line;
    if (old) {
      // the old line makes room when the first new word lands, not when we start preparing
      this.line = null;
      const style = this.exitStyle;
      if (this.prefs.amount === 'stay') {
        // the last line stays where it is, faintly, until the next one has been sung too
        for (const it of old.items) it.el?.classList.add('old');
        const older = this.older;
        this.older = old;
        older?.items.forEach((it) => this.exit(it, 'fade'));
      } else
      {
      for (const it of old.items) if (it.el && !it.gone) this.recent.push({ ...it.box, until: performance.now() + 2600 });
      setTimeout(() => old.items.forEach((it) => this.exit(it, style)), Math.max(0, Math.min(260, (entry.words[0].t - t - 0.1) * 1000)));
      }
    }
    this.turn = (this.turn || 0) + 1;
    // a new part of the song: the chorus starts or ends, or there was a break
    const chorus = !!entry.chorus;
    if (chorus !== !!this.inChorus || entry.t - (this.lastEnd ?? entry.t) > 4 || !this.turned) {
      if (!chorus) this.part++;
      this.inChorus = chorus;
      this.turned = true;
      this.pattern = null;
    }
    this.lastEnd = entry.sungEnd ?? entry.t + 2;
    this.chooseLook();
    const p = this.prefs;
    const ty = this.type;
    const words = entry.words.map((w) => (p.upper || ty.upper ? w.text.toUpperCase() : p.lower ? w.text.toLowerCase() : w.text));
    const durs = entry.words.map((w, i) => Math.max(0.08, (entry.words[i + 1]?.t ?? entry.sungEnd ?? w.t + 0.5) - w.t));
    const scene = this.scene || { cols: 60, rows: 37, d: new Uint8Array(2220), m: new Uint8Array(2220) };
    const map = costMap(scene, { w: this.w, h: this.h, avoid: this.avoid.concat((this.older?.items || []).filter((it) => it.el && !it.gone).map((it) => outer({ ...it.box, rot: it.rot }))), inset: scene.inset, cursor: this.cursor, art: !!this.game });
    const windows = this.windows.filter((w) => w.w < this.w * 0.985 || w.h < this.h * 0.9);
    // which words act out their meaning, and which one matters most (yours first)
    const acts = this.acting(entry, durs);
    const star = acts.findIndex((a) => a?.bow) >= 0 ? acts.findIndex((a) => a?.bow) : acts.findIndex(Boolean);
    const plan = layoutLine({
      star, one: p.amount === 'word', allow: p.lays?.length ? p.lays : null, taste: this.taste,
      words, durs, width: (w) => this.width(w), map, windows, energy: this.energy * p.power, chorus: !!entry.chorus, last: this.last,
      max: Math.min(this.h * (p.demo ? 0.42 : 0.24), p.size * 4.4) * ty.size, min: Math.max(19, p.size * 0.72 * Math.min(1, ty.size)), bold: p.where, seed: hash(entry.text + Math.round(entry.t)),
    });
    this.last = { mode: plan.mode, before: this.last?.mode, x: plan.x, y: plan.y };
    this.line = { entry, plan, at: -1, items: plan.items.map((it, i) => ({ ...it, rot: (it.rot || 0) * ty.rot, text: words[i], dur: durs[i], t: entry.words[i].t, act: acts[i], box: { x: it.x, y: it.y, w: it.w, h: it.h } })) };
    // every word's move is known up front, so it can start early and land right on time
    this.moves(entry, hypeOf(this.energy, entry), plan);
    const ex = LOOKS[this.lookName]?.exits;
    this.exitStyle = p.calm ? 'fade' : pick(plan.mode === 'perch' || plan.mode === 'pile' ? ['fall', 'hop'] : plan.mode === 'peek' ? ['back'] : ex && Math.random() < 0.8 ? ex : ['fly', 'shrink', 'letters', 'drift', 'fall']);
    this.said_ = { line: words, word: words[0] };
    this.setPattern();
    const main = this.hues()[this.game ? 1 : 0]; // the glow around the screen: always the app's main colour
    this.root.style.setProperty('--accent', css(lch(0.7, Math.min(0.2, main.C), main.h)));
    this.root.dataset.mode = plan.mode;
    this.tick(t, true);
  }
  /** Up to two words of a line act out what they mean (not the same one again and again), and your own words always get their bow. */
  acting(entry, durs) {
    const p = this.prefs;
    const out = entry.words.map((w) => (this.bow?.(w.text) ? { ...(actOf(w.text) || { act: 'glow' }), bit: 'star', n: 12, bow: true } : null));
    if (p.act === false || p.calm) return out;
    const now = performance.now();
    this.acted = (this.acted || []).filter((a) => now - a.at < 9000);
    const can = entry.words
      .map((w, i) => ({ i, a: out[i] ? null : actOf(w.text), v: durs[i] + w.text.length * 0.03 }))
      .filter((c) => c.a && !this.acted.some((x) => x.word === entry.words[c.i].text.toLowerCase() && !entry.chorus))
      .sort((a, b) => b.v - a.v)
      .slice(0, 2);
    for (const c of can) {
      out[c.i] = c.a;
      this.acted.push({ word: entry.words[c.i].text.toLowerCase(), at: now });
    }
    return out;
  }
  /** Each look has its own moves, and the last word of a line can come in big. */
  moves(entry, hype, plan) {
    const p = this.prefs;
    const its = this.line.items;
    const own = p.calm || plan.mode === 'perch' || plan.mode === 'peek' ? null : pick(LOOKS[this.lookName]?.moves || ['whip', 'zoom', 'glitch', 'type', 'flip']);
    const end = its[its.length - 1];
    if (!p.calm && plan.mode !== 'peek' && (end.dur > 0.45 || hype > 0.6)) end.big = true;
    let last = -9;
    for (const it of its) {
      const arab = joined.test(it.text);
      if (own && !(arab && own === 'type')) it.anim = it.big && !LOOKS[this.lookName]?.cell && !/^(write|print|flap|scan)$/.test(own) ? 'zoom' : own;
      if (it.hero) it.anim = own && !/^(type|print|write|flap|scan|assemble)$/.test(own) ? own : it.anim;
      if (arab && /^(letters|flap|assemble)$/.test(it.anim)) it.anim = 'pop';
      it.d = p.calm ? 0.3 : len(it);
      it.start = Math.max(last + 0.02, it.t - (p.calm ? 0.1 : (HIT[it.anim] || HIT.pop)(it.d)));
      last = it.start;
    }
  }
  tick(t, late = false) {
    const l = this.line;
    if (!l) return;
    let at = l.at;
    while (at + 1 < l.items.length && t >= l.items[at + 1].start) {
      at++;
      const it = l.items[at];
      if (it.solo && at) this.exit(l.items[at - 1], 'swap');
      if (it.solo && late && l.items[at + 1] && t >= l.items[at + 1].t) continue; // joined late: skip to the word being sung
      this.enter(it, late && t - it.t > 0.4);
      if (l.plan.mode === 'spray' && at >= 4) this.exit(l.items[at - 4], 'fade'); // a trail the eye can follow
    }
    if (at !== l.at) {
      l.items.forEach((it, i) => it.el && (it.el.classList.toggle('cur', i === at), it.el.classList.toggle('done', i < at)));
      l.at = at;
    }
  }
  enter(it, still) {
    const p = this.prefs;
    const el = document.createElement('div');
    const c = this.colours(it.box, it.big, it.act?.hue);
    const look = LOOKS[this.lookName];
    const arab = joined.test(it.text);
    el.className = 'st-w k-' + c.kind + (it.act && !p.calm ? ' a-' + it.act.act : '') + (it.act?.bow ? ' bow' : '') + (arab ? ' whole' : '') + (rtl(it.text) ? ' rtl' : '') + (look?.cell && !arab ? ' cells' : '');
    el.dataset.move = it.anim + (it.big ? '!' : '');
    el.style.cssText = `left:${it.box.x}px;top:${it.box.y}px;width:${Math.ceil(it.w) + 2}px;height:${it.h}px;font-size:${it.size.toFixed(1)}px;--lc:${c.lc};--hl:${c.hl};--tint:${c.tint};--edge:${c.edge};--fillc:${c.fill};--fillp:${c.fill2};--dur:${Math.max(0.18, Math.min(2.5, it.dur)).toFixed(2)}s;--cell:${look?.cell || 0}em;--ww:${Math.ceil(it.w) + 2}px;--rot:${(it.rot || 0).toFixed(1)}deg`;
    const r = document.createElement('div');
    r.className = 'st-r';
    const tx = document.createElement('div');
    tx.className = 'st-t';
    tx.dir = 'auto';
    // what acts out the word's meaning moves this one, so it never gets in the way of how the word arrives or leaves
    const act = document.createElement('div');
    act.className = 'st-a';
    act.appendChild(tx);
    r.appendChild(act);
    el.appendChild(r);
    tx.dataset.t = it.text; // (for looks that draw the word in layers)
    const letters = (/^(letters|type|flap|assemble)$/.test(it.anim) || look?.cell) && !p.calm && !arab;
    const cells = letters || (look?.cell && !arab);
    const chars = [...it.text].map((ch) => {
      if (!cells) return null;
      const s = document.createElement('span');
      s.textContent = ch;
      tx.appendChild(s);
      return s;
    });
    if (!cells) tx.textContent = it.text;
    this.decorate(act, tx, it);
    it.el = el;
    it.tx = tx;
    if (it.anim === 'drop' || it.anim === 'peek') {
      // remember which window this belongs to
      const near = this.windows.find((w) => (it.anim === 'drop' ? it.box.x + it.w > w.x && it.box.x < w.x + w.w && Math.abs(w.y - it.box.y - it.size * 0.98) < 6 : it.clip > 0 ? it.box.x >= w.x + w.w - 2 && it.box.x < w.x + w.w + 480 && it.box.y > w.y && it.box.y < w.y + w.h : it.box.x + it.w <= w.x + 2 && it.box.x > w.x - 480 && it.box.y > w.y && it.box.y < w.y + w.h));
      it.win = near?.id ?? null;
      it.near = near;
    }
    it.layer = this.layer.el;
    it.layer.appendChild(el);
    this.fitIn(it);
    if (still) return;
    if (it.act?.bit && !p.calm && p.sparks) {
      const wait = Math.max(0, (it.t - it.start) * 1000);
      setTimeout(() => !it.gone && this.beat.pat.emit(it.act.bit, it.box, Math.round((it.act.n || 7) * p.power)), wait);
    }
    const d = it.d * 1000;
    if (p.calm) return void tx.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: d, easing: EASE.out, fill: 'both' });
    if (it.big) setTimeout(() => !it.gone && this.stack(it), d * 0.45);
    const side = Math.random() < 0.5 ? -1 : 1;
    const arabRtl = rtl(it.text);
    // how far a word may blow up around its own middle before it touches the edge of the screen
    const cx = it.box.x + it.box.w / 2;
    const cy = it.box.y + it.box.h / 2;
    const room = Math.max(1.05, Math.min((Math.min(cx, this.w - cx) * 2) / (it.box.w * 1.12 + 6), (Math.min(cy, this.h - cy) * 2) / (it.box.h * 1.35 + 6)));
    // ...and how far it may start above, below or beside its place (in em)
    const o0 = outer({ ...it.box, rot: it.rot });
    const up = Math.max(0, (o0.y - 2) / it.size);
    const down = Math.max(0, (this.h - o0.y - o0.h - 2) / it.size);
    const free = (dir) => Math.max(0, (dir < 0 ? o0.x - 2 : this.w - o0.x - o0.w - 2) / it.size);
    const em = (v, max) => Math.min(v, max).toFixed(2) + 'em';
    const A = {
      step: () => tx.animate([{ opacity: 1, transform: `translateY(-${em(0.9, up)})` }, { opacity: 1, transform: `translateY(-${em(0.45, up)})` }, { opacity: 1, transform: `translateY(${em(0.12, down)})` }, { opacity: 1, transform: 'none' }], { duration: 210, easing: 'steps(4, jump-none)' }), // drops in like an old game
      flicker: () => el.animate([{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 0.15, offset: 0.24 }, { opacity: 0.95, offset: 0.4 }, { opacity: 0.35, offset: 0.52 }, { opacity: 1 }], { duration: 380, easing: 'steps(12)' }), // a tube switching on
      whip: () => {
        // slides in with motion blur, copies trailing behind
        tx.animate([{ opacity: 0, transform: `translateX(${side < 0 ? '-' : ''}${em(1.5, free(side))}) skewX(${side * -28 * Math.min(1, free(side))}deg)`, filter: 'blur(0.12em)' }, { opacity: 1, transform: `translateX(${side * -0.06}em) skewX(${side * 6}deg)`, filter: 'blur(0)', offset: 0.4 }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: d * 0.85, easing: EASE.out, fill: 'backwards' });
        for (const k of [1, 2]) this.copy(it, { x: it.box.x + side * k * it.size * 0.34, op: 0.34 / k, life: 0.5, vx: -side * it.size * 1.1 });
      },
      zoom: () => {
        tx.animate([{ opacity: 0, transform: `scale(${Math.min(3.4, room).toFixed(2)})`, filter: 'blur(0.16em)' }, { opacity: 1, transform: 'scale(0.92)', filter: 'blur(0)', offset: 0.45 }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: d * 0.8, easing: EASE.out, fill: 'backwards' });
        setTimeout(() => !it.gone && (this.burst(it, 6), it.big && this.shake()), d * 0.36);
      },
      glitch: () => {
        // jumps between slices for a few frames, colours split apart
        const near = Math.min(1, up * 3, down * 3, free(-1) * 1.5, free(1) * 1.5); // calmer right at an edge
        const j = () => `translate(${((Math.random() - 0.5) * 0.5 * near).toFixed(2)}em, ${((Math.random() - 0.5) * 0.16 * near).toFixed(2)}em) skewX(${((Math.random() - 0.5) * 30 * near).toFixed(0)}deg)`;
        const cutAt = () => ((c) => `inset(${c}% -20% ${Math.max(0, 62 - c)}% -20%)`)(Math.floor(Math.random() * 55));
        tx.animate([{ transform: j(), clipPath: cutAt() }, { transform: j(), clipPath: cutAt() }, { transform: j(), clipPath: cutAt() }, { transform: j(), clipPath: 'inset(-20%)' }, { transform: 'none', clipPath: 'inset(-20%)' }], { duration: 230, easing: 'steps(1, end)' });
        this.copy(it, { x: it.box.x - it.size * 0.07, op: 0.6, life: 0.32, color: '#00e5ff' });
        this.copy(it, { x: it.box.x + it.size * 0.07, op: 0.6, life: 0.32, color: '#ff2bd6' });
      },
      type: () => chars.forEach((s, i) => s?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 30, delay: (i * Math.min(300, it.dur * 700)) / chars.length, fill: 'backwards' })),
      flip: () => tx.animate([{ opacity: 0, transform: `perspective(6em) rotateX(${side * 95}deg)` }, { opacity: 1, offset: 0.25 }, { opacity: 1, transform: `perspective(6em) rotateX(${side * -14}deg)`, offset: 0.65 }, { opacity: 1, transform: 'none' }], { duration: d, easing: EASE.out, fill: 'backwards' }),
      pop: () => tx.animate([{ opacity: 0, transform: `scale(0.2) rotate(${(Math.random() - 0.5) * 30}deg)` }, { opacity: 1, offset: 0.3 }, { opacity: 1, transform: 'none' }], { duration: d, easing: EASE.back, fill: 'both' }),
      slam: () => {
        tx.animate([{ opacity: 0, transform: `scale(${Math.min(2.6, room).toFixed(2)})` }, { opacity: 1, transform: 'scale(0.95)', offset: 0.42 }, { opacity: 1, transform: 'none' }], { duration: d * 0.8, easing: EASE.out, fill: 'both' });
        setTimeout(() => !it.gone && this.burst(it, 5), d * 0.4);
      },
      rise: () => tx.animate([{ opacity: 0, transform: `translateY(${em(0.7, down)}) rotate(${down > 0.5 ? 4 : 0}deg)` }, { opacity: 1, transform: 'none' }], { duration: d, easing: EASE.out, fill: 'both' }),
      letters: () => chars.forEach((s, i) => s.animate([{ opacity: 0, transform: `translateY(${i % 2 ? 0.6 : -0.6}em) scale(0.5)` }, { opacity: 1, transform: 'none' }], { duration: d, delay: (i * Math.min(260, it.dur * 450)) / chars.length, easing: EASE.back, fill: 'both' })),
      drop: () => tx.animate([{ opacity: 0, transform: `translateY(-${em(2.4, up)})`, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' }, { opacity: 1, transform: 'translateY(0) scale(1.12, 0.8)', offset: 0.5, easing: 'ease-out' }, { transform: 'translateY(-0.22em) scale(0.97, 1.05)', offset: 0.75, easing: 'ease-in' }, { opacity: 1, transform: 'none' }], { duration: 300, fill: 'both' }),
      flap: () =>
        chars.forEach((s, i) => {
          // little boards turning over until the right letter comes up
          const right = s.textContent;
          const turns = 2 + (i % 3);
          s.style.minWidth = s.offsetWidth / it.size + 'em';
          for (let k = 0; k < turns; k++) setTimeout(() => (s.textContent = k === turns - 1 ? right : pick([...'ABEHKMNORSTUXZ047'])), k * 48 + i * 9);
          s.animate([{ transform: 'perspective(3em) rotateX(-88deg)' }, { transform: 'none' }], { duration: 48, iterations: turns, delay: i * 9, easing: 'ease-out' });
        }),
      print: () => tx.animate([{ clipPath: `inset(-20% ${arabRtl ? '-5%' : '100%'} -20% ${arabRtl ? '100%' : '-5%'})` }, { clipPath: 'inset(-20% -5%)' }], { duration: Math.min(300, Math.max(110, it.dur * 600)), easing: `steps(${Math.min(12, Math.max(3, it.text.length))}, end)`, fill: 'backwards' }),
      write: () => tx.animate([{ clipPath: `inset(-60% ${arabRtl ? '-30%' : '100%'} -60% ${arabRtl ? '100%' : '-30%'})` }, { clipPath: 'inset(-60% -30%)' }], { duration: Math.min(800, Math.max(200, it.dur * 850)), easing: 'cubic-bezier(0.3, 0.4, 0.5, 1)', fill: 'backwards' }),
      scan: () => tx.animate([{ clipPath: 'inset(-10% -5% -10% 100%)' }, { clipPath: 'inset(-10% -5%)' }], { duration: 230, easing: 'steps(9, end)', fill: 'backwards' }),
      stamp: () => {
        tx.animate([{ opacity: 0, transform: `scale(${Math.min(1.9, room).toFixed(2)}) rotate(${side * 7}deg)` }, { opacity: 1, transform: 'scale(0.93)', offset: 0.45, easing: 'ease-out' }, { opacity: 1, transform: 'none' }], { duration: 230, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)', fill: 'backwards' });
        setTimeout(() => !it.gone && this.beat.pat.emit('dust', it.box, 5), 105);
      },
      spin: () => tx.animate([{ opacity: 0, transform: `perspective(7em) rotateY(${side * 200}deg) scale(0.6)` }, { opacity: 1, offset: 0.35 }, { opacity: 1, transform: `perspective(7em) rotateY(${side * -16}deg)`, offset: 0.7 }, { opacity: 1, transform: 'none' }], { duration: d * 1.25, easing: EASE.out, fill: 'backwards' }),
      swing: () => {
        tx.style.transformOrigin = '50% -30%';
        tx.animate([{ opacity: 0, transform: `rotate(${side * 34}deg)` }, { opacity: 1, transform: `rotate(${side * -4}deg)`, offset: 0.16 }, { transform: `rotate(${side * -13}deg)`, offset: 0.32 }, { transform: `rotate(${side * 8}deg)`, offset: 0.55 }, { transform: `rotate(${side * -4}deg)`, offset: 0.78 }, { transform: 'none' }], { duration: 760, easing: 'ease-in-out', fill: 'backwards' });
      },
      assemble: () =>
        chars.forEach((s, i) => {
          const a = Math.random() * 6.28;
          const far = 0.9 + Math.random() * 1.1;
          s.animate([{ opacity: 0, transform: `translate(${(Math.cos(a) * Math.min(far, free(Math.cos(a)) + 0.3)).toFixed(2)}em, ${(Math.sin(a) * Math.min(far, Math.sin(a) < 0 ? up : down)).toFixed(2)}em) rotate(${((Math.random() - 0.5) * 200).toFixed(0)}deg) scale(0.7)` }, { opacity: 1, offset: 0.4 }, { opacity: 1, transform: 'none' }], { duration: d * 1.1, delay: (i * Math.min(140, it.dur * 250)) / chars.length, easing: EASE.out, fill: 'backwards' });
        }),
      haunt: () => tx.animate([{ opacity: 0, filter: 'blur(0.22em)', transform: `translateY(${em(0.3, down)}) scale(1.12, 1.3) skewX(${side * 9}deg)` }, { opacity: 0.8, filter: 'blur(0.05em)', transform: 'scale(1.04, 0.95)', offset: 0.45 }, { opacity: 1, filter: 'blur(0)', transform: 'none' }], { duration: d * 1.1, easing: 'ease-out', fill: 'backwards' }),
      bounce: () => tx.animate([{ opacity: 0, transform: `translateY(-${em(1.1, up)}) scale(0.9, 1.1)`, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' }, { opacity: 1, transform: 'scale(1.2, 0.72)', offset: 0.27, easing: 'cubic-bezier(0.1, 0.6, 0.4, 1)' }, { transform: `translateY(-${em(0.34, up)}) scale(0.93, 1.1)`, offset: 0.52, easing: 'cubic-bezier(0.6, 0, 0.9, 0.5)' }, { transform: 'scale(1.1, 0.88)', offset: 0.76, easing: 'ease-out' }, { opacity: 1, transform: 'none' }], { duration: 500, fill: 'backwards' }),
      stretch: () => tx.animate([{ opacity: 0, transform: `scale(${Math.min(2, room).toFixed(2)}, 0.15)` }, { opacity: 1, transform: 'scale(0.78, 1.28)', offset: 0.36 }, { opacity: 1, transform: 'scale(1.09, 0.91)', offset: 0.64 }, { opacity: 1, transform: 'none' }], { duration: d * 1.2, easing: 'ease-out', fill: 'backwards' }),
      focus: () => tx.animate([{ opacity: 0, filter: 'blur(0.32em)', transform: `scale(${Math.min(1.3, room).toFixed(2)})` }, { opacity: 1, filter: 'blur(0)', transform: 'none' }], { duration: d, easing: EASE.out, fill: 'backwards' }),
      spray: () => {
        tx.animate([{ opacity: 0, filter: 'blur(0.18em)', transform: 'scale(0.92)' }, { opacity: 1, filter: 'blur(0)', transform: 'none' }], { duration: d, easing: EASE.out, fill: 'backwards' });
        this.beat.pat.emit('dust', it.box, 6);
      },
      peek: () => {
        const w = it.near;
        const from = w ? (it.clip > 0 ? it.box.x - (w.x + w.w) : w.x - it.box.x - it.w) : 0;
        // only visible outside the window: it looks like it comes from behind it
        el.style.clipPath = it.clip > 0 ? `inset(-60% -60% -60% ${-Math.max(0, from).toFixed(0)}px)` : `inset(-60% ${-Math.max(0, from).toFixed(0)}px -60% -60%)`;
        tx.animate([{ transform: `translateX(${-it.clip * (it.w + from + 8)}px)` }, { transform: 'none' }], { duration: 320, easing: EASE.out, fill: 'both' });
      },
    };
    (A[it.anim] || A.pop)();
  }
  /** One short knock of the whole show on a big word. */
  shake() {
    const now = performance.now();
    if (now - (this.shook || 0) < 700 || this.prefs.power < 0.8) return;
    this.shook = now;
    const k = 4 * this.prefs.power;
    for (const it of this.live()) it.el.querySelector('.st-r').animate([{ transform: 'none' }, { transform: `translate(${-k}px, ${k * 0.6}px)` }, { transform: `translate(${k * 0.7}px, ${-k * 0.5}px)` }, { transform: `translate(${-k * 0.3}px, ${k * 0.2}px)` }, { transform: 'none' }], { duration: 200 });
  }
  area() {
    return safeArea(this.w, this.h, this.scene?.inset);
  }
  /** Last check with the real, drawn word: a wider font than expected may never push it off the screen. */
  fitIn(it) {
    const real = it.tx.offsetWidth;
    const b = it.box;
    if (real > b.w + 2) {
      const k = Math.max(0.5, b.w / real);
      it.size *= k;
      it.el.style.fontSize = it.size.toFixed(1) + 'px';
    }
    if (it.anim === 'drop' || it.anim === 'peek') return; // placed against a window, already checked
    const a = this.area();
    const o = outer({ ...b, rot: it.rot });
    const dx = Math.max(a.l - o.x, Math.min(0, a.r - o.x - o.w));
    const dy = Math.max(a.t - o.y, Math.min(0, a.b - o.y - o.h));
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) this.move(it, dx, dy);
  }
  /** The extra parts of a look: a cursor, a selection box, a highlighter swipe, a speech bubble… */
  decorate(r, tx, it) {
    const kind = LOOKS[this.lookName]?.deco;
    if (it.act?.bow) {
      // one of your words: a little crown of light over it
      const b = document.createElement('i');
      b.className = 'st-bow';
      b.innerHTML = '<svg viewBox="0 0 40 24"><path d="M4 21 L1 5 L12 12 L20 1 L28 12 L39 5 L36 21 Z"/></svg>';
      r.appendChild(b);
    }
    if (!kind || kind === 'hard' || kind === 'tube' || kind === 'sticker') return;
    const d = document.createElement('i');
    d.className = 'st-d d-' + kind;
    if (kind === 'select') {
      d.innerHTML = '<b></b><b></b><b></b><b></b>';
      const tag = document.createElement('em');
      tag.textContent = `${Math.round(it.w)} × ${Math.round(it.h)}`;
      if (it.size > 44) d.appendChild(tag);
    }
    if (kind === 'quest') d.innerHTML = '<b></b>';
    if (kind === 'stroke') d.innerHTML = '<svg viewBox="0 0 100 12" preserveAspectRatio="none"><path d="M1 8 C 18 2, 34 11, 52 6 S 84 3, 99 7" pathLength="1"/></svg>';
    if (kind === 'ellipse') d.innerHTML = '<svg viewBox="0 0 100 40" preserveAspectRatio="none"><path pathLength="1" d="M12 26 C -4 6, 40 0, 62 3 S 108 16, 90 29 S 28 42, 9 28 S 20 5, 58 5"/></svg>';
    if (kind === 'swash') d.innerHTML = '<svg viewBox="0 0 100 20" preserveAspectRatio="none"><path pathLength="1" d="M2 9 C 22 16, 46 3, 66 7 S 100 13, 97 5 S 74 12, 62 17"/></svg>';
    if (kind === 'stars') {
      // a constellation of its own for every word
      const R = (i) => (hash(it.text + i) % 100) / 100;
      const n = Math.max(3, Math.min(7, [...it.text].length));
      const pts = Array.from({ length: n }, (_, i) => [((i + 0.2 + R(i) * 0.6) / n) * 100, i % 2 ? 88 + R(i + 9) * 24 : -12 - R(i + 9) * 22]);
      d.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none"><polyline pathLength="1" points="${pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}"/></svg>` + pts.map(([x, y], i) => `<b style="left:${x.toFixed(1)}%;top:${y.toFixed(1)}%;--k:${i}"></b>`).join('');
    }
    if (kind === 'spray') d.innerHTML = [0.18, 0.47, 0.79].map((x, i) => `<b style="left:${(x * 100 + (hash(it.text + i) % 12) - 6).toFixed(0)}%;--len:${(0.3 + (hash(it.text + 'l' + i) % 50) / 100).toFixed(2)}em;--k:${i}"></b>`).join('');
    if (kind === 'eyes' || kind === 'ears') {
      d.innerHTML = '<b></b><b></b>';
      if (kind === 'eyes' && !(it.size > 60 && (it.big || it.hero || this.turn % 3 === 0))) return; // (they only turn up now and then)
    }
    if (kind === 'osd') {
      if (!(it.i === 0 && it.size > 40)) return;
      d.textContent = this.inChorus ? 'REC ●' : 'PLAY ▶';
    }
    if (kind === 'gothic') d.innerHTML = '<b></b><b></b>';
    const into = WITH.test(kind) ? tx : r;
    into.insertBefore(d, into.firstChild);
  }
  exit(it, how) {
    if (!it.el || it.gone) return;
    if (this.held === it) return void (it.after = how); // you're holding it
    it.gone = true;
    if (it.dragged && how === 'back') how = 'fade';
    if (how === 'swap') this.copy(it, { op: 0.3, life: 1.5, grow: 0.45, line: Math.random() < 0.5 });
    else if (how !== 'back') this.shatter(it, this.pattern && this.prefs.patterns !== 'off' ? 0.32 : 0.55); // (fewer loose letters where a pattern is moving too)
    if (this.touching) queueMicrotask(() => this.touch());
    // leave in a direction where there's still screen
    const m = it.size * 1.8;
    const q = it.box;
    if ((how === 'fall' && q.y + q.h + m > this.h) || (how === 'fly' && q.y < m) || (how === 'drift' && (q.x < m || q.x + q.w + m > this.w))) how = 'shrink';
    this.recent.push({ ...it.box, until: performance.now() + 2600 });
    const { el, tx } = it;
    const k = Math.random();
    const p = this.prefs;
    if (!p.calm && (how === 'dust' || how === 'boom')) this.beat.pat.emit(how === 'boom' ? 'spark' : 'dust', it.box, how === 'boom' ? 5 : 9);
    const letters = how === 'scatter' ? [...tx.children].filter((c) => c.tagName === 'SPAN') : [];
    if (how === 'scatter' && !letters.length) how = 'fall';
    // (a word that grows on its way out stays on the screen)
    const grow = Math.max(1.05, Math.min(2.4, (Math.min(q.x + q.w / 2, this.w - q.x - q.w / 2) * 2) / (q.w + 6), (Math.min(q.y + q.h / 2, this.h - q.y - q.h / 2) * 2) / (q.h + 6)));
    const X = {
      swap: [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `scale(${k < 0.5 ? 1.5 : 0.5})` }],
      fade: [{ opacity: 1 }, { opacity: 0 }],
      fly: [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateY(-1.6em) rotate(${((k - 0.5) * 24).toFixed(0)}deg)` }],
      drift: [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${k < 0.5 ? -1.4 : 1.4}em) skewX(${k < 0.5 ? 14 : -14}deg)` }],
      shrink: [{ opacity: 1, transform: 'none' }, { opacity: 1, transform: 'scale(1.12)', offset: 0.3 }, { opacity: 0, transform: 'scale(0)' }],
      fall: [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateY(2.6em) rotate(${((k - 0.5) * 70).toFixed(0)}deg)` }],
      hop: [{ opacity: 1, transform: 'none' }, { opacity: 1, transform: 'translateY(-0.5em)', offset: 0.35 }, { opacity: 0, transform: 'translateY(1.6em)' }],
      back: [{ transform: 'none' }, { transform: `translateX(${-(it.clip || 1) * (it.w + 500)}px)` }],
      letters: [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(1.3) translateY(-0.3em)' }],
      boom: [{ opacity: 1, transform: 'none' }, { opacity: 1, transform: 'scale(0.86)', offset: 0.3 }, { opacity: 0, transform: `scale(${Math.min(1.7, grow).toFixed(2)}) rotate(${((k - 0.5) * 16).toFixed(0)}deg)` }],
      sweep: [{ clipPath: 'inset(-30% -20%)' }, { clipPath: rtl(it.text) ? 'inset(-30% 110% -30% -20%)' : 'inset(-30% -20% -30% 110%)' }],
      dust: [{ opacity: 1, filter: 'blur(0)', transform: 'none' }, { opacity: 0, filter: 'blur(0.14em)', transform: `translateY(-0.25em) scale(1.06)` }],
      melt: [{ opacity: 1, transform: 'none', transformOrigin: '50% 0%' }, { opacity: 1, transform: `scale(0.97, 1.25) skewX(${((k - 0.5) * 8).toFixed(1)}deg)`, transformOrigin: '50% 0%', offset: 0.45 }, { opacity: 0, transform: `translateY(0.5em) scale(0.86, 1.7) skewX(${((k - 0.5) * 16).toFixed(1)}deg)`, transformOrigin: '50% 0%' }],
      zoomby: [{ opacity: 1, transform: 'none', filter: 'blur(0)' }, { opacity: 0, transform: `scale(${grow.toFixed(2)})`, filter: 'blur(0.05em)' }],
      static: [{ opacity: 1, transform: 'none', clipPath: 'inset(-10%)' }, { opacity: 0.8, transform: 'translateX(0.2em)', clipPath: 'inset(10% -20% 48% -20%)', offset: 0.3 }, { opacity: 0.9, transform: 'translateX(-0.3em)', clipPath: 'inset(52% -20% 14% -20%)', offset: 0.55 }, { opacity: 0.4, transform: 'translateX(0.1em)', clipPath: 'inset(44% -20% 50% -20%)', offset: 0.8 }, { opacity: 0, clipPath: 'inset(50% -20% 50% -20%)' }],
      scatter: [{ opacity: 1 }, { opacity: 0 }],
    };
    for (const s of letters) s.animate([{ transform: 'none' }, { transform: `translate(${((Math.random() - 0.5) * 2.4).toFixed(2)}em, ${(0.3 + Math.random() * 1.6).toFixed(2)}em) rotate(${((Math.random() - 0.5) * 260).toFixed(0)}deg)` }], { duration: 560, easing: 'cubic-bezier(0.4, 0, 0.9, 0.7)', fill: 'forwards' });
    const ms = how === 'swap' ? 190 : 420 + k * 180;
    const a = tx.animate(X[how] || X.fade, { duration: ms, delay: how === 'swap' ? 0 : it.i * 22, easing: how === 'static' ? 'steps(1, end)' : how === 'fall' || how === 'back' ? EASE.in : 'ease-in', fill: 'both' });
    this.leaving.add(el);
    a.onfinish = a.oncancel = () => (el.remove(), this.leaving.delete(el));
  }
  exitLine() {
    const l = this.line;
    this.older?.items.forEach((it) => this.exit(it, 'fade'));
    this.older = null;
    if (!l) return;
    for (const it of l.items) this.exit(it, this.exitStyle);
    this.line = null;
    this.setPattern();
  }
  clear() {
    this.line = this.older = null;
    this.beat.pat.bits.length = 0;
    this.root.querySelectorAll('.st-w, .st-bit, .st-ring').forEach((e) => e.remove());
    this.leaving.clear();
    this.bits = 0;
    this.ghosts.forEach((g) => g.el.remove());
    this.ghosts = [];
    this.held = null;
    this.touch();
  }

  destroy() {
    this.clear();
    this.beat.destroy();
    cancelAnimationFrame(this.raf);
    this.root.removeEventListener('pointerdown', this.onDown);
  }

  // ---------- extras ----------
  burst(it, n) {
    if (!this.prefs.sparks || this.bits > 40) return;
    const b = it.box;
    for (let i = 0; i < n * this.prefs.power; i++) {
      const s = document.createElement('i');
      s.className = 'st-bit';
      const a = Math.random() * Math.PI * 2;
      const r = it.size * (0.7 + Math.random() * 0.9);
      s.style.cssText = `left:${b.x + b.w * (0.5 + Math.cos(a) * 0.5)}px;top:${b.y + b.h * (0.5 + Math.sin(a) * 0.4)}px;background:${it.el?.style.getPropertyValue('--hl') || '#fff'}`;
      this.root.appendChild(s);
      this.bits++;
      s.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: `translate(${Math.cos(a) * r}px, ${Math.sin(a) * r}px) scale(0)` }], { duration: 500 + Math.random() * 300, easing: EASE.out }).onfinish = () => (s.remove(), this.bits--);
    }
  }
  /** Listening data: energy, beats, held notes, big moments. */
  feel(f) {
    this.beat.level(f);
    this.energy += (f.e - this.energy) * 0.03;
    // after half a minute we know how lively this song is: remembered for the next time it plays
    if (this.song.id && f.e > 0.02) {
      this.sum = (this.sum || 0) + f.e;
      if (++this.heardFor === 800 || this.heardFor === 3000) {
        const all = kept('tm.feel', {});
        delete all[this.song.id];
        all[this.song.id] = +(this.sum / this.heardFor).toFixed(2);
        keep('tm.feel', Object.fromEntries(Object.entries(all).slice(-400)));
      }
    }
    const l = this.line;
    const it = l && l.items[l.at];
    if (it?.el && !it.gone) {
      // a held note keeps growing until it's let go
      it.hold = f.s && f.v > 0.3 ? Math.min(1, (it.hold || 0) + 0.05) : (it.hold || 0) * 0.85;
      it.el.style.setProperty('--hold', it.hold.toFixed(2));
      // "loooove": the held vowel streams off the word as ghosts, up and to the right
      const now = performance.now();
      const v = it.hold > 0.22 && now - (it.echoed || 0) > 95 ? (joined.test(it.text) ? -2 : heldVowel(it.text)) : -1;
      if (v !== -1) {
        it.echoed = now;
        const sz = it.size;
        if (v === -2) this.copy(it, { op: 0.26, life: 1.2, vx: sz * 0.7, vy: -sz * 0.5, grow: 0.25 });
        else {
          const cs = [...it.text];
          this.ghost(cs[v], { x: it.box.x + this.width(cs.slice(0, v).join('')) * sz, y: it.box.y, rot: it.rot || 0, size: sz, color: this.ink(it, Math.random() < 0.4), op: 0.55, life: 1.5, vx: sz * (1.3 + it.hold * 1.3), vy: -sz * (0.5 + Math.random() * 0.6), vr: 10, grow: 0.3 });
        }
      }
    }
    if (f.lift && this.prefs.rings) {
      const r = document.createElement('i');
      r.className = 'st-ring';
      r.style.left = (this.last?.x ?? this.w / 2) + 'px';
      r.style.top = (this.last?.y ?? this.h / 2) + 'px';
      this.root.appendChild(r);
      r.animate([{ opacity: 0.9, transform: 'translate(-50%,-50%) scale(0.05)' }, { opacity: 0, transform: 'translate(-50%,-50%) scale(1)' }], { duration: 1500, easing: EASE.out }).onfinish = () => r.remove();
    }
    if (f.b && !this.line && !this.beat.awake && this.prefs.sparks && this.bits < 10) this.note();
  }
  /** Instrumental parts: little notes float up from empty places. */
  note() {
    const scene = this.scene;
    const r = scene ? pick(freeRects(costMap(scene, { w: this.w, h: this.h, avoid: this.avoid, inset: scene.inset }), 0.2, { minW: 60, minH: 80, max: 6 })) : null;
    const box = r || { x: this.w * 0.1, y: this.h * 0.6, w: this.w * 0.8, h: this.h * 0.3 };
    const n = document.createElement('i');
    n.className = 'st-bit note';
    n.textContent = pick(['♪', '♫', '✦']);
    const x = box.x + Math.random() * (box.w - 30);
    const y = box.y + box.h * (0.5 + Math.random() * 0.4);
    const c = this.colours({ x, y: y - 40, w: 40, h: 40 });
    n.style.cssText = `left:${x}px;top:${y}px;color:${c.hl};font-size:${18 + Math.random() * 22}px`;
    this.root.appendChild(n);
    this.bits++;
    n.animate([{ opacity: 0, transform: 'translateY(0) scale(0.5)' }, { opacity: 0.9, offset: 0.2 }, { opacity: 0, transform: `translate(${(Math.random() - 0.5) * 90}px, -110px) rotate(${(Math.random() - 0.5) * 60}deg)` }], { duration: 2000, easing: 'ease-out' }).onfinish = () => (n.remove(), this.bits--);
  }
}
