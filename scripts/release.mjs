// Publish an auto-update: builds the UI, packs the app code into one .asar,
// and uploads it as a GitHub Release on Tomo4t/tomocco-music (needs the GitHub CLI, logged in).
//   1) bump "version" in package.json   2) npm run release -- "What's new text"
import { execSync } from 'child_process';
import fs from 'fs';
import crypto from 'crypto';
import path from 'path';
import { createPackage } from '@electron/asar';

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const v = pkg.version;
const notes = process.argv.slice(2).join(' ') || `Tomocco Music ${v}`;
execSync('npx vite build', { stdio: 'inherit' });
const stage = path.resolve('.release-stage');
fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(stage);
fs.cpSync('dist', path.join(stage, 'dist'), { recursive: true });
fs.cpSync('electron', path.join(stage, 'electron'), { recursive: true });
fs.copyFileSync('package.json', path.join(stage, 'package.json'));
fs.mkdirSync(path.join(stage, 'build'), { recursive: true });
fs.copyFileSync('build/icon.png', path.join(stage, 'build', 'icon.png'));
// koffi (native window helpers): JS + the macOS and Windows binaries
execSync('node scripts/prep-koffi.mjs', { stdio: 'inherit' });
const kdst = path.join(stage, 'node_modules', 'koffi');
fs.mkdirSync(kdst, { recursive: true });
for (const f of ['index.cjs', 'package.json']) fs.copyFileSync(path.join('node_modules/koffi', f), path.join(kdst, f));
for (const d of ['src', 'lib', 'build/koffi/darwin_arm64', 'build/koffi/darwin_x64', 'build/koffi/win32_x64']) if (fs.existsSync(path.join('node_modules/koffi', d))) fs.cpSync(path.join('node_modules/koffi', d), path.join(kdst, d), { recursive: true });
fs.mkdirSync(path.join(stage, 'vendor-koffi'), { recursive: true });
fs.mkdirSync('release', { recursive: true });
const out = path.resolve(`release/tomocco-update-${v}.asar`);
await createPackage(stage, out);
const sha = crypto.createHash('sha256').update(fs.readFileSync(out)).digest('hex');
fs.writeFileSync(out + '.sha256', sha + '\n');
fs.rmSync(stage, { recursive: true, force: true });
console.log('built', out, sha);
if (process.env.NO_UPLOAD) process.exit(0);
execSync(`gh release create v${v} "${out}" "${out}.sha256" --repo Tomo4t/tomocco-music --title "v${v}" --notes ${JSON.stringify(notes)}`, { stdio: 'inherit' });
console.log('published v' + v);
