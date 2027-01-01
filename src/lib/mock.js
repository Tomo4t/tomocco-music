// Offline mock of the YouTube Music bridge. Only used when the UI runs in a plain browser
// (no Electron), e.g. for UI development. It builds InnerTube-shaped responses so the real
// parsers are exercised too.

const palette = ['#e13300', '#1e3264', '#8d67ab', '#148a08', '#e8115b', '#27856a', '#509bf5', '#ba5d07', '#477d95', '#af2896', '#503750', '#dc148c'];
function art(seed, round = false) {
  const a = palette[seed % palette.length];
  const b = palette[(seed * 7 + 3) % palette.length];
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='300' height='300'><defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='${a}'/><stop offset='1' stop-color='${b}'/></linearGradient></defs><rect width='300' height='300' fill='url(#g)'/><circle cx='${80 + (seed * 37) % 140}' cy='${90 + (seed * 53) % 120}' r='${40 + (seed % 5) * 12}' fill='rgba(255,255,255,0.18)'/>${round ? '' : `<rect x='30' y='220' width='${120 + (seed % 4) * 25}' height='14' rx='7' fill='rgba(0,0,0,0.25)'/>`}</svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}
const thumbs = (seed, round) => ({ musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: art(seed, round), width: 300, height: 300 }] } } });

const ARTISTS = ['Laufey', 'Cavetown', 'The Weeknd', 'Rio Romeo', 'Liana Flores', 'Dominic Fike', 'JAWNY', 'Mitski', 'Clairo', 'beabadoobee', 'Daniel Caesar', 'Men I Trust'];
const SONGS = ['From The Start', 'Lemon Boy', 'Blinding Lights', 'Nothing\u2019s New', 'rises the moon', 'Babydoll', 'Honeypie', 'My Love Mine All Mine', 'Sofia', 'Glue Song', 'Best Part', 'Show Me How', 'Bewitched', 'Sweet Tooth', 'Save Your Tears', 'Good God!', 'Dreams', 'Mountain', 'Pretty Boy', 'Coffee', 'Get You', 'Tailwhip', 'Juno', 'Talk'];
const ALBUMS = ['Bewitched', 'Sleepyhead', 'After Hours', 'Good God!', 'recently', 'Sunburn', 'Bloom', 'The Land Is Inhospitable', 'Immunity', 'Beatopia', 'Freudian', 'Untourable Album'];

