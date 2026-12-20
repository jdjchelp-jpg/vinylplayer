/**
 * VideoCreator — owns the "Video Creator" modal: theme browser with live
 * previews, layout/aspect/resolution pickers, per-element visibility,
 * custom theme editor, and the entry point into ExportEngine.
 */

import { VideoComposer, findActive } from './VideoComposer.js';
import {
    THEMES, THEME_MAP, DEFAULT_ELEMENTS,
    loadCustomThemes, saveCustomThemes, deleteCustomTheme,
    newCustomTheme,
} from './themes.js';
import { fmtTime } from './VideoComposer.js';
import { ThemeLibraryUI } from './ThemeLibraryUI.js';

const ELEMENT_LABELS = [
    ['collectionTitle', 'Collection title'],
    ['songTitle', 'Song title'],
    ['artist', 'Artist name'],
    ['artwork', 'Album artwork'],
    // Chapter number/title/timestamps/list are governed by the two
    // "chapter shows" mode selectors at the top of this tab.
    ['currentTime', 'Current playback time'],
    ['totalTime', 'Total duration'],
    ['progressBar', 'Progress bar'],
    ['lyrics', 'Lyrics line (optional)'],
    ['vinyl', 'Vinyl record'],
    ['tonearm', 'Tonearm'],
    ['animations', 'Decorative animations'],
    ['attribution', '"Made with Vinyl Player" credit'],
];

const ASPECTS = [
    { id: '16:9', label: '16:9', ratio: 16 / 9 },
    { id: '9:16', label: '9:16', ratio: 9 / 16 },
    { id: '1:1', label: '1:1', ratio: 1 },
    { id: '4:5', label: '4:5', ratio: 4 / 5 },
];

const RESOLUTIONS = [
    { label: '480p', short: 480 },
    { label: '720p', short: 720 },
    { label: '1080p', short: 1080 },
    { label: '1440p', short: 1440 },
    { label: '4K', short: 2160 },
];

export class VideoCreator {
    constructor(player) {
        this.player = player;
        this.composer = new VideoComposer();
        this.config = {
            theme: THEME_MAP.get('midnight'),
            layout: 'side',
            vinylSide: 'left',
            elements: { ...DEFAULT_ELEMENTS },
            collectionTitle: '',
            chapterDisplay: { featured: 'both', list: 'both' },
        };
        this.aspect = ASPECTS[0];
        this.resolutionIndex = 2; // 1080p
        this.fps = 30;
        const savedEngine = localStorage.getItem('vinylPlayerExportEngine');
        this.engine = ['software', 'hardware', 'streaming', 'local'].includes(savedEngine) ? savedEngine : 'software';
        this.customThemes = loadCustomThemes();
        this.selectedCustomId = null;
        this.search = '';
        this.category = 'all';
        this._previewRAF = null;
        this._cardAnimations = new Map();
        this._restoreConfig();
        this._buildDOM();
    }

    /* ---------------- persistence ---------------- */

    /** Remember the creator configuration across sessions. */
    _persistConfig() {
        try {
            localStorage.setItem('vinylPlayerCreatorConfig', JSON.stringify({
                themeId: this.config.theme && this.config.theme.id,
                layout: this.config.layout,
                vinylSide: this.config.vinylSide,
                elements: this.config.elements,
                collectionTitle: this.config.collectionTitle,
                chapterDisplay: this.config.chapterDisplay,
                aspectId: this.aspect && this.aspect.id,
                resolutionIndex: this.resolutionIndex,
                fps: this.fps,
            }));
        } catch { /* storage unavailable */ }
    }

    _restoreConfig() {
        try {
            const saved = JSON.parse(localStorage.getItem('vinylPlayerCreatorConfig') || 'null');
            if (!saved) return;
            const themes = [...THEMES, ...loadCustomThemes()];
            const theme = saved.themeId ? themes.find(t => t.id === saved.themeId) : null;
            if (theme) this.config.theme = theme;
            if (saved.layout) this.config.layout = saved.layout;
            if (saved.vinylSide) this.config.vinylSide = saved.vinylSide;
            if (saved.elements) this.config.elements = { ...DEFAULT_ELEMENTS, ...saved.elements };
            if (typeof saved.collectionTitle === 'string') this.config.collectionTitle = saved.collectionTitle;
            if (saved.chapterDisplay) {
                this.config.chapterDisplay = {
                    featured: saved.chapterDisplay.featured || 'both',
                    list: saved.chapterDisplay.list || 'both',
                };
            }
            const aspect = ASPECTS.find(a => a.id === saved.aspectId);
            if (aspect) this.aspect = aspect;
            if (Number.isInteger(saved.resolutionIndex)) {
                this.resolutionIndex = Math.max(0, Math.min(this._resolutions().length - 1, saved.resolutionIndex));
            }
            if ([15, 24, 30].includes(saved.fps)) this.fps = saved.fps;
        } catch { /* corrupt config — keep defaults */ }
    }

