// The art direction of the whole-screen show: which typeface, decoration and moves suit the app you're in.
// One look stays for as long as you stay in that app, so a song reads as one piece instead of a random mix.
import './../fonts.css';

const AR = "'TM Lalezar', "; // Arabic letters get a display face too
const SYS = '-apple-system, "Segoe UI", sans-serif';
/** font, w(eight), track (em), pad (em, room for boxes), rot (how much words may tilt), size, moves (how words arrive), deco (see .l-* in styles.css) */
export const LOOKS = {
  terminal: { name: 'Terminal', font: `'TM JetBrains Mono', ${AR}ui-monospace, monospace`, w: 700, track: -0.03, pad: 0.06, rot: 0, size: 0.86, moves: ['type', 'type', 'glitch'], deco: 'caret', echo: ['stack', 'none'] },
  blueprint: { name: 'Blueprint', font: `'TM Space Grotesk', ${AR}${SYS}`, w: 700, track: -0.03, pad: 0.16, rot: 0, size: 0.92, moves: ['zoom', 'pop'], deco: 'select', echo: ['trail', 'grow'] },
  arcade: { name: 'Arcade', font: `'TM Pixelify Sans', ${AR}${SYS}`, w: 700, track: 0, pad: 0.06, rot: 0, size: 1.02, moves: ['step', 'step', 'glitch'], deco: 'hard', echo: ['stack', 'sides'] },
  editorial: { name: 'Editorial', font: `'TM Playfair Display', ${AR}Georgia, serif`, w: 800, track: -0.02, pad: 0.12, rot: 0.25, size: 1, moves: ['rise', 'flip'], deco: 'marker', echo: ['stack', 'none'] },
  quest: { name: 'Fantasy game', font: `'TM Kreon', ${AR}Georgia, serif`, w: 700, track: -0.01, pad: 0.1, rot: 0.3, size: 1.02, moves: ['rise', 'zoom', 'pop'], deco: 'quest', echo: ['grow', 'none'] },
  bubble: { name: 'Bubbles', font: `'TM Fredoka', ${AR}${SYS}`, w: 600, track: 0, pad: 0.34, rot: 0.7, size: 0.84, moves: ['pop', 'pop', 'whip'], deco: 'bubble', echo: ['fan', 'grow', 'none'] },
  cinema: { name: 'Movie poster', font: `'TM Anton', ${AR}Impact, sans-serif`, w: 400, track: 0.01, pad: 0.05, rot: 0.15, size: 1.16, upper: true, moves: ['zoom', 'whip'], deco: 'poster', echo: ['stack', 'sides'] },
  neon: { name: 'Neon', font: `'TM Unbounded', ${AR}${SYS}`, w: 800, track: -0.03, pad: 0.06, rot: 0.3, size: 0.74, moves: ['flicker', 'flicker', 'whip'], deco: 'tube', echo: ['grow', 'sides', 'stack'] },
  sticker: { name: 'Sticker', font: `'TM Lilita One', ${AR}${SYS}`, w: 400, track: 0, pad: 0.08, rot: 1, size: 1, moves: ['pop', 'whip', 'zoom'], deco: 'sticker' },
  marker: { name: 'Marker', font: `'TM Permanent Marker', ${AR}cursive`, w: 400, track: 0, pad: 0.1, rot: 1.1, size: 0.96, moves: ['rise', 'whip', 'pop'], deco: 'stroke', echo: ['fan', 'trail'] },
  // cell: every letter gets its own piece (at least this wide, in em). split: letters move on their own. exits: how words leave
  comic: { name: 'Comic book', font: `'TM Bangers', ${AR}Impact, sans-serif`, w: 400, track: 0.03, pad: 0.12, rot: 1.1, size: 1.08, upper: true, moves: ['slam', 'pop', 'stretch'], deco: 'pow', exits: ['fly', 'shrink', 'boom'], echo: ['fan', 'grow'] },
  cutout: { name: 'Cut-out letters', font: `'TM Anton', ${AR}Impact, sans-serif`, w: 400, track: 0, pad: 0.04, rot: 0.8, size: 0.82, cell: 0.74, moves: ['assemble', 'assemble', 'stamp'], deco: null, exits: ['fall', 'scatter', 'drift'], echo: ['none', 'trail'] },
  karaoke: { name: 'Karaoke', font: `'TM Baloo 2', ${AR}${SYS}`, w: 800, track: -0.01, pad: 0.06, rot: 0, size: 1, moves: ['rise', 'pop'], deco: 'ball', exits: ['fade', 'fly', 'sweep'], echo: ['none', 'sides'] },
  flap: { name: 'Departure board', font: `'TM Barlow Condensed', ${AR}'Arial Narrow', sans-serif`, w: 700, track: 0, pad: 0.03, rot: 0, size: 0.88, cell: 0.6, upper: true, moves: ['flap'], deco: null, exits: ['sweep', 'fade'], echo: ['none', 'sides'] },
  label: { name: 'Label maker', font: `'TM Overpass Mono', ${AR}ui-monospace, monospace`, w: 700, track: 0.1, pad: 0.3, rot: 0.7, size: 0.72, upper: true, moves: ['print'], deco: 'tape', exits: ['drift', 'fall', 'fly'], echo: ['trail', 'sides'] },
  vhs: { name: 'VHS tape', font: `'TM VT323', ${AR}ui-monospace, monospace`, w: 400, track: 0.01, pad: 0.06, rot: 0, size: 1.26, upper: true, moves: ['glitch', 'scan', 'type'], deco: 'osd', exits: ['static', 'sweep'], echo: ['sides', 'trail'] },
  chalk: { name: 'Chalkboard', font: `'TM Fredericka the Great', ${AR}cursive`, w: 400, track: 0.01, pad: 0.1, rot: 0.6, size: 1, moves: ['write', 'rise'], deco: 'ellipse', exits: ['dust', 'sweep'], echo: ['none', 'stack'] },
  graffiti: { name: 'Graffiti', font: `'TM Rubik Wet Paint', ${AR}${SYS}`, w: 400, track: -0.01, pad: 0.12, rot: 1, size: 0.94, moves: ['spray', 'spray', 'stretch'], deco: 'spray', exits: ['melt', 'dust'], echo: ['trail', 'fan'] },
  chrome: { name: 'Chrome', font: `'TM Audiowide', ${AR}${SYS}`, w: 400, track: -0.01, pad: 0.1, rot: 0.2, size: 0.84, moves: ['zoom', 'spin', 'focus'], deco: 'glint', exits: ['zoomby', 'shrink'], echo: ['grow', 'trail'] },
  groovy: { name: 'Seventies', font: `'TM Shrikhand', ${AR}Georgia, serif`, w: 400, track: 0.01, pad: 0.2, rot: 0.8, size: 0.9, moves: ['stretch', 'swing', 'pop'], deco: null, exits: ['melt', 'shrink', 'drift'], echo: ['grow', 'fan'] },
  gothic: { name: 'Gothic', font: `'TM Pirata One', ${AR}Georgia, serif`, w: 400, track: 0.01, pad: 0.1, rot: 0.2, size: 1.2, moves: ['focus', 'rise', 'zoom'], deco: 'gothic', exits: ['dust', 'melt'], echo: ['stack', 'none'] },
  liquid: { name: 'Liquid', font: `'TM Titan One', ${AR}${SYS}`, w: 400, track: 0.01, pad: 0.08, rot: 0.3, size: 0.96, moves: ['rise', 'stretch'], deco: null, exits: ['melt', 'melt', 'fall'], echo: ['grow', 'stack'] },
  patch: { name: 'Stitched patch', font: `'TM Alfa Slab One', ${AR}Georgia, serif`, w: 400, track: 0.01, pad: 0.36, rot: 0.9, size: 0.72, moves: ['stamp', 'pop'], deco: 'patch', exits: ['fall', 'drift'], echo: ['fan', 'none'] },
  stars: { name: 'Constellation', font: `'TM Cinzel Decorative', ${AR}Georgia, serif`, w: 900, track: 0.02, pad: 0.12, rot: 0.1, size: 0.82, moves: ['focus', 'letters'], deco: 'stars', exits: ['dust', 'zoomby'], echo: ['grow', 'none'] },
  led: { name: 'LED sign', font: `'TM Doto', ${AR}ui-monospace, monospace`, w: 900, track: 0.02, pad: 0.22, rot: 0, size: 0.88, upper: true, moves: ['scan', 'scan', 'step'], deco: 'panel', exits: ['sweep', 'static'], echo: ['sides', 'none'] },
  kawaii: { name: 'Kawaii', font: `'TM Mochiy Pop One', ${AR}${SYS}`, w: 400, track: 0, pad: 0.14, rot: 0.9, size: 0.82, moves: ['bounce', 'bounce', 'pop'], deco: 'ears', exits: ['fly', 'shrink', 'boom'], echo: ['fan', 'grow'] },
  paper: { name: 'Torn paper', font: `'TM Special Elite', ${AR}'Courier New', monospace`, w: 400, track: -0.02, pad: 0.32, rot: 0.9, size: 0.8, moves: ['type', 'stamp', 'swing'], deco: 'paper', exits: ['drift', 'fall'], echo: ['fan', 'none'] },
  script: { name: 'Love letter', font: `'TM Pacifico', ${AR}cursive`, w: 400, track: 0, pad: 0.16, rot: 0.4, size: 0.92, moves: ['write'], deco: 'swash', exits: ['fade', 'dust', 'fly'], echo: ['none', 'fan'] },
  spooky: { name: 'Spooky', font: `'TM Creepster', ${AR}Impact, sans-serif`, w: 400, track: 0.03, pad: 0.1, rot: 0.6, size: 1.08, moves: ['haunt', 'haunt', 'drop'], deco: 'eyes', exits: ['melt', 'dust'], echo: ['grow', 'trail'] },
};

