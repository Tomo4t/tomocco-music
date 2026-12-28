// Moving patterns behind the whole-screen lyrics (and in songs without words). Two families:
//   made of the words being sung (echo rings, wallpaper, tunnel, letter rain...), and made of shapes (ridges, stars, tiles...).
// They're drawn on the beat show's canvas (beatshow.js), so they share its colours, its mask (never over your text and buttons)
// and its manners: they step aside when you switch apps, sink when the music pauses and get simpler on a slow computer.
// The same canvas carries the little things that fly off words with a meaning (hearts, flames, snow: see wordacts.js).
const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a, b, t) => a + (b - a) * t;
const rnd = (a = 1, b) => (b == null ? Math.random() * a : a + Math.random() * (b - a));
const frac = (v) => v - Math.floor(v);
/** A fixed random number 0..1 for a number: the same cell always gets the same one. */
const FIRE = ['255,122,36', '255,196,72', '226,58,34']; // orange, yellow, red
const MOST = 45000; // pixels of new letters in one frame, about one big word
const chance = (n) => frac(Math.sin(n * 127.1 + 11.7) * 43758.5453);
const smooth = (t) => t * t * (3 - 2 * t);
/** Soft hills between -1 and 1. */
const hills = (x, y) => (Math.sin(x * 1.7 + y) + Math.sin(x * 2.9 - y * 1.3 + 2) * 0.6 + Math.sin(x * 0.6 + y * 0.7 + 5) * 0.9) / 2.5;

