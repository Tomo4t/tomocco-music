// The line being sung, word by word, following the singer's voice.
// - Words move on when the voice starts a new syllable (never far from their expected time).
// - While a note is held, the word's main vowel stretches ("lo-o-ove") and glows, then springs back.
// - Each letter fills in turn across the word's sung time; a bright edge leads the fill.
// - On the chorus, little sparks drift up from the sung word on the beat.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { onFeatures } from '../lib/audiofx.js';

const VOWEL = /[aeiouyàáâãäåèéêëìíîïòóôõöùúûüýÿæœаеёиоуыэюяαεηιουω]/i;

/** Index of the letter to stretch: the last vowel of the word's main vowel group. */
function stretchIndex(word) {
  const chars = [...word];
  let last = -1;
  for (let i = 0; i < chars.length; i++) if (VOWEL.test(chars[i])) last = i;
  if (last < 0) return -1;
  // "love" -> stretch 'o' (vowel before a silent final e), "me" -> 'e', "night" -> 'i'
  if (last === chars.length - 1 && /e/i.test(chars[last]) && chars.length > 2) {
    for (let i = last - 1; i >= 0; i--) if (VOWEL.test(chars[i])) return i;
  }
  return last;
}

export function SungLine({ entry, nowFn, chorus = false, sparkle = true }) {
  const words = entry.words;
  const startIdx = () => {
    const t = nowFn();
    let i = -1;
    for (let k = 0; k < words.length; k++) if (words[k].t <= t + 0.05) i = k;
    return i;
  };
  const [wi, setWi] = useState(startIdx);
  const wiRef = useRef(wi);
  wiRef.current = wi;
  const curEl = useRef(null);
  const live = useRef(0);
  const sparks = useRef(0);

  const info = useMemo(
    () =>
      words.map((w, k) => {
        const nt = k + 1 < words.length ? words[k + 1].t : entry.sungEnd || w.t + 0.6;
        return { dur: Math.max(0.12, Math.min(4, nt - w.t)), sv: stretchIndex(w.text) };
      }),
    [entry]
  );

  // fallback clock (no audio info): move on at each word's expected time;
  // with audio, this is only the safety net (a little after the expected time)
  useEffect(() => {
    let timer;
    const tick = () => {
      const t = nowFn();
      const i = wiRef.current;
      const next = words[i + 1];
      if (!next) return;
      const grace = performance.now() - live.current < 600 ? 0.55 : 0;
      if (t >= next.t + grace) setWi(i + 1);
      timer = setTimeout(tick, Math.max(30, (next.t + grace - t) * 1000 + 10));
    };
    tick();
    return () => clearTimeout(timer);
  }, [entry, wi]);

  // follow the voice
  useEffect(
    () =>
      onFeatures((f) => {
        if (!('o' in f)) return; // only real listening data (not the editor's example groove)
        live.current = performance.now();
        const t = nowFn();
        const i = wiRef.current;
        const next = words[i + 1];
        if (i < 0 && words[0] && t >= words[0].t - 0.12) return setWi(0);
        if (next) {
          const early = f.o && t >= next.t - 0.35; // the singer started the next syllable
          const lateCap = t >= next.t + 0.55; // never fall behind
          const released = t >= next.t && !f.s && f.v < 0.3; // note let go on time
          if (early || lateCap || released) setWi(i + 1);
        }
        // held note -> stretch + glow on the current word
        const el = curEl.current;
        if (el && i >= 0) {
          const start = words[i].t;
          const heldFor = t - start - Math.min(info[i].dur * 0.75, 0.45);
          const hold = f.s && f.v > 0.3 && heldFor > 0 ? Math.min(1, heldFor / 1.4) : 0;
          el.style.setProperty('--hold', hold.toFixed(3));
          // sparks on the beat: chorus, or a big held note
          if (sparkle && f.b && (chorus || hold > 0.35) && sparks.current < 14) spawnSparks(el, 2 + Math.round(f.e * 3), sparks);
        }
      }),
    [entry, info, chorus, sparkle]
  );

  return (
    <>
      {words.map((w, k) => {
        const st = k < wi ? 'done' : k === wi ? 'cur' : 'todo';
        const chars = [...w.text];
        const n = chars.length;
        return (
          <Fragment key={k}>
            <span className={'sw ' + st} ref={k === wi ? curEl : null} style={{ '--wd': info[k].dur.toFixed(3) + 's', '--n': n }}>
              {chars.map((ch, j) => (
                <span key={j} className={'ch' + (j === info[k].sv ? ' sv' : '')} style={{ '--i': j }}>
                  {ch}
                </span>
              ))}
            </span>{' '}
          </Fragment>
        );
      })}
    </>
  );
}

function spawnSparks(el, count, counter) {
  for (let i = 0; i < count; i++) {
    const s = document.createElement('i');
    s.className = 'spark';
    const dx = (Math.random() - 0.5) * 1.6;
    const dy = -0.6 - Math.random() * 0.9;
    s.style.setProperty('--dx', dx.toFixed(2) + 'em');
    s.style.setProperty('--dy', dy.toFixed(2) + 'em');
    s.style.left = 10 + Math.random() * 80 + '%';
    s.style.animationDelay = (Math.random() * 0.12).toFixed(2) + 's';
    counter.current++;
    s.addEventListener('animationend', () => (s.remove(), counter.current--), { once: true });
    el.appendChild(s);
  }
}
