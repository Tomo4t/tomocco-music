// macOS-only window flags the Electron API can't set precisely.
// Talks to the Objective-C runtime through koffi (FFI) to set the mini player's
// NSWindow collectionBehavior + level:
//   follow : stays in the same spot on every Space AND on top of other apps' full-screen spaces,
//            and stays put while you swipe between Spaces (Stationary)
//   pin    : lives only on the Space / full-screen app it was pinned on
// A guard file makes sure a crash here can never stop the app from starting again.
const path = require('path');
const fs = require('fs');
const { app } = require('electron');

const B = {
  CanJoinAllSpaces: 1 << 0,
  MoveToActiveSpace: 1 << 1,
  Managed: 1 << 2,
  Stationary: 1 << 4,
  IgnoresCycle: 1 << 6,
  FullScreenAuxiliary: 1 << 8,
  CanJoinAllApplications: 1 << 18, // macOS 13+: also show on other apps' full-screen spaces
};
const LEVEL_TOP = 1000; // NSScreenSaverWindowLevel: above everything

let api = null;
let disabled = false;
let lastError = null;
let lastBehavior = null;
const guardFile = () => path.join(app.getPath('userData'), 'macwin-guard.json');

function readGuard() {
  try {
    return JSON.parse(fs.readFileSync(guardFile(), 'utf8'));
  } catch {
    return {};
  }
}
function writeGuard(g) {
  const prev = readGuard();
  if (prev.noSticky && g.noSticky === undefined) g = { ...g, noSticky: true };
  try {
    fs.writeFileSync(guardFile(), JSON.stringify(g));
  } catch {}
}

