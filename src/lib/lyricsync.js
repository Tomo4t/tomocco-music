// Smart lyric sync: a precise song clock, word timing (real or estimated), instrumental
// breaks, and a per-song "nudge" when a song's lyrics run early or late.

/** Parse LRC, including enhanced word tags: [00:12.34]<00:12.34>Hello <00:12.80>world */
export function parseLRC(lrc) {
  const lines = [];
  // [offset:+500] = the whole file half a second sooner
  const early = (Number(/\[offset:\s*([+-]?\d+)\s*\]/i.exec(String(lrc || ''))?.[1]) || 0) / 1000;
  const secs = (min, sec) => Math.max(0, parseInt(min, 10) * 60 + parseFloat(sec.replace(/[,:]/, '.')) - early);
  for (const raw of String(lrc || '').split(/\r?\n/)) {
    const tags = [...raw.matchAll(/\[(\d+):(\d+(?:[.,:]\d+)?)\]/g)]; // (some files write 00:10:50 or 00:10,50)
    if (!tags.length) continue;
    const body = raw.replace(/\[[^\]]*\]/g, '');
    let words = null;
    if (/<\d+:\d+(?:[.,:]\d+)?>/.test(body)) {
      words = [];
      for (const m of body.matchAll(/<(\d+):(\d+(?:[.,:]\d+)?)>([^<]*)/g)) {
        const text = m[3];
        if (text.trim()) words.push({ t: secs(m[1], m[2]), text: text.trim() });
      }
      if (!words.length) words = null;
    }
    const text = body.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
    // a line that comes back has its word times written once: move them along
    const from = words && tags.map((m) => secs(m[1], m[2])).sort((a, b) => Math.abs(a - words[0].t) - Math.abs(b - words[0].t))[0];
    for (const m of tags) {
      const t = secs(m[1], m[2]);
      lines.push({ t, text, words: words && t !== from ? words.map((w) => ({ ...w, t: w.t + t - from })) : words });
    }
  }
  return lines.sort((a, b) => a.t - b.t);
}