/** name: in the editor. words: made of the words. mood: how lively a song it suits, 0 calm .. 1 wild. */
export const PATTERNS = {
  // ---- made of the words ----
  echoes: {
    name: 'Echo rings', words: 1, mood: 0.6,
    draw(p, { w, h, W }) {
      const at = p.focus();
      if (!at) return;
      p.st.ring ??= [];
      const l = p.st.ring;
      if (p.beat('k') || p.t - (p.st.at || 0) > 1.1) ((p.st.at = p.t), l.push({ age: 0, text: at.text, x: at.x, y: at.y, size: at.size, c: l.length % 3 }), l.length > 9 && l.shift());
      for (const r of l) {
        r.age += p.dt;
        const q = r.age / 2.4;
        if (q >= 1) continue;
        const k = 1 + q * 5.2;
        p.text(r.text, r.x, r.y, r.size * k, Math.sin(q * 2 + r.c) * 0.06, W * (1 - q) ** 1.5 * 0.75, 'line', r.c);
      }
      p.st.ring = l.filter((r) => r.age < 2.4);
    },
  },
  wallpaper: {
    name: 'Wallpaper', words: 1, mood: 0.5,
    draw(p, { w, h, W }) {
      const line = p.line().toUpperCase();
      if (!line) return;
      const n = p.lite ? 6 : 8;
      const rh = h / n;
      const size = rh * 0.7;
      const tw = p.width(line, size) + size * 0.7;
      p.st.x = (p.st.x || 0) + p.dt * (26 + p.e * 70 + p.th * 160);
      for (let i = 0; i < n; i++) {
        const dir = i % 2 ? 1 : -1;
        const off = (((p.st.x * dir + i * 137) % tw) + tw) % tw;
        const lit = i === p.kicks % n;
        for (let x = off - tw; x < w; x += tw) p.text(line, x + tw / 2, (i + 0.5) * rh, size, 0, W * (lit ? 0.5 : 0.26), lit ? 'fill' : 'line', i % 3);
      }
    },
  },
  kaleido: {
    name: 'Kaleidoscope', words: 1, mood: 0.7,
    draw(p, { w, h, W }) {
      const word = p.word();
      if (!word) return;
      const R = Math.min(w, h);
      const fold = 8;
      for (let ring = 0; ring < 3; ring++) {
        const size = R * [0.07, 0.1, 0.14][ring];
        const r = R * [0.2, 0.36, 0.56][ring] * (1 + p.th * 0.1 + Math.sin(p.t * 0.7 + ring * 2) * 0.05);
        const turn = p.spin * (ring % 2 ? -0.7 : 1) * 0.8;
        for (let i = 0; i < fold; i++) {
          const a = turn + (i / fold) * TAU;
          p.text(word, w / 2 + Math.cos(a) * r * 1.35, h / 2 + Math.sin(a) * r, size, a + (i % 2 ? 0 : Math.PI), W * (0.6 - ring * 0.12), ring === 1 ? 'line' : 'fill', ring, i % 2);
        }
      }
    },
  },
  tunnel: {
    name: 'Word tunnel', words: 1, mood: 0.8,
    draw(p, { w, h, W }) {
      const ws = p.words();
      if (!ws.length) return;
      p.st.z = (p.st.z || 0) + p.dt * (0.22 + p.e * 0.35 + p.th * 0.6);
      const n = p.lite ? 6 : 9;
      for (let i = 0; i < n; i++) {
        const q = frac(i / n + p.st.z); // 0 far away .. 1 past your eyes
        const k = 0.1 + q ** 2.2 * 1.35;
        const a = W * Math.sin(Math.min(1, q * 1.05) * Math.PI) * 0.8;
        const id = Math.floor(i / n + p.st.z) * n + i;
        const text = ws[((id % ws.length) + ws.length) % ws.length];
        const size = h * 0.17 * k;
        const turn = Math.sin(p.t * 0.3 + q * 2.2) * 0.12;
        for (const [sx, sy, r] of [[0, -1, 0], [0, 1, 0], [-1, 0, -Math.PI / 2], [1, 0, Math.PI / 2]]) {
          const x = sx * w * 0.5 * k;
          const y = sy * h * 0.5 * k;
          p.text(text, w / 2 + x * Math.cos(turn) - y * Math.sin(turn), h / 2 + x * Math.sin(turn) + y * Math.cos(turn), size, r + turn, a, i % 2 ? 'line' : 'fill', i % 3);
        }
      }
    },
  },
  ribbon: {
    name: 'Ribbons', words: 1, mood: 0.35,
    draw(p, { w, h, W }) {
      const line = p.line();
      if (!line) return;
      const chars = [...(line + '   ')];
      p.st.x = (p.st.x || 0) + p.dt * (46 + p.e * 60);
      for (let b = 0; b < 3; b++) {
        const y0 = h * [0.2, 0.52, 0.82][b];
        const amp = h * (0.07 + p.v[4 + b * 6] * 0.05);
        const y = (x) => y0 + Math.sin(x / (w * 0.17) + p.t * (0.5 + b * 0.13) + b * 2) * amp + Math.sin(x / (w * 0.07) - p.t * 0.7) * amp * 0.25;
        const th = h * 0.052;
        p.shape(b, W * 0.3, (g) => {
          for (let x = -20; x <= w + 20; x += 26) x < 0 ? g.moveTo(x, y(x) - th) : g.lineTo(x, y(x) - th);
          for (let x = w + 20; x >= -20; x -= 26) g.lineTo(x, y(x) + th);
          g.closePath();
        });
        for (let x = 0; x < w; x += 60) p.mark(x, y(x), th);
        const size = th * 1.3;
        let x = -((p.st.x * (b === 1 ? 1 : 0.8)) % (p.width(line + '   ', size) || 1));
        for (let i = 0, g = 0; x < w + size && g < 260; i++, g++) {
          const c = chars[i % chars.length];
          const cw = p.width(c, size);
          const cx = x + cw / 2;
          if (cx > -size && c.trim()) p.text(c, cx, y(cx), size, Math.atan2(y(cx + 6) - y(cx - 6), 12), W * 0.95, 'fill', (b + 1) % 3);
          x += cw;
        }
      }
    },
  },
  rain: {
    name: 'Letter rain', words: 1, mood: 0.55,
    draw(p, { w, h, W }) {
      const chars = [...p.line().replace(/\s/g, '')];
      if (!chars.length) return;
      const gap = p.lite ? 54 : 38;
      const n = Math.ceil(w / gap);
      const len = 9;
      p.st.t = (p.st.t || 0) + p.dt * (0.55 + p.e * 0.6 + p.th * 0.7);
      for (let i = 0; i < n; i++) {
        const speed = 0.5 + chance(i) * 0.8;
        const span = h + len * gap + h * 0.4;
        const y = frac((p.st.t * speed * 330) / span + chance(i + 50)) * span;
        const head = Math.floor(y / gap);
        for (let k = 0; k < len; k++) {
          const yy = (head - k) * gap;
          if (yy < -gap || yy > h + gap) continue;
          p.text(chars[(head - k + i * 7 + 700) % chars.length], (i + 0.5) * gap, yy, gap * 0.8, 0, W * (k ? 0.6 * (1 - k / len) : 1), 'fill', k ? 0 : 2);
        }
      }
    },
  },
  orbit: {
    name: 'Orbit', words: 1, mood: 0.4,
    draw(p, { w, h, W }) {
      const ws = p.words();
      if (!ws.length) return;
      const n = Math.max(6, Math.min(12, ws.length));
      for (let ring = 0; ring < 2; ring++) {
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + p.spin * (ring ? -0.5 : 0.7) + ring;
          const z = (Math.sin(a) + 1) / 2; // 1 = in front
          const x = w / 2 + Math.cos(a) * w * (ring ? 0.46 : 0.34);
          const y = h / 2 + Math.sin(a) * h * (ring ? 0.4 : 0.26) + Math.cos(a) * h * (ring ? -0.09 : 0.09);
          p.text(ws[(i + ring * 3) % ws.length], x, y, h * (0.036 + z * 0.066) * (1 + p.th * 0.16), 0, W * (0.25 + z * 0.65), z > 0.5 ? 'fill' : 'line', (i + ring) % 3);
        }
      }
    },
  },
  flipwall: {
    name: 'Letter wall', words: 1, mood: 0.65,
    draw(p, { w, h, W }) {
      const word = [...p.word().toUpperCase()];
      if (!word.length) return;
      const cols = p.lite ? 13 : 18;
      const s = w / cols;
      const rows = Math.ceil(h / s);
      p.st.waves ??= [];
      if (p.beat('k')) p.st.waves.push({ age: 0, x: rnd(w), y: rnd(h) });
      p.st.waves = p.st.waves.filter((v) => (v.age += p.dt) < 1.8).slice(-4);
      for (let y = 0; y < rows; y++)
        for (let x = 0; x < cols; x++) {
          const cx = (x + 0.5) * s;
          const cy = (y + 0.5) * s;
          let q = 0;
          for (const v of p.st.waves) q = Math.max(q, Math.exp(-(((Math.hypot(cx - v.x, cy - v.y) - v.age * 900) / 130) ** 2)) * (1 - v.age / 1.8));
          const a = 0.16 + q * 0.84;
          if (a * W < 0.02) continue;
          p.text(word[(x + y * 3) % word.length], cx, cy, s * (0.5 + q * 0.34), 0, W * a, q > 0.25 ? 'fill' : 'line', q > 0.25 ? 2 : (x + y) % 2, 0, 1 - q * 0.9 * Math.abs(Math.sin(q * 6)));
        }
    },
  },
  spiral: {
    name: 'Word spiral', words: 1, mood: 0.5,
    draw(p, { w, h, W }) {
      const line = p.line();
      if (!line) return;
      const chars = [...(line + '  ')];
      const n = p.lite ? 90 : 150;
      const R = Math.hypot(w, h) * 0.56;
      p.st.a = (p.st.a || 0) + p.dt * (0.25 + p.e * 0.3 + p.th * 0.5);
      for (let i = 0; i < n; i++) {
        const q = frac(i / n + p.st.a * 0.045);
        const r = R * q ** 1.6;
        const a = q * TAU * 3.4 - p.st.a;
        const id = Math.floor(i / n + p.st.a * 0.045) * n + i;
        const c = chars[((id % chars.length) + chars.length) % chars.length];
        if (r < 40 || !c.trim()) continue;
        p.text(c, w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r, 14 + r * 0.105, a + Math.PI / 2, W * Math.min(1, q * 3) * (1 - q ** 6) * 0.85, 'fill', Math.floor(id / chars.length) % 3 < 0 ? 0 : Math.abs(Math.floor(id / chars.length)) % 3);
      }
    },
  },
  // ---- made of shapes ----
  ridges: {
    name: 'Ridges', mood: 0.45,
    draw(p, { w, h, W }) {
      const n = p.lite ? 9 : 14;
      const step = w / 64;
      for (let i = 0; i < n; i++) {
        const y0 = h * (0.24 + (i / n) * 0.72);
        const up = h * 0.13;
        const y = (x) => {
          const m = Math.exp(-(((x / w - 0.5) / 0.3) ** 2));
          const band = p.v[Math.floor(Math.abs(x / w - 0.5) * 2 * 22) + (i % 3)] || 0;
          return y0 - m * up * (0.25 + 0.75 * Math.abs(hills(x / 70 + i * 3, p.t * 0.9 + i))) * (0.35 + band * 1.1 + p.th * 0.3);
        };
        const a = W * (0.35 + (i / n) * 0.6);
        p.stroke(i % 3, a, 1.6 + p.th, (g) => {
          for (let x = 0; x <= w; x += step) x ? g.lineTo(x, y(x)) : g.moveTo(x, y(x));
        });
        for (let x = 0; x < w; x += 50) p.mark(x, y(x), 8);
      }
    },
  },
  warp: {
    name: 'Star warp', mood: 0.85,
    draw(p, { w, h, W }) {
      const most = p.lite ? 90 : 190;
      const l = (p.st.l ??= Array.from({ length: most }, () => ({ a: rnd(TAU), z: rnd(), c: Math.floor(rnd(3)) })));
      const v = p.dt * (0.16 + p.e * 0.4 + p.th * 1.1);
      const R = Math.hypot(w, h) * 0.6;
      const g = p.g;
      for (let c = 0; c < 3; c++)
        for (const heavy of [0, 1]) {
          g.beginPath();
          for (const o of l) {
            if (o.c !== c) continue;
            if (!heavy) (o.z += v * (0.3 + o.z)), o.z > 1 && ((o.z = rnd(0.12)), (o.a = rnd(TAU)));
            if (heavy !== +(o.z > 0.5)) continue;
            const r = R * o.z ** 2;
            const r2 = R * Math.max(0, o.z - 0.02 - v * 3.2) ** 2;
            const [cx, sx] = [Math.cos(o.a), Math.sin(o.a)];
            g.moveTo(w / 2 + cx * r2, h / 2 + sx * r2);
            g.lineTo(w / 2 + cx * r, h / 2 + sx * r);
            p.mark(w / 2 + cx * r, h / 2 + sx * r, 10);
          }
          g.lineWidth = heavy ? 3.2 : 1.6;
          g.strokeStyle = p.ink(c, W * (heavy ? 1 : 0.6));
          g.stroke();
        }
    },
  },
  bloom: {
    name: 'Flower', mood: 0.4,
    draw(p, { w, h, W }) {
      const at = p.spot(0);
      const R = Math.min(w, h) * 0.34;
      for (let ring = 0; ring < 3; ring++) {
        const n = [8, 12, 16][ring];
        const r0 = R * [0.12, 0.34, 0.62][ring];
        const turn = p.spin * (ring % 2 ? -0.35 : 0.35);
        const draw = (g) => {
          for (let i = 0; i < n; i++) {
            const a = turn + (i / n) * TAU;
            const len = R * [0.3, 0.36, 0.4][ring] * (0.5 + p.v[(i * 2 + ring * 5) % 28] * 0.9 + p.th * 0.25);
            const wide = 0.5 * (TAU / n);
            const pt = (r, an) => [at.x + Math.cos(an) * r, at.y + Math.sin(an) * r];
            const tip = pt(r0 + len, a);
            g.moveTo(...pt(r0, a));
            g.quadraticCurveTo(...pt(r0 + len * 0.55, a - wide), ...tip);
            g.quadraticCurveTo(...pt(r0 + len * 0.55, a + wide), ...pt(r0, a));
          }
        };
        p.shape(ring, W * 0.26, draw);
        p.stroke(ring, W * 0.9, 1.8, draw);
      }
      p.markArea(at.x - R * 1.1, at.y - R * 1.1, R * 2.2, R * 2.2);
    },
  },
  horizon: {
    name: 'Neon horizon', mood: 0.6,
    draw(p, { w, h, W }) {
      const y0 = h * 0.64;
      p.st.z = (p.st.z || 0) + p.dt * (0.4 + p.e * 0.7 + p.th * 0.6);
      // a striped sun sinking behind the grid
      const r = Math.min(w, h) * 0.2 * (1 + p.th * 0.05);
      const g = p.g;
      const q = g.createLinearGradient(0, y0 - r, 0, y0);
      q.addColorStop(0, p.ink(2, W * 0.95));
      q.addColorStop(1, p.ink(1, W * 0.75));
      g.beginPath();
      for (let i = 0; i < 9; i++) {
        // slices, thinner toward the bottom
        const a = y0 - r + (r * i) / 9;
        const b = a + (r / 9) * (1 - i * 0.075);
        const qa = Math.asin(clamp((y0 - a) / r));
        const qb = Math.asin(clamp((y0 - b) / r));
        g.moveTo(w / 2 + Math.cos(qb) * r, b);
        g.arc(w / 2, y0, r, -qb, -qa, true);
        g.arc(w / 2, y0, r, Math.PI + qa, Math.PI + qb, true);
        g.closePath();
      }
      g.fillStyle = q;
      g.fill();
      p.stroke(0, W * 0.85, 1.7, (g) => {
        for (let i = -14; i <= 14; i++) {
          g.moveTo(w / 2 + i * w * 0.035, y0);
          g.lineTo(w / 2 + i * w * 0.2, h);
        }
      });
      for (let i = 0; i < 10; i++) {
        const z = frac(i / 10 + p.st.z * 0.12);
        const y = y0 + (h - y0) * z ** 2.4;
        p.stroke(0, W * (0.25 + z * 0.75), 1 + z * 2.6, (g) => (g.moveTo(0, y), g.lineTo(w, y)));
      }
      p.markArea(0, y0 - r, w, h - y0 + r);
    },
  },
  fireflies: {
    name: 'Fireflies', mood: 0.15,
    draw(p, { w, h, W }) {
      const n = p.lite ? 26 : 54;
      const l = (p.st.l ??= Array.from({ length: n }, (_, i) => ({ x: rnd(w), y: rnd(h), a: rnd(TAU), s: rnd(3.5, 8), c: i % 3, k: rnd(TAU), hot: 0 })));
      if (p.beat('k') || p.beat('s')) for (const o of l) if (Math.random() < 0.35) o.hot = 1;
      for (const o of l) {
        o.a += (Math.random() - 0.5) * p.dt * 5;
        const v = 16 + p.e * 26;
        o.x = (o.x + Math.cos(o.a) * v * p.dt + w) % w;
        o.y = (o.y + Math.sin(o.a) * v * p.dt + h) % h;
        o.hot *= Math.exp(-p.dt * 2);
        p.glow(o.x, o.y, o.s * (4.6 + o.hot * 5), o.c, W * (0.45 + 0.4 * Math.sin(p.t * 1.6 + o.k) + o.hot * 0.7));
        p.dot(o.x, o.y, o.s * (0.7 + o.hot * 0.5), o.c, W * (0.65 + o.hot * 0.35));
      }
    },
  },
  snow: {
    name: 'Snow', mood: 0.1,
    draw(p, { w, h, W }) {
      const n = p.lite ? 60 : 150;
      const l = (p.st.l ??= Array.from({ length: n }, () => ({ x: rnd(w), y: rnd(h), z: rnd(0.25, 1), k: rnd(TAU) })));
      const gust = Math.sin(p.t * 0.4) * 30 + p.th * 90;
      const g = p.g;
      for (const near of [0, 1]) {
        g.beginPath();
        for (const o of l) {
          if (near !== +(o.z > 0.62)) continue;
          o.y += (24 + o.z * 58) * p.dt * (0.8 + p.e * 0.7);
          o.x += (Math.sin(p.t * 0.9 + o.k) * 14 + gust * o.z) * p.dt;
          if (o.y > h + 8) ((o.y = -8), (o.x = rnd(w)));
          o.x = (o.x + w) % w;
          const r = 1.6 + o.z * 4.2;
          g.moveTo(o.x + r, o.y);
          g.arc(o.x, o.y, r, 0, TAU);
          p.mark(o.x, o.y, r);
        }
        g.fillStyle = p.ink(near ? 1 : 0, W * (near ? 0.95 : 0.6));
        g.fill();
        if (near) for (let i = 0; i < l.length; i += 7) p.piece('flake', l[i].x, l[i].y, 9 + l[i].z * 11, p.t * 0.5 + l[i].k, 2, W * 0.95);
      }
    },
  },
  petals: {
    name: 'Petals', mood: 0.2,
    draw(p, { w, h, W }) {
      const n = p.lite ? 24 : 52;
      const l = (p.st.l ??= Array.from({ length: n }, () => ({ x: rnd(w), y: rnd(h), s: rnd(13, 28), r: rnd(TAU), v: rnd(0.6, 1.3), k: rnd(TAU), c: Math.floor(rnd(3)) })));
      for (const o of l) {
        o.y += 38 * o.v * p.dt * (0.7 + p.e * 0.8);
        o.x += (30 + Math.sin(p.t + o.k) * 34 + p.th * 120) * o.v * p.dt;
        o.r += p.dt * o.v * 1.1;
        if (o.y > h + 24) ((o.y = -24), (o.x = rnd(-w * 0.2, w)));
        if (o.x > w + 24) o.x = -24;
        const turn = Math.cos(p.t * 1.7 * o.v + o.k); // it tumbles: narrow, wide, narrow
        p.at(o.x, o.y, o.r, (g) => {
          g.beginPath();
          g.moveTo(0, -o.s);
          g.bezierCurveTo(o.s * 0.9 * turn, -o.s * 0.5, o.s * 0.7 * turn, o.s * 0.7, 0, o.s);
          g.bezierCurveTo(-o.s * 0.7 * turn, o.s * 0.7, -o.s * 0.9 * turn, -o.s * 0.5, 0, -o.s);
          g.fillStyle = p.ink(o.c, W * 0.85);
          g.fill();
        });
        p.mark(o.x, o.y, o.s);
      }
    },
  },
  spiro: {
    name: 'Spirograph', mood: 0.5,
    draw(p, { w, h, W }) {
      const R = Math.min(w, h) * 0.4;
      const at = { x: w / 2, y: h / 2 };
      p.st.k = (p.st.k || rnd(10)) + p.dt * (0.05 + p.e * 0.09);
      const n = p.lite ? 260 : 460;
      for (let c = 0; c < 3; c++) {
        const k = p.st.k + c * 0.35;
        const a = 3 + Math.round(p.st.k / 3) % 4 + c;
        const d = 0.55 + 0.35 * Math.sin(k * 1.3);
        p.stroke(c, W * 0.75, 1.7 + p.th * 1.8, (g) => {
          for (let i = 0; i <= n; i++) {
            const t = (i / n) * TAU * 3;
            const r = R * (0.56 + 0.44 * d * Math.cos(t * a * 0.6667 + k * 2)) * (1 + p.th * 0.07);
            const x = at.x + Math.cos(t + k * 0.5) * r * 1.3;
            const y = at.y + Math.sin(t + k * 0.5) * r;
            i ? g.lineTo(x, y) : g.moveTo(x, y);
          }
        });
      }
      p.markArea(at.x - R * 1.35, at.y - R, R * 2.7, R * 2);
    },
  },
  lasers: {
    name: 'Lasers', mood: 0.95,
    draw(p, { w, h, W }) {
      if (p.beat('s') || !p.st.to) p.st.to = Array.from({ length: 6 }, () => rnd(-1.15, 1.15));
      p.st.now ??= [...p.st.to];
      const g = p.g;
      for (let side = 0; side < 2; side++) {
        const x0 = side ? w * 0.98 : w * 0.02;
        for (let i = 0; i < 6; i++) {
          p.st.now[i] += (p.st.to[i] - p.st.now[i]) * (1 - Math.exp(-p.dt * 7));
          const a = -Math.PI / 2 + (side ? -1 : 1) * (0.62 + p.st.now[i] * 0.5 + Math.sin(p.t * 0.8 + i) * 0.05);
          const L = Math.hypot(w, h);
          const x = x0 + Math.cos(a) * L;
          const y = h + Math.sin(a) * L;
          const on = 0.25 + p.v[(i * 4 + side) % 28] * 0.6 + p.th * 0.35;
          const q = g.createLinearGradient(x0, h, x, y);
          q.addColorStop(0, p.ink((i + side) % 3, W * on));
          q.addColorStop(1, p.ink((i + side) % 3, W * on * 0.12));
          g.strokeStyle = q;
          for (const [lw, k] of p.lite ? [[3, 1]] : [[13, 0.16], [5.5, 0.35], [2, 1]]) ((g.globalAlpha = k), (g.lineWidth = lw), g.beginPath(), g.moveTo(x0, h), g.lineTo(x, y), g.stroke());
          g.globalAlpha = 1;
          for (let d = 0; d < L; d += 46) p.mark(x0 + Math.cos(a) * d, h + Math.sin(a) * d, 6);
        }
      }
    },
  },
  bubbles: {
    name: 'Bubbles', mood: 0.3,
    draw(p, { w, h, W }) {
      const l = (p.st.l ??= []);
      const most = p.lite ? 16 : 34;
      if (l.length < most && Math.random() < p.dt * (5 + p.e * 14)) l.push({ x: rnd(w), y: h + 40, s: rnd(9, 42) * rnd(0.5, 1), k: rnd(TAU), c: Math.floor(rnd(3)), pop: 0 });
      if (p.beat('s')) for (const o of l) if (o.y < h * 0.7 && Math.random() < 0.3) o.pop ||= 0.001;
      for (const o of l) {
        o.y -= (34 + 900 / (o.s + 12)) * p.dt * (0.8 + p.e * 0.7);
        const x = o.x + Math.sin(p.t * 1.3 + o.k) * 16;
        if (o.pop) {
          o.pop += p.dt * 3.4;
          const a = W * (1 - o.pop);
          p.stroke(o.c, a, 2.4, (g) => {
            for (let i = 0; i < 9; i++) {
              const an = (i / 9) * TAU + o.k;
              (g.moveTo(x + Math.cos(an) * o.s * (1 + o.pop * 0.3), o.y + Math.sin(an) * o.s * (1 + o.pop * 0.3)), g.lineTo(x + Math.cos(an) * o.s * (1.1 + o.pop * 0.7), o.y + Math.sin(an) * o.s * (1.1 + o.pop * 0.7)));
            }
          });
          continue;
        }
        const r = o.s * (1 + p.th * 0.08);
        p.shape(o.c, W * 0.16, (g) => g.arc(x, o.y, r, 0, TAU));
        p.stroke(o.c, W * 0.85, 2, (g) => g.arc(x, o.y, r, 0, TAU));
        p.stroke(o.c, W * 0.95, 2.6, (g) => g.arc(x, o.y, r * 0.68, -2.6, -1.8)); // the shine
        p.mark(x, o.y, r);
      }
      p.st.l = l.filter((o) => o.y > -50 && o.pop < 1);
    },
  },
  skyline: {
    name: 'City at night', mood: 0.5,
    draw(p, { w, h, W }) {
      const n = 26;
      const bw = w / n;
      const g = p.g;
      for (let far = 1; far >= 0; far--) {
        const tops = [];
        p.shape(far ? 1 : 0, W * (far ? 0.28 : 0.5), (g) => {
          for (let i = 0; i < n; i++) {
            const base = 0.1 + chance(i * 3 + far * 91) * (far ? 0.26 : 0.17);
            const up = h * (base + p.v[(i * 5 + far * 3) % 28] * 0.09);
            const x = i * bw + (far ? bw * 0.5 : 0);
            tops[i] = up;
            g.rect(x + 1, h - up, bw - 2, up);
            if (chance(i + far * 7) > 0.72) g.rect(x + bw * 0.46, h - up - h * 0.035, bw * 0.08, h * 0.035); // an antenna
          }
        });
        if (far) continue;
        g.beginPath();
        const s = bw / 5;
        for (let i = 0; i < n; i++)
          for (let y = 1; y * s * 1.7 < tops[i] - s; y++)
            for (let x = 0; x < 3; x++) {
              const id = i * 971 + y * 31 + x;
              // lights go on and off with the beat, a few at a time
              if (chance(id + Math.floor(p.kicks / 2 + chance(id) * 4)) < 0.42 + p.e * 0.3) g.rect(i * bw + s * (0.75 + x * 1.35), h - tops[i] + y * s * 1.7 - s * 0.5, s * 0.8, s);
            }
        g.fillStyle = p.ink(2, W);
        g.fill();
      }
      p.markArea(0, h * 0.6, w, h * 0.4);
    },
  },
  web: {
    name: 'Constellations', mood: 0.25,
    draw(p, { w, h, W }) {
      const n = p.lite ? 30 : 58;
      const l = (p.st.l ??= Array.from({ length: n }, () => ({ x: rnd(w), y: rnd(h), vx: rnd(-14, 14), vy: rnd(-14, 14), s: rnd(1.6, 4) })));
      const near = Math.min(w, h) * 0.2;
      const k = 1 + p.e + p.th * 5;
      for (const o of l) {
        o.x = (o.x + o.vx * p.dt * k + w) % w;
        o.y = (o.y + o.vy * p.dt * k + h) % h;
      }
      const g = p.g;
      const lots = [[], []];
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++) {
          const d = Math.hypot(l[i].x - l[j].x, l[i].y - l[j].y);
          if (d < near) (lots[d < near * 0.6 ? 1 : 0].push(l[i], l[j]), p.mark((l[i].x + l[j].x) / 2, (l[i].y + l[j].y) / 2, 14));
        }
      lots.forEach((q, i) => p.stroke(i ? 1 : 0, W * (i ? 0.7 : 0.32), i ? 1.7 : 1.1, (g) => { for (let k = 0; k < q.length; k += 2) (g.moveTo(q[k].x, q[k].y), g.lineTo(q[k + 1].x, q[k + 1].y)); }));
      for (const o of l) p.star(o.x, o.y, o.s * (1.9 + p.th * 1.6), 2, W);
    },
  },
  halftone: {
    name: 'Comic dots', mood: 0.7,
    draw(p, { w, h, W }) {
      const gap = p.lite ? 52 : 38;
      p.st.a = (p.st.a || 0) + p.dt * (0.35 + p.th * 0.8);
      const g = p.g;
      for (let c = 0; c < 2; c++) {
        const dot = p.disc(c ? 2 : 0);
        g.globalAlpha = clamp(W * 0.65);
        for (let y = 0, r = 0; y < h + gap; y += gap * 0.87, r++)
          for (let x = (r % 2) * gap * 0.5; x < w + gap; x += gap) {
            const q = hills(x / (w * 0.16) + p.st.a + c * 3, y / (h * 0.2) - p.st.a * 0.6);
            const s = gap * 0.56 * clamp((q * (c ? -1 : 1) - 0.12) * (0.75 + p.e * 0.5 + p.th * 0.6));
            if (s < 1.6) continue;
            g.drawImage(dot, x - s, y - s, s * 2, s * 2);
            p.mark(x, y);
          }
        g.globalAlpha = 1;
      }
    },
  },
  discs: {
    name: 'Record', mood: 0.55,
    draw(p, { w, h, W }) {
      const R = Math.min(w, h) * 0.46;
      const n = 11;
      for (let i = 0; i < n; i++) {
        const r = R * (0.2 + (i / n) * 0.8);
        const v = p.v[i * 2 + 2];
        const a = p.spin * (i % 2 ? -1 : 1) * (0.3 + chance(i) * 0.7) + i;
        const parts = 2 + (i % 3);
        p.stroke(i % 3, W * (0.35 + v * 0.65), 2 + v * R * 0.045, (g) => {
          for (let k = 0; k < parts; k++) {
            const s = a + (k / parts) * TAU;
            g.moveTo(w / 2 + Math.cos(s) * r, h / 2 + Math.sin(s) * r);
            g.arc(w / 2, h / 2, r, s, s + (TAU / parts) * (0.4 + v * 0.45));
          }
        });
      }
      p.markArea(w / 2 - R, h / 2 - R, R * 2, R * 2);
    },
  },
  aurora: {
    name: 'Northern lights', mood: 0.1,
    draw(p, { w, h, W }) {
      const g = p.g;
      const n = p.lite ? 70 : 190;
      for (let c = 0; c < 3; c++) {
        const y0 = h * (0.3 + c * 0.14);
        const top = [];
        for (let i = 0; i <= n; i++) {
          const x = (i / n) * w;
          top.push([x, y0 + hills((i / n) * 7 + c * 4, p.t * 0.35 + c) * h * 0.13, h * (0.1 + 0.14 * Math.abs(hills((i / n) * 19, p.t * 0.6 + c * 2)) + p.v[Math.floor((i / n) * 27)] * 0.07)]);
        }
        // one soft strip per column, all from the same small picture
        const strip = p.sprite('aur' + c + p.tone(c) + p.tone((c + 1) % 3), () => {
          const k = document.createElement('canvas');
          k.width = 4;
          k.height = 128;
          const g = k.getContext('2d');
          const q = g.createLinearGradient(0, 0, 0, 128);
          q.addColorStop(0, p.ink(c, 0));
          q.addColorStop(0.45, p.ink(c, 0.3));
          q.addColorStop(0.78, p.ink(c, 0.95));
          q.addColorStop(1, p.ink((c + 1) % 3, 0));
          g.fillStyle = q;
          g.fillRect(0, 0, 4, 128);
          return k;
        });
        g.globalAlpha = clamp(W * 0.62);
        const sw = w / n;
        for (let i = 0; i < n; i++) g.drawImage(strip, 1, 0, 2, 128, Math.round(i * sw), top[i][1] - top[i][2] * 1.5, Math.round((i + 1) * sw) - Math.round(i * sw), top[i][2] * 1.5 + h * 0.09);
        g.globalAlpha = 1;
        // rays
        p.stroke(c, W * 0.22, 1.4, (g) => { for (let i = 1; i < n; i += 9) (g.moveTo(top[i][0], top[i][1]), g.lineTo(top[i][0] + 4, top[i][1] - top[i][2] * 0.92)); });
      }
      p.markArea(0, 0, w, h * 0.72);
    },
  },
  hearts: {
    name: 'Hearts', mood: 0.3,
    draw(p, { w, h, W }) {
      const l = (p.st.l ??= []);
      const most = p.lite ? 18 : 38;
      if (l.length < most && Math.random() < p.dt * (5 + p.e * 14)) l.push({ x: rnd(w), y: h + 30, s: rnd(9, 30), k: rnd(TAU), c: Math.floor(rnd(3)), line: Math.random() < 0.35 });
      for (const o of l) {
        o.y -= (30 + o.s * 2) * p.dt * (0.8 + p.e * 0.6);
        const beat = 1 + p.th * 0.28;
        p.piece('heart', o.x + Math.sin(p.t * 1.1 + o.k) * 20, o.y, o.s * beat, Math.sin(p.t * 1.4 + o.k) * 0.25, o.c, W * 0.9, o.line);
      }
      p.st.l = l.filter((o) => o.y > -40);
    },
  },
  storm: {
    name: 'Storm', mood: 0.9,
    draw(p, { w, h, W }) {
      const n = p.lite ? 60 : 130;
      const l = (p.st.l ??= Array.from({ length: n }, () => ({ x: rnd(w * 1.2), y: rnd(h), v: rnd(0.8, 1.3) })));
      p.stroke(0, Math.min(1, W * 1.1), 2.6, (g) => {
        for (const o of l) {
          o.y += 1150 * o.v * p.dt;
          o.x -= 250 * o.v * p.dt;
          if (o.y > h) ((o.y = -40), (o.x = rnd(w * 1.25)));
          g.moveTo(o.x, o.y);
          g.lineTo(o.x + 14 * o.v, o.y - 66 * o.v);
          p.mark(o.x, o.y - 12, 14);
        }
      });
      p.st.bolts ??= [];
      if (p.beat('s') && p.st.bolts.length < 3) {
        const pts = [];
        let x = rnd(w * 0.1, w * 0.9);
        const end = h * rnd(0.45, 0.8);
        for (let y = -10; y < end; y += h * 0.045) pts.push([(x += rnd(-w * 0.025, w * 0.025)), y]);
        p.st.bolts.push({ age: 0, pts, fork: pts.slice(Math.floor(pts.length * 0.45), Math.floor(pts.length * 0.8)).map(([a, y], i) => [a + (i + 1) * w * 0.012, y]) });
      }
      for (const b of p.st.bolts) {
        b.age += p.dt;
        const a = Math.min(1, W * 1.3) * (1 - (b.age / 0.6) ** 2) * (b.age < 0.08 || b.age > 0.14 ? 1 : 0.35);
        for (const [lw, k] of [[22, 0.14], [11, 0.3], [4.4, 1]]) for (const pts of [b.pts, b.fork]) p.stroke(2, a * k, pts === b.fork ? lw * 0.55 : lw, (g) => pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))));
        for (const [x, y] of b.pts) p.mark(x, y, 24);
      }
      p.st.bolts = p.st.bolts.filter((b) => b.age < 0.6);
    },
  },
  embers: {
    name: 'Embers', mood: 0.7,
    draw(p, { w, h, W }) {
      const l = (p.st.l ??= []);
      const most = p.lite ? 50 : 120;
      const more = p.dt * (22 + p.e * 60) + (p.beat('k') ? 9 : 0);
      for (let i = 0; i < more && l.length < most; i++) if (Math.random() < more) l.push({ x: rnd(w), y: h + 6, vx: rnd(-20, 20), vy: rnd(-190, -80), s: rnd(1.5, 4.6), k: rnd(TAU), age: 0, life: rnd(2, 5), c: Math.random() < 0.55 ? FIRE[0] : Math.random() < 0.6 ? FIRE[1] : 2 });
      for (const o of l) {
        o.age += p.dt;
        o.x += (o.vx + Math.sin(p.t * 2.1 + o.k) * 34) * p.dt;
        o.y += o.vy * p.dt * (0.8 + p.th * 0.8);
        const a = W * clamp((o.life - o.age) * 1.2) * (0.65 + 0.35 * Math.sin(p.t * 17 + o.k * 9));
        p.glow(o.x, o.y, o.s * 4, o.c, a * 0.5);
        p.dot(o.x, o.y, o.s * clamp(1.2 - o.age / o.life), o.c, a);
      }
      p.st.l = l.filter((o) => o.age < o.life && o.y > -10);
      // the fire itself, low along the bottom
      for (const [c, a, tall, m] of [[FIRE[2], 0.4, 1.5, 21], [FIRE[0], 0.5, 1, 29], [FIRE[1], 0.6, 0.5, 37]]) p.shape(c, W * a, (g) => {
        g.moveTo(0, h + 5);
        // tongues of fire, each with its own height
        for (let i = 0; i < m; i++) {
          const x = (i / m) * w;
          const up = h * tall * (0.03 + 0.1 * Math.abs(hills(i * 1.9 + m, p.t * 2.6 + i)) * (0.5 + p.v[(i * 3) % 28] + p.th * 0.5));
          g.quadraticCurveTo(x + (w / m) * 0.45, h - up * 0.35, x + (w / m) * (0.5 + 0.25 * Math.sin(p.t * 5 + i)), h - up);
          g.quadraticCurveTo(x + (w / m) * 0.6, h - up * 0.3, x + w / m, h - h * 0.012);
        }
        g.lineTo(w, h + 5);
      });
      p.markArea(0, h * 0.84, w, h * 0.16);
    },
  },
  tiles: {
    name: 'Turning tiles', mood: 0.6,
    draw(p, { w, h, W }) {
      const s = p.lite ? 120 : 92;
      const cols = Math.ceil(w / s) + 1;
      const rows = Math.ceil(h / s) + 1;
      const n = cols * rows;
      if (p.st.n !== n) ((p.st.n = n), (p.st.to = Float32Array.from({ length: n }, () => Math.floor(rnd(4)))), (p.st.now = Float32Array.from(p.st.to)));
      if (p.beat('k')) for (let i = 0; i < n; i++) if (Math.random() < 0.2) p.st.to[i]++;
      for (let i = 0; i < n; i++) p.st.now[i] += (p.st.to[i] - p.st.now[i]) * (1 - Math.exp(-p.dt * 9));
      const width = s * 0.12 + p.th * 4;
      for (let c = 0; c < 2; c++)
        p.stroke(c, W * 0.5, width, (g) => {
          for (let i = 0; i < n; i++) {
            const cx = (i % cols) * s + s / 2;
            const cy = Math.floor(i / cols) * s + s / 2;
            const a = (p.st.now[i] * Math.PI) / 2 + (c ? Math.PI : 0);
            // a quarter circle around one corner of the tile
            const k = s / 2;
            const x = cx + (Math.cos(a) - Math.sin(a)) * -k;
            const y = cy + (Math.sin(a) + Math.cos(a)) * -k;
            g.moveTo(x + Math.cos(a) * k, y + Math.sin(a) * k);
            g.arc(x, y, k, a, a + Math.PI / 2);
          }
        });
      p.markArea(0, 0, w, h);
    },
  },
  sea: {
    name: 'Waves', mood: 0.2,
    draw(p, { w, h, W }) {
      for (let i = 0; i < 5; i++) {
        const y0 = h * (0.66 + i * 0.075);
        const amp = h * (0.018 + p.v[3 + i * 4] * 0.035);
        const y = (x) => y0 + Math.sin(x / (w * (0.09 + i * 0.012)) + p.t * (0.8 + i * 0.16) * (i % 2 ? -1 : 1)) * amp + Math.sin(x / (w * 0.041) + p.t * 1.3 + i) * amp * 0.35 - p.th * h * 0.012;
        const path = (g) => { for (let x = 0; x <= w + 18; x += 18) x ? g.lineTo(x, y(x)) : g.moveTo(x, y(x)); };
        p.shape(i % 3, W * 0.2, (g) => (path(g), g.lineTo(w + 18, h + 4), g.lineTo(0, h + 4), g.closePath()));
        p.stroke(i % 3, W * 0.9, 2, path);
      }
      p.markArea(0, h * 0.62, w, h * 0.38);
    },
  },
  party: {
    name: 'Confetti', mood: 0.9,
    draw(p, { w, h, W }) {
      const l = (p.st.l ??= []);
      const most = p.lite ? 70 : 170;
      const add = (n, f) => { for (let i = 0; i < n && l.length < most; i++) l.push({ r: rnd(TAU), vr: rnd(-7, 7), s: rnd(5, 12), c: Math.floor(rnd(3)), k: rnd(TAU), long: Math.random() < 0.3, ...f() }); };
      if (Math.random() < p.dt * (6 + p.e * 20)) add(1, () => ({ x: rnd(w), y: -14, vx: 0, vy: 60 }));
      if (p.beat('k')) for (const side of [0, 1]) add(9, () => ({ x: side ? w + 6 : -6, y: h * rnd(0.72, 0.95), vx: (side ? -1 : 1) * rnd(w * 0.25, w * 0.75), vy: -h * rnd(0.6, 1.2) }));
      for (const o of l) {
        o.vx *= Math.exp(-p.dt * 1.5);
        o.vy += (150 - o.vy) * p.dt * 1.6;
        o.x += (o.vx + Math.sin(p.t * 2.4 + o.k) * 40) * p.dt;
        o.y += o.vy * p.dt;
        o.r += o.vr * p.dt;
        p.at(o.x, o.y, o.r, (g) => {
          g.fillStyle = p.ink(o.c, W * 0.95);
          const f = Math.cos(p.t * 5 + o.k); // flat pieces turning in the air
          g.fillRect(-o.s * 0.5, -o.s * 0.5 * f, o.s, (o.long ? 2.6 : 1) * o.s * f);
        });
        p.mark(o.x, o.y, o.s);
      }
      p.st.l = l.filter((o) => o.y < h + 20);
    },
  },
};
/** Which patterns go with which look (the first ones a bit more often). */
const FITS = {
  terminal: ['rain', 'web', 'warp', 'tiles', 'wallpaper'], blueprint: ['spiro', 'web', 'tiles', 'orbit', 'ridges'], arcade: ['tiles', 'party', 'warp', 'horizon', 'skyline'],
  editorial: ['ribbon', 'spiro', 'orbit', 'petals', 'wallpaper'], quest: ['embers', 'bloom', 'web', 'storm', 'orbit'], bubble: ['bubbles', 'hearts', 'sea', 'party', 'orbit'],
  cinema: ['tunnel', 'lasers', 'wallpaper', 'discs', 'skyline'], neon: ['horizon', 'lasers', 'skyline', 'echoes', 'spiro'], sticker: ['party', 'halftone', 'echoes', 'bubbles', 'kaleido'],
  marker: ['spiral', 'ribbon', 'petals', 'echoes', 'sea'], comic: ['halftone', 'echoes', 'party', 'storm', 'kaleido'], cutout: ['flipwall', 'wallpaper', 'kaleido', 'party', 'spiral'],
  karaoke: ['lasers', 'party', 'discs', 'hearts', 'skyline'], flap: ['flipwall', 'wallpaper', 'skyline', 'tunnel', 'discs'], label: ['wallpaper', 'tiles', 'ribbon', 'orbit', 'flipwall'],
  vhs: ['ridges', 'horizon', 'tunnel', 'rain', 'warp'], chalk: ['spiral', 'snow', 'orbit', 'web', 'ribbon'], graffiti: ['echoes', 'skyline', 'wallpaper', 'party', 'kaleido'],
  chrome: ['warp', 'spiro', 'bubbles', 'lasers', 'kaleido'], groovy: ['bloom', 'kaleido', 'discs', 'spiral', 'ribbon'], gothic: ['embers', 'storm', 'spiral', 'kaleido', 'snow'],
  liquid: ['sea', 'bubbles', 'ridges', 'ribbon', 'aurora'], patch: ['tiles', 'party', 'bloom', 'wallpaper', 'hearts'], stars: ['web', 'aurora', 'fireflies', 'warp', 'orbit'],
  led: ['flipwall', 'rain', 'ridges', 'skyline', 'wallpaper'], kawaii: ['hearts', 'petals', 'bubbles', 'bloom', 'party'], paper: ['petals', 'ribbon', 'snow', 'orbit', 'spiral'],
  script: ['petals', 'fireflies', 'hearts', 'ribbon', 'aurora'], spooky: ['storm', 'fireflies', 'embers', 'echoes', 'rain'],
};
/** A pattern for this part of the song: suits the look, the words' theme and how lively it is; the same part always gets the same one. */
export function patternFor(look, { energy = 0.5, theme = null, seed = 0, words = true, pool = null } = {}) {
  if (pool?.length) return pool[seed % pool.length];
  const list = (FITS[look] || Object.keys(PATTERNS)).filter((k) => words || !PATTERNS[k].words);
  const more = { love: 'hearts', fire: 'embers', cold: 'snow', rain: 'storm', night: 'web', sea: 'sea', party: 'party', city: 'skyline', flower: 'petals', dream: 'aurora', sky: 'aurora', break: 'storm' }[theme];
  // what the words are about turns up in some parts of the song, not in all of them
  const about = chance(seed + 5) < 0.4 ? 0.8 : 0;
  for (const c of look) seed = (Math.imul(seed, 31) + c.charCodeAt(0)) >>> 0;
  let best = null;
  [...list, ...(more && about && !list.includes(more) ? [more] : [])].forEach((k, i) => {
    const v = 1 - Math.abs(PATTERNS[k].mood - energy) * 0.9 - i * 0.03 + chance((seed % 9973) + i * 17) * 0.9 + (k === more ? about : 0);
    if (!best || v > best.v) best = { k, v };
  });
  return best?.k || 'ridges';
}

