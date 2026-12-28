// The beat show: what you see when a song has no words. Every drum has its own job, like a kit laid out over the screen:
//   kick -> a big shape stamps down, snare -> shards fly from another place, hi-hat -> a light steps around the edge,
//   notes -> a melody line drawn at the height of the note, the whole mix -> bars along the bottom.
// Shapes follow the look of the app you're in (looks.js) and its colours. It never flashes the whole screen.
// Like the lyrics, it stays out of your way: things are placed and sized to fit the empty parts of your screen, and a soft
// mask hides whatever would still run over text, buttons, the middle of a game or the pointer, as if it passed behind them.
import { lch, vivid } from './contrast.js';
import { Patterns, PIECES } from './patterns.js';

const TAU = Math.PI * 2;
const mix = (a, b, t) => a + (b - a) * t;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const rnd = (a = 1, b) => (b == null ? Math.random() * a : a + Math.random() * (b - a));
const outExpo = (t) => 1 - Math.pow(2, -9 * t);
const wobble = (n) => {
  const v = Math.sin(n * 12.9898) * 43758.5453;
  return v - Math.floor(v) - 0.5;
};

/** How each look draws the kit. */
const KIT = {
  terminal: { bars: 'cells', kick: 'brackets', shard: 'dash', orbit: 'ticks', grid: 1 },
  blueprint: { bars: 'nodes', kick: 'gizmo', shard: 'cross', orbit: 'line', grid: 1 },
  arcade: { bars: 'blocks', kick: 'pixels', shard: 'pixel', orbit: 'blocks', grid: 1 },
  editorial: { bars: 'hair', kick: 'disc', shard: 'stripe', orbit: 'ticks' },
  quest: { bars: 'blades', kick: 'rune', shard: 'blade', orbit: 'blades' },
  bubble: { bars: 'round', kick: 'bubbles', shard: 'ring', orbit: 'dots' },
  cinema: { bars: 'wave', kick: 'flat', shard: 'stripe', orbit: 'line' },
  neon: { bars: 'tube', kick: 'tubes', shard: 'dash', orbit: 'tube' },
  sticker: { bars: 'fat', kick: 'star', shard: 'confetti', orbit: 'dots' },
  marker: { bars: 'sketch', kick: 'scribble', shard: 'stroke', orbit: 'sketch' },
  comic: { bars: 'fat', kick: 'pow', shard: 'spark', orbit: 'dots' },
  cutout: { bars: 'blocks', kick: 'scraps', shard: 'confetti', orbit: 'blocks' },
  karaoke: { bars: 'round', kick: 'flat', shard: 'star', orbit: 'dots' },
  flap: { bars: 'cells', kick: 'scraps', shard: 'dash', orbit: 'ticks', grid: 1 },
  label: { bars: 'blocks', kick: 'brackets', shard: 'stripe', orbit: 'ticks', grid: 1 },
  vhs: { bars: 'hair', kick: 'brackets', shard: 'stripe', orbit: 'line', grid: 1 },
  chalk: { bars: 'sketch', kick: 'scribble', shard: 'stroke', orbit: 'sketch' },
  graffiti: { bars: 'fat', kick: 'splat', shard: 'drop', orbit: 'dots' },
  chrome: { bars: 'tube', kick: 'glint', shard: 'spark', orbit: 'line' },
  groovy: { bars: 'wave', kick: 'flower', shard: 'petal', orbit: 'dots' },
  gothic: { bars: 'blades', kick: 'rune', shard: 'flame', orbit: 'blades' },
  liquid: { bars: 'wave', kick: 'splat', shard: 'drop', orbit: 'line' },
  patch: { bars: 'round', kick: 'star', shard: 'star', orbit: 'dots' },
  stars: { bars: 'hair', kick: 'glint', shard: 'spark', orbit: 'ticks' },
  led: { bars: 'cells', kick: 'pixels', shard: 'pixel', orbit: 'dots' },
  kawaii: { bars: 'round', kick: 'heart', shard: 'heart', orbit: 'dots' },
  paper: { bars: 'hair', kick: 'scraps', shard: 'leaf', orbit: 'ticks' },
  script: { bars: 'wave', kick: 'flower', shard: 'petal', orbit: 'line' },
  spooky: { bars: 'blades', kick: 'splat', shard: 'drop', orbit: 'blades' },
};
/** What plays together. A new scene comes in on a kick, so changes land on the beat too. */
const SCENES = [
  { field: 1, melody: 1 },
  { orbit: 1, rise: 0.7 },
  { tunnel: 1, melody: 1 },
  { strings: 1, orbit: 0.8 },
  { field: 1, rise: 1, strings: 0.8 },
];
const BARS = 28;

export class BeatShow {
  /**
   * env: { size() -> {w,h}, hues() -> three {h,C}, dark() -> dark app?, look() -> look name, spots(n) -> [{x,y}] quiet places, busy() -> words showing? }
   */
  constructor(host, env, { opts = {} } = {}) {
    this.env = env;
    this.opts = { power: 1, calm: false, opacity: 1, ...opts };
    this.el = document.createElement('canvas');
    this.el.className = 'beatshow';
    host.insertBefore(this.el, host.firstChild);
    this.g = this.el.getContext('2d');
    this.amount = 0; // where it's fading to
    this.now = 0; // where it is
    this.v = new Float32Array(BARS);
    this.to = new Float32Array(BARS);
    this.cap = new Float32Array(BARS);
    this.shapes = [];
    this.shards = [];
    this.waves = [];
    this.ticks = [];
    this.notes = [];
    this.motes = [];
    this.pluck = Array.from({ length: 6 }, () => ({ a: 0, t: 0, y: 0.5 }));
    this.weight = { field: 0, orbit: 0, tunnel: 0, melody: 0, strings: 0, rise: 0 };
    this.scene = -1;
    this.kicks = 0;
    this.step = 0;
    this.thump = 0;
    this.hype = 0;
    this.energy = 0.4;
    this.spin = 0;
    this.last = 0;
    this.lite = 0; // 1 and 2: this computer can't keep up
    this.slow = 0;
    this.cols = null;
    this.spots = [];
    this.boxes = [];
    this.room = new Float32Array(BARS * 2).fill(1); // how tall the bars may get: low where there's something to read
    this.mask = null; // how much may be seen where: { cols, rows, a: Float32Array }
    this.inkAt = null; // when we last drew in each cell of the screen map
    this.quietUntil = 0;
    this.lowP = 0.35;
    this.highP = 0.65;
    this.veil = 1; // 0 while stepping aside
    this.alphaTop = 1;
    this.pat = new Patterns(this); // the moving pattern behind the words (patterns.js)
  }
  destroy() {
    this.el.remove();
  }
  /** Is there anything to draw? */
  get awake() {
    return this.playing || this.pat.awake;
  }
  /** Is the drum kit itself on? (the pattern behind the words can be on without it) */
  get playing() {
    return this.amount > 0 || this.now > 0.004;
  }
  set(amount) {
    if (amount === this.amount) return;
    if (amount && !this.amount && this.now < 0.05) this.newScene();
    this.amount = amount;
  }

