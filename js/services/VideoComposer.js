/**
 * VideoComposer — the shared frame renderer for the Vinyl Player video creator.
 *
 * ONE renderer is used by the live preview AND every export path (WebCodecs
 * turbo, MediaRecorder streaming, FFmpeg-wasm), so what you preview is exactly
 * what you export. It reuses the existing xmasvinyl.png / newtonearm(ai).png artwork.
 *
 * state (per frame): { title, artist, artworkImg, chapters, currentTime, totalTime }
 *   - chapters: [{ title, artist, start, end, artwork? }] with start/end in
 *     SECONDS ON THE EXPORTED TIMELINE (global), so highlighting and
 *     timestamps are correct for multi-track playlists.
 * config: { theme, layout: 'side'|'centered'|'minimal', vinylSide: 'left'|'right',
 *           elements: {...visibility}, collectionTitle, backgroundImage }
 */

import { ParticleEngine } from './ParticleEngine.js';
import { DEFAULT_ELEMENTS } from './themes.js';

const FONT = '"Segoe UI", Arial, sans-serif';

export class VideoComposer {
    constructor() {
        this.engine = new ParticleEngine();
        this.vinyl = null;
        this.tonearm = null;
        this.background = null;   // optional user background Image
        this._lastThemeId = null;
        this._lastW = 0; this._lastH = 0;
    }

    async ensureAssets() {
        if (!this.vinyl) {
            this.vinyl = await loadImage(new URL('../images/xmasvinyl.png', document.baseURI).href);
        }
        if (!this.tonearm) {
            this.tonearm = await loadImage(new URL('../images/newtonearm(ai).png', document.baseURI).href);
        }
    }

    setBackground(img) {
        this.background = img || null;
    }

    setTheme(theme, width, height, opts = {}) {
        if (!theme) return;
        const key = theme.id + '|' + width + 'x' + height + (opts.thumbnail ? '|t' : '');
        if (key === this._lastThemeId) return;
        this._lastThemeId = key;
        this._lastW = width; this._lastH = height;
        this._theme = theme;
        const spec = theme && theme.particle && theme.particle.count
            ? Object.assign({}, theme.particle)
            : null;
        if (spec && opts.thumbnail) {
            // Thumbnails use a light sprinkle of particles, never the full density.
            spec.count = Math.min(16, Math.round((spec.count || 60) * 0.3));
            spec.size = Math.max(1.5, (spec.size || 6) * 0.55);
            spec.speed = (spec.speed || 1) * 0.6;
        } else if (spec) {
            // Scale particle count & size a bit with resolution so 4K looks similar
            const scale = Math.max(1, Math.min(2.2, (width * height) / (1920 * 1080)));
            spec.count = Math.round((spec.count || 60) * Math.sqrt(scale));
            spec.size = (spec.size || 6) * scale;
        }
        this.engine.configure(spec, width, height);
    }

    /**
     * Render one frame.
     * @param {CanvasRenderingContext2D} ctx
     * @param {number} width
     * @param {number} height
     * @param {object} state see header
     * @param {object} config see header
     * @param {number} time seconds on the exported timeline (for animations)
     */
    render(ctx, width, height, state, config, time) {
        const theme = this._theme || { colors: { bgTop: '#132b4d', bgBottom: '#090f1d', accent: '#75e6a8', text: '#f5f8ff' } };
        const el = Object.assign({}, DEFAULT_ELEMENTS, config.elements || {});
        const colors = theme.colors;

        // ---------- Background ----------
        if (this.background && this.background.complete && this.background.naturalWidth) {
            const scale = Math.max(width / this.background.naturalWidth, height / this.background.naturalHeight);
            const iw = this.background.naturalWidth * scale, ih = this.background.naturalHeight * scale;
            ctx.drawImage(this.background, (width - iw) / 2, (height - ih) / 2, iw, ih);
            ctx.fillStyle = 'rgba(4,8,18,.30)';
            ctx.fillRect(0, 0, width, height);
        } else {
            const g = ctx.createLinearGradient(0, 0, width * 0.35, height);
            g.addColorStop(0, colors.bgTop);
            g.addColorStop(1, colors.bgBottom);
            ctx.fillStyle = g;
            ctx.fillRect(0, 0, width, height);
        }

        // ---------- Particles (behind content) ----------
        if (el.animations) this.engine.draw(ctx, time);

        // ---------- Layout ----------
        if (config.thumbnail) {
            this._renderThumbnail(ctx, width, height, state, config, el, colors, time);
            return;
        }
        const layout = config.layout || 'side';
        if (layout === 'side') this._renderSide(ctx, width, height, state, config, el, colors, time);
        else if (layout === 'centered') this._renderCentered(ctx, width, height, state, config, el, colors, time);
        else if (layout === 'playlist') this._renderPlaylist(ctx, width, height, state, config, el, colors, time);
        else this._renderMinimal(ctx, width, height, state, config, el, colors, time);

        // ---------- Optional sing-along lyric line (opt-in per export) ----------
        if (el.lyrics) this._drawLyrics(ctx, width, height, state);

        // ---------- Optional attribution (OFF by default) ----------
        if (el.attribution) {
            ctx.fillStyle = 'rgba(255,255,255,.45)';
            ctx.font = `400 ${Math.max(12, height * 0.016)}px ${FONT}`;
            ctx.textAlign = 'right';
            ctx.textBaseline = 'alphabetic';
            ctx.fillText('Made with Vinyl Player', width - height * 0.02, height - height * 0.018);
        }
    }

