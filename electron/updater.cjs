// Auto-update: downloads new app bundles (UI + app logic) from GitHub Releases and swaps them in on restart.
// The Electron runtime itself stays the same, so updates are small and need no reinstall or code signing.
const { app, net } = require('electron');
const path = require('path');
const ofs = require('original-fs');
const crypto = require('crypto');

const FEED = 'https://api.github.com/repos/Tomo4t/tomocco-music/releases/latest';
const ASSET = /^tomocco-update-.*\.asar$/i;

function cmp(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

function createUpdater({ currentVersion, onState }) {
  const dir = path.join(app.getPath('userData'), 'updates');
  let state = { status: 'idle', current: currentVersion };
  const set = (p) => {
    state = { ...state, ...p };
    onState(state);
  };

  async function check({ manual = false } = {}) {
    if (state.status === 'downloading') return state;
    set({ status: 'checking', error: null });
    try {
      const r = await net.fetch(FEED, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'TomoccoMusic' } });
      if (r.status === 404) return set({ status: 'none', note: manual ? 'No updates published yet' : null });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const rel = await r.json();
      const version = String(rel.tag_name || '').replace(/^v/, '');
      if (!version || cmp(version, currentVersion) <= 0) return set({ status: 'latest', latest: version });
      // already downloaded?
      try {
        const cur = JSON.parse(ofs.readFileSync(path.join(dir, 'current.json'), 'utf8'));
        if (cur.version === version && !cur.failed && ofs.existsSync(path.join(dir, cur.file))) return set({ status: 'ready', latest: version, notes: rel.body || '' });
      } catch {}
      const asset = (rel.assets || []).find((a) => ASSET.test(a.name));
      if (!asset) return set({ status: 'latest', latest: version });
      const shaAsset = (rel.assets || []).find((a) => a.name === asset.name + '.sha256');
      set({ status: 'downloading', latest: version, progress: 0 });
      const res = await net.fetch(asset.browser_download_url);
      if (!res.ok) throw new Error('download HTTP ' + res.status);
      const total = Number(res.headers.get('content-length')) || asset.size || 0;
      const reader = res.body.getReader();
      const chunks = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(Buffer.from(value));
        got += value.length;
        if (total) set({ progress: got / total });
      }
      const buf = Buffer.concat(chunks);
      const hash = crypto.createHash('sha256').update(buf).digest('hex');
      if (shaAsset) {
        const want = (await (await net.fetch(shaAsset.browser_download_url)).text()).trim().split(/\s+/)[0].toLowerCase();
        if (want && want !== hash) throw new Error('download corrupted (checksum mismatch)');
      }
      ofs.mkdirSync(dir, { recursive: true });
      const file = `app-${version}.asar`;
      const tmp = path.join(dir, file + '.part');
      ofs.writeFileSync(tmp, buf);
      ofs.renameSync(tmp, path.join(dir, file));
      ofs.writeFileSync(path.join(dir, 'current.json'), JSON.stringify({ version, file, sha256: hash, booting: false, failed: false }, null, 2));
      // tidy older bundles
      for (const f of ofs.readdirSync(dir)) if (/^app-.*\.asar$/.test(f) && f !== file && f !== currentBundleName()) try { ofs.unlinkSync(path.join(dir, f)); } catch {}
      return set({ status: 'ready', latest: version, notes: rel.body || '', progress: 1 });
    } catch (e) {
      return set({ status: 'error', error: String(e.message || e) });
    }
  }

  function currentBundleName() {
    return process.env.TM_BUNDLE ? path.basename(process.env.TM_BUNDLE) : null;
  }

  /** Called once the app has started fine: the running bundle is good. */
  function markBootOk() {
    try {
      const f = path.join(dir, 'current.json');
      const cur = JSON.parse(ofs.readFileSync(f, 'utf8'));
      if (cur.booting) {
        cur.booting = false;
        ofs.writeFileSync(f, JSON.stringify(cur, null, 2));
      }
    } catch {}
  }

  function restart() {
    app.relaunch();
    app.exit(0);
  }

  return { check, restart, markBootOk, get: () => state };
}

module.exports = { createUpdater };
