import { useEffect, useRef, useState, Fragment } from 'react';
import * as Icon from './Icons.jsx';
import { sizedThumb, secToDuration } from '../lib/parse.js';
import { go, openItem } from '../lib/nav.js';
import { player, playItem, playContext, playRadio, addToQueue, playNext, toggleLike, togglePlay, addToCurrentPlaylist, addToPlaylistId } from '../lib/player.js';
import { library, ownedPlaylists } from '../lib/library.js';
import { isPhone } from '../lib/phone.js';
import { useStore } from '../lib/store.js';
import { openMenu, toast, openModal } from '../lib/ui.js';
import * as api from '../lib/api.js';

export function Thumb({ src, size = 48, round = false, radius = 4, alt = '', className = '', big = false }) {
  const [failed, setFailed] = useState(null); // the address that didn't load (the next one gets its own try)
  const url = src ? sizedThumb(src, big ? 544 : Math.max(120, (typeof size === 'number' ? size : 120) * 2)) : null;
  const [loadedUrl, setLoadedUrl] = useState(null);
  const loaded = loadedUrl === url;
  return (
    <div className={'thumb ' + className} style={{ width: size, height: size, borderRadius: round ? '50%' : radius }}>
      {url && failed !== url ? (
        <img src={url} alt={alt} loading="lazy" draggable={false} className={loaded ? 'in' : ''} onLoad={() => setLoadedUrl(url)} ref={(el) => el && el.complete && el.naturalWidth && loadedUrl !== url && setLoadedUrl(url)} onError={() => setFailed(url)} />
      ) : (
        <Icon.Note size={typeof size === 'number' ? Math.round(size * 0.4) : 32} />
      )}
    </div>
  );
}

export function ArtistLinks({ artists, className = '' }) {
  if (!artists?.length) return null;
  return (
    <span className={'artist-links ' + className}>
      {artists.map((a, i) => (
        <Fragment key={i}>
          {i > 0 && ', '}
          {a.id ? (
            <a
              onClick={(e) => {
                e.stopPropagation();
                go({ name: 'artist', id: a.id });
              }}
            >
              {a.name}
            </a>
          ) : (
            <span>{a.name}</span>
          )}
        </Fragment>
      ))}
    </span>
  );
}

export function PlayButton({ size = 48, playing, onClick, className = '' }) {
  return (
    <button className={'play-btn ' + className} style={{ width: size, height: size }} onClick={onClick} aria-label={playing ? 'Pause' : 'Play'}>
      {playing ? <Icon.Pause size={size * 0.42} /> : <Icon.Play size={size * 0.42} />}
    </button>
  );
}

/** On a phone one tap anywhere on a song plays it (its "more" button aside); there's no double-click or pointing at things there. */
const tap = (play) => (isPhone ? (e) => !e.target.closest('.more, .hover-show') && (e.stopPropagation(), play()) : undefined);

/** Is this item (card / context) the one playing right now? */
export function useIsPlayingContext(id) {
  return useStore(player, (s) => ({ active: !!id && s.context?.id === id, playing: s.playing }));
}

/** Add a Smart Shuffle suggestion to the playing playlist, or let the user pick a playlist. */
export async function addSuggestionOrPick(track, e) {
  const ok = await addToCurrentPlaylist(track);
  if (ok) return;
  const owned = ownedPlaylists();
  const ev = e || { clientX: window.innerWidth / 2, clientY: window.innerHeight / 2, preventDefault() {}, stopPropagation() {} };
  openMenu(ev, [
    { label: 'Add to playlist', disabled: true },
    ...owned.map((p) => ({ label: p.title, onClick: () => addToPlaylistId(p.id, p.title, track) })),
    { sep: true },
    { label: 'New playlist…', icon: <Icon.Plus />, onClick: () => openModal({ type: 'newPlaylist', videoIds: [track.videoId] }) },
  ]);
}

