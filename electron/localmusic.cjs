// Your own music files: finds them in the folders you choose, reads their tags, and serves them to the
// app through a private address (tmlocal://) that only knows files from those folders.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');

const TYPES = { '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg' };
const idOf = (file) => crypto.createHash('sha1').update(file).digest('hex').slice(0, 20);

function createLocalMusic(dataDir) {
  const indexFile = path.join(dataDir, 'local-music.json');
  const coverDir = path.join(dataDir, 'local-covers');
  let files = new Map(); // id -> { id, file, mtime, size, title, artist, album, no, dur, cover }
  try {
    for (const f of JSON.parse(fs.readFileSync(indexFile, 'utf8'))) files.set(f.id, f);
  } catch {}

  async function walk(dir, out, depth = 0) {
    if (depth > 8 || out.length > 20000) return;
    let list = [];
    try {
      list = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of list) {
      if (e.name.startsWith('.')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) await walk(p, out, depth + 1);
      else if (e.isFile() && TYPES[path.extname(e.name).toLowerCase()]) out.push(p);
    }
  }

  async function read(file, id, st) {
    // "Artist - Title.mp3" is the fallback when a file has no tags
    const base = path.basename(file, path.extname(file)).replace(/^\d{1,3}[\s._-]+(?=\D)/, '');
    const m = base.match(/^(.+?) - (.+)$/);
    const t = { id, file, mtime: st.mtimeMs, size: st.size, title: m ? m[2] : base, artist: m ? m[1] : '', album: '', no: 0, dur: 0, cover: false };
    try {
      const mm = require('./vendor/music-metadata.cjs');
      const r = await mm.parseFile(file, { duration: true });
      const c = r.common;
      if (c.title) t.title = c.title;
      if (c.artist) t.artist = c.artist;
      t.album = c.album || '';
      t.no = c.track?.no || 0;
      t.dur = Math.round(r.format.duration || 0);
      const pic = c.picture?.[0];
      if (pic?.data?.length && pic.data.length < 12e6) {
        await fs.promises.mkdir(coverDir, { recursive: true });
        await fs.promises.writeFile(path.join(coverDir, id), pic.data);
        t.cover = true;
      }
    } catch {}
    return t;
  }

  /** Look through the folders again. Only new and changed files are read. */
  async function scan(folders, onProgress) {
    const found = [];
    for (const f of folders) await walk(f, found);
    const next = new Map();
    let done = 0;
    for (const file of found) {
      const id = idOf(file);
      try {
        const st = await fs.promises.stat(file);
        const old = files.get(id);
        next.set(id, old && old.mtime === st.mtimeMs && old.size === st.size ? old : await read(file, id, st));
      } catch {}
      if (++done % 25 === 0) onProgress?.(done, found.length);
    }
    for (const [id, f] of files) if (!next.has(id) && f.cover) fs.promises.unlink(path.join(coverDir, id)).catch(() => {});
    files = next;
    try {
      await fs.promises.writeFile(indexFile, JSON.stringify([...files.values()]));
    } catch {}
    return list();
  }

  const list = () =>
    [...files.values()]
      .sort((a, b) => (a.artist || '~').localeCompare(b.artist || '~') || a.album.localeCompare(b.album) || a.no - b.no || a.title.localeCompare(b.title))
      .map((f) => ({ id: f.id, title: f.title, artist: f.artist, album: f.album, no: f.no, dur: f.dur, cover: f.cover }));

  /** tmlocal://track/<id> and tmlocal://cover/<id>, with seeking (byte ranges). */
  async function handle(request) {
    const u = new URL(request.url);
    const f = files.get(u.pathname.slice(1));
    if (!f) return new Response('not found', { status: 404 });
    if (u.host === 'cover') {
      try {
        const data = await fs.promises.readFile(path.join(coverDir, f.id));
        return new Response(data, { headers: { 'Content-Type': data[0] === 0x89 ? 'image/png' : 'image/jpeg', 'Access-Control-Allow-Origin': '*' } });
      } catch {
        return new Response('no cover', { status: 404 });
      }
    }
    if (u.host !== 'track') return new Response('not found', { status: 404 });
    let size;
    try {
      size = (await fs.promises.stat(f.file)).size;
    } catch {
      return new Response('gone', { status: 404 });
    }
    const type = TYPES[path.extname(f.file).toLowerCase()];
    const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
    let start = 0;
    let end = size - 1;
    if (m && (m[1] || m[2])) {
      if (m[1]) ((start = Number(m[1])), m[2] && (end = Math.min(end, Number(m[2]))));
      else start = Math.max(0, size - Number(m[2]));
      if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    }
    const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1), 'Access-Control-Allow-Origin': '*' };
    if (m) headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    return new Response(Readable.toWeb(fs.createReadStream(f.file, { start, end })), { status: m ? 206 : 200, headers });
  }
  return { scan, list, handle };
}
module.exports = { createLocalMusic };
