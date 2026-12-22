// Parsers for YouTube Music InnerTube responses (WEB_REMIX client).
// YouTube changes these shapes often, so every parser is defensive:
// it looks for renderers by name anywhere in the tree instead of trusting one fixed path.

// ---------- generic helpers ----------

export function txt(o) {
  if (!o) return '';
  if (typeof o === 'string') return o;
  if (o.simpleText) return o.simpleText;
  if (Array.isArray(o.runs)) return o.runs.map((r) => r.text).join('');
  return '';
}

/** Find every object stored under `key`, anywhere below `obj`. */
export function findAll(obj, key, out = [], depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 60) return out;
  if (Array.isArray(obj)) {
    for (const v of obj) findAll(v, key, out, depth + 1);
    return out;
  }
  for (const k in obj) {
    if (k === key) out.push(obj[k]);
    else findAll(obj[k], key, out, depth + 1);
  }
  return out;
}

export function findFirst(obj, key) {
  if (!obj || typeof obj !== 'object') return undefined;
  const stack = [obj];
  while (stack.length) {
    const cur = stack.shift();
    if (!cur || typeof cur !== 'object') continue;
    if (Array.isArray(cur)) {
      stack.push(...cur);
      continue;
    }
    if (key in cur) return cur[key];
    for (const k in cur) if (cur[k] && typeof cur[k] === 'object') stack.push(cur[k]);
  }
  return undefined;
}

function pick(o, path) {
  let cur = o;
  for (const p of path) {
    if (cur == null) return undefined;
    cur = cur[p];
  }
  return cur;
}

export function bestThumb(o) {
  if (!o) return null;
  const lists = [
    pick(o, ['musicThumbnailRenderer', 'thumbnail', 'thumbnails']),
    pick(o, ['croppedSquareThumbnailRenderer', 'thumbnail', 'thumbnails']),
    pick(o, ['thumbnail', 'musicThumbnailRenderer', 'thumbnail', 'thumbnails']),
    pick(o, ['thumbnail', 'croppedSquareThumbnailRenderer', 'thumbnail', 'thumbnails']),
    pick(o, ['thumbnailRenderer', 'musicThumbnailRenderer', 'thumbnail', 'thumbnails']),
    pick(o, ['thumbnailRenderer', 'croppedSquareThumbnailRenderer', 'thumbnail', 'thumbnails']),
    pick(o, ['thumbnail', 'thumbnails']),
    pick(o, ['thumbnails']),
  ];
  for (const l of lists) {
    if (Array.isArray(l) && l.length) {
      const best = l.reduce((a, b) => ((b.width || 0) > (a.width || 0) ? b : a), l[0]);
      return fixUrl(best.url);
    }
  }
  return null;
}

function fixUrl(u) {
  if (!u) return null;
  if (u.startsWith('//')) return 'https:' + u;
  return u;
}

/** Ask Google's image server for a bigger square version when it can give one. */
export function sizedThumb(url, size = 544) {
  if (!url) return null;
  if (/googleusercontent\.com|ggpht\.com/.test(url)) {
    if (/=w\d+-h\d+/.test(url)) return url.replace(/=w\d+-h\d+[^&?]*/, `=w${size}-h${size}-l90-rj`);
    if (/=s\d+/.test(url)) return url.replace(/=s\d+[^&?]*/, `=s${size}`);
    return url;
  }
  return url;
}

export function pageType(nav) {
  return pick(nav, [
    'browseEndpoint',
    'browseEndpointContextSupportedConfigs',
    'browseEndpointContextMusicConfig',
    'pageType',
  ]);
}

function videoTypeOf(watch) {
  return pick(watch, ['watchEndpointMusicSupportedConfigs', 'watchEndpointMusicConfig', 'musicVideoType']) || null;
}

const SEP = /^\s*(•|·|,|&|and|\/)\s*$/;
const DURATION = /^(\d+:)?\d{1,2}:\d{2}$/;
const YEAR = /^\d{4}$/;
const META = /(views|plays|subscribers|monthly|audience|listeners|songs|tracks|episodes|minutes|hours|hour|minute|saves|likes)/i;
const TYPE_LABELS = new Set([
  'song', 'video', 'album', 'single', 'ep', 'playlist', 'artist', 'episode', 'podcast',
  'profile', 'station', 'mix', 'channel', 'audiobook', 'auto playlist', 'chart',
]);

export function durationToSec(d) {
  if (!d) return 0;
  return d.split(':').reduce((acc, p) => acc * 60 + (parseInt(p, 10) || 0), 0);
}