    /** Reflect the (possibly restored) configuration in the controls. */
    _syncControls() {
        const $ = (id) => document.getElementById(id);
        this._refreshSeg('vcLayoutSeg', 'layout');
        this._refreshSeg('vcVinylSideSeg', 'side');
        $('vcVinylSideField').style.display = this.config.layout === 'side' ? '' : 'none';
        $('vcAspectSeg').querySelectorAll('button').forEach(b =>
            b.classList.toggle('active', b.dataset.aspect === this.aspect.id));
        $('vcCollectionTitle').value = this.config.collectionTitle || '';
        // chapter display modes
        for (const [segId, area] of [['vcFeaturedModeSeg', 'featured'], ['vcListModeSeg', 'list']]) {
            const mode = this.config.chapterDisplay[area];
            $(segId).querySelectorAll('button').forEach(b =>
                b.classList.toggle('active', b.dataset.mode === mode));
        }
        // element checkboxes
        $('vcElements').querySelectorAll('input[data-el]').forEach(cb => {
            cb.checked = !!this.config.elements[cb.dataset.el];
            cb.closest('.vc-el').classList.toggle('on', cb.checked);
        });
        // fps
        $('vcFpsRow').querySelectorAll('button[data-fps]').forEach(b =>
            b.classList.toggle('selected', Number(b.dataset.fps) === this.fps));
        this._renderResGrid();
    }

    /* ---------------- DOM ---------------- */

