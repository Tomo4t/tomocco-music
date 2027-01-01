// Pictures of the newer pages in a plain browser with example data, on a phone and in a small window. Also counts page errors.
//   npx vite build && (cd dist && python3 -m http.server 8765 &) && CHROME=... node scripts/newlook.mjs <out>
import { createRequire } from 'module';
import fs from 'fs';
const p = createRequire(import.meta.url)('puppeteer-core');
const W = (ms) => new Promise((r) => setTimeout(r, ms));
const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });
const b = await p.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const errs = [];
await Promise.all(
  [['phone', '#phone', { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1.5 }], ['small', '', { width: 900, height: 600 }], ['wide', '', { width: 1440, height: 900 }]].map(async ([name, hash, size]) => {
    const m = await b.newPage();
    m.on('pageerror', (e) => errs.push(name + ': ' + e.message));
    await m.setViewport(size);
    await m.goto('http://localhost:8765/index.html' + hash, { waitUntil: 'networkidle0' });
    await W(1200);
    let n = 0;
    const shot = async (what) => (await m.screenshot({ path: `${out}/${name}-${++n}-${what}.png` }), console.log(name, what, await m.evaluate(() => `${document.querySelector('#mainview')?.scrollWidth}/${document.querySelector('#mainview')?.clientWidth}`)));
    const go = async (r, ms = 900) => (await m.evaluate((x) => __dev.go(x), r), await W(ms));
    await go({ name: 'playlist', id: 'VLPLmock1' });
    await m.evaluate(() => __dev.P.playContext([{ videoId: 'mv3xxxxxxxx', title: 'Nothing’s New', artists: [{ name: 'Rio Romeo' }], durationSec: 180 }, { videoId: 'mv4xxxxxxxx', title: 'rises the moon', artists: [{ name: 'Liana Flores' }], durationSec: 170 }], 0, { type: 'playlist', id: 'VLx', playlistId: 'x', title: 'study' }));
    await go({ name: 'vibe' });
    await shot('vibe-empty');
    await m.evaluate(() => document.querySelector('.vibe-ideas .chip').click());
    await W(250);
    await shot('vibe-making');
    await W(3500);
    await shot('vibe-made');
    await go({ name: 'history' });
    await shot('history');
    await go({ name: 'explore' });
    await shot('explore');
    await go({ name: 'search' });
    await shot('search');
    await go({ name: 'search', q: 'love' });
    await shot('results');
    await m.evaluate(() => __dev.openModal({ type: 'settings' }));
    await W(700);
    await m.evaluate(() => [...document.querySelectorAll('.setting b')].find((e) => e.textContent === 'Load the next song early')?.scrollIntoView({ block: 'center' }));
    await W(300);
    await shot('settings');
    await m.evaluate(() => __dev.ui.set({ modal: null }));
    if (hash) {
      await go({ name: 'library' });
      await shot('library');
      await m.evaluate(() => document.querySelector('.minibar .mb-song')?.click());
      await W(900);
      await m.evaluate(() => document.querySelector('.np-sheet [aria-label="Queue"], .np-sheet [title="Queue"]')?.click());
      await W(900);
      await shot('queue');
      await m.evaluate(() => document.querySelector('.queue .seg button:nth-child(2)')?.click());
      await W(900);
      await shot('recent');
    }
  }),
);
console.log(errs.length ? 'page errors: ' + [...new Set(errs)].join('\n') : 'no page errors');
await b.close();