export class Patterns {
  /** show: the BeatShow whose canvas, colours, mask and ears we use. */
  constructor(show) {
    this.s = show;
    this.key = null;
    this.want = null;
    this.fade = 0;
    this.amount = 0; // where it's going to
    this.now = 0;
    this.st = {};
    this.t = 0;
    this.kicks = 0;
    this.heard = {};
    this.bits = [];
    this.held = null;
    this.mix = 1;
    this.sprites = new Map();
    this.before = new Map(); // the newest picture of each thing, in any colour
    this.wide = new Map(); // how wide each text is
    this.made = 0; // how much was drawn anew in this frame
    this.behind = false;
  }
  get awake() {
    return (this.amount > 0 && !!this.want) || this.now * this.fade > 0.004 || this.bits.length > 0;
  }
  /** key: which pattern (null: none), amount: how strong. The old one fades out before the new one comes in. */
  set(key, amount) {
    this.want = key && PATTERNS[key] ? key : null;
    this.amount = this.want ? amount : 0;
  }
  hit(k) {
    if (k === 'k') this.kicks++;
    this.heard[k] = true;
  }
  /** Did this drum just play? (true once per hit) */
  beat(k) {
    return !!this.hits[k];
  }
  clear() {
    this.bits.length = 0;
    this.st = {};
  }

