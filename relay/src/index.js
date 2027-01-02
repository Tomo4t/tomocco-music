// The relay of Tomocco Music: brings the devices of one person together wherever they are. It runs on Cloudflare's free plan.
// It can't read what it passes on (see room.js).
import { Room as Base } from './room.js';

export class Room extends Base {
  async fetch(req) {
    const d = new URL(req.url).searchParams.get('d');
    const { 0: client, 1: server } = new WebSocketPair();
    if (!(await this.join(server, d))) return new Response('full', { status: 429 });
    return new Response(null, { status: 101, webSocket: client });
  }
  webSocketMessage(ws, data) {
    return this.message(ws, data);
  }
  webSocketClose(ws) {
    return this.left(ws);
  }
  webSocketError(ws) {
    return this.left(ws);
  }
  alarm() {
    return this.sweep();
  }
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url);
    const room = /^\/r\/([0-9a-f]{32})$/.exec(u.pathname)?.[1];
    if (!room) return new Response('Tomocco Music relay', { status: u.pathname === '/' ? 200 : 404 });
    if (req.headers.get('Upgrade') !== 'websocket' || !/^[0-9a-f]{16}$/.test(u.searchParams.get('d') || '')) return new Response('no', { status: 400 });
    return env.ROOM.get(env.ROOM.idFromName(room)).fetch(req);
  },
};
