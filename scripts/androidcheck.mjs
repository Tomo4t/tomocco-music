// The published, signed app on a real Android system, touched only from the outside: does it open, and does an older one update itself?
// node scripts/androidcheck.mjs <old.apk> <new version> <out folder>
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const [old, want, out] = process.argv.slice(2);
const PKG = 'com.tomocco.music';
fs.mkdirSync(out, { recursive: true });
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8', maxBuffer: 1 << 28, timeout: 120000 });
const sh = (c) => { try { return adb('shell', c); } catch (e) { return String(e.stdout || e.message); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0;
const shot = (name) => fs.writeFileSync(path.join(out, `${String(++n).padStart(2, '0')}-${name}.png`), execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 }));
let bad = 0;
const check = (ok, what, more = '') => (console.log(`${ok ? 'OK  ' : 'FAIL'} ${what} ${more}`), ok || bad++, ok);
const version = () => sh(`dumpsys package ${PKG}`).match(/versionName=(\S+)/)?.[1];
let last = '';
const nodes = () => { sh('uiautomator dump /sdcard/ui.xml'); last = sh('cat /sdcard/ui.xml'); return [...last.matchAll(/<node [^>]*>/g)].map((m) => { const a = (k) => m[0].match(new RegExp(` ${k}="([^"]*)"`))?.[1] || ''; const b = a('bounds').match(/\d+/g)?.map(Number); return { t: a('text') || a('content-desc'), pkg: a('package'), x: b && (b[0] + b[2]) / 2, y: b && (b[1] + b[3]) / 2 }; }); };
async function press(re, tries = 12, pkg = null) {
  for (let i = 0; i < tries; i++) {
    const f = nodes().filter((q) => re.test(q.t) && q.x && (!pkg || pkg.test(q.pkg))).pop();
    if (f) { sh(`input tap ${f.x} ${f.y}`); console.log(`     pressed "${f.t}"`); await wait(1500); return true; }
    await wait(1500);
  }
  return check(false, 'to press: ' + re, last.replace(/<[^>]*text=""[^>]*>/g, '').slice(0, 600));
}
adb('install', '-r', old);
console.log('     older version:', version());
sh(`am start -W -n ${PKG}/.MainActivity`);
await press(/own files/i, 25); // (it has loaded, and YouTube Music has answered)
shot('opened');
await press(/^Home$/);
await wait(1500);
let found = false;
for (let i = 0; i < 25 && !found; i++) { found = nodes().some((q) => /^Update$/.test(q.t)); if (!found) await wait(2000); }
shot('update-found');
check(found, 'the older version found the new one by itself');
await press(/^Update$/);
await wait(1500); shot('asks-once');
// Android's "allow this app to install updates", once
sh('uiautomator dump /sdcard/ui.xml');
if (/settings/i.test(sh('dumpsys activity activities').match(/topResumedActivity[^\n]*/)?.[0] || '')) { check(true, 'Android asks once to allow updates'); await press(/allow from this source|install unknown/i); await wait(800); sh('input keyevent 4'); await wait(2000); }
if (/tomocco/.test(sh('dumpsys activity activities').match(/topResumedActivity[^\n]*/)?.[0] || '')) await press(/^Update$/);
await wait(2500); shot('installer');
await press(/^(Update|Install)$/, 12, /packageinstaller/);
for (let i = 0; i < 25 && version() !== want; i++) await wait(1500);
await wait(1500); shot('installed');
check(version() === want, 'updated through Android itself', version());
sh(`am start -W -n ${PKG}/.MainActivity`); await wait(9000); shot('new-version');
check(sh(`pidof ${PKG}`).trim(), 'the new version runs');
const log = adb('logcat', '-d', '-v', 'time');
fs.writeFileSync(path.join(out, 'logcat.txt'), log);
check(!/FATAL EXCEPTION/.test(log.split('\n').filter((l) => /tomocco|FATAL/.test(l)).join('\n')), 'no crashes', log.split('\n').filter((l) => /FATAL EXCEPTION/.test(l)).join());
console.log(log.split('\n').filter((l) => / W\/Tomocco/.test(l)).join('\n').slice(0, 3000));
console.log(bad ? `${bad} problem(s)` : 'all good');
process.exit(0);