  // ---------- what patterns draw with ----------
  /** c: one of the show's three colours (0..2), or a colour of its own as 'r,g,b'. */
  ink(c, a) {
    return typeof c === 'string' ? `rgba(${c},${clamp(a).toFixed(3)})` : this.s.ink(c, a);
  }
  mark(x, y, r = 0) {
    this.s.markSeen(x, y, r);
  }
  markArea(x, y, w, h) {
    this.s.markBox(x, y, w, h);
  }
  shape(c, a, path) {
    const g = this.g;
    if (a < 0.01) return;
    g.beginPath();
    path(g);
    g.fillStyle = this.ink(c, a);
    g.fill();
  }
  stroke(c, a, w, path) {
    const g = this.g;
    if (a < 0.01) return;
    g.beginPath();
    path(g);
    g.lineWidth = w;
    g.strokeStyle = this.ink(c, a);
    g.stroke();
  }
  at(x, y, r, f) {
    const g = this.g;
    g.save();
    g.translate(x, y);
    g.rotate(r);
    f(g);
    g.restore();
  }
  dot(x, y, r, c, a) {
    this.shape(c, a, (g) => g.arc(x, y, Math.max(0.1, r), 0, TAU));
    this.mark(x, y, r);
  }
  /** A soft light. (one small picture per colour, drawn at any size: much cheaper than a gradient each time) */
  glow(x, y, r, c, a) {
    if (this.lite || a < 0.02) return;
    const spr = this.sprite('glow' + c + this.tone(c), () => {
      const k = document.createElement('canvas');
      k.width = k.height = 64;
      const g = k.getContext('2d');
      const q = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      q.addColorStop(0, this.ink(c, 0.9));
      q.addColorStop(0.35, this.ink(c, 0.35));
      q.addColorStop(1, this.ink(c, 0));
      g.fillStyle = q;
      g.fillRect(0, 0, 64, 64);
      return k;
    });
    this.g.globalAlpha = clamp(a);
    this.g.drawImage(spr, x - r, y - r, r * 2, r * 2);
    this.g.globalAlpha = 1;
    this.mark(x, y, r * 0.6);
  }
  /** A round dot as a picture, for patterns with hundreds of them. */
  disc(c) {
    return this.sprite('disc' + c + this.tone(c), () => {
      const k = document.createElement('canvas');
      k.width = k.height = 48;
      const g = k.getContext('2d');
      g.fillStyle = this.ink(c, 1);
      g.arc(24, 24, 23.5, 0, TAU);
      g.fill();
      return k;
    });
  }
  star(x, y, r, c, a) {
    this.shape(c, a, (g) => {
      for (let i = 0; i < 8; i++) {
        const an = (i / 8) * TAU;
        const q = i % 2 ? r * 0.36 : r * 1.3;
        i ? g.lineTo(x + Math.cos(an) * q, y + Math.sin(an) * q) : g.moveTo(x + q, y);
      }
      g.closePath();
    });
    this.mark(x, y, r);
  }
  spot(i) {
    return this.s.spots[i] || { x: this.w / 2, y: this.h / 2 };
  }
  // the words
  get src() {
    return this.s.env.words?.() || null;
  }
  /** The words on show: kept until they have faded, so nothing ever changes in plain sight. */
  hold(dt) {
    const s = this.src;
    const now = s && s.font + s.line.join(' ');
    if (now !== this.held?.id) {
      this.mix -= dt * 5;
      if (this.mix > 0 && this.held) return;
      this.mix = 0;
      this.held = s && { id: now, line: s.line, word: s.line.reduce((a, b) => (b.length > a.length ? b : a), ''), font: s.font, w: s.w };
    } else this.mix = Math.min(1, this.mix + dt * 2.6 * (this.behind ? 0.35 : 1)); // (waits a little for letters still being made)
    this.behind = false;
  }
  word() {
    return this.held?.word || '';
  }
  words() {
    return this.held?.line || [];
  }
  line() {
    return this.words().join(' ');
  }
  focus() {
    return this.src?.at || null;
  }
  get type() {
    return this.held || { font: 'sans-serif', w: 700 };
  }
  tone(c) {
    // colours drift slowly: a new picture only once it's visibly different
    if (typeof c === 'string') return '';
    return this.s.rgb[c].split(',').map((v) => v >> 4).join('.');
  }
  /**
   * A picture made once and used again. as: what it shows, whatever its colour; with it, only a few new ones are made
   * in one frame (a whole new line of big letters at once is what makes a frame late), and until its turn comes the
   * one in the colour before is used, or nothing (null) if there was none.
   */
  sprite(key, make, as = null) {
    let v = this.sprites.get(key);
    if (v) (this.sprites.delete(key), this.sprites.set(key, v)); // most recently used last
    else {
      if (as && this.made > MOST) return (this.behind = true), this.before.get(as) || null;
      v = make();
      this.made += v.width * v.height;
      this.sprites.set(key, v);
      if (this.sprites.size > 170) this.sprites.delete(this.sprites.keys().next().value);
      if (as) (this.before.delete(as), this.before.set(as, v), this.before.size > 170 && this.before.delete(this.before.keys().next().value));
    }
    return v;
  }
  width(text, size) {
    const ty = this.type;
    const key = ty.w + ty.font + text;
    let v = this.wide.get(key);
    if (v == null) {
      const g = (this.pen ??= document.createElement('canvas').getContext('2d'));
      g.font = `${ty.w} 100px ${ty.font}`;
      if (this.wide.size > 600) this.wide.clear();
      this.wide.set(key, (v = Math.max(4, g.measureText(text).width)));
    }
    return v * (size / 100);
  }
  /** Text around a middle point. how: 'fill' or 'line' (outline only). flip: mirrored. squash: its height, 1 = normal. */
  text(text, x, y, size, rot, a, how = 'fill', c = 0, flip = 0, squash = 1) {
    if (a < 0.015 || size < 5 || !text) return;
    const hw = this.width(text, size) / 2;
    const reach = Math.max(hw, size);
    if (x < -reach || y < -reach || x > this.w + reach || y > this.h + reach) return;
    const ty = this.type;
    // drawn once at a fitting resolution, then only moved, turned and scaled
    const res = size > 130 ? 128 : size > 60 ? 96 : size > 30 ? 52 : 28;
    const as = how + c + '|' + res + ty.w + ty.font + text;
    const spr = this.sprite(this.tone(c) + as, () => {
      const k = document.createElement('canvas');
      const pad = res * 0.22;
      k.width = Math.min(4096, Math.ceil(this.width(text, res) + pad * 2));
      k.height = Math.ceil(res * 1.5);
      const g = k.getContext('2d');
      g.font = `${ty.w} ${res}px ${ty.font}`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      if (how === 'line') ((g.lineWidth = Math.max(1.2, res * 0.028)), (g.strokeStyle = this.ink(c, 1)), g.strokeText(text, k.width / 2, k.height / 2));
      else ((g.fillStyle = this.ink(c, 1)), g.fillText(text, k.width / 2, k.height / 2));
      return k;
    }, as);
    if (!spr) return;
    const g = this.g;
    const k = size / res;
    g.save();
    g.translate(x, y);
    if (rot) g.rotate(rot);
    if (flip || squash !== 1) g.scale(1, (flip ? -1 : 1) * squash);
    g.globalAlpha = clamp(a);
    g.drawImage(spr, (-spr.width * k) / 2, (-spr.height * k) / 2, spr.width * k, spr.height * k);
    g.restore();
    if (hw < size * 1.2) this.mark(x, y, size * 0.5);
    else for (let d = -hw; d <= hw; d += size * 0.6) this.mark(x + Math.cos(rot) * d, y + Math.sin(rot) * d, size * 0.4);
  }

