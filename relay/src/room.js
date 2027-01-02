// One room: the devices of one person. What they send each other is locked with a key only they have, so all that's known here is
// which device (a random number) is connected, and how much it sends. No names, no songs, no accounts.
//
// A device sends binary messages: [kind, ...locked bytes]. Everyone else in the room gets [kind, 8 bytes sender, ...locked bytes].
//   kind 0: passed on       1: passed on, and the newest one is kept (where the music is)       2: the same (the queue)
// A device that comes in gets what was kept of the others, so you can go on with the music of one that's switched off.
// Plain text: "ping" -> "pong" (answered without waking this up) and "forget" -> what was kept of this device goes.
// From here: {"here":[...]} who is in, {"in":id}, {"out":id}.
const DAY = 86400000;
export const KEEP_DAYS = 30;
const MAX_DEVICES = 10;
const MAX_KEPT = 12;
const MAX_BYTES = 300000;
const SMALL = 1500; // (this much fits in the connection itself, which costs no writing)

const bytesOf = (hex) => Uint8Array.from(hex.match(/../g), (x) => parseInt(x, 16));
const frame = (kind, dev, body) => {
  const out = new Uint8Array(9 + body.length);
  out[0] = kind;
  out.set(bytesOf(dev), 1);
  out.set(body, 9);
  return out;
};

export class Room {
  constructor(state) {
    this.state = state;
    this.pace = new WeakMap();
    if (globalThis.WebSocketRequestResponsePair) state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  others(ws) {
    const mine = ws.deserializeAttachment()?.d;
    return this.state.getWebSockets().filter((x) => x !== ws && !x.deserializeAttachment()?.gone && x.deserializeAttachment()?.d !== mine);
  }

  async join(ws, d) {
    const open = this.state.getWebSockets().filter((x) => !x.deserializeAttachment()?.gone);
    const old = open.filter((x) => x.deserializeAttachment()?.d === d);
    if (open.length - old.length >= MAX_DEVICES) return false;
    // the same device again (its old connection is dead, it just isn't known yet)
    let kept = null;
    for (const x of old) {
      kept = x.deserializeAttachment().k || kept;
      x.serializeAttachment({ d, gone: true });
      try {
        x.close(4001, 'replaced');
      } catch {}
    }
    this.state.acceptWebSocket(ws);
    ws.serializeAttachment({ d, k: kept });
    const others = this.others(ws);
    ws.send(JSON.stringify({ here: others.map((x) => x.deserializeAttachment().d) }));
    const live = new Map(others.map((x) => [x.deserializeAttachment().d, x.deserializeAttachment().k]));
    for (const [key, v] of await this.state.storage.list({ prefix: 'k:' })) {
      const [, dev, kind] = key.split(':');
      if (dev !== d && !(kind === '1' && live.get(dev))) ws.send(frame(+kind, dev, v.b));
    }
    for (const [dev, k] of live) if (k) ws.send(frame(1, dev, k));
    for (const x of others) this.tell(x, JSON.stringify({ in: d }));
    return true;
  }

  tell(ws, data) {
    try {
      ws.send(data);
    } catch {}
  }

  async keep(d, kind, b) {
    const key = `k:${d}:${kind}`;
    const all = await this.state.storage.list({ prefix: 'k:' });
    if (!all.has(key) && all.size >= MAX_KEPT) await this.state.storage.delete([...all].sort((x, y) => x[1].at - y[1].at)[0][0]);
    await this.state.storage.put(key, { at: Date.now(), b });
    if ((await this.state.storage.getAlarm()) == null) await this.state.storage.setAlarm(Date.now() + DAY);
  }

  async message(ws, data) {
    const me = ws.deserializeAttachment();
    if (!me || me.gone) return;
    // far more than any device of ours sends
    const now = Date.now();
    const p = this.pace.get(ws) || { at: now, n: 0 };
    if (now - p.at > 10000) ((p.at = now), (p.n = 0));
    this.pace.set(ws, p);
    if (++p.n > 120) return void ws.close(1008, 'too much');
    if (typeof data === 'string') {
      if (data === 'ping') ws.send('pong');
      if (data === 'forget') {
        ws.serializeAttachment({ d: me.d });
        await this.state.storage.delete([`k:${me.d}:1`, `k:${me.d}:2`]);
      }
      return;
    }
    const m = new Uint8Array(data);
    if (m.length < 2 || m.length > MAX_BYTES || m[0] > 2) return;
    const body = m.slice(1);
    for (const x of this.others(ws)) this.tell(x, frame(m[0], me.d, body));
    if (m[0] === 1 && body.length <= SMALL) ws.serializeAttachment({ d: me.d, k: body });
    else if (m[0]) await this.keep(me.d, m[0], body);
  }

  async left(ws) {
    const me = ws.deserializeAttachment();
    if (!me || me.gone) return;
    try {
      ws.serializeAttachment({ d: me.d, gone: true });
      ws.close();
    } catch {}
    for (const x of this.others(ws)) this.tell(x, JSON.stringify({ out: me.d }));
    if (me.k) await this.keep(me.d, 1, me.k);
  }

  /** Once a day while there's something kept: what's a month old goes. */
  async sweep() {
    const all = await this.state.storage.list({ prefix: 'k:' });
    const old = [...all].filter(([, v]) => Date.now() - v.at > KEEP_DAYS * DAY).map(([k]) => k);
    if (old.length) await this.state.storage.delete(old);
    if (all.size > old.length) await this.state.storage.setAlarm(Date.now() + DAY);
  }
}