const run = (text, nav) => (nav ? { text, navigationEndpoint: nav } : { text });
const artistNav = (i) => ({ browseEndpoint: { browseId: 'UCmockartist' + i, browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_ARTIST' } } } });
const albumNav = (i) => ({ browseEndpoint: { browseId: 'MPREb_mock' + i, browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_ALBUM' } } } });
const plNav = (i) => ({ browseEndpoint: { browseId: 'VLPLmock' + i, browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_PLAYLIST' } } } });
const dot = { text: ' \u2022 ' };

function song(i) {
  const a = i % ARTISTS.length;
  const al = i % ALBUMS.length;
  const vid = ('mv' + i).padEnd(11, 'x').slice(0, 11);
  const dur = `${2 + (i % 3)}:${String((i * 17) % 60).padStart(2, '0')}`;
  return {
    musicResponsiveListItemRenderer: {
      thumbnail: thumbs(al + 1),
      overlay: { musicItemThumbnailOverlayRenderer: { content: { musicPlayButtonRenderer: { playNavigationEndpoint: { watchEndpoint: { videoId: vid, watchEndpointMusicSupportedConfigs: { watchEndpointMusicConfig: { musicVideoType: 'MUSIC_VIDEO_TYPE_ATV' } } } } } } } },
      flexColumns: [
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [run(SONGS[i % SONGS.length], { watchEndpoint: { videoId: vid } })] } } },
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [run(ARTISTS[a], artistNav(a))] } } },
        { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [run(ALBUMS[al], albumNav(al))] } } },
      ],
      fixedColumns: [{ musicResponsiveListItemFixedColumnRenderer: { text: { runs: [{ text: dur }] } } }],
      playlistItemData: { videoId: vid },
    },
  };
}

function card(kind, i) {
  if (kind === 'album')
    return { musicTwoRowItemRenderer: { title: { runs: [{ text: ALBUMS[i % ALBUMS.length] }] }, subtitle: { runs: [{ text: 'Album' }, dot, run(ARTISTS[i % ARTISTS.length], artistNav(i))] }, thumbnailRenderer: thumbs(i + 1), navigationEndpoint: albumNav(i) } };
  if (kind === 'artist')
    return { musicTwoRowItemRenderer: { title: { runs: [{ text: ARTISTS[i % ARTISTS.length] }] }, subtitle: { runs: [{ text: '1.2M monthly audience' }] }, thumbnailRenderer: thumbs(i + 20, true), navigationEndpoint: artistNav(i) } };
  return { musicTwoRowItemRenderer: { title: { runs: [{ text: ['Chill Mix', 'Discover Mix', 'Late night', 'My Supermix', 'Coffee shop', 'Focus Flow', 'Throwback', 'Indie Bedroom'][i % 8] }] }, subtitle: { runs: [{ text: 'Playlist' }, dot, { text: 'YouTube Music' }] }, thumbnailRenderer: thumbs(i + 40), navigationEndpoint: plNav(i) } };
}

const carousel = (title, items) => ({ musicCarouselShelfRenderer: { header: { musicCarouselShelfBasicHeaderRenderer: { title: { runs: [{ text: title }] } } }, contents: items } });
const range = (n, f, o = 0) => Array.from({ length: n }, (_, i) => f(i + o));

function home() {
  return {
    contents: {
      singleColumnBrowseResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [
                    { musicCarouselShelfRenderer: { ...carousel('Quick picks', range(12, song)).musicCarouselShelfRenderer, numItemsPerColumn: '4' } },
                    carousel('Mixed for you', range(8, (i) => card('playlist', i))),
                    carousel('Albums for you', range(10, (i) => card('album', i))),
                    carousel('Recommended artists', range(10, (i) => card('artist', i))),
                    carousel('Forgotten favorites', range(8, (i) => card('playlist', i), 3)),
                  ],
                },
              },
            },
          },
        ],
      },
    },
  };
}

function collection(id) {
  const isAlbum = id.startsWith('MPRE');
  const n = isAlbum ? 12 : 40;
  const seed = parseInt(id.replace(/\D/g, '') || '3', 10);
  return {
    contents: {
      twoColumnBrowseResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [
                    {
                      musicResponsiveHeaderRenderer: {
                        title: { runs: [{ text: isAlbum ? ALBUMS[seed % ALBUMS.length] : id === 'VLLM' ? 'Liked Music' : 'Late night drives' }] },
                        subtitle: { runs: isAlbum ? [{ text: 'Album' }, dot, { text: '2024' }] : [{ text: 'Playlist' }, dot, { text: 'Private' }, dot, { text: '2025' }] },
                        straplineTextOne: { runs: [run(isAlbum ? ARTISTS[seed % ARTISTS.length] : 'Tomo', artistNav(seed))] },
                        secondSubtitle: { runs: [{ text: `${n} songs` }, dot, { text: '2 hours, 12 minutes' }] },
                        thumbnail: thumbs(seed + 1),
                        description: { musicDescriptionShelfRenderer: { description: { runs: [{ text: isAlbum ? '' : 'Songs for the road at 2am.' }] } } },
                        buttons: [{ musicPlayButtonRenderer: { playNavigationEndpoint: { watchPlaylistEndpoint: { playlistId: 'PLmock' + seed } } } }],
                      },
                    },
                  ],
                },
              },
            },
          },
        ],
        secondaryContents: { sectionListRenderer: { contents: [{ musicPlaylistShelfRenderer: { playlistId: 'PLmock' + seed, contents: range(n, song, seed) } }] } },
      },
    },
  };
}

