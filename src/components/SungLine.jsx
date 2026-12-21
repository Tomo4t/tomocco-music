// The line being sung, word by word, following the singer's voice.
// - Words move on when the voice starts a new syllable (never far from their expected time).
// - While a note is held, the word's main vowel stretches ("lo-o-ove") and glows, then springs back.
// - Each letter fills in turn across the word's sung time; a bright edge leads the fill.
// - On the chorus, little sparks drift up from the sung word on the beat.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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

export function SungLine({ entry, nowFn, chorus = false, sparkle = true, echo = true, fxk = 1, sheen = 0 }) {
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
  const holdRef = useRef(0);
  const lastTrail = useRef(0);

  // how much spare room each word's row has: a held word may stretch into it, never past it
  // (so a stretch can't push a word onto another line, and the size-to-fit never sees it)
  const rootRef = useRef(null);
  useLayoutEffect(() => {
    const measure = () => {
      const first = rootRef.current;
      const line = first?.parentElement;
      if (!line) return;
      const ws = [...line.querySelectorAll(':scope > .sw')];
      const rows = new Map();
      for (const w of ws) {
        const r = rows.get(w.offsetTop) || { l: Infinity, r: -Infinity, ws: [] };
        r.l = Math.min(r.l, w.offsetLeft);
        r.r = Math.max(r.r, w.offsetLeft + w.offsetWidth);
        r.ws.push(w);
        rows.set(w.offsetTop, r);
      }
      for (const r of rows.values()) {
        const slack = Math.max(0, line.clientWidth - (r.r - r.l) - 4);
        for (const w of r.ws) w.style.setProperty('--room', Math.round(slack * 0.9) + 'px');
      }
    };
    measure();
    const ro = new ResizeObserver(() => measure());
    rootRef.current?.parentElement && ro.observe(rootRef.current.parentElement);
    return () => ro.disconnect();
  }, [entry]);

  // a wave of light runs across the line as it arrives (strongest on the chorus)
  useEffect(() => {
    const line = rootRef.current?.parentElement;
    if (!line || !(sheen > 0) || !line.animate) return;
    const ws = [...line.querySelectorAll(':scope > .sw')];
    if (!ws.length) return;
    line.classList.add('sheening');
    const amt = Math.min(1.4, sheen);
    const anims = ws.map((w, k) =>
      w.animate([{ '--sheen': 0 }, { '--sheen': amt, offset: 0.35 }, { '--sheen': 0 }], { duration: 950, delay: 60 + k * 65, easing: 'ease-out', fill: 'none' })
    );
    const done = setTimeout(() => line.classList.remove('sheening'), 60 + ws.length * 65 + 1000);
    return () => {
      clearTimeout(done);
      anims.forEach((a) => a.cancel());
      line.classList.remove('sheening');
    };
  }, [entry]);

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
          const curDur = i >= 0 ? info[i].dur : 0.4;
          const nextDur = info[i + 1].dur;
          // windows scale with the song's pace: quick words get tight windows, slow ones more room
          const earlyWin = Math.min(0.35, Math.max(0.12, curDur * 0.6));
          const grace = Math.min(0.6, Math.max(0.25, 0.18 + nextDur * 0.35));
          const early = f.o && t >= next.t - earlyWin; // the singer started the next syllable
          const lateCap = t >= next.t + grace; // never fall behind
          const released = t >= next.t && !f.s && f.v < 0.3; // note let go on time
          if (early || lateCap || released) {
            holdRef.current = 0;
            setWi(i + 1);
          }
        }
        // held note -> stretch + glow on the current word
        const el = curEl.current;
        if (el && i >= 0) {
          const start = words[i].t;
          const heldFor = t - start - Math.max(0.28, Math.min(info[i].dur * 0.55, 0.5));
          const target = f.s && f.v > 0.3 && heldFor > 0 ? Math.min(1, heldFor / 1.2) : 0;
          // ease in quickly, let go softly (no flicker between frames)
          const h = holdRef.current + (target - holdRef.current) * (target > holdRef.current ? 0.35 : 0.15);
          holdRef.current = h < 0.005 ? 0 : h;
          el.style.setProperty('--hold', holdRef.current.toFixed(3));
          el.classList.toggle('holding', holdRef.current > 0.12);
          const sv = el.querySelector('.sv') || el;
          // sparks on the beat (chorus or a big held note), and a comet trail off a long held vowel
          if (sparkle && f.b && (chorus || holdRef.current > 0.35) && sparks.current < 16) spawnSparks(sv, Math.max(1, Math.round((2 + f.e * 3) * fxk)), sparks, false);
          const now = performance.now();
          if (sparkle && holdRef.current > 0.3 && now - lastTrail.current > 110 / fxk && sparks.current < 16 * fxk) {
            lastTrail.current = now;
            spawnSparks(sv, 1, sparks, true);
          }
        }
      }),
    [entry, info, chorus, sparkle, fxk]
  );

  return (
    <>
      <i ref={rootRef} className="sw-anchor" aria-hidden />
      {words.map((w, k) => {
        const st = k < wi ? 'done' : k === wi ? 'cur' : 'todo';
        const chars = [...w.text];
        const n = chars.length;
        return (
          <Fragment key={k}>
            <span className={'sw ' + st} ref={k === wi ? curEl : null} style={{ '--wd': info[k].dur.toFixed(3) + 's', '--n': n }}>
              {chars.map((ch, j) => (
                <Fragment key={j}>
                  {j === info[k].sv ? (
                    // the stretch vowel + its echo trail (the trail floats: it never takes up space)
                    <span className="svw">
                      <span className="ch sv" style={{ '--i': j }}>
                        {ch}
                      </span>
                      {echo && k >= wi - 1 && k <= wi + 1 && (
                        <span className="echo" aria-hidden>
                          {[1, 2, 3, 4, 5].map((g) => (
                            <span key={g} className="gh" style={{ '--g': g }}>
                              {ch}
                            </span>
                          ))}
                        </span>
                      )}
                    </span>
                  ) : (
                    <span className="ch" style={{ '--i': j }}>
                      {ch}
                    </span>
                  )}
                </Fragment>
              ))}
            </span>{' '}
          </Fragment>
        );
      })}
    </>
  );
}

function spawnSparks(el, count, counter, trail) {
  for (let i = 0; i < count; i++) {
    const s = document.createElement('i');
    s.className = 'spark' + (trail ? ' trail' : '');
    // trail: drifts back and up off the stretched vowel; burst: pops upward around the word
    const dx = trail ? -0.4 - Math.random() * 0.9 : (Math.random() - 0.5) * 1.6;
    const dy = trail ? -0.2 - Math.random() * 0.5 : -0.6 - Math.random() * 0.9;
    s.style.setProperty('--dx', dx.toFixed(2) + 'em');
    s.style.setProperty('--dy', dy.toFixed(2) + 'em');
    s.style.left = (trail ? 60 + Math.random() * 40 : 10 + Math.random() * 80) + '%';
    s.style.animationDelay = (Math.random() * 0.12).toFixed(2) + 's';
    counter.current++;
    s.addEventListener('animationend', () => (s.remove(), counter.current--), { once: true });
    el.appendChild(s);
  }
}