    _drawLyrics(ctx, W, H, state) {
        const lines = state.lyrics;
        if (!Array.isArray(lines) || !lines.length) return;
        const t = Number(state.currentTime) || 0;
        const line = lines.find(l => t >= l.start && t < l.end);
        if (!line?.text) return;
        let fontPx = Math.max(16, H * 0.034);
        ctx.font = `700 ${fontPx}px ${FONT}`;
        const maxW = W * 0.86;
        while (ctx.measureText(line.text).width > maxW && fontPx > 10) {
            fontPx -= 1;
            ctx.font = `700 ${fontPx}px ${FONT}`;
        }
        const textW = ctx.measureText(line.text).width;
        const padX = fontPx * 0.7, padY = fontPx * 0.45;
        const bw = textW + padX * 2, bh = fontPx + padY * 2;
        const bx = (W - bw) / 2;
        const by = Math.min(Math.max(H * 0.86 - bh / 2, H * 0.04), H - bh - H * 0.02);
        ctx.fillStyle = 'rgba(0,0,0,.55)';
        roundRect(ctx, bx, by, bw, bh, bh / 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(line.text, W / 2, by + bh / 2 + 1);
    }

    /* ================= THUMBNAIL (theme cards) ================= */
    /**
     * Dedicated compact render mode for theme thumbnails. Never overflows:
     * only the theme colours, a light particle sprinkle, a mini vinyl and the
     * song title are drawn; secondary details are intentionally omitted so
     * every card in the library stays readable at small size. No tonearm.
     */
    _renderThumbnail(ctx, W, H, state, config, el, colors, time) {
        const pad = H * 0.11;
        const vinylSize = H * 0.58;
        const vinylX = W - pad - vinylSize / 2;
        const vinylY = H * 0.60;

        // Accent bar
        ctx.fillStyle = colors.accent;
        roundRect(ctx, pad, H * 0.18, Math.min(W * 0.26, H * 0.34), Math.max(2, H * 0.045), H * 0.022);
        ctx.fill();

        // Song title (the one essential piece of text)
        const textW = Math.min(W - pad * 1.6 - vinylSize * 0.55, W - pad * 2);
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = colors.text;
        ctx.font = `700 ${Math.round(H * 0.16)}px ${FONT}`;
        drawTruncated(ctx, state.title || 'Song Title', pad, H * 0.52, textW);

        // Artist — only when there is comfortable room for it
        if (H * 0.16 + H * 0.13 < H * 0.75 && W > H * 1.2) {
            ctx.fillStyle = 'rgba(255,255,255,.62)';
            ctx.font = `400 ${Math.round(H * 0.105)}px ${FONT}`;
            drawTruncated(ctx, state.artist || '', pad, H * 0.72, textW);
        }

        // Mini vinyl (no tonearm in thumbnails)
        this._drawVinyl(ctx, vinylX, vinylY, vinylSize, state, { vinyl: true, tonearm: false, artwork: el.artwork }, time, null);
    }

    /* ================= SIDE-BY-SIDE ================= */
    _renderSide(ctx, W, H, state, config, el, colors, time) {
        const portrait = H > W;
        const side = (config.vinylSide || 'left') === 'right' ? 'right' : 'left';
        const pad = H * 0.055;
        const active = findActive(state.chapters, state.currentTime);

        let panelX, panelW, y;
        if (portrait) {
            // Stack vertically: vinyl on top, full-width info panel below.
            const vinylSize = Math.min(W * 0.72, H * 0.38);
            this._drawVinyl(ctx, W / 2, H * 0.28, vinylSize, state, el, time, active);
            panelX = pad;
            panelW = W - pad * 2;
            y = H * 0.28 + vinylSize / 2 + pad * 1.2;
        } else {
            const vinylSize = Math.min(H * 0.78, W * 0.44);
            const vx = side === 'left' ? pad + vinylSize / 2 : W - pad - vinylSize / 2;
            this._drawVinyl(ctx, vx, H * 0.5, vinylSize, state, el, time, active);
            panelW = Math.max(120, W - vinylSize - pad * 3);
            panelX = side === 'left' ? pad * 2 + vinylSize : pad;
            y = H * 0.24;
        }

        // ---- Song information ----
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        if (el.collectionTitle && config.collectionTitle) {
            ctx.fillStyle = colors.accent;
            ctx.font = `600 ${Math.max(14, H * 0.026)}px ${FONT}`;
            drawTruncated(ctx, config.collectionTitle, panelX, y, panelW);
            y += H * 0.05;
        }
        if (el.songTitle) {
            ctx.fillStyle = colors.text;
            ctx.font = `700 ${Math.max(26, H * 0.052)}px ${FONT}`;
            drawTruncated(ctx, state.title || 'Unknown Title', panelX, y, panelW);
            y += H * 0.058;
        }
        if (el.artist) {
            ctx.fillStyle = 'rgba(255,255,255,.72)';
            ctx.font = `400 ${Math.max(18, H * 0.032)}px ${FONT}`;
            drawTruncated(ctx, state.artist || '', panelX, y, panelW);
            y += H * 0.05;
        }

        // ---- Active chapter block (display mode: chapter / timestamp / both / hidden) ----
        const featuredMode = this._chapterMode(config, el, 'featured');
        if (active && featuredMode !== 'hidden') {
            y += H * 0.02;
            const showLabel = featuredMode === 'both' || featuredMode === 'chapter';
            const showTimes = featuredMode === 'both' || featuredMode === 'timestamp';
            const lines = (showLabel ? 1 : 0) + 1 + (showTimes ? 1 : 0); // title always
            const cardTop = y - H * 0.032;
            const cardH = H * 0.044 + lines * H * 0.04 + H * 0.01;
            const innerX = panelX + H * 0.024;
            const innerW = panelW - H * 0.048;
            // card background
            ctx.fillStyle = 'rgba(255,255,255,.06)';
            roundRect(ctx, panelX, cardTop, panelW, cardH, H * 0.02);
            ctx.fill();
            let cy = cardTop + H * 0.044;
            ctx.textAlign = 'left';
            if (showLabel) {
                ctx.fillStyle = colors.accent;
                ctx.font = `700 ${Math.max(13, H * 0.022)}px ${FONT}`;
                drawTruncated(ctx, `Chapter ${chapterNum(active.index, state.chapters ? state.chapters.length : active.index + 1)}`, innerX, cy, innerW);
                cy += H * 0.038;
            }
            ctx.fillStyle = colors.text;
            ctx.font = `600 ${Math.max(18, H * 0.03)}px ${FONT}`;
            drawTruncated(ctx, active.chapter.title || `Chapter ${active.index + 1}`, innerX, cy, innerW);
            cy += H * 0.04;
            if (showTimes) {
                ctx.fillStyle = 'rgba(255,255,255,.65)';
                ctx.font = `400 ${Math.max(13, H * 0.02)}px ${FONT}`;
                drawTruncated(ctx, `${fmtTime(active.chapter.start)} — ${fmtTime(active.chapter.end ?? state.totalTime)}`, innerX, cy, innerW);
            }
            y = cardTop + cardH;
        }

        // ---- Chapter list ----
        const listMode = this._chapterMode(config, el, 'list');
        if (listMode !== 'hidden' && state.chapters && state.chapters.length) {
            const listTop = portrait ? y + H * 0.03 : Math.max(y + H * 0.03, H * 0.42);
            const listBottom = H - (el.progressBar ? H * 0.1 : H * 0.05);
            this._drawChapterList(ctx, state, el, colors, panelX, listTop, panelW, listBottom - listTop, active, listMode);
        }

        // ---- Progress area ----
        this._drawProgress(ctx, W, H, state, el, colors, portrait ? pad * 1.2 : pad);
    }

    /* ================= CENTERED ================= */
    _renderCentered(ctx, W, H, state, config, el, colors, time) {
        const portrait = H > W;
        const pad = H * 0.05;
        const active = findActive(state.chapters, state.currentTime);
        const vinylSize = Math.min(W * 0.6, H * (portrait ? 0.4 : 0.52));
        const cx = W / 2;
        let cy = H * (portrait ? 0.4 : 0.52);

        // Title above vinyl
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        let y = pad + H * 0.035;
        if (el.collectionTitle && config.collectionTitle) {
            ctx.fillStyle = colors.accent;
            ctx.font = `600 ${Math.max(13, H * 0.024)}px ${FONT}`;
            ctx.fillText(config.collectionTitle, cx, y);
            y += H * 0.045;
        }
        if (el.songTitle) {
            ctx.fillStyle = colors.text;
            ctx.font = `700 ${Math.max(28, H * 0.05)}px ${FONT}`;
            drawTruncatedCentered(ctx, state.title || 'Unknown Title', cx, y, W * 0.8);
            y += H * 0.05;
        }
        if (el.artist) {
            ctx.fillStyle = 'rgba(255,255,255,.72)';
            ctx.font = `400 ${Math.max(17, H * 0.03)}px ${FONT}`;
            ctx.fillText(state.artist || '', cx, y);
        }

        this._drawVinyl(ctx, cx, cy + (portrait ? H * 0.04 : 0), vinylSize, state, el, time, active);

        // Chapter info below vinyl
        if (active && (el.chapterNumber || el.chapterTitle || el.chapterTimestamps)) {
            let by = cy + vinylSize / 2 + H * 0.075;
            if (el.chapterNumber && active.index != null) {
                ctx.fillStyle = colors.accent;
                ctx.font = `700 ${Math.max(14, H * 0.024)}px ${FONT}`;
                ctx.fillText(`Chapter ${chapterNum(active.index, state.chapters ? state.chapters.length : active.index + 1)}`, cx, by);
                by += H * 0.04;
            }
            if (el.chapterTitle) {
                ctx.fillStyle = colors.text;
                ctx.font = `600 ${Math.max(19, H * 0.032)}px ${FONT}`;
                drawTruncatedCentered(ctx, active.chapter.title || `Chapter ${active.index + 1}`, cx, by, W * 0.7);
                by += H * 0.042;
            }
            if (el.chapterTimestamps) {
                ctx.fillStyle = 'rgba(255,255,255,.65)';
                ctx.font = `400 ${Math.max(14, H * 0.021)}px ${FONT}`;
                ctx.fillText(`${fmtTime(active.chapter.start)} — ${fmtTime(active.chapter.end ?? state.totalTime)}`, cx, by);
            }
        }

        this._drawProgress(ctx, W, H, state, el, colors, pad);
    }

    /* ================= MINIMAL ================= */
    _renderMinimal(ctx, W, H, state, config, el, colors, time) {
        const active = findActive(state.chapters, state.currentTime);
        const vinylSize = Math.min(W * 0.52, H * 0.56);
        this._drawVinyl(ctx, W / 2, H * 0.44, vinylSize, state, { ...el, tonearm: false }, time, active);
        const pad = H * 0.05;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = colors.text;
        ctx.font = `600 ${Math.max(18, H * 0.032)}px ${FONT}`;
        drawTruncated(ctx, state.title || '', pad, H - pad * (el.progressBar ? 2.1 : 1.1), W * 0.6);
        if (el.currentTime || el.totalTime) {
            ctx.fillStyle = 'rgba(255,255,255,.6)';
            ctx.font = `400 ${Math.max(14, H * 0.022)}px ${FONT}`;
            const right = el.currentTime && el.totalTime ? `${fmtTime(state.currentTime)} / ${fmtTime(state.totalTime)}` : fmtTime(el.currentTime ? state.currentTime : state.totalTime);
            ctx.textAlign = 'right';
            ctx.fillText(right, W - pad, H - pad * (el.progressBar ? 2.1 : 1.1));
            ctx.textAlign = 'left';
        }
        this._drawProgress(ctx, W, H, state, { ...el, progressBar: el.progressBar }, colors, pad);
    }

    /* ================= PLAYLIST (highlighted panel + list) ================= */
    /**
     * New composition: song info at the top, a highlighted current-chapter
     * panel, the chapter/track list underneath with right-aligned timestamps,
     * and the vinyl (with optional tonearm) beside or above the panel.
     */
    _renderPlaylist(ctx, W, H, state, config, el, colors, time) {
        const portrait = H > W;
        const pad = H * 0.05;
        const active = findActive(state.chapters, state.currentTime);
        const featuredMode = this._chapterMode(config, el, 'featured');
        const listMode = this._chapterMode(config, el, 'list');

        // ---- Vinyl placement ----
        const vinylSize = portrait ? Math.min(W * 0.5, H * 0.3) : Math.min(H * 0.6, W * 0.3);
        const vSide = (config.vinylSide || 'left') === 'right' ? 'right' : 'left';
        const vx = portrait ? W / 2 : (vSide === 'left' ? pad + vinylSize / 2 : W - pad - vinylSize / 2);
        const vy = portrait ? pad + vinylSize / 2 : H * 0.48;
        this._drawVinyl(ctx, vx, vy, vinylSize, state, el, time, active);

        // ---- Text panel geometry ----
        let panelX, panelY, panelW, panelH;
        if (portrait) {
            panelX = pad; panelY = vy + vinylSize / 2 + H * 0.05;
            panelW = W - pad * 2; panelH = H - panelY - pad;
        } else {
            const vinylRight = vSide === 'left';
            panelX = vinylRight ? pad * 2 + vinylSize : pad;
            panelY = pad;
            panelW = W - vinylSize - pad * 3;
            panelH = H - pad * 2;
        }

        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        let y = panelY + H * 0.03;
        if (el.collectionTitle && config.collectionTitle) {
            ctx.fillStyle = colors.accent;
            ctx.font = `600 ${Math.max(13, H * 0.024)}px ${FONT}`;
            drawTruncated(ctx, config.collectionTitle, panelX, y, panelW);
            y += H * 0.045;
        }
        if (el.songTitle) {
            ctx.fillStyle = colors.text;
            ctx.font = `700 ${Math.max(26, H * 0.048)}px ${FONT}`;
            drawTruncated(ctx, state.title || 'Unknown Title', panelX, y, panelW);
            y += H * 0.055;
        }
        if (el.artist) {
            ctx.fillStyle = 'rgba(255,255,255,.72)';
            ctx.font = `400 ${Math.max(17, H * 0.03)}px ${FONT}`;
            drawTruncated(ctx, state.artist || '', panelX, y, panelW);
            y += H * 0.042;
        }

        // ---- Featured (current) chapter panel ----
        if (active && featuredMode !== 'hidden' && (featuredMode !== 'chapter' || el.chapterNumber || el.chapterTitle)) {
            y += H * 0.012;
            const cardH = this._featuredCardHeight(H, featuredMode, el);
            const cardW = Math.min(panelW, portrait ? W - pad * 2 : panelW);
            this._drawFeaturedCard(ctx, panelX, y, cardW, cardH, active, featuredMode, el, colors, H, state);
            y += cardH + H * 0.018;
        }

        // ---- Chapter / track list ----
        if (listMode !== 'hidden' && state.chapters && state.chapters.length) {
            const listBottom = panelY + panelH - (el.progressBar ? H * 0.075 : pad * 0.4);
            this._drawChapterList(ctx, state, el, colors, panelX, y + H * 0.01, panelW, listBottom - y, active, listMode);
        }

        // ---- Progress area (bottom, full width) ----
        this._drawProgress(ctx, W, H, state, el, colors, pad);
    }

    _chapterMode(config, el, area) {
        // Legacy visibility booleans can force-hide an area.
        if (area === 'list' && el.chapterList === false) return 'hidden';
        if (area === 'featured' && el.chapterNumber === false && el.chapterTitle === false && el.chapterTimestamps === false) return 'hidden';
        const m = config.chapterDisplay && config.chapterDisplay[area];
        return m || 'both';
    }

    _featuredCardHeight(H, mode, el) {
        const lines = mode === 'both' ? 3 : 2;
        const top = H * 0.024, bottom = H * 0.026;
        const lineH = H * 0.036;
        return top + lines * lineH + bottom;
    }

    _drawFeaturedCard(ctx, x, y, w, h, active, mode, el, colors, H, state) {
        ctx.fillStyle = hexA(colors.accent, 0.14);
        roundRect(ctx, x, y, w, h, H * 0.02);
        ctx.fill();
        ctx.strokeStyle = hexA(colors.accent, 0.55);
        ctx.lineWidth = Math.max(1, H * 0.0022);
        roundRect(ctx, x, y, w, h, H * 0.02);
        ctx.stroke();

        const innerX = x + H * 0.026;
        const innerW = w - H * 0.052;
        const lineH = H * 0.036;
        let cy = y + H * 0.024 + lineH * 0.82;
        ctx.textAlign = 'left';

        const chLabel = `Chapter ${chapterNum(active.index ?? 0, state.chapters ? state.chapters.length : (active.index ?? 0) + 1)}`;
        const times = `${fmtTime(active.chapter.start)} — ${fmtTime(active.chapter.end ?? state.totalTime)}`;

        if (mode === 'both' || mode === 'chapter') {
            ctx.fillStyle = colors.accent;
            ctx.font = `700 ${Math.max(13, H * 0.022)}px ${FONT}`;
            drawTruncated(ctx, chLabel, innerX, cy, innerW);
            cy += lineH;
            ctx.fillStyle = colors.text;
            ctx.font = `600 ${Math.max(18, H * 0.03)}px ${FONT}`;
            drawTruncated(ctx, active.chapter.title || chLabel, innerX, cy, innerW);
            cy += lineH;
        } else { // timestamp only: title first, then the range
            ctx.fillStyle = colors.text;
            ctx.font = `600 ${Math.max(18, H * 0.03)}px ${FONT}`;
            drawTruncated(ctx, active.chapter.title || chLabel, innerX, cy, innerW);
            cy += lineH;
        }
        if (mode === 'both' || mode === 'timestamp') {
            ctx.fillStyle = 'rgba(255,255,255,.65)';
            ctx.font = `400 ${Math.max(13, H * 0.02)}px ${FONT}`;
            drawTruncated(ctx, times, innerX, cy, innerW);
        }
    }

    /* ================= shared pieces ================= */

    _drawVinyl(ctx, cx, cy, size, state, el, time, active) {
        if (!el.vinyl && !el.artwork) return;
        if (el.vinyl && this.vinyl && this.vinyl.complete) {
            ctx.save();
            ctx.beginPath();
            ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
            ctx.clip();
            const scale = Math.max(size / this.vinyl.naturalWidth, size / this.vinyl.naturalHeight);
            const iw = this.vinyl.naturalWidth * scale, ih = this.vinyl.naturalHeight * scale;
            ctx.translate(cx, cy);
            ctx.rotate((time * Math.PI * 2) / 8);
            ctx.drawImage(this.vinyl, -iw / 2, -ih / 2, iw, ih);
            ctx.restore();
        } else if (el.vinyl) {
            ctx.fillStyle = '#0a0a0a';
            ctx.beginPath(); ctx.arc(cx, cy, size / 2, 0, Math.PI * 2); ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,.14)';
            for (let i = 1; i < 14; i++) {
                ctx.beginPath(); ctx.arc(cx, cy, size * i / 28, 0, Math.PI * 2); ctx.stroke();
            }
        }

        // Artwork as record label
        if (el.artwork && state.artworkImg && state.artworkImg.complete && state.artworkImg.naturalWidth) {
            const r = size * 0.21;
            ctx.save();
            ctx.beginPath();
            ctx.arc(cx, cy, r, 0, Math.PI * 2);
            ctx.clip();
            const im = state.artworkImg;
            const scale = Math.max(r * 2 / im.naturalWidth, r * 2 / im.naturalHeight);
            const iw = im.naturalWidth * scale, ih = im.naturalHeight * scale;
            ctx.drawImage(im, cx - iw / 2, cy - ih / 2, iw, ih);
            ctx.restore();
        } else if (el.artwork && el.vinyl) {
            ctx.fillStyle = 'rgba(255,255,255,.06)';
            ctx.beginPath(); ctx.arc(cx, cy, size * 0.21, 0, Math.PI * 2); ctx.fill();
        }

        if (el.tonearm && this.tonearm && this.tonearm.complete) {
            const armHeight = size * 0.95;
            const armWidth = armHeight * (this.tonearm.naturalWidth / this.tonearm.naturalHeight);
            let progress = 0;
            if (active && active.chapter) {
                const span = Math.max(0.1, (active.chapter.end ?? active.chapter.start + 1) - active.chapter.start);
                progress = Math.min(1, Math.max(0, ((state.currentTime - active.chapter.start) / span)));
            } else if (state.totalTime) {
                progress = Math.min(1, Math.max(0, state.currentTime / state.totalTime));
            }
            const armAngle = 0.14 + progress * 0.26;
            ctx.save();
            ctx.translate(cx + size * 0.33, cy - size * 0.36);
            ctx.rotate(armAngle);
            ctx.globalAlpha = 0.96;
            ctx.drawImage(this.tonearm, -armWidth * 0.16, 0, armWidth, armHeight);
            ctx.restore();
        }
    }