function artist(id) {
  const i = parseInt(id.replace(/\D/g, '') || '2', 10);
  return {
    header: {
      musicImmersiveHeaderRenderer: {
        title: { runs: [{ text: ARTISTS[i % ARTISTS.length] }] },
        thumbnail: { musicThumbnailRenderer: { thumbnail: { thumbnails: [{ url: art(i + 5), width: 1440, height: 600 }] } } },
        monthlyListenerCount: { runs: [{ text: '23.4M monthly audience' }] },
        subscriptionButton: { subscribeButtonRenderer: { channelId: id, subscribed: false, subscriberCountText: { runs: [{ text: '4.1M' }] } } },
      },
    },
    contents: {
      singleColumnBrowseResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  contents: [
                    { musicShelfRenderer: { title: { runs: [{ text: 'Top songs' }] }, contents: range(5, song, i) } },
                    carousel('Albums', range(8, (k) => card('album', k), i)),
                    carousel('Singles & EPs', range(8, (k) => card('album', k), i + 4)),
                    carousel('Fans might also like', range(8, (k) => card('artist', k), i + 1)),
                    { musicDescriptionShelfRenderer: { description: { runs: [{ text: 'A singer-songwriter making cozy, late-night music.' }] } } },
                  ],
                },
              },
            },
          },
        ],
      },
    },
  };
}

const CHIPS = { Songs: 'EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D', Albums: 'mockAlbums', Artists: 'mockArtists', 'Featured playlists': 'EgeKAQQoADgBagwQDhAKEAMQBRAJEAQ%3D', 'Community playlists': 'EgeKAQQoAEABagwQDhAKEAMQBRAJEAQ%3D', Videos: 'mockVideos' };
function searchResp(q, params = '') {
  const named = (i, t) => {
    const x = card('playlist', i);
    x.musicTwoRowItemRenderer.title = { runs: [{ text: t }] };
    return x;
  };
  const only = params === CHIPS.Songs ? range(20, song, q.length) : params === CHIPS['Featured playlists'] ? [named(11, `${q}: the essentials`), named(12, 'Top 50')] : params === CHIPS['Community playlists'] ? [named(21, q), named(22, `the best ${q} playlist`), named(23, 'my stuff')] : null;
  const items = (only || [...range(5, song, 2), card('album', 1), card('album', 5), card('artist', 3), card('artist', 6), card('playlist', 2), card('playlist', 4)]).map((x) => {
    if (x.musicTwoRowItemRenderer) {
      const t = x.musicTwoRowItemRenderer;
      return { itemSectionRenderer: { contents: [{ musicResponsiveListItemRenderer: { thumbnail: t.thumbnailRenderer, navigationEndpoint: t.navigationEndpoint, flexColumns: [{ musicResponsiveListItemFlexColumnRenderer: { text: t.title } }, { musicResponsiveListItemFlexColumnRenderer: { text: t.subtitle } }] } }] } };
    }
    return { itemSectionRenderer: { contents: [x] } };
  });
  return {
    contents: {
      tabbedSearchResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                sectionListRenderer: {
                  header: { chipCloudRenderer: { chips: Object.keys(CHIPS).map((l) => ({ chipCloudChipRenderer: { text: { runs: [{ text: l }] }, navigationEndpoint: { searchEndpoint: { params: CHIPS[l] } } } })) } },
                  contents: [
                    !only && { musicCardShelfRenderer: { title: { runs: [run(q.length > 2 ? ARTISTS[2] : 'Laufey', artistNav(2))] }, subtitle: { runs: [{ text: 'Artist' }, dot, { text: '262M monthly audience' }] }, thumbnail: thumbs(22, true), contents: range(2, song, 9) } },
                    ...items,
                  ].filter(Boolean),
                },
              },
            },
          },
        ],
      },
    },
  };
}