function itemItems(item) {
  const items = [
    { label: 'Play', icon: <Icon.Play />, onClick: () => playItem(item) },
    item.kind !== 'artist' && { label: 'Shuffle play', icon: <Icon.Shuffle />, onClick: () => playItem(item, { shuffle: true, randomStart: true }) },
    (item.kind === 'album' || item.kind === 'playlist') && {
      label: 'Add to queue',
      icon: <Icon.Queue />,
      onClick: async () => {
        const c = await api.getCollection(item.id);
        addToQueue(c.tracks);
      },
    },
    { sep: true },
    item.id && { label: item.kind === 'artist' ? 'Go to artist' : 'Open', icon: <Icon.Fwd />, onClick: () => openItem(item) },
    item.id && (item.kind === 'album' || item.kind === 'playlist') && {
      label: 'Copy link',
      onClick: () => {
        const pid = item.playlistId || (item.id.startsWith('VL') ? item.id.slice(2) : null);
        navigator.clipboard.writeText(pid ? `https://music.youtube.com/playlist?list=${pid}` : `https://music.youtube.com/browse/${item.id}`);
        toast('Link copied');
      },
    },
  ];
  return items;
}

const withHead = (items, x) => Object.assign(items.filter(Boolean), { head: { title: x.title, sub: (x.artists || []).map((a) => a.name).join(', ') || x.subtitle || '', thumb: x.thumb } });
export const trackMenu = (track, opts) => withHead(trackItems(track, opts), track);
export const itemMenu = (item) => (item.videoId ? trackMenu(item) : withHead(itemItems(item), item));

function trackItems(track, opts = {}) {
  if (track.local)
    return [
      { label: 'Add to queue', icon: <Icon.Queue />, onClick: () => addToQueue(track) },
      { label: 'Play next', icon: <Icon.Next />, onClick: () => playNext(track) },
    ];
  const liked = library.get().liked.has(track.videoId);
  const owned = ownedPlaylists();
  return [
    track.smart && { label: 'Add to this playlist', icon: <Icon.PlusCircle />, onClick: () => addSuggestionOrPick(track) },
    { label: 'Add to queue', icon: <Icon.Queue />, onClick: () => addToQueue(track) },
    { label: 'Play next', icon: <Icon.Next />, onClick: () => playNext(track) },
    { label: 'Go to song radio', icon: <Icon.Radio />, onClick: () => playRadio(track) },
    { sep: true },
    track.artists?.find((a) => a.id) && {
      label: 'Go to artist',
      icon: <Icon.User />,
      submenu: track.artists.filter((a) => a.id).length > 1 ? track.artists.filter((a) => a.id).map((a) => ({ label: a.name, onClick: () => go({ name: 'artist', id: a.id }) })) : null,
      onClick: () => go({ name: 'artist', id: track.artists.find((a) => a.id).id }),
    },
    track.album?.id && { label: 'Go to album', icon: <Icon.Album />, onClick: () => go({ name: 'album', id: track.album.id }) },
    { sep: true },
    { label: liked ? 'Remove from Liked Music' : 'Save to Liked Music', icon: liked ? <Icon.HeartFill /> : <Icon.Heart />, onClick: () => toggleLike(track) },
    {
      label: 'Add to playlist',
      icon: <Icon.Plus />,
      submenu: [
        { label: 'New playlist', icon: <Icon.Plus />, onClick: () => openModal({ type: 'newPlaylist', videoIds: [track.videoId] }) },
        { sep: true },
        ...owned.map((p) => ({
          label: p.title,
          onClick: async () => {
            try {
              await api.addToPlaylist(p.id, [track.videoId]);
              toast(`Added to ${p.title}`);
            } catch {
              toast("Couldn't add to playlist");
            }
          },
        })),
      ],
    },
    opts.removeFrom && { label: 'Remove from this playlist', onClick: opts.removeFrom },
    { sep: true },
    {
      label: 'Copy song link',
      onClick: () => {
        navigator.clipboard.writeText(`https://music.youtube.com/watch?v=${track.videoId}`);
        toast('Link copied');
      },
    },
  ];
}

