# Tomocco Music

A Spotify-style desktop app for **your YouTube Music account** (Windows + macOS).

It looks and handles like Spotify: Your Library sidebar, a home feed, playlist, album and artist pages, search with a top result, a queue you control (play next, add to queue, shuffle, repeat, autoplay), a Now Playing panel, synced lyrics, and a floating mini player.

## How it works (and why your Premium still counts)

The app opens `music.youtube.com` in a **hidden window** signed in with your Google account. The actual audio is played by YouTube Music's own player in that window, so:

- your **Premium** applies (no ads, background play), and plays count towards your history and recommendations
- nothing is downloaded or ripped. It's the official web player with a different UI on top.

The UI you see is our own React app. It reads your library, home feed, search and so on through YouTube Music's internal web API (the same one the website uses), using the hidden window's session.

> ⚠️ This uses unofficial internals. When Google changes YouTube Music, parts may break until the parsers in `src/lib/parse.js` are updated.

## Run it (developer mode)

Needs [Node.js 20+](https://nodejs.org).

```bash
npm install
npm start          # builds the UI and opens the app
npm run dev        # hot-reload UI while you work on it
```

The first time, click **Sign in with Google** and use the account that has YouTube Music **Premium**.

## Build installers

```bash
npm run dist:win   # on Windows -> release/Tomocco Music Setup x.y.z.exe + portable .exe
npm run dist:mac   # on a Mac   -> release/*.dmg (Apple Silicon + Intel)
```

Or push the project to GitHub and run the **Build installers** workflow (Actions tab). It builds both on GitHub's Windows and Mac machines.

The Mac build isn't notarized by Apple. If macOS says the app "is damaged" or "can't be opened", run this once in Terminal:

```bash
xattr -cr "/Applications/Tomocco Music.app" && codesign --force --deep --sign - "/Applications/Tomocco Music.app"
```

## Auto-updates

The app checks GitHub Releases on `Tomo4t/tomocco-music` at start-up, every 20 minutes and when you come back to the app. Found while it's only just open (or when you reopen it from the background) and nothing is playing, the new version starts by itself. Otherwise it downloads in the background, and a red **Update ready · Restart** pill appears at the top. Updates replace the app's code (UI + logic) without reinstalling, so they don't need Apple signing. If an update ever fails to start, the app falls back to the built-in version by itself.

**Publishing an update:**

1. Bump `version` in `package.json`.
2. Run `npm run release -- "what changed"`. It needs the GitHub CLI logged in to the account that owns the repo.

Changes to the Electron runtime itself, or new native permissions, still need a fresh install (`npm run dist:*`).

## Smart Shuffle

Smart Shuffle has its own button (✦, left of shuffle in the player bar; the pop-out player and the queue have one too). On a phone the shuffle button cycles **off → shuffle → Smart Shuffle**. It mixes in new songs that fit the playlist, marked with ✦. Press **Add** (player bar, queue or mini player) to keep one in your playlist, or **×** if it's not for you. Settings → *Smart Shuffle mix* sets how often suggestions show up.

## Playlists from a vibe
Explore → **Playlist from a vibe** (also under **+** in the sidebar, on the search page and in search results). Type a mood, a place or a few words ("rainy night study", "rain, piano, sad"), choose how many songs and how new they should be, and it makes a list you can play, change, rename and save to your account as a private playlist. *Other songs* makes another one from the same words.

YouTube Music's own version of this only exists in its phone apps, for Premium. This one is ours (`src/lib/vibe.js`): it searches YouTube Music for playlists and songs that go by your words, opens the best playlists, and picks the songs that come up most and fit best: no hour-long mixes, no doubles, not too much of one artist. Your words go to YouTube Music's search and nowhere else.

## Listening history
Sidebar → **Listening history**, or the queue's second tab (**Recently played**). It's your YouTube Music history, from all your devices. What you just played here is added on top until YouTube Music has it, and it's what you see without internet. That part stays on this device and goes when you sign out.

## Several accounts
Profile picture → **Accounts…** → *Add account*. Each signed-in account gets its own foldable group in the sidebar (playlists, artists, albums, its own Liked Music). The **main** account plays the music and gets your likes and history, so use the one with Premium; *Make main* switches it. Adding songs to another account's playlist saves them in that account. *Hide* removes an account's group without signing it out. All accounts share one Google session, kept on your computer.

**Data saver** (Settings, on by default) asks for the smallest picture when a song is a music video, since the picture is never shown.

**Load the next song early** (Settings) has YouTube's own player get the next song ready while this one plays, so songs follow each other without a wait. Nothing is saved. On computers it's on; on a phone it only happens on Wi-Fi unless you choose *Always* or *Never*.

## On this computer (works offline)
Sidebar → **On this computer** → *Choose a music folder*. Plays your own MP3, M4A, FLAC, WAV and OGG files with covers, queue, pop-out player and lyrics (lyrics are kept once found, so they work offline too). Files are read in place and never uploaded. With no internet the app opens straight to them and reconnects by itself. YouTube Music songs aren't saved for offline use. The beat show works on them too; the equalizer only on YouTube Music songs. Tags are read with [music-metadata](https://github.com/Borewit/music-metadata) (MIT), bundled in `electron/vendor`.

## Import from Spotify

Avatar menu → **Import from Spotify**, or the **+** next to Your Library:

1. Export your Liked Songs as a CSV with [Exportify](https://exportify.app) (Spotify's own data-export JSON works too).
2. Drop the file in.
3. The app finds every song on YouTube Music in the background. You review anything unsure, then it likes them and/or adds them to a new playlist.

## Floating mini player
Move the pointer to the mini player's bottom edge to bring up its options bar (it stays while you're over the mini player).


Open it with the mini-player button (top right or in the player bar) or **Ctrl/⌘ + Shift + M**. Resize it by dragging its edges and the layout adapts: a slim bar or wide strip over the song's cover, a full-cover square, or (tall) card + Up next with Smart Shuffle suggestions; adding to a playlist is one click at every size. Right-click → *Size* has presets.

**⌃⌥M (Ctrl+Alt+M)** works from any app and brings the mini player to the Space and screen you're on.

- **macOS:** by default it shows on **every Space and over full-screen apps**, always in the same spot on screen. Click the pin button on the mini player (or right-click it) to switch to **"Pin to this Space / app only"**: it then stays on the desktop or full-screen app where you pinned it.
- **Always on top** can be switched on or off.
- With more than one monitor, right-click → **Move to display**. It remembers its position on each display.
- Drag it anywhere. Double-click the cover art to open the main window.
- **Volume** and the **song list** sit next to the playback controls at every size. They open as their own floating panels: above a short player, beside a tall one (or wherever there's room), without resizing it. The volume slider is vertical and closes by itself when the pointer leaves; scrolling over the speaker works too. Roomy layouts also show a slider inline. The list has search: it looks in the list and for any song on YouTube Music (click to play it now, + to queue it; Enter plays the top result, Esc closes).
- **Sleep timer**: right-click → *Sleep timer* (15 min to 1 hour, or the end of this song). The music fades out, pauses, and your volume setting stays as it was.

## Refresh
The round arrows next to search (⌘/Ctrl+Shift+R, or F5) rebuild the hidden player and every window and go on with your song where it was. Pressed again within 25 seconds, the whole app restarts. Windows that crash come back by themselves.

## Closing the window
While music plays, closing the window keeps it playing: on Windows the app moves to the icons next to the clock (click to open, right-click for play / next / quit). With nothing playing it quits. On a Mac it always stays in the Dock until you quit it.

## Desktop lyrics
Synced lyrics floating over every app, with or without the mini player. Turned on from the mini player they live with it (pinned or following) and close with it. Words light up as they're sung, instrumental breaks show breathing dots, and each song's timing can be nudged in **Edit → Sync**. Toggle with **⌘/Ctrl+Shift+L**; press **Edit** next to the lyrics button (mini player or player bar) to change size, font, colours (with a built-in colour picker), effects and motion.

## Lyrics that feel the song
While lyrics are showing, the app listens to the song (a silent tap in the player, nothing you hear changes) for its energy, beat and when the voice is singing:
- each word fills with colour across the time it's sung; long held notes fill slowly and stretch a touch
- a soft glow behind the lyrics swells with the music and kicks on the beat; the sung line breathes with it
- **learns every word's timing**: while a line is sung, the app notes when new sounds start in the voice range and how hissy they are (s, sh, t). Once the line is over it finds the set of word starts that fits best (dynamic programming over syllables, `src/lib/align.js`), remembers it for next time, averages it over listens and reuses it when a chorus comes back. Only word times are saved (about 1.6 KB a song), never audio. On synthetic songs with known word times the typical error dropped from 146 ms to 80 ms after one listen; real recordings will differ
- **held notes stretch**: while a note is held, the vowel streams out into a glowing echo trail ("lo-o-o-ove"), the word ripples and warms toward the accent, and sparks trail off it; it springs back when the note ends. The stretch only uses the row's spare room, so it never re-wraps the line and never changes the size-to-fit
- **badly timed lyric files are fixed by listening**: every line the singer starts after a pause gets its real start time, lines in between follow their neighbours (handles files that drift), and the Sync tab says when a file was fixed
- **backdrops**: soft shadow (default), faded box (soft feathered edges), box, glass (real frosted glass on Mac / Windows 11), fade bar, outline or none, in dark, light, accent or **any colour you pick**, with adjustable corner roundness
- **beat show**: songs without lyrics (and breaks between verses) get their own show. The app hears kicks, snares, hi-hats and notes separately (`electron/ears.js`) and gives each its own place and shape on the screen: kicks stamp, snares throw shards, the hi-hat steps around the edge, the tune is drawn as a line, the whole mix stands along the bottom and stays low where there's something to read. Like the lyrics it keeps out of your way: everything is placed and sized to fit the empty parts of your screen, a soft mask hides whatever would still run over text, buttons, the middle of a game or the pointer, and when you switch apps or scroll it steps aside until it has seen the new screen. Shapes and colours follow the app you're in, clicks send waves through it, and it never flashes the whole screen (`src/lib/beatshow.js`). Edit → Fine-tune → Effects → Beat show
- **whole screen show (experimental)** (Edit → Layout): your whole screen becomes the stage, like a lyric edit. Words pop up across it as they're sung, in 18 layouts picked by the line, its energy and the space there is. There are **29 looks** (`src/lib/looks.js`), each with its own lettering, way in and way out. *Match my app* picks one that suits the app you're in (terminal type or an LED sign in code editors, pixel letters in games, comic book, chalkboard, VHS tape and so on), *Match the song* goes by how lively the song is and what its words are about, *My favourites* only uses the looks you gave a heart, *Surprise me* changes in every part of the song, and a single song can keep a look of its own. **30 moving patterns** (`src/lib/patterns.js`) play behind the words, some made of the words themselves; the chorus always brings the same one back. **Words act out what they mean** (`src/lib/wordacts.js`, English, Arabic, Spanish and French): "fall" falls, "fire" burns, "love" beats. Words you call special get a little crown. All of it can be picked or switched off under Fine-tune → Patterns, Words and Place. The **colours come from the window in front**, each with a fixed job (word being sung, words already sung, the big word). Or pick one style, the cover's colours or your own. Ghost letters float off the words and scatter when you click; nothing in the show ever catches a click: words only react to them. Hold Option (Alt on Windows) to drag a word. Words never leave the screen. The app sees a coarse picture of the screen about once a second, the positions of open windows, the name of the app in front (never titles or contents) and the pointer. Nothing it sees is saved or sent. `src/lib/stagelayout.js` decides the layouts, `src/lib/stage.js` performs them
- **lyrics editor**: pick a look from pictures (Lyrics bar or Full screen), with size, colours and timing right below. Everything else is under Fine-tune and only shows what the chosen mode uses
- **on time**: words start moving early so they land on the beat, the time a picture needs to reach your eyes is counted in, and songs whose lyrics are always a bit early or late are corrected after a few lines. Timing can be nudged per song (50 ms steps) or for every song (10 ms steps, for headphones)
- **asks for what it needs**: turning on something that needs macOS Screen Recording explains why, opens the right settings page, notices when it's on and offers the restart macOS requires
- **adaptive mode** (Edit → Colour → *Match what's behind*): every 1.5 s the app looks at the screen just around the lyrics (never under them) and switches between light and dark text, tints the backdrop to match the app behind and makes it stronger over busy backgrounds; colours fade over about a second. Needs macOS Screen Recording permission (the editor has a button to the right settings page); macOS shows its screen-recording indicator while it's on
- **always readable**: adaptive mode checks the contrast (at least 5:1, even over the brightest or darkest spot behind the words) and strengthens the backdrop or shifts the text colour until it holds. Waiting words stay solid; lower *Colour → Text* below 90% if you want the lyrics to fade into the background
- glows and shadows fade out past the lyrics box instead of being cut at its edge
- **text options**: case (Aa / AA / aa) and letter spacing; the size-to-fit takes them into account
- **effects you control**: sparks, echo trail, beat pulse and rings each switch on/off, plus an overall strength (Subtle / Normal / Max)
- **more magic**: a wave of light runs across each new line (strongest on the chorus), a soft halo blooms behind held notes, and little notes float up off the dots in instrumental breaks
- **best timing source first**: word-by-word timed files (lined up to this exact recording) → YouTube Music's own timed lyrics (Musixmatch, made for this recording) → LRCLIB → plain lyrics synced by listening
- **speaker / Bluetooth delay is corrected**: the app reads how long sound takes to reach your speakers or headphones and holds the lyrics and the effects back by exactly that, so with AirPods the words land when you hear them, not ~0.2 s early
- **always in sync**: for timed lyrics, each phrase start is compared with the singer and the song's timing is auto-tuned (Edit → Sync shows it)
- **knows the song**: repeated lines are treated as the chorus (brighter glow, sparks on the beat), and big moments (a drop, the chorus hitting) send out a ring of light
- songs that only have plain lyrics get **auto-synced by listening**: each line is timed as it's sung and remembered for next time (nudge it in Edit → Sync if needed)

## Equalizer
10 bands (32 Hz – 16 kHz), presets (Bass boost, Vocal, Warm, Bright, Acoustic, Electronic, Late night), preamp and a live curve. Open it from the sliders button in the player bar or Settings. It runs in the hidden player with Web Audio, glides between settings (no clicks), has a limiter against clipping, and switches itself off (and reloads the player) if audio ever goes silent through it.

## Discord status
Settings → **Discord status** shows "Listening to Tomocco Music" with the song, cover art, a progress bar and a "Listen on YouTube Music" button. It talks to the Discord desktop app over its local IPC socket (no extra libraries). It needs a Discord **application ID**: create a free application named *Tomocco Music* at discord.com/developers/applications and paste its ID in Settings.

## Keyboard shortcuts

| Action | Shortcut |
|---|---|
| Play / pause | Space |
| Next / previous | Ctrl/⌘ + → / ← |
| Volume up / down | Ctrl/⌘ + ↑ / ↓ |
| Seek ±5 s | Shift + → / ← |
| Shuffle / repeat | Ctrl/⌘ + S / R |
| Search | Ctrl/⌘ + K (or L) |
| Back / forward | Alt + ← / → (or mouse buttons) |
| Mini player | Ctrl/⌘ + Shift + M |

Media keys and the OS "Now Playing" controls also work.

## Extras on top of Spotify-style handling

- **Synced lyrics** from [LRCLIB](https://lrclib.net) (free, open database), falling back to YouTube Music's own lyrics
- **Accent colour** picker (Settings)
- **Content language** switch (English or your YouTube account's language)
- Floating mini player with per-Space pinning (macOS)

## Project layout

```
electron/
  main.cjs          windows, hidden YouTube Music player, mini player, IPC
  ytm-inject.js     runs inside music.youtube.com: API client + player controller
  preload-*.cjs     safe bridges between windows
src/
  lib/parse.js      YouTube Music response parsers
  lib/api.js        high-level API (home, playlists, search, radio, likes...)
  lib/player.js     queue / shuffle / repeat / autoplay engine
  lib/lyrics.js     LRCLIB + YouTube Music lyrics
  components/, views/   the Spotify-style UI
  Mini.jsx          floating mini player UI
```

## Troubleshooting

- **Stuck on "Connecting…" or music won't start:** Settings → *Reload player*. *Show / hide player window* shows the hidden YouTube Music page, handy for accepting a consent screen.
- **Google says the browser isn't secure when signing in:** close the sign-in window and try again. If it keeps happening, sign in through *Show / hide player window* instead.
- **Ads play:** turn on Settings → *Block ads* (it's on unless you turned it off). If they still play, YouTube has changed something; an account with Premium has none.
- **Songs stop or won't start:** turn *Block ads* off and try again. If that helps, YouTube has changed something.

## Checks

- `scripts/uicheck.js` walks through every page, panel and dialog at six window sizes and reports anything that overlaps, is cut off or squashed
- `scripts/winsmoke.mjs` starts the built Windows app on a Windows machine (GitHub Actions) and checks it before the installer goes on a release