const APPS = [
  ['terminal', /\b(code|cursor|terminal|iterm2?|warp|xcode|intellij|idea|webstorm|pycharm|rider|clion|goland|sublime|zed|android studio|vim|kitty|alacritty|ghostty|wezterm|powershell|windowsterminal|cmd|conhost|devenv|notepad\+\+|claude|codex)/i],
  ['blueprint', /\b(unity|blender|blockbench|figma|unreal|godot|sketch|autocad|fusion|cinema 4d|maya|zbrush|framer|canva|inkscape|illustrator|affinity designer|onshape|bambu|cura)/i],
  ['marker', /\b(photoshop|krita|clip ?studio|procreate|ms ?paint|paint|ibis|sai|affinity photo|live2d|cubism|vtube|aseprite|medibang|gimp|tomocco paint|freeform)/i],
  ['arcade', /\b(minecraft|javaw?|lunar|badlion|prism|modrinth|curseforge|roblox|osu|terraria|stardew|undertale|deltarune|celeste|shovel knight|balatro|vampire survivors)/i],
  ['quest', /\b(slay|spire|hades|elden|dark souls|genshin|honkai|zenless|wuthering|league|dota|hearthstone|skyrim|witcher|baldur|diablo|warcraft|hollow|silksong|cult of|zelda|final fantasy|dungeon|epic|steam|riot|battle\.net|geforce|crossover|whisky|wine)/i],
  ['bubble', /\b(discord|slack|whatsapp|telegram|messages|messenger|signal|teams|zoom|facetime|mail|outlook|instagram|snapchat|line|wechat)/i],
  ['cinema', /\b(vlc|iina|quicktime|obs|final cut|resolve|premiere|after ?(?:effects|fx)|capcut|imovie|netflix|tv|infuse|mpv|photos|movies|clipchamp)/i],
  ['editorial', /\b(word|winword|pages|notion|obsidian|notes|preview|acrobat|acrord32|excel|numbers|powerpnt|powerpoint|keynote|textedit|notepad|books|kindle|bear|craft|onenote|calendar|reminders)/i],
];
/** Looks that belong in the same kind of app: every song picks one of these, so the same app doesn't always look the same. */
const FAMILY = {
  terminal: ['terminal', 'led', 'flap', 'vhs'],
  blueprint: ['blueprint', 'label', 'chrome', 'patch'],
  marker: ['marker', 'chalk', 'graffiti', 'cutout', 'script'],
  arcade: ['arcade', 'led', 'comic', 'liquid'],
  quest: ['quest', 'gothic', 'stars', 'spooky'],
  bubble: ['bubble', 'kawaii', 'sticker', 'liquid'],
  cinema: ['cinema', 'vhs', 'karaoke', 'chrome', 'comic'],
  editorial: ['editorial', 'paper', 'label', 'script', 'cutout'],
  neon: ['neon', 'chrome', 'stars', 'karaoke', 'led'],
  sticker: ['sticker', 'groovy', 'comic', 'patch', 'karaoke', 'kawaii'],
};
/** What each look feels like. e: how lively a song it suits, 0 calm .. 1 wild. for: themes in the words (wordacts.js). */
const FEEL = {
  terminal: { e: 0.45 }, blueprint: { e: 0.4 }, arcade: { e: 0.75, for: ['party'] }, editorial: { e: 0.25, for: ['dream'] }, quest: { e: 0.5, for: ['night', 'fire'] },
  bubble: { e: 0.55, for: ['party'] }, cinema: { e: 0.7, for: ['city', 'break'] }, neon: { e: 0.65, for: ['night', 'city'] }, sticker: { e: 0.6, for: ['party'] }, marker: { e: 0.45, for: ['sky'] },
  comic: { e: 0.9, for: ['break', 'party'] }, cutout: { e: 0.75, for: ['break'] }, karaoke: { e: 0.6, for: ['party', 'love'] }, flap: { e: 0.45, for: ['city', 'away'] }, label: { e: 0.4 },
  vhs: { e: 0.5, for: ['away', 'dream'] }, chalk: { e: 0.2, for: ['dream', 'away'] }, graffiti: { e: 0.85, for: ['city', 'money'] }, chrome: { e: 0.75, for: ['money', 'party'] }, groovy: { e: 0.6, for: ['party', 'flower', 'sun'] },
  gothic: { e: 0.55, for: ['fire', 'dark'] }, liquid: { e: 0.4, for: ['sea', 'rain'] }, patch: { e: 0.55 }, stars: { e: 0.15, for: ['night', 'sky', 'dream'] }, led: { e: 0.7, for: ['city'] },
  kawaii: { e: 0.6, for: ['love', 'flower'] }, paper: { e: 0.2, for: ['away', 'rain'] }, script: { e: 0.15, for: ['love', 'flower'] }, spooky: { e: 0.6, for: ['dark', 'break'] },
};
const seedOf = (s) => {
  let h = 2166136261;
  for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
};
const luck = (s) => (seedOf(s) % 1000) / 1000;
/**
 * The look that suits a song: how lively it is, what its words are about, and a bit of luck that's always the same for that song.
 * song: { id, energy 0..1 or null, themes: { love: 3, night: 1 } }. loved: your favourites (they win more often). not: looks to stay away from (the last songs').
 */
