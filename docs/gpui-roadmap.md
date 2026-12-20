# GPUI Desktop App — Standalone Build Spec (BluePeak Vinyl Player)

> **For the receiving AI:** You do **not** have access to the original project files. Everything you need is in this document. Build a brand-new Rust/GPUI desktop app in an empty directory, following this spec exactly. Feature *behavior* is fully specified below; derive all rendering yourself. When a detail is ambiguous, choose the simpler option and note the deviation.

---

## 0. Known platform gotchas (read first — these cost real build time)

1. **GPUI 0.3.0 on stable Rust (debug builds fail):** `gpui-macros 0.3.0` compiles its inspector module under `debug_assertions` and uses the nightly-only `str::trim_prefix` on `char` (`derive_inspector_reflection.rs:169`) → `error[E0658] use of unstable library feature trim_prefix_suffix` on stable. **Workaround that works:** build/test with `--release` (the module is `#[cfg(any(feature = "inspector", debug_assertions))]`). For debug iteration you would need a nightly toolchain (`rust-toolchain.toml` with `nightly`) or a `[patch]` of gpui-macros. Plan CI accordingly: **ship and test `--release`**.
2. **Crate name:** the platform crate on crates.io is **`gpui_platform`** (underscore), not `gpui-platform`. Version `0.3` pairs with `gpui = "0.3"`.
3. **Default features pull Wayland/X11 even on Windows** (default = font-kit, wayland, x11, windows-manifest) — harmless but slow to compile. If build time matters, disable defaults and enable only what your target needs.
4. Verify every API against the examples bundled in the crate (`hello_world.rs`, `scrollable.rs`, `drag_drop.rs`, `input.rs` in the gpui 0.3.0 registry source) before writing code — GPUI 0.3 differs from older docs/blog posts.

## 1. What you are building

