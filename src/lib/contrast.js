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

// ---- vivid colours (OKLCH: even brightness across hues) ----
const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gam = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
export function oklab(c) {
  const [r, g, b] = c.map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
/** Hue (degrees) and colourfulness of a colour. */
export const hueOf = (c) => {
  const [, a, b] = oklab(c);
  return { h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360, c: Math.hypot(a, b) };
};
/** The most colourful version of a hue at this brightness that a screen can show. */
export function lch(L, C, h) {
  const x = Math.cos((h * Math.PI) / 180);
  const y = Math.sin((h * Math.PI) / 180);
  for (; ; C -= 0.008) {
    const l = (L + 0.3963377774 * C * x + 0.2158037573 * C * y) ** 3;
    const m = (L - 0.1055613458 * C * x - 0.0638541728 * C * y) ** 3;
    const s = (L - 0.0894841775 * C * x - 1.291485548 * C * y) ** 3;
    const out = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
    if (C <= 0 || out.every((v) => v >= -0.0005 && v <= 1.0005)) return out.map((v) => gam(Math.max(0, Math.min(1, v))));
  }
}
/** A bright, saturated colour of this hue that stands out from `against`: glowing on dark, rich on light. Never dull or near-black. */
export function vivid(h, against, light, target, C = 1) {
  if (light) {
    for (let L = 0.78; L <= 0.86; L += 0.01) {
      const c = lch(L, Math.min(0.24, C), h);
      if (contrast(c, against) >= target) return c;
    }
    return lch(0.86, Math.min(0.24, C), h);
  }
  // yellow and olive turn to mud on light backgrounds: lean to orange or green instead
  const k = h > 62 && h < 95 ? 50 : h >= 95 && h < 130 ? 145 : h;
  for (let L = 0.68; L >= 0.5; L -= 0.01) {
    const c = lch(L, Math.min(0.3, C), k);
    if (contrast(c, against) >= target) return c;
  }
  return lch(0.5, Math.min(0.3, C), k);
}

/**
 * Colours for lyrics over whatever is behind them.
 * behind: average colour, busy: how much the brightness varies (0..~0.5), dark: use light text on a dark
 * shade (or the opposite), alpha: the strength you set, cover(alpha): how solid the backdrop style gets.
 * Guarantees the words stay readable even over the worst (brightest / darkest) spot behind them.
 */
export function readable({ behind, busy, dark, text, sung, accent = [217, 85, 63], alpha, cover }) {
  // the shade keeps a hint of the colour behind, so it belongs there
  let shade = mix(behind, dark ? BLACK : WHITE, 0.6);
  const ok = dark ? (c) => lum(c) <= 0.025 : (c) => lum(c) >= 0.82;
  for (let t = 0.6; t < 1 && !ok(shade); t += 0.04) shade = mix(behind, dark ? BLACK : WHITE, t);
  // on light backgrounds the words turn into rich colour (not black)
  const rich = (c) => vivid(hueOf(hueOf(c).c > 0.04 ? c : accent).h, shade, false, 4);
  const lc = dark ? standOut(text, shade, 9, true) : rich(text);
  const hl = dark ? standOut(sung, shade, 9, true) : rich(sung);
  const worst = mix(behind, dark ? WHITE : BLACK, Math.min(1, busy * 2.2));
  const weakest = contrast(lc, shade) < contrast(hl, shade) ? lc : hl;
  let a = alpha;
  while (a < 0.95 && contrast(weakest, mix(worst, shade, Math.min(1, cover(a)))) < (dark ? 5 : 3.2)) a += 0.03;
  return { shade, lc, hl, alpha: Math.min(0.95, a) };
}