    _buildDOM() {
        const modal = document.getElementById('exportModal');
        if (!modal) return;
        modal.innerHTML = `
        <div class="modal-content vc-modal">
            <div class="vc-header">
                <h2>&#127916; Video Creator</h2>
                <div class="vc-header-actions">
                    <button class="vc-btn small" id="vcPanelToggle" type="button" title="Hide the editing panel to focus on the video">&#9664; Hide panel</button>
                    <button class="vc-btn small" id="vcFullscreenBtn" type="button" title="Toggle browser full screen">&#9974; Full screen</button>
                </div>
            </div>
            <div class="vc-grid">
                <div class="vc-preview-col">
                    <button class="vc-btn small vc-panel-show" id="vcPanelShowBtn" type="button" title="Show the editing panel" style="display:none">&#9881; Edit</button>
                    <div class="vc-preview-frame"><canvas id="vcPreview"></canvas></div>
                    <div class="vc-preview-meta" id="vcPreviewMeta"></div>
                </div>
                <div class="vc-controls-col">
                    <div class="vc-tabs" id="vcTabs">
                        <button data-tab="theme" class="active" type="button">Theme</button>
                        <button data-tab="layout" type="button">Layout</button>
                        <button data-tab="elements" type="button">Elements</button>
                        <button data-tab="export" type="button">Export</button>
                    </div>
                    <div class="vc-tabpanel active" data-panel="theme">
                        <div class="vc-theme-toolbar">
                            <input type="text" id="vcThemeSearch" placeholder="Search themes...">
                            <button class="vc-btn small" id="vcCustomNewBtn" type="button">+ Create theme</button>
                        </div>
                        <div class="vc-cats" id="vcCategories"></div>
                        <div class="vc-themegrid" id="vcThemeGrid"></div>
                    </div>
                    <div class="vc-tabpanel" data-panel="layout">
                        <div class="vc-field">
                            <span class="vc-label">Composition</span>
                            <div class="vc-segmented" id="vcLayoutSeg">
                                <button data-layout="side" class="active" type="button">Side-by-side</button>
                                <button data-layout="centered" type="button">Centered</button>
                                <button data-layout="playlist" type="button">Playlist panel</button>
                                <button data-layout="minimal" type="button">Minimal</button>
                            </div>
                        </div>
                        <div class="vc-field" id="vcVinylSideField">
                            <span class="vc-label">Vinyl position</span>
                            <div class="vc-segmented" id="vcVinylSideSeg">
                                <button data-side="left" class="active" type="button">Left</button>
                                <button data-side="right" type="button">Right</button>
                            </div>
                        </div>
                        <div class="vc-field">
                            <span class="vc-label">Aspect ratio</span>
                            <div class="vc-segmented" id="vcAspectSeg"></div>
                        </div>
                        <label class="vc-field">
                            <span class="vc-label">Collection title (optional)</span>
                            <input type="text" id="vcCollectionTitle" maxlength="60" placeholder="e.g. Christmas Collection">
                        </label>
                    </div>
                    <div class="vc-tabpanel" data-panel="elements">
                        <div class="vc-field">
                            <span class="vc-label">Featured chapter shows</span>
                            <div class="vc-segmented vc-chapter-mode" id="vcFeaturedModeSeg">
                                <button data-mode="both" class="active" type="button">Chapter + time</button>
                                <button data-mode="chapter" type="button">Chapter only</button>
                                <button data-mode="timestamp" type="button">Timestamp only</button>
                                <button data-mode="hidden" type="button">Hidden</button>
                            </div>
                        </div>
                        <div class="vc-field">
                            <span class="vc-label">Chapter list shows</span>
                            <div class="vc-segmented vc-chapter-mode" id="vcListModeSeg">
                                <button data-mode="both" class="active" type="button">Numbers + times</button>
                                <button data-mode="chapter" type="button">Numbers only</button>
                                <button data-mode="timestamp" type="button">Timestamps only</button>
                                <button data-mode="hidden" type="button">Hidden</button>
                            </div>
                        </div>
                        <div class="vc-elements" id="vcElements"></div>
                        <button class="vc-btn small" id="vcAllOnBtn" type="button">All on</button>
                        <button class="vc-btn small" id="vcAllOffBtn" type="button">All off</button>
                    </div>
                    <div class="vc-tabpanel" data-panel="export">
                        <div class="vc-field">
                            <span class="vc-label">Frame rate</span>
                            <div class="export-fps-row" id="vcFpsRow">
                                <button class="export-fps-btn" data-fps="15" type="button">15<span class="export-fps-tag">fastest</span></button>
                                <button class="export-fps-btn" data-fps="24" type="button">24<span class="export-fps-tag">faster</span></button>
                                <button class="export-fps-btn selected" data-fps="30" type="button">30<span class="export-fps-tag">smoothest</span></button>
                            </div>
                        </div>
                        <label class="vc-field">
                            <span class="vc-label">Background image (optional)</span>
                            <input type="file" id="exportBackgroundInput" accept="image/png,image/jpeg,image/webp">
                        </label>
                        <div class="vc-field">
                            <span class="vc-label">Encoder</span>
                            <div class="vc-segmented" id="vcEngineSeg">
                                <button data-engine="software" class="active" type="button">Turbo (safe)</button>
                                <button data-engine="hardware" type="button">Turbo (hardware)</button>
                                <button data-engine="streaming" type="button">Real-time</button>
                                <button data-engine="local" type="button">Local FFmpeg</button>
                            </div>
                        </div>
                        <div class="vc-field">
                            <span class="vc-label">Resolution</span>
                            <div class="export-resolution-grid vc-resgrid" id="vcResGrid"></div>
                        </div>
                        <div class="vc-engine-note" id="vcEngineNote"></div>
                        <button class="vc-btn primary" id="vcStartExportBtn" type="button">Start Export</button>
                    </div>
                </div>
            </div>
            <div class="modal-buttons">
                <button class="modal-btn secondary" id="exportModalCloseBtn">Close</button>
            </div>
        </div>
        <div class="modal" id="vcThemeEditor" style="display:none;">
            <div class="modal-content vc-editor">
                <h3>Custom Theme</h3>
                <div class="vc-editor-grid">
                    <label>Name <input type="text" id="vcTName" maxlength="30"></label>
                    <label>Background top <input type="color" id="vcTBgTop"></label>
                    <label>Background bottom <input type="color" id="vcTBgBottom"></label>
                    <label>Accent colour <input type="color" id="vcTAccent"></label>
                    <label>Particle <select id="vcTShape"></select></label>
                    <label>Motion <select id="vcTMotion">
                        <option value="fall">Falling</option><option value="rise">Rising</option>
                        <option value="drift">Drifting fog</option><option value="twinkle">Twinkling</option>
                        <option value="burst">Fireworks</option><option value="float">Floating</option>
                        <option value="flicker">Flickering</option>
                    </select></label>
                    <label>Particle colour <input type="color" id="vcTColor"></label>
                    <label class="vc-slider">Density <input type="range" id="vcTCount" min="5" max="200" step="5"></label>
                    <label class="vc-slider">Size <input type="range" id="vcTSize" min="2" max="20" step="1"></label>
                    <label class="vc-slider">Speed <input type="range" id="vcTSpeed" min="20" max="250" step="5"></label>
                    <label class="vc-slider">Opacity <input type="range" id="vcTOpacity" min="10" max="100" step="5"></label>
                    <label class="vc-slider">Direction sway <input type="range" id="vcTDrift" min="0" max="100" step="5"></label>
                    <label>Preview <canvas id="vcTEditorPreview" width="192" height="108"></canvas></label>
                </div>
                <div class="modal-buttons">
                    <button class="modal-btn secondary" id="vcTDuplicateBtn">Duplicate</button>
                    <button class="modal-btn secondary" id="vcTDeleteBtn">Delete</button>
                    <button class="modal-btn secondary" id="vcTResetBtn">Reset</button>
                    <button class="modal-btn secondary" id="vcTExportBtn">Export JSON</button>
                    <label class="modal-btn secondary" style="cursor:pointer">Import JSON<input type="file" id="vcTImportInput" accept="application/json" hidden></label>
                    <button class="modal-btn" id="vcTSaveBtn">Save</button>
                    <button class="modal-btn secondary" id="vcTCloseBtn">Close</button>
                </div>
            </div>
        </div>`;

        // The theme editor is opened from Settings too, while #exportModal is
        // hidden — as a child of it, `display:flex` would still be invisible.
        const editor = document.getElementById('vcThemeEditor');
        if (editor) document.body.appendChild(editor);

        this._wireTabs();
        this._wireThemeBrowser();
        this._wireLayoutControls();
        this._wireElements();
        this._wireExportTab();
        this._wireThemeEditor();
        this._wireWorkspace();
        // The creator is a full-screen workspace; keep the preview fitted on resize.
        window.addEventListener('resize', () => this._sizePreview());
    }