  // ---------- what it hears ----------
  level(f) {
    if (f.lv) for (let i = 0; i < BARS; i++) this.to[i] = f.lv[i] / 99;
    this.energy += (f.e - this.energy) * 0.06;
    if (f.p) this.pitch = f.p;
    this.heard = performance.now();
    if (f.lift) this.drop();
  }
  hits(f) {
    if (!this.awake) return;
    this.heard = performance.now();
    for (const h of f.hits) {
      this.pat.hit(h.k, h.s);
      if (this.playing) this.hit(h.k, h.s, f.p);
      else if (h.k === 'k') this.thump = Math.max(this.thump, 0.5 + h.s * 0.4);
    }
  }
  hit(k, s, p) {
    const pow = this.opts.power * (0.55 + s * 0.45) * (1 + this.hype * 0.35);
    const { w, h } = this.size;
    const full = this.amount > 0.6;
    if (k === 'k') {
      this.kicks++;
      this.thump = Math.max(this.thump, 0.6 + s * 0.4);
      if (this.kicks >= 24 && performance.now() - this.sceneAt > 11000 && s > 0.5) this.newScene();
      const at = this.spots[0] || { x: w / 2, y: h / 2 };
      if (full && !this.opts.calm) this.shape(this.kit.kick, at.x, at.y, this.fit(at, Math.min(w, h) * 0.15 * pow, 1.32), 0);
      this.wave(at.x, at.y, s);
      if (this.weight.tunnel > 0.2) this.shape('frame', w / 2, h / 2, 1, 2, 1.1);
      this.strum(0, s);
      for (const m of this.motes) m.vy -= 40 * s;
    } else if (k === 's') {
      this.snares = (this.snares || 0) + 1;
      const at = this.spots[1 + (this.snares % 2)] || { x: w * (this.snares % 2 ? 0.86 : 0.14), y: h * 0.4 };
      if (!this.opts.calm) this.burst(at.x, at.y, full ? 8 + Math.round(7 * pow) : 5, Math.min(480 * pow, 160 + (at.r || 240) * 2.2), 1);
      if (full) this.shape('ring', at.x, at.y, this.fit(at, Math.min(w, h) * 0.07 * pow, 1.2), 1, 0.45);
      this.strum(3, s);
    } else if (k === 'h') {
      // the hi-hat walks: one step around the edge each time, so you can see the rhythm
      this.step = (this.step + 1) % 64;
      this.ticks.push({ i: this.step, age: 0, s });
      if (this.ticks.length > 40) this.ticks.shift();
    } else {
      if (p) this.pitch = p;
      this.note(s);
      this.strum(1 + Math.floor((this.pitch || 0.4) * 4), s * 0.7);
    }
  }
  /** A big moment: everything at once, and a few seconds of more. */
  drop() {
    if (!this.playing || !this.size) return;
    const { w, h } = this.size;
    this.hype = 1;
    this.newScene();
    if (this.amount < 0.6 || this.opts.calm) return;
    const at = this.spots[0] || { x: w / 2, y: h / 2 };
    const R = Math.min(w, h);
    [0.12, 0.18, 0.26].forEach((q, i) => this.shape(i === 1 ? this.kit.kick : 'ring', at.x, at.y, this.fit(at, R * q * this.opts.power, 1.1), i, 0.9 + i * 0.25));
    this.wave(at.x, at.y, 1.5);
    for (const s of [0.04, 0.96]) this.burst(w * s, h * 0.98, 18, 900, 2, s < 0.5 ? -1.25 : -1.9);
  }
  click(x, y) {
    if (!this.awake) return;
    this.wave(x, y, 1);
    const push = (o, k) => {
      const d = Math.hypot(o.x - x, o.y - y) || 1;
      if (d < 260) ((o.vx += ((o.x - x) / d) * (260 - d) * k), (o.vy += ((o.y - y) / d) * (260 - d) * k));
    };
    for (const m of this.motes) push(m, 3);
    for (const m of this.shards) push(m, 4);
  }
  /** The pointer plucks the strings and stirs what floats. */
  pointer(x, y, dx, dy) {
    this.ptr = { x, y, t: performance.now() };
    if (!this.awake || !this.size) return;
    const { w } = this.size;
    for (let i = 0; i < 6; i++) {
      const sx = this.stringX(i, w);
      if ((x - dx - sx) * (x - sx) < 0 && this.weight.strings > 0.1) this.strum(i, 0.9, y / this.size.h);
    }
    for (const m of this.motes) if (Math.hypot(m.x - x, m.y - y) < 110) ((m.vx += dx * 1.6), (m.vy += dy * 1.6));
  }

