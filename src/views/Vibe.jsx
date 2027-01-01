// Make a playlist from a mood, a moment or keywords.
import { useEffect, useRef, useState } from 'react';
import * as Icon from '../components/Icons.jsx';
import { PlayButton, TrackList, useIsPlayingContext } from '../components/common.jsx';
import { isPhone } from '../lib/phone.js';
import { useStore } from '../lib/store.js';
import { useSlidePill } from '../lib/slide.js';
import { playContext, togglePlay } from '../lib/player.js';
import { vibes, setVibe, startVibe, addMore, dropSong, saveVibe } from '../lib/vibes.js';
import { go } from '../lib/nav.js';

const IDEAS = ['rainy night study', 'late night drive', 'gym, hype', 'sad Arabic songs', 'cozy winter morning', 'boss fight', 'road trip with friends', 'calm piano'];
const SIZES = [[25, '25 songs'], [50, '50'], [100, '100']];
const MIXES = [['new', 'New to me'], ['both', 'A bit of both'], ['known', 'More I know']];
const STEPS = { search: 'Looking for what goes with that…', listen: 'Picking the songs that fit best…', more: 'Filling it up with similar songs…' };

function Seg({ label, value, options, onPick }) {
  const ref = useRef();
  useSlidePill(ref, value);
  return (
    <div className="seg slide" role="group" aria-label={label} ref={ref}>
      {options.map(([v, t]) => (
        <button key={v} className={v === value ? 'on' : ''} aria-pressed={v === value} onClick={() => onPick(v)}>
          {t}
        </button>
      ))}
    </div>
  );
}

const lengthOf = (tracks) => {
  const min = Math.round(tracks.reduce((n, t) => n + (t.durationSec || 0), 0) / 60);
  return min > 59 ? `${Math.floor(min / 60)} hr ${min % 60} min` : `${min} min`;
};

export function VibeView({ q }) {
  const s = useStore(vibes, (x) => x);
  const [text, setText] = useState(q || s.asked);
  const input = useRef();
  const ctx = useIsPlayingContext(s.id || 'vibe');
  const list = useRef();
  const had = useRef(s.id);
  useEffect(() => {
    // a new list that starts far down the window: glide to it
    if (s.id === had.current || !list.current) return;
    had.current = s.id;
    const page = document.getElementById('mainview')?.getBoundingClientRect();
    if (page && list.current.getBoundingClientRect().top > page.top + page.height * 0.4) list.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [s.id]);
  useEffect(() => {
    if (q && q !== vibes.get().asked) startVibe(q);
    else if (!isPhone && !vibes.get().asked) input.current?.focus();
  }, [q]);
  const making = s.busy && s.busy !== 'adding';
  const make = (t) => {
    if (t) setText(t);
    input.current?.blur();
    startVibe(t || text);
  };
  const context = { type: 'vibe', id: s.id, title: s.title || 'A vibe', route: { name: 'vibe' } };
  const play = (shuffle) => playContext(s.tracks, 0, context, { shuffle, randomStart: shuffle });
  return (
    <div className="view vibe">
      <div className="view-bg" style={{ background: 'linear-gradient(180deg, color-mix(in srgb, var(--accent) 22%, transparent) 0%, transparent 300px)' }} />
      <div className="view-inner">
        <h1 className="page-title">Playlist from a vibe</h1>
        <form className="vibe-box" onSubmit={(e) => (e.preventDefault(), make())}>
          <Icon.Sparkle size={20} className={making ? 'busy' : ''} />
          <input ref={input} value={text} maxLength={200} placeholder={isPhone ? 'A mood, a place, a few words…' : 'A mood, a place, or a few words like “rain, piano, sad”'} aria-label="What should it feel like?" onChange={(e) => setText(e.target.value)} />
          <button className="pill-btn" type="submit" disabled={!text.trim() || !!making}>
            Make it
          </button>
        </form>
        <div className="vibe-ideas">
          {IDEAS.map((i) => (
            <button key={i} className="chip" disabled={!!making} onClick={() => make(i)}>
              {i}
            </button>
          ))}
        </div>
        <div className="vibe-how">
          <Seg label="How many songs" value={s.size} options={SIZES} onPick={(size) => setVibe({ size })} />
          <Seg label="Which songs" value={s.mix} options={MIXES} onPick={(mix) => setVibe({ mix })} />
        </div>
        {making && (
          <p className="vibe-step" key={s.busy} role="status">
            {STEPS[s.busy]}
          </p>
        )}
        {making && !s.tracks.length && (
          <div className="vibe-wait" aria-hidden>
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} style={{ '--i': i }}>
                <span className="sk" />
                <span className="sk" />
              </div>
            ))}
          </div>
        )}
        {s.error && !making && <div className="vibe-none">{s.error}</div>}
        {s.tracks.length > 0 && (
          <div className={'vibe-made' + (making ? ' dim' : '')} key={s.id || 'first'} ref={list}>
            <input className="vibe-name" value={s.title} maxLength={120} aria-label="Name of the playlist" title="Click to rename" onChange={(e) => setVibe({ title: e.target.value, changed: !!s.saved })} onKeyDown={(e) => e.key === 'Enter' && e.target.blur()} spellCheck={false} />
            <p className="muted small">
              {s.tracks.length} songs • {lengthOf(s.tracks)}
              {s.from.length > 0 && <> • picked from {s.from.slice(0, 2).map((f) => `“${f}”`).join(' and ')}{s.from.length > 2 ? ` and ${s.from.length - 2} more` : ''}</>}
            </p>
            <div className="vibe-acts">
              <PlayButton size={56} playing={ctx.active && ctx.playing} onClick={() => (ctx.active ? togglePlay() : play(false))} />
              <button className="icon-btn big" title="Shuffle play" onClick={() => play(true)}>
                <Icon.Shuffle size={28} />
              </button>
              {s.saved && !s.changed ? (
                <button className="pill-btn" onClick={() => go({ name: 'playlist', id: s.saved })}>
                  Open playlist
                </button>
              ) : (
                <button className="pill-btn" disabled={s.saving || !!making} onClick={saveVibe}>
                  {s.saving ? 'Saving…' : s.saved ? 'Save as a new playlist' : 'Save as playlist'}
                </button>
              )}
              <button className="pill-btn ghost" disabled={!!s.busy} title="The same vibe with other songs" onClick={() => startVibe(s.asked, { again: true })}>
                Other songs
              </button>
              <button className="pill-btn ghost" disabled={!!s.busy || s.tracks.length >= 300} onClick={addMore}>
                {s.busy === 'adding' ? 'Adding…' : 'Add 25 more'}
              </button>
            </div>
            <TrackList tracks={s.tracks} context={context} onRemove={dropSong} />
          </div>
        )}
      </div>
    </div>
  );
}