function nextResp(body) {
  const base = (body.playlistId || '').startsWith('RDAMPL') ? 60 : parseInt((body.videoId || 'x3').replace(/\D/g, '') || '3', 10);
  const panel = range(25, (i) => {
    const s = song(i).musicResponsiveListItemRenderer;
    return {
      playlistPanelVideoRenderer: {
        videoId: s.playlistItemData.videoId,
        title: { runs: [{ text: SONGS[i % SONGS.length] }] },
        longBylineText: { runs: [run(ARTISTS[i % ARTISTS.length], artistNav(i)), dot, run(ALBUMS[i % ALBUMS.length], albumNav(i)), dot, { text: '2024' }] },
        lengthText: { runs: [{ text: `${2 + (i % 3)}:${String((i * 17) % 60).padStart(2, '0')}` }] },
        thumbnail: { thumbnails: [{ url: art((i % ALBUMS.length) + 1), width: 300 }] },
        navigationEndpoint: { watchEndpoint: { videoId: s.playlistItemData.videoId } },
      },
    };
  }, base);
  return {
    contents: {
      singleColumnMusicWatchNextResultsRenderer: {
        tabbedRenderer: {
          watchNextTabbedResultsRenderer: {
            tabs: [
              { tabRenderer: { content: { musicQueueRenderer: { content: { playlistPanelRenderer: { contents: panel, playlistId: body.playlistId } } } } } },
              { tabRenderer: { endpoint: { browseEndpoint: { browseId: 'MPLYt_mock', browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_TRACK_LYRICS' } } } } } },
            ],
          },
        },
      },
    },
  };
}

function moods() {
  const names = [['For you', ['Sad', 'Chill', 'Focus', 'Party', 'Romance', 'Sleep']], ['Genres', ['Arabic', 'Hip-Hop', 'Indie & alternative', 'Pop', 'R&B & soul', 'Rock', 'J-Pop', 'Jazz', 'Classical', 'Dance & electronic', 'Folk & acoustic', 'K-Pop']]];
  const colors = [0xffe13300, 0xff1e3264, 0xff8d67ab, 0xff148a08, 0xffe8115b, 0xff27856a, 0xff509bf5, 0xffba5d07, 0xff477d95, 0xffaf2896, 0xff503750, 0xffdc148c];
  let k = 0;
  return {
    contents: {
      singleColumnBrowseResultsRenderer: {
        tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: names.map(([t, items]) => ({ gridRenderer: { header: { gridHeaderRenderer: { title: { runs: [{ text: t }] } } }, items: items.map((n) => ({ musicNavigationButtonRenderer: { buttonText: { runs: [{ text: n }] }, solid: { leftStripeColor: colors[k++ % colors.length] | 0 }, clickCommand: { browseEndpoint: { browseId: 'FEmusic_moods_and_genres_category', params: 'mock' + n } } } })) } })) } } } }],
      },
    },
  };
}

function library(kind) {
  const items = kind === 'artists' ? range(6, (i) => card('artist', i)) : kind === 'albums' ? range(4, (i) => card('album', i), 2) : [
    { musicTwoRowItemRenderer: { title: { runs: [{ text: 'Liked Music' }] }, subtitle: { runs: [{ text: 'Auto playlist' }] }, thumbnailRenderer: thumbs(9), navigationEndpoint: { browseEndpoint: { browseId: 'VLLM', browseEndpointContextSupportedConfigs: { browseEndpointContextMusicConfig: { pageType: 'MUSIC_PAGE_TYPE_PLAYLIST' } } } } } },
    ...range(6, (i) => card('playlist', i), 1).map((c, i) => {
      c.musicTwoRowItemRenderer.subtitle = { runs: [{ text: 'Tomo' }, dot, { text: `${10 + i * 7} songs` }] };
      c.musicTwoRowItemRenderer.title = { runs: [{ text: ['streaming play list', 'starting soon', 'Songs', 'gym', 'late night drives', 'study'][i] }] };
      return c;
    }),
  ];
  return { contents: { singleColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [{ gridRenderer: { items } }] } } } }] } } };
}

