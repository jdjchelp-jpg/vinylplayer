# Android App — Standalone Build Spec (BluePeak Vinyl Player)

> **For the receiving AI:** You do **not** have access to the original project files. Everything you need is in this document. Build a brand-new, independent Android project from scratch in an empty directory, following this spec exactly. Do not ask for any existing project's code — all behavior is described here. When a detail is ambiguous, choose the simpler option and note the deviation in your final summary.

---

## 1. What you are building

**BluePeak Vinyl Player** — an open-source (GPL-3.0), privacy-first, offline vinyl music player for local files/folders. Dark, cinematic UI. Vinyl record motif: large circular album artwork with a thin rim, spinning playback state, fullscreen synced-lyrics module with a blur-by-distance effect, a separate Chapters module for audiobooks, and a fullscreen "Up next" playlist with drag-reorder.

This is a **native** app (no WebView wrapper around any web app). Single-activity Compose app.

## 2. Pinned stack (exact versions — do not substitute)

| Layer | Choice |
|---|---|
| Language | Kotlin (JVM target 17) |
| UI | Jetpack Compose (Material 3), `ComponentActivity`, one activity |
| Min / target SDK | minSdk **26**, targetSdk/compileSdk **36** |
| Playback | AndroidX Media3 + ExoPlayer, foreground `MediaSessionService` |
| Navigation | Navigation Compose (simple state-based routing is acceptable if you document it) |
| Images | Coil `AsyncImage` |
| Persistence | Preferences DataStore |
| Tests | JUnit unit tests + one instrumented smoke test |
| Build | Gradle **8.13** wrapper, AGP **8.11.1**, Kotlin **2.0.21**, Compose BOM **2025.01.01** |

### Gradle files to create verbatim

`android/gradle/libs.versions.toml`:

```toml
[versions]
agp = "8.11.1"
kotlin = "2.0.21"
coreKtx = "1.15.0"
lifecycle = "2.8.7"
activityCompose = "1.10.1"
composeBom = "2025.01.01"
navigationCompose = "2.8.9"
media3 = "1.6.1"
coil = "2.7.0"
datastore = "1.1.7"
junit = "4.13.2"
androidxJunit = "1.2.1"
espresso = "3.6.1"

[libraries]
androidx-core-ktx = { group = "androidx.core", name = "core-ktx", version.ref = "coreKtx" }
androidx-lifecycle-runtime-ktx = { group = "androidx.lifecycle", name = "lifecycle-runtime-ktx", version.ref = "lifecycle" }
androidx-lifecycle-viewmodel-compose = { group = "androidx.lifecycle", name = "lifecycle-viewmodel-compose", version.ref = "lifecycle" }
androidx-activity-compose = { group = "androidx.activity", name = "activity-compose", version.ref = "activityCompose" }
androidx-compose-bom = { group = "androidx.compose", name = "compose-bom", version.ref = "composeBom" }
androidx-compose-ui = { group = "androidx.compose.ui", name = "ui" }
androidx-compose-ui-graphics = { group = "androidx.compose.ui", name = "ui-graphics" }
androidx-compose-ui-tooling = { group = "androidx.compose.ui", name = "ui-tooling" }
androidx-compose-ui-tooling-preview = { group = "androidx.compose.ui", name = "ui-tooling-preview" }
androidx-compose-ui-test-junit4 = { group = "androidx.compose.ui", name = "ui-test-junit4" }
androidx-compose-material3 = { group = "androidx.compose.material3", name = "material3" }
androidx-navigation-compose = { group = "androidx.navigation", name = "navigation-compose", version.ref = "navigationCompose" }
androidx-media3-exoplayer = { group = "androidx.media3", name = "media3-exoplayer", version.ref = "media3" }
androidx-media3-session = { group = "androidx.media3", name = "media3-session", version.ref = "media3" }
androidx-media3-ui = { group = "androidx.media3", name = "media3-ui", version.ref = "media3" }
io-coil-kt = { group = "io.coil-kt", name = "coil-compose", version.ref = "coil" }
androidx-datastore-preferences = { group = "androidx.datastore", name = "datastore-preferences", version.ref = "datastore" }
junit = { group = "junit", name = "junit", version.ref = "junit" }
androidx-junit = { group = "androidx.test.ext", name = "junit", version.ref = "androidxJunit" }
androidx-espresso-core = { group = "androidx.test.espresso", name = "espresso-core", version.ref = "espresso" }

[plugins]
android-application = { id = "com.android.application", version.ref = "agp" }
kotlin-android = { id = "org.jetbrains.kotlin.android", version.ref = "kotlin" }
kotlin-compose = { id = "org.jetbrains.kotlin.plugin.compose", version.ref = "kotlin" }
```

