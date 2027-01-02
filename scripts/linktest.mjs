// Linking and the relay, without the app: node scripts/linktest.mjs [address of a relay that runs already]
import { host } from './relayhost.mjs';
import * as L from '../src/lib/link.js';
const W = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
const ok = (n, v, i = '') => (console.log(v ? 'ok  ' : 'FAIL', n, i), v || bad++);
const own = process.argv[2] ? null : await host();
const url = process.argv[2] || own.url;
const t0 = Date.now();

// a code that's typed with a dash and in small letters
const code = L.newCode();
ok('the code', /^[A-HJKMNP-Z2-9]{8}$/.test(code) && L.tidyCode(code.slice(0, 4).toLowerCase() + ' - ' + code.slice(4)) === code, code);
const secret = L.newSecret();
const a = L.offer(url, code, { secret, me: { id: 'aa', name: 'Mac' } });
await W(600);
const b = await L.accept(url, code, { me: { id: 'bb', name: 'Phone' } });
ok('the other device gets the secret', b?.secret === secret && b.me.name === 'Mac');
ok('and this one hears who it was', (await a)?.name === 'Phone');
// typed first, shown later
const code2 = L.newCode();
const b2 = L.accept(url, code2, { me: { name: 'PC' } });
await W(600);
ok('the other way round works too', (await L.offer(url, code2, { secret, me: { name: 'Mac' } }))?.name === 'PC' && (await b2)?.secret === secret);
// a wrong code finds nobody; stopping it works
const no = new AbortController();
const wrong = L.accept(url, L.newCode(), { me: {} }, no.signal);
setTimeout(() => no.abort(), 1500);
ok('a wrong code finds nobody', (await wrong) === null);

const keys = await L.keysOf(secret);
const dev = (id) => {
  const d = { id, got: [], here: null, ins: [], outs: [], st: [] };
  d.c = L.connect(url, keys, id, { msg: (f, m, k) => d.got.push([f, m, k]), here: (l) => (d.here = l), in: (i) => d.ins.push(i), out: (i) => d.outs.push(i), state: (s) => d.st.push(s) });
  return d;
};
const until = async (f, ms = 8000) => { const t = Date.now(); while (!f() && Date.now() - t < ms) await W(20); return f(); };
const A = dev('00000000000000aa');
await until(() => A.here);
const B = dev('00000000000000bb');
ok('they see each other', (await until(() => B.here?.[0] === A.id && A.ins[0] === B.id)));
await A.c.send({ hi: 1 });
ok('a message arrives', await until(() => B.got.length === 1) && B.got[0][0] === A.id && B.got[0][1].hi === 1 && !A.got.length);
const big = { q: Array.from({ length: 500 }, (_, i) => ({ id: 'x' + i, title: 'Song number ' + Math.sin(i), artists: [{ name: 'Someone ' + (i % 40), id: 'UC' + Math.cos(i) }] })) };
await A.c.send(big, 2);
await A.c.send({ place: 7 }, 1);
await until(() => B.got.length === 3);
ok('a big one too, and in order', B.got[1][1].q.length === 500 && B.got[2][1].place === 7, `${(await L.lock(keys.key, big)).length} bytes instead of ${JSON.stringify(big).length}`);
A.c.close();
ok('leaving is noticed', await until(() => B.outs[0] === A.id));
const C = dev('00000000000000cc');
await until(() => C.got.length === 2);
ok('one that comes later still gets where it was and the queue', C.got.some((x) => x[1].place === 7 && x[2] === 1) && C.got.some((x) => x[1].q && x[2] === 2) && C.got.every((x) => x[0] === A.id));
// somebody else's key in the same room
const evil = L.connect(url, { room: keys.room, key: (await L.keysOf(L.newSecret())).key }, '00000000000000ee', {});
await W(500);
const n = B.got.length;
await evil.send({ c: 'pause' });
await W(400);
ok("what isn't locked with your key is ignored", B.got.length === n);
evil.close();
// the same device from a second connection: the old one goes, nobody "leaves"
const outs = B.outs.length;
const C2 = dev(C.id);
await until(() => C2.here);
await W(300);
ok('coming back before the old connection is known to be dead', !B.outs.slice(outs).includes(C.id) && C2.here.includes(B.id));
C.c.close();
if (own) {
  own.cut();
  ok('after a break they come back by themselves', await until(() => B.st.filter((x) => x === 'on').length === 2 && C2.st.filter((x) => x === 'on').length === 2));
  const seen = JSON.stringify([...own.rooms.values()].map((r) => [...r.state.storage.m]));
  ok('the relay holds nothing that can be read', !seen.includes('Song') && !seen.includes('place') && own.rooms.size >= 3);
}
B.c.say('forget');
C2.c.close();
const E = dev('00000000000000dd');
await until(() => E.got.length === 2);
await B.c.send({ place: 1 }, 1);
await until(() => E.got.length === 3);
B.c.say('forget');
await W(300);
B.c.close();
const F = dev('00000000000000ff');
await until(() => F.here);
await W(500);
ok('a device that forgets leaves nothing behind', F.got.every((x) => x[0] !== B.id) && F.got.length === 2);
E.c.close();
F.c.close();
console.log(bad ? `${bad} FAILED` : 'ALL GOOD', ((Date.now() - t0) / 1000).toFixed(1) + ' s');
own?.close();
process.exit(bad ? 1 : 0);
