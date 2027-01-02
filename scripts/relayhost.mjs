// The relay (relay/src) on this computer, for the tests: the same room.js, with a small stand-in for what Cloudflare gives it.
//   node scripts/relayhost.mjs [port]   or   import { host } from './relayhost.mjs'
import http from 'http';
import crypto from 'crypto';
import { Room } from '../relay/src/room.js';

const copy = (v) => structuredClone(v);
class Storage {
  m = new Map();
  al = null;
  writes = 0;
  async list({ prefix }) {
    return new Map([...this.m].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, copy(v)]));
  }
  async put(k, v) {
    this.writes++;
    this.m.set(k, copy(v));
  }
  async delete(k) {
    for (const x of [k].flat()) this.m.delete(x);
  }
  async getAlarm() {
    return this.al;
  }
  async setAlarm(t) {
    this.al = t;
  }
}
/** A WebSocket, server side, just enough of it. */
class Socket {
  att = null;
  readyState = 1;
  constructor(s) {
    this.s = s;
  }
  serializeAttachment(v) {
    if (JSON.stringify({ ...v, k: undefined }).length + (v?.k?.length || 0) > 2000) throw new Error('attachment too big');
    this.att = copy(v);
  }
  deserializeAttachment() {
    return copy(this.att);
  }
  frame(op, b) {
    const n = b.length;
    const head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([0x80 | op, 127, 0, 0, 0, 0]), (() => { const x = Buffer.alloc(4); x.writeUInt32BE(n); return x; })()]);
    if (!this.s.destroyed) this.s.write(Buffer.concat([head, b]));
  }
  send(d) {
    if (this.readyState !== 1) throw new Error('closed');
    typeof d === 'string' ? this.frame(1, Buffer.from(d)) : this.frame(2, Buffer.from(d));
  }
  close(code = 1000) {
    if (this.readyState !== 1) return;
    this.readyState = 3;
    this.frame(8, Buffer.from([code >> 8, code & 255]));
    this.s.end();
  }
}
export function host(port = 0) {
  const rooms = new Map();
  const stats = { messages: 0, bytes: 0 };
  const srv = http.createServer((_q, r) => r.end('Tomocco Music relay'));
  srv.on('upgrade', async (req, s) => {
    const u = new URL(req.url, 'http://x');
    const id = /^\/r\/([0-9a-f]{32})$/.exec(u.pathname)?.[1];
    const d = u.searchParams.get('d');
    if (!id || !/^[0-9a-f]{16}$/.test(d || '')) return s.end('HTTP/1.1 400 no\r\n\r\n');
    let r = rooms.get(id);
    if (!r) {
      const socks = new Set();
      const state = { storage: new Storage(), getWebSockets: () => [...socks], acceptWebSocket: (w) => socks.add(w) };
      rooms.set(id, (r = { room: new Room(state), socks, state, q: Promise.resolve() }));
    }
    s.setNoDelay(true);
    s.write(`HTTP/1.1 101 ok\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')}\r\n\r\n`);
    const w = new Socket(s);
    const turn = (f) => (r.q = r.q.then(f).catch((e) => console.log('relay:', e)));
    turn(async () => (await r.room.join(w, d)) || w.close(1013));
    let buf = Buffer.alloc(0);
    let parts = [];
    let kind = 0;
    const over = () => {
      if (w.over) return;
      w.over = true;
      w.readyState = 3;
      r.socks.delete(w);
      turn(() => r.room.left(w));
    };
    s.on('data', (x) => {
      buf = Buffer.concat([buf, x]);
      for (;;) {
        if (buf.length < 2) return;
        let n = buf[1] & 127;
        let at = 2;
        if (n === 126) ((n = buf.length >= 4 ? buf.readUInt16BE(2) : Infinity), (at = 4));
        else if (n === 127) ((n = buf.length >= 10 ? buf.readUInt32BE(6) : Infinity), (at = 10));
        if (buf.length < at + 4 + n) return;
        const mask = buf.subarray(at, at + 4);
        const b = Buffer.from(buf.subarray(at + 4, at + 4 + n));
        for (let i = 0; i < b.length; i++) b[i] ^= mask[i & 3];
        const op = buf[0] & 15;
        const fin = buf[0] & 128;
        buf = buf.subarray(at + 4 + n);
        if (op === 8) return (w.close(), over());
        if (op === 9) { w.frame(10, b); continue; }
        if (op === 10) continue;
        if (op) kind = op;
        parts.push(b);
        if (!fin) continue;
        const all = Buffer.concat(parts);
        parts = [];
        stats.messages++;
        stats.bytes += all.length;
        const data = kind === 1 ? all.toString() : new Uint8Array(all).buffer;
        turn(() => r.room.message(w, data));
      }
    });
    s.on('close', over);
    s.on('error', over);
  });
  return new Promise((ok) => srv.listen(port, '127.0.0.1', () => ok({ url: 'ws://127.0.0.1:' + srv.address().port, rooms, stats, cut: () => rooms.forEach((r) => r.socks.forEach((w) => w.s.destroy())), close: () => (rooms.forEach((r) => r.socks.forEach((w) => w.s.destroy())), srv.close()) })));
}
if (process.argv[1]?.endsWith('relayhost.mjs')) console.log((await host(+process.argv[2] || 8799)).url);
