// Words that act out what they mean: "fall" drops, "fire" burns, "love" beats like a heart, "blue" turns blue.
// Small word lists (English, Arabic, Spanish, French), looked up word by word: nothing leaves the computer.
//   act: how the word itself moves (.a-* in styles.css), bit: what flies off it (patterns.js), hue: the colour it takes,
//   theme: what the song is about (all lines together help choose its look and patterns).
const LISTS = [
  [{ act: 'beat', bit: 'heart', n: 9, theme: 'love' }, 'love loved loves lover lovers loving lovely heart hearts heartbeat kiss kisses kissed kissing darling baby babe honey sweetheart valentine adore hug amor amar amo corazón corazon beso besos cariño querida amour aimer aime coeur cœur bisou chérie حب حبي حبيبي حبيبتي حبيب احبك أحبك بحبك قلب قلبي قلبك عشق غرام بوسة روحي'],
  [{ act: 'flicker', bit: 'flame', n: 12, theme: 'fire' }, 'fire fires burn burns burned burning burnt flame flames flaming hot heat hell blaze ignite inferno lit fever fuego quemar arde ardiendo llama feu brûle brule flamme نار النار ناري حريق يحرق ولعت لهيب'],
  [{ act: 'shiver', bit: 'flake', n: 10, theme: 'cold' }, 'cold colder ice icy freeze freezing frozen froze snow snowing snowflake winter december christmas chill frost frío frio nieve hielo invierno froid neige glace hiver برد بارد ثلج الثلج شتاء الشتاء'],
  [{ act: 'drip', bit: 'drop', n: 11, theme: 'rain' }, 'rain rains raining rainy tears tear cry cries cried crying weep weeping drown drowning wet storm umbrella lluvia llorar lloro lágrimas lagrimas llorando pluie pleure pleurer larmes مطر المطر دموع دمع دموعي دمعة ابكي أبكي بكي يبكي بكيت'],
  [{ act: 'sway', bit: 'bubble', n: 8, theme: 'sea' }, 'sea seas ocean oceans wave waves water swim swimming river float floating boat ship beach shore tide mar mares ola olas agua río océano mer vague eau rivière بحر البحر موج أمواج ماء نهر'],
  [{ act: 'twinkle', bit: 'star', n: 9, theme: 'night' }, 'star stars starlight night nights midnight moon moonlight tonight shine shining shines glow glowing sparkle twinkle estrella estrellas noche noches luna étoile étoiles etoile nuit lune ليل الليل ليلة ليالي نجوم نجمة نجم قمر القمر سهر'],
  [{ act: 'glow', bit: 'spark', n: 8, theme: 'sun' }, 'sun sunshine sunlight sunrise sunset summer light lights bright brighter golden morning day sol luz verano mañana soleil lumière été matin شمس الشمس نور النور ضوء صيف صباح'],
  [{ act: 'lift', bit: 'dust', n: 7, theme: 'sky' }, 'fly flying flies flew sky skies high higher up rise rising rose above wings bird birds angel angels heaven cloud clouds soar air volar vuelo cielo alas ángel arriba ciel voler ailes ange طير اطير أطير طاير سماء السماء جناح ملاك فوق عالي'],
  [{ act: 'tumble', theme: 'away' }, 'fall falls falling fell down drop drops dropping sink sinking low lower under beneath ground caer caigo abajo tomber tombe اقع وقعت تحت نزل'],
  [{ act: 'leave', theme: 'away' }, 'away gone leave leaves leaving left goodbye bye farewell lost far miss missing fade fades fading faded disappear vanish ghost adiós adios lejos irme extraño adieu loin parti partir بعيد وداع وداعا راح رحت رحل ضاع غاب غيابك اشتقت مشتاق'],
  [{ act: 'crack', bit: 'shard', n: 10, theme: 'break' }, 'break breaks breaking broke broken shatter shattered crash crashing smash hit fight war kill killed bomb explode bang boom crack scream screaming romper roto rota guerra casser cassé guerre كسر مكسور انكسر حرب صرخ'],
  [{ act: 'jump', bit: 'note', n: 8, theme: 'party' }, 'dance dances dancing danced party jump jumping bounce music song songs sing sings singing sang beat rhythm groove play club dj loud bailar baila bailando bailo fiesta música canción cantar danse danser musique chanson chanter fête رقص ارقص أرقص نرقص اغنية أغنية غني غناء موسيقى حفلة طبل'],
  [{ act: 'spin', bit: 'dust', n: 6 }, 'round around spin spins spinning turn turns turning turned circle circles twist roll rolling rolled dizzy carousel vuelta girar gira vueltas tourne tourner دور ادور تدور لف لفة'],
  [{ act: 'dash', bit: 'dust', n: 6 }, 'run runs running ran fast faster rush hurry race racing drive driving speed car ride riding correr corre rápido rapido courir vite اركض اجري سريع بسرعة'],
  [{ act: 'crawl' }, 'slow slowly slower wait waiting waited stay time forever lento despacio espera esperar siempre lentement attends attendre toujours بطيء ببطء انتظر استنى دايما'],
  [{ act: 'hush' }, 'quiet quietly whisper whispers whispering silence silent hush soft softly gentle secret secrets shy silencio susurro secreto doucement secret هدوء صمت سر همس'],
  [{ act: 'huge', bit: 'spark', n: 7 }, 'big bigger huge world king queen god strong power crown legend giant everything all grande mundo rey reina dios todo fort monde roi reine dieu كبير العالم ملك ملكة كل الدنيا'],
  [{ act: 'tiny' }, 'small little tiny alone lonely nobody nothing none zero pequeño solo sola nadie nada petit seul seule rien صغير وحيد وحدي ولا'],
  [{ act: 'dreamy', bit: 'zed', n: 5, theme: 'dream' }, 'dream dreams dreaming dreamed sleep sleeping asleep tired bed lullaby sueño sueños soñar dormir rêve reve rêver dormir حلم احلام أحلام احلم نوم نايم'],
  [{ act: 'haunted', bit: 'dust', n: 6, theme: 'dark' }, 'dark darkness darker shadow shadows demon demons devil monster monsters die dies died dying dead death blood fear afraid scared nightmare haunted grave oscuridad oscuro sombra muerte morir miedo sangre ombre mort mourir peur sang ظلام ظل موت الموت خوف دم شيطان'],
  [{ act: 'glow', bit: 'coin', n: 9, theme: 'money' }, 'money cash rich gold diamond diamonds dollar dollars bank paid pay price dinero oro plata argent riche فلوس مال ذهب دهب غني الماس'],
  [{ act: 'sway', bit: 'petal', n: 9, theme: 'flower' }, 'flower flowers roses bloom blooming garden spring petal petals flor flores rosa rosas jardín primavera fleur fleurs printemps ورد وردة الورد زهرة زهور ربيع ياسمين'],
  [{ act: 'sway', bit: 'leaf', n: 7 }, 'autumn tree trees forest wind breeze blow blowing otoño árbol viento automne arbre vent شجر شجرة خريف ريح هوا الهوا'],
  [{ act: 'jump', bit: 'spark', n: 6, theme: 'party' }, 'yeah hey wow happy smile smiles smiling laugh laughing fun feliz sonrisa reír risa heureux heureuse sourire rire سعيد فرح ابتسامة ضحكة اضحك يلا هيه'],
  [{ theme: 'city' }, 'city town street streets road highway lights downtown neon building ciudad calle ville rue مدينة شارع طريق'],
];
// (30 red, 60 orange, 100 yellow, 145 green, 195 teal, 255 blue, 305 purple, 350 pink)
const HUES = { red: 28, rojo: 28, roja: 28, rouge: 28, احمر: 28, أحمر: 28, orange: 58, برتقالي: 58, yellow: 100, amarillo: 100, jaune: 100, اصفر: 100, أصفر: 100, green: 146, verde: 146, vert: 146, اخضر: 146, أخضر: 146, blue: 258, blues: 258, azul: 258, bleu: 258, ازرق: 258, أزرق: 258, purple: 305, violet: 305, morado: 305, بنفسجي: 305, pink: 352, rosado: 352, زهري: 352, وردي: 352 };

