// The stage director: decides where, how big and in what style the words of a line appear on the screen.
// Pure logic (no page, no app), so it can be tested. Positions are in screen pixels.

import { rtl } from './lyricsync.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** Small repeatable random generator, so a line looks the same if it's drawn again. */
export function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * How occupied every part of the screen is: 0 empty .. 1 full of detail or moving, 9 off limits.
 * scene: { cols, rows, d (detail), m (movement) } with 0..255 values; w, h: screen size.
 * avoid: rects nobody may cover (the mini player), inset: menu bar / Dock, cursor: { x, y }.
 */
export function costMap(scene, { w, h, avoid = [], inset = { l: 0, t: 0, r: 0, b: 0 }, cursor = null, art = false }) {
  const { cols, rows } = scene;
  const cw = w / cols;
  const ch = h / rows;
  const raw = new Float32Array(cols * rows);
  for (let i = 0; i < raw.length; i++) raw[i] = Math.min(1, scene.d[i] / 255 + (scene.m[i] / 255) * 1.4);
  // games and films: painted detail and things moving are fine to cover, text and buttons still aren't
  if (art) for (let i = 0; i < raw.length; i++) raw[i] = Math.max(0, Math.min(1, (scene.d[i] / 255 - 0.2) * 1.45));
  const c = new Float32Array(cols * rows);
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      // a little of the neighbours, so words keep some distance
      let v = raw[y * cols + x];
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < cols && ny < rows) v = Math.max(v, raw[ny * cols + nx] * 0.55);
      }
      const px = (x + 0.5) * cw;
      const py = (y + 0.5) * ch;
      if (cursor) v += 0.9 * Math.max(0, 1 - Math.hypot(px - cursor.x, py - cursor.y) / 130);
      if (px < inset.l || px > w - inset.r || py < inset.t || py > h - inset.b) v = 9;
      for (const a of avoid) if (px > a.x - cw && px < a.x + a.w + cw && py > a.y - ch && py < a.y + a.h + ch) v = 9;
      c[y * cols + x] = v;
    }
  // brightness per cell, to keep words from standing half on white, half on black
  let l = null;
  if (scene.rgb) {
    l = new Float32Array(cols * rows);
    for (let i = 0; i < l.length; i++) l[i] = (0.2126 * scene.rgb[i * 3] + 0.7152 * scene.rgb[i * 3 + 1] + 0.0722 * scene.rgb[i * 3 + 2]) / 255;
  }
  return { cols, rows, cw, ch, w, h, v: c, l, inset };
}

/** How much the brightness varies under a rect (0 even .. 0.5 half white, half black). */
export function patchy(map, r) {
  if (!map.l) return 0;
  let s = 0;
  let q = 0;
  let n = 0;
  for (let y = Math.max(0, Math.floor(r.y / map.ch)); y < Math.min(map.rows, Math.ceil((r.y + r.h) / map.ch)); y++)
    for (let x = Math.max(0, Math.floor(r.x / map.cw)); x < Math.min(map.cols, Math.ceil((r.x + r.w) / map.cw)); x++) {
      const v = map.l[y * map.cols + x];
      s += v;
      q += v * v;
      n++;
    }
  return n ? Math.sqrt(Math.max(0, q / n - (s / n) ** 2)) : 0;
}

/** Average occupancy under a rect. */
export function busyness(map, r) {
  let s = 0;
  let n = 0;
  for (let y = Math.max(0, Math.floor(r.y / map.ch)); y < Math.min(map.rows, Math.ceil((r.y + r.h) / map.ch)); y++)
    for (let x = Math.max(0, Math.floor(r.x / map.cw)); x < Math.min(map.cols, Math.ceil((r.x + r.w) / map.cw)); x++) ((s += map.v[y * map.cols + x]), n++);
  return n ? s / n : 9;
}

/** The biggest empty rectangles, largest first (areas where occupancy stays below `limit`). */
export function freeRects(map, limit, { minW = 160, minH = 40, max = 10 } = {}) {
  const { cols, rows, cw, ch } = map;
  const up = new Int16Array(cols);
  const all = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) up[x] = map.v[y * cols + x] <= limit ? up[x] + 1 : 0;
    const st = [];
    for (let x = 0; x <= cols; x++) {
      const hgt = x < cols ? up[x] : 0;
      let from = x;
      while (st.length && st[st.length - 1].h > hgt) {
        const t = st.pop();
        const r = { x: t.x * cw, y: (y - t.h + 1) * ch, w: (x - t.x) * cw, h: t.h * ch };
        if (r.w >= minW && r.h >= minH) all.push(r);
        from = t.x;
      }
      if (hgt && (!st.length || st[st.length - 1].h < hgt)) st.push({ x: from, h: hgt });
    }
  }
  all.sort((a, b) => b.w * b.h - a.w * a.h);
  const out = [];
  for (const r of all) {
    if (out.length >= max) break;
    const same = out.some((o) => {
      const ix = Math.max(0, Math.min(o.x + o.w, r.x + r.w) - Math.max(o.x, r.x));
      const iy = Math.max(0, Math.min(o.y + o.h, r.y + r.h) - Math.max(o.y, r.y));
      return ix * iy > 0.55 * r.w * r.h;
    });
    if (!same) out.push(r);
  }
  return out;
}

