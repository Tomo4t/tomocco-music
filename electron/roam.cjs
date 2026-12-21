// "Whole screen" lyrics (experimental): finds a calm spot for the lyrics, away from what you're doing.
// It works on a tiny grey copy of the screen: where there's detail (text, buttons), where things change
// (typing, video) and where the pointer is. Nothing is stored and nothing leaves the computer.
const CELL = 8; // thumbnail pixels per cell

function createRoamer() {
  let cols = 0;
  let rows = 0;
  let detail = null; // how much is going on in each cell
  let motion = null; // how much it changed lately
  let prev = null;
  let seen = null;

  /** Look at a new picture. mask: rects (0..1 of the screen) that are ours and must be ignored. */
  function look(grey, w, h, mask = []) {
    const c = Math.floor(w / CELL);
    const r = Math.floor(h / CELL);
    if (c !== cols || r !== rows) {
      cols = c;
      rows = r;
      detail = new Float32Array(c * r);
      motion = new Float32Array(c * r);
      seen = new Uint8Array(c * r);
      prev = null;
    }
    const ours = (x, y) => mask.some((m) => (x + 1) / c > m.x && x / c < m.x + m.w && (y + 1) / r > m.y && y / r < m.y + m.h);
    for (let y = 0; y < r; y++)
      for (let x = 0; x < c; x++) {
        const i = y * c + x;
        if (ours(x, y)) {
          motion[i] *= 0.8; // can't see under ourselves: keep what we knew, let old movement fade
          continue;
        }
        let e = 0;
        let m = 0;
        for (let py = y * CELL; py < (y + 1) * CELL - 1; py++)
          for (let px = x * CELL; px < (x + 1) * CELL - 1; px++) {
            const p = py * w + px;
            e += Math.abs(grey[p] - grey[p + 1]) + Math.abs(grey[p] - grey[p + w]);
            if (prev) m += Math.abs(grey[p] - prev[p]);
          }
        const n = (CELL - 1) * (CELL - 1);
        e = Math.min(1, e / n / 40);
        m = Math.min(1, m / n / 12);
        detail[i] = seen[i] ? detail[i] * 0.4 + e * 0.6 : e;
        motion[i] = Math.max(motion[i] * 0.75, m);
        seen[i] = 1;
      }
    prev = Uint8Array.from(grey);
  }

  /** How bad a spot is (0 = empty and quiet). All values are 0..1 of the screen. */
  function cost(b, cursor, busy) {
    let d = 0;
    let m = 0;
    let n = 0;
    if (detail)
      for (let y = Math.max(0, Math.floor(b.y * rows)); y < Math.min(rows, Math.ceil((b.y + b.h) * rows)); y++)
        for (let x = Math.max(0, Math.floor(b.x * cols)); x < Math.min(cols, Math.ceil((b.x + b.w) * cols)); x++) {
          d += detail[y * cols + x];
          m += motion[y * cols + x];
          n++;
        }
    let v = n ? (d / n) * 1.6 + (m / n) * 2.4 : 0;
    if (cursor) {
      // distance from the pointer to the box; close is bad, over it is out of the question
      const dx = Math.max(b.x - cursor.x, 0, cursor.x - b.x - b.w) * 1.6;
      const dy = Math.max(b.y - cursor.y, 0, cursor.y - b.y - b.h);
      const dist = Math.hypot(dx, dy);
      v += dist < 0.02 ? 3 : Math.max(0, 0.9 * (1 - dist / 0.22));
    }
    for (const o of busy) if (b.x < o.x + o.w && b.x + b.w > o.x && b.y < o.y + o.h && b.y + b.h > o.y) v += 2.5;
    // gentle taste: centred, and near the top or bottom rather than the very middle of your work
    v += Math.abs(b.x + b.w / 2 - 0.5) * 0.12 + (0.5 - Math.abs(b.y + b.h / 2 - 0.5)) * 0.16;
    return v;
  }

  /** The best place for a box of w x h. Returns { x, y, cost, now } (now: how the current place does). */
  function pick({ w, h, cur, cursor, busy = [], margin = { x: 0.015, t: 0.04, b: 0.03 } }) {
    const maxX = Math.max(margin.x, 1 - w - margin.x);
    const maxY = Math.max(margin.t, 1 - h - margin.b);
    let best = null;
    const NX = 9;
    const NY = 12;
    for (let iy = 0; iy <= NY; iy++)
      for (let ix = 0; ix <= NX; ix++) {
        const x = margin.x + ((maxX - margin.x) * ix) / NX;
        const y = margin.t + ((maxY - margin.t) * iy) / NY;
        const v = cost({ x, y, w, h }, cursor, busy);
        if (!best || v < best.cost) best = { x, y, cost: v };
      }
    return { ...best, now: cur ? cost({ x: cur.x, y: cur.y, w, h }, cursor, busy) : Infinity };
  }
  return { look, pick, cost };
}
module.exports = { createRoamer };
