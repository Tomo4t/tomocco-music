// How your devices reach each other: through a small relay (relay/), everything locked with a key only they have.
// Linking: one device shows a code of eight characters, the other one types it. The code lives a few minutes and is used once;
// the two agree on a fresh key with it, and the lasting secret goes over under that key.
const enc = new TextEncoder();
const dec = new TextDecoder();
const subtle = globalThis.crypto.subtle;
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
const b64 = (b) => btoa(String.fromCharCode(...b));
const un64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const random = (n) => crypto.getRandomValues(new Uint8Array(n));
const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) (out.set(p, at), (at += p.length));
  return out;
};

export const newId = () => hex(random(8));
export const newSecret = () => b64(random(32));

const aes = (bytes) => subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
async function spread(bytes, info, n, salt = new Uint8Array()) {
  const k = await subtle.importKey('raw', bytes, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode(info) }, k, n * 8));
}
/** The room your devices meet in, and the key for what they say there. The relay only ever sees the room. */
export async function keysOf(secret) {
  const raw = un64(secret);
  return { room: hex(await spread(raw, 'tomocco room 1', 16)), key: await aes(await spread(raw, 'tomocco key 1', 32)) };
}

const pipe = async (bytes, t) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(t)).arrayBuffer());
/** [iv, locked(0 or 1: packed, text)] */
export async function lock(key, msg) {
  let body = enc.encode(JSON.stringify(msg));
  const packed = body.length > 700;
  if (packed) body = await pipe(body, new CompressionStream('deflate-raw'));
  const iv = random(12);
  return join(iv, new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv }, key, join([packed ? 1 : 0], body))));
}
export async function unlock(key, bytes) {
  const b = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12)));
  return JSON.parse(dec.decode(b[0] ? await pipe(b.slice(1), new DecompressionStream('deflate-raw')) : b.slice(1)));
}

/**
 * A lasting connection to a room. It comes back by itself after a break.
 * on: { msg(from, text object, kind), here(ids), in(id), out(id), state('on' | 'wait') }
 */
export function connect(url, { room, key }, id, on) {
  let ws = null;
  let tries = 0;
  let timer = 0;
  let beat = 0;
  let alive = 0;
  let closed = false;
  let order = Promise.resolve(); // (unlocking takes a moment: one after the other, as they came)
  const again = (ms) => {
    clearTimeout(timer);
    if (!closed) timer = setTimeout(open, ms);
  };
  function drop() {
    const x = ws;
    ws = null;
    clearInterval(beat);
    if (!x) return;
    x.onopen = x.onmessage = x.onclose = x.onerror = null;
    try {
      x.close();
    } catch {}
  }
  function open() {
    clearTimeout(timer);
    drop();
    if (closed) return;
    let x;
    try {
      x = ws = new WebSocket(`${url}/r/${room}?d=${id}`);
    } catch {
      return again(60000);
    }
    x.binaryType = 'arraybuffer';
    const late = setTimeout(() => x === ws && x.readyState === 0 && lost(), 12000);
    const lost = () => {
      clearTimeout(late);
      if (x !== ws) return;
      drop();
      on.state?.('wait');
      again(Math.min(60000, 1000 * 2 ** Math.min(6, tries++)) * (0.7 + Math.random() * 0.6));
    };
    x.onopen = () => {
      clearTimeout(late);
      alive = Date.now();
      beat = setInterval(() => {
        if (Date.now() - alive > 75000) return lost(); // (nothing came back: the connection is dead, it just doesn't say so)
        try {
          x.send('ping');
        } catch {}
      }, 30000);
    };
    x.onclose = x.onerror = lost;
    x.onmessage = ({ data }) => {
      alive = Date.now();
      if (data === 'pong') return;
      order = order.then(async () => {
        if (x !== ws) return;
        if (typeof data === 'string') {
          const m = JSON.parse(data);
          if (m.here) ((tries = 0), on.state?.('on'), on.here?.(m.here));
          else if (m.in) on.in?.(m.in);
          else if (m.out) on.out?.(m.out);
          return;
        }
        const b = new Uint8Array(data);
        const m = await unlock(key, b.slice(9));
        if (x === ws) on.msg?.(hex(b.slice(1, 9)), m, b[0]);
      }).catch(() => {}); // (not from one of yours, or damaged: as if it never came)
    };
  }
  let out = Promise.resolve();
  const wake = () => {
    if (closed) return;
    if (!ws) ((tries = 0), open());
    else if (Date.now() - alive > 40000) {
      // (the phone slept: is this one still good? If not, it says so within three seconds)
      const was = alive;
      const x = ws;
      try {
        x.send('ping');
      } catch {}
      setTimeout(() => x === ws && alive === was && ((tries = 0), open()), 3000);
    }
  };
  open();
  return {
    /** kind: 0 pass on, 1 and 2 keep too. True when it went out. */
    send: (msg, kind = 0) =>
      (out = out.then(async () => {
        const b = await lock(key, msg);
        if (ws?.readyState !== 1) return false;
        ws.send(join([kind], b));
        return true;
      }).catch(() => false)),
    say: (text) => ws?.readyState === 1 && ws.send(text),
    wake,
    close: () => ((closed = true), clearTimeout(timer), drop()),
  };
}