**BluePeak Vinyl Player** — native desktop app in **GPUI** (Zed's GPU-accelerated Rust UI framework). **Library-first** UX (see §5): import files/albums from one obvious place, tap to listen, no separate Settings page and no separate Up Next screen. Dark, cinematic vinyl-player UI: circular (or selectable square) cover art on the player, seek bar with a chapter status line directly beneath it, fullscreen synced-lyrics module with distance-blur, a Chapters module fork for audiobooks, bookmarks, and a Video Creator export (Phase 4).

No webview. Everything drawn natively. Local-first, offline-capable, no accounts/telemetry.

## 2. Pinned stack

| Layer | Choice |
|---|---|
| Language | Rust (edition 2021), stable toolchain for releases (see §0.1) |
| UI | `gpui = "0.3"`, `gpui_platform = "0.3"` |
| Audio engine | `rodio = "0.20"` behind a `PlayerEngine` trait (swap-in platform backends allowed: Media Foundation / AVFoundation / GStreamer) |
| Tags/cover | `lofty` (ID3/MP4/Vorbis/FLAC) |
| File dialogs | `rfd` (native file/folder pickers) |
| Async/runtime | GPUI executor + `tokio` only where needed (lyrics HTTP, transcode subprocess) |
| HTTP (lyrics lookup) | `reqwest` (rustls) |
| Packaging | `cargo-bundle` (macOS .app, Windows MSI via WiX); AppImage for Linux |
| Tests | `cargo test --release` unit tests for parsers/logic (see §0.1 for why release) |

`Cargo.toml` starting point:

```toml
[package]
name = "bluepeak-vinyl-player"
version = "1.0.0"
edition = "2021"
license = "GPL-3.0-only"

[[bin]]
name = "bluepeak-vinyl-player"
path = "src/main.rs"

[dependencies]
gpui = "0.3"
gpui_platform = "0.3"
rodio = "0.20"
# add as phases land: lofty, rfd, reqwest, tokio

[profile.release]
opt-level = 3
```

GPUI 0.3 entry pattern (verified against bundled examples):

```rust
use gpui::{div, prelude::*, App, Bounds, Context, Window, WindowBounds, WindowOptions, px, size};
use gpui_platform::application;

fn main() {
    application().run(|cx: &mut App| {
        let bounds = Bounds::centered(None, size(px(1100.0), px(720.0)), cx);
        cx.open_window(
            WindowOptions { window_bounds: Some(WindowBounds::Windowed(bounds)), ..Default::default() },
            |_, cx| cx.new(|_| PlayerView::new()),
        ).detach_and_log_err(cx);
        cx.activate(true);
    });
}
```

Useful builders (verified): `div().flex().flex_col().gap_3().bg(rgb(0x…)).text_xl().text_color(...)`, `.id("…")` + `.overflow_scroll()` for scroll containers, `.on_click(cx.listener(|this, _, _, cx| { … }))` for handlers, `.when(cond, |d| …)` for conditionals, `cx.notify()` to re-render. Single-text-input widgets are **not** built-in in 0.3 — the bundled `input.rs` example is a full custom handler; budget for a minimal text field or reuse that example.

## 3. Theme tokens (use verbatim)

Dark appearance (default). Map these CSS custom-property values into a Rust `Theme` struct of `Rgba` constants:

```
--clr-bg-deep:        #0d1b2a
--clr-bg-surface:     #1b263b
--clr-accent:         hsl(210, 80%, 55%)
--clr-accent-glow:    hsla(210, 80%, 55%, 0.35)
--clr-text:           rgba(255,255,255,0.92)
--clr-text-muted:     rgba(255,255,255,0.5)
--clr-glass:          rgba(255,255,255,0.07)
--clr-border:         rgba(255,255,255,0.12)
--clr-surface:        rgba(18,28,48,0.92)
--clr-surface-solid:  #101a2c
--clr-input-bg:       rgba(255,255,255,0.09)
--clr-workspace:      #0b101c
--radius-sm: 8px   --radius-md: 14px   --radius-pill: 999px
--transition-fast: all 0.18s cubic-bezier(0.4, 0, 0.2, 1)
--transition-med:  all 0.3s  cubic-bezier(0.4, 0, 0.2, 1)
```

Body background: radial gradient `ellipse at 30% 20%, #1b2d4a → bg-deep 65%`. Font stack: `'SF Pro', -apple-system, 'Segoe UI', Roboto, sans-serif` (fall back gracefully per OS).

## 4. Project structure

```
desktop/
  Cargo.toml
  src/
    main.rs        # entry, window, root view routing
    theme.rs       # §3 tokens + text styles
    track.rs       # Track model + filename parser + extension sets
    library.rs     # file/folder import, sidecar matching, cover preference
    engine.rs      # PlayerEngine trait + rodio implementation
    queue.rs       # queue state, reorder/remove, navigation logic
    lyrics.rs      # LRC/TTML parsers, word timings, lookup cache
    chapters.rs    # chapter model, extraction, timestamp tracklists
    bookmarks.rs   # audiobook resume persistence
    export.rs      # (Phase 4) composer + FFmpeg export
    views/
      library.rs   # home: Albums / Audiobooks / Songs (§5)
      player.rs    # focused listening view (§7)
      more_sheet.rs# bookmarks/queue/playback/display (§8)
      lyrics.rs    # fullscreen lyrics module (§9.1)
      chapters.rs  # chapters module, fork of lyrics (§9.2)
      video_creator.rs  # Phase 4
```

## 5. Navigation model (library-first — important)

- **Library is the home/default destination.** There is **no separate Settings page** and **no separate Up Next/Playlist screen**.
- **Every top-level view shares one top bar:**
  - Left: **app icon only** (vinyl-disc mark in a rounded squircle). Do **not** render the wordmark “BluePeak Vinyl Player” in the top bar.
  - Right, exactly three icon buttons in order:
    1. **Lyrics** — quotation-mark icon: two comma-shaped quote marks (the “66 / 99” pair). Draw two filled comma paths; content description `Lyrics`.
    2. **Chapters** — **three exclamation marks rotated 90° clockwise** (marks point right: short horizontal stroke, dot at the right end; three stacked). Custom path; do not substitute a generic list icon if avoidable. Content description `Chapters`.
    3. **More** — vertical ellipsis; opens the More sheet (§8). Content description `More options`.
- **Library screen:** prominent **Import** button (opens the unified Load dialog, §9.5 semantics) + empty-state import CTA; **Albums** grid (artwork → album title → artist → track count; tap opens the album's track list); **Audiobooks** wide cards below (cover, title, author, progress `Chapter 32 of 250 · 14h left`, resume affordance — whole card resumes); **Songs** list (thumb, title, `♫ Artist`, duration). Empty sections hidden.
- Tapping a song/album/audiobook plays it and opens **Player**. `Audiobook` classification: `.m4b`, or has chapters, or duration ≥ 20 min (named constant).
- **Player** is the focused listening view (§7). **Lyrics** and **Chapters** are modules opened from the top bar (§9). The **More sheet** (§8) holds bookmarks, queue, playback options, and display prefs — replacing both Settings page and Up Next screen.

## 6. Data model & import rules

```rust
struct Track {
    path: PathBuf,
    title: String,
    artist: Option<String>,
    album: Option<String>,
    track_number: Option<u32>,
    folder: Option<String>,        // relative dir, lowercase
    lyrics_file: Option<PathBuf>,  // attached sidecar
    cover_file: Option<PathBuf>,   // attached folder image
    duration_secs: Option<f64>,
}
```

**Filename parse** (`01 - Artist - Song Name.ext`, any extension): split base name on `" - "` (max 3 parts); if part 1 parses as integer → track number, part 2 → artist, part 3 → title. Fallback: title = base name. Embedded tags override parsed fields. Folder imports **sort by (track number, title)**. Queue subtitle: `♫ Artist`, else `Audio`/`Video`.

**Accepted extensions** (accept by extension; probe decode capability per file):

- Audio: `mp3 mp2 mp1 m4a m4b aac alac flac wav rf64 aiff aif ogg oga mogg opus wma ac3 ape wv tta mpc qoa amr 3ga au awb act dss dvf gsm iklax mmf msv nmf ra rm mid midi mod s3m xm it voc vox 8svx sln`
- Video: `mp4 m4v mkv mov movpkg webm avi wmv ts mts m2ts vob mpg mpeg m1v m2v ogv flv f4v swf 3gp 3g2 asf rmvb divx xvid amv bik nsv dvr-ms wtv mka mks`
- **Reject with specific message:** `.aa` `.aax` `.m4p` (DRM) → *“DRM-protected file(s) can't be played (name). Audible/Apple DRM only plays in its own app.”*; `.raw` `.cda` (headerless) → generic unsupported.
- Duplicate guard: same relative path + size already queued → skip.

**Sidecars (attach during import, in priority order):**

1. Lyrics (`.lrc .txt .srt .vtt .ass .ssa .ttml`): **full relative path** match (same folder + same base name, case-insensitive, extension stripped) → bare base name → lone lyric file to a single track / to the currently playing track (toast *“Lyrics added to the current track”*, playback uninterrupted).
2. Covers: any image (`jpg jpeg png gif webp bmp avif svg`, or `image/*`) in the same folder. Preferred base names win, in order: `cover, folder, front, album, artwork, art`; otherwise any image. Applied only when a track has **no embedded art** (embedded wins). A lone image imported alone becomes the current track's cover (*“Album cover updated”*).

## 7. Player screen

Layout top-to-bottom (top bar per §5):

1. **Artwork:** centered, ~320–420px. **Circle by default** (vinyl disc, thin rim ring); **square** (24px radius) selectable via More → Display → Cover shape (§8). Source order: embedded → folder cover sidecar → bundled vinyl fallback. Slow spin while playing (respect reduced-motion).
2. Title (bold ~22px) + artist/author (muted) + format badge (small outlined chip, uppercase extension) when known.
3. **Seek/progress row:** elapsed left, thin slider (chapter ticks if chapters exist), total right. Scrubbing seeks.
4. **Chapter status line — directly below the seek row** (audiobooks only; hidden for plain songs): default = **chapter name** (e.g. `Chapter 9 — The Word for World Is Forever`); when Display preference = Count, shows **`Chapter 32 of 250`**. Preference lives in More → Display (§8) — there is no Settings page.
5. **Primary transport:** Previous · **−30s** (circular-arrow + centered “30”) · big white circular **Play/Pause** (dark icon) · **+30s** · Next. ±30s clamped to `[0, duration]`.
6. **Secondary controls pinned near the bottom** of the window (respect OS safe areas / taskbar): **Speed** pill (`1.0x`, cycles 0.25–2×), **Sleep** pill (moon; shows preset label when active), **Repeat** (loop icon; active = accent; repeat-one adds “1” badge), **Bookmark** (adds a bookmark at the current position).
7. **No volume slider anywhere** — system/media-key volume only. Shuffle lives in More → Playback, not the primary row.

## 8. More sheet (replaces Settings page + Up Next screen)

Opened by the top-bar **More (⋮)** button. A sheet covering the **lower** portion of the window; artwork, title, seek row, and transport stay visible above it. Sections in order:

1. **Bookmarks**
   - “Add bookmark” (at current position; toast *“Bookmark added at H:MM:SS”*).
   - List for the current book: `H:MM:SS`, chapter label if known, delete (✕); tap seeks. Auto-resume entries marked `Resume`.
2. **Playback**
   - **Repeat this song** toggle (repeat-one; transport button cycles off→all→one).
   - **Shuffle** toggle.
   - **Speed** row (current value, cycles).
   - **Sleep timer** row (current preset).
3. **Display**
   - **Chapter label**: segmented `Name` | `Chapter 32 of 250` (count). Persisted.
   - **Cover shape**: segmented `Circle` | `Square`. Persisted. Default Circle.
4. **Queue**
   - Scrollable list with its own scrollbar: **grip-drag reorder** (drag starts at grip; row moves live; playlist + current index fixed up; post-drag click suppressed), zero-padded number, title + `♫ Artist`, duration, ✕ remove. Header `COMING UP` + remaining count/total. Opening scrolls the playing row into view; mere re-renders must not yank scroll.
5. **About** (optional one-liner): version.

All changes persist immediately (app-data JSON/settings file is fine).

## 9. Lyrics, Chapters, Load dialog

### 9.1 Lyrics module

Top bar: close (×), immersive-eye toggle, mute. **Excluded controls (do not add):** translation, download, Auto dropdown, microphone, waveform, edit/pencil, heart/favorite.

Layout: left player column (§7 without duplicating the bottom-pinned row — keep speed/sleep pills there once), right synced reader. Immersive hides the player column.

Parsers: LRC line regex `\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?]\s*(.*)$`; enhanced word tags `<mm:ss.xx>` stripped from text, kept per-word (bracket-less word-tag lines timed by first word); line end = next start (last +8s); word end = next word start. TTML `<p begin end>`: clock (`HH:MM:SS.mmm`, `MM:SS.mmm`) and offset (`75s`, `1.5m`, `500ms`, `2h`, bare seconds) times; word `<span>` timings kept; text flattened/collapsed. Non-TTML falls through to LRC.

Source order: sidecar → embedded tag → online lookup if implemented (lrc.red-compatible: search title/artist, fetch TTML by ISRC; **cache per normalized `title|artist` so repeat-one never re-searches**; concurrent duplicates share one request). **`.m4b`: lookup hard-disabled.**

Rendering: active line sharp/white/bold; distance `d` → blur ≈ `d` steps (tune visually; near slightly blurred, far heavily) and opacity `max(0.2, 1 − 0.16·d)`; **no color highlight**. Auto-scroll active line to center; click line seeks. Per-word highlight in the active line when word timings exist.

Empty states: no lyrics → centered *“No lyrics found for this track.”*; no track → *“No Song Playing”* / UP NEXT *“No song”*.

### 9.2 Chapters module (fork of Lyrics)

Opened from the top-bar rotated-exclamation button. Same player column and transport as Lyrics/Player (plus the bottom-pinned secondary row per §7.6); reader replaced by the chapter list: ▶ (active) or number, title, **end timestamp `H:MM:SS`**, hairline separators. Active highlighted + auto-scrolled; tap seeks; optional per-chapter Loop button (loop-to-chapter mode).

- Sources: embedded atoms (`chpl` in MP4/M4B via `mp4parse` or lofty chapter data; ffmetadata-style extraction where applicable), manual timestamp tracklists (`0:00 - Title - Artist` lines). **FLAC: extraction hard-disabled** (list stays empty; never run extraction).
- **Loading state** for the whole extraction: spinner + indeterminate bar + skeleton rows + *“Loading chapters… Finding chapters can take a while for large files.”* Exports/preview must **wait for pending extraction** and expand the owning file's chapters — never collapse to one whole-file chapter.
- Idle: title **“No Audiobook Playing”**; UP NEXT = **next chapter title** or **“No Chapter”**; the seek-row chapter line (§7.4) follows the Name/Count preference.
- Audiobook loaded (`.m4b` or chapters present) → **hide the Lyrics top-bar button**.

### 9.3 Load dialog (unified)

One **Load** dialog (title exactly “Load”): `IMPORT` eyebrow + round close top-right; subtitle *“Choose where you want to load content from.”* Body: **01 / FILES** card with dashed drop-zone (upload badge, “Drag and drop files”, primary **Browse files →**), **02 / URL** card (link-icon input + **Load URL** button; hint: direct links, MP3/FLAC/YouTube all work), **03 / FOLDER** card (folder badge, “Load a folder”, **Choose folder →**). Footer: right-aligned **Cancel**. Native file/folder pickers (`rfd`) behind the browse buttons; drag-and-drop of files **or folders** onto the window/drop-zone imports recursively (same rules as §6). Narrow windows: cards stack.

## 10. Playback engine

Trait first (implement with rodio; platform backends allowed behind the same trait):

```rust
trait PlayerEngine {
    fn load(&mut self, path: &Path) -> Result<(), EngineError>;
    fn play(&mut self); fn pause(&mut self);
    fn seek(&mut self, pos: Duration);
    fn position(&self) -> Duration; fn duration(&self) -> Option<Duration>;
    fn set_volume(&mut self, v: f32); fn set_speed(&mut self, s: f32);
    fn is_playing(&self) -> bool;
}
```

Semantics: shuffle (random next, never current); repeat cycle `Off → All (bold) → One (bold + "1") → Off` (auto end-of-track honors repeat-one, manual next ignores it; repeat-all wraps, repeat-off stops at last track); ±30s clamped; previous restarts if >3s in; speed cycle `0.25…2`; sleep presets off → 5/10/15/30/45/60 min → end of track → **end of chapter** (pause + clear at boundary); media keys/OS session wired to the same actions.

**Unsupported codecs:** sniff MP4-family containers for sample-entry tags (`alac`, `mp4a`, `ec-3`, `ac-3`) in a bounded head/tail chunk (latin1); a codec is unplayable only if the platform also can't decode it. ALAC on Windows is canonical → **transcode fallback**: bundled/system `ffmpeg -i in -map 0:a:0 -map_metadata 0 -c:a aac -b:a 256k -f mp4 out.m4a`, play the result (tags/lyrics/cover carry over). If FFmpeg is unavailable, show one clear message. **Any engine error while “playing” must reset UI** (paused icon, artwork stops, no stuck playing state); interrupted-play aborts retry once silently.

## 11. Audiobook bookmarks

For `.m4b` and long `.mp3`/`.m4a`, keyed by `fileName|size`: save throttled ~10s during playback + on pause/seek/end; skip <5s; **clear within last ~2%** (margin scales 1s–15s) so finished books restart; resume on load only inside margins with toast *“Resumed at H:MM:SS”*. Track the started file explicitly so pause-saves hit the right book. Manual bookmarks (§8.1) share the store.

## 12. Video Creator & export (Phase 4)

- Layouts: side-by-side, centered, playlist-panel, minimal, plus thumbnail mode for theme cards. Element toggles: collection title, song title, artist, artwork, chapter number/title/timestamps/list, current/total time, progress bar, **lyrics line (opt-in, off by default)**, vinyl, tonearm, animations, attribution (**off by default**).
- **Lyrics overlay:** centered sing-along line pill near the bottom from timed lyrics (auto-shrinking font to fit ~86% width), only when the element is enabled.
- **Timeline chapters:** a single file with internal chapters expands to those chapters in the output (never one blob chapter); wait for pending extraction. Multi-track stays per-track.
- **Engines:** (1) **Local FFmpeg primary** — pipe rendered frames (JPEG image2pipe) + audio to bundled/system `ffmpeg` (libx264 ultrafast/CRF23/2 threads + AAC 160k, faststart MP4) written to disk; (2) hardware encode **opt-in only** with a crash warning (some GPU drivers freeze the PC). Encoder errors abort cleanly with a toast; keep queues shallow.
- Theme library format-compatible with the web app (JSON themes, favourites, custom editor) — hard requirement.

## 13. Settings (in More sheet / app prefs — no Settings page)

Show local video · Show lyric player · Show chapters · Holiday music · Interface appearance (dark/light/auto) · Background blur · **Liquid Glass** toggle (glassmorphism layer; **off by default**, persisted) · UI scale 80–120% · Loop playback (off/all tracks/this track/current chapter) · Language (default English; localization is a stretch goal). Chapter-label and cover-shape preferences live in More → Display (§8), not here.

## 14. Phased delivery & exit criteria

- **P0 Foundation:** compiles `--release` on Windows/macOS/Linux; themed window; nav between empty pages; fonts load. *Done when:* app launches and navigates.
- **P1 Playback core:** import (§6), tags/cover, Library (§5), Player (§7), More sheet queue/playback (§8), unsupported-codec transcode fallback, media keys. *Done when:* folder import queues in album order, ALAC plays (transcoded) on Windows, grip-drag reorder works.
- **P2 Lyrics:** §9.1 complete. *Done when:* sidecar folder shows karaoke auto-scroll matching reference behavior.
- **P3 Chapters + bookmarks:** §9.2 + §11 complete. *Done when:* 20-chapter M4B shows H:MM:SS ends, active tracks playback, resume survives relaunch.
- **P4 Video Creator:** §12. *Done when:* 10-chapter export with lyrics overlay shows all 10 chapters; hardware path off by default.
- **P5 Polish:** §13 + a11y labels on all controls; packaging/signing notes.

## 15. Tests

`cargo test --release` must cover: filename parser (numbered/plain), cover ranking, enhanced-LRC word parsing, TTML clock/offset parsing, timestamp tracklist → ends, `H:MM:SS` formatting, bookmark thresholds (scaled margins), repeat cycle order, shuffle-never-current, queue reorder index fixup, internal-chapter expansion math.

## 16. Out of scope

YouTube playback/import (web-only surface), cloud rendering/accounts/telemetry, rewriting the web app (it remains the reference implementation and the self-hostable deployment). Local-first and offline-capable throughout.
