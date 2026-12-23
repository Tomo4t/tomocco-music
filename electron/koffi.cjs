// The native helper (koffi). In an installed update everything sits in one .asar file, and Windows can't load a program part
// from inside it: Electron then unpacks a new 1.5 MB copy into the temp folder at every start, and Windows keeps it there for
// good. So one copy is kept next to the update and loaded from there.
const fs = require('fs');
const ofs = require('original-fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

let koffi = null;
/** One lasting copy of the helper in the app's own folder; null when there's no need for one, or it can't be made. */
function lasting() {
  if (process.platform !== 'win32' || !process.env.TM_BUNDLE) return null;
  try {
    const bytes = fs.readFileSync(path.join(__dirname, '..', 'node_modules', 'koffi', 'build', 'koffi', 'win32_x64', 'koffi.node'));
    const dir = path.dirname(process.env.TM_BUNDLE);
    const file = path.join(dir, `koffi-${crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 16)}.node`);
    let same = false;
    try {
      same = ofs.readFileSync(file).equals(bytes);
    } catch {}
    if (!same) {
      ofs.writeFileSync(file + '.part', bytes);
      ofs.renameSync(file + '.part', file);
    }
    for (const f of ofs.readdirSync(dir)) if (/^koffi-.*\.node$/.test(f) && path.join(dir, f) !== file) try { ofs.unlinkSync(path.join(dir, f)); } catch {}
    setTimeout(() => sweep(bytes), 8000).unref?.();
    return file;
  } catch {
    return null;
  }
}
/** The copies earlier versions left in the temp folder: only files that are exactly this helper. */
async function sweep(bytes) {
  try {
    for (const f of await ofs.promises.readdir(os.tmpdir())) {
      if (!/\.tmp\.node$/i.test(f)) continue;
      const p = path.join(os.tmpdir(), f);
      try {
        if ((await ofs.promises.stat(p)).size === bytes.length && (await ofs.promises.readFile(p)).equals(bytes)) await ofs.promises.unlink(p);
      } catch {} // (in use)
    }
  } catch {}
}
module.exports = function getKoffi() {
  if (koffi) return koffi;
  const file = lasting();
  if (!file) return (koffi = require('koffi'));
  // (here, because Electron makes its temporary copy before it gets as far as process.dlopen)
  const kinds = require('module')._extensions;
  const real = kinds['.node'];
  kinds['.node'] = (m, f) => real(m, path.basename(String(f)) === 'koffi.node' ? file : f);
  try {
    koffi = require('koffi');
  } finally {
    kinds['.node'] = real;
  }
  return koffi;
};
