// Auto-update: downloads new app bundles (UI + app logic) from GitHub Releases and swaps them in on restart.
// The Electron runtime itself stays the same, so updates are small and need no reinstall or code signing.
const { app, net } = require('electron');
const path = require('path');
const ofs = require('original-fs');
const crypto = require('crypto');

const FEED = 'https://api.github.com/repos/Tomo4t/tomocco-music/releases/latest';
const PAGE = 'https://github.com/Tomo4t/tomocco-music/releases';
const UA = { 'User-Agent': 'TomoccoMusic' };
/** The newest release. GitHub only answers its API 60 times an hour per internet connection, and many homes can share one:
 *  then the ordinary "latest" link, which has no such limit, says the same thing. */
async function newest() {
  try {
    const r = await net.fetch(FEED, { headers: { Accept: 'application/vnd.github+json', ...UA }, signal: AbortSignal.timeout(12000) });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } catch {
    // (Node's own fetch: Electron's doesn't say which address it ended up at)
    const r = await fetch(PAGE + '/latest', { method: 'HEAD', headers: UA, signal: AbortSignal.timeout(12000) });
    const v = /\/tag\/v?(\d+\.\d+\.\d+)$/.exec(r.url || '')?.[1];
    if (!v) throw new Error('GitHub can’t be reached (HTTP ' + r.status + ')');
    const name = `tomocco-update-${v}.asar`;
    return { tag_name: 'v' + v, body: '', assets: [name, name + '.sha256'].map((n) => ({ name: n, browser_download_url: `${PAGE}/download/v${v}/${n}` })) };
  }
}
const ASSET = /^tomocco-update-.*\.asar$/i;