/** The room a word really takes: tilted, and swollen by a held note or a beat. */
export function outer(it) {
  const a = Math.abs(((it.rot || 0) * Math.PI) / 180);
  const w = (it.w * Math.cos(a) + it.h * Math.sin(a)) * 1.16 + 6;
  const h = (it.w * Math.sin(a) + it.h * Math.cos(a)) * 1.16 + 4;
  return { x: it.x + it.w / 2 - w / 2, y: it.y + it.h / 2 - h / 2, w, h };
}
/** The part of the screen words may use (inside the menu bar and Dock, off the very edge). */
export const safeArea = (w, h, inset) => ({ l: (inset?.l || 0) + 10, t: (inset?.t || 0) + 8, r: w - (inset?.r || 0) - 10, b: h - (inset?.b || 0) - 10 });
/** Bring a whole line back inside: smaller if it has to be, then moved. fixed: it can't move (it stands on a window). */
export function keepInside(items, area, fixed) {
  const os = items.map(outer);
  const x0 = Math.min(...os.map((o) => o.x));
  const y0 = Math.min(...os.map((o) => o.y));
  const x1 = Math.max(...os.map((o) => o.x + o.w));
  const y1 = Math.max(...os.map((o) => o.y + o.h));
  if (x0 >= area.l && y0 >= area.t && x1 <= area.r && y1 <= area.b) return items;
  if (fixed) return null;
  const k = Math.min(1, (area.r - area.l - 1) / (x1 - x0), (area.b - area.t - 1) / (y1 - y0)) * 0.999;
  const nx = clamp(x0, area.l, Math.max(area.l, area.r - (x1 - x0) * k));
  const ny = clamp(y0, area.t, Math.max(area.t, area.b - (y1 - y0) * k));
  // (the few fixed pixels in outer() don't shrink with the words, so go round again if needed)
  const out = items.map((it) => ({ ...it, x: nx + (it.x - x0) * k, y: ny + (it.y - y0) * k, w: it.w * k, h: it.h * k, size: it.size * k }));
  return k < 0.998 && !items.again ? keepInside(Object.assign(out, { again: true }), area) : out;
}

const LINE = 1.08; // line height
const GAP = 0.26; // space between words

/** Fit words into rows inside a box: every row as big as it can be, like a poster. width(word) is at size 1. */
export function poster(words, width, box, { max, min, spread = 1.9 }) {
  const ws = words.map(width);
  const n = words.length;
  let best = null;
  for (let k = 1; k <= Math.min(n, 5); k++) {
    // split into k rows of similar length, keeping the order
    const total = ws.reduce((a, b) => a + b + GAP, -GAP);
    const rows = [];
    let row = [];
    let acc = 0;
    for (let i = 0; i < n; i++) {
      const left = n - i;
      const need = k - rows.length;
      if (row.length && rows.length < k - 1 && (acc + ws[i] / 2 > total / k || left < need)) (rows.push(row), (row = []), (acc = 0));
      row.push(i);
      acc += ws[i] + GAP;
    }
    rows.push(row);
    const len = rows.map((r) => r.reduce((a, i) => a + ws[i] + GAP, -GAP));
    let sizes = len.map((l) => Math.min(max, box.w / l));
    const lo = Math.min(...sizes);
    sizes = sizes.map((s) => Math.min(s, lo * spread));
    const tall = sizes.reduce((a, s) => a + s * LINE, 0);
    if (tall > box.h) sizes = sizes.map((s) => (s * box.h) / tall);
    const small = Math.min(...sizes);
    const area = sizes.reduce((a, s, i) => a + s * s * len[i], 0);
    const score = small * 1.2 + Math.sqrt(area) * 0.35;
    if (!best || score > best.score) best = { score, rows, sizes, len, small };
  }
  if (!best || best.small < min) return null;
  const h = best.sizes.reduce((a, s) => a + s * LINE, 0);
  const w = Math.max(...best.sizes.map((s, i) => s * best.len[i]));
  return { ...best, w, h };
}
/** Turn poster rows into word positions. align: 0 left .. 1 right. */
function place(p, width, words, x0, y0, boxW, align) {
  const out = [];
  let y = y0;
  p.rows.forEach((r, k) => {
    const s = p.sizes[k];
    let x = x0 + (boxW - s * p.len[k]) * align;
    for (const i of r) {
      const w = width(words[i]) * s;
      out.push({ i, x, y, w, h: s * LINE, size: s, rot: 0 });
      x += w + GAP * s;
    }
    y += s * LINE;
  });
  return out;
}

/** All the ways a line can stand on the screen (names for the editor; several can be switched off there). */
export const LAYOUTS = {
  poster: 'Poster', scatter: 'Scattered', spread: 'In groups', spray: 'All over', giant: 'One by one', wave: 'Wave', perch: 'On your windows', peek: 'From behind windows',
  hero: 'One big word', tower: 'Tower', stairs: 'Stairs', arch: 'Arch', badge: 'Badge', snake: 'Around corners', vortex: 'Swirl', cone: 'Coming closer', pile: 'Falling pile', edge: 'Along the edge',
};
const overlaps = (a, b, pad = 0) => a.x < b.x + b.w - pad && a.x + a.w - pad > b.x && a.y < b.y + b.h - pad && a.y + a.h - pad > b.y;
const chunks = (words, k) => {
  // cut a line into k parts, preferably after a comma
  const n = words.length;
  const cuts = [];
  for (let c = 1; c < k; c++) {
    const ideal = (n * c) / k;
    let b = -1;
    for (let i = (cuts[cuts.length - 1] || 0) + 1; i < n; i++) {
      const v = -Math.abs(i - ideal) + (/[,.;:!?…]$/.test(words[i - 1]) ? 1.6 : 0);
      if (b < 0 || v > b.v) b = { i, v };
    }
    if (b.i) cuts.push(b.i);
  }
  const at = [0, ...cuts, n];
  return at.slice(1).map((e, i) => Array.from({ length: e - at[i] }, (_, j) => at[i] + j)).filter((c) => c.length);
};

