// Writes info.json for sign.sh: what phones are told about the new version (size and checksum come after signing).
// node android/sign/info.mjs <folder> "what's new"
import fs from 'node:fs';
const v = fs.readFileSync('android/version.txt', 'utf8').trim();
const [a, b, c] = v.split('.').map(Number);
fs.writeFileSync(`${process.argv[2]}/info.json`, JSON.stringify({ version: v, code: a * 10000 + b * 100 + c, file: 'TomoccoMusic.apk', size: 'SIZE', sha256: 'SHA256', notes: process.argv[3] || '' }));
