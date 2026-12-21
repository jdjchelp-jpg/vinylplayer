# Credits & asset inventory — BP Vinyl

BP Vinyl (Bluepeak Vinyl Player) is a local-first web player. This file records
where the visual assets in the repository came from, where they are used, and
what is — and is not — known about their licenses. **License status “unknown”
means permission has NOT been verified. Attribution below acknowledges
ownership; it does not imply a license to reuse.**

## MD Studio acknowledgement

Certain historical visual assets in this project originate from **MD Studio,
the creators of MD Vinyl**. Those assets remain the property of their
respective rights holders and are acknowledged accordingly. This
acknowledgement is factual only: it does not imply endorsement, partnership,
sponsorship, or affiliation, and it does not by itself grant permission to
reuse any MD Studio material.

## Asset inventory

| Asset | Location | Suspected creator | Usage | License status |
|---|---|---|---|---|
| `vinyl.png` (1302×1302) | `images/vinyl.png` | MD Studio — the label printed on the record itself reads “© MD Studio 2024 / MD VINYL” | **Not loaded by the current UI** (superseded by `xmasvinyl.png`/`newvinyl.png`; Colab notebook also retargeted to `xmasvinyl.png`) — owner is removing/replacing this file | **Unknown / unverified** — recommend removal from releases once the replacement artwork is confirmed, and obtaining written permission before any further use |
| `xmasvinyl.png` (1024×1024) | `images/xmasvinyl.png` | Unknown — label reads “© BP Vinyl 2026 · Christmas Edition” | **Current main record** (seasonal, until New Year), lyrics/chapters artwork, export & video-composer fallback, docs landing page, service-worker precache | **Unknown** — supplied with the project; confirm the creator/license before redistributing |
| `newvinyl.png` (1024×1024) | `images/newvinyl.png` | Unknown — label reads “© BP Vinyl 2026” | Previous main record; kept for post-season swap-back | **Unknown** — confirm creator/license before redistributing |
| `newtonearm(ai).png` (415×2480, AI-generated) | `images/newtonearm(ai).png` | AI-generated, supplied with the project | **Current tonearm graphic** (desktop UI, video export composer, service-worker precache) | **Unknown** — confirm AI-tool terms/creator before redistributing |
| `tonearm.png` (186×1109) | `images/tonearm.png` | Unknown (no credit or watermark in image) | Superseded by `newtonearm(ai).png`; no longer loaded | **Unknown** — deletion candidate once the replacement is confirmed |
| `newvinyl-cover.png` (1024×1024) | `images/newvinyl-cover.png` | Unknown (plain disc graphic, no marks) | **Current Media Session** (OS lock-screen/car) artwork fallback, service-worker precache | **Unknown** |
| `vinyl-cover.png` (608×608) | `images/vinyl-cover.png` | Unknown (plain disc graphic, no marks) | Superseded by `newvinyl-cover.png`; no longer loaded | **Unknown** — deletion candidate |
| `newfavicon.svg` (vector) | `images/newfavicon.svg` | Project-made vector version of `newfavicon.png` (gold/silver-rim record, geometric circles) | **Current SVG favicon** (browser tab, manifest icon, service-worker precache) | Project asset |
| `newfavicon.png` (1024×1024) | `images/newfavicon.png` | Unknown (gold-rim disc, no marks) | PNG favicon fallback, Apple touch icon, mobile top bar, manifest PNG icon, docs page icon | **Unknown** — confirm creator/license |
| `favicon.png` (512×512) + root duplicate | `images/favicon.png`, `favicon.png` | Unknown | Superseded by `newfavicon.png`; no longer loaded (owner removing) | **Unknown** — deletion candidates |
| `favicon.svg` / `safari-pinned-tab.svg` (byte-identical) | `images/` | Unknown (SVG comments only, no credit) | Superseded by `newfavicon.svg`; no longer loaded (owner removing) | **Unknown** — deletion candidates |
| `screenshot-desktop.png`, `screenshot-extra-2.png` | `images/` | Project screenshots (show the legacy `vinyl.png` label) | Manifest screenshots, docs page | Project content; retake recommended to show current artwork |
| `screenshot-mobile.png`, `screenshot-extra-3.png` | `images/` | Project screenshots containing third-party NCS / YouTube branding and artwork | Manifest screenshots; `screenshot-extra-3.png` is also the README hero and OpenGraph image | Third-party content rights **unverified** — recommend retaking with local files and BP Vinyl artwork |
| `screenshot-extra-1.png` | `images/` | Project screenshot (playlist text) | Manifest screenshot | Project content |
| `Screenshot 2025-11-21 171355.png` | `images/` | Duplicate crop of the playlist screenshot | **Unused anywhere** | Orphaned; safe deletion candidate (pending owner confirmation) |
| `media/scratch.mp3` | `media/` | Unknown — test/demo audio | Demo source, if any | **Unknown** — confirm provenance before redistributing |

## Replacement policy

For any asset whose rights cannot be verified, BP Vinyl’s direction is to
replace it with original artwork created for this project — with its own
composition and details, not a trace, recolor, crop, or close imitation of
MD Studio artwork, and never using MD Studio logos/branding as BP Vinyl’s own.
Replacements are reviewed before the original asset is overwritten or removed.

## Code & libraries

- Project code: GPL-3.0 — see [LICENSE](LICENSE).
- Vendored third-party JavaScript (including `jsmediatags.js`, MP4Box,
  FFmpeg WASM core under `wasm/`, and the webm/mp4 muxers under `js/vendor/`)
  retains its upstream licenses; see the headers in those files. They are
  distributed here as-is for local, offline use.
- Google Fonts (`Outfit`) and the `am-lyrics` web component are currently
  loaded from CDNs when online and degrade gracefully offline; self-hosting
  them is tracked as future work in the README (“Works offline?” section).