export function lookForSong(song, { loved = [], not = [], from = null } = {}) {
  let best = null;
  const top = Math.max(1, ...Object.values(song.themes || {}));
  for (const k of from?.length ? from : Object.keys(LOOKS)) {
    const f = FEEL[k] || { e: 0.5 };
    let v = luck(song.id + k) * 0.9;
    if (song.energy != null) v += 0.8 - Math.abs(f.e - song.energy) * 1.3;
    for (const t of f.for || []) if (song.themes?.[t]) v += 0.7 * (song.themes[t] / top);
    if (loved.includes(k)) v += 0.45;
    if (not.includes(k)) v -= 0.5;
    if (ready.size && !ready.has(k)) v -= 5;
    if (!best || v > best.v) best = { k, v };
  }
  return best?.k || 'sticker';
}
/** The same for an app: one of its family, chosen by the song. */
export const lookInApp = (app, mood, song, how) => {
  const base = lookFor(app, mood);
  return lookForSong(song, { ...how, from: FAMILY[base] || [base] });
};
const BROWSER = /\b(safari|chrome|firefox|arc|edge|msedge|brave|opera|vivaldi|orion|browser|dia|zen)/i;
/**
 * The look for the app in front. For browsers and apps it doesn't know, what's on the screen decides.
 * mood: { light 0..1, colour 0..1, motion 0..1, full } of the front window.
 */
export function lookFor(app, mood) {
  for (const [k, re] of APPS) if (app && re.test(app)) return k;
  if (!mood) return 'sticker';
  if (mood.full && app && !BROWSER.test(app)) return 'quest'; // an unknown app that takes the whole screen is nearly always a game
  if (mood.motion > 0.16) return 'cinema';
  if (mood.light > 0.72 && mood.colour < 0.3) return 'editorial';
  if (mood.light < 0.3 && mood.colour < 0.34) return 'neon';
  return 'sticker';
}
const ready = new Set();
/** Fonts load once, up front. A look is only used when its font is really there (or the sizes would be wrong). */
export function loadLooks() {
  for (const [k, l] of Object.entries(LOOKS))
    document.fonts
      .load(`${l.w} 40px ${l.font.split(',')[0]}`, 'Aa')
      .then((f) => f.length && ready.add(k))
      .catch(() => {});
  document.fonts.load("400 40px 'TM Lalezar'", 'سلام').catch(() => {});
}
export const lookReady = (k) => ready.has(k);
