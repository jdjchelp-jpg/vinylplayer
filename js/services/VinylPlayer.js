import { PlaylistManager } from './PlaylistManager.js';
import { translations } from './i18n.js';
import { HolidayManager } from './HolidayManager.js';

import { ExportEngine } from './ExportEngine.js';
import { VideoCreator } from './VideoCreator.js';
import { ThemeLibraryUI } from './ThemeLibraryUI.js';
import { YouTubeService } from './YouTubeService.js';


// ── Supported file extensions (lowercase, no dots) ──
// Broad audio-format coverage. The browser element can only natively decode
// a subset (MP3/AAC/WAV/FLAC/Opus/Vorbis…); anything else it cannot play is
// detected per-file (see _ensurePlayable) and routed through the dev
// server's local FFmpeg transcode when available. DRM formats
// (.aa/.aax/.m4p) and headerless raw audio (.raw/.cda) cannot be decoded by
// anything here and are rejected with a clear message in handleFileUpload.
const SUPPORTED_AUDIO = new Set([
    'mp3','mp2','mp1','m4a','m4b','m4p','aac','alac','flac','wav','aiff','aif','rf64',
    'ogg','oga','mogg','opus','wma','ac3','ape','wv','tta','mpc','qoa','amr',
    '3ga','aa','aax','au','awb','act','dss','dvf','gsm','iklax','mmf','msv','nmf',
    'ra','rm','mid','midi','mod','s3m','xm','it','voc','vox','8svx','sln','cda','raw'
]);
const SUPPORTED_VIDEO = new Set([
    'mp4','m4v','mkv','mov','movpkg','webm','avi','wmv','ts','mts','m2ts',
    'vob','mpg','mpeg','m1v','m2v','ogv','flv','f4v','swf',
    '3gp','3g2','asf','rm','rmvb','divx','xvid','amv','bik',
    'nsv','dvr-ms','wtv','mka','mks'
]);
// DRM-protected / headerless: no decoder exists (browser or FFmpeg).
const UNPLAYABLE_EXTENSIONS = new Set(['aa', 'aax', 'm4p', 'raw', 'cda']);
// Extensions whose container the browser can demux but whose codec it often
// cannot decode (lossless/other-codec-in-MP4): sniff + transcode fallback.
const SNIFF_EXTENSIONS = new Set(['m4a', 'm4b', 'mp4', 'm4v', 'mov', 'movpkg', '3gp', '3g2']);
const SUPPORTED_EXTENSIONS = new Set([...SUPPORTED_AUDIO, ...SUPPORTED_VIDEO]);
const LYRIC_EXTENSIONS = new Set(['lrc', 'txt', 'srt', 'vtt', 'ass', 'ssa', 'ttml']);
// Sidecar cover images in an album folder (cover.jpg, folder.png, front.webp…):
// any image format works; preferred base names win over other images.
const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'avif', 'svg']);
const COVER_PREFERRED_NAMES = ['cover', 'folder', 'front', 'album', 'artwork', 'art'];
// Files larger than this are never read whole into browser or WASM memory.
// Chapters use bounded MP4Box reads or the local server; heavy FFmpeg tools
// use streamed server-side processing (temp files + Range playback) instead.
const LARGE_FILE_BYTES = 64 * 1024 * 1024;
// Small cache of parsed tag objects so replaying or exporting the same file
// does not re-scan it. Large embedded covers are not cached in memory.
const TAG_CACHE_LIMIT = 6;
const TAG_CACHE_PICTURE_LIMIT = 4 * 1024 * 1024;

