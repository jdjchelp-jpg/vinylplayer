# Android App — Standalone Build Spec (BluePeak Vinyl Player, Library-First UI)

> **For the receiving AI:** You do **not** have access to the original project files. Everything you need is in this document. Build a brand-new, independent Android project from scratch in an empty directory, following this spec exactly. Do not ask for any existing project's code — all behavior is described here. When a detail is ambiguous, choose the simpler option and note the deviation in your final summary.
>
> **UI revision in this version:** the app is **library-first**. There is **no separate Settings page** and **no separate “Up Next” screen**. Library browsing, playback options, bookmarks, queue, and display preferences live where the user needs them: Library home, the player, and the player’s More sheet.

---

## 1. What you are building

**BluePeak Vinyl Player** — an open-source (GPL-3.0), privacy-first, offline vinyl music player for local files/folders, optimized equally for music albums and long audiobooks.

Native Android app (no WebView). Users import files or whole album/book folders into a **Library**, tap an album/song/audiobook to listen, and use a focused player whose cover art sits on the “vinyl player” area. A top menu opens bookmarks, playback options, queue, and display settings without leaving the player.

## 2. Pinned stack (exact versions — do not substitute)

| Layer | Choice |
|---|---|
| Language | Kotlin (JVM target 17) |
| UI | Jetpack Compose (Material 3), single-activity (`ComponentActivity`) |
| Min / target SDK | minSdk **26**, targetSdk/compileSdk **36** |
| Playback | AndroidX Media3 + ExoPlayer; audio focus, media notification, foreground `MediaSessionService` (playback survives swipe-away) |
| Persistence | Preferences DataStore (settings, bookmarks) |
| Images | Coil `AsyncImage` |
| Tests | JUnit unit tests + one instrumented smoke test |
| Build | Gradle **8.13** wrapper, AGP **8.11.1**, Kotlin **2.0.21**, Compose BOM **2025.01.01** |

### Gradle files (create these verbatim, then fill the app module as specified)

`gradle/libs.versions.toml`:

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

`settings.gradle.kts`: `google()`, `mavenCentral()`, `gradlePluginPortal()`; `RepositoriesMode.FAIL_ON_PROJECT_REPOS`; `rootProject.name = "BluePeakVinylPlayer"`; `include(":app")`.

Root `build.gradle.kts`: the three `alias(...) apply false` plugin lines only.

`app/build.gradle.kts` essentials: `namespace`/`applicationId = "com.bluepeak.vinylplayer"`, `compileSdk = 36`, `minSdk = 26`, `targetSdk = 36`, `versionCode = 1`, `versionName = "1.0.0"`, Java/Kotlin JVM **17**, `compose = true`, release `isMinifyEnabled = false`, packaging excludes `/META-INF/{AL2.0,LGPL2.1}`, dependencies = core-ktx, lifecycle-runtime-ktx, lifecycle-viewmodel-compose, activity-compose, Compose BOM platform, ui, ui-graphics, ui-tooling-preview, material3, navigation-compose, media3-exoplayer/session/ui, coil-compose, datastore-preferences; junit (test), androidx-junit + espresso + ui-test-junit4 (androidTest), ui-tooling (debug).

> **Known gotchas (learned the hard way):**
> 1. AGP 8.11.1 requires **Gradle ≥ 8.13** — generate the wrapper with 8.13.
> 2. If the build says “SDK location not found”, create `local.properties` with `sdk.dir=<your Android SDK path>` or set `ANDROID_HOME`.

`AndroidManifest.xml`: permissions `INTERNET`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `POST_NOTIFICATIONS`, `WAKE_LOCK`; one `MainActivity` (MAIN/LAUNCHER, `singleTop`); `PlaybackService : MediaSessionService` with `foregroundServiceType="mediaPlayback"` and the `androidx.media3.session.MediaSessionService` intent-filter; dark `windowBackground` theme; adaptive launcher icon (dark navy `#0d1b2a` background, vector disc: dark circle + blue label `#2e8ce6` + center hole).

## 3. Theme tokens (use verbatim)

Dark appearance (the default):

- bg-deep `#0d1b2a`, bg-surface `#1b263b`
- text `rgba(255,255,255,0.92)`, text-muted `rgba(255,255,255,0.5)`
- accent `hsl(210, 80%, 55%)`, accent-glow `hsla(210, 80%, 55%, 0.35)`
- glass `rgba(255,255,255,0.07)`, border `rgba(255,255,255,0.12)`
- surface `rgba(18,28,48,0.92)`, surface-solid `#101a2c`, input-bg `rgba(255,255,255,0.09)`, workspace `#0b101c`
- Radius: small 8dp, medium 14dp, pill 999dp.