  // ---------- little things that fly off words ----------
  piece(kind, x, y, s, r, c, a, line) {
    if (a < 0.02) return;
    this.at(x, y, r, (g) => {
      g.beginPath();
      if (PIECES[kind]) PIECES[kind](g, s);
      if (line || kind === 'ring') ((g.lineWidth = 2), (g.strokeStyle = this.ink(c, a)), g.stroke());
      else ((g.fillStyle = this.ink(c, a)), g.fill());
    });
    this.mark(x, y, s);
  }
  /** kind: heart, flame, drop, star, flake, petal, spark, coin, bubble, note, dust, leaf, zed. from: { x, y, w, h } of the word. */
  emit(kind, from, n = 8) {
    const k = KINDS[kind];
    if (!k) return;
    const most = this.lite ? 60 : 160;
    for (let i = 0; i < n && this.bits.length < most; i++) {
      const o = { kind, x: from.x + rnd(from.w), y: from.y + rnd(from.h * (k.low ? 0.7 : 0.1), from.h * (k.low ? 1 : 0.8)), s: (k.s || 9) * rnd(0.6, 1.4) * clamp(from.h / 80, 0.7, 1.8), r: rnd(-0.4, 0.4), vr: rnd(-1, 1) * (k.spin ?? 1), vx: rnd(-1, 1) * (k.vx ?? 40), vy: (k.vy ?? -60) * rnd(0.6, 1.3), g: k.g || 0, life: (k.life || 1.6) * rnd(0.7, 1.2), age: -rnd(k.wait ?? 0.35), c: k.c ?? i % 3, k: rnd(TAU), sway: k.sway || 0 };
      this.bits.push(o);
    }
  }
  drawBits() {
    for (const o of this.bits) {
      o.age += this.dt;
      if (o.age < 0) continue;
      o.vy += o.g * this.dt;
      o.vx *= Math.exp(-this.dt * 0.9);
      o.x += (o.vx + Math.sin(this.t * 2.6 + o.k) * o.sway) * this.dt;
      o.y += o.vy * this.dt;
      o.r += o.vr * this.dt;
      const q = o.age / o.life;
      const a = this.s.alphaTop * clamp(q * 9) * clamp((1 - q) * 2.2) * this.s.openAt(o.x, o.y);
      const s = o.kind === 'flame' ? o.s * (1.1 - q * 0.7) : o.kind === 'bubble' ? o.s * (0.6 + q * 0.5) : o.s * Math.min(1, 0.4 + q * 6);
      if (o.kind === 'note') this.text(o.k > 3 ? '♪' : '♫', o.x, o.y, o.s * 2.4, o.r, a, 'fill', o.c);
      else if (o.kind === 'zed') this.text('z', o.x, o.y, o.s * (1.4 + q * 2), o.r, a, 'fill', o.c);
      else this.piece(o.kind === 'bubble' ? 'ring' : o.kind, o.x, o.y, s, o.kind === 'drop' || o.kind === 'flame' ? 0 : o.r, o.c, a);
    }
    this.bits = this.bits.filter((o) => o.age < o.life && o.y < this.h + 40);
  }

