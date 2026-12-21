// Colour maths for readable lyrics (WCAG contrast). Colours are [r, g, b] 0..255.
export const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
export const css = (c) => `rgb(${c.map((x) => Math.round(x)).join(', ')})`;
export const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
export function lum(c) {
  const [r, g, b] = c.map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const WHITE = [255, 255, 255];
const BLACK = [8, 8, 10];
/** Push a colour toward white / black only as far as needed to stand out from `against`. */
export function standOut(c, against, target, light) {
  for (let t = 0; t <= 1; t += 0.05) {
    const x = mix(c, light ? WHITE : BLACK, t);
    if (contrast(x, against) >= target) return x;
  }
  return light ? WHITE : BLACK;
}

/**
 * Colours for lyrics over whatever is behind them.
 * behind: average colour, busy: how much the brightness varies (0..~0.5), dark: use light text on a dark
 * shade (or the opposite), alpha: the strength you set, cover(alpha): how solid the backdrop style gets.
 * Guarantees the words stay readable even over the worst (brightest / darkest) spot behind them.
 */
export function readable({ behind, busy, dark, text, sung, alpha, cover }) {
  // the shade keeps a hint of the colour behind, so it belongs there
  let shade = mix(behind, dark ? BLACK : WHITE, 0.6);
  const ok = dark ? (c) => lum(c) <= 0.025 : (c) => lum(c) >= 0.82;
  for (let t = 0.6; t < 1 && !ok(shade); t += 0.04) shade = mix(behind, dark ? BLACK : WHITE, t);
  const lc = standOut(text, shade, dark ? 9 : 12, dark);
  const hl = standOut(sung, shade, dark ? 9 : 12, dark);
  const worst = mix(behind, dark ? WHITE : BLACK, Math.min(1, busy * 2.2));
  const weakest = contrast(lc, shade) < contrast(hl, shade) ? lc : hl;
  let a = alpha;
  while (a < 0.95 && contrast(weakest, mix(worst, shade, Math.min(1, cover(a)))) < 5) a += 0.03;
  return { shade, lc, hl, alpha: Math.min(0.95, a) };
}
