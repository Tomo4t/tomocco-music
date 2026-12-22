// Used twice: inside the hidden YouTube Music page (main.cjs puts it into ytm-inject.js) and for your own files (src/lib/locallisten.js).
// Hears single hits (for the beat show): kick, snare, hi-hat and other notes, about 100 times a second.
// Everything is measured against what this song has done lately, so quiet and loud songs work the same.
export function makeEars(sampleRate, bins, deepBins) {
  const range = (hz, bins) => (lo, hi) => [Math.max(1, Math.round(lo / hz)), Math.max(Math.max(1, Math.round(lo / hz)) + 1, Math.min(bins, Math.round(hi / hz)))];
  const at = range(sampleRate / 2 / bins, bins);
  const deep = range(sampleRate / 2 / deepBins, deepBins); // low sounds need a longer look
  const RANGE = { lo: deep(35, 125), body: deep(150, 380), mid: at(380, 2200), crack: at(2200, 5600), air: at(7200, 14500) };
  const band = {};
  for (const k in RANGE) band[k] = { r: RANGE[k], peak: 0, a: 0, x: 0, hist: [], avg: 0.04, top: 0.25, flux: 0, last: -1e9 };
  const N = 28;
  const spec = Array.from({ length: N }, (_, i) => {
    const f = (k) => 40 * Math.pow(13000 / 40, k / N) + k * 6;
    const low = f(i + 1) < 700;
    return { low, r: (low ? deep : at)(f(i), f(i + 1)), v: 0, peak: -70 };
  });
  const GAP = { k: 130, s: 130, h: 62, n: 95 };
  const last = { k: -1e9, s: -1e9, h: -1e9, n: -1e9 };
  let open = null; // a sound that has just started: we look at it for a moment before saying what it is
  let loud = 0;
  let quiet = 0;
  let prev = 0;
  const db = (P, [a, z]) => {
    let s = 0;
    for (let i = a; i < z; i++) s += Math.pow(10, P[i] / 10);
    return 10 * Math.log10(s + 1e-12);
  };
  // 0 = a few clear tones, ~0.55 = pure noise
  const flat = (P, [a, z]) => {
    let l = 0;
    let s = 0;
    for (let i = a; i < z; i++) {
      l += P[i];
      s += Math.pow(10, P[i] / 10);
    }
    return Math.pow(10, l / (z - a) / 10) / (s / (z - a) + 1e-12);
  };
  const tick = (P, D, now) => {
    const dt = Math.min(60, Math.max(1, now - (prev || now - 10)));
    prev = now;
    const hits = [];
    let top = 0;
    for (const k in band) {
      const b = band[k];
      b.a = Math.pow(10, (db(k === 'lo' || k === 'body' ? D : P, b.r) + 60) / 20); // how loud, as the ear of a drummer counts it: a big hit stays big
      b.peak = Math.max(b.a, b.peak * Math.exp(-dt / 5200));
      top = Math.max(top, b.peak);
    }
    loud = top;
    for (const k in band) {
      const b = band[k];
      // 0..1: against the loudest this band has been lately (nearly silent bands don't count)
      const x = Math.pow(Math.min(1, b.a / Math.max(b.peak, loud * 0.004)), 0.7);
      b.hist.push([now, x]);
      const back = k === 'air' ? 48 : k === 'crack' ? 60 : 90;
      while (b.hist.length && now - b.hist[0][0] > back) b.hist.shift();
      // new = louder than anything a moment ago (a humming bass or a wobbling note isn't a hit)
      let ref = 0;
      for (const h of b.hist) if (now - h[0] > 21 && h[1] > ref) ref = h[1];
      b.flux = Math.max(0, x - ref);
      b.grow = b.a * (1 - Math.min(1, Math.pow(ref / Math.max(x, 1e-6), 1 / 0.7)));
      b.x = x;
      b.avg += (b.flux - b.avg) * Math.min(1, dt / 900);
      b.top = Math.max(b.flux, 0.12, b.top - dt * 0.00004);
      b.on = b.flux > b.avg * 1.5 + (k === 'lo' ? 0.03 : 0.05) && b.flux > b.top * 0.26;
    }
    const any = band.lo.on || band.body.on || band.mid.on || band.crack.on || band.air.on;
    if (!open && any && now > quiet) open = { t: now, m: { lo: 0, body: 0, mid: 0, crack: 0, air: 0 }, g: { lo: 0, body: 0, mid: 0, crack: 0, air: 0 }, on: {}, noise: 0 };
    if (open) {
      for (const k in band) {
        open.m[k] = Math.max(open.m[k], band[k].flux / band[k].top);
        if (k === 'crack' && band[k].grow > open.g[k]) open.noise = flat(P, band[k].r);
        open.g[k] = Math.max(open.g[k], band[k].grow);
        if (band[k].on) open.on[k] = 1;
      }
      if (now - open.t >= 21) {
        const { t, m, g, on, noise } = open;
        open = null;
        quiet = now + 14; // the same sound is still rising: don't count it twice
        const say = (k, s) => {
          if (t - last[k] < GAP[k]) return;
          last[k] = t;
          hits.push({ k, s: +Math.max(0.15, Math.min(1, s)).toFixed(2), t });
        };
        const kick = on.lo && m.lo > 0.34;
        // a snare is noise with weight below the hiss; a hi-hat is nearly all hiss; a bright note isn't noise at all
        const snare = on.crack && m.crack > 0.45 && noise > (kick ? 0.12 : 0.3) && g.crack > g.air * 0.27;
        if (kick) say('k', m.lo);
        if (snare) say('s', m.crack);
        else if (on.air && m.air > 0.3) say('h', m.air);
        if (!snare && (on.mid || on.body) && Math.max(m.mid, m.body) > 0.3) say('n', Math.max(m.mid, m.body));
      }
    }
    for (const s of spec) {
      const d = db(s.low ? D : P, s.r);
      s.peak = Math.max(d, s.peak - dt * 0.0015);
      const x = Math.max(0, Math.min(1, 1 + (d - Math.max(s.peak, 20 * Math.log10(loud + 1e-6) - 106)) / 30));
      s.v += (x - s.v) * (x > s.v ? 0.75 : Math.min(1, dt / 85));
    }
    return hits;
  };
  tick.spec = () => spec.map((s) => Math.round(s.v * 99));
  return tick;
}
