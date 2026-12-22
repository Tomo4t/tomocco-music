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
    try {
      if (guard && JSON.parse(fs.readFileSync(guard, 'utf8')).busy) return (off = true), null;
    } catch {}
    if (guard) fs.writeFileSync(guard, '{"busy":true}');
    const koffi = require('koffi');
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
    if (buf.readUInt32LE(0) === ownPid) continue;
    if (api.attr(h, 14, buf, 4) === 0 && buf.readUInt32LE(0)) continue; // hidden by Windows (other desktops, sleeping apps)
    if (api.attr(h, 9, buf, 16) !== 0) continue;
    const x = buf.readInt32LE(0);
    const y = buf.readInt32LE(4);
    const r = { id: Number(h), x, y, width: buf.readInt32LE(8) - x, height: buf.readInt32LE(12) - y };
    if (r.width > 120 && r.height > 80) out.push(r);
  }
  return out;
}
module.exports = { load, buttonDown, list, status: () => ({ on: !!api, error }) };