function cmp(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

const updatesDir = () => path.join(app.getPath('userData'), 'updates');
const readJSON = (f) => {
  try {
    return JSON.parse(ofs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
};
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** This start only woke up the app that's open already: take back boot.cjs's note that the update is being tried. */
function notStarting() {
  if (!process.env.TM_BUNDLE) return;
  try {
    const f = path.join(updatesDir(), 'current.json');
    const cur = readJSON(f);
    if (cur?.booting && cur.version === process.env.TM_BUNDLE_VERSION) ofs.writeFileSync(f, JSON.stringify({ ...cur, booting: false }, null, 2));
  } catch {}
}
/** Before every restart: the next start must find out by itself which version it runs. */
function cleanEnv() {
  delete process.env.TM_BUNDLE;
  delete process.env.TM_BUNDLE_VERSION;
}

function createUpdater({ currentVersion, onState }) {
  const dir = updatesDir();
  // versions that didn't start here; after the second time they're left alone (once can be a power cut)
  const badFile = path.join(dir, 'failed.json');
  const isBad = (version) => (readJSON(badFile)?.[version] || 0) >= 2;
  const left = readJSON(path.join(dir, 'current.json'));
  if (left?.failed && !left.counted && left.version !== currentVersion) {
    try {
      const bad = readJSON(badFile) || {};
      bad[left.version] = (bad[left.version] || 0) + 1;
      ofs.writeFileSync(badFile, JSON.stringify(bad));
      ofs.writeFileSync(path.join(dir, 'current.json'), JSON.stringify({ ...left, counted: true }, null, 2));
    } catch {}
  }
  let state = { status: 'idle', current: currentVersion };
  let fails = 0;
  let retry = null;
  const set = (p) => {
    state = { ...state, ...p };
    onState(state);
  };

  async function check({ manual = false } = {}) {
    if (state.status === 'downloading' || state.status === 'checking') return state;
    set({ status: 'checking', error: null });
    try {
      const rel = await newest();
      if (!rel) return set({ status: 'none', note: manual ? 'No updates published yet' : null });
      const version = String(rel.tag_name || '').replace(/^v/, '');
      if (!version || cmp(version, currentVersion) <= 0) return set({ status: 'latest', latest: version });
      if (!manual && isBad(version)) return set({ status: 'none', latest: version, note: `Version ${version} didn’t start on this computer, so it’s skipped` });
      // already downloaded (and still in one piece)?
      try {
        const cur = readJSON(path.join(dir, 'current.json'));
        if (cur.version === version && !cur.failed && sha(ofs.readFileSync(path.join(dir, cur.file))) === cur.sha256) return set({ status: 'ready', latest: version, notes: rel.body || '' });
      } catch {}
      const asset = (rel.assets || []).find((a) => ASSET.test(a.name));
      if (!asset) return set({ status: 'latest', latest: version });
      const shaAsset = (rel.assets || []).find((a) => a.name === asset.name + '.sha256');
      set({ status: 'downloading', latest: version, progress: 0 });
      // a connection that goes quiet is given up after 30 s (and tried again), instead of waiting for ever
      const stop = new AbortController();
      let quiet = setTimeout(() => stop.abort(), 30000);
      const alive = () => (clearTimeout(quiet), (quiet = setTimeout(() => stop.abort(), 30000)));
      const res = await net.fetch(asset.browser_download_url, { headers: UA, signal: stop.signal });
      if (!res.ok) throw new Error('download HTTP ' + res.status);
      const total = Number(res.headers.get('content-length')) || asset.size || 0;
      const reader = res.body.getReader();
      const chunks = [];
      let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        alive();
        if (done) break;
        chunks.push(Buffer.from(value));
        got += value.length;
        if (total) set({ progress: got / total });
      }
      clearTimeout(quiet);
      const buf = Buffer.concat(chunks);
      const hash = sha(buf);
      if (!shaAsset) throw new Error('this update has no checksum, so it isn’t installed');
      const want = (await (await net.fetch(shaAsset.browser_download_url, { headers: UA, signal: AbortSignal.timeout(15000) })).text()).trim().split(/\s+/)[0].toLowerCase();
      if (want !== hash) throw new Error('download corrupted (checksum mismatch)');
      ofs.mkdirSync(dir, { recursive: true });
      const file = `app-${version}.asar`;
      const tmp = path.join(dir, file + '.part');
      ofs.writeFileSync(tmp, buf);
      ofs.renameSync(tmp, path.join(dir, file));
      ofs.writeFileSync(path.join(dir, 'current.json'), JSON.stringify({ version, file, sha256: hash, booting: false, failed: false }, null, 2));
      // tidy older bundles
      for (const f of ofs.readdirSync(dir)) if (/^app-.*\.asar$/.test(f) && f !== file && f !== currentBundleName()) try { ofs.unlinkSync(path.join(dir, f)); } catch {}
      fails = 0;
      return set({ status: 'ready', latest: version, notes: rel.body || '', progress: 1 });
    } catch (e) {
      // try again by itself: after 1, 3 and 10 minutes
      const wait = [1, 3, 10][fails++];
      clearTimeout(retry);
      if (wait) retry = setTimeout(() => check(), wait * 60000);
      return set({ status: 'error', error: e?.name === 'AbortError' || e?.name === 'TimeoutError' ? 'the connection to GitHub was too slow' : String(e.message || e), fails });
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
      // (two starts at once can have marked it as failed, though it runs)
      if (cur.booting || (cur.failed && process.env.TM_BUNDLE && cur.version === currentVersion)) {
        cur.booting = false;
        if (process.env.TM_BUNDLE && cur.version === currentVersion) cur.failed = false;
        ofs.writeFileSync(f, JSON.stringify(cur, null, 2));
      }
    } catch {}
  }

  function restart() {
    // (the portable version runs from a temporary folder that's gone by then: start the file you clicked)
    const portable = process.env.PORTABLE_EXECUTABLE_FILE;
    // a click on the app's icon may just have noted this update as being tried: it's about to get its first real start
    try {
      const f = path.join(dir, 'current.json');
      const cur = readJSON(f);
      if (cur?.booting && cur.version !== currentVersion) ofs.writeFileSync(f, JSON.stringify({ ...cur, booting: false }, null, 2));
    } catch {}
    cleanEnv();
    app.relaunch(portable ? { execPath: portable, args: [] } : undefined);
    app.exit(0);
  }

  return { check, restart, markBootOk, get: () => state };
}

module.exports = { createUpdater, notStarting, cleanEnv };