    /* ---------------- workspace: fullscreen + collapsible panel ---------------- */

    _wireWorkspace() {
        const $ = (id) => document.getElementById(id);
        $('vcPanelToggle').addEventListener('click', () => this._setPanelHidden(true));
        $('vcPanelShowBtn').addEventListener('click', () => this._setPanelHidden(false));
        $('vcFullscreenBtn').addEventListener('click', async () => {
            try {
                if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
                else await document.exitFullscreen();
            } catch { /* not permitted in this context */ }
            setTimeout(() => this._sizePreview(), 150);
        });
        document.addEventListener('fullscreenchange', () => {
            $('vcFullscreenBtn').innerHTML = document.fullscreenElement
                ? '&#9974; Exit full screen'
                : '&#9974; Full screen';
            setTimeout(() => this._sizePreview(), 150);
        });
    }

    _setPanelHidden(hidden) {
        document.querySelector('#exportModal .vc-modal').classList.toggle('panel-hidden', hidden);
        document.getElementById('vcPanelToggle').style.display = hidden ? 'none' : '';
        document.getElementById('vcPanelShowBtn').style.display = hidden ? '' : 'none';
        this._sizePreview();
    }

    _wireTabs() {
        const tabs = document.getElementById('vcTabs');
        tabs.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-tab]');
            if (!btn) return;
            tabs.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === btn));
            document.querySelectorAll('.vc-tabpanel').forEach(p =>
                p.classList.toggle('active', p.dataset.panel === btn.dataset.tab));
        });
    }

    _wireThemeBrowser() {
        // ONE shared theme library (also used by Settings) renders the grid,
        // favourites, search and categories.
        this._library = new ThemeLibraryUI({
            onEdit: (id) => this._openEditor(id),
            onSelect: (id) => this._selectTheme(id),
            onChange: () => {
                this.customThemes = loadCustomThemes();
                if (this.config.theme && this.config.theme.custom && !this.customThemes.some(t => t.id === this.config.theme.id)) {
                    this.config.theme = THEME_MAP.get('midnight');
                }
                this._persistConfig();
            },
        });
        document.getElementById('vcCustomNewBtn').addEventListener('click', () => this._openEditor());
    }

    _renderThemeGrid() {
        this._library.render(document.getElementById('vcThemeGrid'), {
            selectedId: this.config.theme && this.config.theme.id,
            searchInput: document.getElementById('vcThemeSearch'),
            catsContainer: document.getElementById('vcCategories'),
        });
    }

    _wireLayoutControls() {
        document.getElementById('vcLayoutSeg').addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-layout]');
            if (!btn) return;
            this.config.layout = btn.dataset.layout;
            this._refreshSeg('vcLayoutSeg', 'layout');
            document.getElementById('vcVinylSideField').style.display = this.config.layout === 'side' ? '' : 'none';
            this._persistConfig();
        });
        document.getElementById('vcVinylSideSeg').addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-side]');
            if (!btn) return;
            this.config.vinylSide = btn.dataset.side;
            this._refreshSeg('vcVinylSideSeg', 'side');
            this._persistConfig();
        });
        const aspectSeg = document.getElementById('vcAspectSeg');
        aspectSeg.innerHTML = ASPECTS.map((a, i) => `<button data-aspect="${a.id}" class="${i === 0 ? 'active' : ''}" type="button">${a.label}</button>`).join('');
        aspectSeg.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-aspect]');
            if (!btn) return;
            this.aspect = ASPECTS.find(a => a.id === btn.dataset.aspect);
            aspectSeg.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === btn));
            this._renderResGrid();
            this._sizePreview();
            this._persistConfig();
        });
        document.getElementById('vcCollectionTitle').addEventListener('input', (e) => {
            this.config.collectionTitle = e.target.value;
            this._persistConfig();
        });
    }

    _refreshSeg(segId, attr) {
        document.getElementById(segId).querySelectorAll('button').forEach(b =>
            b.classList.toggle('active', b.dataset[attr] === this.config[attr]));
    }

    /** Custom theme store changed (save/delete) — notify Settings and creator. */
    _notifyLibraryChange() {
        this._onLibraryChanged && this._onLibraryChanged();
    }

    _wireElements() {
        const box = document.getElementById('vcElements');
        box.innerHTML = ELEMENT_LABELS.map(([key, label]) => `
            <label class="vc-el ${DEFAULT_ELEMENTS[key] ? 'on' : ''}">
                <input type="checkbox" data-el="${key}" ${DEFAULT_ELEMENTS[key] ? 'checked' : ''}>
                <span>${label}</span>
            </label>`).join('');
        box.addEventListener('change', (e) => {
            const cb = e.target.closest('input[data-el]');
            if (!cb) return;
            this.config.elements[cb.dataset.el] = cb.checked;
            cb.closest('.vc-el').classList.toggle('on', cb.checked);
            this._persistConfig();
        });
        document.getElementById('vcAllOnBtn').addEventListener('click', () => { this._setAllElements(true); this._persistConfig(); });
        document.getElementById('vcAllOffBtn').addEventListener('click', () => { this._setAllElements(false); this._persistConfig(); });

        // Chapter info display modes (featured panel + list, independent)
        const wireMode = (segId, area) => {
            document.getElementById(segId).addEventListener('click', (e) => {
                const btn = e.target.closest('button[data-mode]');
                if (!btn) return;
                this.config.chapterDisplay[area] = btn.dataset.mode;
                document.getElementById(segId).querySelectorAll('button').forEach(b =>
                    b.classList.toggle('active', b === btn));
                this._persistConfig();
            });
        };
        wireMode('vcFeaturedModeSeg', 'featured');
        wireMode('vcListModeSeg', 'list');
    }

    _setAllElements(on) {
        for (const [key] of ELEMENT_LABELS) this.config.elements[key] = on;
        // Chapter info areas follow suit (their mode selectors switch too).
        this.config.elements.chapterNumber = on;
        this.config.elements.chapterTitle = on;
        this.config.elements.chapterTimestamps = on;
        this.config.elements.chapterList = on;
        this.config.chapterDisplay.featured = on ? 'both' : 'hidden';
        this.config.chapterDisplay.list = on ? 'both' : 'hidden';
        for (const [segId, mode] of [['vcFeaturedModeSeg', this.config.chapterDisplay.featured], ['vcListModeSeg', this.config.chapterDisplay.list]]) {
            document.querySelectorAll('#' + segId + ' button[data-mode]').forEach(b =>
                b.classList.toggle('active', b.dataset.mode === mode));
        }
        document.querySelectorAll('#vcElements input[data-el]').forEach(cb => {
            cb.checked = on;
            cb.closest('.vc-el').classList.toggle('on', on);
        });
    }

    _wireExportTab() {
        document.getElementById('vcFpsRow').addEventListener('click', (e) => {
            const btn = e.target.closest('.export-fps-btn');
            if (!btn) return;
            this.fps = parseInt(btn.dataset.fps, 10) || 30;
            document.querySelectorAll('#vcFpsRow .export-fps-btn').forEach(b => b.classList.toggle('selected', b === btn));
            this._persistConfig();
        });
        document.getElementById('exportBackgroundInput').addEventListener('change', (e) => {
            const file = e.target.files[0];
            if (!file) { this._bgImage = null; this.composer.setBackground(null); return; }
            const img = new Image();
            img.onload = () => { this._bgImage = img; this.composer.setBackground(img); };
            img.src = URL.createObjectURL(file);
        });
        this._renderResGrid();
        const engineSeg = document.getElementById('vcEngineSeg');
        engineSeg.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.engine === this.engine));
        engineSeg.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-engine]');
            if (!btn) return;
            this.engine = btn.dataset.engine;
            localStorage.setItem('vinylPlayerExportEngine', this.engine);
            engineSeg.querySelectorAll('button').forEach(b => b.classList.toggle('active', b === btn));
            this._updateEngineNote();
            this._persistConfig();
        });
        this._updateEngineNote();
        // "Local FFmpeg" only works when served by the dev server with ffmpeg installed.
        fetch('/api/ffmpeg').then(r => r.json()).then(info => {
            const localBtn = engineSeg.querySelector('button[data-engine="local"]');
            if (!localBtn) return;
            if (!info?.available) {
                localBtn.disabled = true;
                localBtn.title = 'Not available — run the app locally with npm run dev and install FFmpeg';
                if (this.engine === 'local') {
                    this.engine = 'software';
                    engineSeg.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.engine === 'software'));
                    this._updateEngineNote();
                }
            } else {
                localBtn.title = `Local FFmpeg (${info.version || 'available'}) via the dev server`;
            }
        }).catch(() => {
            const localBtn = engineSeg.querySelector('button[data-engine="local"]');
            if (localBtn) { localBtn.disabled = true; localBtn.title = 'Not available — run the app locally with npm run dev'; }
        });
        document.getElementById('vcStartExportBtn').addEventListener('click', () => this._startExport());
        document.getElementById('exportModalCloseBtn').addEventListener('click', () => this.close());
    }

    _updateEngineNote() {
        const note = document.getElementById('vcEngineNote');
        if (!note) return;
        const hasWC = typeof VideoEncoder !== 'undefined' && typeof AudioEncoder !== 'undefined';
        if (!hasWC) {
            note.textContent = 'This browser will use real-time recording (WebM). For turbo-speed exports use Chrome or Edge.';
        } else if (this.engine === 'hardware') {
            note.textContent = '⚠️ Hardware Turbo uses your GPU encoder and can freeze or crash some PCs/drivers. If exports hang, switch to Turbo (safe).';
        } else if (this.engine === 'streaming') {
            note.textContent = 'Real-time recording at playback speed — the gentlest option for your PC. Falls back automatically if a format is unsupported.';
        } else if (this.engine === 'local') {
            note.textContent = 'Local FFmpeg (dev server) — frames render in your browser, encoding runs in FFmpeg on this PC. No GPU encoder involved.';
        } else {
            note.textContent = '⚡ Turbo (safe) software encoding — faster than real time without overloading your GPU. Falls back automatically if a format is unsupported.';
        }
    }

    _resolutions() {
        const ratio = this.aspect.ratio;
        return RESOLUTIONS.map(r => {
            let width, height;
            if (ratio >= 1) { height = r.short; width = Math.round(r.short * ratio / 2) * 2; }
            else { width = Math.round(r.short * ratio / 2) * 2; height = r.short; }
            return { label: r.label, width, height };
        });
    }

    _renderResGrid() {
        const grid = document.getElementById('vcResGrid');
        const list = this._resolutions();
        grid.innerHTML = list.map((r, i) => `
            <button class="export-res-btn ${i === this.resolutionIndex ? 'recommended' : ''}" data-index="${i}" type="button">
                <span class="export-res-label">${r.label}</span>
                <span class="export-res-detail">${r.width} &times; ${r.height}</span>
            </button>`).join('');
        grid.onclick = (e) => {
            const btn = e.target.closest('.export-res-btn');
            if (!btn) return;
            this.resolutionIndex = parseInt(btn.dataset.index, 10);
            this._renderResGrid();
            this._persistConfig();
        };
    }

    async _startExport() {
        const res = this._resolutions()[this.resolutionIndex];
        this._persistConfig();
        this.close();
        await this.player.exportEngine.startExport({
            width: res.width,
            height: res.height,
            label: res.label,
            fps: this.fps,
            engine: this.engine || 'software',
            background: document.getElementById('exportBackgroundInput')?.files?.[0] || null,
            config: JSON.parse(JSON.stringify({ ...this.config, theme: { ...this.config.theme } })),
        });
    }

    /* ---------------- preview ---------------- */

    async open() {
        await this.composer.ensureAssets();
        document.getElementById('exportModal').style.display = 'flex';
        this._syncControls();
        this._persistConfig();
        this._sizePreview();
        this._renderThemeGrid();
        this._startPreviewLoop();
    }

    close() {
        document.getElementById('exportModal').style.display = 'none';
        if (this._previewRAF) cancelAnimationFrame(this._previewRAF);
        this._previewRAF = null;
    }

    _sizePreview() {
        const canvas = document.getElementById('vcPreview');
        if (!canvas) return;
        // Fit the preview into the preview frame of the full-screen workspace.
        const frame = canvas.closest('.vc-preview-frame');
        const ratio = this.aspect.ratio;
        let availW = 640, availH = 500;
        if (frame) {
            const rect = frame.getBoundingClientRect();
            if (rect.width > 10 && rect.height > 10) {
                availW = rect.width - 48;   // frame padding
                availH = rect.height - 32;
            }
        }
        let w = availW, h = w / ratio;
        if (h > availH) { h = availH; w = h * ratio; }
        canvas.style.width = w + 'px';
        canvas.style.height = h + 'px';
        canvas.width = Math.round(w * 2);   // crisp on hi-dpi
        canvas.height = Math.round(h * 2);
    }

    _demoState() {
        const queue = this.player.playlistManager.queue;
        if (!queue.length) {
            return {
                title: 'Song Title', artist: 'Artist Name',
                artworkImg: null,
                chapters: [
                    { title: 'First Song', artist: 'Artist A', start: 0, end: 180 },
                    { title: 'Second Song', artist: 'Artist B', start: 180, end: 372 },
                ],
                currentTime: 95, totalTime: 372,
            };
        }
        // Tracks get real durations once played/prepared. Until then use a
        // placeholder span per track so the preview still shows the composition.
        // A single file with internal chapters previews as those chapters
        // (matching the export), not one whole-file chapter.
        const PLACEHOLDER = 210;
        const chapters = [];
        let t = 0;
        const internal = (queue.length === 1 && this.player.chapters?.length > 1) ? this.player.chapters : null;
        for (const track of queue) {
            const d = Number(track.duration) || PLACEHOLDER;
            if (internal) {
                internal.forEach((ch, ci) => {
                    chapters.push({
                        title: ch.title || `Chapter ${ci + 1}`,
                        artist: track.artist || track.author || '',
                        start: t + Number(ch.startSeconds || 0),
                        end: t + (ci + 1 < internal.length ? Number(internal[ci + 1].startSeconds || 0) : d),
                    });
                });
            } else {
                chapters.push({ title: track.title || 'Untitled', artist: track.author || '', start: t, end: t + d });
            }
            t += d;
        }
        const current = this.player.playlistManager.getCurrentTrack();
        const idx = Math.max(0, queue.indexOf(current));
        const media = this.player.isVideo ? this.player.localVideo : this.player.localAudio;
        const globalT = Math.min(t, chapters[idx]?.start + (Number.isFinite(media.currentTime) ? media.currentTime : 0));
        const activeCh = findActive(chapters, globalT);
        return {
            title: activeCh ? activeCh.chapter.title : chapters[idx]?.title,
            artist: activeCh ? activeCh.chapter.artist : chapters[idx]?.artist,
            artworkImg: this.player.albumCoverImg || null,
            chapters,
            currentTime: globalT,
            totalTime: t,
        };
    }

    _startPreviewLoop() {
        const loop = (now) => {
            const modal = document.getElementById('exportModal');
            if (!modal || modal.style.display === 'none') { this._previewRAF = null; return; }
            const canvas = document.getElementById('vcPreview');
            const ctx = canvas.getContext('2d', { alpha: false });
            const state = this._demoState();
            this.composer.setBackground(this._bgImage);
            this.composer.setTheme(this.config.theme, canvas.width, canvas.height);
            this.composer.render(ctx, canvas.width, canvas.height, state, this.config, now / 1000);
            const meta = document.getElementById('vcPreviewMeta');
            const layoutLabels = { side: `Side ${this.config.vinylSide}`, centered: 'Centered', playlist: 'Playlist panel', minimal: 'Minimal' };
            meta.textContent = `${this.config.theme.emoji} ${this.config.theme.name} • ${layoutLabels[this.config.layout] || this.config.layout} • ${this.aspect.label}`;
            this._previewRAF = requestAnimationFrame(loop);
        };
        this._previewRAF = requestAnimationFrame(loop);
    }

    _selectTheme(id) {
        const theme = [...THEMES, ...this.customThemes].find(t => t.id === id);
        if (!theme) return;
        this.config.theme = theme;
        document.getElementById('vcThemeGrid').querySelectorAll('.vc-themecard').forEach(c =>
            c.classList.toggle('selected', c.dataset.id === id));
        this._persistConfig();
    }

    /* ---------------- custom theme editor ---------------- */

    _openEditor(id) {
        this._editingId = id || null;
        const theme = id ? this.customThemes.find(t => t.id === id)
            : newCustomTheme({ name: 'My Theme ' + (this.customThemes.length + 1) });
        this._editorTheme = JSON.parse(JSON.stringify(theme));
        const $ = (x) => document.getElementById(x);
        $('vcTName').value = theme.name;
        $('vcTBgTop').value = theme.colors.bgTop;
        $('vcTBgBottom').value = theme.colors.bgBottom;
        $('vcTAccent').value = theme.colors.accent;
        $('vcTShape').innerHTML = ['circle', 'snowflake', 'leaf', 'petal', 'confetti', 'star', 'heart', 'bubble', 'spark', 'egg', 'flower', 'balloon', 'ghost', 'glow']
            .map(s => `<option value="${s}">${s}</option>`).join('');
        $('vcTShape').value = theme.particle.shape;
        $('vcTMotion').value = theme.particle.motion || 'fall';
        $('vcTColor').value = theme.particle.colors[0];
        $('vcTCount').value = theme.particle.count;
        $('vcTSize').value = theme.particle.size;
        $('vcTSpeed').value = Math.round((theme.particle.speed ?? 1) * 100);
        $('vcTOpacity').value = Math.round((theme.particle.opacity ?? 0.8) * 100);
        $('vcTDrift').value = theme.particle.drift ?? 30;
        $('vcThemeEditor').style.display = 'flex';
        this._editorLoop();
    }

    _editorLoop() {
        const canvas = document.getElementById('vcTEditorPreview');
        if (document.getElementById('vcThemeEditor').style.display === 'none') { this._editorRAF = null; return; }
        const composer = this._editorComposer || (this._editorComposer = new VideoComposer());
        composer.ensureAssets().then(() => {
            const t = performance.now() / 1000;
            composer.setTheme(this._editorTheme, canvas.width, canvas.height, { thumbnail: true });
            composer.render(canvas.getContext('2d', { alpha: false }), canvas.width, canvas.height, this._demoState(), { theme: this._editorTheme, thumbnail: true, elements: { attribution: false } }, t);
        });
        this._editorRAF = requestAnimationFrame(() => this._editorLoop());
    }

    _wireThemeEditor() {
        const $ = (x) => document.getElementById(x);
        const sync = () => {
            this._editorTheme.name = $('vcTName').value || 'My Theme';
            this._editorTheme.colors.bgTop = $('vcTBgTop').value;
            this._editorTheme.colors.bgBottom = $('vcTBgBottom').value;
            this._editorTheme.colors.accent = $('vcTAccent').value;
            this._editorTheme.particle.shape = $('vcTShape').value;
            this._editorTheme.particle.motion = $('vcTMotion').value;
            this._editorTheme.particle.colors = [$('vcTColor').value];
            this._editorTheme.particle.count = parseInt($('vcTCount').value, 10);
            this._editorTheme.particle.size = parseInt($('vcTSize').value, 10);
            this._editorTheme.particle.speed = parseInt($('vcTSpeed').value, 10) / 100;
            this._editorTheme.particle.opacity = parseInt($('vcTOpacity').value, 10) / 100;
            this._editorTheme.particle.drift = parseInt($('vcTDrift').value, 10);
        };
        $('vcThemeEditor').addEventListener('input', sync);
        $('vcTSaveBtn').addEventListener('click', () => {
            sync();
            // Re-read from storage so we never overwrite newer changes.
            const list = loadCustomThemes();
            const i = list.findIndex(t => t.id === this._editorTheme.id);
            if (i >= 0) list[i] = this._editorTheme; else list.push(this._editorTheme);
            this.customThemes = list;
            saveCustomThemes(list);
            this.config.theme = this._editorTheme;
            this._persistConfig();
            this._renderThemeGrid();
            this._notifyLibraryChange();
            $('vcThemeEditor').style.display = 'none';
            if (this._editorRAF) cancelAnimationFrame(this._editorRAF);
        });
        $('vcTDuplicateBtn').addEventListener('click', () => {
            sync();
            this._editorTheme = newCustomTheme({ ...JSON.parse(JSON.stringify(this._editorTheme)), name: this._editorTheme.name + ' copy' });
            $('vcTName').value = this._editorTheme.name;
        });
        $('vcTDeleteBtn').addEventListener('click', () => {
            if (!this._editingId) return;
            this.customThemes = deleteCustomTheme(this._editingId);
            if (this.config.theme && this.config.theme.id === this._editingId) {
                this.config.theme = THEME_MAP.get('midnight');
                this._persistConfig();
            }
            this._renderThemeGrid();
            this._notifyLibraryChange();
            $('vcThemeEditor').style.display = 'none';
        });
        $('vcTResetBtn').addEventListener('click', () => {
            this._editorTheme = newCustomTheme({ id: this._editorTheme.id, name: this._editorTheme.name });
            this._openEditorValues();
        });
        $('vcTCloseBtn').addEventListener('click', () => {
            $('vcThemeEditor').style.display = 'none';
            if (this._editorRAF) cancelAnimationFrame(this._editorRAF);
        });
        $('vcTExportBtn').addEventListener('click', () => {
            sync();
            const blob = new Blob([JSON.stringify(this._editorTheme, null, 2)], { type: 'application/json' });
            const a = document.createElement('a');
            a.href = URL.createObjectURL(blob);
            a.download = `${this._editorTheme.id}.json`;
            a.click();
        });
        $('vcTImportInput').addEventListener('change', async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            try {
                const theme = JSON.parse(await file.text());
                if (!theme.colors || !theme.particle) throw new Error('Not a Vinyl Player theme file');
                theme.id = 'custom-' + Date.now().toString(36);
                theme.custom = true;
                theme.category = 'custom';
                this._editorTheme = theme;
                this._editingId = null;
                this._openEditorValues();
            } catch (err) {
                this.player.showNotification('Import failed: ' + err.message, 'error');
            }
            e.target.value = '';
        });
    }

    _openEditorValues() {
        const t = this._editorTheme;
        const $ = (x) => document.getElementById(x);
        $('vcTName').value = t.name;
        $('vcTBgTop').value = t.colors.bgTop;
        $('vcTBgBottom').value = t.colors.bgBottom;
        $('vcTAccent').value = t.colors.accent;
        $('vcTShape').value = t.particle.shape;
        $('vcTMotion').value = t.particle.motion || 'fall';
        $('vcTColor').value = t.particle.colors[0];
        $('vcTCount').value = t.particle.count;
        $('vcTSize').value = t.particle.size;
        $('vcTSpeed').value = Math.round((t.particle.speed ?? 1) * 100);
        $('vcTOpacity').value = Math.round((t.particle.opacity ?? 0.8) * 100);
        $('vcTDrift').value = t.particle.drift ?? 30;
    }

    _esc(s) {
        return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
}