    _drawChapterList(ctx, state, el, colors, x, yTop, w, h, active, mode = 'both') {
        const chapters = state.chapters || [];
        if (!chapters.length || h < 40) return;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, yTop, w, h);
        ctx.clip();

        const showNum = mode === 'both' || mode === 'chapter';
        const showTs = mode === 'both' || mode === 'timestamp';

        // Readable row height; page the list when there are more chapters than
        // fit, keeping a window centred on the active chapter.
        const rowH = Math.max(20, Math.min(34, h * 0.075));
        const fontSize = Math.max(12, Math.min(22, rowH * 0.55));
        ctx.font = `400 ${fontSize}px ${FONT}`;
        const rowsFit = Math.max(1, Math.floor((h - 24) / rowH));
        const paginated = chapters.length > rowsFit;   // dots need a slot each
        const columns = paginated && w > 500 ? 2 : 1;
        const colW = (w - (columns - 1) * 24) / columns;
        const numW = showNum ? ctx.measureText('000').width + fontSize * 0.8 : 0;
        const tsW = showTs ? Math.max(ctx.measureText('00:00').width, ctx.measureText('1:00:00').width) + fontSize * 0.6 : 0;
        const gap = fontSize * 0.7;
        const titleW = Math.max(10, colW - numW - tsW - gap * 2);
        const rowOffset = paginated ? 1 : 0;
        const visible = paginated ? (rowsFit - 2) * columns : Math.min(chapters.length, rowsFit * columns);
        const activeIdx = active && active.index != null ? active.index : 0;
        let start = 0, end = Math.min(chapters.length, visible);
        if (paginated) {
            // Window centred on the active chapter, clamped to the range.
            start = Math.max(0, Math.min(chapters.length - visible, activeIdx - Math.floor((visible - 1) / 2)));
            end = start + visible;
        }

