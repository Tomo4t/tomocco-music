// Dominant colour of cover art, for Spotify-style header gradients.
import { hueOf } from './contrast.js';

const cache = new Map();

export function fallbackColor(seed = '') {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360}, 45%, 32%)`;
}

export function dominantColor(url) {
  if (!url) return Promise.resolve(null);
  if (cache.has(url)) return cache.get(url);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = c.height = 24;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, 24, 24);
        const d = ctx.getImageData(0, 0, 24, 24).data;
        let r = 0, g = 0, b = 0, w = 0;
        for (let i = 0; i < d.length; i += 4) {
          const R = d[i], G = d[i + 1], B = d[i + 2];
          const max = Math.max(R, G, B), min = Math.min(R, G, B);
          const sat = max ? (max - min) / max : 0;
          const lum = (max + min) / 510;
          const weight = 0.15 + sat * 2 * (lum > 0.1 && lum < 0.9 ? 1 : 0.2);
          r += R * weight; g += G * weight; b += B * weight; w += weight;
        }
        r /= w; g /= w; b /= w;
        // keep it dark enough for white text
        const l = (Math.max(r, g, b) + Math.min(r, g, b)) / 510;
        const k = l > 0.42 ? 0.42 / l : l < 0.18 ? 0.18 / Math.max(l, 0.01) : 1;
        resolve(`rgb(${Math.round(Math.min(255, r * k))}, ${Math.round(Math.min(255, g * k))}, ${Math.round(Math.min(255, b * k))})`);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
  cache.set(url, p);
  return p;
}

const hueCache = new Map();
/** The strongest hues of a cover (degrees, up to 3, most present first). Empty for a grey cover. */
export function coverHues(url) {
  if (!url) return Promise.resolve([]);
  if (hueCache.has(url)) return hueCache.get(url);
  const p = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onerror = () => resolve([]);
    img.onload = () => {
      try {
        const N = 32;
        const c = document.createElement('canvas');
        c.width = c.height = N;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0, N, N);
        const d = ctx.getImageData(0, 0, N, N).data;
        const bins = new Float32Array(36);
        for (let i = 0; i < d.length; i += 4) {
          const q = hueOf([d[i], d[i + 1], d[i + 2]]);
          if (q.c < 0.03) continue;
          // spread over the neighbours so one colour isn't split in two
          const k = Math.floor(q.h / 10);
          for (const [o, w] of [[0, 1], [1, 0.6], [-1, 0.6], [2, 0.2], [-2, 0.2]]) bins[(k + o + 36) % 36] += q.c * w;
        }
        const out = [];
        for (let n = 0; n < 3; n++) {
          let b = -1;
          for (let i = 0; i < 36; i++) if (out.every((h) => Math.abs(((i * 10 + 5 - h + 540) % 360) - 180) >= 35) && (b < 0 || bins[i] > bins[b])) b = i;
          if (b < 0 || bins[b] < (n ? bins[Math.floor(out[0] / 10)] * 0.12 : N * N * 0.004)) break;
          out.push(b * 10 + 5);
        }
        resolve(out);
      } catch {
        resolve([]);
      }
    };
    img.src = url;
  });
  hueCache.set(url, p);
  return p;
}