function load() {
  if (api || disabled || process.platform !== 'darwin') return api;
  const g = readGuard();
  if (g.inProgress && g.sticky) {
    // crashed while making windows fixed-while-swiping: keep everything else, drop just that
    writeGuard({ noSticky: true });
  } else if (g.inProgress) {
    // last time we crashed in here -> never try again (falls back to Electron's own API)
    writeGuard({ disabled: true, reason: 'crashed during native call' });
    disabled = true;
    return null;
  }
  if (!g.inProgress && g.disabled) {
    lastError = g.reason || 'disabled after a crash';
    disabled = true;
    return null;
  }
  try {
    const koffi = require('koffi');
    const objc = koffi.load('/usr/lib/libobjc.A.dylib');
    const sel = objc.func('uint64 sel_registerName(const char *name)');
    const send0 = objc.func('objc_msgSend', 'uint64', ['uint64', 'uint64']);
    const send1 = objc.func('objc_msgSend', 'uint64', ['uint64', 'uint64', 'uint64']);
    const sendL = objc.func('objc_msgSend', 'uint64', ['uint64', 'uint64', 'int64']);
    const sendD = objc.func('objc_msgSend', 'void', ['uint64', 'uint64', 'double']);
    // Electron's ElectronNSPanel overrides setCollectionBehavior: and always ORs in
    // CanJoinAllSpaces|FullScreenAuxiliary (so "pin to one Space" could never stick).
    // Call NSWindow's own implementation instead via objc_msgSendSuper.
    const ObjcSuper = koffi.struct('tm_objc_super', { receiver: 'uint64', super_class: 'uint64' });
    const sendSuper1 = objc.func('objc_msgSendSuper', 'uint64', [koffi.pointer(ObjcSuper), 'uint64', 'uint64']);
    const getClass = objc.func('uint64 objc_getClass(const char *name)');
    const NSWindowClass = getClass('NSWindow');
    const S = {};
    for (const n of ['window', 'setCollectionBehavior:', 'collectionBehavior', 'setLevel:', 'setHidesOnDeactivate:', 'setCanHide:'])
      S[n] = sel(n);
    for (const n of ['windowNumber', 'setWantsLayer:', 'layer', 'setCornerRadius:', 'setMasksToBounds:']) S[n] = sel(n);
    // --- SkyLight (private) for "fixed while swiping": a space that sits above all Spaces ---
    let sky = null;
    try {
      const sl = koffi.load('/System/Library/PrivateFrameworks/SkyLight.framework/SkyLight');
      const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation');
      sky = {
        cid: sl.func('int SLSMainConnectionID()'),
        spaceCreate: sl.func('uint64 SLSSpaceCreate(int cid, int one, int zero)'),
        setLevel: sl.func('int SLSSpaceSetAbsoluteLevel(int cid, uint64 sid, int level)'),
        show: sl.func('SLSShowSpaces', 'int', ['int', 'uint64']),
        activeSpace: sl.func('uint64 SLSGetActiveSpace(int cid)'),
        moveWindows: sl.func('SLSSpaceAddWindowsAndRemoveFromSpaces', 'int', ['int', 'uint64', 'uint64', 'int']),
        numCreate: cf.func('CFNumberCreate', 'uint64', ['uint64', 'int', 'uint64']),
        numCreateBuf: cf.func('CFNumberCreate', 'uint64', ['uint64', 'int', 'void *']),
        arrCreate: cf.func('CFArrayCreate', 'uint64', ['uint64', 'void *', 'int64', 'uint64']),
        release: cf.func('void CFRelease(uint64 ref)'),
      };
      // optional extras (each may be missing on some macOS versions)
      const opt = (fn) => {
        try {
          return fn();
        } catch {
          return null;
        }
      };
      sky.menuBarDisplay = opt(() => sl.func('uint64 SLSCopyActiveMenuBarDisplayIdentifier(int cid)'));
      sky.displaySpace = opt(() => sl.func('uint64 SLSManagedDisplayGetCurrentSpace(int cid, uint64 uuid)'));
      sky.hide = opt(() => sl.func('SLSHideSpaces', 'int', ['int', 'uint64']));
      sky.removeFrom = opt(() => sl.func('SLSRemoveWindowsFromSpaces', 'int', ['int', 'uint64', 'uint64']));
      sky.addTo = opt(() => sl.func('SLSAddWindowsToSpaces', 'int', ['int', 'uint64', 'uint64']));
      sky.destroy = opt(() => sl.func('int SLSSpaceDestroy(int cid, uint64 sid)'));
    } catch (e) {
      sky = null;
    }
    const setBehavior = (w, bits) => sendSuper1({ receiver: w, super_class: NSWindowClass }, S['setCollectionBehavior:'], BigInt(bits));
    api = { send0, send1, sendL, sendD, S, setBehavior, sky };
  } catch (e) {
    console.error('macwin: native helper unavailable', e);
    lastError = String(e && e.message ? e.message : e).slice(0, 160);
    disabled = true;
    api = null;
  }
  return api;
}

function nsWindow(win) {
  const a = load();
  if (!a) return null;
  const buf = win.getNativeWindowHandle(); // NSView*
  const view = buf.readBigUInt64LE(0);
  if (!view) return null;
  const w = a.send0(view, a.S['window']);
  return w ? BigInt(w) : null;
}

const proven = new Set(); // native calls that already went well since the app started
/** The first call of each kind is watched by the guard file. After that the disk is left alone: this runs all the time, and
 *  being force-quit in the middle of a write looked like a crash (and switched the feature off). */
function guarded(fn, kind) {
  if (kind && proven.has(kind)) {
    try {
      return fn();
    } catch (e) {
      lastError = String(e && e.message ? e.message : e).slice(0, 160);
      return false;
    }
  }
  writeGuard({ inProgress: true });
  try {
    const r = fn();
    writeGuard({ ok: true });
    if (kind) proven.add(kind);
    return r;
  } catch (e) {
    lastError = String(e && e.message ? e.message : e).slice(0, 160);
    writeGuard({ ok: false, error: lastError });
    return false;
  }
}

/** Bring a window to the front without taking the keyboard. Always through Electron, never through koffi: macOS may move or
 *  resize the window on the way (a lyrics box as tall as the screen, say), and Electron then runs our JavaScript in
 *  the middle of the call. koffi makes its calls on a stack of its own, where V8 stops the whole app. */
const toFront = (win) => win.showInactive(); // (does orderFrontRegardless itself)

