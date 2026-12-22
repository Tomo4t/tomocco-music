// The art direction of the whole-screen show: which typeface, decoration and moves suit the app you're in.
// One look stays for as long as you stay in that app, so a song reads as one piece instead of a random mix.
import './../fonts.css';

const AR = "'TM Lalezar', "; // Arabic letters get a display face too
const SYS = '-apple-system, "Segoe UI", sans-serif';
/** font, w(eight), track (em), pad (em, room for boxes), rot (how much words may tilt), size, moves (how words arrive), deco (see .l-* in styles.css) */
export const LOOKS = {
  terminal: { name: 'Terminal', font: `'TM JetBrains Mono', ${AR}ui-monospace, monospace`, w: 700, track: -0.03, pad: 0.06, rot: 0, size: 0.86, moves: ['type', 'type', 'glitch'], deco: 'caret' },
  blueprint: { name: 'Blueprint', font: `'TM Space Grotesk', ${AR}${SYS}`, w: 700, track: -0.03, pad: 0.16, rot: 0, size: 0.92, moves: ['zoom', 'pop'], deco: 'select' },
  arcade: { name: 'Arcade', font: `'TM Pixelify Sans', ${AR}${SYS}`, w: 700, track: 0, pad: 0.06, rot: 0, size: 1.02, moves: ['step', 'step', 'glitch'], deco: 'hard' },
  editorial: { name: 'Editorial', font: `'TM Playfair Display', ${AR}Georgia, serif`, w: 800, track: -0.02, pad: 0.12, rot: 0.25, size: 1, moves: ['rise', 'flip'], deco: 'marker' },
  quest: { name: 'Fantasy game', font: `'TM Kreon', ${AR}Georgia, serif`, w: 700, track: -0.01, pad: 0.1, rot: 0.3, size: 1.02, moves: ['rise', 'zoom', 'pop'], deco: 'quest' },
  bubble: { name: 'Bubbles', font: `'TM Fredoka', ${AR}${SYS}`, w: 600, track: 0, pad: 0.34, rot: 0.7, size: 0.84, moves: ['pop', 'pop', 'whip'], deco: 'bubble' },
  cinema: { name: 'Movie poster', font: `'TM Anton', ${AR}Impact, sans-serif`, w: 400, track: 0.01, pad: 0.05, rot: 0.15, size: 1.16, upper: true, moves: ['zoom', 'whip'], deco: 'poster' },
  neon: { name: 'Neon', font: `'TM Unbounded', ${AR}${SYS}`, w: 800, track: -0.03, pad: 0.06, rot: 0.3, size: 0.74, moves: ['flicker', 'flicker', 'whip'], deco: 'tube' },
  sticker: { name: 'Sticker', font: `'TM Lilita One', ${AR}${SYS}`, w: 400, track: 0, pad: 0.08, rot: 1, size: 1, moves: ['pop', 'whip', 'zoom'], deco: 'sticker' },
  marker: { name: 'Marker', font: `'TM Permanent Marker', ${AR}cursive`, w: 400, track: 0, pad: 0.1, rot: 1.1, size: 0.96, moves: ['rise', 'whip', 'pop'], deco: 'stroke' },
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