        // Ellipsis markers for chapters outside the window (dedicated rows).
        const drawDots = (iy) => {
            ctx.fillStyle = 'rgba(255,255,255,.35)';
            ctx.font = `400 ${fontSize}px ${FONT}`;
            ctx.fillText('…', x + numW * 0.4, iy);
        };

        for (let i = start; i < end; i++) {
            const chapter = chapters[i];
            const pos = i - start;
            const col = Math.floor(pos / (rowsFit - rowOffset * 2));
            const row = pos % (rowsFit - rowOffset * 2);
            const ix = x + col * (colW + 24);
            const iy = yTop + 22 + (row + rowOffset) * rowH;
            if (iy > yTop + h - 6) continue;
            const isActive = active && active.index === i;
            if (isActive) {
                ctx.fillStyle = hexA(colors.accent, 0.18);
                roundRect(ctx, ix - 4, iy - rowH * 0.68, colW + 8, rowH * 0.92, rowH * 0.22);
                ctx.fill();
            }
            let cx = ix;
            if (showNum) {
                ctx.fillStyle = isActive ? colors.accent : 'rgba(255,255,255,.45)';
                ctx.font = `${isActive ? '700' : '400'} ${fontSize}px ${FONT}`;
                ctx.fillText(chapterNum(i, chapters.length), cx, iy);
                cx += numW;
            }
            if (showTs) {
                ctx.fillStyle = isActive ? hexA(colors.accent, 0.85) : 'rgba(255,255,255,.5)';
                ctx.textAlign = 'right';
                ctx.fillText(fmtTime(chapter.start), ix + colW, iy);
                ctx.textAlign = 'left';
            }
            ctx.fillStyle = isActive ? colors.accent : 'rgba(255,255,255,.7)';
            ctx.font = `${isActive ? '700' : '400'} ${fontSize}px ${FONT}`;
            drawTruncated(ctx, chapter.title || `Chapter ${i + 1}`, cx, iy, titleW);
        }
        if (paginated) {
            drawDots(yTop + 22);
            drawDots(yTop + 22 + (rowsFit - 1) * rowH);
        }
        ctx.restore();
    }

    _drawProgress(ctx, W, H, state, el, colors, pad) {
        const barY = H - pad * (el.currentTime || el.totalTime ? 1.55 : 0.95);
        const barH = Math.max(4, H * 0.008);
        const progress = state.totalTime > 0 ? Math.min(1, Math.max(0, state.currentTime / state.totalTime)) : 0;
        ctx.textBaseline = 'alphabetic';
        ctx.textAlign = 'left';
        if (el.progressBar) {
            ctx.fillStyle = 'rgba(255,255,255,.16)';
            roundRect(ctx, pad, barY, W - pad * 2, barH, barH / 2);
            ctx.fill();
            ctx.fillStyle = colors.accent;
            roundRect(ctx, pad, barY, Math.max(barH, (W - pad * 2) * progress), barH, barH / 2);
            ctx.fill();
        }
        if (el.currentTime || el.totalTime) {
            ctx.fillStyle = 'rgba(255,255,255,.75)';
            ctx.font = `500 ${Math.max(13, H * 0.02)}px ${FONT}`;
            if (el.currentTime) ctx.fillText(fmtTime(state.currentTime), pad, barY - H * 0.014);
            if (el.totalTime) {
                ctx.textAlign = 'right';
                ctx.fillText(fmtTime(state.totalTime), W - pad, barY - H * 0.014);
                ctx.textAlign = 'left';
            }
        }
    }
}

