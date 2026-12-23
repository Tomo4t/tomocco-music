// Windows-only: is a mouse button down, and which windows are open and where (positions only, no titles or contents).
// Used by the whole-screen lyrics. Every call here only reads.
const fs = require('fs');

let api = null;
let off = process.platform !== 'win32';
let error = null;
function load(guard) {
  if (api || off) return api;
  try {
    // its own crash guard: if loading ever takes the app down, it stays off next time
    // (three times in a row: once can be a power cut at just that moment)
    let tries = 0;
    try {
      if (guard) tries = Number(JSON.parse(fs.readFileSync(guard, 'utf8')).busy) || 0;
    } catch {}
    if (tries >= 3) return (off = true), null;
    if (guard) fs.writeFileSync(guard, JSON.stringify({ busy: tries + 1 }));
    const koffi = require('./koffi.cjs')();
    const u = koffi.load('user32.dll');
    const dwm = koffi.load('dwmapi.dll');
    api = {
      key: u.func('int16 __stdcall GetAsyncKeyState(int vk)'),
      swapped: u.func('int __stdcall GetSystemMetrics(int i)'),
      top: u.func('uintptr_t __stdcall GetTopWindow(uintptr_t h)'),
      next: u.func('uintptr_t __stdcall GetWindow(uintptr_t h, uint32 cmd)'),
      visible: u.func('int __stdcall IsWindowVisible(uintptr_t h)'),
      iconic: u.func('int __stdcall IsIconic(uintptr_t h)'),
      style: u.func('int32 __stdcall GetWindowLongW(uintptr_t h, int i)'),
      pid: u.func('GetWindowThreadProcessId', 'uint32', ['uintptr_t', 'void *']),
      attr: dwm.func('DwmGetWindowAttribute', 'int32', ['uintptr_t', 'uint32', 'void *', 'uint32']),
      ...(() => {
        const k = koffi.load('kernel32.dll');
        return {
          open: k.func('uintptr_t __stdcall OpenProcess(uint32 access, int inherit, uint32 pid)'),
          exe: k.func('QueryFullProcessImageNameW', 'int', ['uintptr_t', 'uint32', 'void *', 'void *']),
          close: k.func('int __stdcall CloseHandle(uintptr_t h)'),
        };
      })(),
      shell: u.func('uintptr_t __stdcall GetShellWindow()'),
    };
    buttonDown();
    list(process.pid);
    if (guard) fs.writeFileSync(guard, '{"ok":true}');
  } catch (e) {
    error = String(e && e.message ? e.message : e).slice(0, 200);
    off = true;
    api = null;
    try {
      if (guard) fs.writeFileSync(guard, JSON.stringify({ ok: false, error }));
    } catch {}
  }
  return api;
}
/** Is the main mouse button down right now? */
function buttonDown() {
  if (!api) return false;
  return (api.key(api.swapped(23) ? 2 : 1) & 0x8000) !== 0;
}
const names = new Map();
/** "Code.exe" -> "Code": the program behind a window (its name only). */
function appName(pid) {
  if (names.has(pid)) return names.get(pid);
  let name = '';
  const h = api.open(0x1000, 0, pid);
  if (h) {
    const buf = Buffer.alloc(1040);
    const len = Buffer.alloc(4);
    len.writeUInt32LE(519);
    if (api.exe(h, 0, buf, len)) name = buf.toString('utf16le', 0, len.readUInt32LE(0) * 2).split('\\').pop().replace(/\.exe$/i, '');
    api.close(h);
  }
  if (names.size > 200) names.clear();
  names.set(pid, name);
  return name;
}
/** Is Alt held? Then, and only then, words can be picked up. */
function optionDown() {
  return !!api && (api.key(0x12) & 0x8000) !== 0;
}
/** Open windows, front to back, in real screen pixels. */
function list(ownPid) {
  if (!api) return [];
  const out = [];
  const buf = Buffer.alloc(16);
  const shell = Number(api.shell());
  let h = api.top(0);
  for (let n = 0; h && n < 600 && out.length < 14; n++, h = api.next(h, 2)) {
    if (!api.visible(h) || api.iconic(h) || Number(h) === shell) continue;
    const ex = api.style(h, -20);
    if (ex & 0x80 || ex & 0x20) continue; // tool windows and click-through overlays
    api.pid(h, buf);
    const pid = buf.readUInt32LE(0);
    if (pid === ownPid) continue;
    if (api.attr(h, 14, buf, 4) === 0 && buf.readUInt32LE(0)) continue; // hidden by Windows (other desktops, sleeping apps)
    if (api.attr(h, 9, buf, 16) !== 0) continue;
    const x = buf.readInt32LE(0);
    const y = buf.readInt32LE(4);
    const r = { id: Number(h), x, y, width: buf.readInt32LE(8) - x, height: buf.readInt32LE(12) - y };
    if (!(r.width > 120 && r.height > 80)) continue;
    if (out.length < 4) r.app = appName(pid);
    out.push(r);
  }
  return out;
}
// ---------- a tiny picture of a screen ----------
// Electron's own way (desktopCapturer) copies every screen at full size and holds up the whole app for up to half a second
// each time. This one shrinks the picture while copying, on another thread, so nothing waits for it.
let gdi = null;
let gdiOff = process.platform !== 'win32';
let gdiBusy = false;
function gdiLoad(guard) {
  if (gdi || gdiOff) return gdi;
  let tries = 0;
  try {
    tries = JSON.parse(fs.readFileSync(guard, 'utf8')).tries || 0;
  } catch {}
  if (tries >= 2) return (gdiOff = true), null; // twice in a row the app never got past the first picture
  try {
    fs.writeFileSync(guard, JSON.stringify({ tries: tries + 1 }));
    const koffi = require('./koffi.cjs')();
    const u = koffi.load('user32.dll');
    const g = koffi.load('gdi32.dll');
    gdi = {
      guard,
      getDC: u.func('uintptr_t __stdcall GetDC(uintptr_t h)'),
      releaseDC: u.func('int __stdcall ReleaseDC(uintptr_t h, uintptr_t dc)'),
      memDC: g.func('uintptr_t __stdcall CreateCompatibleDC(uintptr_t dc)'),
      deleteDC: g.func('int __stdcall DeleteDC(uintptr_t dc)'),
      bitmap: g.func('uintptr_t __stdcall CreateCompatibleBitmap(uintptr_t dc, int w, int h)'),
      select: g.func('uintptr_t __stdcall SelectObject(uintptr_t dc, uintptr_t o)'),
      deleteObject: g.func('int __stdcall DeleteObject(uintptr_t o)'),
      mode: g.func('int __stdcall SetStretchBltMode(uintptr_t dc, int m)'),
      origin: g.func('int __stdcall SetBrushOrgEx(uintptr_t dc, int x, int y, void *p)'),
      stretch: g.func('int __stdcall StretchBlt(uintptr_t to, int x, int y, int w, int h, uintptr_t from, int sx, int sy, int sw, int sh, uint32 op)'),
      bits: g.func('int __stdcall GetDIBits(uintptr_t dc, uintptr_t bmp, uint32 start, uint32 lines, void *out, void *info, uint32 usage)'),
    };
  } catch (e) {
    error = 'picture: ' + String(e?.message || e).slice(0, 160);
    gdiOff = true;
    gdi = null;
  }
  return gdi;
}
/** `r`: the screen in real pixels. Gives BGRA pixels, w x h, top row first; null when this way isn't available. */
async function picture(r, w, h, guard) {
  const a = gdiLoad(guard);
  if (!a || gdiBusy) return null;
  gdiBusy = true;
  const from = a.getDC(0);
  const dc = from ? a.memDC(from) : 0;
  const bmp = dc ? a.bitmap(from, w, h) : 0;
  try {
    if (!bmp) return null;
    const old = a.select(dc, bmp);
    a.mode(dc, 4); // HALFTONE: averages, so small text still counts as detail
    a.origin(dc, 0, 0, null);
    const ok = await new Promise((done) => a.stretch.async(dc, 0, 0, w, h, from, r.x, r.y, r.width, r.height, 0x00cc0020, (e, v) => done(!e && v)));
    a.select(dc, old);
    if (!ok) return null;
    const info = Buffer.alloc(44);
    info.writeUInt32LE(40, 0);
    info.writeInt32LE(w, 4);
    info.writeInt32LE(-h, 8); // top row first
    info.writeUInt16LE(1, 12);
    info.writeUInt16LE(32, 14);
    const out = Buffer.alloc(w * h * 4);
    if (a.bits(dc, bmp, 0, h, out, info, 0) !== h) return null;
    if (a.guard) (fs.writeFileSync(a.guard, '{"ok":true}'), (a.guard = null));
    return out;
  } catch (e) {
    error = 'picture: ' + String(e?.message || e).slice(0, 160);
    gdiOff = true;
    return null;
  } finally {
    if (bmp) a.deleteObject(bmp);
    if (dc) a.deleteDC(dc);
    if (from) a.releaseDC(0, from);
    gdiBusy = false;
  }
}
module.exports = { picture, load, buttonDown, optionDown, list, status: () => ({ on: !!api, error }) };