/** mode: 'follow' | 'pin'. Returns true if the native path was used. */
function applyMode(win, mode, onTop = true) {
  if (process.platform !== 'darwin' || !win || win.isDestroyed()) return false;
  const a = load();
  if (!a) return false;
  return guarded(() => {
    const w = nsWindow(win);
    if (!w) return false;
    a.sendL(w, a.S['setLevel:'], BigInt(onTop ? LEVEL_TOP : 0));
    a.send1(w, a.S['setHidesOnDeactivate:'], 0n);
    a.send1(w, a.S['setCanHide:'], 0n);
    const all = B.CanJoinAllSpaces | B.Stationary | B.IgnoresCycle | B.FullScreenAuxiliary | B.CanJoinAllApplications;
    a.setBehavior(w, all);
    lastBehavior = Number(a.send0(w, a.S['collectionBehavior']));
    toFront(win);
    if (mode === 'pin') {
      // it's now on the Space you're looking at; stop following -> it stays on this Space
      setTimeout(() => {
        if (win.isDestroyed()) return;
        guarded(() => {
          const w2 = nsWindow(win);
          if (!w2) return;
          a.setBehavior(w2, B.FullScreenAuxiliary | B.IgnoresCycle | B.Managed);
          lastBehavior = Number(a.send0(w2, a.S['collectionBehavior']));
          a.sendL(w2, a.S['setLevel:'], BigInt(onTop ? LEVEL_TOP : 0));
        }, 'pin');
      }, 200);
    }
    return true;
  }, 'mode');
}

/** Keep it above everything (some macOS events reset the level). */
function keepOnTop(win) {
  if (process.platform !== 'darwin' || !win || win.isDestroyed()) return;
  const a = load();
  if (!a) return;
  guarded(() => {
    const w = nsWindow(win);
    if (w) a.sendL(w, a.S['setLevel:'], BigInt(LEVEL_TOP));
  }, 'level');
}

// ---------- fixed-while-swiping ("sticky") ----------
let stickySpace = null;
function cfArrayOfNumbers(sky, values, type) {
  // type: 3 = kCFNumberSInt32Type, 4 = kCFNumberSInt64Type
  const nums = values.map((v) => {
    const b = Buffer.alloc(8);
    if (type === 3) b.writeInt32LE(Number(v));
    else b.writeBigInt64LE(BigInt(v));
    return sky.numCreateBuf(0, type, b);
  });
  const arr = Buffer.alloc(8 * nums.length);
  nums.forEach((n, i) => arr.writeBigUInt64LE(BigInt(n), i * 8));
  const ref = sky.arrCreate(0, arr, nums.length, 0); // no callbacks: we release the numbers ourselves later
  return { ref, nums };
}

/** The real Space the user is looking at (never our floating layer). */
function userSpace(sky, cid) {
  try {
    if (sky.menuBarDisplay && sky.displaySpace) {
      const uuid = sky.menuBarDisplay(cid);
      if (uuid) {
        const sid = sky.displaySpace(cid, uuid);
        sky.release(uuid);
        if (sid && (!stickySpace || BigInt(sid) !== BigInt(stickySpace))) return sid;
      }
    }
  } catch {}
  const act = sky.activeSpace(cid);
  if (act && (!stickySpace || BigInt(act) !== BigInt(stickySpace))) return act;
  return 0;
}

/** Take the floating layer away once nothing uses it. */
function releaseSticky() {
  if (process.platform !== 'darwin' || !stickySpace) return;
  const a = load();
  if (!a || !a.sky) return;
  const sky = a.sky;
  if (readGuard().noSticky) return;
  writeGuard({ inProgress: true, sticky: true });
  try {
    const cid = sky.cid();
    if (sky.hide) {
      const sp = cfArrayOfNumbers(sky, [stickySpace], 4);
      sky.hide(cid, sp.ref);
    }
    if (sky.destroy) sky.destroy(cid, stickySpace);
    writeGuard({ ok: true });
  } catch (e) {
    lastError = 'sticky release: ' + String(e && e.message ? e.message : e).slice(0, 120);
  }
  stickySpace = null;
}

