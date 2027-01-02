// For the checks: a made-up second device. It links with a code, listens, asks and answers like the real thing (src/lib/sync.js).
import { accept, connect, keysOf, newId } from '../src/lib/link.js';
export async function partner(url, code, { name, kind }) {
  const id = newId();
  if (!code) return null;
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 30000);
  const got = await accept(url, code, { me: { id, name, kind } }, stop.signal);
  if (!got) return null;
  const boot = newId();
  const proof = newId();
  let n = 0;
  let now = null; // what it "plays"
  const dev = { online: false, s: null, c: null };
  const p = { other: got.me, asked: [], all: [], seen: () => dev };
  const post = (k, more = {}, keep = 0) => c.send({ k, b: boot, n: ++n, ...more }, keep);
  const tell = () => now && post('state', { c: proof, me: { name, kind }, s: { v: { id: now.current.videoId, t: now.current.title, a: 'Somebody', c: null }, w: now.context.title, p: now.playing, d: 90, t: now.time, sh: false, r: 'off', vo: 50, l: false, at: Date.now() } }, 1);
  const waits = new Map();
  const c = connect(url, await keysOf(got.secret), id, {
    here: (l) => ((dev.online = l.includes(got.me.id)), tell()),
    in: (i) => i === got.me.id && ((dev.online = true), tell()),
    out: (i) => i === got.me.id && (dev.online = false),
    msg: (from, m) => {
      p.all.push(m);
      if (m.k === 'state') Object.assign(dev, { c: m.c, name: m.me.name, s: { ...m.s, rt: Date.now() } });
      else if (m.k === 'mine' && now) ((now.playing = false), tell());
      if (m.to !== id) return;
      if (m.k === 'answer') waits.get(m.q)?.(m.x);
      else if (m.c !== proof) return;
      else if (m.k === 'do') {
        p.asked.push(m);
        if (m.a === 'pause' || m.a === 'play') ((now.playing = m.a === 'play'), tell());
      } else if (m.k === 'ask') post('answer', { to: from, q: m.q, x: now });
    },
  });
  const ask = (k, more = {}) => new Promise((ok) => {
    const q = newId();
    waits.set(q, ok);
    setTimeout(() => ok(null), 6000);
    post(k, { to: got.me.id, c: dev.c, q, ...more });
  });
  return Object.assign(p, {
    play: (x) => ((now = { ...x, playing: true }), tell()),
    told: (k) => p.all.some((m) => m.k === k),
    ask: (a, v) => post('do', { to: got.me.id, c: dev.c, a, v }),
    take: () => ask('ask'),
    give: (x) => ask('give', { x }),
    say: (k) => post(k),
    raw: (m) => c.send(m),
    close: () => c.close(),
  });
}