/** Scripts whose letters join or stack (Arabic, Indian scripts, Thai...): such a word is always drawn in one piece. */
export const joined = /[\u0600-\u08ff\u0900-\u0dff\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\ufb50-\ufdff\ufe70-\ufeff]/;
/** Does this read from right to left? (the first real letter decides) */
export const rtl = (text) => /^[^\p{L}]*[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u.test(String(text || ''));

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Rough syllable count (Latin script); other scripts fall back to length. */
export function syllables(word) {
  const w = String(word || '').toLowerCase().replace(/[^a-zà-ÿ']/g, '');
  if (!w) return Math.max(1, Math.round(String(word || '').length / 2));
  let n = (w.match(/[aeiouyà-ÿ]+/g) || []).length;
  n += (w.match(/(?:i[aou]|[^q]u[aeio]|eo|ie(?=[tr]))/g) || []).length; // split vowels: qui-et, pi-a-no, li-on
  if (/[^aeiou]e$/.test(w) && n > 1 && !/[^aeiou]le$/.test(w)) n--; // silent final e (love, time) but not "little"
  if (/(?:ed)$/.test(w) && n > 1 && !/[td]ed$/.test(w)) n--; // "loved" (1), "wanted" (2)
  return Math.max(1, n);
}

/**
 * Turn lines into a timeline of entries:
 *  { kind: 'line', t, end, text, words: [{t, text}], real }
 *  { kind: 'gap',  t, end, intro? }   instrumental break (breathing dots)
 *  { kind: 'end',  t }                 after the last line
 */
export function buildTimeline(lines, duration = 0, { open = false } = {}) {
  const out = [];
  if (!lines?.length) return out;
  // chorus: lines that come back (same words, ignoring punctuation) are the hook
  const norm = (x) => String(x || '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
  const counts = new Map();
  for (const l of lines) if (l.text) counts.set(norm(l.text), (counts.get(norm(l.text)) || 0) + 1);
  const isChorus = (txt) => norm(txt).length >= 8 && (counts.get(norm(txt)) || 0) >= 2;
  // the song's singing pace (syllables per second), learned from lines that are sung back to back
  const sylOf = (txt) => String(txt).split(' ').filter(Boolean).reduce((a, p) => a + syllables(p), 0);
  const rates = [];
  for (let i = 0; i < lines.length - 1; i++) {
    const room = lines[i + 1].t - lines[i].t;
    if (lines[i].text && room > 0.8 && room < 8) rates.push(sylOf(lines[i].text) / (room * 0.92));
  }
  rates.sort((a, b) => a - b);
  const pace = clamp(rates.length ? rates[rates.length >> 1] : 3.6, 1.4, 6.5);
  const first = lines.find((l) => l.text);
  if (first && first.t > 3) out.push({ kind: 'gap', t: 0, end: first.t, intro: true });
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const next = lines[i + 1];
    const nextT = next ? next.t : open ? Math.max(l.t + 4, duration || l.t + 60) : Math.max(l.t + 4, duration || l.t + 6);
    if (!l.text) {
      // an empty LRC line = instrumental until the next line
      if (nextT - l.t > 2.5) out.push({ kind: 'gap', t: l.t, end: nextT });
      continue;
    }
    const room = nextT - l.t;
    const parts = l.text.split(' ').filter(Boolean);
    const syl = parts.map(syllables);
    const totalSyl = syl.reduce((a, b) => a + b, 0);
    // how long the line is actually sung:
    //  - the lyric file says where the line ends (and it ends well before the next one), or
    //  - estimate from syllables; when the line barely has room, it fills it
    let sungEnd;
    if (l.end && l.end > l.t + 0.3 && l.end < nextT - 0.25) sungEnd = l.end;
    else if (l.words) sungEnd = l.t + Math.min(room - 0.1, Math.max(0.6, l.words[l.words.length - 1].t - l.t + 0.45));
    else {
      const est = clamp(totalSyl / pace + 0.25, 0.9, 8);
      sungEnd = l.t + (room <= est * 1.5 ? room * 0.92 : est);
    }
    let words = l.words;
    if (!words) {
      // syllable-weighted: "beautiful" gets three beats, "you" one; a small breath after commas
      const weight = parts.map((p, k) => syl[k] + 0.3 + (/[,.;:!?…]$/.test(p) ? 0.35 : 0));
      const total = weight.reduce((a, b) => a + b, 0);
      let acc = 0;
      words = parts.map((p, k) => {
        const w = { t: l.t + ((sungEnd - l.t) * acc) / total, text: p };
        acc += weight[k];
        return w;
      });
    }
    out.push({ kind: 'line', t: l.t, end: nextT, sungEnd, text: l.text, words, real: !!l.words, chorus: isChorus(l.text) });
    // a long silence after a line -> show the break
    if (next && nextT - sungEnd > 7) out.push({ kind: 'gap', t: sungEnd + 1.6, end: nextT });
  }
  const last = out[out.length - 1];
  if (!open && last && last.kind === 'line') out.push({ kind: 'end', t: (last.sungEnd || last.t) + 4 });
  return out;
}

/** Index of the entry showing at time `now` (lines show a hair early so the eye is ready). */
export function entryAt(timeline, now, lead = 0.12) {
  let lo = 0;
  let hi = timeline.length - 1;
  let i = -1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    const tt = timeline[m].t - (timeline[m].kind === 'line' ? lead : 0);
    if (tt <= now) (i = m), (lo = m + 1);
    else hi = m - 1;
  }
  return i;
}

/** Next moment something changes after `now`. */
export function nextChange(timeline, i, lead = 0.12) {
  const n = timeline[i + 1];
  if (!n) return null;
  return n.t - (n.kind === 'line' ? lead : 0);
}

/** Song clock from player state. States carry `at` (when the time was read), so delays between windows don't matter. */
// what you hear runs a little behind the player (speaker / Bluetooth delay); the lyrics follow what you hear
let outLat = 0;
export function setOutputLatency(x) {
  const v = Math.max(0, Math.min(0.7, Number(x) || 0));
  outLat = Math.abs(v - outLat) > 0.15 ? v : outLat + (v - outLat) * 0.2; // glide small changes, jump on a device switch
}
// your own fine adjustment for this computer's speakers / headphones, for every song (seconds, + = lyrics earlier)
const DEV_KEY = 'tm.lyrDevice';
let dev = null;
export function deviceOffset() {
  if (dev == null) {
    try {
      dev = Number(localStorage.getItem(DEV_KEY)) || 0;
    } catch {
      dev = 0;
    }
  }
  return dev;
}
export function setDeviceOffset(v) {
  dev = Math.round(Math.max(-0.5, Math.min(0.5, v)) * 100) / 100;
  try {
    localStorage.setItem(DEV_KEY, String(dev));
  } catch {}
  window.dispatchEvent(new Event('tm-offsets'));
}
if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('storage', (e) => e.key === DEV_KEY && (dev = null));
export function outputLatency() {
  return outLat;
}
// A picture needs time too: drawn, put together by the system, shown by the screen (2-3 frames). Words that come a
// touch early feel exactly right, late ones feel wrong, so the lyrics run this far ahead of the sound.
export const VISUAL = 0.05;
export function makeClock() {
  let base = { t: 0, at: Date.now(), running: false };
  return {
    update(st) {
      const at = st.at || Date.now();
      const running = !!st.playing && !st.buffering;
      const before = this.now();
      const was = base.running;
      const t = st.time || 0;
      const drift = was && running ? t - (base.t + (at - base.at) / 1000) : 9;
      // small differences are just measuring noise: ease into them so words don't wobble
      base = { t: Math.abs(drift) < 0.08 ? t - drift * 0.75 : t, at, running };
      return Math.abs(this.now() - before); // jump size (seek detection)
    },
    /** Many tiny corrections from the listening data (25 a second), so the clock stays within a few ms. */
    tune(t, at) {
      if (!base.running || !at) return;
      const e = t - (base.t + (at - base.at) / 1000);
      if (Math.abs(e) < 0.25) base.t += e * 0.08;
    },
    now() {
      return base.t + (base.running ? (Date.now() - base.at) / 1000 - outLat + VISUAL + deviceOffset() : 0);
    },
    get running() {
      return base.running;
    },
  };
}

// ---------- per-song nudge (shared by every window through localStorage) ----------
const KEY = 'tm.lyrOffsets';
const NOW_KEY = 'tm.lyrNow';
function readAll() {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}') || {};
  } catch {
    return {};
  }
}
export function getOffset(id) {
  return (id && readAll()[id]) || 0;
}
export function setOffset(id, v) {
  if (!id) return;
  const all = readAll();
  const n = Math.round(clamp(v, -10, 10) * 100) / 100;
  if (n) all[id] = n;
  else delete all[id];
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {}
  window.dispatchEvent(new Event('tm-offsets'));
}
export function onOffsets(cb) {
  const f = (e) => (!e.key || e.key === KEY || e.key === DEV_KEY) && cb();
  window.addEventListener('storage', f);
  window.addEventListener('tm-offsets', f);
  return () => {
    window.removeEventListener('storage', f);
    window.removeEventListener('tm-offsets', f);
  };
}
/** Which song the lyrics are showing (so the editor's Sync buttons know what to nudge). */
export function setNowShowing(track) {
  try {
    localStorage.setItem(NOW_KEY, JSON.stringify(track ? { id: track.videoId, title: track.title } : null));
  } catch {}
}
export function getNowShowing() {
  try {
    return JSON.parse(localStorage.getItem(NOW_KEY) || 'null');
  } catch {
    return null;
  }
}
export function onNowShowing(cb) {
  const f = (e) => e.key === NOW_KEY && cb(getNowShowing());
  window.addEventListener('storage', f);
  return () => window.removeEventListener('storage', f);
}