export function secToDuration(s) {
  s = Math.max(0, Math.round(s || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

/** Split a list of runs into " • " separated segments. */
function segments(runs) {
  const segs = [[]];
  for (const r of runs || []) {
    if (/^\s*[•·]\s*$/.test(r.text)) segs.push([]);
    else segs[segs.length - 1].push(r);
  }
  return segs.filter((s) => s.length);
}

/** Pull artists / album / duration / year / meta out of subtitle-style runs. */
export function parseRuns(runs) {
  const out = { artists: [], album: null, duration: null, year: null, meta: [], label: null };
  const segs = segments(runs);
  segs.forEach((seg, i) => {
    const linked = seg.filter((r) => r.navigationEndpoint?.browseEndpoint);
    const plain = seg.map((r) => r.text).join('').trim();
    if (linked.length) {
      for (const r of seg) {
        const be = r.navigationEndpoint?.browseEndpoint;
        if (!be) continue;
        const pt = pageType(r.navigationEndpoint);
        const id = be.browseId;
        if (pt === 'MUSIC_PAGE_TYPE_ALBUM' || pt === 'MUSIC_PAGE_TYPE_AUDIOBOOK' || id?.startsWith('MPRE')) {
          out.album = { name: r.text, id };
        } else if (pt === 'MUSIC_PAGE_TYPE_PLAYLIST') {
          out.meta.push(r.text);
        } else {
          out.artists.push({ name: r.text, id });
        }
      }
      return;
    }
    if (DURATION.test(plain)) out.duration = plain;
    else if (YEAR.test(plain)) out.year = plain;
    else if (i === 0 && segs.length > 1 && TYPE_LABELS.has(plain.toLowerCase())) out.label = plain;
    else if (META.test(plain) || /^\d[\d.,]*\s*[KMB]?\b/.test(plain)) out.meta.push(plain);
    else if (i === 0 && segs.length > 1 && !out.label && plain.split(/\s+/).length <= 2 && !/[,&]/.test(plain) && segs.slice(1).some((s) => s.some((r) => r.navigationEndpoint))) out.label = plain; // localized type label
    else {
      // unlinked artist names, e.g. "Various Artists" or "A, B & C"
      const names = seg.filter((r) => !SEP.test(r.text)).map((r) => r.text.trim()).filter(Boolean);
      for (const n of names) out.artists.push({ name: n, id: null });
    }
  });
  return out;
}

export function normalizeId(id) {
  if (id && id.startsWith('MPLAUC')) return id.slice(4);
  return id;
}

function kindFromPageType(pt, browseId = '') {
  switch (pt) {
    case 'MUSIC_PAGE_TYPE_ALBUM':
    case 'MUSIC_PAGE_TYPE_AUDIOBOOK':
      return 'album';
    case 'MUSIC_PAGE_TYPE_PLAYLIST':
      return 'playlist';
    case 'MUSIC_PAGE_TYPE_ARTIST':
    case 'MUSIC_PAGE_TYPE_LIBRARY_ARTIST':
      return 'artist';
    case 'MUSIC_PAGE_TYPE_USER_CHANNEL':
      return 'profile';
    case 'MUSIC_PAGE_TYPE_PODCAST_SHOW_DETAIL_PAGE':
      return 'podcast';
    case 'MUSIC_PAGE_TYPE_NON_MUSIC_AUDIO_TRACK_PAGE':
      return 'episode';
    default:
      if (browseId.startsWith('MPRE')) return 'album';
      if (browseId.startsWith('VL') || browseId.startsWith('PL')) return 'playlist';
      if (browseId.startsWith('UC') || browseId.startsWith('MPLAUC')) return 'artist';
      if (browseId.startsWith('MPSP')) return 'podcast';
      return 'page';
  }
}

function explicitOf(o) {
  return findAll(o?.badges || o?.subtitleBadges || [], 'musicInlineBadgeRenderer').some(
    (b) => b?.icon?.iconType === 'MUSIC_EXPLICIT_BADGE',
  );
}

function likeStatusFromMenu(item) {
  // toggle menu item: defaultServiceEndpoint.likeEndpoint.status is the action ("LIKE" => currently not liked)
  for (const t of findAll(item?.menu, 'toggleMenuServiceItemRenderer')) {
    const le = t?.defaultServiceEndpoint?.likeEndpoint;
    if (le?.status) return le.status === 'LIKE' ? 'INDIFFERENT' : 'LIKE';
  }
  const lb = findFirst(item?.menu, 'likeButtonRenderer');
  return lb?.likeStatus || null;
}

function isSongType(vt) {
  return !vt || vt === 'MUSIC_VIDEO_TYPE_ATV' || vt === 'MUSIC_VIDEO_TYPE_PRIVATELY_OWNED_TRACK';
}

// ---------- items ----------

/** musicResponsiveListItemRenderer -> track or card */
export function parseListItem(it) {
  if (!it) return null;
  const cols = (it.flexColumns || []).map((c) => c.musicResponsiveListItemFlexColumnRenderer?.text?.runs || []);
  const titleRuns = cols[0] || [];
  const title = titleRuns.map((r) => r.text).join('');
  const restRuns = [];
  cols.slice(1).forEach((runs, i) => {
    if (!runs.length) return;
    if (restRuns.length) restRuns.push({ text: ' • ' });
    restRuns.push(...runs);
  });
  const parsed = parseRuns(restRuns);
  const thumb = bestThumb(it.thumbnail);
  const nav = it.navigationEndpoint;
  const be = nav?.browseEndpoint;
  const play = pick(it, ['overlay', 'musicItemThumbnailOverlayRenderer', 'content', 'musicPlayButtonRenderer', 'playNavigationEndpoint']);
  const titleWatch = titleRuns[0]?.navigationEndpoint?.watchEndpoint;
  const videoId = it.playlistItemData?.videoId || play?.watchEndpoint?.videoId || titleWatch?.videoId || null;

  if (be && !videoId) {
    const kind = kindFromPageType(pageType(nav), be.browseId);
    return {
      kind,
      id: normalizeId(be.browseId),
      params: be.params || null,
      title,
      subtitle: restRuns.map((r) => r.text).join(''),
      label: parsed.label,
      artists: parsed.artists,
      year: parsed.year,
      thumb,
      playlistId: play?.watchPlaylistEndpoint?.playlistId || play?.watchEndpoint?.playlistId || null,
      explicit: explicitOf(it),
    };
  }
  if (!videoId) {
    if (be) return { kind: kindFromPageType(pageType(nav), be.browseId), id: be.browseId, title, subtitle: restRuns.map((r) => r.text).join(''), thumb };
    return null;
  }

  let duration = parsed.duration;
  const fixed = it.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text;
  if (fixed && DURATION.test(txt(fixed).trim())) duration = txt(fixed).trim();
  const videoType = videoTypeOf(play?.watchEndpoint) || videoTypeOf(titleWatch) || null;
  let setVideoId = it.playlistItemData?.playlistSetVideoId || null;
  if (!setVideoId) {
    for (const s of findAll(it.menu, 'playlistEditEndpoint')) {
      const a = s?.actions?.[0];
      if (a?.setVideoId) {
        setVideoId = a.setVideoId;
        break;
      }
    }
  }
  const label = parsed.label;
  const isEpisode = videoType === 'MUSIC_VIDEO_TYPE_PODCAST_EPISODE';
  return {
    kind: isEpisode ? 'episode' : isSongType(videoType) && !/^video$/i.test(label || '') ? 'track' : 'video',
    videoId,
    title,
    artists: parsed.artists,
    album: parsed.album,
    duration,
    durationSec: durationToSec(duration),
    thumb,
    videoType,
    explicit: explicitOf(it),
    available: it.musicItemRendererDisplayPolicy !== 'MUSIC_ITEM_RENDERER_DISPLAY_POLICY_GREY_OUT',
    setVideoId,
    likeStatus: likeStatusFromMenu(it),
    meta: parsed.meta,
    label,
  };
}

/** musicTwoRowItemRenderer -> card */
export function parseTwoRow(it) {
  if (!it) return null;
  const title = txt(it.title);
  const subRuns = it.subtitle?.runs || [];
  const parsed = parseRuns(subRuns);
  const thumb = bestThumb(it.thumbnailRenderer);
  const nav = it.navigationEndpoint || it.title?.runs?.[0]?.navigationEndpoint || {};
  const play = pick(it, ['thumbnailOverlay', 'musicItemThumbnailOverlayRenderer', 'content', 'musicPlayButtonRenderer', 'playNavigationEndpoint']);
  const wide = /16_9/.test(it.aspectRatio || '');
  const base = {
    title,
    subtitle: subRuns.map((r) => r.text).join(''),
    label: parsed.label,
    artists: parsed.artists,
    year: parsed.year,
    thumb,
    wide,
    explicit: explicitOf({ badges: it.subtitleBadges }),
  };
  if (nav.browseEndpoint) {
    const be = nav.browseEndpoint;
    return {
      ...base,
      kind: kindFromPageType(pageType(nav), be.browseId),
      id: be.browseId,
      params: be.params || null,
      playlistId: play?.watchPlaylistEndpoint?.playlistId || play?.watchEndpoint?.playlistId || null,
    };
  }
  if (nav.watchEndpoint) {
    const w = nav.watchEndpoint;
    const vt = videoTypeOf(w);
    return {
      ...base,
      kind: isSongType(vt) ? 'track' : 'video',
      videoId: w.videoId,
      playlistId: w.playlistId || null,
      videoType: vt,
      album: parsed.album,
      duration: parsed.duration,
      durationSec: durationToSec(parsed.duration),
    };
  }
  if (nav.watchPlaylistEndpoint) {
    return { ...base, kind: 'mix', playlistId: nav.watchPlaylistEndpoint.playlistId, params: nav.watchPlaylistEndpoint.params || null };
  }
  return null;
}

/** playlistPanelVideoRenderer (queue / radio item) -> track */
export function parsePanelItem(raw) {
  const it = raw?.playlistPanelVideoRenderer || raw?.playlistPanelVideoWrapperRenderer?.primaryRenderer?.playlistPanelVideoRenderer || raw;
  if (!it?.videoId) return null;
  const parsed = parseRuns(it.longBylineText?.runs || it.shortBylineText?.runs || []);
  const duration = txt(it.lengthText) || null;
  const vt = videoTypeOf(it.navigationEndpoint?.watchEndpoint);
  return {
    kind: isSongType(vt) ? 'track' : 'video',
    videoId: it.videoId,
    title: txt(it.title),
    artists: parsed.artists,
    album: parsed.album,
    year: parsed.year,
    duration,
    durationSec: durationToSec(duration),
    thumb: bestThumb(it),
    videoType: vt,
    explicit: explicitOf(it),
    likeStatus: likeStatusFromMenu(it),
    selected: !!it.selected,
    available: true,
  };
}

/** Any item renderer wrapper -> parsed item */
export function parseAny(wrapper) {
  if (!wrapper || typeof wrapper !== 'object') return null;
  if (wrapper.musicResponsiveListItemRenderer) return parseListItem(wrapper.musicResponsiveListItemRenderer);
  if (wrapper.musicTwoRowItemRenderer) return parseTwoRow(wrapper.musicTwoRowItemRenderer);
  if (wrapper.playlistPanelVideoRenderer || wrapper.playlistPanelVideoWrapperRenderer) return parsePanelItem(wrapper);
  if (wrapper.musicMultiRowListItemRenderer) {
    const m = wrapper.musicMultiRowListItemRenderer;
    const play = pick(m, ['onTap', 'watchEndpoint']) || findFirst(m.thumbnailOverlay, 'watchEndpoint');
    return {
      kind: 'episode',
      videoId: play?.videoId || null,
      title: txt(m.title),
      subtitle: txt(m.subtitle),
      artists: parseRuns(m.secondTitle?.runs).artists,
      thumb: bestThumb(m.thumbnail),
      duration: null,
      durationSec: 0,
    };
  }
  if (wrapper.musicNavigationButtonRenderer) return parseNavButton(wrapper.musicNavigationButtonRenderer);
  return null;
}

function parseNavButton(b) {
  const be = b.clickCommand?.browseEndpoint;
  const c = b.solid?.leftStripeColor;
  return {
    kind: 'category',
    title: txt(b.buttonText),
    id: be?.browseId,
    params: be?.params || null,
    color: typeof c === 'number' ? argbToCss(c) : null,
  };
}

function argbToCss(n) {
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgb(${r}, ${g}, ${b})`;
}

// ---------- shelves ----------

function shelfFrom(key, r) {
  if (!r) return null;
  if (key === 'musicCarouselShelfRenderer' || key === 'musicImmersiveCarouselShelfRenderer') {
    const h = r.header?.musicCarouselShelfBasicHeaderRenderer || r.header?.musicImmersiveCarouselShelfBasicHeaderRenderer || {};
    const more = h.moreContentButton?.buttonRenderer?.navigationEndpoint?.browseEndpoint;
    const titleNav = h.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint;
    const items = (r.contents || []).map(parseAny).filter(Boolean);
    return {
      title: txt(h.title),
      strapline: txt(h.strapline) || null,
      thumb: bestThumb(h.thumbnail) || null,
      items,
      layout: items.length && items.every((i) => i.kind === 'track' || i.kind === 'video') && r.contents?.[0]?.musicResponsiveListItemRenderer ? 'grid' : 'carousel',
      more: more || titleNav ? { id: (more || titleNav).browseId, params: (more || titleNav).params || null } : null,
    };
  }
  if (key === 'musicShelfRenderer' || key === 'musicPlaylistShelfRenderer') {
    const more = r.bottomEndpoint?.browseEndpoint || r.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint;
    return {
      title: txt(r.title),
      strapline: null,
      items: (r.contents || []).map(parseAny).filter(Boolean),
      layout: 'list',
      more: more ? { id: more.browseId, params: more.params || null } : null,
      moreSearch: r.bottomEndpoint?.searchEndpoint || null,
    };
  }
  if (key === 'gridRenderer') {
    return {
      title: txt(r.header?.gridHeaderRenderer?.title),
      strapline: null,
      items: (r.items || []).map(parseAny).filter(Boolean),
      layout: 'grid-cards',
      more: null,
    };
  }
  return null;
}

const SHELF_KEYS = ['musicCarouselShelfRenderer', 'musicImmersiveCarouselShelfRenderer', 'musicShelfRenderer', 'musicPlaylistShelfRenderer', 'gridRenderer'];

export function parseSections(contents) {
  const shelves = [];
  for (const sec of contents || []) {
    for (const key of SHELF_KEYS) {
      if (sec[key]) {
        const s = shelfFrom(key, sec[key]);
        if (s && s.items.length) shelves.push(s);
      }
    }
    if (sec.itemSectionRenderer) {
      for (const inner of sec.itemSectionRenderer.contents || []) {
        for (const key of SHELF_KEYS) {
          if (inner[key]) {
            const s = shelfFrom(key, inner[key]);
            if (s && s.items.length) shelves.push(s);
          }
        }
      }
    }
  }
  return shelves;
}

function sectionList(resp) {
  return (
    pick(resp, ['contents', 'singleColumnBrowseResultsRenderer', 'tabs', 0, 'tabRenderer', 'content', 'sectionListRenderer']) ||
    pick(resp, ['contents', 'twoColumnBrowseResultsRenderer', 'secondaryContents', 'sectionListRenderer']) ||
    pick(resp, ['contents', 'sectionListRenderer']) ||
    findFirst(resp?.contents, 'sectionListRenderer') ||
    null
  );
}

function nextCont(sl) {
  return sl?.continuations?.[0]?.nextContinuationData?.continuation || null;
}

// ---------- pages ----------

export function parseHome(resp) {
  const sl = sectionList(resp);
  const chips = (findFirst(sl?.header, 'chipCloudRenderer')?.chips || [])
    .map((c) => c.chipCloudChipRenderer)
    .filter(Boolean)
    .map((c) => ({ label: txt(c.text), params: c.navigationEndpoint?.browseEndpoint?.params || null, selected: !!c.isSelected }));
  return { shelves: parseSections(sl?.contents), continuation: nextCont(sl), chips };
}

export function parseHomeContinuation(resp) {
  const c = resp?.continuationContents?.sectionListContinuation;
  return { shelves: parseSections(c?.contents), continuation: nextCont(c) };
}

/** Playlist (VL...) or album (MPRE...) page. */
export function parseCollection(resp, browseId = '') {
  const header =
    findFirst(resp?.contents, 'musicResponsiveHeaderRenderer') ||
    findFirst(resp?.header, 'musicResponsiveHeaderRenderer') ||
    resp?.header?.musicDetailHeaderRenderer ||
    resp?.header?.musicImmersiveHeaderRenderer ||
    resp?.header?.musicVisualHeaderRenderer ||
    {};
  const owned = !!findFirst(resp?.contents, 'musicEditablePlaylistDetailHeaderRenderer') || !!resp?.header?.musicEditablePlaylistDetailHeaderRenderer;
  const isAlbum = browseId.startsWith('MPRE');

  const shelfWrap =
    pick(resp, ['contents', 'twoColumnBrowseResultsRenderer', 'secondaryContents', 'sectionListRenderer', 'contents']) ||
    sectionList(resp)?.contents ||
    [];
  let shelf = null;
  for (const s of shelfWrap) {
    shelf = s.musicPlaylistShelfRenderer || s.musicShelfRenderer || shelf;
    if (shelf) break;
  }
  if (!shelf) shelf = findFirst(resp?.contents, 'musicPlaylistShelfRenderer') || findFirst(resp?.contents, 'musicShelfRenderer') || {};

  const items = shelf.contents || [];
  const tracks = items.map((w) => (w.musicResponsiveListItemRenderer ? parseListItem(w.musicResponsiveListItemRenderer) : null)).filter((t) => t && t.videoId);
  const continuation =
    contToken(items) || shelf.continuations?.[0]?.nextContinuationData?.continuation || null;

  const subtitleRuns = header.subtitle?.runs || [];
  const subParsed = parseRuns(subtitleRuns);
  const strap = header.straplineTextOne?.runs || [];
  const strapParsed = parseRuns(strap);
  const face = header.facepile?.avatarStackViewModel?.text?.content || ''; // where YouTube now puts a public playlist's owner
  const thumb = bestThumb(header.thumbnail) || bestThumb(header);
  const title = txt(header.title);
  const second = txt(header.secondSubtitle);
  const description = txt(findFirst(header.description, 'description')) || txt(header.description) || '';

  const buttons = header.buttons || [];
  const playBtn = findFirst(buttons, 'musicPlayButtonRenderer');
  const pnav = playBtn?.playNavigationEndpoint || {};
  const playlistId =
    shelf.playlistId ||
    pnav.watchPlaylistEndpoint?.playlistId ||
    pnav.watchEndpoint?.playlistId ||
    (browseId.startsWith('VL') ? browseId.slice(2) : null);

  let likeStatus = null;
  const toggle = findFirst(buttons, 'toggleButtonRenderer');
  if (toggle?.defaultServiceEndpoint?.likeEndpoint) {
    likeStatus = toggle.isToggled ? 'LIKE' : 'INDIFFERENT';
  }
  const kind = isAlbum ? 'album' : 'playlist';
  const artists = strapParsed.artists.length ? strapParsed.artists : [];
  const albumRef = isAlbum ? { name: title, id: browseId } : null;
  if (isAlbum) {
    for (const t of tracks) {
      if (!t.thumb) t.thumb = thumb;
      if (!t.album) t.album = albumRef;
      if (!t.artists.length) t.artists = artists;
    }
  }
  // album track numbers
  if (isAlbum) tracks.forEach((t, i) => (t.trackNo = i + 1));

  // other sections (e.g. "Other versions", "More by artist")
  const others = parseSections(shelfWrap.filter((s) => !s.musicPlaylistShelfRenderer && !s.musicShelfRenderer));

  return {
    kind,
    id: browseId,
    playlistId,
    title,
    label: subParsed.label || (subtitleRuns[0]?.text ?? ''),
    year: subParsed.year,
    subtitle: subtitleRuns.map((r) => r.text).join(''),
    second,
    description,
    thumb,
    owner: artists[0] || (strap.length ? { name: txt({ runs: strap }), id: null } : face ? { name: face, id: null } : null),
    artists,
    ownerThumb: bestThumb(header.straplineThumbnail),
    owned,
    likeStatus,
    tracks,
    continuation,
    others,
  };
}

function contToken(items) {
  const last = items?.[items.length - 1];
  const c = last?.continuationItemRenderer;
  if (!c) return null;
  return (
    c.continuationEndpoint?.continuationCommand?.token ||
    findAll(c.continuationEndpoint, 'continuationCommand').find((x) => x?.token)?.token ||
    null
  );
}

export function parseTracksContinuation(resp) {
  const items =
    pick(resp, ['onResponseReceivedActions', 0, 'appendContinuationItemsAction', 'continuationItems']) ||
    pick(resp, ['continuationContents', 'musicPlaylistShelfContinuation', 'contents']) ||
    pick(resp, ['continuationContents', 'musicShelfContinuation', 'contents']) ||
    [];
  const tracks = items.map((w) => (w.musicResponsiveListItemRenderer ? parseListItem(w.musicResponsiveListItemRenderer) : null)).filter((t) => t && t.videoId);
  const continuation =
    contToken(items) ||
    pick(resp, ['continuationContents', 'musicPlaylistShelfContinuation', 'continuations', 0, 'nextContinuationData', 'continuation']) ||
    null;
  return { tracks, continuation };
}

export function parseArtist(resp, browseId = '') {
  const h = resp?.header?.musicImmersiveHeaderRenderer || resp?.header?.musicVisualHeaderRenderer || findFirst(resp?.header, 'musicResponsiveHeaderRenderer') || {};
  const sl = sectionList(resp);
  const contents = sl?.contents || [];
  const sub = h.subscriptionButton?.subscribeButtonRenderer || findFirst(h, 'subscribeButtonRenderer') || {};
  const desc = findFirst(contents, 'musicDescriptionShelfRenderer');
  const shelves = parseSections(contents);
  let topSongs = [];
  let topSongsMore = null;
  const songShelfIdx = shelves.findIndex((s) => s.layout === 'list' && s.items.some((i) => i.videoId));
  if (songShelfIdx >= 0) {
    topSongs = shelves[songShelfIdx].items.filter((i) => i.videoId);
    topSongsMore = shelves[songShelfIdx].more;
    shelves.splice(songShelfIdx, 1);
  }
  const playNav = h.playButton?.buttonRenderer?.navigationEndpoint;
  const radioNav = h.startRadioButton?.buttonRenderer?.navigationEndpoint;
  return {
    kind: 'artist',
    id: browseId,
    name: txt(h.title),
    thumb: bestThumb(h.thumbnail) || bestThumb(h.foregroundThumbnail),
    description: txt(desc?.description),
    subscribers: txt(sub.subscriberCountText) || txt(sub.longSubscriberCountText),
    monthly: txt(h.monthlyListenerCount),
    channelId: sub.channelId || browseId,
    subscribed: !!sub.subscribed,
    shufflePlaylistId: playNav?.watchEndpoint?.playlistId || playNav?.watchPlaylistEndpoint?.playlistId || null,
    radioPlaylistId: radioNav?.watchEndpoint?.playlistId || radioNav?.watchPlaylistEndpoint?.playlistId || null,
    topSongs,
    topSongsMore,
    shelves,
  };
}

/** The next songs / albums / ... of a filtered search. */
export function parseSearchMore(resp) {
  const c = resp?.continuationContents?.musicShelfContinuation || {};
  return { items: (c.contents || []).map(parseAny).filter(Boolean), continuation: c.continuations?.[0]?.nextContinuationData?.continuation || null };
}
export function parseSearch(resp) {
  const tab =
    pick(resp, ['contents', 'tabbedSearchResultsRenderer', 'tabs', 0, 'tabRenderer', 'content', 'sectionListRenderer']) ||
    pick(resp, ['contents', 'sectionListRenderer']) ||
    {};
  const chips = (findFirst(tab.header, 'chipCloudRenderer')?.chips || [])
    .map((c) => c.chipCloudChipRenderer)
    .filter(Boolean)
    .map((c) => ({ label: txt(c.text), params: c.navigationEndpoint?.searchEndpoint?.params || null, selected: !!c.isSelected }));
  let top = null;
  const items = [];
  const shelves = [];
  for (const sec of tab.contents || []) {
    if (sec.musicCardShelfRenderer) {
      const c = sec.musicCardShelfRenderer;
      const runs = c.subtitle?.runs || [];
      const parsed = parseRuns(runs);
      const tnav = c.title?.runs?.[0]?.navigationEndpoint || c.onTap || {};
      const onTap = c.onTap || {};
      const thumb = bestThumb(c.thumbnail);
      if (onTap.watchEndpoint || tnav.watchEndpoint) {
        const w = onTap.watchEndpoint || tnav.watchEndpoint;
        const vt = videoTypeOf(w);
        top = { kind: isSongType(vt) ? 'track' : 'video', videoId: w.videoId, title: txt(c.title), artists: parsed.artists, album: parsed.album, duration: parsed.duration, durationSec: durationToSec(parsed.duration), thumb, label: parsed.label, videoType: vt };
      } else if (tnav.browseEndpoint) {
        const be = tnav.browseEndpoint;
        const btn = findFirst(c.buttons, 'watchPlaylistEndpoint') || findFirst(c.buttons, 'watchEndpoint');
        top = { kind: kindFromPageType(pageType(tnav), be.browseId), id: be.browseId, title: txt(c.title), subtitle: runs.map((r) => r.text).join(''), label: parsed.label, artists: parsed.artists, thumb, playlistId: btn?.playlistId || null };
      }
      const extra = (c.contents || []).map(parseAny).filter(Boolean);
      if (top) top.extra = extra;
      continue;
    }
    if (sec.musicShelfRenderer) {
      const s = shelfFrom('musicShelfRenderer', sec.musicShelfRenderer);
      if (s?.items.length) shelves.push(s);
      continue;
    }
    if (sec.itemSectionRenderer) {
      for (const inner of sec.itemSectionRenderer.contents || []) {
        if (inner.musicShelfRenderer) {
          const s = shelfFrom('musicShelfRenderer', inner.musicShelfRenderer);
          if (s?.items.length) shelves.push(s);
        } else {
          const p = parseAny(inner);
          if (p) items.push(p);
        }
      }
    }
  }
  // flatten shelves into items too, so the UI can group by kind
  for (const s of shelves) items.push(...s.items);
  const lastShelf = findAll(tab.contents, 'musicShelfRenderer').pop();
  const continuation = lastShelf?.continuations?.[0]?.nextContinuationData?.continuation || null;
  return { chips, top, items, shelves, continuation };
}

export function parseSuggestions(resp) {
  const out = [];
  for (const r of findAll(resp, 'searchSuggestionRenderer')) out.push({ kind: 'query', text: txt(r.suggestion) });
  for (const w of findAll(resp, 'musicResponsiveListItemRenderer')) {
    const p = parseListItem(w);
    if (p) out.push(p);
  }
  return out;
}

/** /next response: queue/radio tracks + lyrics/related tab ids */
export function parseNext(resp) {
  const tabs = findFirst(resp?.contents, 'watchNextTabbedResultsRenderer')?.tabs || [];
  let lyricsId = null;
  let relatedId = null;
  for (const t of tabs) {
    const be = t.tabRenderer?.endpoint?.browseEndpoint;
    const pt = pageType({ browseEndpoint: be });
    if (pt === 'MUSIC_PAGE_TYPE_TRACK_LYRICS' || be?.browseId?.startsWith('MPLY')) lyricsId = be.browseId;
    if (pt === 'MUSIC_PAGE_TYPE_TRACK_RELATED' || be?.browseId?.startsWith('MPTR')) relatedId = be.browseId;
  }
  const panel = findFirst(resp?.contents, 'playlistPanelRenderer') || {};
  const tracks = (panel.contents || []).map(parsePanelItem).filter(Boolean);
  const continuation = findFirst(panel.continuations, 'continuation') || null;
  const overlayLike = findFirst(resp?.playerOverlays, 'likeButtonRenderer')?.likeStatus || null;
  const sel = tracks.find((t) => t.selected);
  return {
    tracks,
    title: txt(panel.title) || null,
    playlistId: panel.playlistId || null,
    continuation,
    lyricsId,
    relatedId,
    likeStatus: overlayLike || sel?.likeStatus || null,
  };
}

export function parseNextContinuation(resp) {
  const panel = findFirst(resp?.continuationContents, 'playlistPanelContinuation') || {};
  return {
    tracks: (panel.contents || []).map(parsePanelItem).filter(Boolean),
    continuation: findFirst(panel.continuations, 'continuation') || null,
  };
}

export function parseLyrics(resp) {
  const d = findFirst(resp?.contents, 'musicDescriptionShelfRenderer');
  if (!d) return null;
  return { text: txt(d.description), source: txt(d.footer) || null };
}

function libraryCards(root) {
  const out = [];
  const seen = new Set();
  for (const w of [...findAll(root, 'musicTwoRowItemRenderer').map((x) => ({ musicTwoRowItemRenderer: x })), ...findAll(root, 'musicResponsiveListItemRenderer').map((x) => ({ musicResponsiveListItemRenderer: x }))]) {
    const p = parseAny(w);
    if (!p || !p.id || seen.has(p.id)) continue;
    seen.add(p.id);
    out.push(p);
  }
  return out;
}
export function parseLibraryMore(resp) {
  const root = resp?.continuationContents || resp?.onResponseReceivedActions;
  return { items: libraryCards(root), continuation: findFirst(root, 'nextContinuationData')?.continuation || contToken(findFirst(root, 'continuationItems')) || null };
}
export function parseLibraryCards(resp) {
  const out = libraryCards(resp?.contents);
  const sl = sectionList(resp);
  const grid = findFirst(sl?.contents, 'gridRenderer');
  const continuation = grid?.continuations?.[0]?.nextContinuationData?.continuation || findFirst(sl?.contents, 'nextContinuationData')?.continuation || contToken(grid?.items) || contToken(findFirst(sl?.contents, 'musicShelfRenderer')?.contents) || null;
  return { items: out, continuation };
}

export function parseAccount(resp) {
  const h = findFirst(resp, 'activeAccountHeaderRenderer');
  if (!h) return null;
  return { name: txt(h.accountName), handle: txt(h.channelHandle) || txt(h.email) || null, photo: bestThumb(h.accountPhoto) };
}

export function parseMoods(resp) {
  const sl = sectionList(resp);
  const groups = [];
  for (const sec of sl?.contents || []) {
    const g = sec.gridRenderer;
    if (!g) continue;
    const items = (g.items || []).map(parseAny).filter((x) => x && x.kind === 'category');
    if (items.length) groups.push({ title: txt(g.header?.gridHeaderRenderer?.title), items });
  }
  return groups;
}

/** Generic browse page (category, "see all", charts...) */
export function parseBrowsePage(resp) {
  const sl = sectionList(resp);
  const title =
    txt(resp?.header?.musicHeaderRenderer?.title) ||
    txt(findFirst(resp?.header, 'title')) ||
    '';
  return { title, shelves: parseSections(sl?.contents), continuation: nextCont(sl) };
}
