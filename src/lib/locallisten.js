// Hears your own music files the way the hidden player hears YouTube Music, so the beat show works for them too.
import { makeEars } from '../../electron/ears.js';
import { bridge } from './api.js';
import { feed } from './audiofx.js';

const HOLD = 0.12; // you hear it this much later, which is the time the app needs to have the beat on the screen
let ctx = null;

/** el: the <audio> that plays your files. Its sound goes through here once; if that can't work, it plays as always. */
export function listenTo(el) {
  if (ctx) return void (ctx.state !== 'running' && ctx.resume());
  try {
    ctx = new AudioContext({ latencyHint: 'playback' });
    const src = ctx.createMediaElementSource(el);
    const tap = (size) => {
      const a = ctx.createAnalyser();
      a.fftSize = size;
      a.smoothingTimeConstant = 0;
      src.connect(a);
      return a;
    };
    const quick = tap(1024);
    const deep = tap(2048);
    const hold = ctx.createDelay(1);
    hold.delayTime.value = HOLD;
    src.connect(hold);
    hold.connect(ctx.destination);
    ctx.resume();

    const P = new Float32Array(512);
    const D = new Float32Array(1024);
    const wave = new Float32Array(2048);
    const hear = makeEars(ctx.sampleRate, 512, 1024);
    const hz = ctx.sampleRate / 2048;
    const send = (f) => {
      feed(f);
      bridge.sendLocalAF?.(f);
    };
    const lat = () => +(HOLD + Math.max(0, Math.min(0.5, (ctx.baseLatency || 0) + (ctx.outputLatency || 0)))).toFixed(3);
    const tone = () => {
      let best = Math.ceil(150 / hz);
      let sum = 0;
      let n = 0;
      for (let i = best; i < 2400 / hz; i++, n++) {
        sum += D[i];
        if (D[i] - i * 0.03 > D[best] - best * 0.03) best = i;
      }
      return D[best] > sum / n + 9 ? +(Math.log2((best * hz) / 150) / 4).toFixed(3) : 0;
    };
    let peak = 1e-6;
    let e = 0;
    let short = 0;
    let long = 0;
    let lifted = 0;
    let beat = 0;
    let next = 0;
    setInterval(() => {
      if (el.paused || !el.src) return;
      quick.getFloatFrequencyData(P);
      deep.getFloatFrequencyData(D);
      // as if the volume were all the way up
      const k = Math.max(1e-4, el.volume);
      const up = -20 * Math.log10(k);
      for (let i = 0; i < P.length; i++) P[i] += up;
      for (let i = 0; i < D.length; i++) D[i] += up;
      const now = performance.now();
      const hits = hear(P, D, now);
      if (hits.length) {
        if (hits.some((h) => h.k === 'k')) beat = 1;
        send({ hits: hits.map((h) => ({ k: h.k, s: h.s })), at: Date.now() - Math.round(now - hits[0].t) - 13, lat: lat(), p: tone() });
      }
      if (now < next) return;
      next = now + 40;
      deep.getFloatTimeDomainData(wave);
      let r = 0;
      for (const x of wave) r += x * x;
      r = Math.sqrt(r / wave.length) / k;
      peak = Math.max(r, peak * 0.997);
      const q = Math.min(1, r / peak);
      e = e * 0.7 + q * 0.3;
      short = short * 0.8 + q * 0.2;
      long = long * 0.985 + q * 0.015;
      const lift = short > 0.62 && short > long * 1.55 && now - lifted > 6000 ? 1 : 0;
      if (lift) lifted = now;
      send({ e: +e.toFixed(3), v: +(e * 0.6).toFixed(3), b: beat, o: 0, s: 0, bpm: 0, lift, q: [], lv: hear.spec(), p: tone(), lat: lat(), t: +el.currentTime.toFixed(3), at: Date.now() });
      beat = 0;
    }, 10);
  } catch {
    ctx = ctx || { state: 'running' }; // plays as always, just without the show
  }
}
