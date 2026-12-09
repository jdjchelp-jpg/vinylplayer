import { PlaylistManager } from './PlaylistManager.js';
import { translations } from './i18n.js';
import { HolidayManager } from './HolidayManager.js';

import { ExportEngine } from './ExportEngine.js';
import { VideoCreator } from './VideoCreator.js';
import { ThemeLibraryUI } from './ThemeLibraryUI.js';
import { YouTubeService } from './YouTubeService.js';


// ── Supported file extensions (lowercase, no dots) ──
const SUPPORTED_AUDIO = new Set([
    'mp3','m4a','flac','wav','wma','ogg','oga','opus','alac','aiff','aif',
    'aac','ac3','ape','wv','tta','mpc','mp2','m4b','m4p',
    'mid','midi','mod','s3m','xm','it','3ga','aa','aax','amr'
]);
const SUPPORTED_VIDEO = new Set([
    'mp4','m4v','mkv','mov','webm','avi','wmv','ts','mts','m2ts',
    'vob','mpg','mpeg','m1v','m2v','ogv','flv','f4v','swf',
    '3gp','3g2','asf','rm','rmvb','divx','xvid','amv','bik',
    'nsv','dvr-ms','wtv'
]);
const SUPPORTED_EXTENSIONS = new Set([...SUPPORTED_AUDIO, ...SUPPORTED_VIDEO]);
const LYRIC_EXTENSIONS = new Set(['lrc', 'txt', 'srt', 'vtt', 'ass', 'ssa']);

export class VinylPlayer {
    constructor() {
        console.log("VinylPlayer constructor started");
        this.playlistManager = new PlaylistManager();
        this.youtubePlayer = null;
        this.isYouTube = false;

        this.youtubeService = new YouTubeService();

        this.isPlaying = false;
        this.isDragging = false;
        this.volume = 100;
        this.previousVolume = 100;
        this.shuffleMode = false;
        this._sleepPresetIndex = 0;
        this._sleepTimer = null;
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
            urlModal: document.getElementById('urlModal'),
            urlInput: document.getElementById('urlInput'),
            loadUrlBtn: document.getElementById('loadUrlBtn'),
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
            glassModeToggle: document.getElementById('glassModeToggle'),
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

        // Restore Glass Mode from localStorage
        this.restoreGlassMode();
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
    }

