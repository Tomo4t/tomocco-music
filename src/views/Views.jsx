import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import * as Icon from '../components/Icons.jsx';
import { Thumb, ArtistLinks, PlayButton, Card, Shelf, TrackList, Loading, ErrorBox, useAsync, itemMenu, trackMenu, useIsPlayingContext, GenreTile } from '../components/common.jsx';
import * as api from '../lib/api.js';
import { isPhone, DEVICE } from '../lib/phone.js';
import { useStore } from '../lib/store.js';
import { player, playContext, playItem, togglePlay, playPlaylistId, seek, toggleLike, addToQueue, playTrack } from '../lib/player.js';
import { secToDuration } from '../lib/parse.js';
import { bridge } from '../lib/api.js';
import { library, refreshLibrary } from '../lib/library.js';
import { go, openItem } from '../lib/nav.js';
import { openMenu, toast } from '../lib/ui.js';
import { dominantColor, fallbackColor } from '../lib/color.js';
import { getLyrics } from '../lib/lyrics.js';
import { buildTimeline, entryAt, getOffset, makeClock, nextChange, onOffsets, setOffset } from '../lib/lyricsync.js';
import { useAudioReactive } from '../lib/audiofx.js';
import { BeatPanel } from '../components/StageView.jsx';
import { useAutoSync, plainToLines } from '../lib/autosync.js';
import { local, addFolder, removeFolder, rescan } from '../lib/local.js';
import { useRetimed, useLearnedWords } from '../lib/autocal.js';
import { SungLine } from '../components/SungLine.jsx';
import { importer, parseSpotifyFile, newJob, runJob, applyJob, stopJob, clearJob, setItem } from '../lib/importer.js';