// ---------- auto-calibrate: keep line-synced lyrics locked to the singer ----------
// When the voice starts a phrase after a pause, compare that moment with the nearest line's start.
// Once a few measurements agree, apply the correction for this song (on top of any manual nudge).
const AUTO_KEY = (id) => 'tm.autoOff.' + id;
export function getAutoOffset(id) {
  try {
    return (id && JSON.parse(localStorage.getItem(AUTO_KEY(id)) || 'null')?.off) || 0;
  } catch {
    return 0;
  }
}
export function makeCalibrator(id, getTimeline, getManual, onChange) {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(AUTO_KEY(id)) || 'null');
  } catch {}
  let samples = saved?.samples || [];
  let off = saved?.off || 0;
  let quiet = 0;
  let lastT = -1;
  const median = (a) => {
    const b = a.slice().sort((x, y) => x - y);
    return b[b.length >> 1];
  };
  return function feed(f) {
    const dt = lastT < 0 ? 0 : Math.max(0, Math.min(0.2, f.t - lastT));
    const jumped = lastT >= 0 && Math.abs(f.t - lastT) > 1.5;
    lastT = f.t;
    if (jumped) return (quiet = 0);
    if (f.v < 0.2) return (quiet += dt);
    if (quiet >= 0.45 && f.v > 0.42) {
      const tl = getTimeline();
      let best = null;
      for (const e of tl) if (e.kind === 'line' && Math.abs(e.t - f.t) < 2.5 && (!best || Math.abs(e.t - f.t) < Math.abs(best.t - f.t))) best = e;
      if (best) {
        samples = [...samples, best.t - f.t - getManual()].slice(-8);
        if (samples.length >= 3) {
          const m = median(samples);
          const spread = median(samples.map((x) => Math.abs(x - m)));
          const next = spread < 0.3 && Math.abs(m) >= 0.12 ? Math.round(m * 20) / 20 : spread < 0.3 ? 0 : off;
          if (next !== off) {
            off = next;
            onChange(off);
          }
        }
        try {
          localStorage.setItem(AUTO_KEY(id), JSON.stringify({ off, samples }));
        } catch {}
      }
    }
    quiet = 0;
  };
}