`android/settings.gradle.kts`: `google()`, `mavenCentral()`, `gradlePluginPortal()`; `RepositoriesMode.FAIL_ON_PROJECT_REPOS`; `rootProject.name = "BluePeakVinylPlayer"`; `include(":app")`.

`android/build.gradle.kts`:

```kotlin
plugins {
    alias(libs.plugins.android.application) apply false
    alias(libs.plugins.kotlin.android) apply false
    alias(libs.plugins.kotlin.compose) apply false
}
```

`android/app/build.gradle.kts` essentials: `namespace`/`applicationId = "com.bluepeak.vinylplayer"`, `compileSdk = 36`, `minSdk = 26`, `targetSdk = 36`, `versionCode = 1`, `versionName = "1.0.0"`, Java/Kotlin JVM 17, `compose = true`, `isMinifyEnabled = false`, packaging excludes `/META-INF/{AL2.0,LGPL2.1}`, dependencies = core-ktx, lifecycle-runtime-ktx, lifecycle-viewmodel-compose, activity-compose, compose BOM platform, ui, ui-graphics, ui-tooling-preview, material3, navigation-compose, media3-exoplayer/session/ui, coil-compose, datastore-preferences, junit (test), androidx-junit + espresso + compose-ui-test-junit4 (androidTest), ui-tooling (debug).

> **Known gotchas (learned the hard way):**
> 1. AGP 8.11.1 requires **Gradle ≥ 8.13** — generate the wrapper with 8.13, not 8.11.1.
> 2. If the build says "SDK location not found", create `android/local.properties` with `sdk.dir=<your Android SDK path>` or set `ANDROID_HOME`.

`AndroidManifest.xml`: permissions `INTERNET`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `POST_NOTIFICATIONS`, `WAKE_LOCK`; one `MainActivity` (MAIN/LAUNCHER, `singleTop`); a `PlaybackService : MediaSessionService` with `foregroundServiceType="mediaPlayback"` and the `androidx.media3.session.MediaSessionService` intent-filter; dark `windowBackground` theme; launcher icon = adaptive icon (dark navy `#0d1b2a` background, vector disc: dark circle + blue label `#2e8ce6` + center hole).

## 3. Theme tokens (use verbatim)

Dark appearance (the default). Backgrounds, text, accent:

- bg-deep `#0d1b2a`, bg-surface `#1b263b`
- text `rgba(255,255,255,0.92)`, text-muted `rgba(255,255,255,0.5)`
- accent `hsl(210, 80%, 55%)`, accent-glow `hsla(210, 80%, 55%, 0.35)`
- glass `rgba(255,255,255,0.07)`, border `rgba(255,255,255,0.12)`
- surface `rgba(18,28,48,0.92)`, surface-solid `#101a2c`, input-bg `rgba(255,255,255,0.09)`, workspace `#0b101c`
- Radius: small 8dp, medium 14dp, pill 999dp. Font stack: system default is fine (SF Pro/Inter where available).

Material 3 `darkColorScheme`: primary = accent, background = bg-deep, surface = bg-surface, onBackground/onSurface = text, outline = border.

Look: near-black, cinematic, minimal. **No bright accent colors, no Spotify-style chrome, no cards-within-cards clutter.** Accent appears only on the active/playing state and small labels.

## 4. Project structure

```
android/
  settings.gradle.kts, build.gradle.kts, gradle/libs.versions.toml, gradle/wrapper/
  app/
    build.gradle.kts
    src/main/AndroidManifest.xml
    src/main/java/com/bluepeak/vinylplayer/
      MainActivity.kt          # setContent, app scaffold, launchers, routing
      model/Track.kt           # Track data class + filename parser + extension sets
      library/LibraryImporter.kt  # SAF file/folder import, metadata, sidecars, covers
      lyrics/LyricLine.kt      # LyricLine / LyricWord data classes
      lyrics/LyricsParser.kt   # LRC (+enhanced word tags) and TTML parsers
      chapters/Chapters.kt     # Chapter model, timestamp tracklists, H:MM:SS formatting
      store/BookmarkStore.kt   # DataStore bookmarks
      playback/PlaybackService.kt  # MediaSessionService + ExoPlayer
      player/PlayerViewModel.kt    # queue, transport, sleep, bookmarks, lyrics loading
      ui/theme/Theme.kt
      ui/screens/PlayerScreens.kt  # Home, Lyrics, Chapters, Playlist screens
    src/test/...               # parser/bookmark/tracklist unit tests
    src/androidTest/...        # launch smoke test
```