// ---- fake player so the UI can be clicked through without Electron ----
const listeners = { ytm: new Set(), auth: new Set() };
const fake = { videoId: null, state: -1, time: 0, duration: 0, volume: 70, muted: false, timer: null };
function emitStatus() {
  listeners.ytm.forEach((f) => f({ type: 'status', data: { ready: true, videoId: fake.videoId, state: fake.state, time: fake.time, duration: fake.duration, buffered: fake.duration, volume: fake.volume, muted: fake.muted, ad: false } }));
}
function tick() {
  clearInterval(fake.timer);
  fake.timer = setInterval(() => {
    if (fake.state !== 1) return;
    fake.time += 0.25;
    if (fake.time >= fake.duration) {
      fake.state = 0;
      emitStatus();
      listeners.ytm.forEach((f) => f({ type: 'ended', data: { videoId: fake.videoId } }));
      return;
    }
    emitStatus();
  }, 250);
}

export const mockBridge = {
  mock: true,
  async accounts() {
    return window.__mockAccounts || [{ u: 0, p: null, key: 'a|', name: 'Tomo', handle: '@tomo', main: true, signin: '/signin?x' }];
  },
  async switchAccount(l) {
    (window.__mockCmds ||= []).push(['switch', l]);
  },
  onAccountsChanged() {
    return () => {};
  },
  async api(endpoint, body, acct) {
    (window.__mockApi ||= []).push([endpoint, body.browseId || body.playlistId || '', acct]);
    await new Promise((r) => setTimeout(r, 120));
    if (endpoint === 'browse') {
      const id = body.browseId || '';
      if (id === 'FEmusic_home') return home();
      if (id === 'FEmusic_history') return { contents: { singleColumnBrowseResultsRenderer: { tabs: [{ tabRenderer: { content: { sectionListRenderer: { contents: [['Today', 6, 103], ['Yesterday', 9, 114], ['Last week', 20, 130]].map(([t, n, o]) => ({ musicShelfRenderer: { title: { runs: [{ text: t }] }, contents: range(n, song, o) } })) } } } }] } } };
      if (id === 'FEmusic_moods_and_genres') return moods();
      if (id === 'FEmusic_liked_playlists') return library('playlists');
      if (id === 'FEmusic_liked_albums') return library('albums');
      if (id.startsWith('FEmusic_library_corpus')) return library('artists');
      if (id.startsWith('MPLY')) return window.__mockWordless ? {} : { contents: { sectionListRenderer: { contents: [{ musicDescriptionShelfRenderer: { description: { runs: [{ text: 'These are mock lyrics\nfor trying the UI\nwithout YouTube Music\n\nla la la' }] }, footer: { runs: [{ text: 'Source: mock' }] } } }] } } };
      if (id.startsWith('UC')) return artist(id);
      if (id.startsWith('MPRE') || id.startsWith('VL')) return collection(id);
      if (body.continuation) return {};
      return home();
    }
    if (endpoint.startsWith('browse?')) return {};
    if (endpoint === 'search') return searchResp(body.query || '', body.params);
    if (endpoint === 'music/get_search_suggestions') return { contents: [{ searchSuggestionsSectionRenderer: { contents: ['', ' remix', ' live', ' acoustic'].map((s) => ({ searchSuggestionRenderer: { suggestion: { runs: [{ text: body.input + s }] } } })) } }] };
    if (endpoint === 'playlist/create') return { playlistId: 'PLmock77' };
    if (endpoint === 'next') return nextResp(body);
    if (endpoint === 'account/account_menu') return { actions: [{ openPopupAction: { popup: { multiPageMenuRenderer: { header: { activeAccountHeaderRenderer: { accountName: { runs: [{ text: 'Tomo' }] }, accountPhoto: { thumbnails: [{ url: art(30, true), width: 88 }] } } } } } } }] };
    return {};
  },
  async cmd(name, ...args) {
    if (name === 'load' || name === 'cue') {
      fake.videoId = args[0];
      fake.time = args[2] || 0;
      fake.duration = 150 + (args[0].charCodeAt(7) % 90);
      fake.state = name === 'load' ? 1 : 5;
      tick();
    } else if (name === 'play') fake.state = 1;
    else if (name === 'pause') fake.state = 2;
    else if (name === 'seek') fake.time = args[0];
    else if (name === 'volume') fake.volume = args[0];
    else if (name === 'mute') fake.muted = !!args[0];
    else if (name === 'loggedIn') return true;
    emitStatus();
    return true;
  },
  async authState() {
    return { loggedIn: true };
  },
  async login() {},
  async logout() {},
  async reloadPlayer() {},
  async refreshApp() {},
  onRefreshing: () => () => {},
  async takeResume() {
    return null;
  },
  onLyricsScene(f) {
    window.__mockScene = f;
    return () => {};
  },
  onLyricsSpace(f) {
    window.__mockSpace = f;
    return () => {};
  },
  onLyricsAdapt(f) {
    window.__mockAdapt = f;
    return () => {};
  },
  stageSees: async () => window.__mockSees || { app: 'Slay the Spire 2', colours: [[61, 122, 161], [42, 53, 103], [210, 170, 90]], at: Date.now(), error: '' },
  stageOwn() {},
  stageGrab: (on) => (window.__mockGrab = on),
  perms: async () => [{ id: 'screen', on: !!window.__mockPerm }],
  askPerm: async () => {},
  openScreenPrefs() {},
  sendMiniList() {},
  onMiniPop(f) {
    window.__mockPop = f;
    return () => {};
  },
  async localList() {
    return window.__mockLocal || { tracks: [], folders: [] };
  },
  async localScan() {
    return window.__mockLocal || { tracks: [], folders: [] };
  },
  async localAdd() {
    return null;
  },
  onMiniList(f) {
    window.__mockList = f;
    return () => {};
  },
  async timedLyrics() {
    return window.__mockTimed || null;
  },
  audioWant() {},
  onAudioFeatures(f) {
    const all = (window.__mockAFs ||= new Set());
    all.add(f);
    window.__mockAF = (x) => all.forEach((q) => q(x));
    return () => all.delete(f);
  },
  async discordGet() {
    return window.__mockDiscord || { on: false, id: '', showPaused: false, status: 'off' };
  },
  async discordSet(p) {
    window.__mockDiscord = { ...(window.__mockDiscord || { on: false, id: '', showPaused: false }), ...p, status: p.on ? 'no-discord' : 'off' };
    return window.__mockDiscord;
  },
  onDiscordStatus() {
    return () => {};
  },
  async saveLog() {
    return { ok: true };
  },
  async showPlayerWindow() {},
  async info() {
    return { platform: 'mock', version: 'dev' };
  },
  async openExternal(u) {
    window.open(u, '_blank');
  },
  onYtmEvent(f) {
    listeners.ytm.add(f);
    setTimeout(() => f({ type: 'ready', data: { loggedIn: true } }), 50);
    return () => listeners.ytm.delete(f);
  },
  onAuth(f) {
    listeners.auth.add(f);
    return () => listeners.auth.delete(f);
  },
  sendPlayerState() {},
  onPlayerState(f) {
    window.__mockMini = f;
    return () => {};
  },
  async checkUpdate() {},
  async restartToUpdate() {},
  onUpdate() {
    return () => {};
  },
  miniCmd(cmd, arg) {
    (window.__mockCmds ||= []).push([cmd, arg]);
  },
  onMiniCmd() {
    return () => {};
  },
  async toggleMini() {},
  async setMini() {},
  async miniPrefs() {
    return { pin: 'all', onTop: true, open: false, isMac: true };
  },
  onMiniPrefs(f) {
    window.__mockPrefs = f;
    return () => {};
  },
  miniLockHover() {},
  onMiniHover(f) {
    window.__mockHover = f;
    return () => {};
  },
  badgeUnlock() {},
  async toggleLyrics() {},
  async setLyrics() {},
  async lyricsPrefs() {
    return window.__mockLyricsPrefs || { open: true, fontSize: 34, textOpacity: 1, bgOpacity: 0.35, lines: 2, align: 'center', color: 'white', weight: 800, shadow: true, locked: true, isMac: true };
  },
  onLyricsPrefs(f) {
    window.__mockLyr = f;
    return () => {};
  },
  lyricsCmd() {},
};