/** Put windows in a Space that floats above every Space, so they don't move while you swipe. */
function setSticky(wins, on, toSpace) {
  if (process.platform !== 'darwin') return false;
  const a = load();
  if (!a || !a.sky) return false;
  if (readGuard().noSticky) return false;
  const sky = a.sky;
  writeGuard({ inProgress: true, sticky: true });
  try {
    const cid = sky.cid();
    const ids = wins
      .filter((w) => w && !w.isDestroyed())
      .map((w) => {
        const nsw = nsWindow(w);
        return nsw ? Number(a.send0(nsw, a.S['windowNumber'])) : 0;
      })
      .filter(Boolean);
    if (!ids.length) {
      writeGuard({ ok: true });
      return false;
    }
    let target;
    if (on) {
      if (!stickySpace) {
        stickySpace = sky.spaceCreate(cid, 1, 0);
        sky.setLevel(cid, stickySpace, 100);
        const sp = cfArrayOfNumbers(sky, [stickySpace], 4);
        sky.show(cid, sp.ref);
      }
      target = stickySpace;
    } else {
      target = toSpace || userSpace(sky, cid);
      if (!target) {
        writeGuard({ ok: true });
        return false;
      }
    }
    const wl = cfArrayOfNumbers(sky, ids, 3);
    if (!on && stickySpace && sky.removeFrom) {
      // explicitly leave the floating layer, or a "ghost" keeps riding along while you swipe
      const sp = cfArrayOfNumbers(sky, [stickySpace], 4);
      sky.removeFrom(cid, wl.ref, sp.ref);
    }
    sky.moveWindows(cid, target, wl.ref, 7);
    if (on && sky.addTo) {
      const sp = cfArrayOfNumbers(sky, [target], 4);
      sky.addTo(cid, wl.ref, sp.ref);
    }
    // bring them to the front so the change shows right away
    for (const w of wins) {
      if (w && !w.isDestroyed()) toFront(w);
    }
    writeGuard({ ok: true });
    return Number(target) || true;
  } catch (e) {
    lastError = 'sticky: ' + String(e && e.message ? e.message : e).slice(0, 140);
    writeGuard({ ok: false, error: lastError });
    return false;
  }
}

function activeSpace() {
  if (process.platform !== 'darwin') return 0;
  const a = load();
  if (!a || !a.sky) return 0;
  try {
    return userSpace(a.sky, a.sky.cid());
  } catch {
    return 0;
  }
}

function status() {
  const available = process.platform === 'darwin' ? !!load() : false;
  return { available, disabled, error: lastError, behavior: lastBehavior, sticky: !!stickySpace, stickyBlocked: !!readGuard().noSticky };
}

/** Allow the native path again after it was turned off (menu item). */
/** Round the corners of a whole window (so frosted glass doesn't end in square corners). */
function roundWindow(win, radius) {
  if (process.platform !== 'darwin' || !win || win.isDestroyed()) return false;
  const a = load();
  if (!a) return false;
  return guarded(() => {
    const view = win.getNativeWindowHandle().readBigUInt64LE(0);
    if (!view) return false;
    a.send1(view, a.S['setWantsLayer:'], 1n);
    const layer = a.send0(view, a.S['layer']);
    if (!layer) return false;
    a.sendD(BigInt(layer), a.S['setCornerRadius:'], Math.max(0, Number(radius) || 0));
    a.send1(BigInt(layer), a.S['setMasksToBounds:'], radius > 0 ? 1n : 0n);
    return true;
  });
}