const mirrorMap = (map) => {
  const flip = (a) => {
    if (!a) return a;
    const out = new a.constructor(a.length);
    for (let y = 0; y < map.rows; y++) for (let x = 0; x < map.cols; x++) out[y * map.cols + x] = a[y * map.cols + map.cols - 1 - x];
    return out;
  };
  return { ...map, v: flip(map.v), l: flip(map.l), inset: map.inset && { ...map.inset, l: map.inset.r, r: map.inset.l } };
};
/** One line, laid out in its own reading direction (Arabic, Hebrew: everything mirrored). */
export function layoutLine(o) {
  if (!rtl(o.words.join(' '))) return layoutLTR(o);
  const W = o.map.w;
  const r = layoutLTR({ ...o, map: mirrorMap(o.map), windows: (o.windows || []).map((w) => ({ ...w, x: W - w.x - w.w })), last: o.last && { ...o.last, x: W - o.last.x } });
  return { ...r, x: W - r.x, items: r.items.map((it) => ({ ...it, x: W - it.x - it.w, rot: -(it.rot || 0), ...(it.clip ? { clip: -it.clip } : {}) })) };
}

/**
 * Lay out one line.
 * words, durs (seconds each word is held), width(word): width at font size 1, map: from costMap,
 * windows: [{x,y,w,h}] front to back, energy 0..1, chorus, last: { mode, x, y } of the previous line,
 * max / min: font sizes, bold: 'empty' (only free space) | 'anywhere',
 * allow: which layouts may be used (null: all), one: one word at a time, star: the word that matters most (-1: none), taste: { layout: weight } for this song.
 * Returns { mode, items: [{ i, x, y, w, h, size, rot, anim, solo?, clip? }], x, y }.
 */
