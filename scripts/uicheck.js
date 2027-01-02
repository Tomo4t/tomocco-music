// Walks through every page, panel and dialog at many window sizes (in a plain browser with example data) and reports
// anything that overlaps, sticks out, is cut off or is squashed.
//   npx vite build && (cd dist && python3 -m http.server 8765 &) && CHROME=/path/to/chrome node scripts/uicheck.js [shots-folder] [filter]
const p = require(process.env.PUPPETEER || 'puppeteer-core');
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const out = process.argv[2];
const only = process.argv[3] ? new RegExp(process.argv[3]) : null;
const URL0 = 'http://localhost:8765/index.html';

/** Runs in the page: finds layout problems inside `rootSel`. */
function inspect(rootSel) {
  const roots = [...document.querySelectorAll(rootSel)];
  const root = roots[roots.length - 1];
  if (!root) return ['no ' + rootSel];
  const bad = [];
  const name = (e) => {
    const t = (e.getAttribute?.('title') || e.getAttribute?.('aria-label') || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 26);
    return (typeof e.className === 'string' && e.className.split(' ')[0] ? '.' + e.className.split(' ').slice(0, 2).join('.') : e.tagName.toLowerCase()) + (t ? ` "${t}"` : '');
  };
  // what's really visible of a rect after every scrolling / clipping parent
  const clip = (e, r) => {
    let b = { l: Math.max(0, r.left), t: Math.max(0, r.top), r: Math.min(innerWidth, r.right), b: Math.min(innerHeight, r.bottom) };
    for (let q = e.parentElement; q; q = q.parentElement) {
      const c = getComputedStyle(q);
      if (c.overflowX === 'visible' && c.overflowY === 'visible') continue;
      const k = q.getBoundingClientRect();
      b = { l: Math.max(b.l, k.left), t: Math.max(b.t, k.top), r: Math.min(b.r, k.right), b: Math.min(b.b, k.bottom) };
    }
    return b.r - b.l > 1 && b.b - b.t > 1 ? b : null;
  };
  const shown = (e) => {
    for (let q = e; q; q = q.parentElement) {
      const c = getComputedStyle(q);
      if (c.display === 'none' || c.visibility === 'hidden' || +c.opacity < 0.06) return false;
    }
    return true;
  };
  const things = [];
  for (const e of root.querySelectorAll('*')) {
    if (e.closest('svg') && e.tagName !== 'svg') continue;
    if (e.closest('[data-show], .ed-look')) continue; // the moving preview, and what scrolls by in the gallery
    const inter = e.matches('button, a, input, select, textarea, [role=button], .progress, .track-row, .chip, .switch');
    const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!inter && !own) continue;
    if (!shown(e)) continue;
    let r = e.getBoundingClientRect();
    if (own && !inter) {
      const g = document.createRange();
      g.selectNodeContents(e);
      r = g.getBoundingClientRect();
      const k = e.getBoundingClientRect();
      const o = getComputedStyle(e).overflowX !== 'visible';
      if (o) r = { left: Math.max(r.left, k.left), right: Math.min(r.right, k.right), top: r.top, bottom: r.bottom };
    }
    const b = clip(e, r);
    if (!b) continue;
    // hover-only and deliberately stacked decoration
    if (getComputedStyle(e).pointerEvents === 'none' && !own) continue;
    things.push({ e, b, inter, own });
    const s = getComputedStyle(e);
    // text cut off without "…"
    if (own && s.overflowX === 'hidden' && s.textOverflow !== 'ellipsis' && !e.matches('input, select') && e.scrollWidth > e.clientWidth + 2 && s.webkitLineClamp === 'none') bad.push('cut text ' + name(e));
    if (own && s.overflowX === 'hidden' && /flex|grid/.test(s.display) && e.scrollWidth > e.clientWidth + 2) bad.push('cut without … ' + name(e));
    // sticking out of the window or its box
    if (r.right > innerWidth + 1 || r.left < -1) if (!(b.r < r.right - 1 && [...ancestors(e)].some((q) => /auto|scroll/.test(getComputedStyle(q).overflowX)))) bad.push('past the edge ' + name(e));
    // squashed: content wider than the button
    if (e.matches('button, .pill-btn') && e.scrollWidth > e.clientWidth + 3 && s.overflowX === 'visible') bad.push('squashed ' + name(e) + ` ${e.clientWidth}<${e.scrollWidth}`);
    if (e.matches('button') && own && e.getClientRects().length === 1 && s.whiteSpace !== 'nowrap') {
      const g = document.createRange();
      g.selectNodeContents(e);
      const lines = new Set([...g.getClientRects()].filter((q) => q.width > 2).map((q) => Math.round(q.top / 9))).size;
      if (lines > 1 && e.textContent.trim().length < 26 && !e.querySelector('div, br')) bad.push('wrapped button ' + name(e));
    }
    if (e.matches('.icon-btn, .pb-play') && Math.abs(r.width - r.height) > 4 && !own) bad.push('not round ' + name(e) + ` ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  function* ancestors(e) {
    for (let q = e.parentElement; q; q = q.parentElement) yield q;
  }
  const layer = (e) => {
    // sticky headers and floating bits are meant to sit on top of what scrolls below them
    for (let q = e; q && q !== root; q = q.parentElement) {
      const c = getComputedStyle(q);
      if (c.position === 'sticky' || c.position === 'fixed') return q;
    }
    return root;
  };
  for (let i = 0; i < things.length; i++)
    for (let j = i + 1; j < things.length; j++) {
      const a = things[i];
      const c = things[j];
      if (a.e.contains(c.e) || c.e.contains(a.e)) continue;
      if (getComputedStyle(a.e).display === 'inline' && getComputedStyle(c.e).display === 'inline') {
        const hit = [...a.e.getClientRects()].some((p) => [...c.e.getClientRects()].some((q) => Math.min(p.right, q.right) - Math.max(p.left, q.left) > 3 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 3));
        if (!hit) continue;
      }
      const w = Math.min(a.b.r, c.b.r) - Math.max(a.b.l, c.b.l);
      const h = Math.min(a.b.b, c.b.b) - Math.max(a.b.t, c.b.t);
      if (w < 3 || h < 3) continue;
      if (layer(a.e) !== layer(c.e)) continue;
      if (a.e.closest('[data-over]') || c.e.closest('[data-over]')) continue;
      bad.push(`overlap ${name(a.e)} × ${name(c.e)} ${Math.round(w)}x${Math.round(h)}`);
    }
  for (const e of root.querySelectorAll('.thumb, .pb-art, .hero-art')) {
    const r = e.getBoundingClientRect();
    if (r.width > 4 && shown(e) && Math.abs(r.width - r.height) > 3 && !e.closest('.wide, .video')) bad.push(`squashed cover ${name(e)} ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  // whole blocks spilling sideways
  for (const e of root.querySelectorAll('*')) {
    if (e.closest('[data-show]')) continue;
    const s = getComputedStyle(e);
    if (e.clientWidth > 40 && e.scrollWidth > e.clientWidth + 2 && s.overflowX === 'visible' && s.display !== 'inline' && shown(e) && !e.closest('svg')) {
      const kid = [...e.children].find((k) => k.getBoundingClientRect().right > e.getBoundingClientRect().right + 2);
      if (kid && parseFloat(getComputedStyle(kid).marginRight) >= 0 && !/absolute|fixed/.test(getComputedStyle(kid).position) && !bad.some((x) => x.includes('squashed'))) bad.push(`spills ${name(kid)} out of ${name(e)} by ${Math.round(kid.getBoundingClientRect().right - e.getBoundingClientRect().right)}`);
    }
  }
  return [...new Set(bad)];
}

const long = { videoId: 'mv1xxxxxxxx', title: 'we fell in love in october and then the whole winter went by', artists: [{ name: 'girl in red', id: 'UCmockartist1' }, { name: 'A Second Artist', id: 'UCmockartist2' }], album: { name: 'An Album With A Long Name', id: 'MPREb_mock1' }, durationSec: 185, explicit: true };
const PAGES = [
  ['home', { name: 'home' }],
  ['explore', { name: 'explore' }],
  ['playlist', { name: 'playlist', id: 'VLPLmock1' }],
  ['album', { name: 'album', id: 'MPREb_mock1' }],
  ['artist', { name: 'artist', id: 'UCmockartist1' }],
  ['search', { name: 'search', q: 'love' }],
  ['lyrics', { name: 'lyrics' }],
  ['local', { name: 'local' }],
  ['import', { name: 'import' }],
  ['vibe-empty', { name: 'vibe' }],
  ['vibe', { name: 'vibe', q: 'rainy night lofi, something long to see how the page deals with it' }],
  ['history', { name: 'history' }],
];
const SIZES = [[900, 600], [1000, 700], [1100, 720], [1280, 800], [1440, 900], [1920, 1080]];
(async () => {
  const b = await p.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const errs = [];
  const found = new Map();
  let checked = 0;
  const note = (state, list) => {
    checked++;
    for (const x of list) found.set(x, (found.get(x) || []).concat(state));
  };
  const m = await b.newPage();
  m.on('pageerror', (x) => errs.push(x.message));
  await m.evaluateOnNewDocument(() => {
    localStorage.setItem('tm.relay', 'ws://127.0.0.1:1');
    window.__mockLyricsPrefs = { open: true, locked: false, isMac: true };
    window.__mockLocal = { folders: ['/Users/me/Music/A folder with quite a long name in it'], tracks: Array.from({ length: 12 }, (_, i) => ({ id: 'f' + i, title: 'My own file number ' + i, artist: 'Me', dur: 200, album: 'Demos', no: i, cover: false })) };
  });
  await m.setViewport({ width: 1280, height: 800 });
  await m.goto(URL0, { waitUntil: 'networkidle0' });
  await W(900);
  const shot = async (n) => out && (await m.screenshot({ path: `${out}/${n}.png` }));
  const check = async (state, sel = '.app') => {
    if (only && !only.test(state)) return;
    const l = await m.evaluate(inspect, sel);
    note(state, l);
    if (l.length) await shot(state.replace(/[^\w-]+/g, '_'));
  };
  const track = () => m.evaluate((t) => __dev.player.set({ current: t, playing: true, status: { ...__dev.player.get().status, time: 61, duration: 185, state: 1, at: Date.now() } }), long);
  await track();
  for (const [w, h] of SIZES) {
    await m.setViewport({ width: w, height: h });
    for (const [n, r] of PAGES) {
      await m.evaluate((x) => __dev.go(x), r);
      await W(n === 'home' ? 500 : n === 'vibe' ? 2200 : 700);
      if (!(await m.evaluate(() => !!document.querySelector('#mainview')))) { note(`${w}x${h} ${n}`, ['THE PAGE CRASHED: ' + n + ' ' + errs[errs.length - 1]]); await shot('crash_' + n); await m.goto(URL0, { waitUntil: 'networkidle0' }); await W(900); await track(); continue; }
      for (const panel of [null, 'nowplaying', 'queue']) {
        for (const col of n === 'home' || n === 'playlist' ? [false, true] : [false]) {
          await m.evaluate((x, c) => __dev.ui.set({ panel: x, sidebarCollapsed: c }), panel, col);
          await W(420);
          await check(`${w}x${h} ${n} ${panel || 'nopanel'}${col ? ' smallside' : ''}`);
          if (panel === 'queue' && n === 'history') {
            await m.evaluate(() => document.querySelector('.queue .seg button:nth-child(2)').click());
            await W(600);
            await check(`${w}x${h} recent queue`);
          }
          if (!only || only.test(n)) {
            // and further down the page
            const more = await m.evaluate(() => { const v = document.querySelector('#mainview'); const t = v.scrollTop; v.scrollTop = 420; return v.scrollTop !== t; });
            if (more) (await W(120), await check(`${w}x${h} ${n} ${panel || 'nopanel'}${col ? ' smallside' : ''} scrolled`));
            await m.evaluate(() => (document.querySelector('#mainview').scrollTop = 0));
          }
        }
      }
    }
    await m.evaluate(() => (__dev.go({ name: 'home' }), __dev.ui.set({ panel: 'nowplaying', sidebarCollapsed: false })));
    // (something plays on another device and not here: the pill at the top right)
    await m.evaluate((l) => (__dev.player.set({ playing: false }), __dev.sync.set({ ready: true, linked: true, link: 'on', devices: [['a', 'The big computer upstairs in the studio', 'pc', true, true, 61], ['b', 'Phone', 'phone', true, false, null], ['c', 'Mac', 'mac', false, false, 40]].map(([id, name, kind, online, p, vo]) => ({ id, name, kind, online, seen: Date.now() - 9e6, s: { v: { id: l.videoId, t: l.title, a: l.artists.map((x) => x.name).join(', '), c: null }, w: 'study', p, t: 61, d: 185, r: 'off', sh: true, l: true, vo, rt: Date.now() } })) })), long);
    await W(700);
    await check(`${w}x${h} devices pill`);
    for (const t of ['settings', 'devices', 'accounts', 'eq', 'newPlaylist']) {
      await m.evaluate((x) => __dev.openModal({ type: x }), t);
      await W(500);
      const steps = await m.evaluate(() => { const e = [...document.querySelectorAll('.modal, .modal *')].filter((x) => x.scrollHeight > x.clientHeight + 4 && /auto|scroll/.test(getComputedStyle(x).overflowY))[0]; window.__sc = e; return e ? Math.ceil((e.scrollHeight - e.clientHeight) / (e.clientHeight * 0.8)) : 0; });
      for (let i = 0; i <= steps; i++) {
        await m.evaluate((k) => window.__sc && (window.__sc.scrollTop = k * window.__sc.clientHeight * 0.8), i);
        await W(80);
        await check(`${w}x${h} ${t} ${i}`, '.modal');
      }
      await m.evaluate(() => __dev.ui.set({ modal: null }));
      await W(150);
    }
    await m.evaluate(() => (__dev.sync.set({ devices: [] }), __dev.player.set({ playing: true })));
    // the song menu, opened in every corner
    for (const [x, y] of [[60, h - 40], [w - 30, h - 30], [w - 30, 60], [w / 2, h / 2]]) {
      await m.evaluate(() => (document.querySelector('.pb-art') ? 0 : 0));
      await m.evaluate((x, y) => document.querySelector('.pb-art').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y })), x, y);
      await W(260);
      const off = await m.evaluate(() => { const e = document.querySelector('.menu, .ctx, .context-menu'); if (!e) return 'no menu'; const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < 0 || r.top < 0 ? `menu off screen ${[r.left, r.top, r.right, r.bottom].map(Math.round)}` : ''; });
      if (off) note(`${w}x${h} menu`, [off]);
      await m.evaluate(() => __dev.ui.set({ menu: null }));
    }
  }
  await m.close();
  // the lyrics editor
  for (const w of [676, 620])
    for (const roam of [false, true]) {
      const e = await b.newPage();
      e.on('pageerror', (x) => errs.push(x.message));
      await e.evaluateOnNewDocument((r) => { window.__mockLyricsPrefs = { open: true, locked: false, isMac: true, canGlass: true, fontSize: 60, weight: 700, color: 'white', hl: 'same', bgColor: 'dark', bgOpacity: 0.35, adapt: 'match', roam: r, palette: r ? 'mine' : 'screen', style: r ? 'mine' : 'auto' }; localStorage.setItem('tm.lyrNow', JSON.stringify({ id: 'abc', title: 'A song' })); }, roam);
      await e.setViewport({ width: w, height: 480 });
      await e.goto(URL0 + '#lyrics-edit', { waitUntil: 'networkidle0' });
      await W(600);
      for (const t of ['', 'Fine-tune', 'Text', 'Colour', 'Layout', 'Backdrop', 'Place', 'Effects', 'Timing']) {
        if (t && !(await e.evaluate((t) => { const x = [...document.querySelectorAll('.ed button')].find((x) => x.textContent.trim() === t); x?.click(); return !!x; }, t))) continue;
        await W(500);
        const st = `editor ${w} ${t || 'closed'}${roam ? ' show' : ''}`;
        if (only && !only.test(st)) continue;
        // the gallery scrolls and has arrows floating over it on purpose
        const l = (await e.evaluate(inspect, '.lyo-edit')).filter((x) => !/ed-arrow|ed-card|ed-look|ed-heart/.test(x));
        note(st, l);
        if (l.length && out) await e.screenshot({ path: `${out}/${st.replace(/\W+/g, '_')}.png` });
      }
      await e.close();
    }
  console.log(`${checked} states checked · ${found.size} different problems`);
  for (const [k, v] of [...found].sort((a, b) => b[1].length - a[1].length)) console.log(`${String(v.length).padStart(4)}×  ${k}   e.g. ${v.slice(0, 2).join(' | ')}`);
  console.log(errs.length ? 'page errors: ' + [...new Set(errs)].join('\n') : 'no page errors');
  await b.close();
  process.exit(found.size || errs.length ? 1 : 0);
})();