// ---------- which app are you in? ----------
let fa = null;
let faLast = { at: 0, name: '', pid: 0 };
/** Name of the app in front ({ name, pid }), straight from macOS, whatever kind of window it uses. */
function frontApp() {
  if (process.platform !== 'darwin' || !load()) return faLast;
  if (Date.now() - faLast.at < 400) return faLast;
  faLast.at = Date.now();
  const guard = path.join(app.getPath('userData'), 'frontapp-guard.json');
  try {
    let first = false;
    if (!fa) {
      try {
        if (JSON.parse(fs.readFileSync(guard, 'utf8')).busy) return faLast;
      } catch {}
      fs.writeFileSync(guard, '{"busy":true}');
      first = true;
      const objc = require('koffi').load('/usr/lib/libobjc.A.dylib');
      const sel = objc.func('uint64 sel_registerName(const char *name)');
      fa = {
        obj: objc.func('objc_msgSend', 'uint64', ['uint64', 'uint64']),
        int: objc.func('objc_msgSend', 'int32', ['uint64', 'uint64']),
        str: objc.func('objc_msgSend', 'const char *', ['uint64', 'uint64']),
        cls: objc.func('uint64 objc_getClass(const char *name)')('NSWorkspace'),
        S: Object.fromEntries(['sharedWorkspace', 'frontmostApplication', 'localizedName', 'processIdentifier', 'UTF8String'].map((n) => [n, sel(n)])),
      };
    }
    const ws = fa.cls ? fa.obj(fa.cls, fa.S.sharedWorkspace) : 0;
    const a = ws ? fa.obj(ws, fa.S.frontmostApplication) : 0;
    if (a) {
      const pid = fa.int(a, fa.S.processIdentifier);
      const n = fa.obj(a, fa.S.localizedName);
      // (clicking our own mini player doesn't mean you left the app you were in)
      if (pid !== process.pid && n) faLast = { at: Date.now(), name: String(fa.str(n, fa.S.UTF8String) || ''), pid };
    }
    if (first) fs.writeFileSync(guard, '{"ok":true}');
  } catch (e) {
    lastError = 'front app: ' + String(e && e.message ? e.message : e).slice(0, 140);
  }
  return faLast;
}

// ---------- which windows are open, and where (positions only, no titles or contents) ----------
let wl = null;
let wlOff = false;
let wlLast = { at: 0, list: [] };
const wlGuard = () => path.join(app.getPath('userData'), 'winlist-guard.json');
function listWindows(ownPid) {
  if (process.platform !== 'darwin' || wlOff) return [];
  if (Date.now() - wlLast.at < 200) return wlLast.list;
  wlLast.at = Date.now();
  const front = frontApp().pid;
  try {
    let first = false;
    if (!wl) {
      // its own crash guard: if this ever takes the app down, it stays off next time
      try {
        if (JSON.parse(fs.readFileSync(wlGuard(), 'utf8')).busy) {
          wlOff = true;
          lastError = 'windows: switched off after a crash';
          return [];
        }
      } catch {}
      fs.writeFileSync(wlGuard(), '{"busy":true}');
      first = true;
      const koffi = require('koffi');
      const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics');
      const cf = koffi.load('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation');
      const str = cf.func('uint64 CFStringCreateWithCString(uint64 alloc, const char *s, uint32 enc)');
      wl = {
        copy: cg.func('uint64 CGWindowListCopyWindowInfo(uint32 option, uint32 rel)'),
        rect: cg.func('CGRectMakeWithDictionaryRepresentation', 'bool', ['uint64', 'void *']),
        count: cf.func('int64 CFArrayGetCount(uint64 a)'),
        at: cf.func('uint64 CFArrayGetValueAtIndex(uint64 a, int64 i)'),
        get: cf.func('uint64 CFDictionaryGetValue(uint64 d, uint64 k)'),
        num: cf.func('CFNumberGetValue', 'bool', ['uint64', 'int64', 'void *']),
        release: cf.func('void CFRelease(uint64 r)'),
        text: cf.func('CFStringGetCString', 'bool', ['uint64', 'void *', 'int64', 'uint32']),
        K: Object.fromEntries(['Bounds', 'Layer', 'OwnerPID', 'OwnerName', 'Number', 'Alpha'].map((k) => [k, str(0, 'kCGWindow' + k, 0x08000100)])),
      };
    }
    const out = [];
    const arr = wl.copy(1 | 16, 0); // on screen only, without the desktop
    if (arr) {
      const buf = Buffer.alloc(32);
      const num = (d, k) => {
        const v = wl.get(d, wl.K[k]);
        return v && wl.num(v, 13, buf) ? buf.readDoubleLE(0) : 0;
      };
      const n = Math.min(120, Number(wl.count(arr)));
      for (let i = 0; i < n && out.length < 14; i++) {
        const d = wl.at(arr, i);
        const layer = d ? num(d, 'Layer') : -1;
        const pid = d ? num(d, 'OwnerPID') : 0;
        // normal windows, plus those of the app you're in on whatever layer it uses (full-screen games)
        if (!d || pid === ownPid || (layer !== 0 && pid !== front) || num(d, 'Alpha') < 0.1) continue;
        const b = wl.get(d, wl.K.Bounds);
        const id = num(d, 'Number'); // (goes through the same buffer as the place: so before it)
        if (!b || !wl.rect(b, buf)) continue;
        const r = { id, x: Math.round(buf.readDoubleLE(0)), y: Math.round(buf.readDoubleLE(8)), width: Math.round(buf.readDoubleLE(16)), height: Math.round(buf.readDoubleLE(24)) };
        if (!(r.width > 120 && r.height > 80)) continue;
        if (layer && !(r.width >= 800 && r.height >= 500)) continue; // its menus and small floating things
        {
          // the app in front: its name decides the style of the lyrics (names of apps only, never of documents)
          const n = wl.get(d, wl.K.OwnerName);
          const tb = Buffer.alloc(256);
          if (n && wl.text(n, tb, 256, 0x08000100)) r.app = tb.toString('utf8', 0, Math.max(0, tb.indexOf(0)));
          r.pid = pid;
        }
        out.push(r);
      }
      wl.release(arr);
    }
    if (first) fs.writeFileSync(wlGuard(), JSON.stringify({ ok: true, found: out.length }));
    wlLast.list = out;
    return out;
  } catch (e) {
    wlOff = true;
    lastError = 'windows: ' + String(e && e.message ? e.message : e).slice(0, 140);
    try {
      fs.writeFileSync(wlGuard(), JSON.stringify({ ok: false, error: lastError }));
    } catch {}
    return [];
  }
}