Material 3 `darkColorScheme`: primary = accent, background = bg-deep, surface = bg-surface, onBackground/onSurface = text, outline = border.

Look: near-black, cinematic, minimal. **No bright accent colors, no Spotify-style chrome, no cards-within-cards clutter.** Accent only on active/playing state and small labels.

## 4. Project structure

```
android/
  settings.gradle.kts, build.gradle.kts, gradle/libs.versions.toml, gradle/wrapper/
  app/
    build.gradle.kts
    src/main/AndroidManifest.xml
    src/main/java/com/bluepeak/vinylplayer/
      MainActivity.kt          # scaffold, launchers, top-level routing
      model/Track.kt           # Track, filename parser, extension sets, grouping helpers
      library/LibraryImporter.kt  # SAF import, metadata, sidecars, covers
      lyrics/LyricLine.kt      # LyricLine / LyricWord
      lyrics/LyricsParser.kt   # LRC (+enhanced word tags) and TTML parsers
      chapters/Chapters.kt     # Chapter model, tracklists, H:MM:SS formatting
      store/BookmarkStore.kt   # DataStore position bookmarks
      playback/PlaybackService.kt  # MediaSessionService + ExoPlayer
      player/PlayerViewModel.kt    # queue, transport, sleep, bookmarks, prefs
      ui/theme/Theme.kt
      ui/screens/LibraryScreen.kt  # home: Albums / Audiobooks / Songs
      ui/screens/PlayerScreens.kt  # Player, Lyrics, Chapters, More sheet
    src/test/...               # parser/bookmark/tracklist unit tests
    src/androidTest/...        # launch smoke test
```

## 5. Navigation model (important — library-first)

- **Library is the home/default destination.** There is **no separate Settings page** and **no separate “Up Next”/Playlist screen**.
- Tapping an album opens its track list (or starts it and goes to Player — choose one behavior, document it). Tapping a song/audiobook plays it and opens **Player**.
- **Player** is the focused listening view (§7). Lyrics and Chapters are modules opened from the player top bar (§7). The **More sheet** (§8) holds bookmarks, queue, playback options, and display preferences — this replaces both a Settings page and an Up Next screen.
- No bottom tab bar is required. If you use one, it must contain only: Library, Player (current track). Do not add Settings/Playlist tabs.

### 5.1 Global top bar (player + library share it)

- **Left: app icon only.** Do **not** render the wordmark “BluePeak Vinyl Player” in the top bar. Use the adaptive/vinyl-disc icon in a rounded squircle (~36dp). (Final branding/icon art may be supplied later.)
- **Right: exactly three icon buttons**, in this order:
  1. **Lyrics** — quotation-mark icon: two comma-shaped quote marks (the “66 / 99” pair). Material `FormatQuote` is acceptable; otherwise draw two filled comma paths. Content description: `Lyrics`.
  2. **Chapters** — custom icon: **three exclamation marks rotated 90° clockwise** so they point to the right (each mark: a short horizontal stroke with its dot at the right-hand end; three marks stacked vertically). Draw it as a custom Compose `ImageVector`/Canvas path — do not substitute a generic list icon if you can avoid it. Content description: `Chapters`.
  3. **More** — vertical ellipsis. Content description: `More options`. Opens the More sheet (§8).

All icon buttons: 48dp touch targets, text-primary tint, muted when the destination is unavailable (e.g. Chapters with no chapters loaded still opens the Chapters module showing its empty state).

## 6. Library screen (home)

Purpose: one obvious place to import and browse everything. Structure top-to-bottom:

1. Global top bar (§5.1).
2. **Import button** — prominent filled button labelled `Import` (with a `+`/download icon). Tapping opens an import chooser sheet with exactly two choices:
   - **Import files** (`OpenMultipleDocuments`)
   - **Import folder / album** (`OpenDocumentTree`)
   Also reachable from the empty state (big centered Import button + “No music yet — import files or a folder to get started.”).