function useColor(url, seed) {
  const [c, setC] = useState(null);
  useEffect(() => {
    let live = true;
    dominantColor(url).then((x) => live && setC(x || fallbackColor(seed || url || '')));
    return () => {
      live = false;
    };
  }, [url, seed]);
  return c || '#2D2D30';
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

// ---------------- Home ----------------
export function HomeView() {
  const [reload, setReload] = useState(0);
  const [chip, setChip] = useState(null);
  useEffect(() => {
    const f = () => setReload((x) => x + 1);
    window.addEventListener('tm:reload', f);
    return () => window.removeEventListener('tm:reload', f);
  }, []);
  const { data, loading, error, retry, setData } = useAsync(async () => {
    // first page + two more right away, so there's plenty to browse
    let d = await api.getHomeFiltered(chip?.params);
    for (let k = 0; k < 2 && d.continuation; k++) {
      try {
        const more = await api.getHomeMore(d.continuation);
        d = { ...d, shelves: d.shelves.concat(more.shelves), continuation: more.continuation };
      } catch {
        break;
      }
    }
    return d;
  }, [reload, chip?.params]);
  const [chips, setChips] = useState([]);
  useEffect(() => {
    if (data?.chips?.length && !chip) setChips(data.chips);
  }, [data]);
  const lib = useStore(library, (s) => s.playlists);
  const lastTrack = useStore(player, (s) => s.current);
  const [moreBusy, setMoreBusy] = useState(false);
  const sentinel = useRef();
  const firstArt = data?.shelves?.[0]?.items?.[0]?.thumb;
  const color = useColor(firstArt, 'home');
  const history = useAsync(() => api.getHistory(), [reload]);
  const [seedId, setSeedId] = useState(null);
  useEffect(() => {
    if (lastTrack?.videoId && !seedId) setSeedId(lastTrack.videoId);
  }, [lastTrack?.videoId]);
  const related = useAsync(() => (seedId ? api.getRelated(seedId) : Promise.resolve(null)), [seedId]);

  useEffect(() => {
    if (!data?.continuation || !sentinel.current) return;
    const io = new IntersectionObserver(
      async (es) => {
        if (!es[0].isIntersecting || moreBusy) return;
        setMoreBusy(true);
        try {
          const more = await api.getHomeMore(data.continuation);
          setData((d) => ({ ...d, shelves: d.shelves.concat(more.shelves), continuation: more.continuation }));
        } catch {
          setData((d) => ({ ...d, continuation: null }));
        }
        setMoreBusy(false);
      },
      { rootMargin: '600px' },
    );
    io.observe(sentinel.current);
    return () => io.disconnect();
  }, [data?.continuation, moreBusy]);

  const quick = useMemo(() => {
    const fromLib = lib.slice(0, 4);
    const fromHome = (data?.shelves || []).flatMap((s) => s.items).filter((i) => i.kind === 'playlist' || i.kind === 'album' || i.kind === 'mix').slice(0, 8 - fromLib.length);
    return [...fromLib, ...fromHome].slice(0, 8);
  }, [lib, data]);

  const recent = useMemo(() => {
    const items = (history.data?.shelves || []).flatMap((s) => s.items);
    const seen = new Set();
    return items.filter((i) => i.videoId && !seen.has(i.videoId) && seen.add(i.videoId)).slice(0, 20);
  }, [history.data]);

  const relShelves = (related.data?.shelves || []).filter((s) => s.items.length).slice(0, 3);
  const shelves = data?.shelves || [];
  // weave "because you listened" + "jump back in" between YouTube Music's own shelves
  const woven = [];
  shelves.forEach((sh, i) => {
    woven.push(<Shelf key={'h' + i + sh.title} shelf={sh} />);
    if (i === 0 && recent.length) woven.push(<Shelf key="recent" shelf={{ title: 'Jump back in', strapline: 'Recently played', items: recent, layout: 'grid' }} />);
    if (i === 1 && relShelves[0] && lastTrack) woven.push(<Shelf key="rel0" shelf={{ ...relShelves[0], strapline: `Because you listened to ${lastTrack.title}` }} />);
    if (i === 3 && relShelves[1]) woven.push(<Shelf key="rel1" shelf={{ ...relShelves[1], strapline: lastTrack ? `More like ${lastTrack.artists?.[0]?.name || lastTrack.title}` : null }} />);
    if (i === 5 && relShelves[2]) woven.push(<Shelf key="rel2" shelf={relShelves[2]} />);
  });

  return (
    <div className="view home">
      <div className="view-bg" style={{ background: `linear-gradient(180deg, color-mix(in srgb, ${color} 55%, transparent) 0%, transparent 340px)` }} />
      {chips.length > 0 && (
        <div className="chips sticky home-chips">
          <button className={'chip' + (!chip ? ' on' : '')} onClick={() => setChip(null)}>
            All
          </button>
          {chips.map((c) => (
            <button key={c.label} className={'chip' + (chip?.label === c.label ? ' on' : '')} onClick={() => setChip(chip?.label === c.label ? null : c)}>
              {c.label}
            </button>
          ))}
        </div>
      )}
      <div className="view-inner">
        {!chip && <h1 className="greeting">{greeting()}</h1>}
        {!chip && quick.length > 0 && (
          <div className="quick-grid">
            {quick.map((q) => (
              <QuickTile key={q.id || q.playlistId} item={q} />
            ))}
          </div>
        )}
        {loading && <Loading skeleton />}
        {error && <ErrorBox error={error} retry={retry} />}
        <div className="fade-in" key={chip?.label || 'all'}>
          {!loading && woven}
        </div>
        <div ref={sentinel} style={{ height: 40 }}>
          {moreBusy && <Loading label="Loading more" />}
        </div>
      </div>
    </div>
  );
}

// ---------------- Explore ----------------
export function ExploreView() {
  const { data, loading, error, retry } = useAsync(() => api.getExplore(), []);
  return (
    <div className="view">
      <div className="view-bg" style={{ background: 'linear-gradient(180deg, color-mix(in srgb, var(--accent) 22%, transparent) 0%, transparent 300px)' }} />
      <div className="view-inner">
        <h1 className="page-title">Explore</h1>
        <div className="explore-top">
          {[
            { t: 'New releases', s: 'Fresh albums & singles', r: { name: 'browse', id: 'FEmusic_new_releases_albums', title: 'New releases' }, i: <Icon.Album size={22} /> },
            { t: 'Charts', s: 'What everyone’s playing', r: { name: 'browse', id: 'FEmusic_charts', title: 'Charts' }, i: <Icon.List size={22} /> },
            { t: 'Playlist from a vibe', s: 'A few words, and it’s made', r: { name: 'vibe' }, i: <Icon.Sparkle size={22} /> },
            { t: 'Moods & genres', s: 'Browse everything', r: { name: 'search' }, i: <Icon.Compass size={22} /> },
            { t: 'Import from Spotify', s: 'Bring your Liked Songs over', r: { name: 'import' }, i: <Icon.Import size={22} /> },
          ].map((x) => (
            <button key={x.t} className="explore-tile" onClick={() => go(x.r)}>
              <span className="et-icon">{x.i}</span>
              <span>
                <b>{x.t}</b>
                <br />
                <span className="muted small">{x.s}</span>
              </span>
            </button>
          ))}
        </div>
        {loading && <Loading skeleton />}
        {error && <ErrorBox error={error} retry={retry} />}
        <div className="fade-in">
          {data?.shelves.filter((s) => s.items.some((i) => i.kind !== 'category') || s.title).map((s, i) => (
            <Shelf key={i} shelf={s} />
          ))}
        </div>
      </div>
    </div>
  );
}

function QuickTile({ item }) {
  const ctx = useIsPlayingContext(item.id || item.playlistId);
  return (
    <div className="quick" onClick={() => openItem(item) || (item.kind === 'mix' && playItem(item))} onContextMenu={(e) => openMenu(e, itemMenu(item))}>
      {item.id === 'VLLM' ? (
        <div className="liked-art big">
          <Icon.HeartFill size={24} />
        </div>
      ) : (
        <Thumb src={item.thumb} size={64} radius={0} />
      )}
      <span className="quick-title">{item.id === 'VLLM' ? 'Liked Music' : item.title}</span>
      <PlayButton
        size={36}
        className={'quick-play' + (ctx.active ? ' show' : '')}
        playing={ctx.active && ctx.playing}
        onClick={(e) => {
          e.stopPropagation();
          ctx.active ? togglePlay() : playItem(item);
        }}
      />
    </div>
  );
}

// ---------------- Playlist / Album ----------------
/** The songs of a playlist that aren't loaded yet, page by page: the player asks for them when it gets there. */
function restOf(token) {
  if (!token) return null;
  return async () => {
    if (!token) return [];
    const r = await api.getCollectionMore(token);
    token = r.continuation;
    return r.tracks;
  };
}

export function CollectionView({ id, kind }) {
  const { data, loading, error, retry, setData } = useAsync(() => api.getCollection(id), [id]);
  const [loadingMore, setLoadingMore] = useState(false);
  const color = useColor(data?.thumb, id);
  const ctx = useIsPlayingContext(id);
  const [saved, setSaved] = useState(null);
  const [filter, setFilter] = useState('');
  const [filtering, setFiltering] = useState(false);

  useEffect(() => setSaved(null), [id]);
  // pull in the rest of the playlist in the background
  useEffect(() => {
    if (!data?.continuation || loadingMore) return;
    let live = true;
    setLoadingMore(true);
    api
      .getCollectionMore(data.continuation)
      .then((m) => live && setData((d) => ({ ...d, tracks: d.tracks.concat(m.tracks), continuation: d.tracks.length + m.tracks.length < 5000 ? m.continuation : null })))
      .catch(() => live && setData((d) => ({ ...d, continuation: null })))
      .finally(() => live && setLoadingMore(false));
    return () => {
      live = false;
    };
  }, [data?.continuation]);

  if (loading) return <div className="view"><Loading skeleton /></div>;
  if (error) return <div className="view"><ErrorBox error={error} retry={retry} /></div>;
  const c = data;
  const context = { type: id === 'VLLM' ? 'liked' : c.kind, id, title: c.title, playlistId: c.playlistId, owned: c.owned, route: { name: c.kind, id }, more: filter ? null : restOf(c.continuation) };
  const tracks = filter ? c.tracks.filter((t) => (t.title + ' ' + (t.artists || []).map((a) => a.name).join(' ') + ' ' + (t.album?.name || '')).toLowerCase().includes(filter.toLowerCase())) : c.tracks;
  const isSaved = saved ?? (c.likeStatus === 'LIKE' || library.get().playlists.some((p) => p.id === id) || library.get().others.some((o) => o.playlists.some((p) => p.id === id)) || library.get().albums.some((p) => p.id === id));
  const canSave = !c.owned && !id.startsWith('VLLM') && c.playlistId;
  const totalSec = c.tracks.reduce((a, t) => a + (t.durationSec || 0), 0);
  const titleSize = c.title.length > 40 ? 'sm' : c.title.length > 20 ? 'md' : 'lg';

  const removeFrom = c.owned
    ? async (t) => {
        try {
          await api.removeFromPlaylist(id, [t]);
          setData((d) => ({ ...d, tracks: d.tracks.filter((x) => x !== t) }));
          toast('Removed from playlist');
        } catch {
          toast("Couldn't remove it");
        }
      }
    : null;

  return (
    <div className="view collection">
      <div className="hero" style={{ '--hero': color }}>
        {id.startsWith('VLLM') ? (
          <div className="liked-art hero-art">
            <Icon.HeartFill size={80} />
          </div>
        ) : (
          <Thumb src={c.thumb} size={232} radius={6} big className="hero-art" />
        )}
        <div className="hero-text">
          <div className="hero-label">{c.label || (kind === 'album' ? 'Album' : 'Playlist')}</div>
          <h1 className={'hero-title ' + titleSize}>{c.title}</h1>
          {c.description && <div className="hero-desc">{c.description.split('\n')[0].slice(0, 200)}</div>}
          <div className="hero-meta">
            {c.ownerThumb && <Thumb src={c.ownerThumb} size={24} round />}
            {c.artists?.length ? <ArtistLinks artists={c.artists} className="strong" /> : c.owner ? <b>{c.owner.name}</b> : null}
            {c.year && <span> • {c.year}</span>}
            <span className="muted"> • {c.second || `${c.tracks.length} songs`}</span>
            {!c.second && totalSec > 0 && <span className="muted">, about {Math.round(totalSec / 60)} min</span>}
          </div>
        </div>
      </div>
      <div className="actionbar" style={{ '--hero': color }}>
        <PlayButton size={56} playing={ctx.active && ctx.playing} onClick={() => (ctx.active ? togglePlay() : playContext(c.tracks, 0, context, { shuffle: false }))} />
        <button className="icon-btn big" title="Shuffle play" onClick={() => playContext(c.tracks, 0, context, { shuffle: true, randomStart: true })}>
          <Icon.Shuffle size={28} />
        </button>
        {canSave && (
          <button
            className={'icon-btn big' + (isSaved ? ' accent' : '')}
            title={isSaved ? 'Remove from Your Library' : 'Save to Your Library'}
            onClick={async () => {
              const want = !isSaved;
              setSaved(want);
              try {
                await api.savePlaylist(c.playlistId, want);
                toast(want ? 'Saved to Your Library' : 'Removed from Your Library');
                refreshLibrary();
              } catch {
                setSaved(!want);
                toast("Couldn't update your library");
              }
            }}
          >
            {isSaved ? <Icon.CheckCircle size={30} /> : <Icon.PlusCircle size={30} />}
          </button>
        )}
        <button
          className="icon-btn big"
          title="More options"
          onClick={(e) =>
            openMenu(e, [
              { label: 'Add to queue', icon: <Icon.Queue />, onClick: () => addToQueue(c.tracks) },
              c.playlistId && { label: 'Start radio', icon: <Icon.Radio />, onClick: () => playPlaylistId('RDAMPL' + c.playlistId, c.title + ' Radio') },
              { sep: true },
              {
                label: 'Copy link',
                onClick: () => {
                  navigator.clipboard.writeText(c.playlistId ? `https://music.youtube.com/playlist?list=${c.playlistId}` : `https://music.youtube.com/browse/${id}`);
                  toast('Link copied');
                },
              },
            ])
          }
        >
          <Icon.More size={28} />
        </button>
        <div className="spacer" />
        {filtering ? (
          <div className="lib-find inline">
            <Icon.Search size={14} />
            <input autoFocus value={filter} placeholder={`Search in ${kind}`} onChange={(e) => setFilter(e.target.value)} onBlur={() => !filter && setFiltering(false)} />
          </div>
        ) : (
          <button className="icon-btn" onClick={() => setFiltering(true)} title="Search in this list">
            <Icon.Search size={18} />
          </button>
        )}
      </div>
      <div className="view-inner">
        <TrackList tracks={tracks} context={context} showAlbum={kind !== 'album'} showArtwork={kind !== 'album'} onRemove={removeFrom} />
        {loadingMore && <Loading label="Loading more songs" />}
        {!tracks.length && <div className="empty">{filter ? 'No matches' : 'No songs here yet.'}</div>}
        {kind === 'album' && c.description && <p className="album-desc">{c.description}</p>}
        {c.others?.map((s, i) => (
          <Shelf key={i} shelf={s} />
        ))}
      </div>
    </div>
  );
}

// ---------------- Artist ----------------
export function ArtistView({ id }) {
  const { data: a, loading, error, retry } = useAsync(() => api.getArtist(id), [id]);
  const [showAll, setShowAll] = useState(false);
  const [following, setFollowing] = useState(null);
  const ctx = useIsPlayingContext(id);
  const color = useColor(a?.thumb, id);
  useEffect(() => setFollowing(null), [id]);
  if (loading) return <div className="view"><Loading skeleton /></div>;
  if (error) return <div className="view"><ErrorBox error={error} retry={retry} /></div>;
  const context = { type: 'artist', id, title: a.name, route: { name: 'artist', id } };
  const isFollowing = following ?? a.subscribed;
  return (
    <div className="view artist">
      <div className="artist-hero" style={{ '--hero': color }}>
        {a.thumb && <img className="artist-banner" src={a.thumb} alt="" />}
        <div className="artist-hero-fade" />
        <div className="artist-hero-text">
          <div className="verified">
            <Icon.CheckCircle size={22} /> Artist
          </div>
          <h1 className={'hero-title ' + (a.name.length > 20 ? 'md' : 'lg')}>{a.name}</h1>
          <div className="hero-meta">{[a.monthly, a.subscribers && a.subscribers + ' subscribers'].filter(Boolean).join(' • ')}</div>
        </div>
      </div>
      <div className="actionbar" style={{ '--hero': color }}>
        <PlayButton size={56} playing={ctx.active && ctx.playing} onClick={() => (ctx.active ? togglePlay() : a.topSongs.length ? playContext(a.topSongs, 0, context, { shuffle: false }) : playItem({ kind: 'artist', id }))} />
        {a.shufflePlaylistId && (
          <button className="icon-btn big" title="Shuffle" onClick={() => playPlaylistId(a.shufflePlaylistId, a.name, { shuffle: false })}>
            <Icon.Shuffle size={28} />
          </button>
        )}
        <button
          className="pill-btn ghost"
          onClick={async () => {
            const want = !isFollowing;
            setFollowing(want);
            try {
              await api.subscribe(a.channelId, want);
            } catch {
              setFollowing(!want);
              toast("Couldn't update follow");
            }
          }}
        >
          {isFollowing ? 'Following' : 'Follow'}
        </button>
        {a.radioPlaylistId && (
          <button className="icon-btn big" title="Artist radio" onClick={() => playPlaylistId(a.radioPlaylistId, a.name + ' Radio', { shuffle: false })}>
            <Icon.Radio size={26} />
          </button>
        )}
      </div>
      <div className="view-inner">
        {a.topSongs.length > 0 && (
          <section className="shelf">
            <h2>Popular</h2>
            <TrackList tracks={showAll ? a.topSongs : a.topSongs.slice(0, 5)} context={context} showAlbum={false} compact />
            <div className="row-gap">
              {a.topSongs.length > 5 && (
                <button className="link-btn" onClick={() => setShowAll(!showAll)}>
                  {showAll ? 'Show less' : 'See more'}
                </button>
              )}
              {a.topSongsMore?.id && (
                <button className="link-btn" onClick={() => go({ name: 'playlist', id: a.topSongsMore.id })}>
                  All songs
                </button>
              )}
            </div>
          </section>
        )}
        {a.shelves.map((s, i) => (
          <Shelf key={i} shelf={s} />
        ))}
        {a.description && (
          <section className="shelf">
            <h2>About</h2>
            <div className="about" style={{ backgroundImage: a.thumb ? `linear-gradient(0deg, rgba(0,0,0,.85), rgba(0,0,0,.35)), url(${a.thumb})` : undefined }}>
              <div className="about-stat">{a.monthly}</div>
              <p>{a.description}</p>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

// ---------------- Search ----------------
export function SearchView({ q, filter }) {
  if (!q) return <BrowseAll />;
  return <SearchResults q={q} filter={filter} />;
}

function VibeLink({ q }) {
  return (
    <button className="vibe-link" onClick={() => go(q ? { name: 'vibe', q } : { name: 'vibe' })}>
      <span className="et-icon">
        <Icon.Sparkle size={20} />
      </span>
      <span className="vibe-link-text">
        <b>{q ? `Make a playlist from “${q}”` : 'Make a playlist from a vibe'}</b>
        <span className="muted small">{q ? 'Songs that go with these words, in one list' : 'Type a mood, a place or a few words, like “rainy night study”'}</span>
      </span>
      <Icon.Fwd size={16} />
    </button>
  );
}

function BrowseAll() {
  const { data, loading, error, retry } = useAsync(() => api.getMoods(), []);
  return (
    <div className="view">
      <div className="view-inner">
        <VibeLink />
        <h2 className="section-title">Browse all</h2>
        {loading && <Loading />}
        {error && <ErrorBox error={error} retry={retry} />}
        {data?.map((g, gi) => (
          <section key={gi} className="shelf">
            {g.title && <h3 className="muted-title">{g.title}</h3>}
            <div className="genre-grid">
              {g.items.map((c, i) => (
                <GenreTile key={i} item={{ ...c, color: c.color || fallbackColor(c.title) }} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

const KIND_TITLES = { track: 'Songs', artist: 'Artists', album: 'Albums', playlist: 'Playlists', video: 'Videos', podcast: 'Podcasts', episode: 'Episodes', profile: 'Profiles' };

let seenChips = { q: null, chips: [] }; // choosing a filter rebuilds the page: keep the filters of this search

function SearchResults({ q, filter }) {
  const { data, loading, error, retry, setData } = useAsync(() => api.search(q, filter?.params), [q, filter?.params]);
  if (data?.chips?.length && !filter) seenChips = { q, chips: data.chips };
  let chips = seenChips.q === q ? seenChips.chips : (data?.chips || []).filter((c) => c.label && c.params);
  if (filter && !chips.some((c) => c.label === filter.label)) chips = [filter, ...chips];
  // a filtered search goes on as you scroll
  const more = filter ? data?.continuation : null;
  const sentinel = useRef();
  useEffect(() => {
    if (!more || !sentinel.current) return;
    let live = true;
    let busy = false;
    const io = new IntersectionObserver(
      async (es) => {
        if (busy || !es.some((e) => e.isIntersecting)) return;
        busy = true;
        const m = await api.searchMore(more).catch(() => ({ items: [], continuation: null }));
        if (live) setData((d) => ({ ...d, items: d.items.concat(m.items), continuation: m.items.length ? m.continuation : null }));
      },
      { rootMargin: '600px' },
    );
    io.observe(sentinel.current);
    return () => ((live = false), io.disconnect());
  }, [more]);
  const groups = useMemo(() => {
    const g = {};
    for (const it of data?.items || []) (g[it.kind] = g[it.kind] || []).push(it);
    return g;
  }, [data]);
  const top = data?.top;
  const ctx = { type: 'search', id: 'search:' + q, title: `“${q}”` };
  const showChips = chips.filter((c) => c.label && !/episode|podcast|profile/i.test(c.label));
  return (
    <div className="view search">
      <div className="chips sticky">
        <button className={'chip' + (!filter ? ' on' : '')} onClick={() => go({ name: 'search', q })}>
          All
        </button>
        {showChips.map((c) => (
          <button key={c.label} className={'chip' + (filter?.label === c.label ? ' on' : '')} onClick={() => go({ name: 'search', q, filter: c })}>
            {c.label}
          </button>
        ))}
      </div>
      <div className="view-inner">
        {loading && <Loading label="Searching" />}
        {error && <ErrorBox error={error} retry={retry} />}
        {data && !filter && (
          <>
            <div className="search-top">
              {top && (
                <section className="top-result-wrap">
                  <h2>Top result</h2>
                  <TopResult item={top} />
                </section>
              )}
              {(groups.track?.length > 0 || top?.extra?.length > 0) && (
                <section className="top-songs">
                  <h2>Songs</h2>
                  <TrackList tracks={(groups.track || top.extra.filter((x) => x.videoId)).slice(0, 4)} context={ctx} showAlbum={false} compact numbered={false} />
                </section>
              )}
            </div>
            <VibeLink q={q} />
            {['artist', 'album', 'playlist', 'video', 'episode'].map((k) =>
              groups[k]?.length ? <Shelf key={k} shelf={{ title: KIND_TITLES[k], items: groups[k], layout: 'carousel' }} /> : null,
            )}
          </>
        )}
        {data && filter && (
          <>
            {data.items.some((i) => i.videoId) && <TrackList numbered={!isPhone} tracks={data.items.filter((i) => i.videoId)} context={{ ...ctx, id: ctx.id + filter.label }} showAlbum />}
            {data.items.some((i) => !i.videoId) && (
              <div className="card-grid">
                {data.items
                  .filter((i) => !i.videoId)
                  .map((it, i) => (
                    <Card key={i} item={it} />
                  ))}
              </div>
            )}
          </>
        )}
        {more && <div ref={sentinel} style={{ height: 1 }} />}
        {data && !data.items.length && !top && <div className="empty">No results for “{q}”.</div>}
      </div>
    </div>
  );
}

function TopResult({ item }) {
  const ctx = useIsPlayingContext(item.id);
  const cur = useStore(player, (s) => ({ id: s.current?.videoId, playing: s.playing }));
  const active = item.videoId ? cur.id === item.videoId : ctx.active;
  const playing = item.videoId ? active && cur.playing : ctx.active && ctx.playing;
  const round = item.kind === 'artist';
  return (
    <div className="top-result" onClick={() => (item.videoId ? playItem(item) : openItem(item))} onContextMenu={(e) => openMenu(e, item.videoId ? trackMenu(item) : itemMenu(item))}>
      <Thumb src={item.thumb} size={92} round={round} big />
      <div className="tr-title">{item.title}</div>
      <div className="tr-sub">
        <span className="tag">{item.label || KIND_TITLES[item.kind]?.replace(/s$/, '') || item.kind}</span>
        {item.artists?.length > 0 && <ArtistLinks artists={item.artists} />}
      </div>
      <PlayButton
        className="tr-play"
        playing={playing}
        onClick={(e) => {
          e.stopPropagation();
          active ? togglePlay() : playItem(item);
        }}
      />
    </div>
  );
}

// ---------------- Generic browse page (genres, "see all") ----------------
export function BrowseView({ id, params, title }) {
  const { data, loading, error, retry } = useAsync(() => api.getBrowse(id, params), [id, params]);
  const color = useColor(null, title || id);
  return (
    <div className="view">
      <div className="view-bg" style={{ background: `linear-gradient(180deg, ${color} 0%, transparent 280px)` }} />
      <div className="view-inner">
        <h1 className="page-title">{data?.title || title}</h1>
        {loading && <Loading />}
        {error && <ErrorBox error={error} retry={retry} />}
        {data?.shelves.map((s, i) => (
          <Shelf key={i} shelf={s} limitRow={data.shelves.length > 1 && s.layout !== 'grid-cards'} />
        ))}
      </div>
    </div>
  );
}

// ---------------- Lyrics ----------------
export function LyricsView() {
  const track = useStore(player, (s) => s.current);
  const status = useStore(player, (s) => s.status);
  const playing = useStore(player, (s) => s.playing);
  const color = useColor(track?.thumb, track?.title);
  const { data, loading } = useAsync(() => (track ? getLyrics(track) : Promise.resolve(null)), [track?.videoId]);
  const box = useRef();
  const [off, setOff] = useState(getOffset(track?.videoId));
  useEffect(() => {
    setOff(getOffset(track?.videoId));
    return onOffsets(() => setOff(getOffset(track?.videoId)));
  }, [track?.videoId]);
  const running = playing && status.state !== 3;
  const autoRef = useRef(0);
  // the same clock as the desktop lyrics: it knows your speakers' delay and the "Every song" setting
  const clock = useRef(null);
  clock.current ??= makeClock();
  const fed = useRef(null);
  if (fed.current !== status || clock.current.running !== running) {
    fed.current = status;
    clock.current.update({ time: status.time, at: running && status.state !== 1 ? Date.now() : status.at, playing: running });
  }
  const now = () => clock.current.now() + off + autoRef.current;
  useAudioReactive(box, 'app', true);
  const auto = useAutoSync(track?.videoId, data?.plain, !data?.synced && !!data?.plain);
  const retimed = useRetimed(track?.videoId, data?.synced || null, /timed/.test(data?.source || ''));
  const baseTl = useMemo(
    () => (data?.synced ? buildTimeline(retimed.lines || data.synced, status.duration || 0) : auto?.lines?.length ? buildTimeline(auto.lines, status.duration || 0, { open: true }) : []),
    [data, status.duration > 0, auto?.lines, retimed.lines]
  );
  const tl = useLearnedWords(track?.videoId, baseTl, off);
  const autoOff = 0; // re-timing lives in the lines (useRetimed)
  autoRef.current = autoOff;
  const [idx, setIdx] = useState(-1);
  const [epoch, setEpoch] = useState(0);
  useEffect(() => setEpoch((x) => x + 1), [autoOff]);
  useEffect(() => {
    if (!tl.length) return setIdx(-1);
    let timer;
    const tick = () => {
      const t = now();
      const i = entryAt(tl, t);
      setIdx(i);
      const at = running ? nextChange(tl, i) : null;
      if (at != null) timer = setTimeout(tick, Math.max(16, (at - t) * 1000 + 6));
    };
    tick();
    return () => clearTimeout(timer);
  }, [tl, running, status.time, status.at, off, autoOff]);
  const lastT = useRef(0);
  useEffect(() => {
    if (Math.abs((status.time || 0) - lastT.current) > 1.5) setEpoch((e) => e + 1);
    lastT.current = status.time || 0;
  }, [status.time]);
  const mountNow = useMemo(() => now(), [idx, epoch, off]); // eslint-disable-line react-hooks/exhaustive-deps

  const cur = tl[idx];
  useEffect(() => {
    const el = box.current?.querySelector('.ly-line.now, .ly-gap.now');
    if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [idx]);

  if (!track) return <div className="view lyrics empty-lyrics">Play a song to see its lyrics.</div>;
  return (
    <div className={'view lyrics' + (running ? '' : ' paused')} style={{ background: color }} ref={box}>
      {!loading && !tl.length && !data?.plain && <BeatPanel track={track} playing={playing} />}
      <div className="ly-inner">
        {loading && <Loading label="Finding lyrics" />}
        {!loading && tl.length > 0 && (
          <div className="ly-synced">
            {tl.map((e, i) => {
              if (e.kind === 'end') return null;
              if (e.kind === 'gap')
                return i === idx ? (
                  <div key={i + '-' + epoch} className="ly-gap now">
                    <LyDots start={e.t} end={e.end} mountNow={mountNow} />
                  </div>
                ) : null;
              const isNow = i === idx;
              return (
                <div dir="auto" key={i + (isNow ? '-' + epoch : '')} className={'ly-line' + (isNow ? ' now' : i < idx ? ' past' : '') + (e.chorus ? ' chorus' : '')} onClick={() => seek(Math.max(0, e.t - off - autoOff))}>
                  {isNow ? <SungLine entry={e} nowFn={now} chorus={!!e.chorus} /> : e.text}
                </div>
              );
            })}
            {auto && !data?.synced &&
              plainToLines(data.plain)
                .slice(auto.lines.length)
                .map((t, i) => (
                  <div dir="auto" key={'u' + i} className="ly-line future">
                    {t}
                  </div>
                ))}
          </div>
        )}
        {!loading && !tl.length && data?.plain && (
          <>
            {auto && <div className="ly-listening">Listening to the song to sync these lyrics…</div>}
            <div dir="auto" className="ly-plain">{data.plain}</div>
          </>
        )}
        {!loading && !tl.length && !data?.plain && (
          <div className="ly-none">
            <h2>{track.title}</h2>
            <p>No lyrics for this one, so here’s the beat.</p>
          </div>
        )}
        {data?.source && (
          <div className="ly-source">
            Lyrics provided by {data.source}
            {auto && !data?.synced && <span className="ly-auto">· synced by listening</span>}
            {retimed.fixed && <span className="ly-auto">· timing fixed by listening</span>}
            {tl.length > 0 && (
              <span className="ly-nudge">
                <button onClick={() => setOffset(track.videoId, off - 0.1)} title="Show lyrics later">−</button>
                <em>{off ? (off > 0 ? '+' : '') + off.toFixed(1) + 's' : 'Timing'}</em>
                <button onClick={() => setOffset(track.videoId, off + 0.1)} title="Show lyrics earlier">+</button>
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function LyDots({ start, end, mountNow }) {
  const dur = Math.max(0.6, end - start);
  const el = mountNow - start;
  const step = dur / 3;
  return (
    <div className="lyo-dots" style={{ '--out': (dur - 0.5 - el).toFixed(3) + 's' }}>
      {[0, 1, 2].map((k) => (
        <i key={k} style={{ '--dd': (k * step - el).toFixed(3) + 's', '--dl': step.toFixed(3) + 's' }} />
      ))}
    </div>
  );
}

// ---------------- Import from Spotify ----------------
/** Your own music files. Works with no internet. */
export function LocalView() {
  const s = useStore(local, (x) => x);
  const [q, setQ] = useState('');
  const [show, setShow] = useState(1500);
  const context = { type: 'local', id: 'local', title: `On this ${DEVICE}`, route: { name: 'local' } };
  const ctx = useIsPlayingContext('local');
  const tracks = q ? s.tracks.filter((t) => `${t.title} ${t.artists[0]?.name || ''} ${t.album?.name || ''}`.toLowerCase().includes(q.toLowerCase())) : s.tracks;
  return (
    <div className="view local">
      <div className="local-head">
        <h1>On this {DEVICE}</h1>
        <p className="muted">Music files you own (MP3, M4A, FLAC, WAV, OGG). They play without internet and are never uploaded.</p>
        <div className="local-folders">
          {!isPhone && s.folders.map((f) => (
            <span className="chip" key={f} title={f}>
              {f.split(/[\\/]/).filter(Boolean).pop()}
              <button title="Stop using this folder (your files stay where they are)" onClick={() => removeFolder(f)}>
                <Icon.Close size={12} />
              </button>
            </span>
          ))}
          {!(isPhone && s.folders.length) && <button className={'pill-btn small' + (s.folders.length ? ' ghost' : '')} onClick={addFolder}>
            {isPhone ? 'Find my music' : s.folders.length ? 'Add folder' : 'Choose a music folder'}
          </button>}
          {(s.folders.length > 0 || s.busy) && (
            <button className="pill-btn ghost small" disabled={!!s.busy} onClick={rescan}>
              {s.busy ? (s.busy.total ? `Reading ${s.busy.done} of ${s.busy.total}…` : 'Looking…') : 'Look for new files'}
            </button>
          )}
        </div>
      </div>
      {s.tracks.length > 0 && (
        <div className="actionbar">
          <PlayButton size={56} playing={ctx.active && ctx.playing} onClick={() => (ctx.active ? togglePlay() : playContext(tracks, 0, context, { shuffle: false }))} />
          <button className="icon-btn big" title="Shuffle play" onClick={() => playContext(tracks, 0, context, { shuffle: true, randomStart: true })}>
            <Icon.Shuffle size={28} />
          </button>
          <div className="spacer" />
          <div className="lib-find inline">
            <Icon.Search size={14} />
            <input value={q} placeholder="Search your files" onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
      )}
      <div className="view-inner">
        {tracks.length > 0 && <TrackList tracks={tracks.slice(0, show)} all={tracks} context={context} />}
        {tracks.length > show && (
          <button className="pill-btn ghost" onClick={() => setShow(show + 1500)}>
            Show more ({(tracks.length - show).toLocaleString()} left)
          </button>
        )}
        {!tracks.length && s.loaded && s.folders.length > 0 && !s.busy && <div className="empty">{q ? 'No matches' : isPhone ? 'No music files on this phone yet.' : 'No music files found in this folder.'}</div>}
      </div>
    </div>
  );
}

export function ImportView() {
  const st = useStore(importer, (s) => ({ job: s.job, running: s.running }));
  const [file, setFile] = useState(null);
  const [err, setErr] = useState(null);
  const [opts, setOpts] = useState({ like: true, playlist: true, playlistName: 'Liked from Spotify' });
  const [tab, setTab] = useState('all');
  const [drag, setDrag] = useState(false);
  const job = st.job;
  const [limit, setLimit] = useState(200);

  const readFile = async (f) => {
    setErr(null);
    try {
      const text = await f.text();
      const tracks = parseSpotifyFile(f.name, text);
      if (!tracks.length) throw new Error('No songs found in that file.');
      setFile({ name: f.name, tracks });
    } catch (e) {
      setErr(e.message || String(e));
    }
  };

  if (!job) {
    return (
      <div className="view">
        <div className="view-bg" style={{ background: 'linear-gradient(180deg, rgba(102,192,140,.18) 0%, transparent 300px)' }} />
        <div className="view-inner import">
          <h1 className="page-title">Import from Spotify</h1>
          <p className="muted lead">Bring your Spotify Liked Songs (or any playlist) into YouTube Music. Tomocco finds each song, then likes it and/or puts it in a playlist for you.</p>
          <div className="steps">
            <div className="step">
              <span className="step-n">1</span>
              <div>
                <b>Export your songs from Spotify</b>
                <p className="muted small">Open Exportify, log in with Spotify, and press <b>Export</b> next to “Liked Songs”. You'll get a .csv file. (Spotify's own “Download your data” JSON works too.)</p>
                <button className="pill-btn small" onClick={() => bridge.openExternal('https://exportify.app/')}>
                  Open Exportify
                </button>
              </div>
            </div>
            <div className="step">
              <span className="step-n">2</span>
              <div style={{ flex: 1 }}>
                <b>Drop the file here</b>
                <label
                  className={'dropzone' + (drag ? ' over' : '') + (file ? ' has' : '')}
                  onDragOver={(e) => (e.preventDefault(), setDrag(true))}
                  onDragLeave={() => setDrag(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDrag(false);
                    const f = e.dataTransfer.files?.[0];
                    if (f) readFile(f);
                  }}
                >
                  <input type="file" accept=".csv,.json,text/csv,application/json" onChange={(e) => e.target.files?.[0] && readFile(e.target.files[0])} hidden />
                  <Icon.Import size={26} />
                  {file ? (
                    <span>
                      <b>{file.name}</b> — {file.tracks.length} songs
                    </span>
                  ) : (
                    <span>Drop a .csv / .json, or click to choose</span>
                  )}
                </label>
                {err && <p className="error-text">{err}</p>}
              </div>
            </div>
            <div className="step">
              <span className="step-n">3</span>
              <div>
                <b>Where should they go?</b>
                <label className="check big">
                  <input type="checkbox" checked={opts.like} onChange={(e) => setOpts({ ...opts, like: e.target.checked })} /> Like them (they show up in <b>Liked Music</b>)
                </label>
                <label className="check big">
                  <input type="checkbox" checked={opts.playlist} onChange={(e) => setOpts({ ...opts, playlist: e.target.checked })} /> Also put them in a new playlist
                </label>
                {opts.playlist && <input className="field" value={opts.playlistName} onChange={(e) => setOpts({ ...opts, playlistName: e.target.value })} />}
              </div>
            </div>
          </div>
          <button
            className="pill-btn big"
            disabled={!file || (!opts.like && !opts.playlist)}
            onClick={() => {
              newJob(file.name, file.tracks, opts);
              runJob();
            }}
          >
            Find my songs on YouTube Music
          </button>
          <p className="muted small">Finding takes about a second per song and keeps going in the background, even if you leave this page or restart the app. Nothing gets liked until you review and confirm.</p>
        </div>
      </div>
    );
  }

  const counts = job.items.reduce((a, it) => ((a[it.status] = (a[it.status] || 0) + 1), a), {});
  const done = job.items.filter((i) => i.done).length;
  const total = job.items.length;
  const matchedProgress = (total - (counts.pending || 0)) / total;
  const toApply = counts.matched || 0;
  const more = job.items.filter((i) => i.status === 'matched' && !i.done).length; // approved after the import finished
  const rank = { review: 0, missing: 1, matched: 2, pending: 3, skipped: 4 };
  const list = job.items
    .map((it, i) => ({ it, i }))
    .sort((a, b) => (tab === 'all' ? (rank[a.it.status] ?? 5) - (rank[b.it.status] ?? 5) || a.i - b.i : a.i - b.i))
    .filter(({ it }) => (tab === 'review' ? it.status === 'review' : tab === 'missing' ? it.status === 'missing' : tab === 'matched' ? it.status === 'matched' : true));

  return (
    <div className="view">
      <div className="view-inner import">
        <h1 className="page-title">Import from Spotify</h1>
        <div className="import-status">
          <div className="import-bar">
            <div style={{ width: (job.phase === 'adding' || job.phase === 'done' ? done / Math.max(1, toApply) : matchedProgress) * 100 + '%' }} />
          </div>
          <div className="import-line">
            {job.phase === 'match' && (st.running ? `Finding songs… ${total - (counts.pending || 0)} / ${total} · about ${Math.max(1, Math.round(((counts.pending || 0) * 0.9) / 60))} min left` : `Paused at ${total - (counts.pending || 0)} / ${total}`)}
            {job.phase === 'ready' && `Found ${counts.matched || 0} of ${total}. ${counts.review || 0} to double-check, ${counts.missing || 0} not found.`}
            {job.phase === 'adding' && (st.running ? `Adding to YouTube Music… ${done} / ${toApply}` : `Paused at ${done} / ${toApply}`)}
            {job.phase === 'done' && `Done — ${done} songs added${job.options.like ? ' to Liked Music' : ''}${job.playlistId ? ` and “${job.options.playlistName}”` : ''}.`}
          </div>
          <div className="row-gap">
            {job.phase === 'match' && (st.running ? <button className="pill-btn ghost small" onClick={stopJob}>Pause</button> : <button className="pill-btn small" onClick={runJob}>Continue</button>)}
            {job.phase === 'ready' && (
              <button className="pill-btn" onClick={applyJob} disabled={!toApply}>
                Add {toApply} songs to YouTube Music
              </button>
            )}
            {job.phase === 'adding' && (st.running ? <button className="pill-btn ghost small" onClick={stopJob}>Pause</button> : <button className="pill-btn small" onClick={applyJob}>Continue</button>)}
            {job.phase === 'done' && more > 0 && (
              <button className="pill-btn" onClick={applyJob}>
                Add {more} more
              </button>
            )}
            {job.phase === 'done' && job.playlistId && (
              <button className="pill-btn small" onClick={() => go({ name: 'playlist', id: 'VL' + job.playlistId })}>
                Open playlist
              </button>
            )}
            <button className="pill-btn ghost small" onClick={() => confirm('Start over? This forgets this import (songs already liked stay liked).') && clearJob()}>
              Start over
            </button>
          </div>
        </div>
        <div className="chips">
          {[
            ['review', `Double-check (${counts.review || 0})`],
            ['missing', `Not found (${counts.missing || 0})`],
            ['matched', `Found (${counts.matched || 0})`],
            ['all', `All (${total})`],
          ].map(([k, l]) => (
            <button key={k} className={'chip' + (tab === k ? ' on' : '')} onClick={() => (setTab(k), setLimit(200))}>
              {l}
            </button>
          ))}
        </div>
        <div className="import-list">
          {list.slice(0, limit).map(({ it, i }) => (
            <ImportRow key={i} it={it} i={i} />
          ))}
          {list.length > limit && (
            <button className="pill-btn ghost" onClick={() => setLimit(limit + 200)}>
              Show more ({list.length - limit} left)
            </button>
          )}
          {!list.length && <div className="empty">Nothing here.</div>}
        </div>
      </div>
    </div>
  );
}

function confClass(sc) {
  return sc >= 0.78 ? 'hi' : sc >= 0.5 ? 'mid' : 'lo';
}

/** One Spotify song: what we found on YouTube Music, with preview + review. */
function ImportRow({ it, i }) {
  const [open, setOpen] = useState(it.status === 'missing' || it.status === 'review' ? false : false);
  const [q, setQ] = useState(`${it.src.title} ${it.src.artists[0] || ''}`.trim());
  const [results, setResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const cur = useStore(player, (x) => ({ id: x.current?.videoId, playing: x.playing }));
  const m = it.match;
  const choose = (c) => {
    setItem(i, { status: 'matched', match: c, score: c.score ?? it.score, picked: true });
    setOpen(false);
  };
  const preview = (c) => (cur.id === c.videoId ? togglePlay() : playTrack(c));
  const doSearch = async (e) => {
    e?.preventDefault();
    if (!q.trim()) return;
    setSearching(true);
    try {
      const first = await api.search(q.trim());
      const params = api.songsFilterParams(first);
      const r = params ? await api.search(q.trim(), params) : first;
      setResults(r.items.filter((x) => x.videoId).slice(0, 8));
    } catch {
      setResults([]);
    }
    setSearching(false);
  };
  const candidates = [...(it.alts || [])].filter((a) => !m || a.videoId !== m.videoId);
  const label = { matched: 'Found', review: 'Check', missing: 'Not found', pending: 'Searching', skipped: 'Skipped' }[it.status];

  const Cand = ({ c, primary }) => (
    <div className={'imp-cand' + (primary ? ' primary' : '')}>
      <button className="imp-art" onClick={() => preview(c)} title="Preview">
        <Thumb src={c.thumb} size={primary ? 44 : 38} />
        <span className="imp-art-play">{cur.id === c.videoId && cur.playing ? <Icon.Pause size={14} /> : <Icon.Play size={14} />}</span>
      </button>
      <div className="imp-cand-text">
        <div className="t">{c.title}</div>
        <div className="s">
          {(c.artists || []).map((a) => a.name).join(', ')}
          {c.album?.name ? ` • ${c.album.name}` : ''}
          {c.duration ? ` • ${c.duration}` : ''}
        </div>
      </div>
      {typeof c.score === 'number' && <span className={'conf ' + confClass(c.score)}>{Math.round(c.score * 100)}%</span>}
      {!primary && (
        <button className="pill-btn ghost small use-btn" onClick={() => choose(c)}>
          Use this
        </button>
      )}
    </div>
  );

  return (
    <div className={'imp-row ' + it.status + (open ? ' open' : '')}>
      <div className="imp-main" onClick={() => setOpen(!open)}>
        <span className={'imp-badge ' + it.status}>{it.done ? 'Added' : label}</span>
        <div className="imp-src">
          <div className="t">{it.src.title}</div>
          <div className="s">
            {it.src.artists.join(', ')}
            {it.src.durationSec ? ` • ${secToDuration(it.src.durationSec)}` : ''}
          </div>
        </div>
        <Icon.Fwd size={14} className="imp-arrow" />
        <div className="imp-match-col" onClick={(e) => e.stopPropagation()}>
          {m ? <Cand c={{ ...m, score: it.score }} primary /> : it.status === 'pending' ? <span className="muted small">searching…</span> : <span className="muted small">{candidates.length ? `${candidates.length} possible matches` : 'nothing close'}</span>}
        </div>
        <div className="imp-actions" onClick={(e) => e.stopPropagation()}>
          {it.done && <Icon.CheckCircle size={18} className="ok" />}
          {!it.done && it.status === 'review' && (
            <button className="pill-btn small" onClick={() => setItem(i, { status: 'matched' })} title="This is the right song">
              <Icon.Check size={13} /> Right
            </button>
          )}
          {!it.done && it.status !== 'pending' && (
            <button className={'pill-btn ghost small' + (open ? ' on' : '')} onClick={() => setOpen(!open)}>
              {it.status === 'missing' ? 'Find it' : 'Change'}
            </button>
          )}
          {!it.done && it.status !== 'skipped' && it.status !== 'pending' && (
            <button className="icon-btn" title="Skip this song" onClick={() => setItem(i, { status: 'skipped' })}>
              <Icon.Close size={14} />
            </button>
          )}
          {it.status === 'skipped' && (
            <button className="pill-btn ghost small" onClick={() => setItem(i, { status: m ? 'matched' : 'missing' })}>
              Undo
            </button>
          )}
        </div>
      </div>
      <div className="imp-drawer">
        <div className="imp-drawer-inner">
          {open && (
            <>
              {candidates.length > 0 && (
                <>
                  <div className="imp-drawer-title">{it.status === 'missing' ? 'Best guesses' : 'Other options'}</div>
                  {candidates.map((c) => (
                    <Cand key={c.videoId} c={c} />
                  ))}
                </>
              )}
              <form className="imp-search" onSubmit={doSearch}>
                <Icon.Search size={14} />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search YouTube Music…" />
                <button className="pill-btn ghost small" type="submit" disabled={searching}>
                  {searching ? 'Searching…' : 'Search'}
                </button>
              </form>
              {results && results.length === 0 && <div className="muted small">No songs found for that.</div>}
              {results?.map((c) => (
                <Cand key={'r' + c.videoId} c={c} />
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