function layoutLTR({ words, durs, width, map, windows = [], energy = 0.5, chorus = false, last = null, max = 150, min = 24, bold = 'anywhere', seed = 1, allow = null, one = false, star = -1, taste = null }) {
  const R = rng(seed);
  for (let i = 0; i < 3; i++) R();
  const n = words.length;
  const big = max * clamp(0.62 + energy * 0.3 + (chorus ? 0.2 : 0), 0.6, 1.12);
  const margin = 14;
  const fit = (r) => ({ x: r.x + margin, y: r.y + margin / 2, w: r.w - margin * 2, h: r.h - margin });
  // look in truly empty space first, then accept busier places if there's nowhere to go
  const limits = bold === 'empty' ? [0.1, 0.18, 0.28, 0.45] : [0.16, 0.28, 0.45, 0.7];
  let rects = [];
  let limit = limits[0];
  for (limit of limits) {
    rects = freeRects(map, limit).map(fit);
    const good = rects.filter((r) => poster(words, width, r, { max: big, min: Math.max(min, 30) }));
    if (good.length) break;
  }
  const crowded = limit >= 0.45 || !rects.length;
  if (!rects.length) {
    // nothing free at all: the calmest band across the screen
    const hBand = clamp(min * 3.4, 90, map.h * 0.2);
    let b = null;
    for (let y = map.ch; y < map.h - hBand; y += map.ch) {
      const r = { x: map.w * 0.12, y, w: map.w * 0.76, h: hBand };
      const v = busyness(map, r);
      if (!b || v < b.v) b = { ...r, v };
    }
    rects = [b];
  }
  const far = (r) => (last ? Math.min(1, Math.hypot(r.x + r.w / 2 - last.x, r.y + r.h / 2 - last.y) / (map.w * 0.5)) : 0.5);
  const rank = (list, f) => [...list].map((r) => ({ r, v: f(r) + R() * 0.35 })).sort((a, b) => b.v - a.v).map((x) => x.r);
  const areaScore = (r) => Math.min(1, (r.w * r.h) / (map.w * map.h * 0.3));
  // a spot for something of size w x h inside a free area: anywhere in it, not always the middle
  const spot = (r, w, h) => ({ x: r.x + (r.w - w) * clamp(0.5 + (R() - 0.5) * 1.1, 0, 1), y: r.y + (r.h - h) * clamp(0.5 + (R() - 0.5) * 1.1, 0, 1) });

  const makers = {
    // a poster: rows of different sizes, tightly stacked
    poster() {
      for (const r of rank(rects, (q) => areaScore(q) + far(q) * 0.6)) {
        const box = { ...r, w: Math.min(r.w, map.w * 0.62), h: Math.min(r.h, map.h * 0.55) };
        const p = poster(words, width, box, { max: big, min });
        if (!p) continue;
        const s = spot(r, p.w, p.h);
        const al = [0, 0.5, 1][Math.floor(R() * 3)];
        const anim = ['rise', 'slam', 'letters'][Math.floor(R() * 3)];
        return place(p, width, words, s.x, s.y, p.w, al).map((it) => ({ ...it, anim }));
      }
    },
    // words tumble out loosely, each its own size and angle
    scatter() {
      for (const r of rank(rects, (q) => areaScore(q) * 1.3 + far(q) * 0.5)) {
        if (r.h < 130 || r.w < 380) continue;
        const box = { ...r, w: Math.min(r.w, map.w * 0.7), h: Math.min(r.h, map.h * 0.6) };
        const p = poster(words, (w) => width(w) * 1.3 + 0.2, { w: box.w, h: box.h * 0.8 }, { max: big * 1.1, min: min * 1.25, spread: 1.4 });
        if (!p) continue;
        const s = spot(r, p.w, Math.min(r.h, p.h * 1.25));
        const base = place({ ...p, sizes: p.sizes }, (w) => width(w) * 1.3 + 0.2, words, s.x, s.y, p.w, R());
        const stretch = Math.min(1.25, r.h / p.h);
        return base.map((it) => {
          const size = it.size * (0.72 + R() * 0.28);
          const w = width(words[it.i]) * size;
          const y = s.y + (it.y - s.y) * stretch;
          return { ...it, size, w, h: size * LINE, x: it.x + (it.w - w) * R(), y: y + (it.h * stretch - size * LINE) * R(), rot: (R() - 0.5) * 13, anim: 'pop' };
        });
      }
    },
    // the line jumps across the screen, a few words in each place
    spread() {
      const k = clamp(Math.round(n / 2.6), 2, 3);
      const cs = chunks(words, k);
      if (cs.length < 2) return;
      // enough separate places? cut the big ones up
      let spots = rects.flatMap((r) => {
        const nx = r.w > map.w * 0.5 ? 2 : 1;
        const ny = r.h > map.h * 0.42 ? 2 : 1;
        return Array.from({ length: nx * ny }, (_, i) => ({ x: r.x + ((i % nx) * r.w) / nx + 8, y: r.y + (Math.floor(i / nx) * r.h) / ny + 6, w: r.w / nx - 16, h: r.h / ny - 12 }));
      });
      spots = spots.filter((r) => r.w > 150 && r.h > min * LINE);
      const got = [];
      for (const r of rank(spots, (q) => areaScore(q) + far(q) * 0.4)) {
        if (got.length === cs.length) break;
        if (!got.some((g) => overlaps(g, r, 4))) got.push(r);
      }
      if (got.length < cs.length) return;
      got.sort((a, b) => a.y + a.h / 2 + (a.x + a.w / 2) * 0.45 - (b.y + b.h / 2) - (b.x + b.w / 2) * 0.45); // reading order
      const out = [];
      for (let c = 0; c < cs.length; c++) {
        const part = cs[c].map((i) => words[i]);
        const p = poster(part, width, { w: Math.min(got[c].w, map.w * 0.4), h: got[c].h }, { max: big * 0.95, min });
        if (!p) return;
        const s = spot(got[c], p.w, p.h);
        const anim = ['pop', 'slam', 'rise'][Math.floor(R() * 3)];
        for (const it of place(p, width, part, s.x, s.y, p.w, R())) out.push({ ...it, i: cs[c][it.i], anim, part: c });
      }
      return out;
    },
    // every word finds its own place, hopping across the whole screen
    spray() {
      const total = rects.reduce((a, r) => a + r.w * r.h, 0);
      const out = [];
      let px = null;
      let py = null;
      for (let i = 0; i < n; i++) {
        let best = null;
        for (let k = 0; k < 60; k++) {
          let a = R() * total;
          const r = rects.find((q) => (a -= q.w * q.h) <= 0) || rects[0];
          const size = Math.min(big * (0.55 + R() * 0.65), (r.h * 0.9) / LINE, (r.w * 0.9) / width(words[i]));
          if (size < min * 1.3) continue;
          const it = { i, w: width(words[i]) * size, h: size * LINE, size, rot: (R() - 0.5) * 16, anim: ['pop', 'slam', 'letters'][Math.floor(R() * 3)] };
          it.x = r.x + (r.w - it.w) * R();
          it.y = r.y + (r.h - it.h) * R();
          if (out.some((o) => overlaps(o, it, -10))) continue;
          const cx = it.x + it.w / 2;
          const cy = it.y + it.h / 2;
          // far enough to feel like a jump, near enough for the eye to follow
          const d = px == null ? 340 : Math.hypot(cx - px, cy - py);
          // keep the reading direction: going back left on the same height would read the wrong way round
          const wrong = px != null && cx < px && cy < py + it.h * 0.7 ? 90 + (cy < py ? 40 : 0) : 0;
          const v = size * 0.9 - Math.abs(d - 340) * 0.22 + R() * 30 - wrong - patchy(map, it) * 400;
          if (!best || v > best.v) best = { it, v, cx, cy };
        }
        if (!best) return;
        out.push(best.it);
        px = best.cx;
        py = best.cy;
      }
      return out;
    },
    // one word at a time, as big as it gets
    giant() {
      for (const r of rank(rects, (q) => areaScore(q) * 1.4 + far(q) * 0.3)) {
        if (r.w < 320 || r.h < 100) continue;
        const cx = r.x + r.w / 2;
        const cy = r.y + r.h / 2;
        const items = words.map((w, i) => {
          const size = Math.min(max * 1.7, (r.h * 0.86) / LINE, (Math.min(r.w, map.w * 0.7) * 0.82) / width(w));
          const ww = width(w) * size;
          return { i, x: cx - ww / 2, y: cy - (size * LINE) / 2, w: ww, h: size * LINE, size, rot: (R() - 0.5) * 5, anim: i % 2 ? 'slam' : 'pop', solo: true };
        });
        if (Math.min(...items.map((x) => x.size)) >= min * 1.8) return items;
      }
    },
    // words ride a curve
    wave() {
      const total = words.reduce((a, w) => a + width(w) + GAP * 1.3, 0);
      for (const r of rank(rects, (q) => q.w / map.w + far(q) * 0.4)) {
        const size = Math.min(big * 0.8, (Math.min(r.w, map.w * 0.86) * 0.96) / total, r.h / 2.3);
        if (size < min) continue;
        const amp = Math.min((r.h - size * LINE) / 2, size * 0.9);
        const wide = total * size;
        const s = spot(r, wide, size * LINE + amp * 2);
        const turn = R() * Math.PI * 2;
        const dir = R() < 0.5 ? 1 : -1;
        let x = s.x;
        return words.map((w, i) => {
          const ww = width(w) * size;
          const a = turn + ((x + ww / 2 - s.x) / wide) * Math.PI * 1.7 * dir;
          const it = { i, x, y: s.y + amp + Math.sin(a) * amp, w: ww, h: size * LINE, size, rot: Math.cos(a) * dir * Math.min(12, (amp / wide) * 300), anim: 'rise' };
          x += ww + GAP * 1.3 * size;
          return it;
        });
      }
    },
    // the word that matters fills the middle, the rest stands small above and below it
    hero() {
      let k = star;
      if (k < 0) for (let i = 0; i < n; i++) if (k < 0 || durs[i] * (0.6 + words[i].length * 0.08) > durs[k] * (0.6 + words[k].length * 0.08)) k = i;
      for (const r of rank(rects, (q) => areaScore(q) * 1.4 + far(q) * 0.4)) {
        const W = Math.min(r.w, map.w * 0.62);
        const size = Math.min(max * 1.35, W / width(words[k]), r.h * 0.5);
        if (size < min * 2) continue;
        const w0 = width(words[k]) * size;
        const small = clamp(size * 0.3, min * 0.8, max * 0.36);
        const rowsOf = (from, to) => {
          const rows = [];
          let row = [];
          let len = 0;
          for (let i = from; i < to; i++) {
            const w = width(words[i]) * small;
            if (row.length && len + w > Math.max(w0, W * 0.6)) (rows.push(row), (row = []), (len = 0));
            row.push(i);
            len += w + GAP * small;
          }
          if (row.length) rows.push(row);
          return rows;
        };
        const above = rowsOf(0, k);
        const below = rowsOf(k + 1, n);
        const H = (above.length + below.length) * small * LINE * 1.06 + size * LINE;
        const all = Math.max(w0, ...[...above, ...below].map((q) => q.reduce((a, i) => a + width(words[i]) * small + GAP * small, -GAP * small)));
        if (H > r.h || all > r.w) continue;
        const s = spot(r, all, H);
        const out = [];
        let y = s.y;
        const put = (q, al) => {
          const len = q.reduce((a, i) => a + width(words[i]) * small + GAP * small, -GAP * small);
          let x = s.x + (all - w0) / 2 + (w0 - len) * al;
          x = clamp(x, s.x, s.x + all - len);
          for (const i of q) (out.push({ i, x, y, w: width(words[i]) * small, h: small * LINE, size: small, rot: 0, anim: 'rise' }), (x += width(words[i]) * small + GAP * small));
          y += small * LINE * 1.06;
        };
        above.forEach((q) => put(q, 0.04));
        out.push({ i: k, x: s.x + (all - w0) / 2, y, w: w0, h: size * LINE, size, rot: 0, anim: 'slam', hero: true });
        y += size * LINE;
        below.forEach((q) => put(q, 0.96));
        return out;
      }
    },
    // one word per row, all exactly as wide: a block of type
    tower() {
      for (const r of rank(rects, (q) => areaScore(q) + q.h / map.h + far(q) * 0.4)) {
        const inv = words.reduce((a, w) => a + 1 / width(w), 0);
        let W = Math.min(r.w, map.w * 0.4, r.h / (inv * LINE * 0.96));
        const cap = Math.min(...words.map(width)); // very short words ("I") would get gigantic
        W = Math.min(W, big * 1.5 * cap);
        const sizes = words.map((w) => W / width(w));
        if (Math.min(...sizes) < min) continue;
        const H = sizes.reduce((a, q) => a + q * LINE * 0.96, 0);
        const s = spot(r, W, H);
        let y = s.y;
        return words.map((w, i) => {
          const it = { i, x: s.x, y, w: W, h: sizes[i] * LINE, size: sizes[i], rot: 0, anim: i % 2 ? 'slam' : 'rise' };
          y += sizes[i] * LINE * 0.96;
          return it;
        });
      }
    },
    // every word a step further down (or up)
    stairs() {
      const up = R() < 0.35;
      for (const r of rank(rects, (q) => areaScore(q) + far(q) * 0.5)) {
        const run = words.reduce((a, w, i) => a + width(w) * (i < n - 1 ? 0.82 : 1), 0);
        const size = Math.min(big * 0.85, r.w / run, r.h / (n * 0.98 + 0.2));
        if (size < min) continue;
        const s = spot(r, run * size, (n * 0.98 + 0.1) * size);
        let x = s.x;
        return words.map((w, i) => {
          const it = { i, x, y: s.y + (up ? n - 1 - i : i) * size * 0.98, w: width(w) * size, h: size * LINE, size, rot: 0, anim: 'pop' };
          x += width(w) * size * 0.82;
          return it;
        });
      }
    },
    // over one arch, like a rainbow
    arch() {
      const total = words.reduce((a, w) => a + width(w) + GAP * 1.2, 0);
      for (const r of rank(rects, (q) => areaScore(q) + q.w / map.w + far(q) * 0.3)) {
        // an arc of 130 degrees: how big may the letters be?
        const A = 2.27;
        const size = Math.min(big * 0.8, (Math.min(r.w, map.w * 0.7) * 0.94) / ((total / A) * 2 * Math.sin(A / 2) + 1.2), r.h / ((total / A) * (1 - Math.cos(A / 2)) + 2.2));
        if (size < min) continue;
        const rad = (total * size) / A;
        const wide = 2 * rad * Math.sin(A / 2) + size;
        const high = rad * (1 - Math.cos(A / 2)) + size * 1.8;
        const s = spot(r, wide, high);
        const cx = s.x + wide / 2;
        const cy = s.y + size * 0.9 + rad;
        let a = -A / 2;
        return words.map((w, i) => {
          const ww = width(w) * size;
          const mid = a + ww / 2 / rad;
          a += (ww + GAP * 1.2 * size) / rad;
          return { i, x: cx + Math.sin(mid) * rad - ww / 2, y: cy - Math.cos(mid) * rad - (size * LINE) / 2, w: ww, h: size * LINE, size, rot: (mid * 180) / Math.PI, anim: 'pop', own: true };
        });
      }
    },
    // round like a badge: the first half over the top, the second half along the bottom
    badge() {
      const [top, low] = chunks(words, 2);
      if (!low) return;
      const len = (q) => q.reduce((a, i) => a + width(words[i]) + GAP * 1.2, 0);
      const longest = Math.max(len(top), len(low));
      for (const r of rank(rects, (q) => Math.min(q.w, q.h) / map.h + far(q) * 0.3)) {
        const D = Math.min(r.w, r.h, map.h * 0.62);
        const size = Math.min(big * 0.62, D / 2 / (longest / 2.5 + 0.95));
        if (size < min) continue;
        const rad = Math.max(size * 1.9, (longest * size) / 2.5);
        const s = spot(r, (rad + size) * 2, (rad + size) * 2);
        const cx = s.x + rad + size;
        const cy = s.y + rad + size;
        const out = [];
        for (const [q, dir] of [[top, 1], [low, -1]]) {
          let a = (-len(q) * size) / rad / 2 + (GAP * 0.6 * size) / rad;
          for (const i of q) {
            const ww = width(words[i]) * size;
            const mid = a + ww / 2 / rad;
            a += (ww + GAP * 1.2 * size) / rad;
            out.push({ i, x: cx + Math.sin(mid) * rad - ww / 2, y: cy - dir * Math.cos(mid) * rad - (size * LINE) / 2, w: ww, h: size * LINE, size, rot: (dir * mid * 180) / Math.PI, anim: 'pop', own: true });
          }
        }
        return out;
      }
    },
    // the line turns corners: across, down, across, down
    snake() {
      const step = words.map(width);
      let W = 0;
      let H = 1;
      words.forEach((_, i) => (i % 2 ? (H += step[i] + GAP * 0.4) : (W += step[i] + (i ? GAP * 0.4 : 0))));
      if (n % 2 === 0) W += 0.2;
      for (const r of rank(rects, (q) => areaScore(q) * 1.2 + far(q) * 0.4)) {
        const size = Math.min(big * 0.8, r.w / (W + 0.3), r.h / (H + 0.3));
        if (size < min) continue;
        const s = spot(r, W * size, H * size);
        let x = s.x; // the pen: left edge of the next word across, or the top of the next one down
        let y = s.y;
        return words.map((w, i) => {
          const ww = step[i] * size;
          const hh = size * LINE;
          if (i % 2 === 0) {
            const it = { i, x, y, w: ww, h: hh, size, rot: 0, anim: 'whip', own: true };
            x += ww - size * 0.96; // the next one hangs under its last letter
            y += size * 1.02;
            return it;
          }
          const it = { i, x: x + (size * 0.96) / 2 - ww / 2, y: y + ww / 2 - hh / 2, w: ww, h: hh, size, rot: 90, anim: 'whip', own: true };
          x += size * 1.02;
          y += ww - size * 0.96;
          return it;
        });
      }
    },
    // words swirl outward from the middle, growing
    vortex() {
      for (const r of rank(rects, (q) => areaScore(q) * 1.4 + far(q) * 0.3)) {
        if (r.w < 380 || r.h < 240) continue;
        const cx = r.x + r.w / 2;
        const cy = r.y + r.h / 2;
        const turn = R() * 6.28;
        for (let k = 1; k > 0.45; k -= 0.12) {
          const out = [];
          for (let i = 0; i < n; i++) {
            const size = big * k * (0.42 + (0.5 * i) / Math.max(1, n - 1));
            const w = width(words[i]) * size;
            // go round until it touches nothing
            for (let t = i ? 0.3 : 0; t < 60; t += 0.16) {
              const a = turn + t;
              const it = { i, x: cx + Math.cos(a) * t * r.w * 0.012 - w / 2, y: cy + Math.sin(a) * t * r.h * 0.017 - (size * LINE) / 2, w, h: size * LINE, size, rot: (R() - 0.5) * 7, anim: 'pop' };
              if (it.x < r.x || it.y < r.y || it.x + w > r.x + r.w || it.y + it.h > r.y + r.h) continue;
              if (out.some((o) => overlaps(o, it, -4))) continue;
              out.push(it);
              break;
            }
            if (out.length <= i) break;
          }
          if (out.length === n && out[0].size >= min * 0.9) return out;
        }
      }
    },
    // small and far away at the top, big and close at the bottom
    cone() {
      const k = Math.min(n, n > 6 ? 4 : 3);
      const rows = chunks(words, k);
      if (rows.length < 2) return;
      const len = rows.map((q) => q.reduce((a, i) => a + width(words[i]) + GAP, -GAP));
      for (const r of rank(rects, (q) => areaScore(q) * 1.3 + far(q) * 0.3)) {
        const W = Math.min(r.w, map.w * 0.66);
        const m = rows.length;
        let sizes = rows.map((_, j) => Math.min((W * (0.34 + (0.66 * j) / (m - 1))) / len[j], big * (0.42 + (0.78 * j) / (m - 1))));
        for (let j = m - 2; j >= 0; j--) sizes[j] = Math.min(sizes[j], sizes[j + 1] * 0.86);
        const H = sizes.reduce((a, q) => a + q * LINE, 0);
        const f = Math.min(1, r.h / H);
        sizes = sizes.map((q) => q * f);
        if (sizes[0] < min * 0.75) continue;
        const s = spot(r, W, H * f);
        const out = [];
        let y = s.y;
        rows.forEach((q, j) => {
          let x = s.x + (W - len[j] * sizes[j]) / 2;
          for (const i of q) (out.push({ i, x, y, w: width(words[i]) * sizes[j], h: sizes[j] * LINE, size: sizes[j], rot: 0, anim: 'zoom' }), (x += (width(words[i]) + GAP) * sizes[j]));
          y += sizes[j] * LINE;
        });
        return out;
      }
    },
    // words drop and pile up on the floor of an empty area
    pile() {
      const area = safeArea(map.w, map.h, map.inset);
      for (const r of rank(rects, (q) => areaScore(q) + ((q.y + q.h) / map.h) * 1.4)) {
        if (r.w < 300 || r.h < 140) continue;
        const floor = Math.min(r.y + r.h, area.b - 6);
        const W = Math.min(r.w, map.w * 0.5);
        const x0 = r.x + (r.w - W) * R();
        const out = [];
        for (let i = 0; i < n; i++) {
          const size = Math.min(big * (0.5 + R() * 0.35), (W * 0.8) / width(words[i]));
          const w = width(words[i]) * size;
          const h = size * LINE;
          let best = null;
          for (let k = 0; k < 14; k++) {
            const x = x0 + (W - w) * R();
            // what it would land on
            let y = floor - h;
            for (const o of out) if (x < o.x + o.w - 6 && x + w - 6 > o.x) y = Math.min(y, o.y - h + size * 0.1);
            const v = y + R() * size * 0.5;
            if (!best || v > best.v) best = { v, x, y };
          }
          if (best.y < r.y || size < min) return;
          out.push({ i, x: best.x, y: best.y, w, h, size, rot: (R() - 0.5) * 7, anim: 'drop' });
        }
        return out;
      }
    },
    // the line walks along the edge of the screen and round its corner
    edge() {
      const area = safeArea(map.w, map.h, map.inset);
      const total = words.reduce((a, w) => a + width(w) + GAP * 1.4, 0);
      const size = clamp((area.r - area.l) / total, min, Math.min(big * 0.5, map.h * 0.085));
      const hh = size * LINE;
      const across = area.r - area.l - size * 2;
      const tall = area.b - area.t - size * 3;
      const top = [0, (t) => ({ x: area.l + size + t, y: area.t + 10 }), across];
      const bottom = [0, (t) => ({ x: area.l + size + t, y: area.b - hh - 10 }), across];
      // always in reading direction: along the top and down, up and along the top, or along the bottom and up
      const ways = [[top, [90, (t) => ({ x: area.r - hh - 10, y: area.t + size * 1.6 + t }), tall]], [[-90, (t) => ({ x: area.l + 10, y: area.b - size * 1.6 - t }), tall], top], [bottom, [-90, (t) => ({ x: area.r - hh - 10, y: area.b - size * 1.6 - t }), tall]]];
      for (let go = 0, k = Math.floor(R() * 3); go < 3; go++, k = (k + 1) % 3) {
        const out = [];
        let s = 0;
        let t = R() * Math.max(0, ways[k][0][2] - total * size * 0.6);
        for (let i = 0; i < n; i++) {
          const w = width(words[i]) * size;
          if (t + w > ways[k][s][2]) {
            if (s) return;
            s = 1;
            t = 0;
          }
          const [rot, at] = ways[k][s];
          const p = at(t);
          // (a turned word's box is the one it would have lying flat, around the same middle)
          const it = rot === 0 ? { x: p.x, y: p.y } : { x: p.x + hh / 2 - w / 2, y: p.y + (rot > 0 ? w / 2 : -w / 2) - hh / 2 };
          out.push({ i, ...it, w, h: hh, size, rot, anim: 'whip', own: true });
          t += w + GAP * 1.4 * size;
        }
        if (out.every((it) => busyness(map, upright(it)) < Math.max(0.2, limits[1]))) return out;
      }
    },
    // words land on the top edge of one of your windows and stand there
    perch() {
      const total = words.reduce((a, w) => a + width(w) + GAP, -GAP);
      const opts = [];
      windows.slice(0, 5).forEach((win, k) => {
        if (win.w < 260 || win.y < 40) return;
        const size = clamp((Math.min(win.w, map.w * 0.9) - 36) / total, 0, Math.min(big * 0.6, 84));
        if (size < min) return;
        const strip = { x: win.x + 18, y: win.y - size * 0.98, w: win.w - 36, h: size * 0.94 };
        if (strip.x < 8 || strip.x + total * size > map.w - 8) return;
        // the edge must really be visible: no window in front of it
        if (windows.slice(0, k).some((f) => overlaps(f, { x: strip.x, y: win.y - 4, w: strip.w, h: 8 }))) return;
        const busy = busyness(map, strip);
        if (busy < Math.max(0.3, limit)) opts.push({ size, strip, total, v: size - busy * 60 + R() * 20 });
      });
      opts.sort((a, b) => b.v - a.v);
      const o = opts[0];
      if (!o) return;
      let x = o.strip.x + (o.strip.w - o.total * o.size) * R();
      return words.map((w, i) => {
        const ww = width(w) * o.size;
        const it = { i, x, y: o.strip.y, w: ww, h: o.size * LINE, size: o.size, rot: 0, anim: 'drop' };
        x += ww + GAP * o.size;
        return it;
      });
    },
    // words slide out from behind the side of a window
    peek() {
      const opts = [];
      windows.slice(0, 4).forEach((win, k) => {
        for (const side of [1, -1]) {
          const edge = side > 0 ? win.x + win.w : win.x;
          const w = side > 0 ? map.w - edge - 16 : edge - 16;
          const box = { x: side > 0 ? edge + 10 : 16, y: Math.max(win.y + 20, 40), w: Math.min(w - 10, 460), h: Math.min(win.h - 40, map.h * 0.5) };
          if (box.w < 170 || box.h < 90) continue;
          if (side < 0) box.x = edge - 10 - box.w;
          const p = poster(words, width, box, { max: big * 0.8, min });
          if (!p) continue;
          const y = box.y + (Math.min(win.y + win.h, map.h) - 20 - box.y - p.h) * R();
          const at = { x: side > 0 ? box.x : edge - 10 - p.w, y, w: p.w, h: p.h };
          if (at.y + at.h > map.h - 20 || windows.slice(0, k).some((f) => overlaps(f, at))) continue;
          const busy = busyness(map, at);
          if (busy < Math.max(0.3, limit)) opts.push({ p, at, side, v: p.small - busy * 80 + R() * 20 });
        }
      });
      opts.sort((a, b) => b.v - a.v);
      const o = opts[0];
      if (!o) return;
      return place(o.p, width, words, o.at.x, o.at.y, o.p.w, o.side > 0 ? 0 : 1).map((it) => ({ ...it, anim: 'peek', clip: o.side }));
    },
  };

  // a turned word: the box it really covers
  const upright = (it) => (Math.abs(it.rot) > 60 ? { x: it.x + it.w / 2 - it.h / 2, y: it.y + it.h / 2 - it.w / 2, w: it.h, h: it.w } : it);
  // which style suits this moment?
  const slow = durs.length ? durs.reduce((a, b) => a + b, 0) / durs.length : 0.4;
  const want = {
    poster: 1,
    scatter: 0.7 + energy * 0.7,
    spread: n >= 4 ? 1.1 : 0,
    spray: n >= 2 && n <= 9 ? 1.25 + energy * 0.7 - (slow < 0.22 ? 0.7 : 0) : 0,
    giant: n <= 7 && slow > 0.3 ? 0.5 + energy * 0.7 + (chorus ? 0.5 : 0) : 0,
    wave: n >= 3 && n <= 9 ? 0.8 - energy * 0.3 : 0,
    perch: windows.length ? 1.15 + (crowded ? 1 : 0) : 0,
    peek: windows.length && n <= 9 ? 1.05 + (crowded ? 0.6 : 0) : 0,
    hero: n >= 2 && n <= 12 ? 1.1 + (star >= 0 ? 0.6 : 0) + (chorus ? 0.25 : 0) : 0,
    tower: n >= 2 && n <= 6 ? 0.95 + energy * 0.3 : 0,
    stairs: n >= 3 && n <= 7 ? 0.85 : 0,
    arch: n >= 3 && n <= 9 ? 0.95 - energy * 0.2 : 0,
    badge: n >= 4 && n <= 12 ? 0.8 : 0,
    snake: n >= 3 && n <= 7 ? 0.75 + energy * 0.2 : 0,
    vortex: n >= 4 && n <= 12 ? 0.75 + energy * 0.3 : 0,
    cone: n >= 4 ? 0.9 + (chorus ? 0.2 : 0) : 0,
    pile: n >= 2 && n <= 8 ? 0.6 + energy * 0.5 : 0,
    edge: n >= 3 && n <= 12 ? 0.55 : 0,
  };
  // some songs lean towards some of them; in the editor any can be switched off; and "one word at a time" is always the same one
  for (const k in want) {
    if (taste?.[k]) want[k] *= taste[k];
    if (allow?.length && !allow.includes(k)) want[k] = 0;
  }
  if (one) for (const k in want) want[k] = k === 'giant' ? 1 : 0;
  const order = Object.keys(want)
    .filter((k) => want[k] > 0)
    .map((k) => ({ k, v: want[k] * (0.45 + R() * 0.9) * (last?.mode === k ? 0.35 : last?.before === k ? 0.7 : 1) }))
    .sort((a, b) => b.v - a.v);
  const area = safeArea(map.w, map.h, map.inset);
  const inside = (it) => {
    const o = outer(it);
    return o.x > area.l - 2 && o.y > area.t - 2 && o.x + o.w < area.r + 2 && o.y + o.h < area.b + 2;
  };
  const tidy = (items) => {
    if (!items || items.length !== n || !items.every(inside)) return false;
    if (items[0].solo) return true;
    // turned words check with the boxes they really cover
    if (items[0].own) return items.every((it) => busyness(map, upright(it)) < Math.max(0.3, limit + 0.12)) && items.every((a, i) => items.every((b, j) => j <= i || (Math.abs(a.rot) + Math.abs(b.rot) > 10 && Math.abs(a.rot) < 60 && Math.abs(b.rot) < 60) || !overlaps(upright(a), upright(b), a.size * 0.2)));
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) if (overlaps(items[a], items[b], Math.min(items[a].size, items[b].size) * 0.16)) return false;
    return true;
  };
  // first try for an even background under every word; a mixed one only if nothing else works
  for (const { k, any } of [...order, { k: 'poster' }, ...order.map((o) => ({ ...o, any: true })), { k: 'poster', any: true }]) {
    const made = makers[k]();
    const items = made?.length ? keepInside(made, area, k === 'perch' || k === 'peek' || k === 'edge') : null;
    if (!tidy(items) || (!any && items.some((it) => patchy(map, it) > 0.2))) continue;
    items.sort((a, b) => a.i - b.i);
    const cx = items.reduce((a, i) => a + i.x + i.w / 2, 0) / n;
    const cy = items.reduce((a, i) => a + i.y + i.h / 2, 0) / n;
    return { mode: k, items, x: cx, y: cy, crowded };
  }
  // very long line on a very full screen: small rows in the calmest place
  const r = rects[0];
  const p = poster(words, width, { w: map.w * 0.8, h: map.h * 0.3 }, { max: Math.max(min, 34), min: 8 });
  const x = clamp(r.x + r.w / 2 - p.w / 2, 10, map.w - p.w - 10);
  const y = clamp(r.y + r.h / 2 - p.h / 2, 10, map.h - p.h - 10);
  return { mode: 'poster', items: keepInside(place(p, width, words, x, y, p.w, 0.5).map((it) => ({ ...it, anim: 'rise' })), area), x: x + p.w / 2, y: y + p.h / 2, crowded: true };
}
