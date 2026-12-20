# GPUI Desktop App — Standalone Build Spec (BluePeak Vinyl Player)

> **For the receiving AI:** You do **not** have access to the original project files. Everything you need is in this document. Build a brand-new Rust/GPUI desktop app in an empty directory, following this spec exactly. Feature *behavior* is fully specified below (it mirrors an existing web player); derive all rendering yourself. When a detail is ambiguous, choose the simpler option and note the deviation.

---

## 0. Known platform gotchas (read first — these cost real build time)

1. **GPUI 0.3.0 on stable Rust (debug builds fail):** `gpui-macros 0.3.0` compiles its inspector module under `debug_assertions` and uses the nightly-only `str::trim_prefix` on `char` (`derive_inspector_reflection.rs:169`) → `error[E0658] use of unstable library feature trim_prefix_suffix` on stable. **Workaround that works:** build/test with `--release` (the module is `#[cfg(any(feature = "inspector", debug_assertions))]`). For debug iteration you would need a nightly toolchain (`rust-toolchain.toml` with `nightly`) or a `[patch]` of gpui-macros. Plan CI accordingly: **ship and test `--release`**.
2. **Crate name:** the platform crate on crates.io is **`gpui_platform`** (underscore), not `gpui-platform`. Version `0.3` pairs with `gpui = "0.3"`.
3. **Default features pull Wayland/X11 even on Windows** (`gpu_platform` default = font-kit, wayland, x11, windows-manifest) — harmless but slow to compile. If build time matters, disable defaults and enable only what your target needs.
4. Verify every API against the examples bundled in the crate (`hello_world.rs`, `scrollable.rs`, `drag_drop.rs`, `input.rs` in the gpui 0.3.0 registry source) before writing code — GPUI 0.3 differs from older docs/blog posts.

## 1. What you are building