export function GenreTile({ item }) {
  return (
    <div className="genre" style={{ '--g': item.color || '#3a3a3f' }} onClick={() => openItem(item)}>
      <span>{item.title}</span>
    </div>
  );
}

export function Card({ item, onPlay }) {
  if (item.kind === 'category') return <GenreTile item={item} />;
  const ctx = useIsPlayingContext(item.id || item.playlistId);
  const round = item.kind === 'artist' || item.kind === 'profile';
  const playable = item.kind !== 'category';
  const subtitle = item.kind === 'artist' ? 'Artist' : item.subtitle;
  return (
    <div
      className={'card' + (item.wide ? ' wide' : '')}
      onClick={() => (item.videoId ? playItem(item) : openItem(item))}
      onContextMenu={(e) => openMenu(e, itemMenu(item))}
      title={item.title}
    >
      <div className={'card-art' + (round ? ' round' : '')}>
        <Thumb src={item.thumb} size="100%" round={round} big />
        {playable && (
          <PlayButton
            className={'card-play' + (ctx.active ? ' show' : '')}
            playing={ctx.active && ctx.playing}
            onClick={(e) => {
              e.stopPropagation();
              if (ctx.active) togglePlay();
              else (onPlay || playItem)(item);
            }}
          />
        )}
      </div>
      <div className="card-title">
        {item.explicit && <Icon.Explicit />}
        {item.title}
      </div>
      <div className="card-sub">{subtitle}</div>
    </div>
  );
}

export function Shelf({ shelf, limitRow = true }) {
  const [all, setAll] = useState(false);
  if (shelf.layout === 'grid' || shelf.layout === 'list') {
    const tracks = shelf.items.filter((i) => i.videoId);
    return (
      <section className="shelf">
        <div className="shelf-head">
          <div>
            {shelf.strapline && <div className="shelf-strap">{shelf.strapline}</div>}
            <h2>{shelf.title}</h2>
          </div>
          {tracks.length > 0 && (
            <button className="link-btn" onClick={() => playContext(tracks, 0, { type: 'shelf', id: 'shelf:' + shelf.title, title: shelf.title })}>
              Play all
            </button>
          )}
        </div>
        <div className="mini-track-grid">
          {shelf.items.slice(0, all ? 100 : 12).map((t, i) =>
            t.videoId ? <MiniTrack key={i} track={t} list={tracks} context={{ type: 'shelf', id: 'shelf:' + shelf.title, title: shelf.title }} /> : <MiniItem key={i} item={t} />,
          )}
        </div>
        {shelf.items.length > 12 && (
          <button className="link-btn" onClick={() => setAll(!all)}>
            {all ? 'Show less' : 'Show all'}
          </button>
        )}
      </section>
    );
  }
  return (
    <section className="shelf">
      <div className="shelf-head">
        <div>
          {shelf.strapline && <div className="shelf-strap">{shelf.strapline}</div>}
          <h2 className={shelf.more ? 'clickable' : ''} onClick={() => shelf.more && go({ name: 'browse', id: shelf.more.id, params: shelf.more.params, title: shelf.title })}>
            {shelf.title}
          </h2>
        </div>
        {limitRow && shelf.items.length > 5 && (
          <button className="link-btn" onClick={() => setAll(!all)}>
            {all ? 'Show less' : 'Show all'}
          </button>
        )}
      </div>
      {limitRow && !all ? (
        <ScrollRow genre={shelf.items.every((i) => i.kind === 'category')}>
          {shelf.items.map((it, i) => (
            <Card key={(it.id || it.videoId || '') + i} item={it} />
          ))}
        </ScrollRow>
      ) : (
        <div className={'card-grid' + (shelf.items.every((i) => i.kind === 'category') ? ' genre-grid' : '')}>
          {shelf.items.map((it, i) => (
            <Card key={(it.id || it.videoId || '') + i} item={it} />
          ))}
        </div>
      )}
    </section>
  );
}