// ---------- re-timing: fix badly timed lyric files by listening ----------
// Every time the singer starts a phrase after a pause, the matching line gets its real start time.
// Lines in between follow their neighbours' corrections (handles files that drift).
// If the corrections disagree a lot, the file was badly timed -> flagged "fixed".
const RT_KEY = (id) => 'tm.retime.' + id;
export function readRetime(id) {
  try {
    return (id && JSON.parse(localStorage.getItem(RT_KEY(id)) || 'null')) || null;
  } catch {
    return null;
  }
}
export function clearRetime(id) {
  try {
    localStorage.removeItem(RT_KEY(id));
  } catch {}
  window.dispatchEvent(new CustomEvent('tm-retime', { detail: id }));
}
/** Somebody pressed Reset for this song, here or in another window. */
export function onRetimeReset(id, cb) {
  const here = (e) => e.detail === id && cb();
  const there = (e) => e.key === RT_KEY(id) && e.newValue == null && cb();
  window.addEventListener('tm-retime', here);
  window.addEventListener('storage', there);
  return () => {
    window.removeEventListener('tm-retime', here);
    window.removeEventListener('storage', there);
  };
}
const REACH = 2.8; // a file can be this many seconds off
const SAME = 0.35; // readings this close agree
export function makeRetimer(id, base, onChange, { trusted = false } = {}) {
  // base: [{t, text, words?}] from the lyric file (only lines with text)
  // Two steps: first find out how far the whole file is off (several phrase starts have to agree, so one shout or
  // guitar pick-up moves nothing), then follow the single lines around that.
  const saved = readRetime(id);
  const good = saved && saved.v === 2 && saved.n === base.length;
  const corr = new Map(good ? Object.entries(saved.corr || {}).map(([k, v]) => [Number(k), v]) : []);
  let shift = good && Number.isFinite(saved.shift) ? saved.shift : null; // null: not known yet
  const firm = new Set(good ? saved.firm || [] : []); // readings that agree with their neighbours: lines in between follow these
  let heard = []; // the last phrase starts
  const own = (i) => corr.get(i) - base[i].t;
  const around = (i, skip) => {
    let p = i - 1;
    let q = i + 1;
    while (p >= 0 && (p === skip || !firm.has(p))) p--;
    while (q < base.length && (q === skip || !firm.has(q))) q++;
    const dp = p >= 0 ? own(p) : null;
    const dq = q < base.length ? own(q) : null;
    if (dp != null && dq != null) return dp + ((dq - dp) * (i - p)) / (q - p);
    return dp ?? dq ?? shift ?? 0;
  };
  const deltaAt = (i) => (corr.has(i) ? own(i) : around(i));
  const stats = () => {
    const ds = [...corr.keys()].map(own).sort((a, b) => a - b);
    if (ds.length < 4) return { fixed: false, n: ds.length, med: ds[ds.length >> 1] };
    const med = ds[ds.length >> 1];
    const mad = ds.map((d) => Math.abs(d - med)).sort((a, b) => a - b)[ds.length >> 1];
    return { fixed: mad > 0.3 || ds[ds.length - 1] - ds[0] > 1.2 || Math.abs(med) > 0.6, n: ds.length, med };
  };
  const adjusted = () => {
    // trusted timing (made for this recording): leave it alone unless the readings clearly say it's off
    if (trusted) {
      const st = stats();
      if (!(st.n >= 3 && (st.fixed || Math.abs(st.med || 0) > 0.25))) return base;
    }
    return base.map((l, i) => {
      const d = deltaAt(i);
      return d ? { ...l, t: l.t + d, end: l.end ? l.end + d : l.end, words: l.words ? l.words.map((w) => ({ ...w, t: w.t + d })) : l.words } : l;
    });
  };
  const save = () => {
    const st = stats();
    try {
      localStorage.setItem(RT_KEY(id), JSON.stringify({ v: 2, n: base.length, shift, corr: Object.fromEntries(corr), firm: [...firm], fixed: st.fixed, count: st.n }));
    } catch {}
    onChange(adjusted(), st);
  };
  const nearest = (t, at) => {
    let best = -1;
    let bestD = 1e9;
    for (let i = 0; i < base.length; i++) {
      const d = Math.abs(at(i) - t);
      if (d < bestD) (bestD = d), (best = i);
    }
    return { best, bestD };
  };
  /** How many of the phrase starts fall on a line if the file is off by d. */
  const votes = (d) => {
    const hits = [];
    for (const t of heard) {
      const { best, bestD } = nearest(t, (i) => base[i].t + d);
      if (bestD < SAME) hits.push(t - base[best].t);
    }
    return hits;
  };
  const findShift = () => {
    // (once known: where the lines around it say each line is, so a file that slowly drifts stays followed)
    const now = shift == null ? votes(0).length : heard.filter((t) => nearest(t, (i) => base[i].t + around(i, i)).bestD < SAME).length;
    let best = null;
    for (const t of heard)
      for (const l of base) {
        const d = t - l.t;
        if (Math.abs(d) > REACH) continue;
        const h = votes(d);
        if (!best || h.length > best.h.length || (h.length === best.h.length && Math.abs(d) < Math.abs(best.d) - 0.05)) best = { d, h };
      }
    if (shift == null && now >= 2 && (!best || now >= best.h.length)) return 0; // the file is right as it is
    if (best && best.h.length >= 3 && best.h.length >= now + 2) return best.h.sort((a, b) => a - b)[best.h.length >> 1];
    return shift;
  };
  const read = (t) => {
    const { best, bestD } = nearest(t, (i) => base[i].t + deltaAt(i));
    if (best < 0 || bestD > 1.4) return;
    const eff = (i) => base[i].t + deltaAt(i);
    if (!((best === 0 || eff(best - 1) < t - 0.35) && (best === base.length - 1 || eff(best + 1) > t + 0.35))) return;
    const old = corr.get(best);
    // refine slowly if we already had a reading, so one stray onset can't wreck it
    corr.set(best, old == null ? t : old * 0.6 + t * 0.4);
    // like the lines around it? Then the ones in between may follow
    const d = own(best);
    const close = [best - 3, best - 2, best - 1, best + 1, best + 2, best + 3].filter((i) => corr.has(i) && Math.abs(own(i) - d) < SAME);
    if (Math.abs(around(best, best) - d) < SAME || close.length) (firm.add(best), close.forEach((i) => firm.add(i)));
    else firm.delete(best);
  };
  let quiet = 0;
  let lastT = -1;
  onChange(adjusted(), stats());
  return function feed(f) {
    const dt = lastT < 0 ? 0 : Math.max(0, Math.min(0.2, f.t - lastT));
    const jumped = lastT >= 0 && Math.abs(f.t - lastT) > 1.5;
    lastT = f.t;
    if (jumped) return (quiet = 0), void (heard = []);
    if (f.v < 0.2) return void (quiet += dt);
    if (quiet >= 0.4 && f.v > 0.42) {
      const t = f.t - 0.05;
      heard = [...heard, t].slice(-8);
      const was = shift;
      shift = findShift();
      if (shift != null) {
        if (shift !== was) {
          // known now (or known better): read the starts heard so far again
          corr.clear();
          firm.clear();
          heard.forEach(read);
        } else read(t);
        save();
      }
    }
    quiet = 0;
  };
}