**BluePeak Vinyl Player** — native desktop app in **GPUI** (Zed's GPU-accelerated Rust UI framework), matching an existing web player's feature set. Dark, cinematic vinyl-player UI: large circular album artwork, fullscreen synced lyrics with distance-blur, separate Chapters module for audiobooks, fullscreen "Up next" playlist with drag-reorder, and a Video Creator that exports animated vinyl videos (secondary; see Phase 4).

No webview. Everything is drawn natively. Local-first, offline-capable, no accounts/telemetry.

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

Useful builders (verified): `div().flex().flex_col().gap_3().bg(rgb(0x…)).text_xl().text_color(...)`, `.id("…")` + `.overflow_scroll()` for scroll containers, `.on_click(cx.listener(|this, _, _, cx| { … }))` for handlers, `.when(cond, |d| …)` for conditionals, `cx.notify()` to re-render.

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
    library.rs     # folder/file import, sidecar matching, cover preference
    engine.rs      # PlayerEngine trait + rodio implementation
    queue.rs       # queue state, reorder/remove, navigation logic
    lyrics.rs      # LRC/TTML parsers, word timings, lookup cache
    chapters.rs    # chapter model, extraction, timestamp tracklists
    bookmarks.rs   # audiobook resume persistence
    export.rs      # (Phase 4) composer + FFmpeg export
    views/
      player.rs    # home/player page
      playlist.rs  # "Up next" full-screen list
      lyrics.rs    # fullscreen lyrics module
      chapters.rs  # chapters module (fork of lyrics)
      video_creator.rs  # Phase 4
      settings.rs  # Phase 5
  tests/ (or #[cfg(test)] modules)
```

## 5. Data model & filename rules

```rust
struct Track {
    path: PathBuf,
    title: String,
    artist: Option<String>,
    track_number: Option<u32>,
    folder: Option<String>,        // relative dir, lowercase
    lyrics_file: Option<PathBuf>,  // attached sidecar
    cover_file: Option<PathBuf>,   // attached folder image
    duration_secs: Option<f64>,
}
```

**Filename parse** (`01 - Artist - Song Name.ext`, any extension): split base name on `" - "` (max 3 parts); if part 1 parses as integer → track_number, part 2 → artist, part 3 → title. Fallback: title = base name. Folder imports **sort by (track_number, title)**. Embedded tags (lofty) override parsed title/artist when present. Queue subtitle: `♫ Artist`, else `Audio`/`Video`.

**Accepted extensions** (accept by extension; playback capability probed per file):

- Audio: `mp3 mp2 mp1 m4a m4b aac alac flac wav rf64 aiff aif ogg oga mogg opus wma ac3 ape wv tta mpc qoa amr 3ga au awb act dss dvf gsm iklax mmf msv nmf ra rm mid midi mod s3m xm it voc vox 8svx sln`
- Video: `mp4 m4v mkv mov movpkg webm avi wmv ts mts m2ts vob mpg mpeg m1v m2v ogv flv f4v swf 3gp 3g2 asf rmvb divx xvid amv bik nsv dvr-ms wtv mka mks`
- **Reject with specific message:** `.aa` `.aax` `.m4p` (DRM) → *"DRM-protected file(s) can't be played (name). Audible/Apple DRM only plays in its own app."*; `.raw` `.cda` (headerless) → generic unsupported.
- Duplicate guard: same relative path + size already queued → skip.

**Sidecar matching (per import batch):**
1. Lyrics (`.lrc .txt .srt .vtt .ass .ssa .ttml`): match by **full relative path** (same folder + same base name, case-insensitive, extension stripped) → bare base name → lone lyric file to a single track / to the currently playing track (toast *"Lyrics added to the current track"*, playback uninterrupted).
2. Covers: any image (`jpg jpeg png gif webp bmp avif svg` or `image/*`) in the same folder; preferred base names win in order `cover, folder, front, album, artwork, art`, else any image. Applied only when the track has **no embedded art** (embedded wins). A lone image dropped alone becomes the current track's cover (*"Album cover updated"*).

## 6. Playback engine

Trait (implement with rodio first; swap platform backends behind it later):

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

**Unsupported-codec handling (learned the hard way):** sniff MP4-family containers for sample-entry tags (`alac`, `mp4a`, `ec-3`, `ac-3`) in a bounded head/tail chunk as latin1; a codec counts as unplayable only if the platform also can't decode it. ALAC on Windows is the canonical case → **transcode fallback**: run bundled/system `ffmpeg -i in -map 0:a:0 -map_metadata 0 -c:a aac -b:a 256k -f mp4 out.m4a`, play the result, keep tags/lyrics/cover. If FFmpeg is unavailable, show one clear message and reset UI to paused — never leave a stuck "playing" state (any engine error must clear `isPlaying`, stop artwork spin, fix the play icon).

**Transport semantics:**

- Shuffle: random next, never the current track.
- Repeat cycle: `Off → All (bold) → One (bold + "1" badge) → Off`. Automatic end-of-track honors repeat-one; manual next ignores it. Repeat-all wraps; repeat-off stops at last track (paused icon).
- ±30s seek clamped to `[0, duration]`; previous = restart if >3s in, else previous track.
- Speed cycle: `0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2`.
- Sleep timer cycle: off → 5/10/15/30/45/60 min → end of track → **end of chapter**; pause + auto-clear at the boundary. Pill labels: `5m…60m`, `End`, `Ch. end`.
- Volume slider + mute toggle (remembers prior volume). Media keys/OS media session (souvlaki or platform APIs) wired to the same actions.

## 7. Lyrics

**Parsers:**

- **LRC:** `^\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?]\s*(.*)$`. Enhanced word tags `<mm:ss.xx>`: stripped from text, kept as word timings; bracket-less lines starting with a word tag are timed by their first word. Line end = next line start (last +8s); word end = next word start.
- **TTML:** parse `<p begin end>` (manual XML scan or an XML crate); times are clock (`HH:MM:SS.mmm`, `MM:SS.mmm`) or offsets (`75s`, `1.5m`, `500ms`, `2h`, bare seconds). Word `<span begin end>` timings kept; line text flattened/collapsed.
- **Source order:** sidecar → embedded tag → online lookup (implement an lrc.red-compatible client: search by title/artist, fetch TTML by ISRC; **cache per normalized `title|artist` key so repeat-one never re-searches**; concurrent identical lookups share one request). **`.m4b`: lookup hard-disabled.**

**Rendering (the centerpiece):** active line sharp/white/bold; distance `d` from active → blur radius ≈ `d` steps and opacity `max(0.2, 1 − 0.16·d)` (sample the web values and tune visually — near lines slightly blurred, far lines heavy). No color highlight. Auto-scroll active line to center; click line → seek. Word-level highlight within the active line when word timings exist.

**Empty states:** no lyrics → centered *"No lyrics found for this track."* in the reader; no track → title *"No Song Playing"*, UP NEXT *"No song"*.

## 8. Chapters + bookmarks

- Chapter model: `(index, title, startMs, endMs)`; end = next start, last = duration. Display **end timestamps as `H:MM:SS`** (e.g. `6:58:32`); transport times may use `M:SS` except in this module, where elapsed/total are also `H:MM:SS`.
- Sources: embedded atoms (`chpl` in MP4/M4B via `mp4parse` or lofty chapter data), manual timestamp tracklists (`0:00 - Title - Artist` per line), sidecar playlists. **FLAC: extraction hard-disabled** (list stays empty; no FFmpeg run).
- **Loading state:** extraction is slow (FFmpeg metadata pass). Show spinner + indeterminate bar + skeleton rows + *"Loading chapters… Finding chapters can take a while for large files."* for the whole duration. **Exports/preview must wait for pending extraction** and expand the owning file's chapters — never collapse to one whole-file chapter.
- Active chapter follows playback position; rows auto-scroll; tap seeks. Per-chapter Loop button sets loop-to-chapter mode.
- Idle: title **"No Audiobook Playing"**; UP NEXT = **next chapter title** or **"No Chapter"**. Audiobook loaded (`.m4b` or chapters present) → **hide the Lyrics nav item**.
- Chapters module layout = lyrics module fork (same player column) with the reader replaced by the chapter list; transport additionally shows **−30s/+30s flanking play**, speed pill, sleep pill.

**Bookmarks:** for `.m4b` and long `.mp3`/`.m4a`, persist position keyed by `fileName|size` (JSON file in the app-data dir is fine): save throttled ~10s during playback + on pause/seek/end; skip <5s; **clear within last ~2% (1–15s scaled)** so finished books restart; resume on load only inside margins, toast *"Resumed at H:MM:SS"*.

## 9. Screens / navigation

Top glass nav: **Player · Playlist · Settings · Lyrics · Chapters** (Lyrics hidden for audiobooks, §8). Keyboard: space play/pause, ←/→ ∓10s (or ±30s to match buttons — pick one and document), ↑/↓ volume.

### 9.1 Player (home)

Centered column: circular artwork (~320–420px, thin rim, embedded → folder cover → bundled vinyl fallback), title (bold ~22px) + artist (muted), format badge (uppercase extension in small outlined chip) when known, `UP NEXT` label + next-track line, progress row (elapsed left / total right, thin 4px track, white fill), transport row (shuffle, previous, −30, big white circular play/pause, next, +30, repeat with optional "1" badge) at ~400px wide, bottom row: speed pill, sleep pill, spacer, chapters button, volume icon + slider. Also a slim **Load** entry point (menu/button) opening the unified load dialog (§9.5).

### 9.2 Lyrics (fullscreen module)

Top bar: close (×), immersive-eye toggle, mute. Left player column as §9.1 (plus badge); right synced-lyrics reader (§7). Immersive hides the player column. **Excluded controls (do not add):** translation, download, Auto dropdown, microphone, waveform, edit/pencil, heart/favorite.

### 9.3 Chapters

Lyrics fork (§8): player column + chapter list reader; top bar close/eye/mute; −30/+30 flanking play; speed + sleep pills in the bottom row.

### 9.4 Playlist — "Up next" (full-screen takeover)

Opens covering the **whole window** (slides up). `PLAYBACK` eyebrow (accent, letterspaced) + round close; big **"Up next"** title; subtitle *"See what's playing and what's coming up."* Now-playing card: waveform badge, `NOW PLAYING` label, title + artist + duration. `COMING UP` heading + right-aligned `N tracks · total`. List in a bordered rounded card with **its own scrollbar**: grip handle, zero-padded number, title + artist subtitle, right-aligned duration, ✕ remove; hairline separators. **Grip-drag reorder** (drag starts at the grip only; row moves live on drop; playlist + current index fixed up; post-drag click suppressed). Footer: *"Drag tracks to change their order."* + accent **Add tracks** button. Auto-scroll playing row into view on open/track-change (not on mere re-renders).

### 9.5 Load dialog (unified)

Single **Load** dialog (title exactly "Load"): `IMPORT` eyebrow + round close top-right, subtitle *"Choose where you want to load content from."* Body: **01 / FILES** card with dashed drop-zone (upload badge, "Drag and drop files", primary **Browse files →**), **02 / URL** card (link-icon input + **Load URL** button, hint about direct links/YouTube), **03 / FOLDER** card (folder badge, "Load a folder", **Choose folder →**). Footer: right-aligned **Cancel**. Dragging files *or folders* onto the window or the drop-zone imports recursively (same rules as §5). Mobile/narrow: cards stack.

## 10. Video Creator & export (Phase 4)

- Layouts to port: side-by-side, centered, playlist-panel, minimal, plus thumbnail mode for theme cards. Elements toggles (collection title, song title, artist, artwork, chapter number/title/timestamps/list, current/total time, progress bar, vinyl, tonearm, animations, attribution) — **attribution off by default**.
- **Lyrics overlay element (opt-in, off by default):** sing-along line pill near the bottom, centered, auto-shrinking font to fit 86% width, semi-transparent dark pill; lines from §7 parsers on the global export timeline.
- **Export timeline chapters:** a single file with internal chapters expands to those chapters (never one blob chapter); multi-track playlists stay per-track; if extraction is pending, wait for it.
- **Engines:** (1) **Local FFmpeg primary** — pipe rendered frames (JPEG image2pipe) + uploaded audio to `ffmpeg` libx264 ultrafast/CRF23/2 threads + AAC 160k, faststart MP4, streamed to disk; (2) hardware encode **opt-in only** with a crash warning (some GPU drivers freeze the PC — this bit users before). Software-encode queue pacing stays shallow; encoder errors abort cleanly with a toast, never hang.
- Theme library format-compatible with the web app (JSON themes, favourites, custom editor) — hard requirement.

## 11. Settings (Phase 5)

Show local video · Show lyric player · Show chapters · Show holiday music · Interface appearance (dark/light/auto) · Background blur · **Liquid Glass toggle** (glassmorphism layer; **off by default**, persisted) · UI scale 80–120% · Loop playback (off/all tracks/this track/current chapter) · Language (15 locales; port the strings, default English).

## 12. Phased delivery & exit criteria

- **P0 Foundation:** crate compiles `--release` on Windows/macOS/Linux; themed window; nav between empty pages; fonts load (bundle or rely on system stack). *Done when:* app launches and navigates.
- **P1 Playback core:** import (§5), tags/cover, queue + grip reorder, transport (§6), unsupported-codec transcode fallback. *Done when:* folder import queues in album order, ALAC plays via transcode on Windows, media keys work.
- **P2 Lyrics:** §7 rendering + lookup + empty states. *Done when:* sidecar folder shows karaoke auto-scroll matching web behavior.
- **P3 Chapters + bookmarks:** §8 complete. *Done when:* 20-chapter M4B shows H:MM:SS ends, active tracks playback, resume survives relaunch.
- **P4 Video Creator:** §10. *Done when:* 10-chapter export with lyrics overlay shows all 10 chapters; hardware path off by default.
- **P5 Settings/polish/cutover:** §11 + a11y labels, packaging/signing notes. *Done when:* settings persist across restarts at 100/110/125% scale.

## 13. Tests

`cargo test --release` must cover: filename parser (numbered/plain), cover ranking, enhanced-LRC word parsing, TTML clock/offset parsing, timestamp tracklist → ends, `H:MM:SS` formatting, bookmark thresholds (save/clear/resume windows scale with duration), repeat cycle order, shuffle-never-current, queue reorder index fixup, internal-chapter expansion math.

## 14. Out of scope

YouTube playback/import (web-only), cloud rendering/accounts/telemetry, rewriting the web app (it remains the reference implementation and the self-hostable deployment). Local-first and offline-capable throughout.