3. **Albums** section (first): grid (2 columns on phones) of album cards — artwork (embedded → folder cover image → generated initial/vinyl placeholder), album title, artist, track count. Album grouping key: embedded album tag, else source folder name. Tapping an album opens its track list in album order.
4. **Audiobooks** section (below Albums): wide horizontal cards — cover left, title, author/narrator if tagged, progress line (`Chapter 32 of 250 · 14h left` when known, else duration), and a **Resume** affordance (the whole card resumes). A track counts as an audiobook when: extension `.m4b`, **or** it has chapters (embedded/manual), **or** duration ≥ 20 minutes. (Keep the threshold a named constant.)
5. **Songs** section: simple list rows (small thumb, title, `♫ Artist`, duration). Tapping plays from that track.
6. Empty sections are hidden entirely (no placeholder headers).

Import behavior (all entries): SAF only (no broad storage permission). Take persistable URI permissions. Recursive folder walk; skip dotfiles. Duplicate guard: same relative path + size already queued → skip silently. Accepted extensions (by extension and MIME where useful):

- Audio: `mp3 mp2 mp1 m4a m4b aac alac flac wav rf64 aiff aif ogg oga mogg opus wma ac3 ape wv tta mpc qoa amr 3ga au awb act dss dvf gsm iklax mmf msv nmf ra rm mid midi mod s3m xm it voc vox 8svx sln`
- Video: `mp4 m4v mkv mov movpkg webm avi wmv ts mts m2ts vob mpg mpeg m1v m2v ogv flv f4v swf 3gp 3g2 asf rmvb divx xvid amv bik nsv dvr-ms wtv mka mks`
- **DRM reject (specific message, never queued):** `.aa`, `.aax`, `.m4p` → *“DRM-protected file(s) can't be played (name). Audible/Apple DRM only plays in its own app.”*
- Headerless `.raw`/`.cda` → generic unsupported message.
- Anything the player cannot decode (e.g. ALAC in M4A on stock Android, APE/MPC/WMA/tracker modules): one clear message naming the file; UI must recover to paused (see §10).

**Filename parsing:** `01 - Artist - Song Name.ext` (any extension) → trackNumber/artist/title; fallback title = base name. Embedded tags override parsed title/artist. Folder imports sort by trackNumber then title. Queue subtitle: `♫ Artist`, else `Audio`/`Video`.

**Sidecars (attach during import, in this priority):**

- Lyrics (`.lrc .txt .srt .vtt .ass .ssa .ttml`): match by **full relative path** (same folder + same base name, case-insensitive, extension stripped) → bare base name → lone lyric file to a single track / to the currently playing track (toast *“Lyrics added to the current track”*, playback uninterrupted).
- Covers: image (`jpg jpeg png gif webp bmp avif svg`, or `image/*`) in the same folder. Preferred base names win in order: `cover, folder, front, album, artwork, art`; otherwise any image. Applied only when the track has **no embedded art**. A lone image imported alone becomes the current track's cover (*“Album cover updated”*).

## 7. Player screen

Focused listening view. Layout top-to-bottom:

1. Global top bar (§5.1): icon only left; Lyrics / Chapters / More right.
2. **Artwork:** centered, ~280dp. **Circle by default** (vinyl disc); a **square** variant (24dp corner radius) selectable in More → Display → Cover shape. Source order: embedded art → folder cover sidecar → vinyl placeholder (concentric disc). Artwork spins slowly while playing (pause spin when paused); respect reduced-motion by not spinning.
3. Title (bold, ~22sp, ellipsis if needed) + artist/author (muted). Format badge (small outlined chip, uppercase extension e.g. `FLAC`) when known.
4. **Seek/progress row:** elapsed (left), thin slider/track with white fill (chapter ticks if chapters exist), total (right). Scrubbing seeks.
5. **Chapter status line — directly below the seek row** (audiobooks only; hidden for plain songs): shows either
   - the **chapter name** (default), e.g. `Chapter 9 — The Word for World Is Forever`, or
   - the **count form** when the Display preference “Chapter count” is on, e.g. `Chapter 32 of 250`.
   Preference lives in More → Display (§8) — there is no Settings page. No chapters → line hidden.
6. **Primary transport row:** Previous · **−30s** (circular-arrow icon with “30” centered) · big white circular **Play/Pause** (dark icon) · **+30s** · Next. ±30s clamped to `[0, duration]`.
7. **Secondary controls pinned near the bottom** (above the system navigation/gesture bar — always apply `WindowInsets.navigationBars` padding so nothing slides under the gesture pill or the 3-button nav): **Speed pill** (`1.0x`, cycles), **Sleep** (moon icon; shows preset label when active), **Repeat** (loop icon; active = accent, repeat-one adds a small “1” badge), **Bookmark** (ribbon/plus icon — adds a bookmark at the current position). No volume slider anywhere in the player (system volume buttons only).
8. Shuffle, if you want it discoverable, lives in More → Playback (not in the primary row).