    onLocalEnded() {
        if (this._sleepAtEnd) {
            this._sleepAtEnd = false;
            this._sleepAtChapterEnd = false;
            this._sleepPresetIndex = 0;
            this._syncSleepButtons();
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

        if (this.elements.progressBar) {
            this.elements.progressBar.value = (current / total) * 100;
        }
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
                    this._sleepAtChapterEnd = false;
                    this._sleepPresetIndex = 0;
                    this._syncSleepButtons();
                    this.pause();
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
        this.updateChapterPill(this.chapters[index].title || `Chapter ${index + 1}`);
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
        if (this.elements.chaptersModal?.style.display === 'flex') this.renderChapters();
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
        // URL Loading
        if (this.elements.loadUrlBtn) {
            this.elements.loadUrlBtn.addEventListener('click', () => {
                this.elements.urlModal.style.display = 'flex';
                this.elements.urlInput.value = '';
                this.elements.urlInput.focus();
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

        if (this.elements.urlCancelBtn) {
            this.elements.urlCancelBtn.addEventListener('click', () => {
                this.elements.urlModal.style.display = 'none';
            });
        }

        // File Input
        if (this.elements.fileInput) {
            this.elements.fileInput.addEventListener('change', (e) => {
                this.handleFileUpload(e.target.files);
                this.elements.menuItems.classList.remove('active');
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
            dropZone.addEventListener('drop', (e) => {
                e.preventDefault();
                dragDepth = 0;
                dropZone.classList.remove('drag-over');
                if (e.dataTransfer?.files?.length) this.handleFileUpload(e.dataTransfer.files);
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

        // Glass Mode toggle
        if (this.elements.glassModeToggle) {
            this.elements.glassModeToggle.addEventListener('change', () => {
                this.setGlassMode(this.elements.glassModeToggle.checked);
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

    async handleFileUpload(files) {
        if (!files || files.length === 0) return;

        const rejectedFiles = [];
        const newTracks = [];
        const lyricFiles = new Map();
        const existingKeys = new Set(
            this.playlistManager.queue
                .filter(t => t.file)
                .map(t => `${t.file.name}|${t.file.size}`)
        );

        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            const ext = file.name.split('.').pop().toLowerCase();

            if (LYRIC_EXTENSIONS.has(ext)) {
                const base = file.name.replace(/\.[^.]+$/, '').toLowerCase();
                lyricFiles.set(base, file);
                continue;
            }

            if (!SUPPORTED_EXTENSIONS.has(ext)) {
                rejectedFiles.push(file.name);
                continue;
            }

            // Prevent accidental duplicate imports (same name AND size)
            const key = `${file.name}|${file.size}`;
            if (existingKeys.has(key)) continue;
            existingKeys.add(key);

            const isVideo = SUPPORTED_VIDEO.has(ext) || file.type.startsWith('video/');
            const displayName = file.name.replace(/\.[^.]+$/, '');

            newTracks.push({
                title: displayName,
                isVideo: isVideo,
                isLocal: true,
                file: file
            });
        }

        // Sidecar lyrics are attached by matching the audio/video filename.
        newTracks.forEach(track => {
            const sidecar = lyricFiles.get(track.title.toLowerCase());
            const fallback = lyricFiles.size === 1 ? [...lyricFiles.values()][0] : null;
            if (sidecar || fallback) track.lyricsFile = sidecar || fallback;
        });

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
            if (this.youtubeService.isYouTubeUrl(url)) {
                await this.youtubeService.loadYouTubeUrl(url, this);
                return;
            }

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
        } else {
            this.playlistManager.addTracks([{ title: playlistId ? `YouTube playlist (${playlistId})` : `YouTube video (${videoId})`, youtubeUrl: url, youtubeVideoId: videoId, youtubePlaylistId: playlistId, isYouTube: true, isVideo: true }]);
            this.playlistManager.currentTrackIndex = this.playlistManager.playlist.length - 1;
        }
        this.renderQueue();
        this.youtubePlayer = YouTubeService.createPlayer(this.elements.youtubeMount, videoId, (state) => {
            // YouTube IFrame states: 1 playing, 2 paused, 0 ended.
            if (state === 1) this.onYouTubePlay();
            if (state === 2 || state === 0) this.onYouTubePause();
        }, (info) => {
            if (Number.isFinite(info.currentTime) && Number.isFinite(info.duration)) {
                this.elements.currentTime.textContent = this.formatTime(info.currentTime);
                this.elements.duration.textContent = this.formatTime(info.duration);
                this.elements.duration.dataset.seconds = String(info.duration);
                this.elements.progressBar.value = info.duration ? (info.currentTime / info.duration) * 100 : 0;
            }
        }, playlistId);
        this.updateYouTubeInfo(videoId, playlistId);
        this.showNotification(playlistId ? 'YouTube playlist loaded' : 'YouTube video loaded', 'success');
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

    updateYouTubeInfo(videoId, playlistId = null) {
        const title = playlistId ? `YouTube playlist (${playlistId})` : `YouTube video (${videoId})`;
        this.elements.textTitle.textContent = title;
        this.elements.textAuthor.textContent = 'YouTube';
        if (this.elements.navPlayerBtn) this.elements.navPlayerBtn.textContent = title;
        if (videoId) {
            this.elements.vinylCover.style.backgroundImage = `url('https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg')`;
            this.elements.vinylCover.classList.add('has-track-cover');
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

        // Hide video containers for audio-only local files
        if (this.isVideo) {
            this.localVideo.src = track.source;
            this.localVideo.style.display = this.elements.showLocalVideoToggle.checked ? 'block' : 'none';
            this.localVideo.classList.remove('hidden-media');
            const vt = document.getElementById('vinylTrack');
            if (vt) vt.classList.remove('hidden-media');
            this.elements.container.classList.remove('audio-mode-active');
            this.localVideo.play();
        } else {
            this.localAudio.src = track.source;
            this.localVideo.classList.add('hidden-media');
            const vt = document.getElementById('vinylTrack');
            if (vt) vt.classList.add('hidden-media');
            this.elements.container.classList.add('audio-mode-active');
            this.localAudio.play();
        }

        this.updateTrackInfo(track);
        this.loadChapters(track);
        this.showNotification(translations[this.currentLang].playingTrack, "success");

        this.renderQueue(); // refresh active highlight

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
        // FFmpeg extraction can take a long time on large files: say so up front
        // (persistent loading row in the chapters panel + a toast), not silence.
        this._chaptersLoading = !!track.file;
        this.renderChapters();
        this.updateLyricsNavVisibility(track);
        this.updateChapterPill(null);
        if (track.file) {
            // Cache extraction per file so replays / re-selecting the same
            // track don't re-run the whole FFmpeg/MP4Box parse.
            const key = `${track.file.name}|${track.file.size}|${track.file.lastModified || 0}`;
            if (!this._chapterExtractionCache) this._chapterExtractionCache = new Map();
            let promise = this._chapterExtractionCache.get(key);
            if (!promise) {
                promise = this.extractChapters(track.file);
                this._chapterExtractionCache.set(key, promise);
                this.showNotification('Finding chapters… this may take a while for large files.', 'success');
            }
            promise
                .then(chapters => {
                    // Filter out ghost single chapters (e.g. auto-generated WebM "Chapter 1")
                    if (chapters.length <= 1) {
                        console.log(`Ignoring single auto-generated chapter`);
                        this.chapters = [];
                        this.renderChapters();
                        return;
                    }
                    this.chapters = chapters;
                    console.log(`Found ${this.chapters.length} chapters`);
                    // Only show chapter pill if chapters toggle is enabled
                    if (this.elements.showChaptersToggle && this.elements.showChaptersToggle.checked) {
                        this.currentChapterIndex = 0;
                        this.updateChapterPill(this.chapters[0].title || 'Chapter 1');
                    }
                    this.renderChapters();
                })
                .catch(err => console.error(err))
                .finally(() => {
                    this._chaptersLoading = false;
                    this.renderChapters();
                    this.updateLyricsNavVisibility(this.playlistManager.getCurrentTrack());
                });
        }
    }

    play() {
        if (this.isYouTube) {
            this.youtubePlayer?.command('playVideo');
            return;
        }
        const media = this.isVideo ? this.localVideo : this.localAudio;
        media.play();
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
        this._sleepAtEnd = preset === 'end';
        this._sleepAtChapterEnd = preset === 'chapter';
        if (typeof preset === 'number' && preset > 0) {
            this._sleepTimer = setTimeout(() => {
                this._sleepTimer = null;
                this._sleepPresetIndex = 0;
                this._sleepAtEnd = false;
                this._sleepAtChapterEnd = false;
                this._syncSleepButtons();
                this.pause();
            }, preset * 60 * 1000);
        }
        this._syncSleepButtons();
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
        copyText(e.lyricsTrackTitle, e.chaptersTrackTitle);
        copyText(e.lyricsTrackArtist, e.chaptersTrackArtist);
        const nextChapter = this.chapters?.[this.currentChapterIndex + 1];
        if (e.chaptersUpNext) {
            e.chaptersUpNext.textContent = nextChapter ? (nextChapter.title || `Chapter ${this.currentChapterIndex + 2}`) : 'No song';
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
        this.elements.lyricsVinyl?.classList.add('playing');
        this.elements.lyricsPlayBtn?.classList.add('is-playing');
        this.elements.chaptersPlayBtn?.classList.add('is-playing');
    }

    stopRotation() {
        if (this.elements.vinylCover) {
            this.elements.vinylCover.classList.remove('playing');
        }
        this.elements.lyricsVinyl?.classList.remove('playing');
        this.elements.lyricsPlayBtn?.classList.remove('is-playing');
        this.elements.chaptersPlayBtn?.classList.remove('is-playing');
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
            if (this.isM4bTrack(track)) {
                // M4B audiobooks: never search for lyrics (component or lrc.red).
                this.elements.amLyrics.removeAttribute('song-title');
                this.elements.amLyrics.removeAttribute('song-artist');
                this.elements.amLyrics.removeAttribute('query');
            } else {
                this.elements.amLyrics.setAttribute('song-title', track.title || '');
                this.elements.amLyrics.setAttribute('song-artist', track.artist || '');
                this.elements.amLyrics.setAttribute('query', `${track.title || ''} ${track.artist || ''}`.trim());
            }
            // Song already found on lrc.red earlier: reuse it instead of finding it again.
            const cachedTtml = !this.isM4bTrack(track) && (track.amLyricsTtml || this._lrcRedCache.get(this.lrcRedKey(track.title, track.artist)));
            if (cachedTtml) {
                track.amLyricsTtml = cachedTtml;
                this.elements.amLyrics.ttml = cachedTtml;
                this.elements.amLyrics.style.display = 'block';
                this.elements.lyricsContent.style.display = 'none';
                this.elements.lyricsToggle.style.display = 'block';
            }
        }
        // Use the grooved vinyl artwork for tracks without embedded cover art.
        // Embedded artwork below still replaces this fallback when available.
        this.elements.vinylCover.style.backgroundImage = "url('images/vinyl.png')";
        if (this.elements.lyricsVinyl) this.elements.lyricsVinyl.style.backgroundImage = "url('images/vinyl.png')";
        this.elements.vinylCover.classList.remove('has-track-cover');

        this.updateDesc(this.elements.textAuthor.textContent, track.title);

        // ponytail: Set initial local Media Session state
        this.updateMediaSession({
            title: track.title,
            author: "Local File"
        });

        if (track.file) {
            jsmediatags.read(track.file, {
                onSuccess: (tag) => {
                    const tags = tag.tags;
                    if (tags.title) this.elements.textTitle.textContent = tags.title;
                    if (tags.artist) this.elements.textAuthor.textContent = tags.artist;
                    if (this.elements.lyricsTrackTitle) this.elements.lyricsTrackTitle.textContent = this.elements.textTitle.textContent;
                    if (this.elements.lyricsTrackArtist) this.elements.lyricsTrackArtist.textContent = this.elements.textAuthor.textContent;
                    this.updateDesc(this.elements.textAuthor.textContent, this.elements.textTitle.textContent);

                    let base64 = null;
                    if (tags.picture) {
                        const { data, format } = tags.picture;
                        let base64String = "";
                        for (let i = 0; i < data.length; i++) {
                            base64String += String.fromCharCode(data[i]);
                        }
                        base64 = "data:" + format + ";base64," + window.btoa(base64String);
                        this.elements.vinylCover.style.backgroundImage = `url('${base64}')`;
                        if (this.elements.lyricsVinyl) this.elements.lyricsVinyl.style.backgroundImage = `url('${base64}')`;
                        this.elements.vinylCover.classList.add('has-track-cover');
                        // Set albumCoverImg for canvas export
                        this.albumCoverImg = new Image();
                        this.albumCoverImg.crossOrigin = "Anonymous";
                        this.albumCoverImg.src = base64;
                    }

                    if (tags.lyrics) {
                        const lyricsText = tags.lyrics.lyrics || tags.lyrics;
                        if (lyricsText && lyricsText.trim().length > 0) {
                            if (!track.lyricsText) this.applyLyrics(lyricsText);
                            // Update capsule with title from tags
                            if (tags.title) {
                                this.updateSongCapsule(tags.title);
                            }
                        }
                    }

                    if (!track.lyricsText && !tags.lyrics) {
                        this.loadLrcRedLyrics(this.elements.textTitle.textContent, this.elements.textAuthor.textContent, track);
                    }

                    // ponytail: update media session with extracted tags
                    this.updateMediaSession({
                        title: this.elements.textTitle.textContent,
                        author: this.elements.textAuthor.textContent,
                        cover: base64
                    });
                },
                onError: (error) => console.log('Error reading tags:', error)
            });
        }
        this.syncLyricsEmptyState();
        this.syncChaptersPanel();
    }

    parseLyrics(text) {
        const lines = [];
        const lrc = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]\s*(.*)$/;
        const subtitle = /(?:\d{2}:)?\d{2}:\d{2}[,.]\d{3}\s*-->\s*(?:\d{2}:)?\d{2}:\d{2}[,.]\d{3}/;
        const rows = String(text || '').replace(/\r/g, '').split('\n');
        rows.forEach(row => {
            const match = row.match(lrc);
            if (match) {
                const fraction = String(match[3] || '0').padEnd(3, '0');
                lines.push({ time: Number(match[1]) * 60 + Number(match[2]) + Number(fraction) / 1000, text: match[4].trim() });
                return;
            }
            if (subtitle.test(row)) {
                const start = row.split('-->')[0].trim().replace(',', '.').split(':');
                const time = start.length === 3 ? Number(start[0]) * 3600 + Number(start[1]) * 60 + Number(start[2]) : 0;
                lines.push({ time, text: '' });
                return;
            }
            if (row.trim() && !/^\d+$/.test(row.trim()) && !/^WEBVTT|^\[.*:.*\]/i.test(row.trim())) lines.push({ time: null, text: row.trim() });
        });
        return lines.sort((a, b) => (a.time ?? Infinity) - (b.time ?? Infinity));
    }

    isM4bTrack(track) {
        if (!track) return false;
        const name = String(track.file?.name || track.source || track.title || '');
        return /\.m4b($|[?#])/i.test(name);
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
            return;
        }
        // Same lookup already running: don't start a second one.
        if (this._lrcRedInflight.has(key)) return this._lrcRedInflight.get(key);

        const clientId = 'BluePeak Vinyl Player/1.0 (https://bluepeakvinylplayer.vercel.app/; contact@bluepeakvinylplayer.vercel.app)';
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
            } catch (error) {
                console.warn('LRC.RED lyrics lookup failed:', error);
            }
        })();
        this._lrcRedInflight.set(key, lookup);
        try {
            await lookup;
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
                return `<p begin="${begin}" end="${end.toFixed(3)}s">${this._escHtml(line.text)}</p>`;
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
        this.elements.lyricsContent.innerHTML = lines.map(line => `<div class="lyric-line"${line.time == null ? '' : ` data-time="${line.time}"`}>${this._escHtml(line.text)}</div>`).join('');
        this.elements.lyricsToggle.style.display = 'block';
        const media = this.isVideo ? this.localVideo : this.localAudio;
        this.syncLyrics(media?.currentTime || 0);
        this.syncLyricsEmptyState();
    }

    syncLyrics(currentTime) {
        const lines = [...(this.elements.lyricsContent?.querySelectorAll('.lyric-line') || [])];
        if (!lines.length) return;
        let active = -1;
        lines.forEach((line, index) => { if (line.dataset.time !== undefined && Number(line.dataset.time) <= currentTime) active = index; });
        lines.forEach((line, index) => {
            const distance = active < 0 ? 99 : Math.abs(index - active);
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
    }

    updateLyricsNavVisibility(track) {
        const btn = this.elements.navLyricsBtn;
        if (!btn) return;
        // Audiobooks (M4B, or a track with chapters) have no lyrics use: drop the
        // Lyrics entry from the top nav while one is loaded.
        const audiobook = !!track && (this.isM4bTrack(track) || (this.chapters?.length > 0));
        btn.style.display = audiobook ? 'none' : '';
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
        if (this.elements.amLyrics) this.elements.amLyrics.ttml = '';
        if (this.elements.lyricsContent) this.elements.lyricsContent.textContent = '';
        this.syncLyricsEmptyState();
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

        let cover = 'images/vinyl-cover.png';
        if (metadata?.cover) {
            cover = metadata.cover;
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

        const fileLabel = document.querySelector('label[class="menu-item"] span');
        if (fileLabel) fileLabel.textContent = t.loadFromFile;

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

    // Glass Mode
    setGlassMode(enabled) {
        if (enabled) {
            document.body.classList.add('glass-mode');
        } else {
            document.body.classList.remove('glass-mode');
        }
        localStorage.setItem('glassModeEnabled', enabled ? 'true' : 'false');
    }

    restoreGlassMode() {
        const saved = localStorage.getItem('glassModeEnabled');
        const enabled = saved === 'true';
        if (this.elements.glassModeToggle) {
            this.elements.glassModeToggle.checked = enabled;
        }
        if (enabled) {
            document.body.classList.add('glass-mode');
        }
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

        // Check for Cross-Origin Isolation
        if (!window.crossOriginIsolated) {
            this.log("⚠️ Page is not Cross-Origin Isolated. FFmpeg might fail or be slow.");
        }

        // --- Strategy: FFmpeg (Primary) ---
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
                '<div class="chapter-item chapter-item-empty chapters-loading">' +
                '<span class="chapters-spinner" aria-hidden="true"></span><span>Loading chapters…</span>' +
                '<span class="chapter-empty-hint">Finding chapters with FFmpeg can take a while for large files. The list will appear here automatically.</span></div>';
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
                this.updateChapterPill(chapter.title);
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
        if (this.elements.installBtn) this.elements.installBtn.style.display = 'none';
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
            jsmediatags.read(file, {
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
                        let base64String = "";
                        for (let i = 0; i < data.length; i++) {
                            base64String += String.fromCharCode(data[i]);
                        }
                        const base64 = "data:" + format + ";base64," + window.btoa(base64String);
                        const img = new Image();
                        img.crossOrigin = "Anonymous";
                        img.onload = () => {
                            this.albumCoverImg = img;
                            resolve();
                        };
                        img.onerror = () => {
                            console.warn('Failed to load album cover image');
                            this.albumCoverImg = null;
                            resolve();
                        };
                        img.src = base64;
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
        if (track && track.isLocal && track.source) {
            if (this.localVideo.src === track.source) {
                this.localVideo.pause();
                this.localVideo.src = '';
            }
            if (this.localAudio.src === track.source) {
                this.localAudio.pause();
                this.localAudio.src = '';
            }
            URL.revokeObjectURL(track.source);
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
        if (open) this.renderQueue();
    }

    /** Render (or re-render) the entire queue list. */
    renderQueue() {
        const list = this.elements.queueList;
        const countEl = this.elements.queueCount;
        const emptyEl = this.elements.queueEmpty;
        if (!list) return;

        const queue = this.playlistManager.queue;
        const currentIdx = this.playlistManager.currentTrackIndex;

        list.innerHTML = '';

        if (countEl) {
            countEl.textContent = `${queue.length} track${queue.length !== 1 ? 's' : ''}`;
        }

        if (queue.length === 0) {
            if (emptyEl) emptyEl.style.display = 'flex';
            return;
        }
        if (emptyEl) emptyEl.style.display = 'none';

        queue.forEach((track, idx) => {
            const item = document.createElement('div');
            item.className = 'queue-item' + (idx === currentIdx ? ' active' : '');
            item.draggable = true;
            item.dataset.index = idx;

            const subtitle = track.isVideo ? 'Video' : 'Audio';

            // ponytail: duration shown if media element has it for current track, else '—'
            let duration = '—';
            if (idx === currentIdx) {
                const secs = this.isVideo ? this.localVideo.duration : this.localAudio.duration;
                if (secs && !isNaN(secs)) duration = this.formatTime(secs);
            }

            item.innerHTML = `
                <div class="queue-drag-handle" title="Drag to reorder">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="9" cy="6" r="1.5" fill="currentColor"/>
                        <circle cx="15" cy="6" r="1.5" fill="currentColor"/>
                        <circle cx="9" cy="12" r="1.5" fill="currentColor"/>
                        <circle cx="15" cy="12" r="1.5" fill="currentColor"/>
                        <circle cx="9" cy="18" r="1.5" fill="currentColor"/>
                        <circle cx="15" cy="18" r="1.5" fill="currentColor"/>
                    </svg>
                </div>
                <span class="queue-item-num">${idx + 1}</span>
                ${idx === currentIdx ? '<div class="queue-playing-dot"></div>' : ''}
                <div class="queue-item-info">
                    <div class="queue-item-title" title="${this._escHtml(track.title || 'Unknown')}">${this._escHtml(track.title || 'Unknown')}</div>
                    <div class="queue-item-subtitle">${subtitle}</div>
                </div>
                <span class="queue-item-duration">${duration}</span>
                <button class="queue-remove-btn" title="Remove from queue" aria-label="Remove">✕</button>
            `;

            // Click to play
            item.addEventListener('click', (e) => {
                if (e.target.closest('.queue-remove-btn') || e.target.closest('.queue-drag-handle')) return;
                this.playlistManager.currentTrackIndex = idx;
                this.playTrack(this.playlistManager.getCurrentTrack());
            });

            // Remove button
            item.querySelector('.queue-remove-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                this.removeFromQueue(idx);
            });

            // Drag-and-drop reorder
            this._wireQueueItemDrag(item, idx);

            list.appendChild(item);
        });
    }

    /** Drag-and-drop wiring for a single queue item. */
    _wireQueueItemDrag(item, idx) {
        item.addEventListener('dragstart', (e) => {
            this._dragSrcIndex = idx;
            item.classList.add('dragging');
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', idx);
        });

        item.addEventListener('dragend', () => {
            item.classList.remove('dragging');
            document.querySelectorAll('.queue-item').forEach(i => i.classList.remove('drag-over'));
        });

        item.addEventListener('dragover', (e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            document.querySelectorAll('.queue-item').forEach(i => i.classList.remove('drag-over'));
            item.classList.add('drag-over');
        });

        item.addEventListener('drop', (e) => {
            e.preventDefault();
            const from = this._dragSrcIndex;
            const to = idx;
            if (from === null || from === to) return;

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

    /** Remove a track at the given queue index. */
    removeFromQueue(index) {
        const result = this.playlistManager.removeAt(index);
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

    _ffmpegHideProgress() {
        const area = this.elements.ffmpegProgressArea;
        if (area) area.style.display = 'none';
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
        if (source?.startsWith('data:')) {
            const base64 = source.split(',')[1] || '';
            const binary = atob(base64);
            return new Uint8Array([...binary].map((char) => char.charCodeAt(0)));
        }
        const response = await fetch(new URL('images/vinyl.png', document.baseURI));
        return new Uint8Array(await response.arrayBuffer());
    }

    /** Extract metadata (duration, bitrate, codec) from current file. */
    async ffmpegGetMetadata() {
        const file = this.currentFile;
        if (!file) { this.showNotification('No local file loaded.', 'error'); return; }

        const grid = this.elements.ffmpegMetaGrid;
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
        this.updateChapterPill(chapters[0].title || 'Chapter 1');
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
        this.updateChapterPill(nextChapter.title);

        // desc-toggle is now combined — no badge update needed
    }

    /** HTML-escape helper to avoid XSS in queue titles. */
    _escHtml(str) {
        return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
}

