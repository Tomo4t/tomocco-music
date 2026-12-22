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
module.exports = { load, buttonDown, optionDown, list, status: () => ({ on: !!api, error }) };