  // ---------- staying out of the way ----------
  /** The biggest this may be so it stays inside its quiet place (spread: how far beyond its radius it reaches). */
  fit(at, r, spread) {
    return at.r ? Math.max(16, Math.min(r, (at.r / spread) * 1.02)) : r * 0.4;
  }
  /** You switched apps or the picture changed: step aside for a moment, look again, come back. */
  hush() {
    this.quietUntil = performance.now() + 4000; // (at the latest; normally as soon as there's a clean look, see looked)
  }
  /** A new look at the screen came in. Was it free of our own drawing? Then we may come back. */
  looked(now) {
    if (now < this.quietUntil && (!this.inkAt || this.inkAt.every((t) => now - t > 700))) this.quietUntil = now;
  }
  /** Did we draw in this cell of the screen map lately? (then the map there shows us, not your app) */
  inked(i, now) {
    return !!this.inkAt && now - this.inkAt[i] < 700;
  }
  mark(x, y, r = 0) {
    const m = this.mask;
    if (!m) return;
    const cw = this.size.w / m.cols;
    const ch = this.size.h / m.rows;
    for (let j = Math.max(0, Math.floor((y - r) / ch)); j <= Math.min(m.rows - 1, Math.floor((y + r) / ch)); j++)
      for (let i = Math.max(0, Math.floor((x - r) / cw)); i <= Math.min(m.cols - 1, Math.floor((x + r) / cw)); i++) this.inkAt[j * m.cols + i] = this.last;
  }
  /** The same for the pattern, which is only drawn where the mask lets it through: the rest of the screen stays watched. */
  markSeen(x, y, r = 0) {
    const m = this.mask;
    if (!m) return;
    const cw = this.size.w / m.cols;
    const ch = this.size.h / m.rows;
    for (let j = Math.max(0, Math.floor((y - r) / ch)); j <= Math.min(m.rows - 1, Math.floor((y + r) / ch)); j++)
      for (let i = Math.max(0, Math.floor((x - r) / cw)); i <= Math.min(m.cols - 1, Math.floor((x + r) / cw)); i++) if (m.a[j * m.cols + i] > 0.05) this.inkAt[j * m.cols + i] = this.last;
  }
  markBox(x, y, w, h) {
    const m = this.mask;
    if (!m) return;
    const cw = this.size.w / m.cols;
    const ch = this.size.h / m.rows;
    for (let j = Math.max(0, Math.floor(y / ch)); j <= Math.min(m.rows - 1, Math.floor((y + h) / ch)); j++)
      for (let i = Math.max(0, Math.floor(x / cw)); i <= Math.min(m.cols - 1, Math.floor((x + w) / cw)); i++) if (m.a[j * m.cols + i] > 0.05) this.inkAt[j * m.cols + i] = this.last;
  }
  /** Where we drew lately, as a few rectangles: the app leaves these out when it reads your screen's colours. */
  drawn(now, most = 50) {
    const m = this.mask;
    if (!m || !this.size) return [];
    const cw = this.size.w / m.cols;
    const ch = this.size.h / m.rows;
    const out = [];
    let open = [];
    for (let y = 0; y < m.rows; y++) {
      const row = [];
      for (let x = 0; x < m.cols; x++) {
        if (now - this.inkAt[y * m.cols + x] >= 700) continue;
        const from = x;
        // (small gaps don't matter)
        while (x + 1 < m.cols && (now - this.inkAt[y * m.cols + x + 1] < 700 || (x + 2 < m.cols && now - this.inkAt[y * m.cols + x + 2] < 700))) x++;
        row.push([from, x + 1]);
      }
      // the same stretch as in the row above, more or less: one rectangle
      const next = [];
      for (const [a, b] of row) {
        const o = open.find((q) => Math.abs(q.a - a) <= 2 && Math.abs(q.b - b) <= 2);
        if (o) ((o.a = Math.min(o.a, a)), (o.b = Math.max(o.b, b)), (o.y2 = y + 1), next.push(o));
        else {
          const q = { a, b, y, y2: y + 1 };
          out.push(q);
          next.push(q);
        }
      }
      open = next;
    }
    return out.sort((p, q) => (q.b - q.a) * (q.y2 - q.y) - (p.b - p.a) * (p.y2 - p.y)).slice(0, most).map((q) => ({ x: q.a * cw, y: q.y * ch, w: (q.b - q.a) * cw, h: (q.y2 - q.y) * ch }));
  }
  /** How freely something may be drawn here (0 = there's text or a button). */
  openAt(x, y) {
    const m = this.mask;
    if (!m?.open) return 1;
    return m.open[clamp(Math.floor((y / this.size.h) * m.rows), 0, m.rows - 1) * m.cols + clamp(Math.floor((x / this.size.w) * m.cols), 0, m.cols - 1)];
  }
  markRing(x, y, r) {
    for (let i = 0, n = Math.max(10, Math.round(r / 6)); i < n; i++) this.mark(x + Math.cos((i / n) * TAU) * r, y + Math.sin((i / n) * TAU) * r, 5);
  }
  /** Fade out everything that runs over what you're using. */
  applyMask(dt, w, h) {
    const want = this.env.mask?.();
    if (!want) return;
    const n = want.a.length;
    let m = this.mask;
    if (!m || m.a.length !== n) {
      m = this.mask = { cols: want.cols, rows: want.rows, a: Float32Array.from(want.a), c: document.createElement('canvas') };
      m.c.width = want.cols;
      m.c.height = want.rows;
      m.g = m.c.getContext('2d');
      m.d = m.g.createImageData(want.cols, want.rows);
      this.inkAt = new Float64Array(n).fill(-1e9);
    }
    m.open = want.a;
    // under the words themselves everything else steps back, so they stay easy to read
    const calm = (this.calmer = this.calmer?.length === n ? this.calmer.fill(1) : new Float32Array(n).fill(1));
    for (const b of this.env.keep?.() || []) {
      const cw = w / m.cols;
      const ch = h / m.rows;
      // (softly, and rounder than the word's box: no dark rectangle behind it)
      const [mx, my, rx, ry] = [(b.x + b.w / 2) / cw, (b.y + b.h / 2) / ch, b.w / 2 / cw, b.h / 2 / ch];
      for (let y = Math.max(0, Math.floor(my - ry - 3)); y <= Math.min(m.rows - 1, my + ry + 3); y++)
        for (let x = Math.max(0, Math.floor(mx - rx - 3)); x <= Math.min(m.cols - 1, mx + rx + 3); x++) {
          const d = Math.hypot(Math.max(0, Math.abs(x + 0.5 - mx) - rx * 0.8), Math.max(0, Math.abs(y + 0.5 - my) - ry * 0.7));
          const i = y * m.cols + x;
          calm[i] = Math.min(calm[i], 0.3 + 0.7 * clamp(d / 3.2) ** 1.3);
        }
    }
    // closes quickly, opens slowly
    for (let i = 0; i < n; i++) {
      const to = want.a[i] * calm[i];
      const v = m.a[i] + (to - m.a[i]) * (1 - Math.exp(-dt * (to < m.a[i] ? 14 : 2.5)));
      m.a[i] = v;
      m.d.data[i * 4 + 3] = v * 255;
    }
    const g = this.g;
    g.globalCompositeOperation = 'destination-in';
    g.imageSmoothingQuality = 'low'; // (plain in-between values: soft enough, and quick)
    m.g.putImageData(m.d, 0, 0);
    g.drawImage(m.c, 0, 0, w, h);
    // and a clear ring around the pointer while you're using it
    const p = this.ptr;
    if (p) {
      const idle = (this.last - p.t) / 1000;
      const k = clamp(1 - (idle - 2.5) / 1.5);
      if (k > 0) {
        const q = g.createRadialGradient(p.x, p.y, 30, p.x, p.y, 170);
        q.addColorStop(0, `rgba(0,0,0,${0.95 * k})`);
        q.addColorStop(0.45, `rgba(0,0,0,${0.8 * k})`);
        q.addColorStop(1, 'rgba(0,0,0,0)');
        g.globalCompositeOperation = 'destination-out';
        g.fillStyle = q;
        g.fillRect(p.x - 170, p.y - 170, 340, 340);
      }
    }
    g.globalCompositeOperation = 'source-over';
  }