// ---------- is the mouse button down? (the whole-screen lyrics react to clicks; they never catch them) ----------
let mb = null;
let mbOff = false;
function buttonDown() {
  if (process.platform !== 'darwin' || mbOff) return false;
  const guard = path.join(app.getPath('userData'), 'mouse-guard.json');
  try {
    let first = false;
    if (!mb) {
      try {
        if (JSON.parse(fs.readFileSync(guard, 'utf8')).busy) return (mbOff = true), false;
      } catch {}
      fs.writeFileSync(guard, '{"busy":true}');
      first = true;
      mb = require('koffi').load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics').func('bool CGEventSourceButtonState(int32 state, uint32 button)');
    }
    const on = !!mb(0, 0);
    if (first) fs.writeFileSync(guard, '{"ok":true}');
    return on;
  } catch (e) {
    mbOff = true;
    lastError = 'mouse: ' + String(e && e.message ? e.message : e).slice(0, 140);
    return false;
  }
}

/** Is Option (⌥) held? Then, and only then, words can be picked up. */
let fl = null;
function optionDown() {
  if (process.platform !== 'darwin' || mbOff) return false;
  try {
    if (!fl) fl = require('koffi').load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics').func('uint64 CGEventSourceFlagsState(int32 state)');
    return (Number(fl(0)) & 0x80000) !== 0;
  } catch {
    return false;
  }
}

function reset() {
  try {
    fs.writeFileSync(guardFile(), '{}');
  } catch {}
  disabled = false;
  lastError = null;
}

/** Can the native calls be used? (status() also reads the guard file: that's for the menu) */
const ready = () => process.platform === 'darwin' && !!load() && !disabled;

module.exports = {
  ready,
  activeSpace,
  releaseSticky, applyMode, keepOnTop, status, reset, setSticky, roundWindow, listWindows, buttonDown, optionDown, frontApp };