// ---------- linking ----------
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // (none that look alike)
export const CODE_MINUTES = 5;
export function newCode() {
  let s = '';
  while (s.length < 8) for (const x of random(16)) if (x < 248 && s.length < 8) s += LETTERS[x % 31];
  return s;
}
/** What was typed, tidied up: no spaces or dashes, capitals, and the letters that aren't used as what they look like. */
export const tidyCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/[01OIL]/g, '').slice(0, 8);

async function codeKeys(code) {
  const k = await subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveBits']);
  const b = new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('tomocco link 1'), iterations: 250000 }, k, 48 * 8));
  return { room: hex(b.slice(0, 16)), raw: b.slice(16), key: await aes(b.slice(16)) };
}
const pairKeys = () => subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
const pubOf = async (k) => b64(new Uint8Array(await subtle.exportKey('raw', k.publicKey)));
/** The key for the secret: from both halves and the code, so listening in and cracking the code later gives nothing. */
async function agreed(mine, theirs, raw, a, b) {
  const pub = await subtle.importKey('raw', un64(theirs), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  return aes(await spread(new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: pub }, mine.privateKey, 256)), 'tomocco link ' + a + b, 32, raw));
}

/**
 * Show this code on one device...
 * secret: what the other one gets. Resolves with { name, kind, id } of the device that was linked, or null (stopped, or too late).
 */
export function offer(url, code, { secret, me }, signal) {
  return meet(url, code, signal, async (k, send, done) => {
    const mine = await pairKeys();
    const A = await pubOf(mine);
    let key = null;
    return async (m) => {
      if (m.b && !key) {
        key = await agreed(mine, m.b, k.raw, A, m.b); // (the first one that knows the code. Nobody after that)
        send({ a: A, x: b64(await lock(key, { secret, me })) });
      } else if (m.y && key) {
        const r = await unlock(key, un64(m.y));
        done(r.me);
      }
    };
  });
}
/** ...and type it on the other. Resolves with { secret, me: the other device }, or null. */
export function accept(url, code, { me }, signal) {
  return meet(url, code, signal, async (k, send, done) => {
    const mine = await pairKeys();
    const B = await pubOf(mine);
    let over = false;
    const ask = () => over || send({ b: B });
    return Object.assign(
      async (m) => {
        if (!m.a || over) return;
        const key = await agreed(mine, m.a, k.raw, m.a, B);
        const r = await unlock(key, un64(m.x));
        over = true;
        await send({ y: b64(await lock(key, { me })) });
        setTimeout(() => done(r), 150); // (let it get there)
      },
      { ask },
    );
  });
}
async function meet(url, code, signal, make) {
  const k = await codeKeys(code);
  return new Promise((resolve, reject) => {
    let c = null;
    const done = (v) => {
      clearTimeout(late);
      signal?.removeEventListener('abort', stop);
      c?.close();
      resolve(v);
    };
    const stop = () => done(null);
    const late = setTimeout(stop, CODE_MINUTES * 60000);
    if (signal?.aborted) return stop();
    signal?.addEventListener('abort', stop);
    make(k, (m) => c.send(m), done).then((on) => {
      if (signal?.aborted) return;
      c = connect(url, k, newId(), { msg: (_from, m) => on(m).catch(() => {}), here: (l) => l.length && on.ask?.(), in: () => on.ask?.() });
    }, reject);
  });
}