/* ---------------- playlist -> chapter state ---------------- */

/**
 * Build the export timeline state from the playlist:
 * chapters = one entry per track with cumulative start/end on the global
 * timeline, so "current time" and timestamps refer to the exported video.
 */
export function buildPlaylistState(player, currentTimeOverride = null) {
    const queue = player.playlistManager.queue;
    const chapters = [];
    let t = 0;
    const internal = (queue.length === 1 && player.chapters?.length > 1) ? player.chapters : null;
    for (const track of queue) {
        const duration = Number(track.duration) || 0;
        if (internal) {
            internal.forEach((ch, ci) => {
                chapters.push({
                    title: ch.title || `Chapter ${ci + 1}`,
                    artist: track.artist || track.author || '',
                    start: t + Number(ch.startSeconds || 0),
                    end: t + (ci + 1 < internal.length ? Number(internal[ci + 1].startSeconds || 0) : duration),
                    track,
                });
            });
            t += duration;
        } else if (duration > 0) {
            chapters.push({
                title: track.title || 'Untitled',
                artist: track.author || '',
                start: t,
                end: t + duration,
                track,
            });
            t += duration;
        }
    }
    const total = t;
    const currentIdx = Math.max(0, queue.findIndex(tr => tr === player.playlistManager.getCurrentTrack()));
    let current;
    if (currentTimeOverride != null) current = currentTimeOverride;
    else {
        const media = player.isVideo ? player.localVideo : player.localAudio;
        current = chapters[currentIdx] ? chapters[currentIdx].start + (Number.isFinite(media.currentTime) ? media.currentTime : 0) : 0;
    }
    const activeChapter = findActive(chapters, Math.min(current, total || 0));
    const active = activeChapter ? activeChapter.index : -1;
    return {
        title: chapters[active] ? chapters[active].title : 'Song Title',
        artist: chapters[active] ? chapters[active].artist : '',
        artworkImg: player.albumCoverImg || null,
        chapters,
        currentTime: Math.min(current, total || 0),
        totalTime: total,
    };
}