  /** The pattern itself (before the mask goes over it). */
  frame(g, dt, w, h, quiet) {
    Object.assign(this, { g, dt, w, h, lite: this.s.lite, v: this.s.v, th: this.s.thump, e: this.s.energy, spin: this.s.spin });
    this.made = 0;
    this.hits = this.heard;
    this.heard = {};
    if (!quiet) this.t += dt * (0.8 + this.e * 0.5); // paused: it holds still while it fades
    this.now += (this.amount - this.now) * (1 - Math.exp(-dt * 2.2));
    // swap patterns while nothing can be seen
    if (this.key !== this.want) {
      this.fade -= dt * 2.4;
      if (this.fade <= 0 || !this.key) ((this.fade = 0), (this.key = this.want), (this.st = {}), (this.held = null), (this.mix = 1));
    } else if (this.key) this.fade = Math.min(1, this.fade + dt * 1.5);
    if (PATTERNS[this.key]?.words) this.hold(dt);
    else this.mix = 1;
    const W = this.now * smooth(clamp(this.fade)) * smooth(clamp(this.mix)) * this.s.alphaTop;
    if (!this.key || W < 0.01) return;
    g.save();
    g.lineJoin = 'round';
    PATTERNS[this.key].draw(this, { w, h, W });
    g.restore();
    g.globalAlpha = 1;
  }
}