let book = null;
function open() {
  book = new Map();
  for (const [what, words] of LISTS) for (const w of words.split(' ')) if (!book.has(w)) book.set(w, what);
}
const bare = (w) =>
  w
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[\u064b-\u0652\u0640]/g, '') // Arabic vowel marks and stretching
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}']+$/gu, '')
    .replace(/in'$/, 'ing')
    .replace(/'(s|ll|re|ve|d|m)?$/, '');
/** What a sung word acts out, or null. "looooove" counts as "love". */
export function actOf(word) {
  if (!book) open();
  const w = bare(word);
  if (!w) return null;
  const short = w.replace(/(.)\1{2,}/gu, '$1');
  const hue = HUES[w] ?? HUES[short];
  const a = book.get(w) || book.get(short);
  if (hue == null) return a?.act ? a : null;
  return { ...(a?.act ? a : { act: 'glow' }), hue };
}
/** What the song's words are about: { love: 7, night: 2, … } */
export function themesOf(lines) {
  if (!book) open();
  const out = {};
  for (const l of lines || []) {
    const seen = new Set(); // "love love love" in one line counts once
    for (const w of String(l).split(/\s+/)) {
      const t = book.get(bare(w))?.theme;
      if (t && !seen.has(t)) (seen.add(t), (out[t] = (out[t] || 0) + 1));
    }
  }
  return out;
}
export const topTheme = (themes, least = 2) => Object.entries(themes || {}).filter(([, n]) => n >= least).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
/** Your own special words ("Recco, Amman, moon"): names and words that get a bow whenever they're sung. */
export function special(list) {
  const set = new Set(String(list || '').split(/[,\n،;]+/).map((w) => bare(w.trim())).filter(Boolean).slice(0, 40));
  return (word) => set.size > 0 && set.has(bare(word));
}