## 8. More sheet (replaces Settings page + Up Next screen)

Opened by the top-bar **More (⋮)** button. A bottom sheet that covers the **lower** part of the player — artwork, title, progress and transport stay visible above it. Sections, in order:

1. **Bookmarks** (audiobook-focused)
   - “Add bookmark” button (adds at current position; toast *“Bookmark added at H:MM:SS”*).
   - List of saved bookmarks for the current book: time (`H:MM:SS`), chapter label if known, delete (✕). Tap → seek there.
   - Auto-resume bookmarks (§11) also appear here, marked `Resume`.
2. **Playback**
   - **Repeat this song** toggle (maps to repeat-one; the transport repeat button cycles off→all→one).
   - **Shuffle** toggle.
   - **Speed** row (cycles 0.25–2×, shows current).
   - **Sleep timer** row (cycles presets; shows current).
3. **Display**
   - **Chapter label** segmented control: `Name` | `Chapter 32 of 250` (count form). Persisted.
   - **Cover shape** segmented control: `Circle` | `Square`. Persisted. Default Circle.
4. **Queue** (replaces the old Up Next screen)
   - Compact scrollable list (its own scrollbar): grip handle, zero-padded number, title + artist, duration, ✕ remove. Grip-drag reorder (live row move + index fixup), tap to play. Header shows `COMING UP` + remaining count/total. Opening the sheet scrolls the playing row into view.
5. **About this build** (optional, one line): version name. No other settings pages.

Everything in the sheet persists via DataStore immediately on change. Close by swiping down, tapping scrim, or the sheet’s close affordance.

## 9. Lyrics & Chapters modules

### 9.1 Lyrics

Opened from the top-bar quote button. Fullscreen module:

- Top bar: close (×), immersive-eye toggle, mute. **Do not add** translation/download/Auto-dropdown/mic/waveform/pencil/heart controls.
- Left column = the player column (§7 without the bottom-pinned row duplicate), right = synced reader. Immersive hides the player column (reader full-width).
- Rendering: active line sharp/white/bold; distance `d` → blur ≈ `d × 2dp`, alpha `max(0.2, 1 − 0.16·d)`; **no color highlight**. Auto-scroll to active line (centered); tap line → seek. Word-level highlight when word timings exist.
- Parsers: LRC incl. enhanced word tags `<mm:ss.xx>` (strip from text, keep timings; bracket-less word-tag lines timed by first word); TTML clock (`HH:MM:SS.mmm`, `MM:SS.mmm`) and offset (`75s`, `1.5m`, `500ms`) times with word `<span>` timings flattened into lines. Line end = next start (last +8s).
- Source order: sidecar file → embedded tag → online lookup if implemented (cache per normalized `title|artist`; concurrent duplicates share one request; **never for `.m4b`**).
- Empty: centered *“No lyrics found for this track.”* No track: *“No Song Playing”* / UP NEXT *“No song”*.

### 9.2 Chapters (fork of Lyrics)

Opened from the top-bar “rotated exclamation” button. Same player column and transport as Lyrics/Player; reader replaced by the chapter list: ▶ (active) or number, title, **end timestamp `H:MM:SS`**, hairline separators. Active highlighted + auto-scrolled; tap seeks; optional per-chapter Loop button.

- Sources: embedded chapters where extractable (`chpl`/ffmetadata-style atoms; on Android use retriever chapter metadata where available and document limits), manual timestamp tracklists (`0:00 - Title - Artist` lines). **FLAC: extraction hard-disabled.**
- Show the **loading state** for the whole extraction: spinner + indeterminate bar + skeleton rows + *“Loading chapters… Finding chapters can take a while for large files.”* Never collapse to one whole-file chapter while extraction is pending — wait for it.
- Idle: title **“No Audiobook Playing”**; UP NEXT = **next chapter title** or **“No Chapter”**; the seek-row chapter line (§7.5) follows the same Name/Count preference.
- Audiobook loaded (`.m4b` or chapters present) → **hide the Lyrics top-bar button** (disabled/hidden consistently).

## 10. Playback engine behavior