## 5. Data model

### Track

```kotlin
data class Track(
    val uri: Uri,
    val fileName: String,
    val title: String,
    val artist: String? = null,
    val album: String? = null,
    val trackNumber: Int? = null,
    val folder: String? = null,          // folder-relative dir, lowercase
    val relativePath: String? = null,    // full relative path incl. file name
    val isVideo: Boolean = false,
    val durationMs: Long = 0L,
    val lyricsUri: Uri? = null,          // attached sidecar
    val coverUri: Uri? = null,           // attached folder cover image
)
```

### Filename parsing (`01 - Artist - Song Name.ext`, any extension)

Split base name on `" - "` into at most 3 parts. If part 1 parses as an integer → trackNumber, part 2 → artist, part 3 → title. Otherwise title = raw base name. Folder imports **sort by trackNumber (then title)**. Queue subtitle shows `♫ Artist`, else `Audio`/`Video`.

## 6. Library import (SAF only — no storage permissions request)

- Files: `OpenMultipleDocuments`. Folders: `OpenDocumentTree`. Both call `takePersistableUriPermission(FLAG_GRANT_READ_URI_PERMISSION)` so libraries survive reboot.
- Folder walk is **recursive** (`DocumentsContract.buildChildDocumentsUriUsingTree` + `buildDocumentUriUsingTree`). Skip dotfiles (name starts with `.`).
- `relativePath` = folder path + file name (for matching, below). `folder` = its directory part, lowercased.
- Metadata via `MediaMetadataRetriever` (title/artist/duration). Embedded title/artist override filename-parsed values when present.
- **Duplicate guard:** same relative path + size already queued → skip silently.
- **Accepted extensions** (by extension *and* MIME where useful):

  Audio: `mp3 mp2 mp1 m4a m4b aac alac flac wav rf64 aiff aif ogg oga mogg opus wma ac3 ape wv tta mpc qoa amr 3ga au awb act dss dvf gsm iklax mmf msv nmf ra rm mid midi mod s3m xm it voc vox 8svx sln`
  Video: `mp4 m4v mkv mov movpkg webm avi wmv ts mts m2ts vob mpg mpeg m1v m2v ogv flv f4v swf 3gp 3g2 asf rmvb divx xvid amv bik nsv dvr-ms wtv mka mks`
- **DRM reject (specific message):** `.aa`, `.aax`, `.m4p` → *"DRM-protected file(s) can't be played (name). Audible/Apple DRM only plays in its own app."* Never queued.
- **Headerless reject:** `.raw`, `.cda` → generic unsupported message.
- Unsupported codecs that ExoPlayer can't decode (e.g. ALAC in M4A on stock Android — `canPlayType('audio/mp4; codecs="alac"')` is empty there; APE/MPC/WMA/tracker modules likewise): stop with one clear message naming the file — never a silent dead player, and reset UI playing state (see §9).

## 7. Sidecar lyrics & covers

- **Lyrics extensions:** `lrc txt srt vtt ass ssa ttml` (`.txt` only as lyrics when it arrives with audio; lone `.txt` is ambiguous — treat as lyrics to match reference behavior).
- **Matching order:** (1) full relative path (same folder + same base name, case-insensitive, extension stripped), (2) bare base name, (3) a lone lyric file attaches to a single new track / to the currently playing track (with toast *"Lyrics added to the current track"*), keeping playback uninterrupted.
- **Cover images:** any image file (`jpg jpeg png gif webp bmp avif svg`, or `image/*` MIME) in the same folder becomes that folder's cover. Preferred base names win, in order: `cover, folder, front, album, artwork, art`; any other image only if no preferred name exists. Applied as `coverUri`; **embedded art still wins** when present. A lone image with no audio in the same drop becomes the current track's cover (*"Album cover updated"*).

## 8. Lyrics parsing

**LRC:** line regex `\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?]\s*(.*)$`. Enhanced word tags `<mm:ss.xx>` inside a line: strip from displayed text, keep per-word timings; a line with no bracket timestamp but starting with word tags is still timed (first word = line start). Line end = next line start (last line +8s). Word ends = next word start (last word = line end).

**TTML:** `<p begin end>` children. Times: clock `HH:MM:SS.mmm` / `MM:SS.mmm` and offsets `75s`, `1.5m`, `500ms`, `2h`, bare seconds. Word-level `<span begin end>` timings kept per word; line text is the flattened, whitespace-collapsed text. Non-TTML input falls through to LRC.