export const PIECES = {
  heart: (g, s) => {
    g.moveTo(0, s * 0.9);
    g.bezierCurveTo(-s * 1.5, -s * 0.1, -s * 0.8, -s * 1.15, 0, -s * 0.4);
    g.bezierCurveTo(s * 0.8, -s * 1.15, s * 1.5, -s * 0.1, 0, s * 0.9);
  },
  flame: (g, s) => {
    g.moveTo(0, -s * 1.5);
    g.bezierCurveTo(s * 0.3, -s * 0.7, s, -s * 0.2, s * 0.7, s * 0.5);
    g.bezierCurveTo(s * 0.5, s, -s * 0.5, s, -s * 0.7, s * 0.5);
    g.bezierCurveTo(-s * 0.9, 0, -s * 0.1, -s * 0.4, 0, -s * 1.5);
  },
  drop: (g, s) => {
    g.moveTo(0, -s * 1.3);
    g.bezierCurveTo(s * 0.4, -s * 0.5, s * 0.75, 0, s * 0.6, s * 0.4);
    g.arc(0, s * 0.35, s * 0.6, 0.1, Math.PI - 0.1);
    g.bezierCurveTo(-s * 0.75, 0, -s * 0.4, -s * 0.5, 0, -s * 1.3);
  },
  star: (g, s) => {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU - Math.PI / 2;
      const r = i % 2 ? s * 0.45 : s * 1.1;
      i ? g.lineTo(Math.cos(a) * r, Math.sin(a) * r) : g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath();
  },
  flake: (g, s) => {
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI;
      const [x, y] = [Math.cos(a), Math.sin(a)];
      const t = s * 0.13;
      (g.moveTo(x * s - y * t, y * s + x * t), g.lineTo(-x * s - y * t, -y * s + x * t), g.lineTo(-x * s + y * t, -y * s - x * t), g.lineTo(x * s + y * t, y * s - x * t), g.closePath());
    }
  },
  petal: (g, s) => (g.moveTo(0, -s), g.quadraticCurveTo(s, 0, 0, s), g.quadraticCurveTo(-s, 0, 0, -s)),
  leaf: (g, s) => (g.moveTo(-s, 0), g.quadraticCurveTo(0, -s * 0.9, s, 0), g.quadraticCurveTo(0, s * 0.9, -s, 0)),
  spark: (g, s) => {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      const r = i % 2 ? s * 0.22 : s * 1.2;
      i ? g.lineTo(Math.cos(a) * r, Math.sin(a) * r) : g.moveTo(r, 0);
    }
    g.closePath();
  },
  coin: (g, s) => (g.ellipse(0, 0, s * 0.75, s, 0, 0, TAU), g.rect(-s * 0.12, -s * 0.55, s * 0.24, s * 1.1)),
  dust: (g, s) => g.arc(0, 0, s * 0.45, 0, TAU),
  shard: (g, s) => (g.moveTo(-s * 0.7, -s * 0.4), g.lineTo(s, -s * 0.1), g.lineTo(-s * 0.2, s * 0.8), g.closePath()),
  ring: (g, s) => g.arc(0, 0, s, 0, TAU),
};
const KINDS = {
  heart: { vy: -85, vx: 50, life: 2, s: 11, sway: 26 },
  flame: { vy: -120, vx: 16, life: 0.95, s: 12, spin: 0, wait: 0.6, c: 0 },
  drop: { vy: 30, vx: 8, g: 420, life: 1.3, s: 8, low: 1, wait: 0.8, c: 0 },
  star: { vy: -40, vx: 110, life: 1.7, s: 9, g: 26 },
  flake: { vy: 34, vx: 30, life: 2.6, s: 9, sway: 28, wait: 0.7 },
  petal: { vy: 40, vx: 60, life: 2.4, s: 11, sway: 40 },
  leaf: { vy: 46, vx: 70, life: 2.4, s: 12, sway: 46 },
  spark: { vy: -30, vx: 170, life: 0.9, s: 10, wait: 0.15 },
  coin: { vy: -230, vx: 100, g: 560, life: 1.5, s: 10, spin: 4, wait: 0.25 },
  bubble: { vy: -70, vx: 24, life: 2.1, s: 11, sway: 24 },
  note: { vy: -75, vx: 60, life: 1.9, s: 11, sway: 22 },
  dust: { vy: -26, vx: 90, life: 1.1, s: 7, wait: 0.12 },
  shard: { vy: -90, vx: 210, g: 620, life: 1.2, s: 11, spin: 7, wait: 0.05 },
  zed: { vy: -38, vx: 26, life: 2.6, s: 9, sway: 14, wait: 1 },
};