- ExoPlayer behind `MediaSessionService`; UI via `MediaController`. Audio focus by ExoPlayer. Media Session handlers (play/pause/next/previous) wired to the same actions.
- **Shuffle:** random next, never repeats current.
- **Repeat cycle:** `off → repeat-all (bold) → repeat-one (bold + "1") → off`. Automatic end-of-track honors repeat-one; manual next ignores it. Repeat-all wraps; repeat-off stops at last track.
- **Speed:** cycle `0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2` (pill shows e.g. `1.0x`).
- **Sleep timer:** off → 5/10/15/30/45/60 min → end of track → end of chapter; pause + clear at the boundary.
- **Errors:** any media error while “playing” resets UI (`isPlaying=false`, paused icon, artwork stops) and shows one toast: *“This file could not be played (unsupported format/codec).”* `AbortError`-style interruptions (fast track skipping) retry once silently. Unplayable codecs the platform lacks (notably ALAC on stock Android): one clear message is acceptable; a local-transcode fallback is a stretch goal, not v1.

## 11. Audiobook bookmarks

- Applies to `.m4b` and long-form `.mp3`/`.m4a`, keyed by `fileName|size` in DataStore.
- Save during playback throttled (~10s deltas) + on pause/seek/end. Skip positions <5s. **Clear within the last ~2%** (margin scales: clamp 1s–15s) so finished books restart.
- Resume on load only inside margins (> start margin, < duration − end margin), seeking there with toast *“Resumed at H:MM:SS”*. Track the started file explicitly so pause-saves target the right book even mid-track-change.
- Manual bookmarks from the More sheet (§8.1) share this store (multiple per book; auto-resume is the latest auto position).

## 12. Tests (required)

Unit tests (no Android runtime needed):

1. Filename parser: `01 - Sia - Snowman.flac` → (1, "Sia", "Snowman"); plain names fall back.
2. Cover ranking: `cover` beats `random`; preferred order cover < folder < … < other.
3. Enhanced LRC: `[00:52.21]<00:52.21>Dolls <00:52.72>that'll … <00:53.92>walk` → clean text, 52.21s start, per-word timings.
4. TTML: clock + offset times (`00:00:05.000`, `01:02.500`, `75s`, `1.5m`).
5. Timestamp tracklist → chapters with ends attached; `H:MM:SS` formatting (`25112s → 6:58:32`).
6. Bookmark thresholds: no save <5s; cleared near end; resume only inside margins (scaled margins included).
7. Repeat cycle order; shuffle-never-current; queue reorder index fixup.

One instrumented smoke test: launch → import sample folder → play → assert playing state.

## 13. Acceptance criteria (manual QA — record results in your summary)

1. `./gradlew assembleDebug` succeeds from a clean clone; `./gradlew testDebugUnitTest` green.
2. Fresh install → Library empty state → Import (files and folder both work, persist across relaunch without re-picking).
3. Import `01 - Artist - Song.*` + `.lrc`/`.ttml` sidecars + `cover.jpg`: album sorted 01→, sidecars attached to the right tracks, folder cover shows; track in another folder gets no cover.
4. Play an ALAC `.m4a`: clear unsupported message, UI recovers to paused — never stuck “playing”.
5. Player: chapter line under the seek bar shows the name; flip Display → Count and it shows `Chapter 32 of 250`; cover shape Circle/Square both render correctly; no volume slider anywhere; secondary controls sit above the gesture/nav bar.
6. ±30s, speed/sleep/repeat cycles (badge “1” only in repeat-one); sleep pauses at end-of-chapter.
7. Load an `.m4b` with chapters: rows show `H:MM:SS` ends, active follows playback, Lyrics button hidden, UP NEXT = next chapter / “No Chapter”.
8. More sheet from the player: add a bookmark, tap it to jump, delete it; queue reorder by grip works; shuffle/repeat toggles apply.
9. Kill + relaunch mid-book: resumes at bookmark with toast.
10. Import a `.aax`: DRM message, never queued.
11. No Settings destination and no standalone Up Next screen exist in navigation.

## 14. Out of scope for v1

Video export, YouTube, cloud/accounts/telemetry, iOS/desktop, Wear/TV, true Apple-Books bookmark sync (local resume is the feature), drag-and-drop import (desktop-only).

## 15. Licensing

Ship a GPL-3.0 `LICENSE` file. This is an independent implementation from this spec; do not copy code from any existing player repo.