**Source order per track:** sidecar file → embedded lyrics tag → online lookup (only if you implement it; if so, cache per file keyed `title|artist` normalized lowercase, and **never for `.m4b`**). M4B audiobooks skip lookup entirely.

**Rendering:** active line is sharp/white/bold; distance `d` from active → blur ≈ `d × 2dp` and alpha ≈ `max(0.2, 1 − 0.16d)` (no color highlight). Auto-scroll active line into view (centered); tapping a line seeks to its start. No lyrics → centered *"No lyrics found for this track."*

## 9. Playback engine behavior

- ExoPlayer behind a `MediaSessionService`; UI talks via `MediaController`. Audio focus handled by ExoPlayer. Notification/lock-screen controls must work; playback survives swipe-away.
- **Transport:** shuffle (random next, never repeats current), previous (restart if >3s in, else previous track), **±30s seek clamped to [0, duration]**, seek-bar scrubbing, play/pause toggle.
- **Repeat cycle:** `off → repeat-all (bold) → repeat-one (bold + "1" badge) → off`. Map to ExoPlayer `REPEAT_MODE_OFF/ALL/ONE`; manual next ignores repeat-one, automatic end-of-track honors it.
- **Speed:** cycle `0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2`.
- **Sleep timer:** cycle off → 5/10/15/30/45/60 min → end of track → **end of chapter**. Timer-based: pause + clear. End-of-track/chapter: pause at the boundary + clear. Pill shows `5m…60m`, `End`, `Ch. end`.
- **Volume/mute:** slider 0–100 + mute toggle (remembers prior volume).
- **Error recovery:** any media `error` while "playing" must reset UI (`isPlaying=false`, paused icon, no spinning artwork) and show one toast: *"This file could not be played (unsupported format/codec)."* Media Session handlers (play/pause/next/previous) wired to the same actions.
- **Queue ops:** click row → play; ✕ → remove (if current removed, play the next at that index; empty queue stops + clears); grip-drag reorder moves the row live and fixes the current index; opening the panel auto-scrolls the playing row into view.

## 10. Screens

### 10.1 Home / Player (default destination)

Top bar with title + Playlist/Settings icons. Center: large **circular artwork** (~320dp, thin rim; embedded → folder cover → bundled vinyl/music-note fallback), title (bold, ~22sp), artist (muted), progress row (elapsed left, total right, thin slider), transport row (§9, big white circular play button with dark icon; −30/+30 shown as small "30" labels), speed + sleep pills, volume row. Below: **Load files** / **Load folder** buttons, links to Lyrics / Chapters / Up next, queue count.

### 10.2 Lyrics (fullscreen module)

- Top bar: close (×), immersive-eye toggle, mute. **Do not add** translation/download/Auto-dropdown/mic/waveform/pencil/heart controls.
- Left column (same as Home player block): artwork, title, artist, format badge (`FLAC`/`MP3`/… from extension, uppercase, small outlined chip), `UP NEXT` label + next track line, seek row, transport, speed/sleep pills, volume.
- Right: synced lyrics (§8). Immersive mode hides the player column (reader takes full width).
- No track: title **"No Song Playing"**, UP NEXT **"No song"**.
- On phones this is the Lyrics tab of a Player/Lyrics tab pair (see §11); on large screens split layout is fine.

### 10.3 Chapters (its own module — a fork of Lyrics)

Same shell/transport as Lyrics, plus: reader shows chapter rows instead of lyrics: ▶ (active) or number, title, **end timestamp formatted `H:MM:SS`**, duration-style subtle text; active row highlighted + auto-scrolled; tap seeks. Per-chapter Loop button optional (if included: sets loop-to-chapter mode).

- Sources: embedded chapters where extractable (MP4 `chpl` atom / ffmetadata-style; on Android use `MediaMetadataRetriever` chapter metadata where API exposes it and document limits), manual timestamp tracklists pasted by the user (`0:00 - Title - Artist` lines).
- **FLAC: extraction hard-disabled** — chapters list stays empty for `.flac`.
- **Loading state:** spinner + *"Loading chapters… Finding chapters can take a while for large files."* for the whole extraction duration (it is slow). Never collapse to one whole-file chapter while extraction is pending; wait for it.
- Idle: title **"No Audiobook Playing"**, UP NEXT = **next chapter title** or **"No Chapter"**.
- Audiobook loaded (`.m4b` or track has chapters) → **hide the Lyrics nav entry**.

