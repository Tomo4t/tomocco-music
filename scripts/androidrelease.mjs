// Publishes the Android app: builds it signed, and puts it in the "android" release that the app updates itself from.
//   1. raise android/version.txt   2. node scripts/androidrelease.mjs "what's new"
// Needs android/keystore.properties (file=, password=, alias=) with the key of the first version. It's never in the repository.
import { execFileSync, execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
const REPO = 'Tomo4t/tomocco-music';
const gh = (...a) => execFileSync('gh', ['api', ...a], { encoding: 'utf8', maxBuffer: 1 << 26 });
const v = fs.readFileSync('android/version.txt', 'utf8').trim();
const [a, b, c] = v.split('.').map(Number);
if (!process.env.BUILT) (execSync('npx vite build', { stdio: 'inherit' }), execSync('gradle -p android assembleRelease -q', { stdio: 'inherit' }));
const apk = 'android/app/build/outputs/apk/release/app-release.apk';
const data = fs.readFileSync(apk);
fs.mkdirSync('release', { recursive: true });
fs.copyFileSync(apk, 'release/TomoccoMusic.apk');
fs.writeFileSync('release/android.json', JSON.stringify({ version: v, code: a * 10000 + b * 100 + c, file: 'TomoccoMusic.apk', size: data.length, sha256: createHash('sha256').update(data).digest('hex'), notes: process.argv[2] || '' }));
let rel;
try {
  rel = JSON.parse(gh(`repos/${REPO}/releases/tags/android`));
} catch {
  // never "latest": that one is the computer version's
  rel = JSON.parse(gh('-X', 'POST', `repos/${REPO}/releases`, '-f', 'tag_name=android', '-f', 'target_commitish=main', '-f', 'name=Tomocco Music for Android', '-F', 'prerelease=true', '-f', 'make_latest=false', '-f', 'body=Open this page on your phone and tap **TomoccoMusic.apk**. The app updates itself after that.'));
}
// the app first, then the small file that tells phones about it
for (const f of ['TomoccoMusic.apk', 'android.json', ...process.argv.slice(3)]) {
  const old = rel.assets.find((x) => x.name === f);
  if (old) gh('-X', 'DELETE', `repos/${REPO}/releases/assets/${old.id}`);
  gh('-X', 'POST', '-H', `Content-Type: ${f.endsWith('.apk') ? 'application/vnd.android.package-archive' : 'application/json'}`, '--input', `release/${f}`, `https://uploads.github.com/repos/${REPO}/releases/${rel.id}/assets?name=${f}`);
  console.log('published', f);
}