/** Horizontally scrolling row with arrow buttons (smooth, no snapping). */
export function ScrollRow({ children, genre = false }) {
  const ref = useRef();
  const [edge, setEdge] = useState({ l: true, r: false });
  const update = () => {
    const el = ref.current;
    if (!el) return;
    setEdge({ l: el.scrollLeft < 8, r: el.scrollLeft + el.clientWidth >= el.scrollWidth - 8 });
  };
  useEffect(() => {
    update();
    const el = ref.current;
    const ro = new ResizeObserver(update);
    el && ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const go = (dir) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.85, behavior: 'smooth' });
  return (
    <div className="row-wrap">
      <button className={'row-arrow left' + (edge.l ? ' hide' : '')} onClick={() => go(-1)} aria-label="Scroll left">
        <Icon.Back size={18} />
      </button>
      <div className={'row-scroll' + (genre ? ' genres' : '')} ref={ref} onScroll={update}>
        {children}
      </div>
      <button className={'row-arrow right' + (edge.r ? ' hide' : '')} onClick={() => go(1)} aria-label="Scroll right">
        <Icon.Fwd size={18} />
      </button>
    </div>
  );
}

function MiniTrack({ track, list, context }) {
  const cur = useStore(player, (s) => ({ id: s.current?.videoId, playing: s.playing }));
  const active = cur.id === track.videoId;
  return (
    <div
      className={'mini-track' + (active ? ' active' : '')}
      onDoubleClick={() => playContext(list, list.indexOf(track), context)}
      onClickCapture={tap(() => (active ? togglePlay() : playContext(list, list.indexOf(track), context)))}
      onContextMenu={(e) => openMenu(e, trackMenu(track))}
    >
      <div className="mini-track-art" onClick={() => (active ? togglePlay() : playContext(list, list.indexOf(track), context))}>
        <Thumb src={track.thumb} size={48} />
        <span className="overlay">{active && cur.playing ? <Icon.Pause size={18} /> : <Icon.Play size={18} />}</span>
      </div>
      <div className="mini-track-text">
        <div className="t">{track.title}</div>
        <div className="s">
          {track.explicit && <Icon.Explicit />}
          <ArtistLinks artists={track.artists} />
        </div>
      </div>
      <button className="icon-btn hover-show" title="More options" onClick={(e) => openMenu(e, trackMenu(track))}>
        <Icon.More />
      </button>
    </div>
  );
}

function MiniItem({ item }) {
  return (
    <div className="mini-track" onClick={() => openItem(item)} onContextMenu={(e) => openMenu(e, itemMenu(item))}>
      <Thumb src={item.thumb} size={48} round={item.kind === 'artist'} />
      <div className="mini-track-text">
        <div className="t">{item.title}</div>
        <div className="s">{item.subtitle}</div>
      </div>
    </div>
  );
}

