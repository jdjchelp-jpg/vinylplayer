# BP Vinyl (BluePeak Vinyl Player) 🎵

A **local-first** vinyl record player for music albums and long audiobooks.
Your computer runs a small Node.js server; your files stay on your disk and are
played in your browser — on the computer itself, or on a phone/tablet anywhere
on the same home Wi-Fi. No account, no uploads, no cloud hosting required.

![Vinyl Player](images/screenshot-player.png)

## 📸 Screenshots

| | |
|---|---|
| ![Song information](images/screenshot-song-info.png) Song information | ![Up next queue](images/screenshot-queue.png) Up next queue |
| ![Supported formats](images/screenshot-formats.png) Supported formats | ![Main menu](images/screenshot-menu.png) Main menu |
| ![Christmas vinyl player](images/screenshot-player-xmas.png) Player (holiday vinyl) | |

## Quick start (on your computer)

You need **Node.js 18+** (from [nodejs.org](https://nodejs.org)) and a modern
browser. Git is optional — you can [download the ZIP](https://github.com/jdjchelp-jpg/vinylplayer)
from GitHub and extract it anywhere instead.

```bash
git clone https://github.com/jdjchelp-jpg/vinylplayer.git
cd vinylplayer
npm install
npm start
```

Then open **http://localhost:8080** in your browser, hit **Load**, and pick
files, a whole album folder, or a direct URL.

> `npm start` is the recommended way to run BP Vinyl: the built-in server
> (`server.js`) provides the local `/api/*` FFmpeg endpoints (transcoding
> unplayable codecs, video export). Other static servers (Python, PHP,
> `npx http-server`) will play audio but silently lose those features.
> It deliberately does **not** send COOP/COEP isolation headers by default
> (the bundled FFmpeg-WASM core is single-threaded) so embedded players such
> as YouTube are not blocked — set `BP_COEP=1` only if you swap in a
> multithreaded WASM core that needs `SharedArrayBuffer`.

**Port already in use?** Run on a different port:
`PORT=3000 npm start` (Windows PowerShell: `$env:PORT=3000; npm start`), then
open `http://localhost:3000`.

**How do I stop it?** Press `Ctrl+C` in the terminal running the server.

## 📱 Use it on your phone (same Wi-Fi)

1. Start the server on your computer (`npm start`). It prints two addresses:
   `http://localhost:8080` for this computer, and a LAN address such as
   `http://192.168.1.42:8080` for other devices.
2. On your phone, join the **same Wi-Fi network** and open that LAN address.
3. **Windows Firewall:** the first time Node.js serves on the network, Windows
   may ask whether to allow `node.exe` through the firewall — choose **Allow**
   (Private networks). If no prompt appeared and the phone can't connect,
   open *Windows Defender Firewall → Allow an app…* and allow Node.js on
   Private networks, or add an inbound rule for TCP port 8080.
4. Tip: in the phone browser choose “Add to Home screen” to install BP Vinyl
   as a standalone app. On narrow screens it switches to a library-first
   mobile layout (Albums / Audiobooks / Songs → focused player).

Finding your PC's IP yourself: Windows `ipconfig` → the IPv4 address of your
Wi-Fi/Ethernet adapter; macOS/Linux `hostname -I` (or System Settings →
Wi-Fi/Wired → IP address).

> ⚠️ The server listens on your local network without a login. That's fine
> for a trusted home network; don't port-forward it to the public internet.

## 🔒 How local processing works

- **Playback** reads files straight from your disk (`Load` → file/folder
  picker). Nothing is uploaded anywhere.
- **Video export & transcoding** use FFmpeg running **on the machine that
  serves the app**: the browser streams audio/frames to `server.js` over the
  local network, FFmpeg renders into an OS temp folder
  (`vinyl-render-*` / `vinyl-transcode-*`), streams the result back, and the
  temp files are deleted afterwards. Abandoned temp folders from a stopped
  server are swept automatically on the next start (entries older than 1h).
- **Metadata, chapters, lyrics** are parsed locally in the browser
  (jsmediatags + MP4Box; ID3/Vorbis/MP4 tags, embedded lyrics, sidecar
  `.lrc`/`.ttml`/`.srt`/`.vtt`/`.txt` files).

## 📦 Large files (1–2 GB audiobooks) and low-end PCs

BP Vinyl streams local media instead of loading whole files into memory:

- **Playback** uses the browser's native `<audio>` element with the original
  local file (a Blob URL, no base64 copy and no full decode). Seeking uses
  HTTP Range requests.
- **M4B chapters/metadata** are read with MP4Box by jumping to the `moov`
  atom only — the audio data is never scanned or copied. File name, title,
  artist, duration and chapter list are cached in memory so replaying does
  not re-scan the file.
- **FFmpeg** is used only when needed: when the browser cannot decode the
  codec (auto-transcode, only if local FFmpeg is installed) or when you ask
  for a tool/export. Large files (over 64 MB) use the local Node server:
  uploads stream to a temp file, FFmpeg writes a temp output, and the result
  is served back with Range support (no whole-file JS buffer). Temp files are
  deleted after use and abandoned ones are swept on the next server start.
- **Storage checks:** before conversion the server checks free space in the
  OS temp folder (Node 18.15+) and returns a clear error if space is low.
- **One heavy FFmpeg job at a time** by default (`BP_FFMPEG_CONCURRENCY=1`,
  queue size `BP_FFMPEG_QUEUE_MAX=6`); finished outputs expire after 30 min
  (`BP_TEMP_TTL_SECONDS`).
- **Phone over Wi-Fi:** when a phone sends a file to the PC for transcoding,
  metadata analysis, chapters or video encoding, the app shows a “Local
  network transfer” notice. It is not an internet upload, but it uses Wi-Fi
  bandwidth and temporary disk space on the PC.
- **Low-power mode:** Settings → Low-power turns off record/artwork spinning
  and blur, defers tag/chapter scanning, and limits library artwork previews.
  Useful on weak PCs and phones.

## 🌐 Works offline? What needs internet?

| Feature | Offline? |
|---|---|
| Play local files/folders, playlists, chapters (M4B), bookmarks, settings | ✅ Fully offline |
| Lyrics from embedded tags & sidecar files; untimed text | ✅ Fully offline |
| FFmpeg transcoding / video export via `server.js` | ✅ Runs locally (needs system FFmpeg for the server paths; in-browser WASM fallback is bundled) |
| Loading a direct audio/video URL | ❌ Needs internet (your link) |
| YouTube links | ❌ Needs internet |
| Optional online lyrics lookup (lrc.red) | ❌ Needs internet; sends only the song title/artist, cached per song |
| Lyrics karaoke component (`am-lyrics`, jsDelivr CDN) & Google Font (Outfit) | ⚠️ Loaded from CDN when online; the player falls back to plain synced/untimed text and system fonts offline. Self-hosting both is planned future work. |
| “Report issue” feedback form link | ❌ Opens a Google Form only if you click it |

## ✨ Features

- **🎵 Multiple sources** — local files/folders, direct audio/video URLs, YouTube
- **💿 Vinyl UI** — spinning record with cover art, draggable tonearm, glass themes
- **🎧 Audiobooks** — M4B/MP3 chapter module with chapter list, ±30s, speed,
  sleep timer (minutes / end of track / end of chapter) and “Chapter 32 of 250”
  under the seek bar; bookmarks & resume where you stopped
- **📜 Synced lyrics** — embedded, enhanced-LRC word tags, TTML, SRT/VTT and
  plain untimed text (renders sharp, no blur), with sidecar auto-attach
- **📋 Playlist** — drag-to-reorder (desktop), ⤓ play-next / ⇤ move-to-top /
  ⇥ move-to-end buttons, remove, current-track and “Up next” indicators,
  mobile queue with play-next + remove
- **ℹ️ Song information** — click the now-playing title (nav bar or mobile
  player) to see embedded metadata: artist, album, composer, genre, year,
  track, duration, artwork, copyright, encoder (only what's in the file)
- **🎚️ Audio tools** — FFmpeg metadata view, conversion, trimming (local server)
- **📺 Video export** — spinning-vinyl MP4 rendered locally with your FFmpeg
- **📱 Mobile shell** — library-first layout ≤760px, touch transport, More sheet
- **🌍 i18n** — 15 languages

## 🛠️ Development

Prerequisites: modern browser + Node.js 18+.

```bash
git clone https://github.com/jdjchelp-jpg/vinylplayer
cd vinylplayer
npm install
npm start        # http://localhost:8080 (add PORT=3000 for another port)
```

Optional system FFmpeg (for server-side export/transcode): if `ffmpeg` is on
your PATH it's found automatically; otherwise set
`FFMPEG_PATH=C:\ffmpeg\bin\ffmpeg.exe` (Windows) / `FFMPEG_PATH=/usr/bin/ffmpeg`.

### Project structure

```
├── index.html              # App entry point (player + mobile shell + modules)
├── server.js               # Local server: static files, LAN access, /api/* FFmpeg
├── css/styles.css          # All styling (vinyl, glass, mobile shell ≤760px)
├── js/
│   ├── main.js             # Bootstrap
│   ├── services/           # VinylPlayer, PlaylistManager, ExportEngine, …
│   ├── jsmediatags.js      # Local tag reading (vendored)
│   └── vendor/             # mp4/webm muxers (vendored)
├── wasm/                   # FFmpeg WASM core (bundled, offline fallback)
├── manifest.json           # PWA manifest (relative paths, LAN-friendly)
├── service-worker.js       # App-shell cache (bypassed on localhost/LAN)
└── docs/index.html         # Project page (GitHub link + install guide)
```

## 🔧 Troubleshooting

- **“Port 8080 is already in use”** — another copy is running; stop it
  (`Ctrl+C`) or use `PORT=3000 npm start`.
- **Phone can't open the page** — same Wi-Fi? Firewall allowance done (see
  above)? Use the `192.168.x.x` address the server printed, not `localhost`.
- **YouTube shows a black box / “refused to connect”** — restart the server
  so the current `server.js` is running (COOP/COEP headers are now off by
  default; don't set `BP_COEP=1`), and allow the page in any
  adblocker/Shields. The player auto-retries: `youtube-nocookie.com` first,
  then `www.youtube.com`. Some videos forbid embedding entirely.
- **A file won't play** — the browser can't decode its codec (e.g. ALAC).
  Convert it, or install FFmpeg so the local server transcodes it for you.
- **Video export does nothing** — FFmpeg isn't found; install it and set
  `FFMPEG_PATH` as shown above.
- **Chapters take a while on big files** — normal; extraction shows a
  “Loading chapters…” state and is cached per file.
- **Old UI stuck on the phone after an update** — hard-refresh, or clear the
  site cache; on LAN/localhost the service worker bypasses caching by design.

## 📜 Credits

Third-party assets, their suspected creators, and license status are
inventoried in [CREDITS.md](CREDITS.md) — including the MD Studio
acknowledgement for historical artwork. Project code is GPL-3.0
(see [LICENSE](LICENSE)); vendored libraries keep their upstream licenses.

## Supported formats

| Category | Formats |
|---|---|
| Audio (recommended) | `.mp3` `.flac` `.wav` `.ogg` `.opus` `.m4a` `.aac` |
| Audio (extended) | `.aiff` `.aif` `.wma` `.alac` `.ac3` `.ape` `.wv` `.tta` `.mpc` `.mp2` |
| Audiobooks | `.m4b`, plus chapter support via MP4Box/FFmpeg |
| Video (audio extracted) | `.mp4` `.webm` `.mkv` `.mov` `.m4v` and more |

DRM-protected files (`.aa`/`.aax`/`.m4p`) can only play in the store's own app.

### Adding chapters via timestamps

Load a track, then use **Add Chapters** from the menu and paste a tracklist:

```
0:00 -  Song Title - Artist Name
4:28 -  Song Title - Artist Name
```

## 🤝 Contributing

Issues and pull requests welcome. Please keep changes local-first: no new
hosting dependencies, no build step, and avoid large new dependencies.

## 🔗 Links

- **Source / issues:** https://github.com/jdjchelp-jpg/vinylplayer
- **Report issue:** https://forms.gle/xySxypnKc1x5aVZH6

Run it locally — no “live app” URL is required anymore.