  // ---------- making things ----------
  newScene() {
    let n;
    do n = Math.floor(rnd(SCENES.length));
    while (n === this.scene);
    this.scene = n;
    this.onScene?.();
    this.sceneAt = performance.now();
    this.kicks = 0;
    this.spots = this.env.spots(3) || [];
    this.lane = this.env.lane?.() ?? null;
  }
  shape(type, x, y, r, c, life = 0.62) {
    if (this.shapes.length > 26) this.shapes.shift();
    this.shapes.push({ type, x, y, r, c, life, age: 0, rot: rnd(-0.5, 0.5), seed: Math.floor(rnd(1e4)) });
  }
  burst(x, y, n, v, c, dir) {
    const most = this.lite ? 60 : 170;
    for (let i = 0; i < n && this.shards.length < most; i++) {
      const a = dir == null ? (i / n) * TAU + rnd(-0.2, 0.2) : dir + rnd(-0.45, 0.45);
      const sp = v * rnd(0.45, 1.05);
      this.shards.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, rot: a, vr: rnd(-9, 9), s: rnd(6, 15), c: (c + (i % 3 === 0 ? 1 : 0)) % 3, age: 0, life: rnd(0.55, 1.05) * (dir == null ? 1 : 1.7), seed: rnd(100) });
    }
  }
  wave(x, y, s) {
    if (this.waves.length > 6) this.waves.shift();
    this.waves.push({ x, y, s, age: 0 });
  }
  strum(i, s, y = 0.5) {
    const p = this.pluck[i % 6];
    p.a = Math.min(1.3, Math.max(p.a, s));
    p.t = 0;
    p.y = clamp(y, 0.12, 0.88);
  }
  note(s) {
    if (this.notes.length > 26) this.notes.shift();
    // smooth, so the line sings instead of jumping
    const last = this.notes[this.notes.length - 1];
    const raw = this.pitch || 0.4;
    this.lowP += (Math.min(raw, this.lowP + 0.004) - this.lowP) * 0.5;
    this.highP += (Math.max(raw, this.highP - 0.004) - this.highP) * 0.5;
    const want = clamp((raw - this.lowP) / Math.max(0.16, this.highP - this.lowP));
    this.notes.push({ age: 0, p: last ? mix(last.p, want, 0.75) : want, s });
  }

  // ---------- drawing ----------
  get kit() {
    return KIT[this.env.look()] || KIT.sticker;
  }
  colours(dt) {
    const dark = this.env.dark();
    const roles = this.env.hues();
    const want = roles.map((q) => (dark ? vivid(q.h, [24, 24, 28], true, 6, q.C) : vivid(q.h, [250, 250, 252], false, 3.2, q.C)));
    want.push(dark ? lch(0.16, 0.05, roles[0].h) : [255, 255, 255]); // the outline that keeps it readable on anything
    if (!this.cols) this.cols = want.map((c) => [...c]);
    const k = 1 - Math.exp(-dt * 3);
    this.cols.forEach((c, i) => c.forEach((_, j) => (c[j] += (want[i][j] - c[j]) * k)));
    this.rgb = this.cols.map((c) => c.map((v) => v | 0).join(','));
  }
  ink(c, a) {
    return `rgba(${this.rgb[c]},${clamp(a).toFixed(3)})`;
  }
  /** A line with a thin outline in the opposite tone, so it reads on light and dark alike. */
  line(c, a, w, path) {
    const g = this.g;
    if (a < 0.01) return;
    g.beginPath();
    path(g);
    if (!this.lite) {
      g.lineWidth = w + 2.4;
      g.strokeStyle = this.ink(3, a * 0.5);
      g.stroke();
    }
    g.lineWidth = w;
    g.strokeStyle = this.ink(c, a);
    g.stroke();
  }
  tube(c, a, w, path) {
    const g = this.g;
    g.beginPath();
    path(g);
    for (const [k, q] of [[5, 0.12], [2.6, 0.22]]) ((g.lineWidth = w * k), (g.strokeStyle = this.ink(c, a * q)), g.stroke());
    this.line(c, a, w, path);
  }
  fill(c, a, path, style) {
    const g = this.g;
    if (a < 0.01) return;
    g.beginPath();
    path(g);
    g.fillStyle = style || this.ink(c, a);
    g.fill();
  }
  frame(t) {
    const dt = clamp((t - (this.last || t)) / 1000, 0, 0.05);
    this.last = t;
    // can't keep up? fewer pieces and a coarser picture
    if (dt > 0) this.slow = clamp(this.slow + (dt > (this.lite ? 0.037 : 0.024) ? dt : -dt * 0.5), 0, 2);
    if (this.slow > 1.4 && this.lite < 2) (this.lite++, (this.slow = 0), (this.size = null));
    const { w, h } = this.env.size();
    const res = Math.min(window.devicePixelRatio || 1, [1.5, 1, 0.66][this.lite]);
    if (!this.size || this.size.w !== w || this.size.h !== h || this.size.res !== res) {
      this.size = { w, h, res };
      this.el.width = Math.round(w * res);
      this.el.height = Math.round(h * res);
      this.spots = this.env.spots(3) || [];
      this.lane = this.env.lane?.() ?? null;
    }
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.el.width, this.el.height);
    const hushed = t < this.quietUntil;
    this.now += (this.amount - this.now) * (1 - Math.exp(-dt * 3.2));
    this.veil += ((hushed ? 0 : 1) - this.veil) * (1 - Math.exp(-dt * (hushed ? 11 : 3.2)));
    if (hushed && this.veil < 0.01) return void (this.g.setTransform(1, 0, 0, 1, 0, 0), this.waitOut(dt));
    if (this.wasHushed && !hushed) this.newScene();
    this.wasHushed = hushed;
    if (!this.awake) return void (this.now = 0);
    g.setTransform(res, 0, 0, res, 0, 0);
    g.lineCap = this.kit.grid ? 'butt' : 'round';
    g.lineJoin = this.kit.grid ? 'miter' : 'round';
    this.colours(dt);

    // music paused: everything sinks and rests
    const quiet = t - (this.heard || 0) > 450;
    this.thump *= Math.exp(-dt * 6.5);
    this.hype *= Math.exp(-dt * 0.35);
    this.spin += dt * (0.12 + this.energy * 0.35 + this.thump * 0.9);
    for (let i = 0; i < BARS; i++) {
      const to = quiet ? 0 : this.to[i];
      this.v[i] += (to - this.v[i]) * (1 - Math.exp(-dt * (to > this.v[i] ? 38 : 9)));
      this.cap[i] = Math.max(this.v[i], this.cap[i] - dt * 0.55);
    }
    const sc = SCENES[Math.max(0, this.scene)];
    const deep = this.amount > 0.6;
    for (const k in this.weight) this.weight[k] += ((deep ? sc[k] || 0 : k === 'field' ? 0.5 : 0) - this.weight[k]) * (1 - Math.exp(-dt * 2.6));
    this.alpha = this.now * this.veil * this.opts.opacity;
    this.alphaTop = this.veil * this.opts.opacity;
    this.boxes = [];
    g.globalAlpha = 1;
    this.pat.frame(g, dt, w, h, quiet);
    if (this.alpha < 0.003) {
      // only the pattern is on
      for (const l of [this.shapes, this.shards, this.waves, this.ticks, this.motes]) l.length = 0;
      this.applyMask(dt, w, h);
      return void this.pat.drawBits();
    }
    this.drawField(dt, w, h);
    this.drawStrings(dt, w, h);
    this.drawOrbit(w, h, t);
    this.drawMelody(dt, w, h);
    this.drawRise(dt, w, h, quiet);
    this.drawShapes(dt, w, h, t);
    this.drawShards(dt, h);
    this.drawTicks(dt, w, h);
    this.applyMask(dt, w, h);
    this.pat.drawBits();
    this.drawBars(w, h, t); // (they keep their distance themselves: see room)
  }
  /** Hidden for a moment: things keep ageing, nothing is drawn. */
  waitOut(dt) {
    this.wasHushed = true;
    for (const l of [this.shapes, this.shards, this.waves, this.ticks, this.motes, this.pat.bits]) l.length = 0;
    for (const n of this.notes) n.age += dt;
  }
  /** Dots that are only there while a wave runs through them: water over your screen. */
  drawField(dt, w, h) {
    for (const v of this.waves) v.age += dt;
    this.waves = this.waves.filter((v) => v.age < 1.7);
    const W = this.weight.field;
    if (W < 0.02 || !this.waves.length) return;
    const gap = this.lite ? 62 : 44;
    const sq = this.kit.grid;
    const g = this.g;
    const lots = [[], [], []]; // by strength, so it's three fills instead of hundreds
    for (let y = gap / 2; y < h; y += gap)
      for (let x = gap / 2; x < w; x += gap) {
        let a = 0;
        let ox = 0;
        let oy = 0;
        for (const v of this.waves) {
          const dx = x - v.x;
          const dy = y - v.y;
          const d = Math.hypot(dx, dy) || 1;
          const k = (d - v.age * 780) / 74;
          if (k > 2 || k < -2) continue;
          const q = Math.exp(-k * k * 1.6) * (1 - v.age / 1.7) * v.s * clamp(1.25 - d / (Math.min(w, h) * 0.75));
          a += q;
          ox += (dx / d) * q * 15;
          oy += (dy / d) * q * 15;
        }
        if (a > 0.07 && !(this.mask && this.maskAt(x, y) < 0.05)) lots[a > 0.5 ? 2 : a > 0.24 ? 1 : 0].push(x + ox, y + oy, 1.4 + Math.min(1, a) * 4);
      }
    lots.forEach((l, i) => {
      if (!l.length) return;
      for (const edge of this.lite ? [0] : [1.3, 0]) {
        g.beginPath();
        for (let n = 0; n < l.length; n += 3) {
          const r = l[n + 2] + edge;
          if (sq) g.rect(l[n] - r, l[n + 1] - r, r * 2, r * 2);
          else (g.moveTo(l[n] + r, l[n + 1]), g.arc(l[n], l[n + 1], r, 0, TAU));
        }
        g.fillStyle = edge ? this.ink(3, 0.35 * W * this.alpha * (i + 1) * 0.33) : this.ink(i === 2 ? 2 : 0, [0.3, 0.6, 0.95][i] * W * this.alpha);
        g.fill();
      }
    });
  }
  maskAt(x, y) {
    const m = this.mask;
    return m.a[clamp(Math.floor((y / this.size.h) * m.rows), 0, m.rows - 1) * m.cols + clamp(Math.floor((x / this.size.w) * m.cols), 0, m.cols - 1)];
  }
  /** The whole mix along the bottom: deep sounds in the middle, high ones out to the sides. */
  drawBars(w, h, t) {
    const kind = this.kit.bars;
    const A = this.alpha;
    const H = Math.min(120, h * 0.125) * this.opts.power * (1 + this.thump * 0.22 + this.hype * 0.25);
    const n = BARS * 2;
    const bw = w / n;
    if (t - (this.roomAt || 0) > 500) {
      this.roomAt = t;
      this.wantRoom = this.env.room?.(n, H) || null;
    }
    for (let i = 0; i < n; i++) this.room[i] += ((this.wantRoom ? this.wantRoom[i] : 1) - this.room[i]) * 0.06;
    const at = (i) => this.v[i < BARS ? BARS - 1 - i : i - BARS] ** 1.7 * this.room[i];
    const top = (i) => this.cap[i < BARS ? BARS - 1 - i : i - BARS] ** 1.7 * this.room[i];
    for (let i = 0; i < n; i += 7) {
      let m = 0;
      for (let k = i; k < Math.min(n, i + 7); k++) m = Math.max(m, top(k));
      this.boxes.push([i * bw, h - m * H - 14, bw * 7, m * H + 14]);
      for (let x = i + 0.5; x < Math.min(n, i + 7); x++) this.mark(x * bw, h - (m * H) / 2, (m * H) / 2);
    }
    // see-through at the top, solid at the edge of the screen
    const fade = (c, a) => {
      const q = this.g.createLinearGradient(0, h - H, 0, h);
      q.addColorStop(0, this.ink(c, a * 0.55));
      q.addColorStop(1, this.ink(c, a));
      return q;
    };
    if (kind === 'wave' || kind === 'tube' || kind === 'sketch' || kind === 'nodes') {
      const pts = [];
      const boil = Math.floor(t / 125); // hand-drawn lines are redrawn 8 times a second
      for (let i = 0; i < n; i++) pts.push([(i + 0.5) * bw, h - 5 - at(i) * H * 0.9 + (kind === 'sketch' ? wobble(i + boil * 7) * 7 : 0)]);
      const curve = (lift = 0) => (c) => {
        c.moveTo(-10, h + 6);
        let [px, py] = [-10, pts[0][1] - lift];
        c.lineTo(px, py);
        for (const [x, y] of pts) {
          if (kind === 'nodes') c.lineTo(x, y - lift);
          else c.quadraticCurveTo(px, py, (px + x) / 2, (py + y - lift) / 2);
          [px, py] = [x, y - lift];
        }
        c.lineTo(w + 10, py);
        c.lineTo(w + 10, h + 6);
      };
      if (kind === 'wave') {
        this.fill(1, A * 0.5, curve(13), fade(1, A * 0.5));
        this.fill(0, A * 0.8, curve(), fade(0, A * 0.8));
      } else if (kind === 'tube') this.tube(0, A * 0.95, 2.6, curve());
      else {
        this.fill(0, A * 0.14, curve());
        this.line(0, A * 0.95, kind === 'sketch' ? 4.5 : 1.8, curve());
      }
      if (kind === 'sketch') this.line(1, A * 0.6, 3, curve(11));
      if (kind === 'nodes') for (let i = 0; i < n; i += 2) (this.fill(3, A * 0.8, (c) => c.rect(pts[i][0] - 4, pts[i][1] - 4, 8, 8)), this.fill(2, A, (c) => c.rect(pts[i][0] - 2.6, pts[i][1] - 2.6, 5.2, 5.2)));
      return;
    }
    const path = (o) => (c) => {
      for (let i = 0; i < n; i++) {
        const x = i * bw;
        const v = at(i) * H;
        if (kind === 'cells' || kind === 'blocks') {
          const s = kind === 'cells' ? 7 : 13;
          const cells = Math.round(v / s);
          for (let k = 0; k < cells; k++) c.rect(x + bw * 0.14 - o, h - (k + 1) * s + 1.5 - o, bw * 0.72 + o * 2, s - 2.5 + o * 2);
        } else if (kind === 'blades') {
          // slim double-edged blades, every other one shorter
          const u = v * (i % 2 ? 0.72 : 1.15) + 5;
          const q = bw * 0.2 + o;
          c.moveTo(x + bw * 0.5 - q * 0.6, h + 4);
          c.lineTo(x + bw * 0.5 - q, h - u * 0.62);
          c.lineTo(x + bw * 0.5, h - u - o * 2.4);
          c.lineTo(x + bw * 0.5 + q, h - u * 0.62);
          c.lineTo(x + bw * 0.5 + q * 0.6, h + 4);
        } else if (kind === 'hair') {
          for (let k = 0; k < 3; k++) {
            const u = mix(v, at(Math.min(n - 1, i + 1)) * H, k / 3);
            c.rect(x + (k * bw) / 3 - o, h - u - 2 - o, 1.7 + o * 2, u + 4);
          }
        } else {
          const q = kind === 'fat' ? 0.8 : 0.56;
          const r = (bw * q) / 2 + o;
          c.roundRect(x + bw / 2 - r, h - v - r - 2, r * 2, v + r * 3, r);
        }
      }
    };
    if (!this.lite) this.fill(3, A * 0.4, path(kind === 'fat' ? 3 : 1.3), fade(3, A * (kind === 'fat' ? 0.8 : 0.42)));
    this.fill(0, A * 0.9, path(0), fade(0, A * 0.92));
    if (kind === 'blocks' || kind === 'cells' || kind === 'fat')
      this.fill(2, A * 0.95, (c) => {
        for (let i = 0; i < n; i++) if (top(i) > 0.06) c.rect(i * bw + bw * 0.16, kind === 'blocks' ? h - Math.round((top(i) * H) / 13 + 1) * 13 : h - top(i) * H - bw * 0.62 - 9, bw * 0.68, kind === 'blocks' ? 8 : 3.5);
      });
    if (kind === 'blades')
      this.fill(2, A * 0.9, (c) => {
        for (let i = 0; i < n; i += 2) {
          const x = (i + 0.5) * bw;
          const y = h - top(i) * H * 1.15 - 16;
          (c.moveTo(x, y - 5), c.lineTo(x + 3.4, y), c.lineTo(x, y + 5), c.lineTo(x - 3.4, y), c.closePath());
        }
      });
  }
  /** The mix again, bent into a circle in a quiet place, turning and jumping with the kick. */
  drawOrbit(w, h, t) {
    const W = this.weight.orbit * this.alpha;
    if (W < 0.02) return;
    // it stays for a while, so it only comes where there's really room for it
    const at = [this.spots[2], this.spots[0]].find((q) => q?.calm && q.r > 74);
    if (!at) return;
    const R = Math.min(Math.min(w, h) * 0.095 * Math.min(1.15, this.opts.power), at.r / 2.05) * (1 + this.thump * 0.16);
    const len = R * 0.95;
    this.boxes.push([at.x - R * 2, at.y - R * 2, R * 4, R * 4]);
    for (const k of [1, 1.4, 1.8]) this.markRing(at.x, at.y, R * k);
    const kind = this.kit.orbit;
    const n = 56;
    const val = (i) => this.v[i < 28 ? i : 55 - i] ** 1.7;
    const p = (i, r) => {
      const a = (i / n) * TAU + this.spin;
      return [at.x + Math.cos(a) * r, at.y + Math.sin(a) * r];
    };
    if (kind === 'line' || kind === 'tube' || kind === 'sketch') {
      const loop = (k) => (c) => {
        const boil = kind === 'sketch' ? Math.floor(t / 125) : 0;
        for (let i = 0; i <= n; i++) {
          const [x, y] = p(i, R + val(i % n) * len * k + (boil ? wobble((i % n) + boil * 3) * 9 : 0));
          i ? c.lineTo(x, y) : c.moveTo(x, y);
        }
        c.closePath();
      };
      (kind === 'tube' ? this.tube : this.line).call(this, 1, W, kind === 'sketch' ? 4 : 2.4, loop(0.8));
      this.line(2, W * 0.6, 1.6, loop(0.35));
      return;
    }
    if (kind === 'dots' || kind === 'blocks') {
      const s = (o) => (c) => {
        for (let i = 0; i < n; i++) {
          const m = 1 + Math.round(val(i) * 4);
          for (let k = 0; k < m; k++) {
            const [x, y] = p(i, R + k * R * 0.21);
            const q = (kind === 'dots' ? 2.3 + (k === m - 1 ? 1.6 : 0) : 3.6) + o;
            if (kind === 'blocks') c.rect(Math.round(x / 6) * 6 - q, Math.round(y / 6) * 6 - q, q * 2, q * 2);
            else (c.moveTo(x + q, y), c.arc(x, y, q, 0, TAU));
          }
        }
      };
      this.fill(3, W * 0.5, s(1.3));
      return this.fill(1, W, s(0));
    }
    this.line(1, W, kind === 'blades' ? 4 : 2.4, (c) => {
      for (let i = 0; i < n; i++) {
        const [a, b] = p(i, R);
        const [x, y] = p(i, R + 3 + val(i) * len);
        c.moveTo(a, b);
        c.lineTo(x, y);
      }
    });
    this.line(2, W * 0.7, 1.5, (c) => c.arc(at.x, at.y, R - 7, 0, TAU));
  }
  /** The tune as a line across the upper part of the screen: every note is a bead at its own height. */
  drawMelody(dt, w, h) {
    for (const n of this.notes) n.age += dt;
    this.notes = this.notes.filter((n) => n.age < 5);
    const W = this.weight.melody * this.alpha;
    if (W < 0.02 || this.notes.length < 2) return;
    const L = this.lane === undefined || (this.lane === null && !this.env.lane) ? { x: w * 0.02, y: h * 0.24, w: w * 0.92, h: h * 0.24 } : this.lane;
    if (!L) return; // no free strip for it on this screen
    const speed = (L.w * 0.96) / 5;
    const y0 = L.y + L.h / 2;
    const hh = L.h * 0.8;
    const pt = (n) => [L.x + L.w * 0.98 - n.age * speed, y0 - (n.p - 0.5) * hh];
    const l = this.notes;
    const sq = this.kit.grid;
    for (let i = 1; i < l.length; i++) {
      const [ax, ay] = pt(l[i - 1]);
      const [bx, by] = pt(l[i]);
      if (ax < -20) continue;
      const a = W * 0.75 * clamp(1 - l[i].age / 5) * clamp((5 - l[i].age) * 2);
      if (bx - ax > L.w * 0.34) continue; // a long rest: a new phrase
      this.line(1, a, 2.2, (c) => {
        c.moveTo(ax, ay);
        if (sq) (c.lineTo((ax + bx) / 2, ay), c.lineTo((ax + bx) / 2, by), c.lineTo(bx, by));
        else c.bezierCurveTo((ax + bx) / 2, ay, (ax + bx) / 2, by, bx, by);
      });
    }
    for (const n of l) {
      const [x, y] = pt(n);
      const a = W * clamp(1.15 - n.age / 5);
      const r = (3.5 + n.s * 4.5) * (1 + 1.5 * Math.exp(-n.age * 7));
      const p = (o) => (c) => (sq ? c.rect(x - r - o, y - r - o, (r + o) * 2, (r + o) * 2) : c.arc(x, y, r + o, 0, TAU));
      this.fill(3, a * 0.55, p(1.6));
      this.fill(n.age < 0.25 ? 2 : 1, a, p(0));
      this.mark(x, y, 16);
    }
    this.boxes.push([L.x, L.y, L.w, L.h]);
  }
  stringX(i, w) {
    return i < 3 ? 26 + i * 24 : w - 26 - (i - 3) * 24;
  }
  /** Three strings down each side. The music plucks them, and so does your pointer. */
  drawStrings(dt, w, h) {
    const W = this.weight.strings * this.alpha;
    this.pluck.forEach((p, i) => {
      p.t += dt;
      p.a *= Math.exp(-dt * 2.4);
      if (W < 0.02) return;
      const x = this.stringX(i, w);
      for (let y = 0; y < h; y += 20) this.mark(x, y, 8);
      const bend = Math.sin(p.t * (46 + i * 7)) * p.a * 21;
      this.line(i % 3, W * (0.32 + clamp(p.a) * 0.65), 1.7 + clamp(p.a) * 1.4, (c) => {
        c.moveTo(x, -4);
        if (this.kit.grid) (c.lineTo(x + bend, h * p.y), c.lineTo(x, h + 4));
        else (c.quadraticCurveTo(x + bend * 1.6, h * p.y, x, h + 4));
      });
    });
  }
  /** Small things rising from the bottom, more of them when the music is loud. */
  drawRise(dt, w, h, quiet) {
    const W = this.weight.rise;
    const most = (this.lite ? 14 : 34) * W * (0.4 + this.energy);
    if (!quiet && this.motes.length < most && rnd() < dt * 16) this.motes.push({ x: rnd(w), y: h + 12, vx: rnd(-14, 14), vy: rnd(-90, -40), s: rnd(3, 8.5), c: Math.floor(rnd(3)), age: 0, life: rnd(4, 8), rot: rnd(TAU), vr: rnd(-1.5, 1.5), seed: rnd(100) });
    for (const m of this.motes) {
      m.age += dt;
      m.x += (m.vx + Math.sin(m.age * 1.7 + m.seed) * 16) * dt;
      m.y += m.vy * dt;
      m.vx *= Math.exp(-dt * 1.2);
      m.vy += (-60 - m.vy) * dt * 1.4;
      m.rot += m.vr * dt;
      this.piece(m, this.alpha * clamp(m.age * 2) * clamp((m.life - m.age) * 0.8) * 0.85);
    }
    this.motes = this.motes.filter((m) => m.age < m.life && m.y > -30);
  }
  /** One small piece in the style of the look. */
  piece(o, a) {
    const k = this.kit.shard;
    const { x, y, s } = o;
    const c = Math.cos(o.rot);
    const d = Math.sin(o.rot);
    if (a < 0.02) return;
    this.mark(x, y, s);
    if (k === 'ring') return this.line(o.c, a, 2.2, (g) => g.arc(x, y, s * 0.8, 0, TAU));
    if (k === 'cross') return this.line(o.c, a, 1.8, (g) => (g.moveTo(x - s * 0.7, y), g.lineTo(x + s * 0.7, y), g.moveTo(x, y - s * 0.7), g.lineTo(x, y + s * 0.7)));
    if (k === 'dash' || k === 'stroke' || k === 'stripe') {
      const l = k === 'stripe' ? s * 2.3 : s * 1.2;
      return this.line(o.c, a, k === 'stroke' ? 4 : k === 'stripe' ? 3.4 : 2.4, (g) => (g.moveTo(x - c * l, y - d * l), g.lineTo(x + c * l, y + d * l)));
    }
    if (PIECES[k]) {
      const up = k === 'drop' || k === 'flame' || k === 'heart';
      this.g.save();
      this.g.translate(x, y);
      this.g.rotate(up ? 0 : o.rot);
      this.fill(3, a * 0.5, (g) => PIECES[k](g, s * 0.95 + 1.6));
      this.fill(o.c, a, (g) => PIECES[k](g, s * 0.95));
      this.g.restore();
      return;
    }
    const p = (o2) => (g) => {
      const q = s * 0.62 + o2;
      if (k === 'pixel') g.rect(Math.round(x / 5) * 5 - q, Math.round(y / 5) * 5 - q, q * 2, q * 2);
      else if (k === 'blade') (g.moveTo(x + c * q * 2.6, y + d * q * 2.6), g.lineTo(x - d * q * 0.62, y + c * q * 0.62), g.lineTo(x - c * q * 1.3, y - d * q * 1.3), g.lineTo(x + d * q * 0.62, y - c * q * 0.62), g.closePath());
      else {
        // confetti: little cards that turn over
        const f = q * (0.35 + 0.65 * Math.abs(Math.sin(o.age * 7 + (o.seed || 0))));
        (g.moveTo(x + c * q - d * f, y + d * q + c * f), g.lineTo(x - c * q - d * f, y - d * q + c * f), g.lineTo(x - c * q + d * f, y - d * q - c * f), g.lineTo(x + c * q + d * f, y + d * q - c * f), g.closePath());
      }
    };
    this.fill(3, a * 0.55, p(1.4));
    this.fill(o.c, a, p(0));
  }
  drawShards(dt, h) {
    const line = /dash|stroke|stripe|blade/.test(this.kit.shard);
    for (const o of this.shards) {
      o.age += dt;
      const drag = Math.exp(-dt * 2.6);
      o.vx *= drag;
      o.vy = o.vy * drag + 340 * dt;
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      if (line) o.rot = Math.atan2(o.vy, o.vx);
      else o.rot += o.vr * dt;
      this.piece(o, this.alpha * clamp((1 - o.age / o.life) * 2.2));
    }
    this.shards = this.shards.filter((o) => o.age < o.life && o.y < h + 40);
  }
  drawTicks(dt, w, h) {
    const around = 2 * (w + h);
    const sq = this.kit.grid;
    for (const k of this.ticks) {
      k.age += dt;
      const a = this.alpha * Math.exp(-k.age * 3.4) * (0.55 + k.s * 0.45);
      if (a < 0.02) continue;
      let d = ((k.i + 0.5) / 64) * around;
      let x;
      let y;
      let nx = 0;
      let ny = 0;
      if (d < w) ((x = d), (y = 0), (ny = 1));
      else if ((d -= w) < h) ((x = w), (y = d), (nx = -1));
      else if ((d -= h) < w) ((x = w - d), (y = h), (ny = -1));
      else ((x = 0), (y = h - (d - w)), (nx = 1));
      const l = 15 + 17 * k.s;
      const L = sq ? 9 : 12;
      this.line(2, a, sq ? 5 : 4, (c) => (c.moveTo(x + nx * L, y + ny * L), c.lineTo(x + nx * (L + l), y + ny * (L + l))));
    }
    this.ticks = this.ticks.filter((k) => k.age < 1.3);
  }
  drawShapes(dt, w, h, t) {
    for (const s of this.shapes) {
      s.age += dt;
      const q = clamp(s.age / s.life);
      const e = outExpo(q);
      const a = this.alpha * (1 - q) ** 1.25;
      const { x, y, c } = s;
      const r = s.r * (0.42 + 0.58 * e);
      const thick = 1 + 9 * (1 - q) ** 2;
      if (a < 0.01) continue;
      if (s.type !== 'frame') {
        if (s.r > 60) this.boxes.push([x - s.r, y - s.r, s.r * 2, s.r * 2]);
        for (const k of [0.4, 0.7, 1, 1.25]) this.markRing(x, y, r * k);
      }
      const poly = (n, rr, rot, inner = 1) => (g) => {
        for (let i = 0; i < n; i++) {
          const an = rot + (i / n) * TAU;
          const k = i % 2 ? rr * inner : rr;
          i ? g.lineTo(x + Math.cos(an) * k, y + Math.sin(an) * k) : g.moveTo(x + Math.cos(an) * k, y + Math.sin(an) * k);
        }
        g.closePath();
      };
      const circle = (rr) => (g) => (g.moveTo(x + rr, y), g.arc(x, y, rr, 0, TAU));
      switch (s.type) {
        case 'ring':
          this.line(c, a, thick * 0.6, this.kit.grid ? poly(4, r * 1.2, this.kit.kick === 'gizmo' ? 0 : Math.PI / 4) : circle(r));
          break;
        case 'frame': {
          // the screen's own outline, opening up to the edge (never through the middle)
          const o = 64 * (1 - e) + 5;
          this.line(c, this.alpha * this.weight.tunnel * (1 - q) * 0.85, 1.6 + (1 - q) * 3, (g) => g.roundRect(o, o, w - o * 2, h - o * 2, this.kit.grid ? 0 : 18));
          break;
        }
        case 'brackets': {
          const b = r * 0.95;
          const f = b * 0.42;
          this.line(c, a, 2 + thick * 0.8, (g) => {
            for (const d of [-1, 1]) (g.moveTo(x + d * (b - f), y - b), g.lineTo(x + d * b, y - b), g.lineTo(x + d * b, y + b), g.lineTo(x + d * (b - f), y + b));
          });
          this.fill(2, a, (g) => g.rect(x - r * 0.13, y - r * 0.3, r * 0.26, r * 0.6)); // the cursor
          break;
        }
        case 'gizmo':
          this.line(c, a, 1.5 + thick * 0.35, circle(r));
          this.line(2, a * 0.9, 1.6, (g) => {
            g.rect(x - r, y - r, r * 2, r * 2);
            (g.moveTo(x - r * 1.3, y), g.lineTo(x + r * 1.3, y), g.moveTo(x, y - r * 1.3), g.lineTo(x, y + r * 1.3));
          });
          this.fill(1, a, (g) => {
            for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) g.rect(x + i * r - 4.5, y + j * r - 4.5, 9, 9);
          });
          break;
        case 'pixels': {
          const u = 11;
          const n = 28;
          for (const [rr, col] of [[r, c], [r * 0.6, 2]])
            this.fill(col, a, (g) => {
              const z = u * (0.4 + 0.75 * (1 - q));
              for (let i = 0; i < n; i++) g.rect(Math.round((x + Math.cos((i / n) * TAU) * rr) / u) * u - z / 2, Math.round((y + Math.sin((i / n) * TAU) * rr) / u) * u - z / 2, z, z);
            });
          break;
        }
        case 'disc':
          // a solid dot that shrinks away inside a hairline ring
          this.fill(c, a * 0.85, circle(s.r * 0.62 * (1 - e * 0.75)));
          this.line(2, a, 1.6, circle(r));
          this.line(2, a, 1.6, (g) => (g.moveTo(x - s.r * 1.7 * e, y), g.lineTo(x + s.r * 1.7 * e, y)));
          break;
        case 'rune':
          this.line(c, a, thick * 0.55, circle(r));
          this.line(2, a * 0.95, 2.2, poly(4, r * 0.98, s.rot + e * 0.9));
          this.line(2, a * 0.95, 2.2, poly(4, r * 0.98, s.rot + 0.785 - e * 0.9));
          this.line(1, a, 3, (g) => {
            for (let i = 0; i < 12; i++) {
              const an = (i / 12) * TAU + s.rot * 0.5 + e * 0.4;
              (g.moveTo(x + Math.cos(an) * r * 1.1, y + Math.sin(an) * r * 1.1), g.lineTo(x + Math.cos(an) * r * (i % 3 ? 1.18 : 1.34), y + Math.sin(an) * r * (i % 3 ? 1.18 : 1.34)));
            }
          });
          break;
        case 'bubbles':
          for (let i = 0; i < 7; i++) {
            const an = (i / 7) * TAU + s.rot;
            const rr = r * (i % 2 ? 0.92 : 0.66);
            const z = s.r * (0.13 + 0.12 * Math.abs(wobble(s.seed + i))) * (1 + e * 0.5);
            const bx = x + Math.cos(an) * rr;
            const by = y + Math.sin(an) * rr - e * 26;
            this.fill(i % 3, a * 0.28, (g) => g.arc(bx, by, z, 0, TAU));
            this.line(i % 3, a, 2.6, (g) => g.arc(bx, by, z, 0, TAU));
          }
          this.line(c, a, thick * 0.5, circle(s.r * 0.4 * (0.6 + 0.5 * e)));
          break;
        case 'flat':
          this.line(c, a, s.r * 0.3 * (1 - e) + 2, circle(r));
          this.line(2, a, s.r * 0.12 * (1 - e) + 1.4, circle(r * 0.62));
          break;
        case 'tubes':
          this.tube(c, a, 3.4, circle(r));
          this.tube(2, a * 0.85, 2.6, circle(r * 0.68));
          break;
        case 'pow': {
          // a comic-book burst: uneven spikes
          const spikes = (k) => (g) => {
            for (let i = 0; i < 24; i++) {
              const an = (i / 24) * TAU + s.rot;
              const q = r * k * (i % 2 ? 0.62 : 0.95 + wobble(s.seed + i) * 0.5);
              i ? g.lineTo(x + Math.cos(an) * q * 1.15, y + Math.sin(an) * q) : g.moveTo(x + Math.cos(an) * q * 1.15, y + Math.sin(an) * q);
            }
            g.closePath();
          };
          this.fill(3, a, spikes(1.13));
          this.fill(c, a, spikes(1));
          this.fill(2, a, spikes(0.58));
          break;
        }
        case 'scraps':
          // squares of paper tossed on top of each other
          for (let i = 0; i < 4; i++) {
            const an = s.rot + i * 0.55 + e * 0.5 * (i % 2 ? -1 : 1);
            const k = r * (0.95 - i * 0.2);
            this.fill(i === 1 ? 3 : i % 3, a * 0.9, poly(4, k, an));
          }
          break;
        case 'splat':
          this.fill(c, a, (g) => {
            for (let i = 0; i <= 40; i++) {
              const an = (i / 40) * TAU + s.rot;
              const q = r * (0.62 + 0.26 * Math.sin(an * 5 + s.seed) * Math.sin(an * 3 + s.seed * 2));
              i ? g.lineTo(x + Math.cos(an) * q, y + Math.sin(an) * q) : g.moveTo(x + Math.cos(an) * q, y + Math.sin(an) * q);
            }
            for (let i = 0; i < 9; i++) {
              const an = (i / 9) * TAU + s.seed;
              const d = r * (0.95 + Math.abs(wobble(s.seed + i)) * 0.5);
              const q = r * (0.04 + Math.abs(wobble(s.seed + i * 3)) * 0.14);
              (g.moveTo(x + Math.cos(an) * d + q, y + Math.sin(an) * d), g.arc(x + Math.cos(an) * d, y + Math.sin(an) * d, q, 0, TAU));
            }
          });
          this.fill(2, a * 0.9, (g) => g.arc(x - r * 0.2, y - r * 0.22, r * 0.12, 0, TAU));
          break;
        case 'glint':
          // a four-pointed gleam
          for (const [k, rot, col] of [[1.25, 0, c], [0.6, Math.PI / 4, 2]])
            this.fill(col, a, (g) => {
              for (let i = 0; i < 8; i++) {
                const an = rot + (i / 8) * TAU;
                const q = r * k * (i % 2 ? 0.13 : 1);
                i ? g.lineTo(x + Math.cos(an) * q, y + Math.sin(an) * q) : g.moveTo(x + Math.cos(an) * q, y + Math.sin(an) * q);
              }
              g.closePath();
            });
          this.line(1, a * 0.8, 1.6, circle(r * 0.9));
          break;
        case 'flower':
          for (let i = 0; i < 7; i++) {
            const an = (i / 7) * TAU + s.rot + e * 0.5;
            this.fill(i % 2 ? 1 : c, a * 0.8, (g) => g.ellipse(x + Math.cos(an) * r * 0.55, y + Math.sin(an) * r * 0.55, r * 0.46, r * 0.24, an, 0, TAU));
          }
          this.fill(2, a, circle(r * 0.24 * (1 + this.thump * 0.3)));
          break;
        case 'heart':
          for (const [k, col] of [[1.1, 3], [0.95, c], [0.45, 2]]) {
            this.g.save();
            this.g.translate(x, y);
            this.g.rotate(s.rot * 0.4);
            this.fill(col, a, (g) => PIECES.heart(g, r * k * 0.8));
            this.g.restore();
          }
          break;
        case 'star':
          this.fill(3, a * 0.9, poly(20, r * 1.12, s.rot + e * 0.3, 0.7));
          this.fill(c, a, poly(20, r, s.rot + e * 0.3, 0.7));
          this.fill(3, a, circle(r * 0.46));
          this.fill(2, a, circle(r * 0.34 * (1 + this.thump * 0.3)));
          break;
        case 'scribble': {
          const boil = Math.floor(t / 125);
          const loop = (k, seed) => (g) => {
            for (let i = 0; i <= 44; i++) {
              const an = (i / 20) * TAU + s.rot;
              const rr = r * k * (0.86 + i * 0.005) + wobble(i + seed + boil) * 9;
              i ? g.lineTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr * 0.94) : g.moveTo(x + Math.cos(an) * rr, y + Math.sin(an) * rr * 0.94);
            }
          };
          this.line(c, a, 3 + thick * 0.5, loop(1, s.seed));
          this.line(2, a * 0.8, 3, loop(0.62, s.seed + 9));
          break;
        }
      }
    }
    this.shapes = this.shapes.filter((s) => s.age < s.life);
  }
}

/** Quiet places on a w x h area when nothing is known about what's behind: like a drum kit, spread out and off the middle. */
export function plainSpots(w, h) {
  const l = [
    { x: 0.5, y: 0.42 },
    { x: 0.16, y: 0.34 },
    { x: 0.84, y: 0.34 },
  ];
  const flip = Math.random() < 0.5;
  return l.map((p) => ({ x: w * (flip ? 1 - p.x : p.x) + rnd(-0.04, 0.04) * w, y: h * (p.y + rnd(-0.06, 0.1)), calm: true }));
}