function Equalizer() {
  return (
    <span className="eq">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}

/** Spotify-style track table. */
export function TrackList({ tracks, context, showAlbum = true, showArtwork = true, numbered = true, onRemove, compact = false, startIndex = 0, all = null }) {
  const cur = useStore(player, (s) => ({ id: s.current?.videoId, playing: s.playing, ctx: s.context?.id }));
  const liked = useStore(library, (s) => s.version);
  const [sel, setSel] = useState(-1);
  const likedSet = library.get().liked;
  void liked;
  const playAt = (i) => playContext(all || tracks, i, context); // (all: the list goes on past the rows shown)
  return (
    <div className={'tracklist' + (showAlbum ? '' : ' no-album') + (compact ? ' compact' : '')}>
      {!compact && (
        <div className="tl-head">
          <span className="c-num">#</span>
          <span>Title</span>
          {showAlbum && <span className="c-album">Album</span>}
          <span className="c-dur">
            <Icon.Clock />
          </span>
        </div>
      )}
      {tracks.map((t, i) => {
        const active = cur.id === t.videoId;
        const isLiked = likedSet.has(t.videoId) || t.likeStatus === 'LIKE';
        return (
          <div
            key={(t.setVideoId || t.videoId) + i}
            className={'tl-row' + (active ? ' active' : '') + (sel === i ? ' selected' : '') + (t.available === false ? ' unavailable' : '')}
            onClick={() => setSel(i)}
            onClickCapture={tap(() => (active ? togglePlay() : playAt(i)))}
            onDoubleClick={() => playAt(i)}
            onContextMenu={(e) => {
              setSel(i);
              openMenu(e, trackMenu(t, { removeFrom: onRemove ? () => onRemove(t) : null }));
            }}
          >
            <span className="c-num">
              <span className="num">{active && cur.playing ? <Equalizer /> : numbered ? (t.trackNo || startIndex + i + 1) : ''}</span>
              <button className="row-play" aria-label={active ? 'Play / pause' : 'Play'} onClick={(e) => (e.stopPropagation(), active ? togglePlay() : playAt(i))}>
                {active && cur.playing ? <Icon.Pause size={14} /> : <Icon.Play size={14} />}
              </button>
            </span>
            <span className="c-title">
              {showArtwork && <Thumb src={t.thumb} size={40} />}
              <span className="c-title-text">
                <span className="t">
                  {t.smart && <Icon.Sparkle size={12} className="smart-mark" />}
                  {t.title}
                </span>
                <span className="s">
                  {t.explicit && <Icon.Explicit />}
                  <ArtistLinks artists={t.artists} />
                  {!showAlbum && t.meta?.length ? <span className="meta"> • {t.meta[0]}</span> : null}
                </span>
              </span>
            </span>
            {showAlbum && (
              <span className="c-album">
                {t.album ? (
                  <a onClick={(e) => (e.stopPropagation(), t.album.id && go({ name: 'album', id: t.album.id }))}>{t.album.name}</a>
                ) : (
                  ''
                )}
              </span>
            )}
            <span className="c-dur">
              {!t.local && <button className={'icon-btn heart' + (isLiked ? ' on' : '')} onClick={(e) => (e.stopPropagation(), toggleLike(t))} title={isLiked ? 'Remove from Liked Music' : 'Save to Liked Music'}>
                {isLiked ? <Icon.HeartFill /> : <Icon.Heart />}
              </button>}
              <span className="d">{t.duration || (t.durationSec ? secToDuration(t.durationSec) : '')}</span>
              <button className="icon-btn more" title="More options" onClick={(e) => (e.stopPropagation(), openMenu(e, trackMenu(t, { removeFrom: onRemove ? () => onRemove(t) : null })))}>
                <Icon.More />
              </button>
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function Loading({ label = 'Loading', skeleton = false }) {
  if (skeleton)
    return (
      <div className="skeleton-page">
        <div className="sk sk-title" />
        <div className="sk-row">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="sk-card">
              <div className="sk sk-art" />
              <div className="sk sk-line" />
              <div className="sk sk-line short" />
            </div>
          ))}
        </div>
      </div>
    );
  return (
    <div className="loading">
      <span className="spinner" /> {label}…
    </div>
  );
}

export function ErrorBox({ error, retry }) {
  if (/HTTP 401/.test(String(error?.message || error)))
    return (
      <div className="error-box">
        <h3>YouTube Music signed you out</h3>
        <p>Sign in again to get your library back. Your queue and settings stay.</p>
        <button className="pill-btn" onClick={() => api.bridge.login()}>
          Sign in again
        </button>{' '}
        {retry && (
          <button className="pill-btn ghost" onClick={retry}>
            Try again
          </button>
        )}
      </div>
    );
  return (
    <div className="error-box">
      <h3>Something went wrong</h3>
      <p>{String(error?.message || error)}</p>
      {retry && (
        <button className="pill-btn" onClick={retry}>
          Try again
        </button>
      )}
    </div>
  );
}

/** Run an async loader when deps change. */
export function useAsync(fn, deps) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const n = useRef(0);
  const run = () => {
    const id = ++n.current;
    setState((s) => ({ ...s, loading: true, error: null }));
    fn()
      .then((data) => id === n.current && setState({ loading: false, data, error: null }))
      .catch((error) => id === n.current && setState({ loading: false, data: null, error }));
  };
  useEffect(run, deps);
  return { ...state, retry: run, setData: (d) => setState((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) };
}