### 10.4 Playlist — "Up next" (full-screen takeover)

- Header: `PLAYBACK` eyebrow (accent, letterspaced) top-left, round close button top-right; big title **"Up next"** (~40sp bold); subtitle *"See what's playing and what's coming up."*
- **Now playing card:** filled tinted card, waveform/eq badge, `NOW PLAYING` micro-label, title + artist + duration on one line.
- **COMING UP** heading + right-aligned `N tracks · total` (remaining only; falls back to queue total).
- List in a bordered rounded card, **its own scrollbar**, rows: grip (≡/dots), zero-padded number (`01`), title (semibold) + artist subtitle, right-aligned duration, ✕ remove. Striped hairline separators. Active row tinted with a left accent bar + pulsing dot.
- Footer: *"Drag tracks to change their order."* + accent **Add tracks** button (closes panel, opens load flow).
- Empty queue: centered *"Queue is empty"* state.

## 11. Navigation & state

- Main destinations: Player (home), Playlist (Up next), Lyrics, Chapters. Settings can be a simple page (appearance/scale/language placeholders acceptable in v1 — keep the toggles real where trivial: UI scale 80–120% via font-scale density).
- Player/Lyrics and Player/Chapters tab pairs on compact widths; chapters fork reuses the lyrics scaffold with its own tabs (Player/Chapters).
- Global state lives in one `PlayerViewModel` (queue, currentIndex, isPlaying, position/duration, shuffle, repeat, speed, volume, sleepPresetIndex, lyrics, message). UI observes it; tick updates position ~4×/s.
- Toasts/snackbars for: DRM reject, unsupported format, lyrics added, album cover updated, resumed-at, transcoding/unsupported-codec errors.

## 12. Audiobook bookmarks

- Applies to `.m4b`, and long-form `.mp3`/`.m4a` (keyed by `fileName|size`).
- Save: during playback throttled to ~10s deltas (also on seek/pause/end). Don't save before 5s. **Clear** when within the last ~2% (min 1s, max 15s margin) so finished books restart.
- Resume: on metadata load, if saved position is past the start margin and before the end margin, seek there and toast *"Resumed at H:MM:SS"*. Remember the started track so pause-saves target the right file even mid-track-change.

## 13. Tests (required)

Unit tests, no Android runtime needed:

1. Filename parser: `01 - Sia - Snowman.flac` → (1, "Sia", "Snowman"); plain names fall back.
2. Cover ranking: `cover` beats `random`; preferred order cover < folder < … < other.
3. Enhanced LRC: `[00:52.21]<00:52.21>Dolls <00:52.72>that'll … <00:53.92>walk` → clean text, 52.21s start, per-word timings.
4. TTML: clock + offset times (`00:00:05.000`, `01:02.500`, `75s`, `1.5m`).
5. Timestamp tracklist → chapters with ends attached; `H:MM:SS` formatting (`25112s → 6:58:32`).
6. Bookmark thresholds: no save <5s; cleared near end; resume only inside margins.
7. Repeat cycle order and shuffle-never-current (logic-level).

One instrumented smoke test: launch → import sample folder → play → assert playing state.

## 14. Acceptance criteria (manual QA — record results in your summary)

1. `./gradlew assembleDebug` succeeds from a clean clone; `./gradlew testDebugUnitTest` green.
2. Import a folder `01 - Artist - Song.*` + `.lrc`/`.ttml` sidecars + `cover.jpg`: queue sorted 01→, titles/artists parsed, sidecars attached to the right tracks, folder cover shows.
3. Play an ALAC `.m4a`: clear unsupported message (or transcode path if you implement one), UI recovers to paused — never stuck "playing".
4. Seek ±30s, cycle speed/sleep/repeat (badge shows "1" only in repeat-one).
5. Load an `.m4b` with embedded chapters: rows show correct `H:MM:SS` ends, active follows playback, Lyrics nav hidden, UP NEXT = next chapter / "No Chapter".
6. Kill + relaunch mid-book: resumes at bookmark with toast.
7. Upload a `.aax`: DRM message, never queued.
8. Swipe app away during playback: music continues from the notification.

## 15. Out of scope for v1

Video export, YouTube, cloud/accounts/telemetry, iOS/desktop, Wear/TV, drag-and-drop import (desktop-only), true Apple-Books bookmark sync (resume-locally is the feature).

## 16. Licensing

Ship a GPL-3.0 `LICENSE` file. This is an independent implementation from this spec; do not copy code from any existing player repo.
