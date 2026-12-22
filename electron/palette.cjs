// Reads the colour scheme of a picture of the screen: its main colour, a second one and the highlight colour.
// bmp: BGRA pixels, w x h. box: [x0, y0, x1, y1] in pixels. skip: 1 where our own words are.
function palette(bmp, w, h, box, skip) {
  const x0 = Math.max(4, Math.round(box[0])), y0 = Math.max(4, Math.round(box[1]));
  const x1 = Math.min(w - 4, Math.round(box[2])), y1 = Math.min(h - 4, Math.round(box[3]));
  if (!(x1 - x0 >= 20 && y1 - y0 >= 20)) return null;
  const N = 36;
  const bins = Array.from({ length: N }, () => [0, 0, 0, 0, 0]);
  let n = 0, lum = 0, col = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const i = y * w + x;
      if (skip && skip[i]) continue;
      const b = bmp[i * 4], g = bmp[i * 4 + 1], r = bmp[i * 4 + 2];
      const mx = Math.max(r, g, b), c = mx - Math.min(r, g, b);
      n++;
      lum += r * 0.2126 + g * 0.7152 + b * 0.0722;
      col += c;
      if (c < 30) continue;
      const hue = mx === r ? ((g - b) / c + 6) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4;
      const q = bins[Math.floor(hue * (N / 6)) % N];
      const k = c * c; // the clearest pixels decide what the colour looks like
      q[0] += r * k; q[1] += g * k; q[2] += b * k; q[3] += k; q[4] += c;
    }
  if (n < 400) return null;
  const at = (i) => bins[(i + N) % N];
  const weight = (i) => (at(i - 1)[4] + at(i)[4] + at(i + 1)[4]) / n;
  const colour = (i) => {
    const s = [0, 1, 2, 3].map((k) => at(i - 1)[k] + at(i)[k] + at(i + 1)[k]);
    return [s[0] / s[3], s[1] / s[3], s[2] / s[3]];
  };
  const far = (a, b) => Math.min(Math.abs(a - b), N - Math.abs(a - b)) * (360 / N);
  const best = (ok, score) => {
    let b = -1;
    for (let i = 0; i < N; i++) if (at(i)[4] && ok(i) && (b < 0 || score(i) > score(b))) b = i;
    return b;
  };
  const vividness = (i) => { const c = colour(i); return Math.max(...c) - Math.min(...c); };
  const main = best((i) => weight(i) > 0.5, weight);
  let second = -1, accent = -1;
  if (main >= 0) {
    second = best((i) => far(i, main) >= 25 && weight(i) > Math.max(0.12, weight(main) * 0.02), weight);
    // the highlight: small but striking, well away from the main colour (gold titles, a red button…)
    accent = best((i) => far(i, main) >= 70 && (second < 0 || far(i, second) >= 25) && weight(i) > 0.12, (i) => { const c = colour(i); return Math.sqrt(weight(i)) * vividness(i) * (0.25 + (c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722) / 255) ** 1.6; }); // light ones first: that's how apps and games highlight text
  }
  const pack = (i) => (i < 0 ? null : colour(i).map(Math.round));
  return { light: lum / n / 255, colour: Math.min(1, col / n / 90), main: pack(main), second: pack(second), accent: pack(accent), box: [x0 / w, y0 / h, x1 / w, y1 / h] };
}
module.exports = { palette };