export class VinylPlayer {
    constructor() {
        console.log("VinylPlayer constructor started");
        // Local-first: the am-lyrics component's fallback providers (Spotify
        // search, LyricsPlus mirrors, Unison, Genius worker) fail from local
        // origins with CORS/404/429 errors that spam the console on every
        // track. Short-circuit them on localhost AND LAN/private-IP origins
        // (phones reach this server via 192.168.x.x) — they return nothing
        // usable anyway, and our own lrc.red lookup is unaffected.
        const _host = location.hostname;
        const _isLocalOrigin = _host === 'localhost' || _host === '127.0.0.1' || _host === '::1'
            || _host.endsWith('.local')
            || /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(_host);
        if (_isLocalOrigin && !window.__lyricsProviderGuard) {
            window.__lyricsProviderGuard = true;
            const blockedHosts = ['api.spotify.com/v1/search', 'unison.boidu.dev', 'lyricsplus.binimum.org', 'lyricsplus-seven.vercel.app', 'lyricsplus.prjktla.workers.dev', 'lyrics-plus-backend.vercel.app', 'fetch-genius.samidy.workers.dev'];
            const originalFetch = window.fetch.bind(window);
            window.fetch = (input, init) => {
                const url = typeof input === 'string' ? input : (input?.url || '');
                if (blockedHosts.some(h => url.includes(h))) {
                    return Promise.resolve(new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } }));
                }
                return originalFetch(input, init);
            };
        }
        this.playlistManager = new PlaylistManager();
        this.youtubePlayer = null;
        this.isYouTube = false;

        this.isPlaying = false;
        this.isDragging = false;
        this.volume = 100;
        this.previousVolume = 100;
        this.shuffleMode = false;
        this._sleepPresetIndex = 0;
        this._sleepTimer = null;
        this._sleepDeadline = null; // wall-clock deadline for minute presets (throttle-proof)
        this._sleepAtEnd = false;
        this._sleepAtChapterEnd = false;
        this.lyricsAutoScroll = true;
        this._lrcRedCache = new Map(); // title|artist -> TTML already found on lrc.red
        this._lrcRedInflight = new Map(); // title|artist -> pending lookup promise
        this.currentLang = 'en';
        this.localAudio = new Audio();
        this.localVideo = document.getElementById('localVideo');
        this.isLocalFile = false;
        this.isVideo = false;
        this.holidayManager = new HolidayManager();
        this.chapters = []; // Store chapters
        this.currentChapterIndex = 0; // Current chapter index for audiobooks
        this.currentExportTrack = null; // For export cleanup

        this.elements = {
            vinylRecord: document.querySelector('.vinyl-record'),
            vinylCover: document.querySelector('.vinyl-cover'),
            toneArm: document.querySelector('.tonearm'),
            playBtn: document.getElementById('playBtn'),
            volumeSlider: document.getElementById('volumeSlider'),
            progressBar: document.getElementById('progressBar'),
            currentTime: document.getElementById('currentTime'),
            duration: document.getElementById('duration'),
            textTitle: document.querySelector('.text-title'),
            textAuthor: document.querySelector('.text-author'),
            urlModal: document.getElementById('loadModal'),
            urlInput: document.getElementById('urlInput'),
            loadUrlBtn: document.getElementById('loadBtn'),
            urlLoadBtn: document.getElementById('urlLoadBtn'),
            urlCancelBtn: document.getElementById('urlCancelBtn'),
            notification: document.getElementById('notification'),
            notificationMessage: document.querySelector('.notification-message'),
            notificationClose: document.querySelector('.notification-close'),
            menuToggle: document.querySelector('.menu-toggle'),
            menuItems: document.querySelector('.menu-items'),
            settingsModal: document.getElementById('settingsModal'),
            settingsBtn: document.getElementById('settingsBtn'),
            settingsCloseBtn: document.getElementById('settingsCloseBtn'),


            showLocalVideoToggle: document.getElementById('showLocalVideoToggle'),
            container: document.querySelector('.container'),
            fileInput: document.getElementById('fileInput'),
            lyricsToggle: document.querySelector('.lyrics-toggle'),
            lyricsModal: document.getElementById('lyricsModal'),
            lyricsContent: document.getElementById('lyricsContent'),
            amLyrics: document.getElementById('amLyrics'),
            lyricsVinyl: document.getElementById('lyricsVinyl'),
            lyricsTrackTitle: document.getElementById('lyricsTrackTitle'),
            lyricsTrackArtist: document.getElementById('lyricsTrackArtist'),
            lyricsProgress: document.getElementById('lyricsProgress'),
            lyricsCurrentTime: document.getElementById('lyricsCurrentTime'),
            lyricsDuration: document.getElementById('lyricsDuration'),
            lyricsShuffleBtn: document.getElementById('lyricsShuffleBtn'),
            lyricsPrevBtn: document.getElementById('lyricsPrevBtn'),
            lyricsPlayBtn: document.getElementById('lyricsPlayBtn'),
            lyricsNextBtn: document.getElementById('lyricsNextBtn'),
            lyricsRepeatBtn: document.getElementById('lyricsRepeatBtn'),
            lyricsQualityBadge: document.getElementById('lyricsQualityBadge'),
            lyricsUpNext: document.getElementById('lyricsUpNext'),
            lyricsEmpty: document.getElementById('lyricsEmpty'),
            lyricsVolume: document.getElementById('lyricsVolume'),
            lyricsVolumeBtn: document.getElementById('lyricsVolumeBtn'),
            lyricsMuteBtn: document.getElementById('lyricsMuteBtn'),
            lyricsImmersiveBtn: document.getElementById('lyricsImmersiveBtn'),
            lyricsTabPlayer: document.getElementById('lyricsTabPlayer'),
            lyricsTabLyrics: document.getElementById('lyricsTabLyrics'),
            chaptersModal: document.getElementById('chaptersModal'),
            chaptersCloseBtn: document.getElementById('chaptersCloseBtn'),
            chaptersImmersiveBtn: document.getElementById('chaptersImmersiveBtn'),
            chaptersTabPlayer: document.getElementById('chaptersTabPlayer'),
            chaptersTabChapters: document.getElementById('chaptersTabChapters'),
            chaptersVinyl: document.getElementById('chaptersVinyl'),
            chaptersTrackTitle: document.getElementById('chaptersTrackTitle'),
            chaptersTrackArtist: document.getElementById('chaptersTrackArtist'),
            chaptersQualityBadge: document.getElementById('chaptersQualityBadge'),
            chaptersUpNext: document.getElementById('chaptersUpNext'),
            chaptersCurrentTime: document.getElementById('chaptersCurrentTime'),
            chaptersDuration: document.getElementById('chaptersDuration'),
            chaptersProgress: document.getElementById('chaptersProgress'),
            chaptersVolume: document.getElementById('chaptersVolume'),
            chaptersVolumeBtn: document.getElementById('chaptersVolumeBtn'),
            chaptersPlayBtn: document.getElementById('chaptersPlayBtn'),
            chaptersPrevBtn: document.getElementById('chaptersPrevBtn'),
            chaptersNextBtn: document.getElementById('chaptersNextBtn'),
            chaptersCount: document.getElementById('chaptersCount'),
            lyricsCloseBtn: document.getElementById('lyricsCloseBtn'),
            lyricsFullscreenBtn: document.getElementById('lyricsFullscreenBtn'),
            languageSelect: document.getElementById('languageSelect'),
            showLyricsToggle: document.getElementById('showLyricsToggle'),
            showChaptersToggle: document.getElementById('showChaptersToggle'),
            showHolidayToggle: document.getElementById('showHolidayToggle'),
            chapterMenu: document.getElementById('chapterMenu'),
            chapterList: document.getElementById('chaptersList'),
            chapterCloseBtn: document.getElementById('chapterCloseBtn'),
            descToggle: document.querySelector('.desc-toggle'),
            installBtn: document.getElementById('installBtn'),
            exportVideoBtn: document.getElementById('exportVideoBtn'),
            renderModeToggle: document.getElementById('renderModeToggle'),
            oldYouTubeModeToggle: document.getElementById('oldYouTubeModeToggle'),
            // Queue panel
            queuePanel: document.getElementById('queuePanel'),
            queueList: document.getElementById('queueList'),
            queueCount: document.getElementById('queueCount'),
            queueEmpty: document.getElementById('queueEmpty'),
            queueToggleBtn: document.getElementById('queueToggleBtn'),
            queueCloseBtn: document.getElementById('queueCloseBtn'),
            // FFmpeg modal
            ffmpegModal: document.getElementById('ffmpegModal'),
            ffmpegProgressArea: document.getElementById('ffmpegProgressArea'),
            ffmpegProgressBar: document.getElementById('ffmpegProgressBar'),
            ffmpegStatus: document.getElementById('ffmpegStatus'),
            ffmpegMetaGrid: document.getElementById('ffmpegMetaGrid'),
            ffmpegAnalyzeBtn: document.getElementById('ffmpegAnalyzeBtn'),
            ffmpegConvertBtn: document.getElementById('ffmpegConvertBtn'),
            ffmpegTrimBtn: document.getElementById('ffmpegTrimBtn'),
            ffmpegTrimStart: document.getElementById('ffmpegTrimStart'),
            ffmpegTrimEnd: document.getElementById('ffmpegTrimEnd'),
            ffmpegOutputFormat: document.getElementById('ffmpegOutputFormat'),
            // Combined song/chapter pill
            songInfoCapsule: document.getElementById('songInfoCapsule'),
            songInfoSeparator: document.getElementById('songInfoSeparator'),
            songContextText: document.getElementById('songContextText'),
            // Playback speed
            speedSelect: document.getElementById('speedSelect')
            ,uiScaleSelect: document.getElementById('uiScaleSelect')
            ,loopModeSelect: document.getElementById('loopModeSelect')
        };
        this.elements.youtubeMount = document.getElementById('vinylTrack');
        this.elements.navQueueBtn = document.getElementById('navQueueBtn');
        this.elements.navSettingsBtn = document.getElementById('navSettingsBtn');
        this.elements.navPlayerBtn = document.getElementById('navPlayerBtn');
        this.elements.navLyricsBtn = document.getElementById('navLyricsBtn');
        this.elements.navChaptersBtn = document.getElementById('navChaptersBtn');
        this.elements.timestampBtn = document.getElementById('timestampBtn');
        this.applyUiScale(localStorage.getItem('uiScale') || '110');
        // Opening state: show the grooved record asset from .vinyl-record.
        // The circular audio cover is applied only after a track is loaded.
        this.elements.vinylCover.style.backgroundImage = 'none';
        this.elements.vinylCover.classList.remove('has-track-cover');

        this.deferredPrompt = null;
        try {
            // Check if FFmpegWASM is defined globally
            const ffmpegLib = (typeof FFmpegWASM !== 'undefined') ? FFmpegWASM : (window.FFmpegWASM || null);

            if (ffmpegLib && ffmpegLib.FFmpeg) {
                this.ffmpeg = new ffmpegLib.FFmpeg();
                this.exportEngine = new ExportEngine(this);
                console.log("ExportEngine initialized");
            } else {
                console.warn("FFmpegWASM not found. Export features will be disabled.");
                this.ffmpeg = null;
                this.exportEngine = null;
            }
            if (this.exportEngine) {
                this.videoCreator = new VideoCreator(this);
                console.log("VideoCreator initialized");
            }
        } catch (e) {
            console.error("Failed to initialize ExportEngine or FFmpeg:", e);
            this.ffmpeg = null;
            this.exportEngine = null;
        }
        this.currentFile = null; // track the active local File for FFmpeg operations
        this.ffmpegLoaded = false;
        this._dragSrcIndex = null;
        window.vinylPlayer = this; // app handle (used by tests & deep links)
        this.init();
    }

    /* ------------- Appearance + shared theme library (Settings) ------------- */

    /** Interface appearance (dark/light/auto) and optional background blur. */
    setupAppearanceSettings() {
        const select = document.getElementById('appearanceSelect');
        const blur = document.getElementById('backgroundBlurToggle');
        const apply = () => {
            const mode = localStorage.getItem('vinylPlayerAppearance') || 'dark';
            const light = mode === 'light' || (mode === 'auto' && window.matchMedia('(prefers-color-scheme: light)').matches);
            document.body.classList.toggle('appearance-light', light);
            const blurOn = localStorage.getItem('vinylPlayerBackgroundBlur') !== 'off';
            document.body.classList.toggle('no-blur', !blurOn);
        };
        if (select) {
            select.value = localStorage.getItem('vinylPlayerAppearance') || 'dark';
            select.addEventListener('change', () => {
                localStorage.setItem('vinylPlayerAppearance', select.value);
                apply();
            });
        }
        if (blur) {
            blur.checked = localStorage.getItem('vinylPlayerBackgroundBlur') !== 'off';
            blur.addEventListener('change', () => {
                localStorage.setItem('vinylPlayerBackgroundBlur', blur.checked ? 'on' : 'off');
                apply();
            });
        }
        const lowPower = document.getElementById('lowPowerToggle');
        const applyLowPower = () => {
            const on = localStorage.getItem('vinylPlayerLowPower') === 'on';
            document.body.classList.toggle('low-power', on);
            if (lowPower) lowPower.checked = on;
        };
        if (lowPower) {
            lowPower.addEventListener('change', () => {
                localStorage.setItem('vinylPlayerLowPower', lowPower.checked ? 'on' : 'off');
                applyLowPower();
                this.showNotification(lowPower.checked ? 'Low-power mode on: fewer animations and deferred background work.' : 'Low-power mode off.', 'success');
            });
        }
        applyLowPower();
        window.matchMedia('(prefers-color-scheme: light)')?.addEventListener?.('change', apply);
        apply();
    }

    /**
     * The shared video-theme library inside Settings: same store, same cards,
     * same thumbnails as the Video Creator. Selecting here sets the video theme
     * used by the creator/exports; it never changes the app's appearance.
     */
    setupSettingsThemeLibrary() {
        const grid = document.getElementById('settingsThemeGrid');
        if (!grid) return;
        const savedSelectedId = () => {
            try {
                const saved = JSON.parse(localStorage.getItem('vinylPlayerCreatorConfig') || 'null');
                return (saved && saved.themeId) || null;
            } catch { return null; }
        };
        this._settingsLibrary = new ThemeLibraryUI({
            onEdit: (id) => {
                // The custom theme editor lives in the Video Creator overlay.
                if (this.videoCreator) this.videoCreator._openEditor(id);
            },
            onSelect: (id) => {
                if (this.videoCreator) {
                    this.videoCreator._selectTheme(id);
                } else {
                    try {
                        const saved = JSON.parse(localStorage.getItem('vinylPlayerCreatorConfig') || '{}');
                        saved.themeId = id;
                        localStorage.setItem('vinylPlayerCreatorConfig', JSON.stringify(saved));
                    } catch { /* ignore */ }
                }
                this._refreshSettingsThemeGrid();
            },
        });
        document.getElementById('settingsNewThemeBtn')?.addEventListener('click', () => {
            if (this.videoCreator) this.videoCreator._openEditor();
        });
        // Editor saves/deletes inside the Video Creator refresh the Settings grid.
        if (this.videoCreator) this.videoCreator._onLibraryChanged = () => this._refreshSettingsThemeGrid();
        this._refreshSettingsThemeGrid = () => {
            const selectedId = this.videoCreator && this.videoCreator.config.theme
                ? this.videoCreator.config.theme.id
                : savedSelectedId();
            this._settingsLibrary.render(grid, {
                selectedId,
                searchInput: document.getElementById('settingsThemeSearch'),
                catsContainer: document.getElementById('settingsThemeCats'),
            });
        };
        this._refreshSettingsThemeGrid();
    }

    init() {
        console.log("VinylPlayer.init() called");
        // Local-file-only player
        this.setupEventListeners();
        this.setupToneArmDrag();
        this.setupLocalMediaListeners();
        this.setupMobileShell();
        this.updateLanguage(this.currentLang);
        this.checkHoliday();
        this.updateSettings();
        this.setupAppearanceSettings();
        this.setupSettingsThemeLibrary();

        // Ensure vinyl is initially stationary and tonearm is off
        this.stopRotation();
        this.moveToneArmOffRecord();
        this.syncLyricsEmptyState();
        this._syncSpeedButtons(this.localAudio.playbackRate || 1);
        this._syncSleepButtons();

        // PWA Install Prompt
        window.addEventListener('beforeinstallprompt', (e) => {
            e.preventDefault();
            this.deferredPrompt = e;
            if (this.elements.installBtn) {
                this.elements.installBtn.hidden = false;
                this.elements.installBtn.style.display = 'flex';
            }
        }, (info) => {
            if (Array.isArray(info.playlist) && info.playlist.length) {
                this.syncYouTubePlaylist(info.playlist, playlistId);
            }
            if (Number.isFinite(info.currentTime) && Number.isFinite(info.duration)) {
                this.elements.currentTime.textContent = this.formatTime(info.currentTime);
                this.elements.duration.textContent = this.formatTime(info.duration);
                this.elements.progressBar.value = info.duration ? (info.currentTime / info.duration) * 100 : 0;
                this.syncActiveChapter(info.currentTime);
            }
        });

        const oldYouTubeMode = localStorage.getItem('oldYouTubeMode') === 'true';
        if (this.elements.oldYouTubeModeToggle) this.elements.oldYouTubeModeToggle.checked = oldYouTubeMode;
        document.body.classList.toggle('old-youtube-mode', oldYouTubeMode);
    }



    // Helper to update desc item
    updateDesc(author, title) {
        const descItem = document.querySelector('.desc-item');
        if (descItem) descItem.textContent = `${author} - ${title}`;
    }

    // Update the song-info-capsule pill text
    updateSongCapsule(title) {
        const songTitleEl = document.querySelector('.song-title-text');
        if (songTitleEl) {
            songTitleEl.textContent = title || '';
        }
        const capsule = document.querySelector('.song-info-capsule');
        if (capsule) {
            capsule.style.display = title ? 'inline-flex' : 'none';
        }
    }

    // "Chapter 32 of 250" — the count form shown instead of the chapter name.
    _chapterCountLabel(index) {
        const total = this.chapters?.length || 0;
        return total > 0 ? `Chapter ${index + 1} of ${total}` : `Chapter ${index + 1}`;
    }

    // Show/hide and update the chapter context within the combined pill
    updateChapterPill(text) {
        const separator = this.elements.songInfoSeparator;
        const contextText = this.elements.songContextText;
        if (!separator || !contextText) return;
        if (text) {
            contextText.textContent = text;
            separator.style.display = 'inline';
            contextText.style.display = 'inline';
        } else {
            separator.style.display = 'none';
            contextText.style.display = 'none';
        }
    }

    setupLocalMediaListeners() {
        // Audio events
        this.localAudio.addEventListener('play', () => this.onLocalPlay());
        this.localAudio.addEventListener('pause', () => this.onLocalPause());
        this.localAudio.addEventListener('ended', () => this.onLocalEnded());
        this.localAudio.addEventListener('timeupdate', () => this.onLocalTimeUpdate());
        this.localAudio.addEventListener('loadedmetadata', () => this.onLocalLoadedMetadata());

        // Video events
        this.localVideo.addEventListener('play', () => this.onLocalPlay());
        this.localVideo.addEventListener('pause', () => this.onLocalPause());
        this.localVideo.addEventListener('ended', () => this.onLocalEnded());
        this.localVideo.addEventListener('timeupdate', () => this.onLocalTimeUpdate());
        this.localVideo.addEventListener('loadedmetadata', () => this.onLocalLoadedMetadata());

        // A media error after 'play' fired (unsupported codec, dead source…)
        // must reset the UI: otherwise isPlaying stays true forever and the
        // play button keeps showing "pause" on a silent, sourceless element.
        const onMediaError = () => {
            const media = this.isVideo ? this.localVideo : this.localAudio;
            if (!media.error) return;
            console.warn('Media error:', media.error.message || media.error.code);
            this.isPlaying = false;
            this.stopRotation();
            this.updatePlayButtonIcon(false);
            this.updateMediaSessionPlaybackState('paused');
            if (media.error.code === 4) {
                this.showNotification('This file could not be played (unsupported format/codec).', 'error');
            }
        };
        this.localAudio.addEventListener('error', onMediaError);
        this.localVideo.addEventListener('error', onMediaError);
    }

    onLocalPlay() {
        this.isPlaying = true;
        this.startRotation();
        this.moveToneArmToRecord();
        this.updatePlayButtonIcon(true);
        // ponytail: sync playback state
        this.updateMediaSessionPlaybackState('playing');
    }

    onLocalPause() {
        this.isPlaying = false;
        this.stopRotation();
        this.updatePlayButtonIcon(false);
        // ponytail: sync playback state
        this.updateMediaSessionPlaybackState('paused');
        this._saveBookmark();
    }

    onLocalEnded() {
        this._saveBookmark();
        // End-of-track AND end-of-chapter (last chapter ends with the file —
        // the timeupdate chapter check can lose the race against 'ended').
        // _sleepFiredAt also covers the reverse race: sleep already fired and
        // cleared its flags, then a late 'ended' arrives — still must not advance.
        const justSlept = this._sleepFiredAt && (Date.now() - this._sleepFiredAt < 3000);
        if (this._sleepAtEnd || this._sleepAtChapterEnd || justSlept) {
            this._resetSleepTimer();
            this.isPlaying = false;
            this.stopRotation();
            this.updatePlayButtonIcon(false);
            return;
        }
        if (this.loopMode === 'track') {
            const media = this.isVideo ? this.localVideo : this.localAudio;
            media.currentTime = 0;
            media.play().catch(() => {});
            return;
        }
        // Repeat all wraps the playlist; repeat off stops at the last track.
        if (this.loopMode !== 'all' && !this.playlistManager.hasNextTrack()) {
            this.isPlaying = false;
            this.stopRotation();
            this.updatePlayButtonIcon(false);
            return;
        }
        this.isPlaying = false;
        this.stopRotation();
        this.updatePlayButtonIcon(false);
        this.playNext();
    }

    onLocalTimeUpdate() {
        const media = this.isVideo ? this.localVideo : this.localAudio;
        const current = media.currentTime;
        const total = media.duration;

        // Audiobook bookmark: persist position at most every ~10s of playback.
        // (Also fire shortly after a seek so manual jumps are remembered.)
        if (this._bookmarkLastSave == null || Math.abs(current - this._bookmarkLastSave) >= 10) {
            this._bookmarkLastSave = current;
            this._saveBookmark();
        }

        // Sleep timer (minutes): wall-clock deadline, checked here so it fires
        // on time even when the setTimeout was throttled in the background.
        if (this._sleepDeadline && Date.now() >= this._sleepDeadline) {
            this._fireSleepTimer();
            return;
        }

        if (this.elements.progressBar) {
            this.elements.progressBar.value = (current / total) * 100;
        }
        this._syncMobileProgress(current, total);
        if (this.elements.currentTime) {
            this.elements.currentTime.textContent = this.formatTime(current);
        }
        if (this.elements.lyricsCurrentTime) this.elements.lyricsCurrentTime.textContent = this.formatTime(current);
        if (this.elements.lyricsDuration) this.elements.lyricsDuration.textContent = this.formatTime(media.duration || 0);
        if (this.elements.lyricsProgress) {
            const progress = media.duration ? (current / media.duration) * 100 : 0;
            this.elements.lyricsProgress.value = progress;
            this.elements.lyricsProgress.style.setProperty('--progress', `${progress}%`);
        }
        if (this.elements.chaptersCurrentTime) this.elements.chaptersCurrentTime.textContent = this.formatHMS(current);
        if (this.elements.chaptersDuration) this.elements.chaptersDuration.textContent = this.formatHMS(media.duration || 0);
        if (this._sleepAtChapterEnd && this.chapters.length) {
            let sleepIndex = -1;
            for (let i = this.chapters.length - 1; i >= 0; i--) {
                if (current >= Number(this.chapters[i].startSeconds || 0)) { sleepIndex = i; break; }
            }
            if (sleepIndex >= 0) {
                const chapterEnd = this.chapters[sleepIndex + 1]?.startSeconds ?? total;
                if (Number.isFinite(chapterEnd) && current >= chapterEnd - 0.08) {
                    this._fireSleepTimer();
                    return;
                }
            }
        }
        if (this.loopMode === 'chapter' && this.chapters.length) {
            let index = -1;
            for (let i = this.chapters.length - 1; i >= 0; i--) {
                if (current >= Number(this.chapters[i].startSeconds || 0)) { index = i; break; }
            }
            if (index >= 0) {
                const end = this.chapters[index + 1]?.startSeconds ?? total;
                if (current >= end - 0.08) {
                    media.currentTime = Number(this.chapters[index].startSeconds || 0);
                    if (media.paused) media.play().catch(() => {});
                    return;
                }
            }
        }

        this.syncActiveChapter(current);
        if (this.elements.chaptersModal?.style.display === 'flex') this.syncChaptersPanel();
        this.syncLyrics(current);
        if (this.elements.amLyrics) {
            this.elements.amLyrics.currentTime = current * 1000;
            this.elements.amLyrics.paused = media.paused;
        }
    }

    syncActiveChapter(currentTime) {
        if (!this.chapters.length || !Number.isFinite(currentTime)) return;
        let index = 0;
        for (let i = this.chapters.length - 1; i >= 0; i--) {
            if (currentTime >= Number(this.chapters[i].startSeconds || 0)) { index = i; break; }
        }
        if (index === this.currentChapterIndex && this.elements.chapterList?.children?.[index]?.classList.contains('active')) return;
        this.currentChapterIndex = index;
        this.updateChapterPill(this._chapterCountLabel(index));
        this._syncMobileChapterLine(currentTime);
        this.elements.chapterList?.querySelectorAll('.chapter-item').forEach((item, i) => {
            item.classList.toggle('active', i === index);
            const marker = item.querySelector('.chapter-marker');
            if (marker) marker.textContent = i === index ? '▶' : String(i + 1);
        });
        if (this.elements.chaptersModal?.style.display === 'flex') {
            this.elements.chapterList?.children?.[index]?.scrollIntoView({ block: 'nearest' });
        }
    }

    onLocalLoadedMetadata() {
        const media = this.isVideo ? this.localVideo : this.localAudio;
        if (this.elements.duration) {
            this.elements.duration.textContent = this.formatTime(media.duration);
        }
        this._syncMobileProgress(media.currentTime || 0, media.duration || 0);
        this._renderMobileLibrary();
        if (this.elements.chaptersModal?.style.display === 'flex') this.renderChapters();
        this._maybeResumeBookmark(media);
    }

    // Audiobook bookmarks: remember where you left off in .m4b books (and
    // long-form .mp3/.m4a) and resume there next time the file is loaded.
    // Keyed by file name+size; cleared near the end so finished books restart.
    _bookmarkKey(track) {
        if (!track?.file) return null;
        const ext = (track.file.name.split('.').pop() || '').toLowerCase();
        if (!['m4b', 'mp3', 'm4a'].includes(ext)) return null;
        return `vinylPlayerBookmark:${track.file.name}|${track.file.size}`;
    }

    _saveBookmark() {
        try {
            const track = this._bookmarkTrack || this.playlistManager.getCurrentTrack?.();
            const key = this._bookmarkKey(track);
            if (!key) return;
            const media = this.isVideo ? this.localVideo : this.localAudio;
            const t = media.currentTime;
            const d = media.duration;
            if (!Number.isFinite(t)) return;
            const hasDuration = Number.isFinite(d) && d > 0;
            // Only remember positions past the opening seconds…
            if (t < 5) return;
            // …and forget them near the end (finished books restart).
            // Margin scales with duration so short files keep a usable window.
            const endMargin = hasDuration ? Math.min(15, Math.max(1, d * 0.02)) : 0;
            if (hasDuration && t >= d - endMargin) {
                localStorage.removeItem(key);
                return;
            }
            localStorage.setItem(key, String(Math.floor(t)));
        } catch { /* storage unavailable: bookmarks are best-effort */ }
    }

    _maybeResumeBookmark(media) {
        try {
            const track = this.playlistManager.getCurrentTrack?.();
            const key = this._bookmarkKey(track);
            if (!key || !Number.isFinite(media.duration)) return;
            this._bookmarkTrack = track;
            const saved = parseFloat(localStorage.getItem(key) || '');
            const startMargin = Math.min(10, Math.max(1, media.duration * 0.02));
            // Only resume into the middle of the book (not at the very start,
            // and not past the end).
            if (Number.isFinite(saved) && saved > startMargin && saved < media.duration - startMargin) {
                media.currentTime = saved;
                this.showNotification(`Resumed at ${this.formatHMS(saved)}`, 'success');
            }
        } catch { /* best-effort */ }
    }

    /* ------------- Mobile app shell (library-first, phone widths) ------------- */

    setupMobileShell() {
        const $ = (id) => document.getElementById(id);
        if (!$('mobileShell')) return;
        this._mobile = {
            shell: $('mobileShell'), topbar: $('mobileTopbar'),
            libraryView: $('mobileLibraryView'), playerView: $('mobilePlayerView'),
            lyricsBtn: $('mobileLyricsBtn'), chaptersBtn: $('mobileChaptersBtn'), moreBtn: $('mobileMoreBtn'),
            appBtn: $('mobileAppBtn'), importBtn: $('mobileImportBtn'), backBtn: $('mobileBackBtn'),
            empty: $('mobileLibraryEmpty'), albumsSection: $('mobileAlbumsSection'), albumsGrid: $('mobileAlbumsGrid'),
            booksSection: $('mobileAudiobooksSection'), booksList: $('mobileAudiobooksList'),
            songsSection: $('mobileSongsSection'), songsList: $('mobileSongsList'),
            artwork: $('mobileArtwork'), title: $('mobileTrackTitle'), artist: $('mobileTrackArtist'),
            badge: $('mobileFormatBadge'), progress: $('mobileProgress'),
            curTime: $('mobileCurrentTime'), durTime: $('mobileDuration'), chapterLine: $('mobileChapterLine'),
            prevBtn: $('mobilePrevBtn'), nextBtn: $('mobileNextBtn'), playBtn: $('mobilePlayBtn'),
            back30Btn: $('mobileBack30Btn'), fwd30Btn: $('mobileFwd30Btn'),
            speedBtn: $('mobileSpeedBtn'), sleepBtn: $('mobileSleepBtn'), repeatBtn: $('mobileRepeatBtn'),
            bookmarkBtn: $('mobileBookmarkBtn'),
            sheet: $('mobileMoreSheet'), sheetClose: $('mobileMoreCloseBtn'),
            addBookmarkBtn: $('mobileAddBookmarkBtn'), bookmarksList: $('mobileBookmarksList'),
            repeatOneToggle: $('mobileRepeatOneToggle'), shuffleToggle: $('mobileShuffleToggle'),
            speedValueBtn: $('mobileSpeedValueBtn'), sleepValueBtn: $('mobileSleepValueBtn'),
            chapterLabelNameBtn: $('mobileChapterLabelNameBtn'), chapterLabelCountBtn: $('mobileChapterLabelCountBtn'),
            coverCircleBtn: $('mobileCoverCircleBtn'), coverSquareBtn: $('mobileCoverSquareBtn'),
            queue: $('mobileMoreQueue'),
        };
        const m = this._mobile;
        // Default is the count form ("Chapter 32 of 250"); the old stored
        // 'name' preference is superseded by the V2 key.
        this._mobileChapterLabel = localStorage.getItem('mobileChapterLabelV2') || 'count';
        this._mobileCoverShape = localStorage.getItem('mobileCoverShape') || 'circle';
        m.shell.hidden = false;
        m.chapterLabelNameBtn?.classList.toggle('is-active', this._mobileChapterLabel !== 'count');
        m.chapterLabelCountBtn?.classList.toggle('is-active', this._mobileChapterLabel === 'count');
        m.coverCircleBtn?.classList.toggle('is-active', this._mobileCoverShape !== 'square');
        m.coverSquareBtn?.classList.toggle('is-active', this._mobileCoverShape === 'square');
        m.artwork?.classList.toggle('is-square', this._mobileCoverShape === 'square');
        if (m.shuffleToggle) m.shuffleToggle.checked = !!this.shuffleMode;

        m.appBtn?.addEventListener('click', () => this._showMobileView('library'));
        m.backBtn?.addEventListener('click', () => this._showMobileView('library'));
        m.importBtn?.addEventListener('click', () => { if (this.elements.urlModal) this.elements.urlModal.style.display = 'flex'; });
        m.lyricsBtn?.addEventListener('click', () => {
            if (this.elements.lyricsModal) this.elements.lyricsModal.style.display = 'flex';
        });
        m.chaptersBtn?.addEventListener('click', () => {
            if (this.elements.showChaptersToggle && !this.elements.showChaptersToggle.checked) {
                this.elements.showChaptersToggle.checked = true;
                this.updateSettings();
            }
            this.toggleChapterMenu();
        });
        m.moreBtn?.addEventListener('click', () => this._openMobileMore());
        m.sheetClose?.addEventListener('click', () => this._closeMobileMore());
        m.sheet?.addEventListener('click', (e) => { if (e.target === m.sheet) this._closeMobileMore(); });
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape') this._closeMobileMore(); });

        m.title?.addEventListener('click', () => this.showSongInfo());
        m.prevBtn?.addEventListener('click', () => this.playPrevious());
        m.nextBtn?.addEventListener('click', () => this.playNext());
        m.playBtn?.addEventListener('click', () => this.togglePlay());
        m.back30Btn?.addEventListener('click', () => this.seekBy(-30));
        m.fwd30Btn?.addEventListener('click', () => this.seekBy(30));
        m.speedBtn?.addEventListener('click', () => this.cycleSpeed());
        m.speedValueBtn?.addEventListener('click', () => this.cycleSpeed());
        m.sleepBtn?.addEventListener('click', () => this.cycleSleepTimer());
        m.sleepValueBtn?.addEventListener('click', () => this.cycleSleepTimer());
        m.repeatBtn?.addEventListener('click', () => this.cycleRepeat());
        m.bookmarkBtn?.addEventListener('click', () => this._addMobileBookmark());
        m.addBookmarkBtn?.addEventListener('click', () => this._addMobileBookmark());
        m.repeatOneToggle?.addEventListener('change', () => {
            this.loopMode = m.repeatOneToggle.checked ? 'track' : (this.loopMode === 'track' ? 'off' : this.loopMode);
            localStorage.setItem('loopMode', this.loopMode);
            if (this.elements.loopModeSelect) this.elements.loopModeSelect.value = this.loopMode;
            this.syncRepeatButton();
        });
        m.shuffleToggle?.addEventListener('change', () => {
            this.shuffleMode = !!m.shuffleToggle.checked;
            document.querySelectorAll('.lyrics-shuffle-btn').forEach(b => b.classList.toggle('active', this.shuffleMode));
        });
        m.chapterLabelNameBtn?.addEventListener('click', () => this._setMobileChapterLabel('name'));
        m.chapterLabelCountBtn?.addEventListener('click', () => this._setMobileChapterLabel('count'));
        m.coverCircleBtn?.addEventListener('click', () => this._setMobileCoverShape('circle'));
        m.coverSquareBtn?.addEventListener('click', () => this._setMobileCoverShape('square'));

        if (m.progress) {
            m.progress.addEventListener('pointerdown', () => { this._mobileScrubbing = true; });
            m.progress.addEventListener('pointerup', () => { this._mobileScrubbing = false; });
            m.progress.addEventListener('input', (e) => {
                const media = this.isVideo ? this.localVideo : this.localAudio;
                const val = Number(e.target.value);
                e.target.style.setProperty('--progress', `${val}%`);
                if (media?.duration) {
                    media.currentTime = media.duration * (val / 100);
                    if (m.curTime) m.curTime.textContent = this._mobileFmtTime(media.currentTime);
                }
            });
            m.progress.addEventListener('change', () => { this._mobileScrubbing = false; });
        }

        this._syncSpeedButtons(this.localAudio.playbackRate || 1);
        this._syncSleepButtons();
        this.syncRepeatButton();
        this._syncMobileTrack(this.playlistManager?.getCurrentTrack?.() || null);
        this._renderMobileLibrary();
        this._renderMobileBookmarks();
        this._renderMobileQueue();
    }

    _setMobileChapterLabel(mode) {
        this._mobileChapterLabel = mode;
        localStorage.setItem('mobileChapterLabelV2', mode);
        this._mobile?.chapterLabelNameBtn?.classList.toggle('is-active', mode !== 'count');
        this._mobile?.chapterLabelCountBtn?.classList.toggle('is-active', mode === 'count');
        this._syncMobileChapterLine();
    }

    _setMobileCoverShape(shape) {
        this._mobileCoverShape = shape;
        localStorage.setItem('mobileCoverShape', shape);
        this._mobile?.coverCircleBtn?.classList.toggle('is-active', shape !== 'square');
        this._mobile?.coverSquareBtn?.classList.toggle('is-active', shape === 'square');
        this._mobile?.artwork?.classList.toggle('is-square', shape === 'square');
    }

    _showMobileView(view) {
        const m = this._mobile;
        if (!m?.shell) return;
        const player = view === 'player';
        if (m.libraryView) { m.libraryView.hidden = player; m.libraryView.classList.toggle('is-active', !player); }
        if (m.playerView) { m.playerView.hidden = !player; m.playerView.classList.toggle('is-active', player); }
        if (player) {
            const media = this.isVideo ? this.localVideo : this.localAudio;
            this._syncMobileTrack(this.playlistManager?.getCurrentTrack?.() || null);
            this._syncMobileProgress(media?.currentTime || 0, media?.duration || 0);
            this.updatePlayButtonIcon(!!this.isPlaying);
        } else {
            this._renderMobileLibrary();
        }
    }

    _openMobileMore() {
        const m = this._mobile;
        if (!m?.sheet) return;
        if (m.shuffleToggle) m.shuffleToggle.checked = !!this.shuffleMode;
        this._renderMobileBookmarks();
        this._renderMobileQueue();
        this.syncRepeatButton();
        m.sheet.hidden = false;
        requestAnimationFrame(() => m.sheet.classList.add('is-open'));
    }

    _closeMobileMore() {
        const m = this._mobile;
        if (!m?.sheet || m.sheet.hidden) return;
        m.sheet.classList.remove('is-open');
        m.sheet.hidden = true;
    }

    _mobileFmtTime(seconds) {
        return this.chapters?.length ? this.formatHMS(seconds) : this.formatTime(seconds);
    }

    _isAudiobookTrack(track, idx) {
        if (!track) return false;
        if (this.isM4bTrack(track)) return true;
        const isCurrent = idx != null && idx === this.playlistManager?.currentTrackIndex;
        if (isCurrent && this.chapters?.length) return true;
        let dur = Number(track.duration);
        if (!Number.isFinite(dur) || dur <= 0) {
            if (isCurrent) { const media = this.isVideo ? this.localVideo : this.localAudio; dur = Number(media?.duration); }
        }
        return Number.isFinite(dur) && dur >= 20 * 60;
    }

    _mobileTrackArtworkUrl(track) {
        if (!track) return null;
        // Low-power mode: only the current track shows artwork in the library.
        if (this._isLowPower() && this.playlistManager?.getCurrentTrack?.() !== track) return null;
        if (track.artworkUrl) return track.artworkUrl;
        if (track._mobileCoverUrl) return track._mobileCoverUrl;
        if (track.coverFile) {
            try { track._mobileCoverUrl = URL.createObjectURL(track.coverFile); return track._mobileCoverUrl; } catch { return null; }
        }
        return track.artworkThumbUrl || null;
    }

    _playMobileTrack(idx) {
        const queue = this.playlistManager?.playlist || [];
        if (idx < 0 || idx >= queue.length) return;
        this._closeMobileMore();
        this.playlistManager.currentTrackIndex = idx;
        this._showMobileView('player');
        this.playTrack(this.playlistManager.getCurrentTrack());
    }

    _renderMobileLibrary() {
        const m = this._mobile;
        if (!m?.shell) return;
        const queue = this.playlistManager?.playlist || [];
        const currentIdx = this.playlistManager?.currentTrackIndex ?? -1;
        if (m.empty) m.empty.hidden = queue.length > 0;

        const audiobookIdx = new Set();
        queue.forEach((t, i) => { if (this._isAudiobookTrack(t, i)) audiobookIdx.add(i); });

        // Albums: same embedded album tag, else same source folder.
        const groups = new Map();
        queue.forEach((track, idx) => {
            if (audiobookIdx.has(idx)) return;
            const folder = track.folder || '';
            const key = track.album ? `album:${String(track.album).toLowerCase()}`
                : folder ? `folder:${folder.toLowerCase()}` : null;
            if (!key) return;
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(idx);
        });
        const groupedIdx = new Set([...groups.values()].flat());
        const albumList = [...groups.entries()]
            .map(([key, idxs]) => {
                const first = queue[idxs[0]];
                const name = first.album || (first.folder ? first.folder.split('/').filter(Boolean).pop() : '') || 'Album';
                const artist = first.artist || first.author || '';
                return { key, idxs, name, artist, firstIdx: idxs[0] };
            })
            .sort((a, b) => a.name.localeCompare(b.name));

        if (m.albumsSection) {
            m.albumsSection.hidden = !albumList.length;
            if (m.albumsGrid) {
                m.albumsGrid.innerHTML = '';
                albumList.forEach(album => {
                    const first = queue[album.firstIdx];
                    const active = album.idxs.includes(currentIdx);
                    const card = document.createElement('button');
                    card.type = 'button';
                    card.className = 'mobile-album-card' + (active ? ' is-active' : '');
                    const art = this._mobileTrackArtworkUrl(first);
                    card.innerHTML = `${art
                        ? `<img class="mobile-album-art" src="${this._escHtml(art)}" alt="">`
                        : `<span class="mobile-album-art mobile-album-art--placeholder" aria-hidden="true">♪</span>`}
                        <span class="mobile-album-name">${this._escHtml(album.name)}</span>
                        <span class="mobile-album-meta">${album.artist ? this._escHtml(album.artist) + ' · ' : ''}${album.idxs.length} track${album.idxs.length !== 1 ? 's' : ''}</span>`;
                    card.addEventListener('click', () => this._playMobileTrack(album.firstIdx));
                    m.albumsGrid.appendChild(card);
                });
            }
        }

        if (m.booksSection) {
            const books = [...audiobookIdx].sort((a, b) => a - b);
            m.booksSection.hidden = !books.length;
            if (m.booksList) {
                m.booksList.innerHTML = '';
                books.forEach(idx => {
                    const track = queue[idx];
                    const isCurrent = idx === currentIdx;
                    const card = document.createElement('button');
                    card.type = 'button';
                    card.className = 'mobile-book-card' + (isCurrent ? ' is-active' : '');
                    const art = this._mobileTrackArtworkUrl(track);
                    let progress = '';
                    if (isCurrent && this.chapters?.length) {
                        const media = this.isVideo ? this.localVideo : this.localAudio;
                        const left = (Number(media?.duration) || 0) - (Number(media?.currentTime) || 0);
                        progress = `Chapter ${this.currentChapterIndex + 1} of ${this.chapters.length}`
                            + (left > 0 ? ` · ${left >= 3600 ? `${Math.floor(left / 3600)}h left` : `${this.formatTime(left)} left`}` : '');
                    } else if (Number.isFinite(track.duration) && track.duration > 0) {
                        progress = this.formatHMS(track.duration);
                    }
                    card.innerHTML = `${art
                        ? `<img class="mobile-book-art" src="${this._escHtml(art)}" alt="">`
                        : `<span class="mobile-book-art mobile-book-art--placeholder" aria-hidden="true">♪</span>`}
                        <span class="mobile-book-info">
                            <span class="mobile-book-title">${this._escHtml(track.title || 'Unknown')}</span>
                            <span class="mobile-book-meta">${this._escHtml(track.artist || track.author || '')}${progress ? ` · ${progress}` : ''}</span>
                        </span><span class="mobile-book-resume">Resume</span>`;
                    card.addEventListener('click', () => this._playMobileTrack(idx));
                    m.booksList.appendChild(card);
                });
            }
        }

        if (m.songsSection) {
            const songs = queue.map((t, i) => i).filter(i => !audiobookIdx.has(i) && !groupedIdx.has(i));
            m.songsSection.hidden = !songs.length;
            if (m.songsList) {
                m.songsList.innerHTML = '';
                songs.forEach(idx => {
                    const track = queue[idx];
                    const row = document.createElement('button');
                    row.type = 'button';
                    row.className = 'mobile-song-row' + (idx === currentIdx ? ' is-active' : '');
                    const art = this._mobileTrackArtworkUrl(track);
                    const dur = Number.isFinite(track.duration) && track.duration > 0 ? this.formatTime(track.duration)
                        : (idx === currentIdx ? this._mobileFmtTime((this.isVideo ? this.localVideo : this.localAudio)?.duration || 0) : '');
                    row.innerHTML = `${art
                        ? `<img class="mobile-song-art" src="${this._escHtml(art)}" alt="">`
                        : `<span class="mobile-song-art mobile-song-art--placeholder" aria-hidden="true">♪</span>`}
                        <span class="mobile-song-info">
                            <span class="mobile-song-title">${this._escHtml(track.title || 'Unknown')}</span>
                            <span class="mobile-song-sub">${track.artist || track.author ? `♫ ${this._escHtml(track.artist || track.author)}` : (track.isVideo ? 'Video' : 'Audio')}</span>
                        </span><span class="mobile-song-duration">${dur}</span>`;
                    row.addEventListener('click', () => this._playMobileTrack(idx));
                    m.songsList.appendChild(row);
                });
            }
        }
    }

    _renderMobileQueue() {
        const m = this._mobile;
        if (!m?.queue) return;
        const queue = this.playlistManager?.playlist || [];
        const currentIdx = this.playlistManager?.currentTrackIndex ?? -1;
        m.queue.innerHTML = '';
        if (!queue.length) {
            m.queue.innerHTML = '<p class="mobile-queue-empty">Queue is empty</p>';
            return;
        }
        const head = document.createElement('p');
        head.className = 'mobile-queue-head';
        const upcoming = Math.max(0, queue.length - currentIdx - 1);
        head.textContent = `COMING UP · ${upcoming} of ${queue.length}`;
        m.queue.appendChild(head);
        queue.forEach((track, idx) => {
            const row = document.createElement('div');
            row.className = 'mobile-queue-item' + (idx === currentIdx ? ' is-active' : '') + (idx === currentIdx + 1 ? ' is-up-next' : '');
            const dur = Number.isFinite(track.duration) && track.duration > 0 ? this.formatTime(track.duration)
                : (idx === currentIdx ? this.formatTime((this.isVideo ? this.localVideo : this.localAudio)?.duration || 0) : '—');
            row.innerHTML = `<span class="mobile-queue-num">${String(idx + 1).padStart(2, '0')}</span>
                <span class="mobile-queue-info">
                    <span class="mobile-queue-title">${this._escHtml(track.title || 'Unknown')}</span>
                    <span class="mobile-queue-sub">${this._escHtml(track.artist || track.author ? `♫ ${track.artist || track.author}` : (track.isVideo ? 'Video' : 'Audio'))}</span>
                </span><span class="mobile-queue-duration">${dur}</span>
                ${idx === currentIdx + 1 ? '<span class="mobile-queue-upnext">Up next</span>' : ''}
                <button class="mobile-queue-playnext" type="button" aria-label="Play next" title="Play next">⤓</button>
                <button class="mobile-queue-remove" type="button" aria-label="Remove">✕</button>`;
            row.addEventListener('click', () => this._playMobileTrack(idx));
            row.querySelector('.mobile-queue-playnext')?.addEventListener('click', (e) => {
                e.stopPropagation();
                this.moveQueueTrack(idx, 'play-next');
            });
            row.querySelector('.mobile-queue-remove')?.addEventListener('click', (e) => {
                e.stopPropagation();
                this.removeFromQueue(idx);
            });
            m.queue.appendChild(row);
        });
    }

    _mobileBookmarkKey(track) {
        if (!track) return null;
        if (track.file) return `${track.file.name}|${track.file.size}`;
        return `${track.title || ''}|${track.artist || ''}`;
    }

    _loadManualBookmarks() {
        try { return JSON.parse(localStorage.getItem('vinylPlayerManualBookmarks') || '{}') || {}; }
        catch { return {}; }
    }

    _saveManualBookmarks(map) {
        try { localStorage.setItem('vinylPlayerManualBookmarks', JSON.stringify(map)); } catch { /* best-effort */ }
    }

    _addMobileBookmark() {
        const track = this.playlistManager?.getCurrentTrack?.();
        const key = this._mobileBookmarkKey(track);
        const media = this.isVideo ? this.localVideo : this.localAudio;
        if (!track || !key || !Number.isFinite(media?.currentTime)) {
            this.showNotification('No track playing', 'error');
            return;
        }
        const time = Math.floor(media.currentTime);
        const chapter = this.chapters?.length
            ? (this.chapters[this.currentChapterIndex]?.title || `Chapter ${this.currentChapterIndex + 1}`) : null;
        const map = this._loadManualBookmarks();
        if (!Array.isArray(map[key])) map[key] = [];
        map[key].push({ time, chapter, created: Date.now() });
        map[key].sort((a, b) => a.time - b.time);
        this._saveManualBookmarks(map);
        this._renderMobileBookmarks();
        this.showNotification(`Bookmark added at ${this.formatHMS(time)}`, 'success');
    }

    _renderMobileBookmarks() {
        const m = this._mobile;
        if (!m?.bookmarksList) return;
        const track = this.playlistManager?.getCurrentTrack?.();
        const key = this._mobileBookmarkKey(track);
        const list = m.bookmarksList;
        list.innerHTML = '';
        if (!track || !key) {
            list.innerHTML = '<p class="mobile-bookmarks-empty">No bookmarks yet.</p>';
            return;
        }
        const entries = [];
        const autoKey = this._bookmarkKey(track);
        const autoVal = autoKey ? parseFloat(localStorage.getItem(autoKey) || '') : NaN;
        if (Number.isFinite(autoVal) && autoVal > 0) entries.push({ time: Math.floor(autoVal), label: 'Resume', chapter: null });
        const manual = this._loadManualBookmarks()[key] || [];
        manual.forEach((b, i) => entries.push({ time: b.time, label: null, chapter: b.chapter || null, manualIndex: i }));
        if (!entries.length) {
            list.innerHTML = '<p class="mobile-bookmarks-empty">No bookmarks yet.</p>';
            return;
        }
        entries.forEach(entry => {
            const row = document.createElement('div');
            row.className = 'mobile-bookmark-row';
            row.innerHTML = `<button class="mobile-bookmark-main" type="button">
                    <span class="mobile-bookmark-time">${this.formatHMS(entry.time)}</span>
                    ${entry.label ? `<span class="mobile-bookmark-tag">${entry.label}</span>` : ''}
                    ${entry.chapter ? `<span class="mobile-bookmark-chapter">${this._escHtml(entry.chapter)}</span>` : ''}
                </button>
                ${entry.manualIndex != null ? '<button class="mobile-bookmark-delete" type="button" aria-label="Delete bookmark">✕</button>' : ''}`;
            row.querySelector('.mobile-bookmark-main')?.addEventListener('click', () => {
                const media = this.isVideo ? this.localVideo : this.localAudio;
                if (media) media.currentTime = entry.time;
                this._closeMobileMore();
                this._showMobileView('player');
            });
            row.querySelector('.mobile-bookmark-delete')?.addEventListener('click', () => {
                const map = this._loadManualBookmarks();
                if (Array.isArray(map[key])) {
                    map[key].splice(entry.manualIndex, 1);
                    this._saveManualBookmarks(map);
                }
                this._renderMobileBookmarks();
            });
            list.appendChild(row);
        });
    }

    _syncMobileTrack(track) {
        const m = this._mobile;
        if (!m?.shell) return;
        if (!track) {
            if (m.title) m.title.textContent = 'No Song Playing';
            if (m.artist) m.artist.textContent = '';
            if (m.badge) m.badge.hidden = true;
            if (m.artwork) { m.artwork.style.backgroundImage = ''; m.artwork.classList.remove('has-art'); }
            if (m.chapterLine) { m.chapterLine.hidden = true; m.chapterLine.textContent = ''; }
            this._syncMobileProgress(0, 0);
            return;
        }
        const isCurrent = this.playlistManager?.getCurrentTrack?.() === track;
        const titleText = (isCurrent && this.elements.textTitle?.textContent) || track.title || 'Unknown Title';
        let artistText = (isCurrent && this.elements.lyricsTrackArtist?.textContent) || track.artist || track.author || '';
        if (artistText === 'Local File') artistText = track.artist || track.author || '';
        if (m.title) m.title.textContent = titleText;
        if (m.artist) m.artist.textContent = artistText;
        const sourceName = String(track.file?.name || track.title || track.source || '');
        const extMatch = sourceName.match(/\.([a-z0-9]{2,5})(?:[?#]|$)/i);
        if (m.badge) {
            if (track.isYouTube) {
                m.badge.textContent = 'YouTube';
                m.badge.hidden = false;
            } else {
                m.badge.textContent = extMatch ? extMatch[1].toUpperCase() : '';
                m.badge.hidden = !extMatch;
            }
        }
        this._syncMobileArtworkFromVinyl();
        this._syncMobileChapterLine();
        this._renderMobileBookmarks();
        this._renderMobileLibrary();
    }

    _syncMobileArtworkFromVinyl() {
        const m = this._mobile;
        if (!m?.artwork) return;
        const bg = this.elements.vinylCover?.style?.backgroundImage || '';
        const match = bg.match(/url\(["']?([^"')]+)["']?\)/);
        const url = match ? match[1] : '';
        if (url && !url.includes('vinyl.png')) { // matches vinyl.png / newvinyl.png / xmasvinyl.png placeholders
            m.artwork.style.backgroundImage = `url("${url}")`;
            m.artwork.classList.add('has-art');
        } else {
            const track = this.playlistManager?.getCurrentTrack?.();
            const art = this._mobileTrackArtworkUrl(track);
            if (art) {
                m.artwork.style.backgroundImage = `url("${art}")`;
                m.artwork.classList.add('has-art');
            } else {
                m.artwork.style.backgroundImage = '';
                m.artwork.classList.remove('has-art');
            }
        }
    }

    _syncMobileProgress(current, total) {
        const m = this._mobile;
        if (!m?.progress) return;
        const pct = Number.isFinite(total) && total > 0 ? (current / total) * 100 : 0;
        if (!this._mobileScrubbing) m.progress.value = pct;
        m.progress.style.setProperty('--progress', `${pct}%`);
        if (m.curTime) m.curTime.textContent = this._mobileFmtTime(current || 0);
        if (m.durTime && Number.isFinite(total)) m.durTime.textContent = this._mobileFmtTime(total || 0);
    }

    _syncMobileChapterLine(currentTime) {
        const m = this._mobile;
        if (!m?.chapterLine) return;
        if (!this.chapters?.length) {
            m.chapterLine.hidden = true;
            m.chapterLine.textContent = '';
            return;
        }
        const media = this.isVideo ? this.localVideo : this.localAudio;
        const t = Number.isFinite(currentTime) ? currentTime : (Number(media?.currentTime) || 0);
        let idx = 0;
        for (let i = this.chapters.length - 1; i >= 0; i--) {
            if (t >= Number(this.chapters[i].startSeconds || 0)) { idx = i; break; }
        }
        m.chapterLine.textContent = this._mobileChapterLabel === 'count'
            ? `Chapter ${idx + 1} of ${this.chapters.length}`
            : (this.chapters[idx].title || `Chapter ${idx + 1}`);
        m.chapterLine.hidden = false;
    }

    setupEventListeners() {
        document.querySelectorAll('.js-seek-input').forEach(input => input.addEventListener('input', (event) => {
            const media = this.isVideo ? this.localVideo : this.localAudio;
            const value = Number(event.target.value);
            event.target.style.setProperty('--progress', `${value}%`);
            if (media?.duration) media.currentTime = (value / 100) * media.duration;
        }));
        this.elements.lyricsPrevBtn?.addEventListener('click', () => this.playPrevious());
        this.elements.lyricsNextBtn?.addEventListener('click', () => this.playNext());
        this.elements.lyricsPlayBtn?.addEventListener('click', () => this.togglePlay());
        this.elements.chaptersPrevBtn?.addEventListener('click', () => this.playPrevious());
        this.elements.chaptersNextBtn?.addEventListener('click', () => this.playNext());
        this.elements.chaptersPlayBtn?.addEventListener('click', () => this.togglePlay());
        document.querySelectorAll('.lyrics-repeat-btn').forEach(btn => btn.addEventListener('click', () => this.cycleRepeat()));
        document.querySelectorAll('.lyrics-shuffle-btn').forEach(btn => btn.addEventListener('click', () => {
            this.shuffleMode = !this.shuffleMode;
            document.querySelectorAll('.lyrics-shuffle-btn').forEach(b => b.classList.toggle('active', this.shuffleMode));
            if (this._mobile?.shuffleToggle) this._mobile.shuffleToggle.checked = this.shuffleMode;
        }));
        this.elements.lyricsVolume?.addEventListener('input', (event) => this.setVolume(Number(event.target.value)));
        this.elements.chaptersVolume?.addEventListener('input', (event) => this.setVolume(Number(event.target.value)));
        this.elements.lyricsVolumeBtn?.addEventListener('click', () => this.toggleMute());
        this.elements.chaptersVolumeBtn?.addEventListener('click', () => this.toggleMute());
        this.elements.lyricsMuteBtn?.addEventListener('click', () => this.toggleMute());
        document.querySelectorAll('.js-mute-btn').forEach(btn => btn.addEventListener('click', () => this.toggleMute()));
        this.elements.lyricsTabPlayer?.addEventListener('click', () => this.setLyricsMobileTab('player'));
        this.elements.lyricsTabLyrics?.addEventListener('click', () => this.setLyricsMobileTab('lyrics'));
        document.querySelectorAll('[data-seek]').forEach(btn => btn.addEventListener('click', () => this.seekBy(Number(btn.dataset.seek))));
        document.querySelectorAll('.lyrics-speed-btn').forEach(btn => btn.addEventListener('click', () => this.cycleSpeed()));
        document.querySelectorAll('.lyrics-sleep-btn').forEach(btn => btn.addEventListener('click', () => this.cycleSleepTimer()));
        this.elements.chaptersTabPlayer?.addEventListener('click', () => this.setChaptersMobileTab('player'));
        this.elements.chaptersTabChapters?.addEventListener('click', () => this.setChaptersMobileTab('chapters'));
        this.elements.chaptersCloseBtn?.addEventListener('click', () => {
            if (this.elements.chaptersModal) this.elements.chaptersModal.style.display = 'none';
            this.elements.chaptersModal?.classList.remove('lyrics-immersive');
            this.elements.chaptersImmersiveBtn?.setAttribute('aria-pressed', 'false');
            this.setChaptersMobileTab('player');
        });
        this.elements.chaptersImmersiveBtn?.addEventListener('click', () => {
            const immersive = this.elements.chaptersModal.classList.toggle('lyrics-immersive');
            this.elements.chaptersImmersiveBtn.setAttribute('aria-pressed', String(immersive));
        });
        this.elements.lyricsImmersiveBtn?.addEventListener('click', () => {
            const immersive = this.elements.lyricsModal.classList.toggle('lyrics-immersive');
            this.elements.lyricsImmersiveBtn.setAttribute('aria-pressed', String(immersive));
        });
        this.elements.lyricsFullscreenBtn?.addEventListener('click', () => {
            const modal = this.elements.lyricsModal;
            const fullscreen = modal.classList.toggle('lyrics-fullscreen');
            this.elements.lyricsFullscreenBtn.textContent = fullscreen ? '⤢ Windowed' : '⛶ Fullscreen';
            if (fullscreen && modal.requestFullscreen) modal.requestFullscreen().catch(() => {});
            if (!fullscreen && document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
        });
        this.elements.amLyrics?.addEventListener('line-click', (event) => {
            const media = this.isVideo ? this.localVideo : this.localAudio;
            const timestamp = Number(event.detail?.timestamp);
            if (media && Number.isFinite(timestamp)) {
                media.currentTime = timestamp / 1000;
                media.play().catch(() => {});
            }
        });
        // Menu Toggle
        if (this.elements.menuToggle && this.elements.menuItems) {
            this.elements.menuToggle.addEventListener('click', () => {
                this.elements.menuItems.classList.toggle('active');
            });
        }

        // desc-toggle (?) is now combined into song-info-capsule — no separate click handler needed

        // Chapter Menu Close
        if (this.elements.chapterCloseBtn) {
            this.elements.chapterCloseBtn.addEventListener('click', () => {
                this.elements.chapterMenu.style.display = 'none';
            });
        }

        // Lyrics Toggle
        if (this.elements.lyricsToggle) {
            this.elements.lyricsToggle.addEventListener('click', () => {
                this.elements.lyricsModal.style.display = 'flex';
            });
        }

        if (this.elements.lyricsCloseBtn) {
            this.elements.lyricsCloseBtn.addEventListener('click', () => {
                this.elements.lyricsModal.classList.remove('lyrics-fullscreen');
                this.elements.lyricsModal.classList.remove('lyrics-immersive');
                this.elements.lyricsImmersiveBtn?.setAttribute('aria-pressed', 'false');
                this.setLyricsMobileTab('player');
                if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
                this.elements.lyricsModal.style.display = 'none';
            });
        }

        // Feedback Button
        const feedbackBtn = document.getElementById('feedbackBtn');
        if (feedbackBtn) {
            feedbackBtn.addEventListener('click', () => {
                window.open("https://forms.gle/xySxypnKc1x5aVZH6", "_blank");
            });
        }

        // Install Button
        if (this.elements.installBtn) {
            this.elements.installBtn.addEventListener('click', () => {
                this.installApp();
            });
        }

        // Download Button
        const downloadBtn = document.getElementById('downloadBtn');
        if (downloadBtn) {
            downloadBtn.addEventListener('click', () => {
                this.downloadPlaylist();
            });
        }
        const importPlaylistBtn = document.getElementById('importPlaylistBtn');
        const playlistFileInput = document.getElementById('playlistFileInput');
        importPlaylistBtn?.addEventListener('click', () => playlistFileInput?.click());
        playlistFileInput?.addEventListener('change', async (event) => {
            const file = event.target.files?.[0];
            if (file) await this.importPlaylistText(await file.text());
            event.target.value = '';
        });

        // Settings
        if (this.elements.settingsBtn) {
            this.elements.settingsBtn.addEventListener('click', () => {
                if (this.elements.settingsModal) {
                    this.elements.settingsModal.style.display = 'flex';
                    this.elements.settingsModal.setAttribute('aria-hidden', 'false');
                    this._refreshSettingsThemeGrid?.();
                }
                this.elements.menuItems.classList.remove('active'); // Close menu
            });
        }

        // Now-playing title (nav bar shows the track title while playing) →
        // song information panel. Playback is never interrupted.
        this.elements.navPlayerBtn?.addEventListener('click', () => this.showSongInfo());
        document.getElementById('songInfoCloseBtn')?.addEventListener('click', () => this.closeSongInfo());
        document.getElementById('songInfoModal')?.addEventListener('click', (e) => {
            if (e.target.id === 'songInfoModal') this.closeSongInfo();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') this.closeSongInfo();
        });
        this.elements.navSettingsBtn?.addEventListener('click', () => this.elements.settingsBtn?.click());
        this.elements.navQueueBtn?.addEventListener('click', () => this.toggleQueuePanel(true));
        this.elements.navLyricsBtn?.addEventListener('click', () => {
            if (this.elements.lyricsModal) this.elements.lyricsModal.style.display = 'flex';
        });
        this.elements.navChaptersBtn?.addEventListener('click', () => {
            if (this.elements.showChaptersToggle && !this.elements.showChaptersToggle.checked) {
                this.elements.showChaptersToggle.checked = true;
                this.updateSettings();
            }
            this.toggleChapterMenu();
        });

        if (this.elements.settingsCloseBtn) {
            this.elements.settingsCloseBtn.addEventListener('click', () => {
                this.elements.settingsModal.style.display = 'none';
                this.elements.settingsModal.setAttribute('aria-hidden', 'true');
            });
        }

        if (this.elements.settingsModal) {
            this.elements.settingsModal.addEventListener('click', (event) => {
                if (event.target === this.elements.settingsModal) {
                    this.elements.settingsModal.style.display = 'none';
                    this.elements.settingsModal.setAttribute('aria-hidden', 'true');
                }
            });
        }

        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && this.elements.settingsModal?.style.display === 'flex') {
                this.elements.settingsModal.style.display = 'none';
                this.elements.settingsModal.setAttribute('aria-hidden', 'true');
            }
        });

        // Language Select
        if (this.elements.languageSelect) {
            this.elements.languageSelect.addEventListener('change', (e) => {
                this.updateLanguage(e.target.value);
            });
        }
        this.elements.uiScaleSelect?.addEventListener('change', (event) => this.applyUiScale(event.target.value));
        this.loopMode = localStorage.getItem('loopMode') || 'off';
        this.syncRepeatButton();
        if (this.elements.loopModeSelect) this.elements.loopModeSelect.value = this.loopMode;
        this.elements.loopModeSelect?.addEventListener('change', (event) => {
            this.loopMode = event.target.value;
            localStorage.setItem('loopMode', this.loopMode);
            this.syncRepeatButton();
        });

        // Settings Toggles
        if (this.elements.showLocalVideoToggle) {
            this.elements.showLocalVideoToggle.addEventListener('change', () => {
                this.updateSettings();
            });
        }

        if (this.elements.showLyricsToggle) {
            this.elements.showLyricsToggle.addEventListener('change', () => {
                this.updateSettings();
            });
        }

        if (this.elements.showChaptersToggle) {
            this.elements.showChaptersToggle.addEventListener('change', () => {
                this.updateSettings();
            });
        }

        if (this.elements.showHolidayToggle) {
            this.elements.showHolidayToggle.addEventListener('change', () => {
                this.checkHoliday(); // This handles the logic
            });
        }
        // Unified Load modal: one dialog, Files / URL / Folder cards in view at once.
        if (this.elements.loadUrlBtn) {
            this.elements.loadUrlBtn.addEventListener('click', () => {
                this.elements.urlModal.style.display = 'flex';
                this.elements.menuItems?.classList.remove('active');
            });
        }

        if (this.elements.urlLoadBtn) {
            this.elements.urlLoadBtn.addEventListener('click', () => {
                const url = this.elements.urlInput.value;
                this.loadFromUrl(url);
                this.elements.urlModal.style.display = 'none';
                this.elements.urlInput.value = '';
            });
        }

        const closeLoadModal = () => { this.elements.urlModal.style.display = 'none'; };
        if (this.elements.urlCancelBtn) {
            this.elements.urlCancelBtn.addEventListener('click', closeLoadModal);
        }
        document.getElementById('loadCancelBtn')?.addEventListener('click', closeLoadModal);

        // Drop zone inside the Files card: folders dropped here expand too.
        const loadDropZone = document.getElementById('loadDropZone');
        if (loadDropZone) {
            loadDropZone.addEventListener('dragover', (e) => {
                e.preventDefault();
                loadDropZone.classList.add('is-drag-over');
            });
            loadDropZone.addEventListener('dragleave', () => loadDropZone.classList.remove('is-drag-over'));
            loadDropZone.addEventListener('drop', async (e) => {
                e.preventDefault();
                loadDropZone.classList.remove('is-drag-over');
                const files = await this._collectDroppedFiles(e.dataTransfer);
                if (files?.length) {
                    this.handleFileUpload(files);
                    closeLoadModal();
                }
            });
        }

        document.getElementById('loadBrowseFilesBtn')?.addEventListener('click', () => this.elements.fileInput?.click());
        document.getElementById('loadBrowseFolderBtn')?.addEventListener('click', () => document.getElementById('folderInput')?.click());
        document.getElementById('folderInput')?.addEventListener('change', (e) => {
            this.handleFileUpload(e.target.files);
            this.elements.urlModal.style.display = 'none';
            this.elements.menuItems?.classList.remove('active');
            e.target.value = '';
        });

        // File Input
        if (this.elements.fileInput) {
            this.elements.fileInput.addEventListener('change', (e) => {
                this.handleFileUpload(e.target.files);
                this.elements.urlModal.style.display = 'none';
                this.elements.menuItems.classList.remove('active');
                e.target.value = '';
            });
        }

        // Drag & drop import zone
        const dropZone = document.getElementById('dropZone');
        if (dropZone) {
            const browse = document.getElementById('dropZoneBrowse');
            browse?.addEventListener('click', () => this.elements.fileInput?.click());
            let dragDepth = 0;
            dropZone.addEventListener('dragenter', (e) => {
                if (!e.dataTransfer?.types?.includes('Files')) return;
                e.preventDefault();
                dragDepth++;
                dropZone.classList.add('drag-over');
            });
            dropZone.addEventListener('dragover', (e) => { e.preventDefault(); });
            dropZone.addEventListener('dragleave', () => {
                dragDepth = Math.max(0, dragDepth - 1);
                if (dragDepth === 0) dropZone.classList.remove('drag-over');
            });
            dropZone.addEventListener('drop', async (e) => {
                e.preventDefault();
                dragDepth = 0;
                dropZone.classList.remove('drag-over');
                const files = await this._collectDroppedFiles(e.dataTransfer);
                if (files?.length) this.handleFileUpload(files);
            });
        }

        // Stop the browser from opening files dropped anywhere else
        window.addEventListener('dragover', (e) => {
            if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
        });
        window.addEventListener('drop', (e) => {
            if (e.dataTransfer?.types?.includes('Files')) e.preventDefault();
        });

        // Playback Speed
        if (this.elements.speedSelect) {
            this.elements.speedSelect.addEventListener('change', (e) => {
                this.setPlaybackSpeed(parseFloat(e.target.value));
            });
        }

        // Playback Controls
        if (this.elements.playBtn) {
            this.elements.playBtn.addEventListener('click', () => this.togglePlay());
        }

        if (document.getElementById('nextBtn')) {
            document.getElementById('nextBtn').addEventListener('click', () => this.playNext());
        }

        if (document.getElementById('prevBtn')) {
            document.getElementById('prevBtn').addEventListener('click', () => this.playPrevious());
        }

        if (this.elements.progressBar) {
            this.elements.progressBar.addEventListener('input', (e) => {
                const val = e.target.value;
                if (this.isYouTube && this.youtubePlayer) {
                    const duration = parseFloat(this.elements.duration.dataset.seconds || '0');
                    if (duration) this.youtubePlayer.command('seekTo', [duration * (val / 100), true]);
                    return;
                }
                if (this.isLocalFile) {
                    const media = this.isVideo ? this.localVideo : this.localAudio;
                    if (media.duration) {
                        media.currentTime = media.duration * (val / 100);
                    }
                }
            });
        }

        // Volume Slider
        if (this.elements.volumeSlider) {
            this.elements.volumeSlider.addEventListener('input', (e) => {
                this.setVolume(parseInt(e.target.value, 10));
            });
        }

        // Notification
        if (this.elements.notificationClose) {
            this.elements.notificationClose.addEventListener('click', () => {
                this.elements.notification.classList.remove('show');
            });
        }

        // Keyboard Shortcuts
        document.addEventListener('keydown', (e) => {
            if (e.code === 'Space') {
                e.preventDefault(); // Prevent scrolling
                this.togglePlay();
            } else if (e.code === 'ArrowUp') {
                this.setVolume(Math.min(this.volume + 5, 100));
                if (this.elements.volumeSlider) this.elements.volumeSlider.value = this.volume;
            } else if (e.code === 'ArrowDown') {
                this.setVolume(Math.max(this.volume - 5, 0));
                if (this.elements.volumeSlider) this.elements.volumeSlider.value = this.volume;
            } else if (e.code === 'ArrowRight') {
                const media = this.isVideo ? this.localVideo : this.localAudio;
                media.currentTime += 5;
            } else if (e.code === 'ArrowLeft') {
                const media = this.isVideo ? this.localVideo : this.localAudio;
                media.currentTime -= 5;
            }
        });

        if (this.elements.exportVideoBtn) {
            this.elements.exportVideoBtn.addEventListener('click', () => {
                this.elements.menuItems.classList.remove('active');
                this.exportEngine.showExportModal();
            });
        }

        // Export resolution buttons
        document.querySelectorAll('.export-res-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                const width = parseInt(btn.dataset.width, 10);
                const height = parseInt(btn.dataset.height, 10);
                const label = btn.dataset.label;
                const fps = this.exportFps || 30;
                const background = document.getElementById('exportBackgroundInput')?.files?.[0] || null;
                const theme = document.getElementById('exportThemeSelect')?.value || 'midnight';
                this.exportEngine.startExport({ width, height, label, fps, background, theme });
            });
        });

        // Export frame rate buttons
        document.querySelectorAll('.export-fps-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.export-fps-btn').forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');
                this.exportFps = parseInt(btn.dataset.fps, 10) || 30;
            });
        });

        // Export modal close button
        const exportCloseBtn = document.getElementById('exportModalCloseBtn');
        if (exportCloseBtn) {
            exportCloseBtn.addEventListener('click', () => {
                document.getElementById('exportModal').style.display = 'none';
            });
        }

        const audioToolsBtn = document.getElementById('audioToolsBtn');
        if (audioToolsBtn) {
            audioToolsBtn.addEventListener('click', () => {
                this.elements.menuItems.classList.remove('active');
                this.showFfmpegModal();
            });
        }

        if (this.elements.renderModeToggle) {
            this.elements.renderModeToggle.addEventListener('change', () => {
                this.updateSettings();
            });
        }

        // Supported Formats button
        const formatsBtn = document.getElementById('supportedFormatsBtn');
        if (formatsBtn) {
            formatsBtn.addEventListener('click', () => {
                this.elements.menuItems.classList.remove('active');
                document.getElementById('formatsModal').style.display = 'flex';
            });
        }
        const formatsCloseBtn = document.getElementById('formatsModalCloseBtn');
        if (formatsCloseBtn) {
            formatsCloseBtn.addEventListener('click', () => {
                document.getElementById('formatsModal').style.display = 'none';
            });
        }

        // Timestamp / Chapter Input button
        const timestampBtn = document.getElementById('timestampBtn');
        if (timestampBtn) {
            timestampBtn.addEventListener('click', () => {
                this.elements.menuItems.classList.remove('active');
                const modal = document.getElementById('timestampModal');
                if (modal) modal.style.display = 'flex';
                const textarea = document.getElementById('timestampInput');
                if (textarea) textarea.value = '';
            });
        }
        const timestampParseBtn = document.getElementById('timestampParseBtn');
        if (timestampParseBtn) {
            timestampParseBtn.addEventListener('click', () => this.parseTimestampInput());
        }
        const timestampCancelBtn = document.getElementById('timestampCancelBtn');
        if (timestampCancelBtn) {
            timestampCancelBtn.addEventListener('click', () => {
                document.getElementById('timestampModal').style.display = 'none';
            });
        }

        this.elements.oldYouTubeModeToggle?.addEventListener('change', (event) => {
            const enabled = event.target.checked;
            localStorage.setItem('oldYouTubeMode', enabled ? 'true' : 'false');
            document.body.classList.toggle('old-youtube-mode', enabled);
            this.elements.youtubeMount?.classList.toggle('old-youtube-video', enabled);
        });

        // Queue panel toggle
        if (this.elements.queueToggleBtn) {
            this.elements.queueToggleBtn.addEventListener('click', () => this.toggleQueuePanel());
        }
        document.getElementById('queueAddBtn')?.addEventListener('click', () => {
            this.toggleQueuePanel(false);
            this.elements.urlModal.style.display = 'flex';
            this._setLoadTab?.('file');
        });
        if (this.elements.queueCloseBtn) {
            this.elements.queueCloseBtn.addEventListener('click', () => this.toggleQueuePanel(false));
        }

        // FFmpeg modal tabs
        document.querySelectorAll('.ffmpeg-tab').forEach(tab => {
            tab.addEventListener('click', () => {
                document.querySelectorAll('.ffmpeg-tab').forEach(t => t.classList.remove('active'));
                document.querySelectorAll('.ffmpeg-tab-content').forEach(c => c.classList.remove('active'));
                tab.classList.add('active');
                const contentId = 'ffmpegTabContent' + tab.dataset.tab.charAt(0).toUpperCase() + tab.dataset.tab.slice(1);
                const content = document.getElementById(contentId);
                if (content) content.classList.add('active');
            });
        });

        // FFmpeg modal action buttons
        if (this.elements.ffmpegAnalyzeBtn) {
            this.elements.ffmpegAnalyzeBtn.addEventListener('click', () => this.ffmpegGetMetadata());
            document.getElementById('ffmpegCancelBtn')?.addEventListener('click', () => {
                if (!this._ffmpegAbort) return;
                this._ffmpegAbort.abort();
                this._ffmpegAbort = null;
                this._ffmpegSetCancelable(false);
                this._ffmpegSetStatus('Cancelled. The server stops the job and deletes its temp files.');
                this.showNotification('Operation cancelled.', 'success');
            });
        }
        if (this.elements.ffmpegConvertBtn) {
            this.elements.ffmpegConvertBtn.addEventListener('click', () => this.ffmpegConvertToFormat());
        }
        if (this.elements.ffmpegTrimBtn) {
            this.elements.ffmpegTrimBtn.addEventListener('click', () => {
                const start = parseFloat(this.elements.ffmpegTrimStart.value) || 0;
                const end = parseFloat(this.elements.ffmpegTrimEnd.value) || 30;
                this.ffmpegTrim(start, end);
            });
        }

        // Click on the whole song-info-capsule toggles chapter menu (when chapters enabled)
        if (this.elements.songInfoCapsule) {
            this.elements.songInfoCapsule.addEventListener('click', (e) => {
                // Don't trigger if clicking the chapter context text (it has its own handler)
                if (e.target === this.elements.songContextText) return;
                if (this.elements.showChaptersToggle && this.elements.showChaptersToggle.checked) {
                    this.toggleChapterMenu();
                }
            });
        }

        // Click on chapter context text cycles to next chapter
        if (this.elements.songContextText) {
            this.elements.songContextText.addEventListener('click', (e) => {
                e.stopPropagation();
                this.cycleChapter();
            });
        }

        // Close buttons for FFmpeg modal
        ['ffmpegModalCloseBtn', 'ffmpegConvertCloseBtn', 'ffmpegTrimCloseBtn'].forEach(id => {
            const btn = document.getElementById(id);
            if (btn) btn.addEventListener('click', () => {
                if (this.elements.ffmpegModal) this.elements.ffmpegModal.style.display = 'none';
            });
        });
    }

    // Expand dropped folders recursively (drag-drop) into a flat File list,
    // preserving each file's relative path on `file._relPath` so sidecars can
    // be matched by full path. Falls back to dataTransfer.files as-is.
    async _collectDroppedFiles(dataTransfer) {
        try {
            const items = [...(dataTransfer?.items || [])].filter(i => i.kind === 'file');
            if (!items.length || typeof items[0].webkitGetAsEntry !== 'function') {
                return dataTransfer?.files ? [...dataTransfer.files] : [];
            }
            const out = [];
            const walk = async (entry, prefix) => {
                if (entry.isFile) {
                    const file = await new Promise((res, rej) => entry.file(res, rej));
                    try { file._relPath = prefix ? `${prefix}/${file.name}` : file.name; } catch { /* frozen File in some browsers */ }
                    out.push(file);
                } else if (entry.isDirectory) {
                    const reader = entry.createReader();
                    let batch;
                    do {
                        batch = await new Promise((res, rej) => reader.readEntries(res, rej));
                        for (const child of batch) await walk(child, prefix ? `${prefix}/${entry.name}` : entry.name);
                    } while (batch.length);
                }
            };
            for (const item of items) {
                const entry = item.webkitGetAsEntry?.();
                if (entry) await walk(entry, '');
                else if (item.getAsFile) { const f = item.getAsFile(); if (f) out.push(f); }
            }
            return out.length ? out : (dataTransfer?.files ? [...dataTransfer.files] : []);
        } catch {
            return dataTransfer?.files ? [...dataTransfer.files] : [];
        }
    }

    // Apply a folder sidecar cover image (cover.jpg/folder.png/…) when the
    // track has no embedded art. Runs before jsmediatags onSuccess, so an
    // embedded picture still replaces it; onError keeps the sidecar.
    _applyFolderCover(track) {
        const file = track?.coverFile;
        if (!file || !this.playlistManager.getCurrentTrack || this.playlistManager.getCurrentTrack() !== track) return;
        try {
            const objectUrl = URL.createObjectURL(file);
            if (track.artworkUrl) { try { URL.revokeObjectURL(track.artworkUrl); } catch { } }
            if (track.artworkThumbUrl) { try { URL.revokeObjectURL(track.artworkThumbUrl); } catch { } }
            track.artworkUrl = objectUrl;
            track.artworkThumbUrl = null;
            this._makeThumbFromBlob(file).then(thumb => {
                if (thumb && this.playlistManager.getCurrentTrack() === track) {
                    track.artworkThumbUrl = thumb;
                    this.updateMediaSession({
                        title: this.elements.textTitle.textContent,
                        author: this.elements.textAuthor.textContent,
                        cover: thumb,
                        thumbUrl: thumb
                    });
                }
            }).catch(() => { });
            this.elements.vinylCover.style.backgroundImage = `url('${objectUrl}')`;
            if (this.elements.lyricsVinyl) this.elements.lyricsVinyl.style.backgroundImage = `url('${objectUrl}')`;
            if (this.elements.chaptersVinyl) this.elements.chaptersVinyl.style.backgroundImage = `url('${objectUrl}')`;
            this._syncMobileArtworkFromVinyl();
            this.elements.vinylCover.classList.add('has-track-cover');
            const img = new Image();
            img.crossOrigin = 'Anonymous';
            img.src = objectUrl;
            this.albumCoverImg = img;
            this.updateMediaSession({
                title: track.title,
                author: this.elements.textAuthor.textContent,
                cover: objectUrl,
                thumbUrl: track.artworkThumbUrl
            });
        } catch { /* invalid image: keep the grooved-vinyl fallback */ }
    }

    async _makeThumbFromBlob(blob) {
        const bmp = await createImageBitmap(blob);
        const small = document.createElement('canvas');
        const scale = Math.min(1, 512 / Math.max(bmp.width, bmp.height));
        small.width = Math.max(1, Math.round(bmp.width * scale));
        small.height = Math.max(1, Math.round(bmp.height * scale));
        small.getContext('2d').drawImage(bmp, 0, 0, small.width, small.height);
        return URL.createObjectURL(await new Promise(r => small.toBlob(r, 'image/jpeg', 0.85)));
    }

    // Parse "01 - Artist - Song Name" style filenames (any audio extension):
    // leading track number, then artist, then title. Falls back to the raw
    // base name when the pattern doesn't match.
    _parseTrackFilename(fileName) {
        const base = fileName.replace(/\.[^.]+$/, '');
        const m = base.match(/^\s*(\d{1,3})\s*[-–—]\s*(.+?)\s*[-–—]\s*(.+)$/);
        if (m) {
            return { trackNumber: parseInt(m[1], 10), artist: m[2].trim(), title: m[3].trim() };
        }
        return { trackNumber: null, artist: null, title: base.trim() };
    }

    _isLocalOrigin() {
        const host = location.hostname;
        return host === 'localhost' || host === '127.0.0.1' || host === '::1';
    }

    // True when the page is open on a phone/tablet over the home network, so
    // sending a file to the local server means a Wi-Fi transfer to the user's PC.
    _localTransferNotice(action = 'processing') {
        if (this._isLocalOrigin()) return '';
        return `Local network transfer: this file goes to the PC running BP Vinyl over Wi-Fi for ${action}. It is not uploaded to the internet, but it uses Wi-Fi bandwidth and temporary disk space on the PC.`;
    }

    _isLargeFile(file) {
        return !!file && Number(file.size) > LARGE_FILE_BYTES;
    }

    _isLowPower() {
        return document.body.classList.contains('low-power');
    }

    // Defer non-essential background work (tag/chapter scanning) in low-power mode
    // so playback stays responsive on weaker computers.
    _runBackground(task) {
        if (!this._isLowPower()) { task(); return; }
        if (typeof requestIdleCallback === 'function') {
            requestIdleCallback(() => { try { task(); } catch (e) { console.warn(e); } }, { timeout: 2500 });
        } else {
            setTimeout(() => { try { task(); } catch (e) { console.warn(e); } }, 900);
        }
    }

    _newJobId() {
        const raw = window.crypto?.randomUUID
            ? crypto.randomUUID().replace(/-/g, '')
            : Math.random().toString(16).slice(2) + Math.random().toString(16).slice(2);
        return raw.replace(/[^a-f0-9]/gi, '').toLowerCase().slice(0, 16).padEnd(16, '0');
    }

    async _serverFFmpegInfo() {
        try {
            const res = await fetch('/api/ffmpeg');
            if (!res.ok) return null;
            const info = await res.json();
            return info?.available ? info : null;
        } catch { return null; }
    }

    async _serverFFmpegAvailable() {
        return !!(await this._serverFFmpegInfo());
    }

    _formatBytes(bytes) {
        const n = Number(bytes);
        if (!Number.isFinite(n) || n <= 0) return '';
        if (n >= 1024 ** 3) return (n / (1024 ** 3)).toFixed(2) + ' GB';
        if (n >= 1024 ** 2) return (n / (1024 ** 2)).toFixed(1) + ' MB';
        return Math.max(1, Math.round(n / 1024)) + ' KB';
    }

    /** Cached jsmediatags read: avoids re-parsing the same file on replay/export. */
    _readTags(file, handlers) {
        if (!window.jsmediatags) {
            handlers?.onError?.(new Error('Tag reader unavailable'));
            return;
        }
        const key = `${file.name}|${file.size}|${file.lastModified || 0}`;
        if (!this._tagsCache) this._tagsCache = new Map();
        if (this._tagsCache.has(key)) {
            const tags = this._tagsCache.get(key);
            Promise.resolve().then(() => {
                if (tags) handlers?.onSuccess?.({ tags });
                else handlers?.onError?.(new Error('Tag read unavailable'));
            });
            return;
        }
        window.jsmediatags.read(file, {
            onSuccess: (tag) => {
                const picLen = tag?.tags?.picture?.data?.length || 0;
                if (picLen <= TAG_CACHE_PICTURE_LIMIT) {
                    if (this._tagsCache.size >= TAG_CACHE_LIMIT) {
                        this._tagsCache.delete(this._tagsCache.keys().next().value);
                    }
                    this._tagsCache.set(key, tag.tags);
                }
                handlers?.onSuccess?.(tag);
            },
            onError: (err) => handlers?.onError?.(err),
        });
    }

    _releaseTranscode(track) {
        if (!track?._transcodeJobId) return;
        const jobId = track._transcodeJobId;
        track._transcodeJobId = null;
        try { fetch(`/api/transcode?job=${jobId}`, { method: 'DELETE' }).catch(() => { }); } catch { }
    }

    async handleFileUpload(files) {
        if (!files || files.length === 0) return;

        const rejectedFiles = [];
        const drmFiles = [];
        const newTracks = [];
        const lyricFiles = new Map(); // full relative path (lowercase, no ext) -> lyric file
        const lyricByBase = new Map(); // bare basename (lowercase, no ext) -> lyric file
        const coverByDir = new Map(); // folder (lowercase) -> cover image {file, rank}
        const existingKeys = new Set(
            this.playlistManager.queue
                .filter(t => t.file)
                .map(t => `${t.file.webkitRelativePath || t.file.name}|${t.file.size}`)
        );

        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            const ext = file.name.split('.').pop().toLowerCase();
            const relPath = file.webkitRelativePath || file._relPath || file.name;
            const relBase = relPath.replace(/\.[^.]+$/, '').toLowerCase();
            const baseOnly = relBase.split('/').pop();

            if (LYRIC_EXTENSIONS.has(ext)) {
                lyricFiles.set(relBase, file);
                if (!lyricByBase.has(baseOnly)) lyricByBase.set(baseOnly, file);
                continue;
            }

            // Album cover sidecar: an image sitting in the same folder as the
            // tracks. Preferred names (cover/folder/front/album/artwork/art)
            // outrank any other image; the best-ranked one wins per folder.
            if (IMAGE_EXTENSIONS.has(ext) || (file.type || '').startsWith('image/')) {
                const dir = relPath.includes('/') ? relPath.slice(0, relPath.lastIndexOf('/')).toLowerCase() : '';
                const baseName = baseOnly.replace(/\.[^.]+$/, '');
                const prefIndex = COVER_PREFERRED_NAMES.indexOf(baseName);
                const rank = prefIndex >= 0 ? prefIndex : COVER_PREFERRED_NAMES.length;
                const existing = coverByDir.get(dir);
                if (!existing || rank < existing.rank) coverByDir.set(dir, { file, rank });
                continue;
            }

            if (!SUPPORTED_EXTENSIONS.has(ext) || UNPLAYABLE_EXTENSIONS.has(ext)) {
                // DRM (Audible .aa/.aax, Apple .m4p) can never play outside its
                // own app — say so specifically instead of a generic reject.
                if (['aa', 'aax', 'm4p'].includes(ext)) drmFiles.push(file.name);
                else rejectedFiles.push(file.name);
                continue;
            }

            // Prevent accidental duplicate imports (same name AND size)
            const key = `${relPath}|${file.size}`;
            if (existingKeys.has(key)) continue;
            existingKeys.add(key);

            const isVideo = SUPPORTED_VIDEO.has(ext) || file.type.startsWith('video/');
            const parsed = this._parseTrackFilename(file.name);
            const relDir = relPath.includes('/') ? relPath.slice(0, relPath.lastIndexOf('/')) : '';

            newTracks.push({
                title: parsed.title,
                ...(parsed.artist ? { artist: parsed.artist } : {}),
                ...(parsed.trackNumber != null ? { trackNumber: parsed.trackNumber } : {}),
                ...(relDir ? { folder: relDir } : {}),
                isVideo: isVideo,
                isLocal: true,
                file: file
            });
        }

        // Folder imports come back in pick order; sort album tracks by their
        // parsed track number so 01, 02, 03… stay in album order.
        newTracks.sort((a, b) => {
            const an = a.trackNumber ?? Number.MAX_SAFE_INTEGER;
            const bn = b.trackNumber ?? Number.MAX_SAFE_INTEGER;
            return an - bn || a.title.localeCompare(b.title);
        });

        // Sidecar lyrics are attached by matching the full relative path
        // (same folder + same base name), falling back to a bare-basename
        // match, then to a lone lyric file.
        newTracks.forEach(track => {
            const relPath = track.file.webkitRelativePath || track.file._relPath || track.file.name;
            const relBase = relPath.replace(/\.[^.]+$/, '').toLowerCase();
            const baseOnly = relBase.split('/').pop();
            const sidecar = lyricFiles.get(relBase) || lyricByBase.get(baseOnly);
            const fallback = lyricFiles.size === 1 && newTracks.length === 1 ? [...lyricFiles.values()][0] : null;
            if (sidecar || fallback) track.lyricsFile = sidecar || fallback;
        });

        // Album cover sidecars: attach the folder's cover image (if any) so
        // tracks without embedded art show it. Embedded art still wins.
        newTracks.forEach(track => {
            const relPath = track.file.webkitRelativePath || track.file._relPath || track.file.name;
            const dir = relPath.includes('/') ? relPath.slice(0, relPath.lastIndexOf('/')).toLowerCase() : '';
            const cover = coverByDir.get(dir);
            if (cover?.file) track.coverFile = cover.file;
        });

        // A lone cover image (no audio in the same drop) becomes the current
        // track's album cover instead of vanishing silently.
        if (coverByDir.size && newTracks.length === 0 && !lyricFiles.size) {
            const current = this.playlistManager.getCurrentTrack();
            const cover = [...coverByDir.values()].sort((a, b) => a.rank - b.rank)[0];
            if (current && cover?.file) {
                current.coverFile = cover.file;
                this._applyFolderCover(current);
                this.showNotification('Album cover updated', 'success');
                return;
            }
        }

        // Lyrics can be added after the track is already playing. Keep the
        // current song in place and attach the new sidecar instead of treating
        // it as a media replacement.
        if (lyricFiles.size && newTracks.length === 0) {
            const current = this.playlistManager.getCurrentTrack();
            const lyricFile = [...lyricFiles.values()][0];
            if (current && lyricFile) {
                current.lyricsFile = lyricFile;
                current.lyricsText = await lyricFile.text();
                this.applyLyrics(current.lyricsText);
                this.showNotification('Lyrics added to the current track', 'success');
                return;
            }
        }

        if (drmFiles.length > 0) {
            const names = drmFiles.length <= 2 ? drmFiles.join(', ') : `${drmFiles[0]} and ${drmFiles.length - 1} more`;
            this.showNotification(`DRM-protected file${drmFiles.length > 1 ? 's' : ''} can't be played (${names}). Audible/Apple DRM only plays in its own app.`, 'error');
        }
        if (rejectedFiles.length > 0) {
            const names = rejectedFiles.length <= 3
                ? rejectedFiles.join(', ')
                : `${rejectedFiles.slice(0, 2).join(', ')} and ${rejectedFiles.length - 2} more`;
            this.showNotification(`Unsupported format: ${names}`, 'error');
        }

        if (newTracks.length > 0) {
            this.playlistManager.addTracks(newTracks);
            this.renderQueue();

            const firstTrack = this.playlistManager.getCurrentTrack();
            if (firstTrack) {
                this.playTrack(firstTrack);
            } else {
                this.showNotification(translations[this.currentLang].trackAdded, "success");
            }
        }
    }


    setupToneArmDrag() {
        console.log("setupToneArmDrag called");
        const arm = this.elements.toneArm;
        if (!arm) return;

        let isDragging = false;
        let startX, startY;

        const onMouseDown = (e) => {
            isDragging = true;
            startX = e.clientX;
            startY = e.clientY;
            arm.style.transition = 'none';
            document.addEventListener('mousemove', onMouseMove);
            document.addEventListener('mouseup', onMouseUp);
        };

        const onMouseMove = (e) => {
            if (!isDragging) return;
            e.preventDefault();

            const rect = arm.getBoundingClientRect();
            // Pivot is roughly at top center of the arm image
            const pivotX = rect.left + rect.width / 2;
            const pivotY = rect.top + (rect.height * 0.1);

            const dx = e.clientX - pivotX;
            const dy = e.clientY - pivotY;

            // Calculate angle
            let angleDeg = Math.atan2(dy, dx) * (180 / Math.PI);

            // Adjust: 90deg (down) should be 0 rotation
            let rotation = angleDeg - 90;

            // Clamp rotation
            rotation = Math.max(-10, Math.min(rotation, 45));

            arm.style.transform = `rotate(${rotation}deg)`;
        };

        const onMouseUp = (e) => {
            isDragging = false;
            document.removeEventListener('mousemove', onMouseMove);
            document.removeEventListener('mouseup', onMouseUp);

            // IMPORTANT: Clear inline styles so CSS classes can take effect
            arm.style.transition = '';
            arm.style.transform = '';

            // Check if dropped on record
            const recordRect = this.elements.vinylRecord.getBoundingClientRect();
            const centerX = recordRect.left + recordRect.width / 2;
            const centerY = recordRect.top + recordRect.height / 2;
            const dist = Math.hypot(e.clientX - centerX, e.clientY - centerY);
            const radius = recordRect.width / 2;

            if (dist < radius) {
                if (!this.isPlaying) this.play();
                else this.moveToneArmToRecord();
            } else {
                if (this.isPlaying) this.pause();
                else this.moveToneArmOffRecord();
            }
        };

        arm.addEventListener('mousedown', onMouseDown);
    }

    async loadFromUrl(url) {
        if (!url) return;

        try {
            if (!url.startsWith('http')) {
                throw new Error('Please enter a valid URL');
            }

            if (YouTubeService.isYouTubeUrl(url)) {
                await this.loadYouTubeTrack(url);
                return;
            }

            // Fetch the audio file from the URL
            const response = await fetch(url);
            if (!response.ok) throw new Error(`Failed to fetch: ${response.statusText}`);
            
            const blob = await response.blob();
            const fileName = url.split('/').pop().split('?')[0] || 'audio.mp3';
            const file = new File([blob], fileName, { type: blob.type });
            
            // Add to playlist and play
            this.handleFileUpload([file]);
        } catch (error) {
            console.error('Error loading track from URL:', error);
            this.showNotification(
                error.message || 'Failed to load track. Please check the URL and try again.',
                'error'
            );
        }
    }

    async loadYouTubeTrack(url) {
        const videoId = YouTubeService.extractId(url);
        const playlistId = YouTubeService.extractPlaylistId(url);
        if ((!videoId && !playlistId) || !this.elements.youtubeMount) throw new Error('Invalid YouTube URL');
        // If the URL references a playlist, expand it into all its videos
        // (server resolves titles via oEmbed) before loading the track.
        if (playlistId) await this._expandYouTubePlaylist(playlistId);

        this.youtubePlayer?.destroy();
        this.isYouTube = true;
        this.isLocalFile = false;
        this.isVideo = true;
        this.localVideo?.pause();
        this.localVideo?.classList.add('hidden-media');
        this.elements.youtubeMount.classList.remove('hidden-media');
        this.elements.youtubeMount.classList.add('youtube-active');
        this.elements.container.classList.add('youtube-active');
        this.elements.container.classList.remove('audio-mode-active');
        const existingIndex = this.playlistManager.playlist.findIndex((track) => track.youtubeUrl === url);
        if (existingIndex >= 0) {
            this.playlistManager.currentTrackIndex = existingIndex;
        } else if (videoId) {
            this.playlistManager.addTracks([{ title: playlistId ? `YouTube playlist (${playlistId})` : `YouTube video (${videoId})`, youtubeUrl: url, youtubeVideoId: videoId, youtubePlaylistId: playlistId, isYouTube: true, isVideo: true }]);
            this.playlistManager.currentTrackIndex = this.playlistManager.playlist.length - 1;
        } else if (this.playlistManager.playlist.length) {
            // Pure playlist link (e.g. https://www.youtube.com/playlist?list=ID):
            // tracks were expanded above; select the first one.
            this.playlistManager.currentTrackIndex = 0;
        }
        this.renderQueue();
        const onState = (state) => {
            // YouTube IFrame states: 1 playing, 2 paused, 0 ended.
            if (state === 1) this.onYouTubePlay();
            if (state === 2 || state === 0) this.onYouTubePause();
        };
        const onInfo = (info) => {
            // Live metadata from the player itself (also fires when a
            // playlist advances to the next video inside the player).
            if (info?.videoData) {
                this._applyYouTubeMeta(info.videoData.video_id || videoId, info.videoData.title, info.videoData.author);
            }
            if (Number.isFinite(info.currentTime) && Number.isFinite(info.duration)) {
                this.elements.currentTime.textContent = this.formatTime(info.currentTime);
                this.elements.duration.textContent = this.formatTime(info.duration);
                this.elements.duration.dataset.seconds = String(info.duration);
                this.elements.progressBar.value = info.duration ? (info.currentTime / info.duration) * 100 : 0;
            }
        };
        // For pure playlist links (no single videoId), load the current
        // (first) expanded track's video into the player.
        const currentTrack = this.playlistManager.getCurrentTrack();
        const playerVideoId = videoId || (currentTrack && currentTrack.youtubeVideoId) || null;
        // youtube-nocookie is tried first (fewer cookies); some browsers/
        // adblockers refuse that host ("refused to connect") while allowing
        // www.youtube.com — retry there once before giving up. Localhost
        // itself does not block embeds.
        let retriedOnMainHost = false;
        const createWithHost = (host) => YouTubeService.createPlayer(this.elements.youtubeMount, playerVideoId, onState, onInfo, playlistId, host, () => {
            if (!retriedOnMainHost) {
                retriedOnMainHost = true;
                this.youtubePlayer?.destroy();
                this.youtubePlayer = createWithHost('www.youtube.com');
            } else {
                this.showNotification('YouTube player was blocked (adblocker, browser privacy settings, or this video forbids embedding). Try disabling the blocker for this page, or open the video on YouTube.', 'error');
            }
        });
        if (playerVideoId) {
            this.youtubePlayer = createWithHost('www.youtube-nocookie.com');
            this.updateYouTubeInfo(playerVideoId, playlistId);
        }
        this.showNotification(playlistId ? 'YouTube playlist loaded' : 'YouTube video loaded', 'success');
    }

    // Expand a playlist URL (watch?v=X&list=Y or playlist?list=Y) into all
    // of its videos. The dev server exposes /api/ytplaylist?list=ID which
    // fetches the playlist page server-side and resolves each video's
    // title/author via oEmbed. Failures leave the playlist as-is.
    async _expandYouTubePlaylist(playlistId) {
        if (!playlistId || typeof fetch !== 'function') return;
        try {
            const res = await fetch(`/api/ytplaylist?list=${encodeURIComponent(playlistId)}`);
            if (!res.ok) return;
            const data = await res.json();
            const videos = Array.isArray(data?.videos) ? data.videos : [];
            if (!videos.length) return;
            const existing = new Set(this.playlistManager.playlist.map(t => t.youtubeVideoId).filter(Boolean));
            const tracks = videos
                .filter(v => v && typeof v.id === 'string' && v.id.length)
                .filter(v => !existing.has(v.id))
                .map((v, index) => ({
                    title: v.title || `YouTube item ${index + 1}`,
                    artist: v.author || '',
                    youtubeUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(v.id)}&list=${encodeURIComponent(playlistId)}`,
                    youtubeVideoId: v.id,
                    youtubePlaylistId: playlistId,
                    isYouTube: true,
                    isVideo: true
                }));
            if (tracks.length) {
                this.playlistManager.addTracks(tracks);
                this.renderQueue();
            }
        } catch (e) {
            console.warn('YouTube playlist expansion failed:', e);
        }
    }

    syncYouTubePlaylist(videoIds, playlistId) {
        if (!playlistId) return;
        const existing = new Set(this.playlistManager.playlist.filter(track => track.isYouTube).map(track => track.youtubeVideoId));
        const tracks = videoIds
            .filter(id => typeof id === 'string' && id.length)
            .filter(id => !existing.has(id))
            .map((id, index) => ({
                title: `YouTube item ${index + 1}`,
                youtubeUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(id)}&list=${encodeURIComponent(playlistId)}`,
                youtubeVideoId: id,
                youtubePlaylistId: playlistId,
                isYouTube: true,
                isVideo: true
            }));
        if (tracks.length) {
            this.playlistManager.addTracks(tracks);
            this.renderQueue();
        }
    }

    // Apply real YouTube title/author (from oEmbed or player videoData) to
    // the track + every now-playing surface. No-ops when nothing changed,
    // so the frequent infoDelivery ticks stay cheap.
    _applyYouTubeMeta(videoId, title, author) {
        title = String(title || '').trim();
        author = String(author || '').trim();
        if (!title && !author) return;
        const track = (videoId ? this.playlistManager.playlist.find(t => t.youtubeVideoId === videoId) : null)
            || this.playlistManager.getCurrentTrack();
        if (!track) return;
        const changed = (title && track.title !== title) || (author && track.artist !== author);
        if (title) track.title = title;
        if (author) { track.artist = author; track.author = author; }
        if (!changed) return;
        track.songInfo = { ...(track.songInfo || {}), ...(title ? { title } : {}), ...(author ? { artist: author } : {}) };
        if (this.playlistManager.getCurrentTrack() === track) {
            if (title) this.elements.textTitle.textContent = title;
            if (author) this.elements.textAuthor.textContent = author;
            const shownTitle = this.elements.textTitle.textContent;
            const shownAuthor = this.elements.textAuthor.textContent;
            if (this.elements.navPlayerBtn) this.elements.navPlayerBtn.textContent = shownTitle;
            if (this.elements.lyricsTrackTitle) this.elements.lyricsTrackTitle.textContent = shownTitle;
            if (this.elements.lyricsTrackArtist) this.elements.lyricsTrackArtist.textContent = shownAuthor;
            if (this.elements.chaptersTrackTitle) this.elements.chaptersTrackTitle.textContent = shownTitle;
            if (this.elements.chaptersTrackArtist) this.elements.chaptersTrackArtist.textContent = shownAuthor;
            this.updateDesc(shownAuthor, shownTitle);
            this.updateSongCapsule(shownTitle);
            this._syncMobileTrack(track);
        }
        this.renderQueue();
    }

    updateYouTubeInfo(videoId, playlistId = null) {
        const title = playlistId ? `YouTube playlist (${playlistId})` : `YouTube video (${videoId})`;
        this.elements.textTitle.textContent = title;
        this.elements.textAuthor.textContent = 'YouTube';
        if (this.elements.navPlayerBtn) this.elements.navPlayerBtn.textContent = title;
        if (videoId) {
            this.elements.vinylCover.style.backgroundImage = `url('https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg')`;
            this.elements.vinylCover.classList.add('has-track-cover');
            // Real title/author via YouTube's public oEmbed endpoint (no API
            // key; CORS-enabled for browser origins). Fire-and-forget: the
            // placeholder above is replaced as soon as it answers, and the
            // player's own videoData updates cover playlist advances.
            fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}&format=json`)
                .then(r => (r.ok ? r.json() : null))
                .then(d => { if (d?.title) this._applyYouTubeMeta(videoId, d.title, d.author_name); })
                .catch(() => { /* offline/blocked: placeholder stays */ });
        }
        this.updateSongCapsule(title);
        this.updateDesc('YouTube', title);
    }

    onYouTubePlay() {
        this.isPlaying = true;
        this.startRotation();
        this.moveToneArmToRecord();
        this.updatePlayButtonIcon(true);
    }

    onYouTubePause() {
        this.isPlaying = false;
        this.stopRotation();
        this.updatePlayButtonIcon(false);
    }

    async playTrack(track) {
        if (!track) return;

        // Reset chapter pill for every new track
        this.updateChapterPill(null);

        // If track is an ID string (legacy call), convert to minimal object
        if (typeof track === 'string') {
            track = { id: track, isLocal: false, isVideo: true };
        }

        if (track.isYouTube && track.youtubeUrl) {
            await this.loadYouTubeTrack(track.youtubeUrl);
            return;
        }

        console.log("playTrack called with:", track);

        this.elements.youtubeMount?.classList.remove('youtube-active');
        this.elements.youtubeMount?.classList.add('hidden-media');
        this.elements.container?.classList.remove('youtube-active');
        this.isYouTube = false;

        // Local file playback only
        this.isLocalFile = true;
        this.isVideo = track.isVideo;
        this.currentFile = track.file || null; // for FFmpeg operations

        // Unsupported codec (e.g. ALAC in .m4a/.m4b/.mp4, or other codecs this
        // browser cannot decode): Chromium has no ALAC decoder (element or
        // WebCodecs), so play() fails with DEMUXER_ERROR_NO_SUPPORTED_STREAMS
        // / "no supported sources" no matter what URL we hand it. canPlayType
        // only says what the browser COULD play, not what's in the file, so
        // sniff the container for the codec signature instead. When served by
        // the dev server, fall back to a local FFmpeg AAC transcode;
        // otherwise say so clearly.
        if (track.file && SNIFF_EXTENSIONS.has((track.file.name.split('.').pop() || '').toLowerCase())) {
            try {
                const probe = document.createElement(track.isVideo ? 'video' : 'audio');
                const hasUnplayableCodec = await this._sniffUnplayableCodec(track.file, probe);
                if (hasUnplayableCodec) {
                    const transcoded = await this._tryLocalTranscode(track);
                    if (!transcoded) {
                        this.showNotification('This browser cannot decode this file\'s audio codec. Convert it to AAC/MP3, run via npm run dev for auto-transcode, or open it in Safari/Firefox.', 'error');
                        console.warn('Unsupported codec for:', track.file.name);
                        return;
                    }
                }
            } catch { /* sniff unavailable: fall through to normal play attempt */ }
        }

        // A previously revoked/emptied blob URL (e.g. after cleanupTrack)
        // must be recreated, or the element loads nothing ("no supported
        // source was found") while the UI still shows the track. A blob:
        // string can also be dead already (revoked elsewhere), so verify it
        // actually resolves before trusting it.
        if (track.file && (!track.source || (!track.source.startsWith('blob:') && !track._transcoded))) {
            track.source = URL.createObjectURL(track.file);
            track.id = track.source;
        } else if (track.file && track.source.startsWith('blob:')) {
            try {
                const head = await fetch(track.source, { method: 'GET', headers: { Range: 'bytes=0-0' } });
                if (!head.ok && head.status !== 206) throw new Error('dead blob url');
            } catch {
                track.source = URL.createObjectURL(track.file);
                track.id = track.source;
            }
        }

        // Hide video containers for audio-only local files
        if (this.isVideo) {
            this.localVideo.src = track.source;
            this.localVideo.style.display = this.elements.showLocalVideoToggle.checked ? 'block' : 'none';
            this.localVideo.classList.remove('hidden-media');
            const vt = document.getElementById('vinylTrack');
            if (vt) vt.classList.remove('hidden-media');
            this.elements.container.classList.remove('audio-mode-active');
            this._playMedia(this.localVideo);
        } else {
            this.localAudio.src = track.source;
            this.localVideo.classList.add('hidden-media');
            const vt = document.getElementById('vinylTrack');
            if (vt) vt.classList.add('hidden-media');
            this.elements.container.classList.add('audio-mode-active');
            this._playMedia(this.localAudio);
        }

        this.updateTrackInfo(track);
        this.loadChapters(track);
        this.showNotification(translations[this.currentLang].playingTrack, "success");

        this._queueScrollToActive = true;
        this.renderQueue(); // refresh active highlight + scroll to playing track

        // Re-apply current playback speed to new track
        if (this.elements.speedSelect) {
            const speed = parseFloat(this.elements.speedSelect.value);
            if (speed !== 1) {
                this.localAudio.playbackRate = speed;
                this.localVideo.playbackRate = speed;
            }
        }
    }

    // Extracted chapter logic
    loadChapters(track) {
        this.chapters = [];
        this._chaptersTrackFile = track.file || null;
        this._chaptersPromise = null;
        // FFmpeg extraction can take a long time on large files: say so up front
        // (persistent loading row in the chapters panel + a toast), not silence.
        this._chaptersLoading = !!track.file;
        this.renderChapters();
        this.updateLyricsNavVisibility(track);
        this.updateChapterPill(null);
        if (track.file && this.isFlacTrack(track)) {
            // FLAC files never get chapters here (no extraction, empty list).
            this._chaptersLoading = false;
            this.renderChapters();
            return;
        }
        if (track.file) {
            // Cache extraction per file so replays / re-selecting the same
            // track don't re-run the whole FFmpeg/MP4Box parse.
            const key = `${track.file.name}|${track.file.size}|${track.file.lastModified || 0}`;
            if (!this._chapterExtractionCache) this._chapterExtractionCache = new Map();
            let promise = this._chapterExtractionCache.get(key);
            if (!promise) {
                // Low-power mode: let playback start first, then scan for chapters.
                promise = this._isLowPower()
                    ? new Promise((resolve) => setTimeout(resolve, 1500)).then(() => this.extractChapters(track.file))
                    : this.extractChapters(track.file);
                this._chapterExtractionCache.set(key, promise);
                if (this._chapterExtractionCache.size > 20) {
                    this._chapterExtractionCache.delete(this._chapterExtractionCache.keys().next().value);
                }
                this.showNotification('Finding chapters… this may take a while for large files.', 'success');
            }
            this._chaptersPromise = promise;
            promise
                .then(chapters => {
                    // Filter out ghost single chapters (e.g. auto-generated WebM "Chapter 1")
                    if (chapters.length <= 1) {
                        console.log(`Ignoring single auto-generated chapter`);
                        this.chapters = [];
                        this._syncMobileChapterLine();
                        this.renderChapters();
                        return;
                    }
                    this.chapters = chapters;
                    console.log(`Found ${this.chapters.length} chapters`);
                    // Only show chapter pill if chapters toggle is enabled
                    if (this.elements.showChaptersToggle && this.elements.showChaptersToggle.checked) {
                        this.currentChapterIndex = 0;
                        this.updateChapterPill(this._chapterCountLabel(0));
                    }
                    this.renderChapters();
                    this._syncMobileChapterLine();
                    this._renderMobileLibrary();
                })
                .catch(err => console.error(err))
                .finally(() => {
                    this._chaptersLoading = false;
                    this.renderChapters();
                    this._syncMobileChapterLine();
                    this.updateLyricsNavVisibility(this.playlistManager.getCurrentTrack());
                });
        }
    }

    // Detect an audio codec the browser cannot decode inside an MP4-family
    // container. Sample-entry tags ('alac', 'mp4a', …) appear in the moov
    // box, so scan a bounded head/tail chunk as latin1. A tag only counts as
    // unplayable when canPlayType also rejects that codec — AAC ('mp4a')
    // files are left alone on browsers that support them.
    async _sniffUnplayableCodec(file, probe) {
        try {
            const CHUNK = 1024 * 1024;
            const readText = async (blob) => new TextDecoder('latin1').decode(await blob.arrayBuffer());
            let text = await readText(file.slice(0, CHUNK));
            if (file.size > CHUNK) text += await readText(file.slice(file.size - CHUNK));
            const candidates = [
                ['alac', 'audio/mp4; codecs="alac"'],
                ['ec-3', 'video/mp4; codecs="ec-3"'],
                ['ac-3', 'video/mp4; codecs="ac-3"'],
                ['mp4a', null], // AAC: only unplayable if canPlayType rejects it
            ];
            for (const [tag, mime] of candidates) {
                if (!text.includes(tag)) continue;
                const playable = mime
                    ? probe.canPlayType(mime) !== ''
                    : (probe.canPlayType('audio/mp4; codecs="mp4a.40.2"') !== '' || probe.canPlayType('video/mp4; codecs="mp4a.40.2"') !== '');
                if (!playable) return true;
            }
            return false;
        } catch {
            return false;
        }
    }

    // Transcode via the dev server's local FFmpeg (POST /api/transcode). The
    // server streams the output to a temp file and returns a Range-capable URL,
    // so even a large transcoded audiobook is never held in browser memory.
    async _tryLocalTranscode(track) {
        try {
            const info = await (await fetch('/api/ffmpeg')).json().catch(() => null);
            if (!info?.available) return false;
            const notice = this._localTransferNotice('converting the file for playback');
            this.showNotification(notice || 'Transcoding with local FFmpeg…', 'success');
            const jobId = this._newJobId();
            const res = await fetch(`/api/transcode?job=${jobId}&name=${encodeURIComponent(track.file.name)}`, {
                method: 'POST', body: track.file,
            });
            if (!res.ok) {
                if (res.status === 507 || res.status === 429) {
                    const msg = await res.text().catch(() => '');
                    if (msg) this.showNotification(msg.slice(0, 260), 'error');
                }
                return false;
            }
            const data = await res.json().catch(() => null);
            if (!data?.url) return false;
            this._releaseTranscode(track);
            if (track.source && track.source.startsWith('blob:')) URL.revokeObjectURL(track.source);
            track.source = data.url;
            track.id = track.source;
            track._transcoded = true;
            track._transcodeJobId = jobId;
            return true;
        } catch {
            return false;
        }
    }

    play() {
        if (this.isYouTube) {
            this.youtubePlayer?.command('playVideo');
            return;
        }
        const media = this.isVideo ? this.localVideo : this.localAudio;
        this._playMedia(media);
    }

    // play() returns a promise; an unhandled rejection (no supported source,
    // interrupted by a new load, ...) surfaces as an uncaught error and the UI
    // keeps showing "playing". Handle it: log it and notify the user.
    _playMedia(media, retried = false) {
        try {
            const p = media.play();
            if (p && typeof p.catch === 'function') {
                p.catch((err) => {
                    // play() was interrupted by a new load()/pause() — expected
                    // when skipping tracks fast; retry once, then stay quiet.
                    if (err && err.name === 'AbortError' && !retried && media.src) {
                        this._playMedia(media, true);
                        return;
                    }
                    console.warn('Playback blocked/failed:', err);
                    if (err && err.name === 'NotSupportedError') {
                        this.showNotification('Could not play this file — unsupported format or missing source.', 'error');
                    } else if (err && err.name === 'NotAllowedError') {
                        this.showNotification('Playback was blocked. Press play to start.', 'error');
                    }
                });
            }
        } catch (err) {
            console.warn('Playback failed:', err);
        }
    }

    pause() {
        if (this.isYouTube) {
            this.youtubePlayer?.command('pauseVideo');
            return;
        }
        const media = this.isVideo ? this.localVideo : this.localAudio;
        media.pause();
    }

    togglePlay() {
        if (this.isPlaying) this.pause();
        else this.play();
    }

    playNext() {
        const queue = this.playlistManager.playlist;
        if (this.shuffleMode && queue.length > 1) {
            let index = this.playlistManager.currentTrackIndex;
            while (index === this.playlistManager.currentTrackIndex) {
                index = Math.floor(Math.random() * queue.length);
            }
            this.playlistManager.currentTrackIndex = index;
            const shuffled = this.playlistManager.getCurrentTrack();
            if (shuffled) this.playTrack(shuffled);
            return;
        }
        const nextTrack = this.playlistManager.nextTrack();
        if (nextTrack) {
            this.playTrack(nextTrack);
        }
    }

    playPrevious() {
        const prevTrack = this.playlistManager.previous();
        if (prevTrack) {
            this.playTrack(prevTrack);
        }
    }

    setVolume(vol) {
        this.volume = vol;
        this.elements.volumeSlider?.style.setProperty('--volume', `${vol}%`);
        if (this.elements.volumeSlider) this.elements.volumeSlider.value = vol;
        if (this.elements.lyricsVolume) {
            this.elements.lyricsVolume.value = vol;
            this.elements.lyricsVolume.style.setProperty('--volume', `${vol}%`);
        }
        this.elements.lyricsModal?.classList.toggle('is-muted', vol === 0);
        this.syncChaptersPanel();
        this.localAudio.volume = vol / 100;
        this.localVideo.volume = vol / 100;
        if (this.isYouTube) this.youtubePlayer?.command('setVolume', [vol]);
    }

    toggleMute() {
        if (this.volume > 0) {
            this.previousVolume = this.volume;
            this.setVolume(0);
        } else {
            this.setVolume(this.previousVolume || 100);
        }
    }

    setPlaybackSpeed(speed, silent = false) {
        speed = Math.min(2, Math.max(0.25, speed));
        // Apply to local audio
        this.localAudio.playbackRate = speed;
        // Apply to local video
        this.localVideo.playbackRate = speed;
        if (this.isYouTube) this.youtubePlayer?.command('setPlaybackRate', [speed]);
        this._syncSpeedButtons(speed);
        if (!silent) this.showNotification(`Playback speed: ${speed}x`, 'success');
    }

    _syncSpeedButtons(speed) {
        const label = `${speed % 1 === 0 ? speed.toFixed(1) : speed}x`;
        document.querySelectorAll('.lyrics-speed-btn').forEach(btn => { btn.textContent = label; });
        if (this._mobile?.speedBtn) this._mobile.speedBtn.textContent = label;
        if (this._mobile?.speedValueBtn) this._mobile.speedValueBtn.textContent = label;
        const select = document.getElementById('speedSelect');
        if (select) select.value = String(speed);
    }

    cycleSpeed() {
        const speeds = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
        const media = this.isVideo ? this.localVideo : this.localAudio;
        const current = Number(media?.playbackRate) || 1;
        const index = speeds.indexOf(current);
        const next = speeds[(index + 1) % speeds.length];
        this.setPlaybackSpeed(next, true);
    }

    seekBy(seconds) {
        if (this.isYouTube) return;
        const media = this.isVideo ? this.localVideo : this.localAudio;
        if (!media || !Number.isFinite(media.duration)) return;
        media.currentTime = Math.min(media.duration, Math.max(0, media.currentTime + seconds));
    }

    cycleSleepTimer() {
        const presets = [0, 5, 10, 15, 30, 45, 60, 'end', 'chapter'];
        this._sleepPresetIndex = ((this._sleepPresetIndex || 0) + 1) % presets.length;
        const preset = presets[this._sleepPresetIndex];
        if (this._sleepTimer) { clearTimeout(this._sleepTimer); this._sleepTimer = null; }
        this._sleepDeadline = null;
        this._sleepAtEnd = preset === 'end';
        this._sleepAtChapterEnd = preset === 'chapter';
        if (typeof preset === 'number' && preset > 0) {
            // Wall-clock deadline + a setTimeout accelerator. Browsers throttle
            // timers hard in background/locked tabs (intensive throttling can
            // delay a 30-min timeout by many minutes); onLocalTimeUpdate()
            // checks the deadline on every tick while playing, so playback
            // stops on time even when the timeout itself was throttled.
            const ms = preset * 60 * 1000;
            this._sleepDeadline = Date.now() + ms;
            this._sleepTimer = setTimeout(() => this._fireSleepTimer(), ms);
        }
        this._syncSleepButtons();
    }

    _resetSleepTimer() {
        if (this._sleepTimer) { clearTimeout(this._sleepTimer); this._sleepTimer = null; }
        this._sleepDeadline = null;
        this._sleepPresetIndex = 0;
        this._sleepAtEnd = false;
        this._sleepAtChapterEnd = false;
        this._syncSleepButtons();
    }

    _fireSleepTimer() {
        const wasPlaying = !!this.isPlaying;
        this._resetSleepTimer();
        // Mark the moment: the media element may still deliver a late 'ended'
        // event right after this pause (position already past the end), and
        // onLocalEnded must not advance to the next track in that case.
        this._sleepFiredAt = Date.now();
        this.pause();
        if (wasPlaying) this.showNotification('Sleep timer finished — playback paused', 'success');
    }

    _syncSleepButtons() {
        const presets = [0, 5, 10, 15, 30, 45, 60, 'end', 'chapter'];
        const preset = presets[this._sleepPresetIndex || 0];
        const label = preset === 'end' ? 'End' : preset === 'chapter' ? 'Ch. end' : preset ? `${preset}m` : '';
        const text = preset ? `Sleep timer: ${preset === 'end' ? 'end of track' : preset === 'chapter' ? 'end of chapter' : preset + ' minutes'}` : 'Sleep timer: off';
        document.querySelectorAll('.lyrics-sleep-btn').forEach(btn => {
            btn.classList.toggle('active', !!preset);
            btn.title = text;
            btn.setAttribute('aria-label', text);
            const span = btn.querySelector('.sleep-label');
            if (span) span.textContent = label;
        });
        if (this._mobile?.sleepBtn) {
            this._mobile.sleepBtn.classList.toggle('active', !!preset);
            this._mobile.sleepBtn.title = text;
            this._mobile.sleepBtn.setAttribute('aria-label', text);
            const span = this._mobile.sleepBtn.querySelector('.mobile-sleep-label');
            if (span) span.textContent = label;
        }
        if (this._mobile?.sleepValueBtn) {
            this._mobile.sleepValueBtn.textContent = preset === 'end' ? 'End of track'
                : preset === 'chapter' ? 'End of chapter'
                : preset ? `${preset} min` : 'Off';
        }
    }

    cycleRepeat() {
        // Cycle: off -> repeat all (bold) -> repeat one (bold + "1") -> off
        const modes = ['off', 'all', 'track'];
        const index = modes.indexOf(this.loopMode);
        this.loopMode = index >= 0 ? modes[(index + 1) % modes.length] : 'all';
        localStorage.setItem('loopMode', this.loopMode);
        this.syncRepeatButton();
        if (this.elements.loopModeSelect) this.elements.loopModeSelect.value = this.loopMode;
    }

    setChaptersMobileTab(tab) {
        const chapters = tab === 'chapters';
        this.elements.chaptersModal?.classList.toggle('lyrics-mobile-lyrics', chapters);
        this.elements.chaptersTabPlayer?.classList.toggle('is-active', !chapters);
        this.elements.chaptersTabChapters?.classList.toggle('is-active', chapters);
        this.elements.chaptersTabPlayer?.setAttribute('aria-selected', String(!chapters));
        this.elements.chaptersTabChapters?.setAttribute('aria-selected', String(chapters));
    }

    syncChaptersPanel() {
        const e = this.elements;
        if (!e.chaptersModal || !e.lyricsTrackTitle) return;
        const copyText = (from, to) => { if (from && to && to.textContent !== from.textContent) to.textContent = from.textContent; };
        if (e.chaptersTrackTitle) {
            e.chaptersTrackTitle.textContent = e.lyricsTrackTitle?.textContent === 'No Song Playing'
                ? 'No Audiobook Playing'
                : (e.lyricsTrackTitle?.textContent || '');
        }
        copyText(e.lyricsTrackArtist, e.chaptersTrackArtist);
        const nextChapter = this.chapters?.[this.currentChapterIndex + 1];
        if (e.chaptersUpNext) {
            e.chaptersUpNext.textContent = nextChapter ? (nextChapter.title || `Chapter ${this.currentChapterIndex + 2}`) : 'No Chapter';
        }
        if (e.lyricsQualityBadge && e.chaptersQualityBadge) {
            e.chaptersQualityBadge.textContent = e.lyricsQualityBadge.textContent;
            e.chaptersQualityBadge.style.display = e.lyricsQualityBadge.style.display;
        }
        if (e.lyricsProgress && e.chaptersProgress) {
            e.chaptersProgress.value = e.lyricsProgress.value;
            e.chaptersProgress.style.setProperty('--progress', e.lyricsProgress.style.getPropertyValue('--progress'));
        }
        if (e.lyricsVolume && e.chaptersVolume) {
            e.chaptersVolume.value = e.lyricsVolume.value;
            e.chaptersVolume.style.setProperty('--volume', e.lyricsVolume.style.getPropertyValue('--volume'));
        }
        if (e.lyricsVinyl && e.chaptersVinyl) {
            e.chaptersVinyl.style.backgroundImage = e.lyricsVinyl.style.backgroundImage;
            e.chaptersVinyl.classList.toggle('playing', e.lyricsVinyl.classList.contains('playing'));
        }
        e.chaptersPlayBtn?.classList.toggle('is-playing', !!e.lyricsPlayBtn?.classList.contains('is-playing'));
        e.chaptersModal.classList.toggle('is-muted', !!e.lyricsModal?.classList.contains('is-muted'));
    }

    startRotation() {
        if (this.elements.vinylCover) {
            this.elements.vinylCover.classList.add('playing');
        }
        this.elements.vinylRecord?.classList.add('playing');
        this.elements.lyricsVinyl?.classList.add('playing');
        this.elements.lyricsPlayBtn?.classList.add('is-playing');
        this.elements.chaptersPlayBtn?.classList.add('is-playing');
        this._mobile?.artwork?.classList.add('is-playing');
    }

    stopRotation() {
        if (this.elements.vinylCover) {
            this.elements.vinylCover.classList.remove('playing');
        }
        this.elements.vinylRecord?.classList.remove('playing');
        this.elements.lyricsVinyl?.classList.remove('playing');
        this.elements.lyricsPlayBtn?.classList.remove('is-playing');
        this.elements.chaptersPlayBtn?.classList.remove('is-playing');
        this._mobile?.artwork?.classList.remove('is-playing');
    }

    moveToneArmToRecord() {
        if (this.elements.toneArm) {
            this.elements.toneArm.classList.add('on-record');
        }
    }

    moveToneArmOffRecord() {
        if (this.elements.toneArm) {
            this.elements.toneArm.classList.remove('on-record');
        }
        if (this.isPlaying) {
            this.updatePlayButtonIcon(true);
        } else {
            this.updatePlayButtonIcon(false);
        }
    }

    updateTrackInfo(trackOrId) {
        if (!trackOrId || typeof trackOrId !== 'object') {
            this.resetLyricsNoSong();
            return;
        }
        this.updateLyricsNavVisibility(trackOrId);
        // Clear lyrics by default
        this.elements.lyricsContent.textContent = translations[this.currentLang].noLyrics;
        this.elements.lyricsToggle.style.display = 'none';
        this.elements.lyricsContent.style.display = 'none';
        if (this.elements.amLyrics) {
            this.elements.amLyrics.style.display = customElements.get('am-lyrics') ? 'block' : 'none';
            this.elements.amLyrics.ttml = '';
        }
        if (!customElements.get('am-lyrics')) this.elements.lyricsContent.style.display = 'block';

        // Update song-info-capsule pill text
        const trackTitle = (typeof trackOrId === 'object' && trackOrId) ? (trackOrId.title || '') : '';
        this.updateSongCapsule(trackTitle);

        const track = trackOrId;
        if (track.lyricsText) this.applyLyrics(track.lyricsText);
        else if (track.lyricsFile) track.lyricsFile.text().then(text => {
            track.lyricsText = text;
            if (this.playlistManager.getCurrentTrack() === track) this.applyLyrics(text);
        });
        this.elements.textTitle.textContent = track.title;
        if (this.elements.lyricsTrackTitle) this.elements.lyricsTrackTitle.textContent = track.title || 'Unknown Title';
        if (this.elements.lyricsTrackArtist) this.elements.lyricsTrackArtist.textContent = track.artist || 'Local File';

        // Audio format badge (FLAC, MP3, …) from the file name or source URL.
        const sourceName = String(track.file?.name || track.title || track.source || '');
        const extMatch = sourceName.match(/\.([a-z0-9]{2,5})(?:[?#]|$)/i);
        const ext = extMatch ? extMatch[1].toUpperCase() : '';
        const quality = ['FLAC', 'MP3', 'M4A', 'AAC', 'WAV', 'OGG', 'OPUS', 'AIFF', 'ALAC'].includes(ext)
            ? ext
            : (track.youtubeUrl ? 'AAC' : '');
        if (this.elements.lyricsQualityBadge) {
            this.elements.lyricsQualityBadge.textContent = quality;
            this.elements.lyricsQualityBadge.style.display = quality ? '' : 'none';
        }

        // Up next track in the queue.
        if (this.elements.lyricsUpNext) {
            const queue = this.playlistManager.playlist;
            const next = queue[this.playlistManager.currentTrackIndex + 1];
            this.elements.lyricsUpNext.textContent = next
                ? `${next.title || 'Unknown'}${next.artist ? ` · ${next.artist}` : ''}`
                : 'No song';
        }
        if (this.elements.navPlayerBtn) this.elements.navPlayerBtn.textContent = track.title;
        this.elements.textAuthor.textContent = "Local File";
        if (this.elements.amLyrics) {
            // Song already found on lrc.red earlier: reuse it instead of finding it again.
            const cachedTtml = !this.isM4bTrack(track) && (track.amLyricsTtml || this._lrcRedCache.get(this.lrcRedKey(track.title, track.artist)));
            if (cachedTtml) {
                track.amLyricsTtml = cachedTtml;
                this.elements.amLyrics.ttml = cachedTtml;
                this.elements.amLyrics.style.display = 'block';
                this.elements.lyricsContent.style.display = 'none';
                this.elements.lyricsToggle.style.display = 'block';
            } else if (!track.file && !this.isM4bTrack(track)) {
                // No local file (URL/YouTube): let the component fetch lyrics itself.
                this._setAmLyricsAttrs(track);
            } else {
                // File tracks are looked up by us below (embedded/sidecar/lrc.red);
                // don't trigger the component's own provider search (broken
                // CORS/404/429 endpoints) unless our lookup fails. M4B: never.
                this.elements.amLyrics.removeAttribute('song-title');
                this.elements.amLyrics.removeAttribute('song-artist');
                this.elements.amLyrics.removeAttribute('query');
            }
        }
        // Use the grooved vinyl artwork for tracks without embedded cover art,
        // unless the album folder shipped a cover image (cover.jpg etc.) —
        // that sidecar is applied here; embedded art below still wins.
        this.elements.vinylCover.style.backgroundImage = "url('images/xmasvinyl.png')";
        if (this.elements.lyricsVinyl) this.elements.lyricsVinyl.style.backgroundImage = "url('images/xmasvinyl.png')";
        this.elements.vinylCover.classList.remove('has-track-cover');
        this._applyFolderCover(track);

        this.updateDesc(this.elements.textAuthor.textContent, track.title);

        // ponytail: Set initial local Media Session state
        this.updateMediaSession({
            title: track.title,
            author: "Local File"
        });

        if (track.file) {
            this._runBackground(() => this._readTags(track.file, {
                onSuccess: async (tag) => {
                    // A slow tag read can finish after the user picked another
                    // track. Do not overwrite the new track's UI; the tags stay
                    // cached and are reused when this track is played again.
                    if (this.playlistManager.getCurrentTrack() !== track) return;
                    const tags = tag.tags;
                    if (tags.title) { this.elements.textTitle.textContent = tags.title; track.title = tags.title; }
                    if (tags.artist) { this.elements.textAuthor.textContent = tags.artist; track.artist = tags.artist; }
                    // Full embedded metadata for the song-info panel. Only fields
                    // actually present in the file are kept — nothing is invented.
                    const _join = (v) => Array.isArray(v) ? v.filter(Boolean).join(', ') : (v != null && String(v).trim() ? String(v) : '');
                    track.songInfo = {
                        title: _join(tags.title),
                        artist: _join(tags.artist),
                        album: _join(tags.album),
                        albumArtist: _join(tags.albumArtist || tags.originalAlbum),
                        composer: _join(tags.composer),
                        genre: _join(tags.genre),
                        year: _join(tags.year),
                        trackNumber: _join(tags.track),
                        copyright: _join(tags.copyright),
                        encoder: _join(tags.encoder || tags.encoderTech),
                    };
                    if (track.songInfo.album) track.album = track.songInfo.album;
                    if (track.songInfo.albumArtist && !track.albumArtist) track.albumArtist = track.songInfo.albumArtist;
                    if (track.songInfo.composer && !track.composer) track.composer = track.songInfo.composer;
                    if (track.songInfo.genre && !track.genre) track.genre = track.songInfo.genre;
                    if (track.songInfo.year && !track.year) track.year = track.songInfo.year;
                    if (this.elements.lyricsTrackTitle) this.elements.lyricsTrackTitle.textContent = this.elements.textTitle.textContent;
                    if (this.elements.lyricsTrackArtist) this.elements.lyricsTrackArtist.textContent = this.elements.textAuthor.textContent;
                    this.updateDesc(this.elements.textAuthor.textContent, this.elements.textTitle.textContent);
                    this._syncMobileTrack(track);

                    let base64 = null;
                    if (tags.picture) {
                        const { data, format } = tags.picture;
                        // Build a Blob URL directly from the picture bytes (no base64 string).
                        const bytes = data instanceof Uint8Array ? data : Uint8Array.from(data);
                        const blob = new Blob([bytes], { type: format || 'image/jpeg' });
                        if (track.artworkUrl) { try { URL.revokeObjectURL(track.artworkUrl); } catch { } }
                        if (track.artworkThumbUrl) { try { URL.revokeObjectURL(track.artworkThumbUrl); } catch { } }
                        const objectUrl = URL.createObjectURL(blob);
                        base64 = objectUrl;
                        // Keep a small copy for Media Session (data URLs hit URL length limits).
                        track.artworkUrl = objectUrl;
                        track.artworkThumbUrl = null;
                        try {
                            const bmp = await createImageBitmap(blob);
                            const small = document.createElement('canvas');
                            const scale = Math.min(1, 512 / Math.max(bmp.width, bmp.height));
                            small.width = Math.max(1, Math.round(bmp.width * scale));
                            small.height = Math.max(1, Math.round(bmp.height * scale));
                            small.getContext('2d').drawImage(bmp, 0, 0, small.width, small.height);
                            track.artworkThumbUrl = URL.createObjectURL(await new Promise(r => small.toBlob(r, 'image/jpeg', 0.85)));
                        } catch { /* fall back to the full-size object URL below */ }
                        this.elements.vinylCover.style.backgroundImage = `url('${objectUrl}')`;
                        if (this.elements.lyricsVinyl) this.elements.lyricsVinyl.style.backgroundImage = `url('${objectUrl}')`;
                        this._syncMobileArtworkFromVinyl();
                        this.elements.vinylCover.classList.add('has-track-cover');
                        // Set albumCoverImg for canvas export
                        this.albumCoverImg = new Image();
                        this.albumCoverImg.crossOrigin = "Anonymous";
                        this.albumCoverImg.src = objectUrl;
                    }

                    // Embedded lyrics arrive in different shapes per format:
                    // ID3 USLT / FLAC Vorbis -> {descriptor, lyrics}; MP4 ©lyr -> plain string.
                    const embeddedLyrics = tags.lyrics && typeof tags.lyrics === 'object'
                        ? String(tags.lyrics.lyrics || '')
                        : String(tags.lyrics || '');
                    if (embeddedLyrics.trim()) {
                        if (!track.lyricsText) {
                            // Store on the track so replays (and sidecar priority
                            // checks above) reuse it instead of re-reading tags.
                            track.lyricsText = embeddedLyrics;
                            if (this.playlistManager.getCurrentTrack() === track) this.applyLyrics(embeddedLyrics);
                        }
                        // Update capsule with title from tags
                        if (tags.title) {
                            this.updateSongCapsule(tags.title);
                        }
                    }

                    if (!track.lyricsText && !embeddedLyrics) {
                        this.loadLrcRedLyrics(this.elements.textTitle.textContent, this.elements.textAuthor.textContent, track).then(found => {
                            if (!found && this.playlistManager.getCurrentTrack() === track) {
                                this._setAmLyricsAttrs(track, this.elements.textTitle.textContent, this.elements.textAuthor.textContent);
                            }
                        });
                    }

                    // ponytail: update media session with extracted tags
                    this.updateMediaSession({
                        title: this.elements.textTitle.textContent,
                        author: this.elements.textAuthor.textContent,
                        cover: track.artworkThumbUrl || base64,
                        thumbUrl: track.artworkThumbUrl || null
                    });
                    // Tag title/artist/album now live on the track — refresh
                    // queue/library rows so they stop showing filename values.
                    if (this.playlistManager.getCurrentTrack() === track) this.renderQueue();
                },
                onError: (error) => {
                    console.log('Error reading tags:', error);
                    if (!track.lyricsText && this.playlistManager.getCurrentTrack() === track) this._setAmLyricsAttrs(track);
                }
            }));
        }
        this._syncMobileTrack(track);
        this._syncMobileArtworkFromVinyl();
        this.syncLyricsEmptyState();
        this.syncChaptersPanel();
    }

    parseLyrics(text) {
        const ttmlLines = this._parseTtmlLyrics(text);
        if (ttmlLines) return ttmlLines;
        const lines = [];
        const lrc = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]\s*(.*)$/;
        const subtitle = /(?:\d{2}:)?\d{2}:\d{2}[,.]\d{3}\s*-->\s*(?:\d{2}:)?\d{2}:\d{2}[,.]\d{3}/;
        const rows = String(text || '').replace(/\r/g, '').split('\n');
        // Enhanced LRC: word-level <mm:ss.xx> tags inside a line. Strip them
        // from the text, keep per-word timings for TTML span generation.
        const parseWords = (rawText) => {
            const wordTag = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;
            const matches = [...rawText.matchAll(wordTag)];
            if (!matches.length) return null;
            const words = [];
            matches.forEach((mm, idx) => {
                const wordEnd = matches[idx + 1]?.index ?? rawText.length;
                const wordText = rawText.slice(mm.index + mm[0].length, wordEnd).trim();
                if (!wordText) return;
                const fraction = String(mm[3] || '0').padEnd(3, '0');
                words.push({ time: Number(mm[1]) * 60 + Number(mm[2]) + Number(fraction) / 1000, text: wordText });
            });
            return words;
        };
        let subtitleLine = null;
        rows.forEach(row => {
            const match = row.match(lrc);
            if (match) {
                subtitleLine = null;
                const fraction = String(match[3] || '0').padEnd(3, '0');
                const time = Number(match[1]) * 60 + Number(match[2]) + Number(fraction) / 1000;
                const words = parseWords(match[4]);
                lines.push(words ? { time, text: words.map(w => w.text).join(' '), words } : { time, text: match[4].trim() });
                return;
            }
            // No bracket timestamp: line may still start with a word tag.
            const words = parseWords(row);
            if (words?.length) {
                subtitleLine = null;
                lines.push({ time: words[0].time, text: words.map(w => w.text).join(' '), words });
                return;
            }
            if (subtitle.test(row)) {
                const start = row.split('-->')[0].trim().replace(',', '.').split(':');
                const timeParts = start.length === 3 ? start : ['0', ...start];
                const time = Number(timeParts[0]) * 3600 + Number(timeParts[1]) * 60 + Number(timeParts[2]);
                subtitleLine = { time, text: '' };
                lines.push(subtitleLine);
                return;
            }
            const plain = row.trim();
            if (plain && !/^\d+$/.test(plain) && !/^WEBVTT|^\[.*:.*\]/i.test(plain)) {
                // Subtitle cue text belongs to the preceding timestamp line
                // (otherwise it sorts to the end as an untimed line).
                if (subtitleLine) subtitleLine.text = subtitleLine.text ? `${subtitleLine.text} ${plain}` : plain;
                else lines.push({ time: null, text: plain });
            }
        });
        return lines.sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
    }

    // TTML timed lyrics: <p begin=".." end=".."> with clock (HH:MM:SS.mmm /
    // MM:SS.mmm) or offset (12.5s / 1.5m / 500ms) times. Word-level <span>
    // timings are flattened into each line's text. Returns null when the
    // input is not TTML, so LRC/SRT parsing below still applies.
    _parseTtmlLyrics(text) {
        const raw = String(text || '');
        if (!/<tt[\s>]/.test(raw) || typeof DOMParser === 'undefined') return null;
        let doc;
        try {
            doc = new DOMParser().parseFromString(raw, 'image/svg+xml');
        } catch { return null; }
        if (!doc || doc.querySelector('parsererror')) return null;
        const parseTime = (value) => {
            if (!value) return null;
            const s = value.trim();
            let m = /^(\d+):(\d{2}):(\d{2})(?:[.:](\d+))?$/.exec(s);
            if (m) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + (m[4] ? parseFloat('0.' + m[4]) : 0);
            m = /^(\d+):(\d{2})(?:[.:](\d+))?$/.exec(s);
            if (m) return Number(m[1]) * 60 + Number(m[2]) + (m[3] ? parseFloat('0.' + m[3]) : 0);
            m = /^([\d.]+)(h|ms|m|s)$/.exec(s);
            if (m) {
                const n = parseFloat(m[1]);
                return m[2] === 'h' ? n * 3600 : m[2] === 'm' ? n * 60 : m[2] === 'ms' ? n / 1000 : n;
            }
            const n = parseFloat(s);
            return Number.isFinite(n) ? n : null;
        };
        const lines = [];
        const paragraphs = doc.getElementsByTagName('p');
        for (const p of paragraphs) {
            const time = parseTime(p.getAttribute('begin'));
            const text = (p.textContent || '').trim().replace(/\s+/g, ' ');
            if (!text) continue;
            // Paragraphs without begin are untimed lines (kept, shown statically).
            const line = time == null ? { time: null, text } : { time, text };
            // Word-level <span begin> timings, when present, become karaoke words.
            const words = [];
            for (const span of p.getElementsByTagName('span')) {
                const wordTime = parseTime(span.getAttribute('begin'));
                const wordText = (span.textContent || '').trim();
                if (wordTime != null && wordText) words.push({ time: wordTime, text: wordText });
            }
            if (words.length > 1 && time != null) line.words = words;
            lines.push(line);
        }
        return lines.sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
    }

    isFlacTrack(track) {
        if (!track) return false;
        const name = String(track.file?.name || track.source || track.title || '');
        return /\.flac($|[?#])/i.test(name);
    }

    isM4bTrack(track) {
        if (!track) return false;
        const name = String(track.file?.name || track.source || track.title || '');
        return /\.m4b($|[?#])/i.test(name);
    }

    _setAmLyricsAttrs(track, title, artist) {
        if (!this.elements.amLyrics || !track || this.isM4bTrack(track)) return;
        const songTitle = title ?? track.title ?? '';
        const songArtist = artist ?? track.artist ?? '';
        this.elements.amLyrics.setAttribute('song-title', songTitle || '');
        this.elements.amLyrics.setAttribute('song-artist', songArtist || '');
        this.elements.amLyrics.setAttribute('query', `${songTitle || ''} ${songArtist || ''}`.trim());
    }

    lrcRedKey(title, artist) {
        const cleanArtist = (!artist || artist === 'Local File') ? '' : artist;
        return `${String(title || '').trim().toLowerCase()}|${String(cleanArtist).trim().toLowerCase()}`;
    }

    async loadLrcRedLyrics(title, artist, track) {
        if (!title || title === 'Unknown Title' || !customElements.get('am-lyrics')) return;
        if (this.isM4bTrack(track)) return; // M4B audiobooks: no lyrics lookup.
        const key = this.lrcRedKey(title, artist);

        // Already found for this song (e.g. repeat-one replaying it): reuse, no new search.
        const cached = (track && track.amLyricsTtml) || this._lrcRedCache.get(key);
        if (cached) {
            if (track) track.amLyricsTtml = cached;
            if (this.playlistManager.getCurrentTrack() === track) {
                this.elements.amLyrics.ttml = cached;
                this.elements.amLyrics.style.display = 'block';
                this.elements.lyricsContent.style.display = 'none';
                this.elements.lyricsToggle.style.display = 'block';
            }
            return true;
        }
        // Same lookup already running: don't start a second one.
        if (this._lrcRedInflight.has(key)) return this._lrcRedInflight.get(key);

        const clientId = 'BP Vinyl Player/1.0 (local-first player)';
        const headers = { 'X-Client-ID': clientId, Accept: 'application/json' };
        const lookup = (async () => {
            try {
                const query = encodeURIComponent(`${title} ${artist === 'Local File' ? '' : artist}`.trim());
                const search = await fetch(`https://lrc.red/search.json?q=${query}&in=lyrics`, { headers });
                if (!search.ok) return;
                const result = await search.json();
                const hit = result.hits?.[0];
                if (!hit?.isrc) return;
                const lyrics = await fetch(`https://lrc.red/s/${encodeURIComponent(hit.isrc)}.ttml`, { headers: { 'X-Client-ID': clientId, Accept: 'application/ttml+xml,text/plain' } });
                if (!lyrics.ok) return;
                const ttml = await lyrics.text();
                if (!ttml) return;
                // Remember it so this song is never searched for again.
                this._lrcRedCache.set(key, ttml);
                if (track) track.amLyricsTtml = ttml;
                if (this.playlistManager.getCurrentTrack() === track) {
                    this.elements.amLyrics.ttml = ttml;
                    this.elements.amLyrics.style.display = 'block';
                    this.elements.lyricsContent.style.display = 'none';
                    this.elements.lyricsToggle.style.display = 'block';
                }
                return ttml;
            } catch (error) {
                console.warn('LRC.RED lyrics lookup failed:', error);
            }
        })();
        this._lrcRedInflight.set(key, lookup);
        try {
            return !!(await lookup);
        } finally {
            this._lrcRedInflight.delete(key);
        }
    }

    applyLyrics(text) {
        const lines = this.parseLyrics(text);
        if (!lines.length) return;
        const timed = lines.filter(line => line.time != null);
        if (this.elements.amLyrics && timed.length && customElements.get('am-lyrics')) {
            const body = timed.map((line, index) => {
                const end = timed[index + 1]?.time ?? (line.time + 8);
                const begin = line.time.toFixed(3) + 's';
                // Word-timed lines (enhanced LRC / TTML spans) become timed
                // spans so am-lyrics can highlight word by word; else plain text.
                const inner = line.words?.length
                    ? line.words.map((w, wi) => {
                        const wEnd = line.words[wi + 1]?.time ?? end;
                        return `<span begin="${w.time.toFixed(3)}s" end="${wEnd.toFixed(3)}s">${this._escHtml(w.text)}</span>`;
                    }).join(' ')
                    : this._escHtml(line.text);
                return `<p begin="${begin}" end="${end.toFixed(3)}s">${inner}</p>`;
            }).join('');
            const ttml = `<tt xmlns="http://www.w3.org/ns/ttml"><body><div>${body}</div></body></tt>`;
            this.elements.amLyrics.ttml = ttml;
            const currentTrack = this.playlistManager.getCurrentTrack();
            if (currentTrack) {
                currentTrack.amLyricsTtml = ttml;
                this._lrcRedCache.set(this.lrcRedKey(currentTrack.title, currentTrack.artist), ttml);
            }
            this.elements.amLyrics.style.display = 'block';
            this.elements.lyricsContent.style.display = 'none';
        } else {
            if (this.elements.amLyrics) this.elements.amLyrics.style.display = 'none';
            this.elements.lyricsContent.style.display = 'block';
        }
        this.elements.lyricsContent?.classList.toggle('lyrics-untimed', !timed.length);
        this.elements.lyricsContent.innerHTML = lines.map(line => `<div class="lyric-line"${line.time == null ? '' : ` data-time="${line.time}"`}>${this._escHtml(line.text)}</div>`).join('');
        this.elements.lyricsToggle.style.display = 'block';
        const media = this.isVideo ? this.localVideo : this.localAudio;
        this.syncLyrics(media?.currentTime || 0);
        this.syncLyricsEmptyState();
    }

    syncLyrics(currentTime) {
        const lines = [...(this.elements.lyricsContent?.querySelectorAll('.lyric-line') || [])];
        if (!lines.length) return;
        // Untimed lyrics (plain embedded text, .txt sidecars) have no timestamps:
        // distance-based blur would push every line to max blur/faint — render sharp.
        const hasTimed = lines.some(line => line.dataset.time !== undefined);
        let active = -1;
        lines.forEach((line, index) => { if (line.dataset.time !== undefined && Number(line.dataset.time) <= currentTime) active = index; });
        lines.forEach((line, index) => {
            const distance = !hasTimed ? 0 : (active < 0 ? 99 : Math.abs(index - active));
            line.classList.toggle('active', index === active);
            line.style.setProperty('--lyric-distance', distance);
        });
        if (this.lyricsAutoScroll !== false && active >= 0 && lines[active].scrollIntoView) lines[active].scrollIntoView({ block: 'center', behavior: 'smooth' });
    }

    syncRepeatButton() {
        document.querySelectorAll('.lyrics-repeat-btn').forEach(btn => {
            btn.classList.toggle('active', this.loopMode === 'all' || this.loopMode === 'track');
            btn.classList.toggle('repeat-one', this.loopMode === 'track');
            btn.setAttribute('aria-label', this.loopMode === 'track' ? 'Repeat one' : this.loopMode === 'all' ? 'Repeat all' : 'Repeat');
        });
        if (this._mobile?.repeatBtn) {
            this._mobile.repeatBtn.classList.toggle('active', this.loopMode === 'all' || this.loopMode === 'track');
            this._mobile.repeatBtn.classList.toggle('repeat-one', this.loopMode === 'track');
            this._mobile.repeatBtn.setAttribute('aria-label', this.loopMode === 'track' ? 'Repeat one' : this.loopMode === 'all' ? 'Repeat all' : 'Repeat');
        }
        if (this._mobile?.repeatOneToggle) {
            this._mobile.repeatOneToggle.checked = this.loopMode === 'track';
        }
    }

    updateLyricsNavVisibility(track) {
        const btn = this.elements.navLyricsBtn;
        // Audiobooks (M4B, or a track with chapters) have no lyrics use: drop the
        // Lyrics entry from the top nav while one is loaded.
        const audiobook = !!track && (this.isM4bTrack(track) || (this.chapters?.length > 0));
        if (btn) btn.style.display = audiobook ? 'none' : '';
        if (this._mobile?.lyricsBtn) this._mobile.lyricsBtn.style.display = audiobook ? 'none' : '';
    }

    resetLyricsNoSong() {
        this.updateLyricsNavVisibility(null);
        if (this.elements.lyricsTrackTitle) this.elements.lyricsTrackTitle.textContent = 'No Song Playing';
        if (this.elements.lyricsTrackArtist) this.elements.lyricsTrackArtist.textContent = '';
        if (this.elements.lyricsQualityBadge) {
            this.elements.lyricsQualityBadge.textContent = '';
            this.elements.lyricsQualityBadge.style.display = 'none';
        }
        if (this.elements.lyricsUpNext) this.elements.lyricsUpNext.textContent = 'No song';
        this._syncMobileTrack(null);
        if (this.elements.amLyrics) this.elements.amLyrics.ttml = '';
        if (this.elements.lyricsContent) { this.elements.lyricsContent.textContent = ''; this.elements.lyricsContent.classList.remove('lyrics-untimed'); }
        this.syncLyricsEmptyState();
        this.syncChaptersPanel();
    }

    syncLyricsEmptyState() {
        const empty = this.elements.lyricsEmpty;
        if (!empty) return;
        const am = this.elements.amLyrics;
        const root = am?.shadowRoot;
        let hasLines = !!root?.querySelector('.lyrics-line:not(.lyrics-footer)');
        if (!hasLines && this.elements.lyricsContent?.querySelectorAll('.lyric-line').length) hasLines = true;
        const noLyrics = !!root?.querySelector('.no-lyrics');
        const show = !hasLines && (noLyrics || !root);
        empty.hidden = !show;
        if (show) empty.textContent = translations[this.currentLang].noLyrics;
        if (am) am.style.visibility = show ? 'hidden' : '';
        if (this.elements.lyricsContent) this.elements.lyricsContent.style.visibility = show ? 'hidden' : '';
        if (root && !this._amLyricsObserver) {
            this._amLyricsObserver = new MutationObserver(() => this.syncLyricsEmptyState());
            this._amLyricsObserver.observe(root, { childList: true, subtree: true });
        }
    }

    setLyricsMobileTab(tab) {
        const lyrics = tab === 'lyrics';
        this.elements.lyricsModal?.classList.toggle('lyrics-mobile-lyrics', lyrics);
        this.elements.lyricsTabPlayer?.classList.toggle('is-active', !lyrics);
        this.elements.lyricsTabLyrics?.classList.toggle('is-active', lyrics);
        this.elements.lyricsTabPlayer?.setAttribute('aria-selected', String(!lyrics));
        this.elements.lyricsTabLyrics?.setAttribute('aria-selected', String(lyrics));
    }

    updatePlayButtonIcon(isPlaying) {
        if (this._mobile?.playBtn) {
            this._mobile.playBtn.classList.toggle('is-playing', !!isPlaying);
            this._mobile.playBtn.setAttribute('aria-label', isPlaying ? 'Pause' : 'Play');
        }
        if (!this.elements.playBtn) return;
        if (isPlaying) {
            this.elements.playBtn.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>';
        } else {
            this.elements.playBtn.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
        }
    }



    formatTime(seconds) {
        if (!seconds || isNaN(seconds)) return "0:00";
        const min = Math.floor(seconds / 60);
        const sec = Math.floor(seconds % 60);
        return `${min}:${sec < 10 ? '0' + sec : sec}`;
    }

    formatHMS(seconds) {
        if (!seconds || !Number.isFinite(seconds) || seconds < 0) return '0:00:00';
        const total = Math.floor(seconds);
        const hours = Math.floor(total / 3600);
        const minutes = Math.floor((total % 3600) / 60);
        const secs = total % 60;
        const pad = (n) => String(n).padStart(2, '0');
        return `${hours}:${pad(minutes)}:${pad(secs)}`;
    }

    downloadPlaylist() {
        let content = "Vinyl Player Playlist\n\n";
        if (this.playlistManager.queue.length > 0) {
            this.playlistManager.queue.forEach((track, index) => {
                content += `${track.youtubeUrl || track.source || track.title || 'Unknown'}\n`;
            });
        }
        else {
            content += "No tracks in queue.";
        }

        const blob = new Blob([content], { type: 'text/plain' });
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'playlist.txt';
        a.click();
        window.URL.revokeObjectURL(url);
    }

    async importPlaylistText(text) {
        const urls = String(text || '').split(/\r?\n/)
            .map(line => line.trim())
            .filter(line => line && !line.startsWith('#') && /^https?:\/\//i.test(line));
        const supported = urls.filter(url => YouTubeService.isYouTubeUrl(url));
        if (!supported.length) {
            this.showNotification('No supported YouTube links found', 'error');
            return;
        }
        for (const url of supported) {
            if (!this.playlistManager.playlist.some(track => track.youtubeUrl === url)) {
                this.playlistManager.addTracks([{ title: 'YouTube item', youtubeUrl: url, isYouTube: true, isVideo: true }]);
            }
        }
        this.renderQueue();
        this.showNotification(`Imported ${supported.length} playlist item${supported.length === 1 ? '' : 's'}`, 'success');
    }

    toggleVideoMode(enable) {
        if (enable) {
            this.elements.container.classList.add('video-mode');

            // Local Video
            if (this.isVideo) {
                if (this.elements.showLocalVideoToggle && this.elements.showLocalVideoToggle.checked) {
                    this.localVideo.style.display = 'block';
                } else {
                    this.localVideo.style.display = 'none';
                }
            }
        } else {
            this.elements.container.classList.remove('video-mode');
            if (this.isVideo) {
                this.localVideo.style.display = 'none';
            }
        }
    }

    // ponytail: Media Session API enables native OS background and lock screen media integration.
    updateMediaSession(metadata) {
        if (!('mediaSession' in navigator)) return;

        const title = metadata?.title || this.elements.textTitle.textContent || 'Unknown Title';
        const artist = metadata?.author || metadata?.artist || this.elements.textAuthor.textContent || 'Unknown Artist';

        let cover = 'images/newvinyl-cover.png';
        if (metadata?.cover) {
            // Media Session artwork URLs have a strict length limit; a
            // multi-MB data: URL is rejected ("src exceeds maximum URL
            // length"). Never hand it one: prefer the small blob thumb, then
            // any short blob:, else the bundled cover.
            const src = String(metadata.cover);
            if (src.length > 4096 && src.startsWith('data:')) {
                // metadata.thumbUrl carries the downscaled blob URL when available
                cover = metadata.thumbUrl && metadata.thumbUrl.length <= 4096 ? metadata.thumbUrl : 'images/newvinyl-cover.png';
            } else {
                cover = src;
            }
        }

        navigator.mediaSession.metadata = new MediaMetadata({
            title: title,
            artist: artist,
            album: 'Vinyl Player',
            artwork: [
                { src: cover, sizes: '512x512', type: 'image/png' }
            ]
        });

        navigator.mediaSession.setActionHandler('play', () => this.play());
        navigator.mediaSession.setActionHandler('pause', () => this.pause());
        navigator.mediaSession.setActionHandler('previoustrack', () => this.playPrevious());
        navigator.mediaSession.setActionHandler('nexttrack', () => this.playNext());
    }

    updateMediaSessionPlaybackState(state) {
        if ('mediaSession' in navigator) {
            navigator.mediaSession.playbackState = state;
        }
    }

    showNotification(msg, type) {
        this.elements.notificationMessage.textContent = msg;
        this.elements.notification.className = `notification show ${type}`;
        setTimeout(() => {
            this.elements.notification.classList.remove('show');
        }, 3000);
    }

    updateLanguage(lang) {
        this.currentLang = lang;
        const t = translations[lang];

        document.querySelectorAll('[data-i18n]').forEach(el => {
            const key = el.getAttribute('data-i18n');
            if (t[key]) el.textContent = t[key];
        });

        if (this.elements.loadUrlBtn) this.elements.loadUrlBtn.querySelector('span').textContent = t.loadFromUrl;
        if (this.elements.settingsBtn) this.elements.settingsBtn.querySelector('span').textContent = t.settings;
        if (document.getElementById('feedbackBtn')) document.getElementById('feedbackBtn').querySelector('span').textContent = t.feedback;
        if (document.getElementById('downloadBtn')) document.getElementById('downloadBtn').querySelector('span').textContent = t.downloadPlaylist;

        // (Legacy "Load from file" menu label was removed in the unified
        // Load dialog; nothing to translate for it anymore.)

        if (this.elements.urlInput) this.elements.urlInput.placeholder = 'Enter audio URL, like MP3, FLAC, etc. YouTube playlists, videos, or songs';
        if (document.getElementById('feedbackText')) document.getElementById('feedbackText').placeholder = t.yourFeedback;
    }
    updateSettings() {
        if (this.elements.showLyricsToggle && !this.elements.showLyricsToggle.checked) {
            this.elements.lyricsToggle.style.display = 'none';
        } else {
            if (this.elements.lyricsContent.textContent !== translations[this.currentLang].noLyrics) {
                this.elements.lyricsToggle.style.display = 'block';
            }
        }
        // desc-toggle (?) is now combined into song-info-capsule — add visual indicator when chapters on
        if (this.elements.songInfoCapsule) {
            if (this.elements.showChaptersToggle && this.elements.showChaptersToggle.checked) {
                this.elements.songInfoCapsule.style.borderColor = 'rgba(255, 255, 255, 0.2)';
            } else {
                this.elements.songInfoCapsule.style.borderColor = '';
            }
        }
        if (this.isPlaying && this.isVideo) {
            this.toggleVideoMode(true);
        } else if (this.isPlaying && !this.isVideo) {
            this.toggleVideoMode(false);
        }
    }

    applyUiScale(value) {
        const scale = Math.min(1.25, Math.max(0.8, Number(value) / 100 || 1.1));
        document.body.style.zoom = String(scale);
        if (this.elements.uiScaleSelect) this.elements.uiScaleSelect.value = String(Math.round(scale * 100));
        localStorage.setItem('uiScale', String(Math.round(scale * 100)));
    }

    checkHoliday() {
        if (!this.elements.showHolidayToggle || !this.elements.showHolidayToggle.checked) return;

        const holiday = this.holidayManager.checkHoliday();
        if (holiday) {
            let banner = document.querySelector('.holiday-banner');
            if (!banner) {
                banner = document.createElement('div');
                banner.className = 'holiday-banner';
                document.body.appendChild(banner);
            }
            banner.innerHTML = `${holiday.icon} ${translations[this.currentLang].holidayMode} (${holiday.name})`;

            if (this.playlistManager.queue.length === 0 && !this.isPlaying) {
                const playlistId = this.holidayManager.getHolidayPlaylist(holiday);
                // YouTube playlists are no longer supported
            }
        }
    }

    toggleChapterMenu() {
        // Chapters are their own module forked from the lyrics module.
        this.renderChapters();
        this.syncChaptersPanel();
        if (this.elements.chaptersModal) this.elements.chaptersModal.style.display = 'flex';
        this.setChaptersMobileTab('player');
    }

    log(msg) {
        console.log(msg);
        if (!this.logs) this.logs = [];
        this.logs.push(msg);
    }

    async extractChapters(file) {
        this.log("Starting extraction...");
        const ext = (file.name.split('.').pop() || '').toLowerCase();
        const isMp4 = SNIFF_EXTENSIONS.has(ext) || ext === 'm4a' || ext === 'm4b';

        // 1. MP4/M4B/M4A: read only the top-level box headers and the moov
        // atom with MP4Box. This jumps over the audio data (mdat) instead of
        // scanning or loading a 1–2 GB file, so memory stays small.
        if (isMp4 && typeof MP4Box !== 'undefined') {
            const quick = await this.extractChaptersMP4BoxTargeted(file);
            if (quick && quick.length > 0) return quick;
            if (quick === null) {
                // Could not read chapters from moov (e.g. only a QuickTime
                // chapter track). Large files ask the local server FFmpeg.
                if (this._isLargeFile(file)) {
                    const viaServer = await this._extractChaptersServer(file);
                    if (viaServer && viaServer.length > 0) return viaServer;
                    return [];
                }
            } else {
                return quick;
            }
        }

        // 2. Large non-MP4 (e.g. a 2 GB MP3): never copy the whole file into
        // FFmpeg-WASM memory. Ask the local server to read chapter metadata
        // from a streamed temp file, then delete it.
        if (this._isLargeFile(file)) {
            const viaServer = await this._extractChaptersServer(file);
            if (viaServer) return viaServer;
            this.log('Large file: chapter extraction needs local FFmpeg on the server.');
            return [];
        }

        // Check for Cross-Origin Isolation (FFmpeg-WASM path for smaller files)
        if (!window.crossOriginIsolated) {
            this.log("⚠️ Page is not Cross-Origin Isolated. FFmpeg might fail or be slow.");
        }

        // --- Strategy: FFmpeg-WASM (small files only) ---
        try {
            this.log("Initializing FFmpeg...");
            const { fetchFile } = FFmpegUtil;

            // Create FFmpeg instance if it doesn't exist
            if (!this.ffmpeg) {
                this.ffmpeg = new FFmpegWASM.FFmpeg();
            }

            // Load FFmpeg core if not yet loaded
            if (!this.ffmpeg.loaded) {
                this.ffmpeg.on("log", ({ message }) => {
                    // Filter out noisy logs, keep important ones
                    if (message.includes("Chapter") || message.includes("Duration") || message.includes("Error")) {
                        this.log(`FFmpeg: ${message}`);
                    }
                });

                // Load FFmpeg core
                await this.ffmpeg.load(this._ffmpegCoreURLs());
            }

            const ffmpeg = this.ffmpeg;
            const fileName = "input.m4b";

            this.log("Writing file to memory...");
            await ffmpeg.writeFile(fileName, await fetchFile(file));

            this.log("Running FFmpeg (extracting metadata)...");
            // Use -f ffmetadata to get chapters
            await ffmpeg.exec(["-i", fileName, "-f", "ffmetadata", "metadata.txt"]);

            this.log("Reading metadata...");
            const data = await ffmpeg.readFile("metadata.txt");
            const metadata = new TextDecoder().decode(data);

            // Parse ffmetadata format
            const chapters = [];
            const lines = metadata.split("\n");
            let currentChapter = null;

            for (const line of lines) {
                const trimmed = line.trim();
                if (trimmed === "[CHAPTER]") {
                    if (currentChapter) chapters.push(currentChapter);
                    currentChapter = { index: chapters.length + 1, title: `Chapter ${chapters.length + 1}`, startSeconds: 0 };
                } else if (currentChapter) {
                    const [key, ...values] = trimmed.split("=");
                    const value = values.join("="); // Handle values with =

                    if (key && value) {
                        if (key === "START") {
                            currentChapter.startSeconds = parseInt(value, 10);
                        } else if (key === "title" || key === "TIMEBASE") {
                            if (key === "title") currentChapter.title = value;
                            if (key === "TIMEBASE") currentChapter.timebase = value;
                        }
                    }
                }
            }
            if (currentChapter) chapters.push(currentChapter);

            if (chapters.length > 0) {
                this.log(`FFmpeg found ${chapters.length} chapters.`);

                // Normalize timestamps
                chapters.forEach(ch => {
                    if (ch.timebase) {
                        const [num, den] = ch.timebase.split("/");
                        ch.startSeconds = ch.startSeconds * (num / den);
                    } else {
                        // Default fallback if no timebase (unlikely with ffmetadata)
                        ch.startSeconds = ch.startSeconds / 1000;
                    }
                });

                chapters.sort((a, b) => a.startSeconds - b.startSeconds);

                // Cleanup
                try {
                    await ffmpeg.deleteFile(fileName);
                    await ffmpeg.deleteFile("metadata.txt");
                } catch (cleanupErr) {
                    console.warn("Cleanup failed:", cleanupErr);
                }

                return chapters;
            } else {
                this.log("FFmpeg found no chapters in metadata. Attempting stderr parsing...");

                let stderrLog = "";
                const logHandler = ({ message }) => {
                    stderrLog += message + "\n";
                };
                this.ffmpeg.on("log", logHandler);

                await ffmpeg.exec(["-i", fileName]);

                this.ffmpeg.off("log", logHandler); // Stop listening

                const stderrChapters = [];
                const lines = stderrLog.split('\n');

                for (let i = 0; i < lines.length; i++) {
                    const line = lines[i];
                    if (line.includes("Chapter #")) {
                        const startMatch = /start (\d+\.?\d*)/.exec(line);
                        if (startMatch) {
                            const startSeconds = parseFloat(startMatch[1]);
                            let title = `Chapter ${stderrChapters.length + 1}`;

                            for (let j = 1; j <= 5; j++) {
                                if (lines[i + j] && lines[i + j].includes("title")) {
                                    const titleMatch = /title\s*:\s*(.*)/.exec(lines[i + j]);
                                    if (titleMatch) {
                                        title = titleMatch[1].trim();
                                        break;
                                    }
                                }
                            }

                            stderrChapters.push({
                                index: stderrChapters.length + 1,
                                title: title,
                                startSeconds: startSeconds
                            });
                        }
                    }
                }

                if (stderrChapters.length > 0) {
                    this.log(`Found ${stderrChapters.length} chapters via stderr parsing.`);
                    return stderrChapters;
                }

                this.log("FFmpeg found no chapters in stderr.");
            }

        } catch (e) {
            this.log(`FFmpeg Error: ${e.message}`);
            console.error(e);
        }

        // --- Fallback: MP4Box ---
        this.log("Falling back to MP4Box...");
        return this.extractChaptersMP4Box(file);
    }

    _parseFfmetadata(metadata) {
        const chapters = [];
        let currentChapter = null;
        for (const line of String(metadata || '').split(/\r?\n/)) {
            const trimmed = line.trim();
            if (trimmed === '[CHAPTER]') {
                if (currentChapter) chapters.push(currentChapter);
                currentChapter = { index: chapters.length + 1, title: `Chapter ${chapters.length + 1}`, startSeconds: 0 };
            } else if (currentChapter) {
                const eq = trimmed.indexOf('=');
                if (eq <= 0) continue;
                const key = trimmed.slice(0, eq);
                const value = trimmed.slice(eq + 1);
                if (key === 'START') currentChapter.startSeconds = parseInt(value, 10) || 0;
                else if (key === 'title') currentChapter.title = value;
                else if (key === 'TIMEBASE') currentChapter.timebase = value;
            }
        }
        if (currentChapter) chapters.push(currentChapter);
        chapters.forEach(ch => {
            if (ch.timebase) {
                const [num, den] = String(ch.timebase).split('/').map(Number);
                ch.startSeconds = Number.isFinite(num) && Number.isFinite(den) && den ? ch.startSeconds * (num / den) : ch.startSeconds / 1000;
            } else {
                ch.startSeconds = ch.startSeconds / 1000;
            }
            delete ch.timebase;
        });
        chapters.sort((a, b) => a.startSeconds - b.startSeconds);
        return chapters;
    }

    // Server-side chapter read for large files: the upload streams to a temp
    // file, FFmpeg writes only the small ffmetadata text, and the temp files
    // are deleted before the response ends.
    async _extractChaptersServer(file) {
        if (!(await this._serverFFmpegAvailable())) return null;
        try {
            const notice = this._localTransferNotice('reading chapter metadata');
            if (notice) this.showNotification(notice, 'success');
            const jobId = this._newJobId();
            const res = await fetch(`/api/chapters?job=${jobId}&name=${encodeURIComponent(file.name)}`, {
                method: 'POST', body: file,
            });
            if (!res.ok) {
                if (res.status === 507 || res.status === 503 || res.status === 429) {
                    const msg = await res.text().catch(() => '');
                    if (msg) this.showNotification(msg.slice(0, 240), 'error');
                }
                return null;
            }
            const data = await res.json().catch(() => null);
            if (!data?.ok || !data.metadata) return null;
            return this._parseFfmetadata(data.metadata);
        } catch {
            return null;
        }
    }

    _chaptersFromMp4BoxInfo(mp4boxfile, info) {
        let chapters = [];
        if (info.chapters && info.chapters.length > 0) {
            chapters = info.chapters.map((ch, i) => ({
                index: i + 1,
                title: ch.title || `Chapter ${i + 1}`,
                startSeconds: ch.start_time / info.timescale,
            }));
        }
        if (chapters.length === 0) {
            const chpl = this.findBox(mp4boxfile.moov, 'chpl');
            if (chpl) {
                if (chpl.entries) {
                    chapters = chpl.entries.map((entry, i) => ({
                        index: i + 1,
                        title: entry.chapter_name || `Chapter ${i + 1}`,
                        startSeconds: entry.start_time / info.timescale,
                    }));
                } else if (chpl.data) {
                    try {
                        const buffer = chpl.data.buffer;
                        const view = new DataView(buffer);
                        let offset = 8;
                        const count = view.getUint8(offset);
                        offset += 1;
                        for (let i = 0; i < count; i++) {
                            const startNs = view.getBigUint64(offset, false);
                            offset += 8;
                            const startSeconds = Number(startNs) / 10000000;
                            const titleLen = view.getUint8(offset);
                            offset += 1;
                            const titleBytes = new Uint8Array(buffer, offset, titleLen);
                            const title = new TextDecoder().decode(titleBytes);
                            offset += titleLen;
                            chapters.push({ index: i + 1, title, startSeconds });
                        }
                    } catch (err) {
                        this.log(`Error parsing chpl raw: ${err.message}`);
                    }
                }
            }
        }
        chapters.sort((a, b) => a.startSeconds - b.startSeconds);
        return chapters;
    }

    // Read only the MP4 box headers + moov atom (never the audio mdat) so
    // chapter extraction on a 1–2 GB audiobook is bounded and fast.
    // Returns an array (possibly empty) when moov was parsed, or null when the
    // file cannot be read this way (caller falls back).
    async extractChaptersMP4BoxTargeted(file) {
        if (typeof MP4Box === 'undefined' || !file || file.size < 16) return null;
        try {
            const MAX_MOOV = 128 * 1024 * 1024;
            const CHUNK = 4 * 1024 * 1024;
            const parts = [];
            let offset = 0;
            let foundMoov = false;
            while (offset + 8 <= file.size) {
                const head = new Uint8Array(await file.slice(offset, offset + 16).arrayBuffer());
                if (head.length < 8) break;
                const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
                let size = view.getUint32(0, false);
                const type = String.fromCharCode(head[4], head[5], head[6], head[7]);
                let headerSize = 8;
                if (size === 1) {
                    if (head.length < 16) break;
                    size = Number(view.getBigUint64(8, false));
                    headerSize = 16;
                } else if (size === 0) {
                    size = file.size - offset;
                }
                if (!Number.isFinite(size) || size < headerSize) break;
                if (type === 'moov') {
                    if (size > MAX_MOOV) return null;
                    for (let pos = 0; pos < size; pos += CHUNK) {
                        const end = Math.min(size, pos + CHUNK);
                        const buf = await file.slice(offset + pos, offset + end).arrayBuffer();
                        buf.fileStart = offset + pos;
                        parts.push(buf);
                    }
                    foundMoov = true;
                    break;
                }
                if (type === 'ftyp') {
                    const buf = await file.slice(offset, offset + size).arrayBuffer();
                    buf.fileStart = offset;
                    parts.push(buf);
                } else {
                    // Header only: lets MP4Box skip a huge mdat without reading it.
                    const buf = await file.slice(offset, offset + headerSize).arrayBuffer();
                    buf.fileStart = offset;
                    parts.push(buf);
                }
                if (type === 'moof') break;
                offset += size;
            }
            if (!foundMoov || !parts.length) return null;
            return await new Promise((resolve) => {
                const mp4boxfile = MP4Box.createFile();
                let settled = false;
                const finish = (value) => {
                    if (settled) return;
                    settled = true;
                    clearTimeout(timer);
                    try { mp4boxfile.stop(); } catch { }
                    resolve(value);
                };
                const timer = setTimeout(() => finish(null), 10000);
                mp4boxfile.onReady = (info) => {
                    try {
                        const chapters = this._chaptersFromMp4BoxInfo(mp4boxfile, info);
                        if (chapters.length === 0) {
                            // A QuickTime chapter track (no chpl) still needs FFmpeg.
                            const hasChapterTrack = (info.metadataTracks && info.metadataTracks.length > 0)
                                || (info.tracks || []).some(tr => tr.type === 'metadata' || tr.type === 'text' || tr.codec === 'text' || tr.codec === 'tx3g');
                            if (hasChapterTrack) { finish(null); return; }
                        }
                        finish(chapters);
                    } catch { finish(null); }
                };
                mp4boxfile.onError = () => finish(null);
                try {
                    for (const part of parts) mp4boxfile.appendBuffer(part);
                    if (typeof mp4boxfile.flush === 'function') mp4boxfile.flush();
                } catch { finish(null); }
            });
        } catch {
            return null;
        }
    }

    extractChaptersMP4Box(file) {
        return new Promise((resolve) => {
            const mp4boxfile = MP4Box.createFile();
            let foundInfo = false;

            mp4boxfile.onReady = (info) => {
                foundInfo = true;
                let chapters = [];
                this.log(`MP4Box Info found. Tracks: ${info.tracks.length}`);

                if (info.chapters && info.chapters.length > 0) {
                    this.log("Found chapters via info.chapters");
                    chapters = info.chapters.map((ch, i) => ({
                        index: i + 1,
                        title: ch.title || `Chapter ${i + 1}`,
                        startSeconds: ch.start_time / info.timescale
                    }));
                }

                if (chapters.length === 0) {
                    const chpl = this.findBox(mp4boxfile.moov, 'chpl');
                    if (chpl) {
                        this.log("Found 'chpl' atom.");
                        if (chpl.entries) {
                            chapters = chpl.entries.map((entry, i) => ({
                                index: i + 1,
                                title: entry.chapter_name || `Chapter ${i + 1}`,
                                startSeconds: entry.start_time / info.timescale
                            }));
                        } else if (chpl.data) {
                            try {
                                const buffer = chpl.data.buffer;
                                const view = new DataView(buffer);
                                let offset = 8;
                                const count = view.getUint8(offset);
                                offset += 1;

                                for (let i = 0; i < count; i++) {
                                    const startNs = view.getBigUint64(offset, false);
                                    offset += 8;
                                    const startSeconds = Number(startNs) / 10000000;
                                    const titleLen = view.getUint8(offset);
                                    offset += 1;
                                    const titleBytes = new Uint8Array(buffer, offset, titleLen);
                                    const title = new TextDecoder().decode(titleBytes);
                                    offset += titleLen;

                                    chapters.push({
                                        index: i + 1,
                                        title: title,
                                        startSeconds: startSeconds
                                    });
                                }
                            } catch (err) {
                                this.log(`Error parsing chpl raw: ${err.message}`);
                            }
                        }
                    }
                }

                chapters.sort((a, b) => a.startSeconds - b.startSeconds);
                resolve(chapters);
            };

            mp4boxfile.onError = (e) => {
                this.log(`MP4Box Error: ${e}`);
                resolve([]);
            };

            const chunkSize = 1024 * 1024 * 2;
            let offset = 0;
            const readChunk = () => {
                if (foundInfo || offset >= file.size) return;
                const reader = new FileReader();
                const blob = file.slice(offset, offset + chunkSize);
                reader.onload = (e) => {
                    if (foundInfo) return;
                    const buffer = e.target.result;
                    buffer.fileStart = offset;
                    try {
                        mp4boxfile.appendBuffer(buffer);
                    } catch (err) {
                        resolve([]);
                        return;
                    }
                    offset += chunkSize;
                    readChunk();
                };
                reader.readAsArrayBuffer(blob);
            };
            readChunk();
        });
    }

    findBox(box, type) {
        if (!box) return null;
        if (box.type === type) return box;
        if (box.boxes) {
            for (let i = 0; i < box.boxes.length; i++) {
                const found = this.findBox(box.boxes[i], type);
                if (found) return found;
            }
        }
        if (box.container && box.container.boxes) {
            for (let i = 0; i < box.container.boxes.length; i++) {
                const found = this.findBox(box.container.boxes[i], type);
                if (found) return found;
            }
        }
        return null;
    }

    renderChapters() {
        const list = this.elements.chapterList;
        if (!list) return;
        list.innerHTML = '';
        if (this._chaptersLoading) {
            list.setAttribute('aria-busy', 'true');
            if (this.elements.chaptersCount) this.elements.chaptersCount.textContent = 'Loading…';
            list.innerHTML =
                '<div class="chapter-item chapters-loading">' +
                '<span class="chapters-spinner" aria-hidden="true"></span>' +
                '<div class="chapters-loading-text"><span class="chapters-loading-title">Loading chapters…</span>' +
                '<span class="chapter-empty-hint">Finding chapters with FFmpeg can take a while for large files. The list will appear here automatically.</span></div>' +
                '<div class="chapters-loading-bar" aria-hidden="true"><span></span></div>' +
                '<div class="chapters-skeletons" aria-hidden="true"><span></span><span></span><span></span></div>' +
                '</div>';
            return;
        }
        list.removeAttribute('aria-busy');
        if (this.elements.chaptersCount) {
            this.elements.chaptersCount.textContent = this.chapters.length ? `${this.chapters.length} chapters` : '';
        }
        if (this.chapters.length === 0) {
            list.innerHTML =
                '<div class="chapter-item chapter-item-empty"><span>No chapters found in this file</span>' +
                '<span class="chapter-empty-hint">Load an audiobook (M4B/MP4) or MP3 with embedded chapter markers, and the list will appear here automatically.</span></div>';
            return;
        }

        const media = this.isVideo ? this.localVideo : this.localAudio;
        const duration = Number(media?.duration) || 0;

        this.chapters.forEach((chapter, index) => {
            const endSeconds = Number(this.chapters[index + 1]?.startSeconds ?? chapter.endSeconds ?? (duration || chapter.startSeconds) ?? 0);
            const div = document.createElement('div');
            div.className = `chapter-item${index === this.currentChapterIndex ? ' active' : ''}`;
            div.setAttribute('role', 'button');
            div.setAttribute('tabindex', '0');
            div.innerHTML = `<span class="chapter-marker">${index === this.currentChapterIndex ? '▶' : index + 1}</span><span class="chapter-item-title">${this._escHtml(chapter.title || `Chapter ${index + 1}`)}</span><span class="chapter-end">${this.formatHMS(endSeconds)}</span><button class="chapter-loop-btn${this.loopMode === 'chapter' && this.currentChapterIndex === index ? ' active' : ''}" type="button" aria-label="Loop this chapter">Loop</button>`;
            const selectChapter = () => {
                this.chapters.forEach((_, chapterIndex) => {
                    const item = this.elements.chapterList.children[chapterIndex];
                    item?.classList.toggle('active', chapterIndex === index);
                    const marker = item?.querySelector('.chapter-marker');
                    if (marker) marker.textContent = chapterIndex === index ? '▶' : String(chapterIndex + 1);
                });
                if (this.isLocalFile) {
                    const media = this.isVideo ? this.localVideo : this.localAudio;
                    media.currentTime = chapter.startSeconds;
                } else {
                    this.localAudio.currentTime = chapter.startSeconds;
                }
                this.currentChapterIndex = index;
                this.updateChapterPill(this._chapterCountLabel(index));
            };
            div.addEventListener('click', selectChapter);
            div.querySelector('.chapter-loop-btn').addEventListener('click', (event) => {
                event.stopPropagation();
                this.loopMode = 'chapter';
                localStorage.setItem('loopMode', 'chapter');
                this.syncRepeatButton();
                if (this.elements.loopModeSelect) this.elements.loopModeSelect.value = 'chapter';
                this.currentChapterIndex = index;
                const media = this.isVideo ? this.localVideo : this.localAudio;
                media.currentTime = Number(chapter.startSeconds || 0);
                media.play().catch(() => {});
                this.renderChapters();
            });
            div.addEventListener('keydown', (event) => {
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectChapter(); }
            });
            this.elements.chapterList.appendChild(div);
        });

        // Extraction diagnostics belong in the console/debug output, not in the
        // chapter picker. Keeping the panel focused makes long M4B tracklists
        // readable and selectable.
    }

    async installApp() {
        if (!this.deferredPrompt) return;
        this.deferredPrompt.prompt();
        const { outcome } = await this.deferredPrompt.userChoice;
        console.log(`User response: ${outcome}`);
        this.deferredPrompt = null;
        if (this.elements.installBtn) {
            this.elements.installBtn.style.display = 'none';
            this.elements.installBtn.hidden = true;
        }
    }

    renderToCanvas(ctx, width, height, time) {
        if (this.exportMode) {
            this.renderExportCanvas(ctx, width, height, time);
            return;
        }
        if (this.elements.renderModeToggle && this.elements.renderModeToggle.checked) {
            ctx.fillStyle = "#191616";
            ctx.fillRect(0, 0, width, height);
        } else {
            const gradient = ctx.createLinearGradient(0, 0, 0, height);
            gradient.addColorStop(0, "#80bfff");
            gradient.addColorStop(1, "#191616");
            ctx.fillStyle = gradient;
            ctx.fillRect(0, 0, width, height);
        }
        const centerX = width / 2;
        const centerY = height / 2;
        const vinylSize = Math.min(width, height) * 0.8;
        ctx.save();
        ctx.translate(centerX - (vinylSize * 0.1), centerY);
        const rotation = (time * 60 * Math.PI * 2) / 60;
        ctx.rotate(rotation);
        ctx.beginPath();
        ctx.arc(0, 0, vinylSize / 2, 0, Math.PI * 2);
        ctx.fillStyle = "#111";
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.1)";
        for (let i = 0; i < 20; i++) {
            ctx.beginPath();
            ctx.arc(0, 0, (vinylSize / 2) * (i / 20), 0, Math.PI * 2);
            ctx.stroke();
        }
        if (this.albumCoverImg && this.albumCoverImg.complete) {
            ctx.save();
            ctx.beginPath();
            ctx.arc(0, 0, vinylSize / 2, 0, Math.PI * 2);
            ctx.clip();
            ctx.drawImage(this.albumCoverImg, -vinylSize / 2, -vinylSize / 2, vinylSize, vinylSize);
            ctx.restore();
        }
        ctx.restore();
        ctx.save();
        ctx.translate(centerX + (vinylSize * 0.4), centerY - (vinylSize * 0.4));
        const duration = this.isVideo ? this.localVideo.duration : this.localAudio.duration;
        const progress = duration > 0 ? time / duration : 0;
        const armAngle = 0.2 + (progress * 0.3);
        ctx.rotate(armAngle);
        ctx.fillStyle = "#444";
        ctx.fillRect(-10, 0, 20, vinylSize * 0.6);
        ctx.restore();
        ctx.fillStyle = "white";
        ctx.font = `${height * 0.03}px Arial`;
        const title = this.elements.textTitle.textContent || "Unknown Title";
        const author = this.elements.textAuthor.textContent || "Unknown Author";
        ctx.fillText(title, 50, height - 150);
        ctx.font = `${height * 0.02}px Arial`;
        ctx.fillText(author, 50, height - 110);
        const barWidth = width - 100;
        const barHeight = 10;
        ctx.fillStyle = "rgba(255,255,255,0.3)";
        ctx.fillRect(50, height - 80, barWidth, barHeight);
        ctx.fillStyle = "white";
        ctx.fillRect(50, height - 80, barWidth * progress, barHeight);
        const timeStr = `${this.formatTime(time)} / ${this.formatTime(duration)}`;
        ctx.fillText(timeStr, width - 200, height - 110);
    }

    renderExportCanvas(ctx, width, height, time) {
        const colors = { christmas: ['#681d28', '#210b16'], ocean: ['#12466a', '#071622'], halloween: ['#6a2c12', '#140a18'], midnight: ['#132b4d', '#090f1d'] }[this.exportTheme || 'midnight'];
        if (this.exportBackgroundImage?.complete) {
            const scale = Math.max(width / this.exportBackgroundImage.width, height / this.exportBackgroundImage.height);
            const iw = this.exportBackgroundImage.width * scale, ih = this.exportBackgroundImage.height * scale;
            ctx.drawImage(this.exportBackgroundImage, (width - iw) / 2, (height - ih) / 2, iw, ih);
            ctx.fillStyle = 'rgba(4,8,18,.32)'; ctx.fillRect(0, 0, width, height);
        } else {
            const gradient = ctx.createLinearGradient(0, 0, width, height);
            gradient.addColorStop(0, colors[0]); gradient.addColorStop(1, colors[1]);
            ctx.fillStyle = gradient; ctx.fillRect(0, 0, width, height);
        }
        const panelWidth = width * 0.56;
        const recordSize = Math.min(height * 0.82, panelWidth * 0.9);
        const cx = panelWidth * 0.48;
        const cy = height * 0.5;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, recordSize / 2, 0, Math.PI * 2);
        ctx.clip();
        if (this.exportVinylImage?.complete) {
            const scale = Math.max(recordSize / this.exportVinylImage.width, recordSize / this.exportVinylImage.height);
            const iw = this.exportVinylImage.width * scale;
            const ih = this.exportVinylImage.height * scale;
            ctx.save();
            ctx.translate(cx, cy);
            ctx.rotate((time * Math.PI * 2) / 8);
            ctx.drawImage(this.exportVinylImage, -iw / 2, -ih / 2, iw, ih);
            ctx.restore();
        } else {
            ctx.fillStyle = '#090909'; ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,.2)';
            for (let i = 1; i < 18; i++) { ctx.beginPath(); ctx.arc(cx, cy, recordSize * i / 36, 0, Math.PI * 2); ctx.stroke(); }
        }
        ctx.restore();
        if (this.exportTonearmImage?.complete) {
            const armHeight = recordSize * 0.92;
            const armWidth = armHeight * (this.exportTonearmImage.width / this.exportTonearmImage.height);
            ctx.save();
            ctx.translate(cx + recordSize * 0.32, cy - recordSize * 0.34);
            ctx.rotate(0.12 + Math.min(0.32, (time / Math.max(duration || 1, 1)) * 0.32));
            ctx.globalAlpha = 0.96;
            ctx.drawImage(this.exportTonearmImage, -armWidth * 0.18, 0, armWidth, armHeight);
            ctx.restore();
        }
        ctx.fillStyle = 'rgba(255,255,255,.08)';
        ctx.fillRect(panelWidth, 0, 2, height);
        ctx.fillStyle = '#fff';
        ctx.font = `700 ${Math.max(22, height * .045)}px Arial`;
        ctx.fillText('Chapters / Timestamps', panelWidth + 34, 64);
        const chapters = this.chapters || [];
        const duration = this.isVideo ? this.localVideo.duration : this.localAudio.duration;
        let active = 0;
        chapters.forEach((chapter, index) => { if (time >= Number(chapter.startSeconds || 0)) active = index; });
        ctx.font = `${Math.max(16, height * .026)}px Arial`;
        const columns = chapters.length > 24 ? 2 : 1;
        const rows = Math.ceil(Math.max(chapters.length, 1) / columns);
        const columnWidth = (width - panelWidth - 58) / columns;
        const rowHeight = Math.max(18, Math.min(34, (height - 132) / Math.max(rows, 1)));
        const fontSize = Math.max(11, Math.min(23, rowHeight * .62));
        chapters.forEach((chapter, index) => {
            const column = Math.floor(index / rows);
            const row = index % rows;
            const x = panelWidth + 28 + column * columnWidth;
            const y = 104 + row * rowHeight;
            const title = chapter.title || `Chapter ${index + 1}`;
            const activeColors = { christmas: '#ffd166', halloween: '#ff5d5d', ocean: '#73d2ff', midnight: '#75e6a8' };
            ctx.fillStyle = index === active ? (activeColors[this.exportTheme] || '#75e6a8') : 'rgba(255,255,255,.68)';
            ctx.font = `${index === active ? '700' : '400'} ${fontSize}px Arial`;
            ctx.fillText(title, x, y, Math.max(20, columnWidth - 10));
        });
        if (this.exportTheme === 'christmas') {
            ctx.fillStyle = 'rgba(255,255,255,.7)';
            for (let i = 0; i < 42; i++) {
                const x = (i * 173 + 41) % width;
                const y = ((i * 97 + time * (10 + (i % 4) * 3)) % (height + 30)) - 15;
                ctx.beginPath(); ctx.arc(x, y, 1.5 + (i % 3), 0, Math.PI * 2); ctx.fill();
            }
        }
        ctx.fillStyle = 'rgba(255,255,255,.65)';
        ctx.font = `${Math.max(14, height * .022)}px Arial`;
        ctx.fillText(`${this.formatTime(time)} / ${this.formatTime(duration || 0)}`, panelWidth + 34, height - 34);
    }

    // Export preparation and audio capture methods

    async loadAlbumCoverFromFile(file, track) {
        return new Promise((resolve) => {
            this._readTags(file, {
                onSuccess: (tag) => {
                    const tags = tag.tags;
                    // Update title and author from tags if available
                    if (tags.title) {
                        track.title = tags.title;
                        this.elements.textTitle.textContent = tags.title;
                    }
                    if (tags.artist) {
                        track.author = tags.artist;
                        this.elements.textAuthor.textContent = tags.artist;
                    }
                    // Update description if either changed
                    if (tags.title || tags.artist) {
                        this.updateDesc(this.elements.textAuthor.textContent, this.elements.textTitle.textContent);
                    }
                    if (tags.picture) {
                        const { data, format } = tags.picture;
                        try {
                            // Blob URL directly from bytes: no base64 string copy.
                            const bytes = data instanceof Uint8Array ? data : Uint8Array.from(data);
                            if (track._exportCoverUrl) { try { URL.revokeObjectURL(track._exportCoverUrl); } catch { } }
                            const url = URL.createObjectURL(new Blob([bytes], { type: format || 'image/jpeg' }));
                            const img = new Image();
                            img.crossOrigin = 'Anonymous';
                            img.onload = () => {
                                this.albumCoverImg = img;
                                track._exportCoverUrl = url;
                                resolve();
                            };
                            img.onerror = () => {
                                try { URL.revokeObjectURL(url); } catch { }
                                console.warn('Failed to load album cover image');
                                this.albumCoverImg = null;
                                resolve();
                            };
                            img.src = url;
                        } catch {
                            console.warn('Failed to load album cover image');
                            this.albumCoverImg = null;
                            resolve();
                        }
                    } else {
                        resolve();
                    }
                },
                onError: (err) => {
                    console.log('Error reading tags:', err);
                    resolve();
                }
            });
        });
    }

    async prepareTrackForExport(track) {
        // Cleanup previous track if any
        if (this.currentExportTrack && this.currentExportTrack !== track) {
            this.cleanupTrack(this.currentExportTrack);
        }
        this.currentExportTrack = track;
        this.albumCoverImg = null; // reset for this track

        // Local file only
        this.isLocalFile = true;
        this.isVideo = track.isVideo;
        // Ensure source blob URL
        if (!track.source && track.file) {
            track.source = URL.createObjectURL(track.file);
        }
        const media = track.isVideo ? this.localVideo : this.localAudio;
        // Pause and clear any previous source
        media.pause();
        media.src = track.source;
        // Wait for metadata
        await new Promise((resolve, reject) => {
            const onLoaded = () => resolve();
            const onError = (e) => reject(e);
            media.addEventListener('loadedmetadata', onLoaded, { once: true });
            media.addEventListener('error', onError, { once: true });
        });
        track.duration = media.duration;
        // Set default author if not set
        if (!track.author) {
            track.author = "Local File";
        }
        // Update UI initially with file name and default author
        this.elements.textTitle.textContent = track.title;
        this.elements.textAuthor.textContent = track.author;
        this.updateDesc(this.elements.textAuthor.textContent, this.elements.textTitle.textContent);
        // Load tags to possibly override title/author and get cover
        await this.loadAlbumCoverFromFile(track.file, track);
    }

    async captureTrackAudio(track) {
        if (track?.file && track.file.size > 128 * 1024 * 1024) {
            throw new Error('This file is too large for the in-browser FFmpeg export (over 128 MB). Use the Real-time export, which streams the file.');
        }
        const sampleRate = 48000;
        let audioBuffer;
        // Fetch the audio file as array buffer
        const response = await fetch(track.source);
        const arrayBuffer = await response.arrayBuffer();
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate });
        try {
            audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
        } catch (e) {
            throw new Error('Failed to decode audio: ' + e);
        } finally {
            audioCtx.close();
        }
        // Ensure exact sample count matches track.duration * sampleRate
        const expectedSamples = Math.floor(track.duration * sampleRate);
        if (audioBuffer.length !== expectedSamples) {
            const audioCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate });
            const newBuffer = audioCtx.createBuffer(2, expectedSamples, sampleRate);
            for (let ch = 0; ch < 2; ch++) {
                const originalData = audioBuffer.getChannelData(ch);
                if (originalData.length >= expectedSamples) {
                    newBuffer.copyToChannel(originalData.subarray(0, expectedSamples), ch);
                } else {
                    newBuffer.copyToChannel(originalData, ch, 0);
                }
            }
            audioBuffer = newBuffer;
            audioCtx.close();
        }
        return this.encodeWAV(audioBuffer);
    }

    encodeWAV(audioBuffer) {
        const numChannels = audioBuffer.numberOfChannels;
        const sampleRate = audioBuffer.sampleRate;
        const length = audioBuffer.length;
        const bitsPerSample = 16;
        const blockAlign = numChannels * bitsPerSample / 8;
        const byteRate = sampleRate * blockAlign;
        const dataSize = length * blockAlign;
        const buffer = new ArrayBuffer(44 + dataSize);
        const view = new DataView(buffer);

        // RIFF chunk descriptor
        this.writeString(view, 0, 'RIFF');
        view.setUint32(4, 36 + dataSize, true);
        this.writeString(view, 8, 'WAVE');
        // fmt sub-chunk
        this.writeString(view, 12, 'fmt ');
        view.setUint32(16, 16, true);
        view.setUint16(20, 1, true); // PCM format
        view.setUint16(22, numChannels, true);
        view.setUint32(24, sampleRate, true);
        view.setUint32(28, byteRate, true);
        view.setUint16(32, blockAlign, true);
        view.setUint16(34, bitsPerSample, true);
        // data sub-chunk
        this.writeString(view, 36, 'data');
        view.setUint32(40, dataSize, true);

        // Write audio data via a single Int16Array pass (byteOffset 44 is even,
        // so a typed-array view is valid and much faster than DataView writes)
        const channels = [];
        for (let i = 0; i < numChannels; i++) {
            channels.push(audioBuffer.getChannelData(i));
        }
        const samples = new Int16Array(buffer, 44, length * numChannels);
        const toInt16 = s => {
            const clamped = s < -1 ? -1 : s > 1 ? 1 : s;
            return clamped < 0 ? clamped * 0x8000 : clamped * 0x7FFF;
        };
        if (numChannels === 2) {
            const left = channels[0];
            const right = channels[1];
            for (let i = 0, o = 0; i < length; i++, o += 2) {
                samples[o] = toInt16(left[i]);
                samples[o + 1] = toInt16(right[i]);
            }
        } else if (numChannels === 1) {
            const mono = channels[0];
            for (let i = 0; i < length; i++) {
                samples[i] = toInt16(mono[i]);
            }
        } else {
            for (let i = 0; i < length; i++) {
                for (let ch = 0; ch < numChannels; ch++) {
                    samples[i * numChannels + ch] = toInt16(channels[ch][i]);
                }
            }
        }
        return new Uint8Array(buffer);
    }

    writeString(view, offset, string) {
        for (let i = 0; i < string.length; i++) {
            view.setUint8(offset + i, string.charCodeAt(i));
        }
    }

    cleanupTrack(track) {
        if (track?._exportCoverUrl) { try { URL.revokeObjectURL(track._exportCoverUrl); } catch { } track._exportCoverUrl = null; }
        if (track && track.isLocal && track.source) {
            // Never revoke a URL the media elements are still using, and never
            // blank their src underneath a pending play() — that aborts the
            // play with NotSupportedError ("The element has no supported
            // sources") and leaves them sourceless. Just pause.
            if (this.localVideo.src === track.source || this.localAudio.src === track.source) {
                this.localAudio.pause();
                this.localVideo.pause();
                return;
            }
            if (track.source.startsWith('blob:')) URL.revokeObjectURL(track.source);
            this._releaseTranscode(track);
            track.source = '';
        }
    }

    // ─────────────────────────────────────────────────
    // QUEUE PANEL
    // ─────────────────────────────────────────────────

    toggleQueuePanel(forceState) {
        const panel = this.elements.queuePanel;
        const btn = this.elements.queueToggleBtn;
        if (!panel) return;
        const open = forceState !== undefined ? forceState : !panel.classList.contains('open');
        panel.classList.toggle('open', open);
        if (btn) btn.classList.toggle('active', open);
        if (open) {
            this._queueScrollToActive = true;
            this.renderQueue();
        }
    }

    /** Render (or re-render) the entire queue list. */
    renderQueue() {
        const list = this.elements.queueList;
        const countEl = this.elements.queueCount;
        const emptyEl = this.elements.queueEmpty;
        if (!list) return;
        this._renderMobileLibrary();
        this._renderMobileQueue();
        this._renderMobileBookmarks();

        const queue = this.playlistManager.queue;
        const currentIdx = this.playlistManager.currentTrackIndex;
        const currentTrack = queue[currentIdx] || null;

        list.innerHTML = '';

        // Now-playing card
        const nowTitle = document.getElementById('queueNowTitle');
        const nowArtist = document.getElementById('queueNowArtist');
        const nowDuration = document.getElementById('queueNowDuration');
        if (nowTitle) nowTitle.textContent = currentTrack?.title || 'No Song Playing';
        if (nowArtist) nowArtist.textContent = currentTrack ? (currentTrack.artist || currentTrack.author || '') : '';
        if (nowDuration) {
            const secs = currentTrack
                ? (this.isVideo ? this.localVideo.duration : this.localAudio.duration)
                : NaN;
            nowDuration.textContent = secs && !isNaN(secs) ? this.formatTime(secs) : '';
        }

        // Coming-up heading: remaining count + total of known durations,
        // e.g. "4 tracks · 16:42" (current track shown in the card above).
        const upcoming = queue.filter((_, i) => i > currentIdx);
        const knownDurations = upcoming.map(t => Number(t.duration)).filter(d => Number.isFinite(d) && d > 0);
        const knownTotal = knownDurations.reduce((a, b) => a + b, 0);
        if (countEl) {
            countEl.textContent = upcoming.length
                ? `${upcoming.length} track${upcoming.length !== 1 ? 's' : ''}${knownTotal > 0 ? ` · ${this.formatTime(knownTotal)}` : ''}`
                : `${queue.length} track${queue.length !== 1 ? 's' : ''}`;
        }

        if (queue.length === 0) {
            if (emptyEl) emptyEl.style.display = 'flex';
            return;
        }
        if (emptyEl) emptyEl.style.display = 'none';

        queue.forEach((track, idx) => {
            const item = document.createElement('div');
            item.className = 'queue-item' + (idx === currentIdx ? ' active' : '') + (idx === currentIdx + 1 ? ' is-up-next' : '');
            item.dataset.index = idx;

            const subtitle = track.artist || track.author
                ? `${track.artist || track.author}`
                : (track.isVideo ? 'Video' : 'Audio');

            // ponytail: duration shown if known (current track via the media
            // element, others via a previously-prepared track.duration), else '—'
            let duration = '—';
            if (idx === currentIdx) {
                const secs = this.isVideo ? this.localVideo.duration : this.localAudio.duration;
                if (secs && !isNaN(secs)) duration = this.formatTime(secs);
            } else if (Number.isFinite(track.duration) && track.duration > 0) {
                duration = this.formatTime(track.duration);
            }

            item.innerHTML = `
                <div class="queue-drag-handle" title="Drag to reorder" aria-label="Reorder ${this._escHtml(track.title || 'track')}">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                        <circle cx="9" cy="6" r="1.5" fill="currentColor"/>
                        <circle cx="15" cy="6" r="1.5" fill="currentColor"/>
                        <circle cx="9" cy="12" r="1.5" fill="currentColor"/>
                        <circle cx="15" cy="12" r="1.5" fill="currentColor"/>
                        <circle cx="9" cy="18" r="1.5" fill="currentColor"/>
                        <circle cx="15" cy="18" r="1.5" fill="currentColor"/>
                    </svg>
                </div>
                <span class="queue-item-num">${String(idx + 1).padStart(2, '0')}</span>
                ${idx === currentIdx ? '<div class="queue-playing-dot"></div>' : ''}
                <div class="queue-item-info">
                    <div class="queue-item-title" title="${this._escHtml(track.title || 'Unknown')}">${this._escHtml(track.title || 'Unknown')}</div>
                    <div class="queue-item-subtitle">${subtitle}</div>
                </div>
                <span class="queue-item-duration">${duration}</span>
                ${idx === currentIdx + 1 ? '<span class="queue-up-next-badge">Up next</span>' : ''}
                <span class="queue-item-actions">
                    <button class="queue-action-btn" type="button" data-action="play-next" title="Play next" aria-label="Play next">⤓</button>
                    <button class="queue-action-btn" type="button" data-action="top" title="Move to top" aria-label="Move to top">⇤</button>
                    <button class="queue-action-btn" type="button" data-action="end" title="Move to end" aria-label="Move to end">⇥</button>
                </span>
                <button class="queue-remove-btn" title="Remove from queue" aria-label="Remove">✕</button>
            `;

            // Click to play (but not when the click started a drag or hit an action)
            item.addEventListener('click', (e) => {
                if (e.target.closest('.queue-remove-btn') || e.target.closest('.queue-drag-handle') || e.target.closest('.queue-action-btn')) return;
                if (this._queueDragMoved) return;
                this.playlistManager.currentTrackIndex = idx;
                this.playTrack(this.playlistManager.getCurrentTrack());
            });

            // Remove button
            item.querySelector('.queue-remove-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                this.removeFromQueue(idx);
            });

            // Play next / move to top / move to end
            item.querySelectorAll('.queue-action-btn').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    this.moveQueueTrack(idx, btn.dataset.action);
                });
            });

            // Drag-and-drop reorder (grip handle starts the drag)
            this._wireQueueItemDrag(item, idx);

            list.appendChild(item);
        });

        // Keep the playing track visible: jump straight to it when rendering
        // from an explicit open/track-change, but mere re-renders (remove,
        // reorder) shouldn't yank the scroll position away from the user.
        if (this._queueScrollToActive) {
            const activeItem = list.querySelector('.queue-item.active') || list.children[currentIdx];
            activeItem?.scrollIntoView({ block: 'center' });
            this._queueScrollToActive = false;
        }
    }

    /** Drag-and-drop wiring for a single queue item. Dragging starts from the
     *  grip handle (so clicks elsewhere still play the track); the whole row
     *  is the drop target. On drop, the row is moved in the DOM immediately
     *  and the playlist order is updated to match. */
    _wireQueueItemDrag(item, idx) {
        const handle = item.querySelector('.queue-drag-handle');
        handle?.addEventListener('mousedown', () => { item.draggable = true; });
        item.addEventListener('dragstart', (e) => {
            this._dragSrcIndex = idx;
            this._queueDragMoved = false;
            item.classList.add('dragging');
            if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = 'move';
                try { e.dataTransfer.setData('text/plain', String(idx)); } catch { /* ignore */ }
            }
        });

        item.addEventListener('dragend', () => {
            item.draggable = false;
            item.classList.remove('dragging');
            document.querySelectorAll('.queue-item').forEach(i => i.classList.remove('drag-over'));
            // A click event fires right after dragend on the origin row;
            // suppress the accidental "play" from it.
            setTimeout(() => { this._queueDragMoved = false; }, 0);
        });

        item.addEventListener('dragover', (e) => {
            e.preventDefault();
            if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
            this._queueDragMoved = true;
            document.querySelectorAll('.queue-item').forEach(i => i.classList.remove('drag-over'));
            item.classList.add('drag-over');
        });

        item.addEventListener('drop', (e) => {
            e.preventDefault();
            const from = this._dragSrcIndex;
            const to = idx;
            if (from === null || from === undefined || from === to) return;

            // Move the row in the DOM immediately for instant feedback.
            const list = this.elements.queueList;
            const srcEl = list?.children[from];
            if (srcEl && list) {
                if (from < to) list.insertBefore(srcEl, item.nextSibling);
                else list.insertBefore(srcEl, item);
            }

            // Reorder in the playlist
            const pl = this.playlistManager.playlist;
            const [moved] = pl.splice(from, 1);
            pl.splice(to, 0, moved);

            // Fix currentTrackIndex after reorder
            const ci = this.playlistManager.currentTrackIndex;
            if (ci === from) {
                this.playlistManager.currentTrackIndex = to;
            } else if (from < ci && to >= ci) {
                this.playlistManager.currentTrackIndex--;
            } else if (from > ci && to <= ci) {
                this.playlistManager.currentTrackIndex++;
            }

            this._dragSrcIndex = null;
            this.renderQueue();
        });
    }

    /** Queue actions: play-next / move-to-top / move-to-end for a row. */
    moveQueueTrack(index, action) {
        const pm = this.playlistManager;
        let changed = false;
        if (action === 'play-next') changed = pm.playNextAt(index);
        else if (action === 'top') changed = pm.moveToTop(index);
        else if (action === 'end') changed = pm.moveToEnd(index);
        if (changed) {
            this.renderQueue();
            const track = pm.playlist[pm.currentTrackIndex + (action === 'play-next' ? 1 : 0)];
            this.showNotification(`"${track?.title || 'Track'}": ${action === 'play-next' ? 'will play next' : action === 'top' ? 'moved to top' : 'moved to end'}`, 'success');
        }
    }

    /**
     * Song information panel (now-playing title click). Shows only metadata
     * actually present in the file plus duration/artwork known to the player.
     * Opening/closing never touches playback.
     */
    showSongInfo() {
        const modal = document.getElementById('songInfoModal');
        const track = this.playlistManager?.getCurrentTrack?.();
        if (!modal || !track) {
            this.showNotification('Nothing is playing yet — load a track first.', 'error');
            return;
        }
        const info = track.songInfo || {};
        const media = this.isVideo ? this.localVideo : this.localAudio;
        const rows = [
            ['Title', info.title || track.title || this.elements.textTitle?.textContent || ''],
            ['Artist', info.artist || track.artist || track.author || this.elements.textAuthor?.textContent || ''],
            ['Album', info.album || track.album || ''],
            ['Album artist', info.albumArtist || track.albumArtist || ''],
            ['Composer', info.composer || track.composer || ''],
            ['Genre', info.genre || track.genre || ''],
            ['Year', info.year || track.year || ''],
            ['Track', info.trackNumber || (track.trackNumber != null ? String(track.trackNumber) : '')],
            ['Duration', Number.isFinite(media?.duration) && media.duration > 0 ? this.formatTime(media.duration) : (Number.isFinite(track.duration) && track.duration > 0 ? this.formatTime(track.duration) : '')],
            ['Copyright', info.copyright || ''],
            ['Encoder', info.encoder || ''],
            ['Format', track.file ? (track.file.name.split('.').pop() || '').toUpperCase() : (track.isVideo ? 'Video' : '')],
        ].filter(([, v]) => v != null && String(v).trim() !== '');

        const list = document.getElementById('songInfoRows');
        list.innerHTML = rows.map(([k, v]) =>
            `<div class="song-info-row"><dt>${this._escHtml(k)}</dt><dd>${this._escHtml(String(v))}</dd></div>`
        ).join('') || '<p class="song-info-empty">No embedded metadata found in this file.</p>';

        const art = document.getElementById('songInfoArt');
        const artUrl = track.artworkThumbUrl || track.artworkUrl || '';
        art.src = artUrl;
        art.style.display = artUrl ? '' : 'none';

        modal.hidden = false;
        document.getElementById('songInfoCloseBtn')?.focus();
    }

    closeSongInfo() {
        const modal = document.getElementById('songInfoModal');
        if (modal) modal.hidden = true;
    }

    /** Remove a track at the given queue index. */
    removeFromQueue(index) {
        const removedTrack = this.playlistManager.queue[index];
        const result = this.playlistManager.removeAt(index);
        if (result) this._releaseTranscode(removedTrack);
        if (!result) return;

        if (this.playlistManager.queue.length === 0) {
            // Queue empty — stop playback
            this.localAudio.pause();
            this.localVideo.pause();
            this.isPlaying = false;
            this.stopRotation();
            this.moveToneArmOffRecord();
            this.updatePlayButtonIcon(false);
            this.renderQueue();
            this.resetLyricsNoSong();
            return;
        }

        if (result.wasPlaying) {
            const next = this.playlistManager.getCurrentTrack();
            if (next) {
                this.playTrack(next);
            }
        } else {
            this.renderQueue();
        }
    }

    // ─────────────────────────────────────────────────
    // FFMPEG PROCESSING MODAL
    // ─────────────────────────────────────────────────

    showFfmpegModal() {
        if (!this.currentFile) {
            this.showNotification('Load a local audio file first.', 'error');
            return;
        }
        if (this.elements.ffmpegModal) {
            this.elements.ffmpegModal.style.display = 'flex';
        }
        // Reset progress area
        this._ffmpegHideProgress();
    }

    _ffmpegShowProgress(msg = 'Processing...') {
        const area = this.elements.ffmpegProgressArea;
        if (area) area.style.display = 'block';
        this._ffmpegSetStatus(msg);
        this._ffmpegSetProgress(0);
    }

    _ffmpegSetCancelable(on) {
        const btn = document.getElementById('ffmpegCancelBtn');
        if (btn) btn.style.display = on ? 'inline-flex' : 'none';
    }

    _ffmpegHideProgress() {
        const area = this.elements.ffmpegProgressArea;
        if (area) area.style.display = 'none';
        this._ffmpegAbort = null;
        this._ffmpegSetCancelable(false);
    }

    _ffmpegSetStatus(msg) {
        if (this.elements.ffmpegStatus) this.elements.ffmpegStatus.textContent = msg;
    }

    _ffmpegSetProgress(pct) {
        if (this.elements.ffmpegProgressBar) this.elements.ffmpegProgressBar.style.width = `${pct}%`;
    }

    /** Resolve FFmpeg WASM asset URLs relative to the app's base path (works at any hosting depth). */
    _ffmpegCoreURLs() {
        return {
            coreURL: new URL('wasm/ffmpeg-core.js', document.baseURI).href,
            wasmURL: new URL('wasm/ffmpeg-core.wasm', document.baseURI).href,
        };
    }

    /** Ensure ffmpeg.load() has been called. Shows progress while loading. */
    async _ffmpegEnsureLoaded() {
        if (this.ffmpegLoaded) return;
        if (!this.ffmpeg) {
            const ffmpegLib = (typeof FFmpegWASM !== 'undefined') ? FFmpegWASM : (window.FFmpegWASM || null);
            if (!ffmpegLib || !ffmpegLib.FFmpeg) throw new Error('FFmpegWASM not available');
            this.ffmpeg = new ffmpegLib.FFmpeg();
        }

        this._ffmpegSetStatus('Loading FFmpeg core...');
        this._ffmpegSetProgress(5);

        // Progress from CDN download
        this.ffmpeg.on('progress', ({ progress }) => {
            this._ffmpegSetProgress(Math.round(progress * 100));
        });

        await this.ffmpeg.load(this._ffmpegCoreURLs());

        this.ffmpegLoaded = true;
        this._ffmpegSetProgress(100);
        this._ffmpegSetStatus('FFmpeg ready.');
    }

    /** Trigger a browser download of a Uint8Array. */
    _ffmpegDownload(data, filename) {
        const blob = new Blob([data.buffer]);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        a.click();
        URL.revokeObjectURL(url);
    }

    _ffmpegRelease() {
        if (this.ffmpeg) {
            try { this.ffmpeg.terminate(); } catch (_) { /* already closed */ }
        }
        this.ffmpeg = null;
        this.ffmpegLoaded = false;
    }

    async _getExportCoverBytes() {
        const source = this.albumCoverImg?.src;
        if (source && (source.startsWith('blob:') || source.startsWith('data:'))) {
            try {
                const response = await fetch(source);
                return new Uint8Array(await response.arrayBuffer());
            } catch { /* fall back to the default cover */ }
        }
        const response = await fetch(new URL('images/xmasvinyl.png', document.baseURI));
        return new Uint8Array(await response.arrayBuffer());
    }

    /** Extract metadata (duration, bitrate, codec) from current file. */
    async ffmpegGetMetadata() {
        const file = this.currentFile;
        if (!file) { this.showNotification('No local file loaded.', 'error'); return; }

        const grid = this.elements.ffmpegMetaGrid;
        if (this._isLargeFile(file)) return this._ffmpegServerAnalyze(file, grid);
        if (grid) grid.innerHTML = '<div class="ffmpeg-meta-loading">Analyzing...</div>';

        this._ffmpegShowProgress('Analyzing file...');

        try {
            await this._ffmpegEnsureLoaded();

            const inputName = 'meta_input' + file.name.replace(/[^a-z0-9.]/gi, '_');
            const { fetchFile } = FFmpegUtil;

            this._ffmpegSetStatus('Reading file...');
            this._ffmpegSetProgress(20);
            await this.ffmpeg.writeFile(inputName, await fetchFile(file));

            // Collect log output
            let log = '';
            const logHandler = ({ message }) => { log += message + '\n'; };
            this.ffmpeg.on('log', logHandler);

            this._ffmpegSetStatus('Running analysis...');
            this._ffmpegSetProgress(50);
            try { await this.ffmpeg.exec(['-i', inputName]); } catch (_) { /* ffmpeg exits 1 on info-only runs */ }

            this.ffmpeg.off('log', logHandler);
            await this.ffmpeg.deleteFile(inputName).catch(() => { });
            this._ffmpegRelease();

            // Parse log
            const durationMatch = /Duration:\s*([\d:\.]+)/.exec(log);
            const bitrateMatch = /bitrate:\s*(\d+\s*kb\/s)/.exec(log);
            const audioMatch = /Audio:\s*([^\s,]+).*?(\d+ Hz).*?(\d+ kb\/s)?/.exec(log);
            const videoMatch = /Video:\s*([^\s,]+)/.exec(log);

            const meta = {
                Duration: durationMatch ? durationMatch[1] : '—',
                Bitrate: bitrateMatch ? bitrateMatch[1] : '—',
                'Audio Codec': audioMatch ? audioMatch[1] : '—',
                'Sample Rate': audioMatch ? audioMatch[2] : '—',
                'Video Codec': videoMatch ? videoMatch[1] : 'None',
                'File Size': (file.size / (1024 * 1024)).toFixed(2) + ' MB',
            };

            if (grid) {
                grid.innerHTML = Object.entries(meta).map(([k, v]) => `
                    <div class="ffmpeg-meta-item">
                        <div class="ffmpeg-meta-label">${k}</div>
                        <div class="ffmpeg-meta-value">${v}</div>
                    </div>`).join('');
            }

            this._ffmpegSetProgress(100);
            this._ffmpegSetStatus('Analysis complete.');
        } catch (err) {
            console.error('FFmpeg metadata error:', err);
            this._ffmpegRelease();
            if (grid) grid.innerHTML = `<div class="ffmpeg-meta-loading" style="color:hsl(0,70%,65%)">${err.message}</div>`;
            this._ffmpegSetStatus('Error: ' + err.message);
        }
    }

    /** Convert current local file to a selected format and trigger download. */
    async ffmpegConvertToFormat() {
        const file = this.currentFile;
        if (!file) { this.showNotification('No local file loaded.', 'error'); return; }
        if (this._isLargeFile(file)) {
            return this._ffmpegServerConvert(file, this.elements.ffmpegOutputFormat?.value || 'mp3');
        }

        this._ffmpegShowProgress('Preparing conversion...');

        try {
            await this._ffmpegEnsureLoaded();
            const { fetchFile } = FFmpegUtil;

            const inputName = 'conv_in' + file.name.replace(/[^a-z0-9.]/gi, '_');
            const format = this.elements.ffmpegOutputFormat?.value || 'mp3';
            const outputName = file.name.replace(/\.[^.]+$/, '') + `_converted.${format}`;

            this._ffmpegSetStatus('Writing file to memory...');
            this._ffmpegSetProgress(15);
            await this.ffmpeg.writeFile(inputName, await fetchFile(file));

            this._ffmpegSetStatus('Converting to MP3...');
            this.ffmpeg.on('progress', ({ progress }) => {
                this._ffmpegSetProgress(15 + Math.round(progress * 75));
            });

            // Carry the source metadata and write ID3v2 chapter markers when
            // chapters were extracted from an audiobook/container.
            const args = ['-i', inputName];
            let metadataName = null;
            if (Array.isArray(this.chapters) && this.chapters.length) {
                metadataName = 'chapters.ffmeta';
                const media = this.isVideo ? this.localVideo : this.localAudio;
                const sourceDuration = Number(this.elements.duration?.dataset.seconds || media?.duration || 0);
                const esc = (value) => String(value || '').replace(/\\/g, '\\\\').replace(/([#=;])/g, '\\$1').replace(/\r?\n/g, ' ');
                const lines = [';FFMETADATA1'];
                this.chapters.forEach((chapter, index) => {
                    const start = Math.max(0, Math.round(Number(chapter.startSeconds || 0) * 1000));
                    const next = this.chapters[index + 1];
                    const end = next
                        ? Math.max(start + 1, Math.round(Number(next.startSeconds || 0) * 1000))
                        : (sourceDuration > 0 ? Math.max(start + 1, Math.round(sourceDuration * 1000)) : start + 1);
                    lines.push('[CHAPTER]', 'TIMEBASE=1/1000', `START=${start}`);
                    lines.push(`END=${end}`);
                    lines.push(`title=${esc(chapter.title || `Chapter ${index + 1}`)}`);
                });
                await this.ffmpeg.writeFile(metadataName, new TextEncoder().encode(lines.join('\n')));
                args.push('-i', metadataName, '-map', '0:a:0', '-map_metadata', '1', '-map_chapters', '1');
            } else {
                args.push('-map_metadata', '0');
            }
            const coverName = 'export_cover.png';
            const supportsEmbeddedCover = ['mp3', 'm4a', 'm4b', 'flac'].includes(format);
            const metadataInputIndex = metadataName ? 1 : null;
            args.push('-map', '0:a:0');
            if (supportsEmbeddedCover) {
                await this.ffmpeg.writeFile(coverName, await this._getExportCoverBytes());
                const coverInputIndex = metadataName ? 2 : 1;
                args.push('-i', coverName, '-map', `${coverInputIndex}:v:0`);
            }
            if (metadataInputIndex !== null) args.push('-map_metadata', String(metadataInputIndex));
            const codecArgs = {
                mp3: ['-c:a', 'libmp3lame', '-b:a', '192k', '-id3v2_version', '3'],
                m4a: ['-c:a', 'aac', '-b:a', '192k'],
                m4b: ['-c:a', 'aac', '-b:a', '128k'],
                flac: ['-c:a', 'flac'],
                wav: ['-c:a', 'pcm_s16le'],
                ogg: ['-c:a', 'libopus', '-b:a', '128k']
            }[format] || ['-c:a', 'libmp3lame', '-b:a', '192k'];
            const coverArgs = supportsEmbeddedCover ? ['-c:v', 'png', '-disposition:v:0', 'attached_pic'] : [];
            args.push(...codecArgs, ...coverArgs, outputName);
            await this.ffmpeg.exec(args);

            this._ffmpegSetStatus('Reading output...');
            this._ffmpegSetProgress(92);
            const data = await this.ffmpeg.readFile(outputName);
            await Promise.all([
                this.ffmpeg.deleteFile(inputName).catch(() => { }),
                this.ffmpeg.deleteFile(outputName).catch(() => { }),
                metadataName ? this.ffmpeg.deleteFile(metadataName).catch(() => { }) : Promise.resolve(),
                this.ffmpeg.deleteFile(coverName).catch(() => { }),
            ]);

            this._ffmpegSetProgress(100);
            this._ffmpegSetStatus('Done! Downloading...');
            this._ffmpegDownload(data, outputName);
            this._ffmpegRelease();
        } catch (err) {
            console.error('FFmpeg convert error:', err);
            this._ffmpegRelease();
            this._ffmpegSetStatus('Error: ' + err.message);
            this.showNotification('Conversion failed: ' + err.message, 'error');
        }
    }

    /** Trim current local file by start/end seconds and download. */
    async ffmpegTrim(startSec, endSec) {
        const file = this.currentFile;
        if (!file) { this.showNotification('No local file loaded.', 'error'); return; }
        if (endSec <= startSec) { this.showNotification('End time must be after start time.', 'error'); return; }
        if (this._isLargeFile(file)) {
            return this._ffmpegServerTrim(file, startSec, endSec);
        }

        this._ffmpegShowProgress('Preparing trim...');

        try {
            await this._ffmpegEnsureLoaded();
            const { fetchFile } = FFmpegUtil;

            const ext = (file.name.match(/\.[^.]+$/) || ['.mp3'])[0];
            const inputName = 'trim_in' + file.name.replace(/[^a-z0-9.]/gi, '_');
            const outputName = file.name.replace(/\.[^.]+$/, '') + `_trim_${startSec}-${endSec}${ext}`;

            this._ffmpegSetStatus('Writing file to memory...');
            this._ffmpegSetProgress(15);
            await this.ffmpeg.writeFile(inputName, await fetchFile(file));

            this._ffmpegSetStatus(`Trimming ${this.formatTime(startSec)} → ${this.formatTime(endSec)}...`);
            this.ffmpeg.on('progress', ({ progress }) => {
                this._ffmpegSetProgress(15 + Math.round(progress * 75));
            });

            await this.ffmpeg.exec([
                '-ss', String(startSec),
                '-to', String(endSec),
                '-i', inputName,
                '-c', 'copy',
                outputName
            ]);

            this._ffmpegSetProgress(92);
            this._ffmpegSetStatus('Reading output...');
            const data = await this.ffmpeg.readFile(outputName);
            await Promise.all([
                this.ffmpeg.deleteFile(inputName).catch(() => { }),
                this.ffmpeg.deleteFile(outputName).catch(() => { }),
            ]);

            this._ffmpegSetProgress(100);
            this._ffmpegSetStatus('Done! Downloading...');
            this._ffmpegDownload(data, outputName);
            this._ffmpegRelease();
        } catch (err) {
            console.error('FFmpeg trim error:', err);
            this._ffmpegRelease();
            this._ffmpegSetStatus('Error: ' + err.message);
            this.showNotification('Trim failed: ' + err.message, 'error');
        }
    }

    // ─────────────────────────────────────────────────
    // TIMESTAMP / CHAPTER INPUT
    // ─────────────────────────────────────────────────

    /**
     * Parse pasted timestamp text into chapters and apply to current track.
     * Accepts lines like:
     *   0:00 - Song Title - Artist Name
     *   4:28 - Song Title - Artist Name & Artist Name
     * Also supports:
     *   0:00 Song Title - Artist Name
     *   0:00 Song Title
     *   [0:00] Song Title - Artist Name
     */
    // ---- FFmpeg tools on large files (server-side, streamed, no whole-file RAM) ----

    _ffmpegRenderMetaGrid(log, file) {
        const grid = this.elements.ffmpegMetaGrid;
        if (!grid) return;
        const durationMatch = /Duration:\s*([\d:.]+)/.exec(log);
        const bitrateMatch = /bitrate:\s*(\d+\s*kb\/s)/.exec(log);
        const audioMatch = /Audio:\s*([^\s,]+).*?(\d+ Hz).*?(\d+ kb\/s)?/.exec(log);
        const videoMatch = /Video:\s*([^\s,]+)/.exec(log);
        const meta = {
            Duration: durationMatch ? durationMatch[1] : '—',
            Bitrate: bitrateMatch ? bitrateMatch[1] : '—',
            'Audio Codec': audioMatch ? audioMatch[1] : '—',
            'Sample Rate': audioMatch ? audioMatch[2] : '—',
            'Video Codec': videoMatch ? videoMatch[1] : 'None',
            'File Size': this._formatBytes(file.size) || `${(file.size / (1024 * 1024)).toFixed(2)} MB`,
        };
        grid.innerHTML = Object.entries(meta).map(([k, v]) => `
                    <div class="ffmpeg-meta-item">
                        <div class="ffmpeg-meta-label">${k}</div>
                        <div class="ffmpeg-meta-value">${v}</div>
                    </div>`).join('');
    }

    async _ffmpegServerAnalyze(file, grid) {
        if (grid) grid.innerHTML = '<div class="ffmpeg-meta-loading">Analyzing...</div>';
        this._ffmpegShowProgress(`Reading metadata: ${file.name} (${this._formatBytes(file.size)})`);
        const controller = new AbortController();
        this._ffmpegAbort = controller;
        this._ffmpegSetCancelable(true);
        try {
            const info = await this._serverFFmpegInfo();
            if (!info) {
                throw new Error('This file is large (over 64 MB), so it is analyzed with local FFmpeg on the server instead of the in-browser WASM core. Start the app with "npm start" and install FFmpeg.');
            }
            const freeText = info.tempFreeBytes ? ` · temporary folder free: ${this._formatBytes(info.tempFreeBytes)}` : '';
            const notice = this._localTransferNotice('reading metadata');
            this._ffmpegSetStatus((notice
                ? 'Local Wi-Fi transfer: sending the file to the PC for metadata analysis…'
                : 'Sending the file to the local server for metadata analysis…') + freeText);
            const jobId = this._newJobId();
            const res = await fetch(`/api/tools?mode=analyze&job=${jobId}&name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file, signal: controller.signal });
            if (!res.ok) throw new Error((await res.text().catch(() => '')).slice(0, 300) || `Analyze failed (${res.status})`);
            const data = await res.json();
            if (!data?.ok) throw new Error('Analyze failed');
            this._ffmpegRenderMetaGrid(data.log || '', file);
            this._ffmpegSetProgress(100);
            this._ffmpegSetStatus('Analysis complete.');
            if (notice) this.showNotification(notice, 'success');
        } catch (err) {
            if (err?.name === 'AbortError') {
                if (grid) grid.innerHTML = '<div class="ffmpeg-meta-loading">Analysis cancelled</div>';
                this._ffmpegSetStatus('Cancelled.');
            } else {
                console.error('FFmpeg server analyze error:', err);
                if (grid) grid.innerHTML = `<div class="ffmpeg-meta-loading" style="color:hsl(0,70%,65%)">${this._escHtml(err.message)}</div>`;
                this._ffmpegSetStatus('Error: ' + err.message);
                this.showNotification('Analysis failed: ' + err.message, 'error');
            }
        } finally {
            if (this._ffmpegAbort === controller) this._ffmpegAbort = null;
            this._ffmpegSetCancelable(false);
        }
    }

    _ffmpegEstimateOutput(file, format) {
        const media = this.isVideo ? this.localVideo : this.localAudio;
        const dur = Number(this.elements.duration?.dataset.seconds || media?.duration || 0);
        const kbps = { mp3: 192, m4a: 192, m4b: 128, ogg: 128, flac: 900, wav: 1536 }[format] || 192;
        if (!Number.isFinite(dur) || dur <= 0) return null;
        return Math.round((kbps * 1000 / 8) * dur);
    }

    _ffmpegDirectDownload(url, filename) {
        const a = document.createElement('a');
        a.href = `${url}&download=1`;
        a.download = filename || '';
        document.body.appendChild(a);
        a.click();
        a.remove();
        // Temp output on the server is removed by TTL too; delete it sooner.
        const jobMatch = /[?&]job=([a-f0-9]+)/.exec(url);
        if (jobMatch) {
            setTimeout(() => {
                try { fetch(`/api/tools?job=${jobMatch[1]}`, { method: 'DELETE' }).catch(() => { }); } catch { }
            }, 10 * 60 * 1000);
        }
    }

    async _ffmpegServerConvert(file, format) {
        const fallbackName = file.name.replace(/\.[^.]+$/, '') + `_converted.${format}`;
        const estimate = this._ffmpegEstimateOutput(file, format);
        const detail = `${file.name} (${this._formatBytes(file.size)})` + (estimate ? ` · estimated output ~${this._formatBytes(estimate)}` : '');
        this._ffmpegShowProgress(`Converting ${detail}`);
        const controller = new AbortController();
        this._ffmpegAbort = controller;
        this._ffmpegSetCancelable(true);
        try {
            const info = await this._serverFFmpegInfo();
            if (!info) {
                throw new Error('This file is large (over 64 MB), so conversion uses local FFmpeg on the server instead of the in-browser WASM core. Start the app with "npm start" and install FFmpeg.');
            }
            const freeText = info.tempFreeBytes ? ` · temporary folder free: ${this._formatBytes(info.tempFreeBytes)}` : '';
            const notice = this._localTransferNotice('converting the file');
            this._ffmpegSetStatus((notice
                ? 'Local Wi-Fi transfer to the PC, temporary disk copy, then FFmpeg encoding…'
                : 'Streaming to the local server, temporary disk copy, then FFmpeg encoding…') + freeText);
            const jobId = this._newJobId();
            const res = await fetch(`/api/tools?mode=convert&job=${jobId}&name=${encodeURIComponent(file.name)}&format=${encodeURIComponent(format)}`, { method: 'POST', body: file, signal: controller.signal });
            if (!res.ok) throw new Error((await res.text().catch(() => '')).slice(0, 300) || `Conversion failed (${res.status})`);
            const data = await res.json();
            if (!data?.url) throw new Error('Conversion failed');
            this._ffmpegSetStatus('Conversion done. Starting download…');
            this._ffmpegSetProgress(100);
            this._ffmpegDirectDownload(data.url, data.name || fallbackName);
            this.showNotification(`Converted: ${data.name || fallbackName}`, 'success');
        } catch (err) {
            if (err?.name === 'AbortError') {
                this._ffmpegSetStatus('Cancelled.');
            } else {
                console.error('FFmpeg server convert error:', err);
                this._ffmpegSetStatus('Error: ' + err.message);
                this.showNotification('Conversion failed: ' + err.message, 'error');
            }
        } finally {
            if (this._ffmpegAbort === controller) this._ffmpegAbort = null;
            this._ffmpegSetCancelable(false);
        }
    }

    async _ffmpegServerTrim(file, startSec, endSec) {
        const media = this.isVideo ? this.localVideo : this.localAudio;
        const dur = Number(this.elements.duration?.dataset.seconds || media?.duration || 0);
        const estimate = Number.isFinite(dur) && dur > 0 ? Math.round(file.size * Math.min(1, (endSec - startSec) / dur)) : null;
        const detail = `${file.name} (${this._formatBytes(file.size)}) · ${this.formatTime(startSec)} → ${this.formatTime(endSec)}` + (estimate ? ` · estimated output ~${this._formatBytes(estimate)}` : '');
        this._ffmpegShowProgress(`Trimming ${detail}`);
        const controller = new AbortController();
        this._ffmpegAbort = controller;
        this._ffmpegSetCancelable(true);
        try {
            const info = await this._serverFFmpegInfo();
            if (!info) {
                throw new Error('This file is large (over 64 MB), so trimming uses local FFmpeg on the server instead of the in-browser WASM core. Start the app with "npm start" and install FFmpeg.');
            }
            const freeText = info.tempFreeBytes ? ` · temporary folder free: ${this._formatBytes(info.tempFreeBytes)}` : '';
            const notice = this._localTransferNotice('trimming the file');
            this._ffmpegSetStatus((notice
                ? 'Local Wi-Fi transfer to the PC, temporary disk copy, then FFmpeg trim…'
                : 'Streaming to the local server, temporary disk copy, then FFmpeg trim…') + freeText);
            const jobId = this._newJobId();
            const res = await fetch(`/api/tools?mode=trim&job=${jobId}&name=${encodeURIComponent(file.name)}&start=${encodeURIComponent(startSec)}&end=${encodeURIComponent(endSec)}`, { method: 'POST', body: file, signal: controller.signal });
            if (!res.ok) throw new Error((await res.text().catch(() => '')).slice(0, 300) || `Trim failed (${res.status})`);
            const data = await res.json();
            if (!data?.url) throw new Error('Trim failed');
            this._ffmpegSetStatus('Trim done. Starting download…');
            this._ffmpegSetProgress(100);
            this._ffmpegDirectDownload(data.url, data.name || `${file.name}_trim.${(file.name.match(/\.[^.]+$/) || ['.mp3'])[0]}`);
            this.showNotification(`Trimmed: ${data.name || file.name}`, 'success');
        } catch (err) {
            if (err?.name === 'AbortError') {
                this._ffmpegSetStatus('Cancelled.');
            } else {
                console.error('FFmpeg server trim error:', err);
                this._ffmpegSetStatus('Error: ' + err.message);
                this.showNotification('Trim failed: ' + err.message, 'error');
            }
        } finally {
            if (this._ffmpegAbort === controller) this._ffmpegAbort = null;
            this._ffmpegSetCancelable(false);
        }
    }

    parseTimestampInput() {
        const textarea = document.getElementById('timestampInput');
        const text = textarea ? textarea.value.trim() : '';
        const t = translations[this.currentLang];

        if (!text) {
            this.showNotification(t.chapterParseError, 'error');
            return;
        }

        const lines = text.split('\n').filter(l => l.trim());
        const chapters = [];

        // Match: optional bracket, MM:SS or HH:MM:SS, optional bracket, separator, title/artist
        const timeRegex = /^\[?(\d{1,3}):(\d{2})(?::(\d{2}))?\]?\s*[-\u2013\u2014|:]\s*(.+)$/;

        for (const line of lines) {
            const match = timeRegex.exec(line.trim());
            if (match) {
                let seconds = 0;
                if (match[3]) {
                    // HH:MM:SS
                    seconds = parseInt(match[1], 10) * 3600 + parseInt(match[2], 10) * 60 + parseInt(match[3], 10);
                } else {
                    // MM:SS
                    seconds = parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
                }
                const rawTitle = match[4].trim();
                // Split on ' - ' to get artist if present
                const parts = rawTitle.split(/\s+-\s+/);
                const title = parts.length > 1 ? `${parts[0]} - ${parts[1]}` : parts[0];

                chapters.push({
                    index: chapters.length + 1,
                    title: title,
                    startSeconds: seconds
                });
            }
        }

        if (chapters.length === 0) {
            this.showNotification(t.chapterParseError, 'error');
            return;
        }

        // Sort by start time
        chapters.sort((a, b) => a.startSeconds - b.startSeconds);
        // Re-number
        chapters.forEach((ch, i) => { ch.index = i + 1; });

        // Apply to current track
        this.chapters = chapters;
        this.currentChapterIndex = 0;
        this.updateChapterPill(this._chapterCountLabel(0));
        this.renderChapters();
        this.updateLyricsNavVisibility(this.playlistManager.getCurrentTrack());

        // Enable chapters toggle if available
        if (this.elements.showChaptersToggle) {
            this.elements.showChaptersToggle.checked = true;
            this.updateSettings();
        }

        // Close modal
        document.getElementById('timestampModal').style.display = 'none';

        this.showNotification(`${t.chapterParseSuccess} (${chapters.length} chapters)`, 'success');
        console.log('Parsed chapters:', chapters);
    }

    /**
     * Cycle to the next chapter when the chapter pill is clicked.
     * Wraps back to chapter 0 when reaching the end.
     */
    cycleChapter() {
        if (this.chapters.length < 1) return;

        // Advance to next chapter
        let nextIdx = this.currentChapterIndex + 1;
        if (nextIdx >= this.chapters.length) {
            nextIdx = 0; // Wrap around
        }

        const nextChapter = this.chapters[nextIdx];
        const media = this.isVideo ? this.localVideo : this.localAudio;
        media.currentTime = nextChapter.startSeconds;
        this.currentChapterIndex = nextIdx;
        this.updateChapterPill(this._chapterCountLabel(nextIdx));

        // desc-toggle is now combined — no badge update needed
    }

    /** HTML-escape helper to avoid XSS in queue titles. */
    _escHtml(str) {
        return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
}

