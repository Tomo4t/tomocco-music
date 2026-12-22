// Tomocco Music bootstrap.
// Loads the newest downloaded app bundle (auto-update) if there is one, otherwise the built-in code.
// If an update crashes on start, it is marked bad and the built-in version runs instead.
const { app } = require('electron');
const path = require('path');
const ofs = require('original-fs');

app.setName('Tomocco Music');

function cmp(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

function pick() {
  if (process.env.TM_NO_UPDATES) return null;
  try {
    const dir = path.join(app.getPath('userData'), 'updates');
    const file = path.join(dir, 'current.json');
    const cur = JSON.parse(ofs.readFileSync(file, 'utf8'));
    const bundle = path.join(dir, cur.file);
    if (cur.failed || cmp(cur.version, app.getVersion()) <= 0 || !ofs.existsSync(bundle)) return null;
    if (cur.booting) {
      // last start with this bundle never finished -> don't use it again
      cur.failed = true;
      cur.booting = false;
      ofs.writeFileSync(file, JSON.stringify(cur, null, 2));
      return null;
    }
    cur.booting = true;
    ofs.writeFileSync(file, JSON.stringify(cur, null, 2));
    return { bundle, version: cur.version };
  } catch {
    return null;
  }
}

// inherited from the version that restarted the app: whoever runs now decides again
if (process.env.TM_BUNDLE) {
  delete process.env.TM_BUNDLE;
  delete process.env.TM_BUNDLE_VERSION;
}

// Already open? Then this start only wakes that one up, and mustn't touch the update's notes.
const first = app.requestSingleInstanceLock();
const upd = first ? pick() : null;
if (!first) app.exit(0);
else if (upd) {
  process.env.TM_BUNDLE = upd.bundle;
  process.env.TM_BUNDLE_VERSION = upd.version;
  try {
    require(path.join(upd.bundle, 'electron', 'main.cjs'));
  } catch (e) {
    console.error('update bundle failed, using built-in', e);
    delete process.env.TM_BUNDLE;
    delete process.env.TM_BUNDLE_VERSION;
    try {
      // half of it is loaded already: note that it's bad and start again cleanly, with the built-in version
      const file = path.join(app.getPath('userData'), 'updates', 'current.json');
      const cur = JSON.parse(ofs.readFileSync(file, 'utf8'));
      ofs.writeFileSync(file, JSON.stringify({ ...cur, failed: true, booting: false }, null, 2));
      app.relaunch(process.env.PORTABLE_EXECUTABLE_FILE ? { execPath: process.env.PORTABLE_EXECUTABLE_FILE, args: [] } : undefined);
      app.exit(0);
    } catch {
      require('./main.cjs');
    }
  }
} else {
  require('./main.cjs');
}