/* ================= helpers ================= */

export function findActive(chapters, t) {
    if (!chapters || !chapters.length) return null;
    let active = null;
    for (let i = 0; i < chapters.length; i++) {
        if (t >= chapters[i].start) active = { chapter: chapters[i], index: i };
        else break;
    }
    return active || { chapter: chapters[0], index: 0 };
}

export function fmtTime(s) {
    if (!Number.isFinite(s) || s < 0) s = 0;
    s = Math.floor(s);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    const mm = (h > 0 ? String(m).padStart(2, '0') : String(m));
    return (h > 0 ? h + ':' : '') + mm + ':' + String(sec).padStart(2, '0');
}

/**
 * Zero-padded chapter number, "01", "02" … "100" when the playlist has 100+
 * chapters. Width adapts to the total count so numbering stays consistent.
 */
function chapterNum(i, total) {
    const w = Math.max(2, String(Math.max(1, total)).length);
    return String(i + 1).padStart(w, '0');
}

function roundRect(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    if (w <= 0 || h <= 0) { ctx.beginPath(); ctx.rect(x, y, Math.max(0, w), Math.max(0, h)); return; }
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

function hexA(hex, a) {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function drawTruncated(ctx, text, x, y, maxW) {
    if (ctx.measureText(text).width <= maxW) { ctx.fillText(text, x, y); return; }
    let lo = 0, hi = text.length;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (ctx.measureText(text.slice(0, mid) + '…').width <= maxW) lo = mid; else hi = mid - 1;
    }
    ctx.fillText(text.slice(0, lo) + '…', x, y);
}

function drawTruncatedCentered(ctx, text, cx, y, maxW) {
    if (ctx.measureText(text).width <= maxW) { ctx.fillText(text, cx, y); return; }
    let lo = 0, hi = text.length;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (ctx.measureText(text.slice(0, mid) + '…').width <= maxW) lo = mid; else hi = mid - 1;
    }
    ctx.fillText(text.slice(0, lo) + '…', cx, y);
}

function loadImage(src) {
    return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
    });
}
