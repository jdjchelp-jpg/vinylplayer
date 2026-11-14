/**
 * ThemeLibraryUI — the ONE theme browser shared by the Video Creator and the
 * main Settings. Renders a searchable, categorised grid of theme cards with
 * compact, self-contained thumbnails (VideoComposer thumbnail mode: fixed
 * boundaries, scaled text, no tonearm, no overflowing details).
 *
 * Hosts provide:
 *   onEdit(id)      — open the custom theme editor
 *   onSelect(id)    — a theme card was clicked
 *   selectedId      — highlighted card (the "active" video theme)
 */
import { THEMES, loadCustomThemes, deleteCustomTheme, loadFavorites, saveFavorites } from './themes.js';
import { VideoComposer } from './VideoComposer.js';

export class ThemeLibraryUI {
    constructor({ onEdit, onSelect, onChange } = {}) {
        this.onEdit = onEdit || (() => {});
        this.onSelect = onSelect || (() => {});
        this.onChange = onChange || (() => {});
        this.category = 'all';
        this.search = '';
        this._anims = new Map();
        this._cardComposer = new VideoComposer();
        this._hoverComposer = new VideoComposer();
        this.refresh();
    }

    refresh() {
        this.customThemes = loadCustomThemes();
        this.favorites = loadFavorites();
    }

    themeById(id) {
        return [...THEMES, ...this.customThemes].find(t => t.id === id) || null;
    }

    setSearch(text) {
        this.search = (text || '').toLowerCase();
    }

    setCategory(cat) {
        this.category = cat;
    }

    list() {
        let list = [...THEMES, ...this.customThemes];
        if (this.category === 'favorites') list = list.filter(t => this.favorites.has(t.id));
        else if (this.category === 'custom') list = list.filter(t => t.custom);
        else if (this.category !== 'all') list = list.filter(t => t.category === this.category);
        if (this.search) {
            list = list.filter(t => (t.name + ' ' + (t.tags || '') + ' ' + t.category).toLowerCase().includes(this.search));
        }
        return list;
    }

    toggleFavorite(id) {
        this.favorites.has(id) ? this.favorites.delete(id) : this.favorites.add(id);
        saveFavorites(this.favorites);
        this.onChange();
    }

    deleteTheme(id) {
        this.customThemes = deleteCustomTheme(id);
        this.onChange();
    }

    /** Render categories + cards into a container. Categories row is optional. */
    render(grid, { selectedId, searchInput, catsContainer } = {}) {
        this.refresh();
        if (searchInput && this._wiredSearch !== searchInput) {
            searchInput.addEventListener('input', () => { this.setSearch(searchInput.value); this._renderCards(this._grid, this._selectedId); });
            this._wiredSearch = searchInput;
        }
        if (catsContainer && this._wiredCats !== catsContainer) {
            const CATS = [
                ['all', 'All'], ['christmas', 'Christmas'], ['halloween', 'Halloween'],
                ['newyear', "New Year"], ['valentine', "Valentine's"], ['easter', 'Easter'],
                ['autumn', 'Autumn'], ['birthday', 'Birthday'], ['celebration', 'Celebration'],
                ['world', 'World'], ['aesthetic', 'Aesthetic'],
            ];
            catsContainer.innerHTML = CATS.map(([id, label]) =>
                `<button class="vc-cat ${this.category === id ? 'active' : ''}" data-cat="${id}" type="button">${label}</button>`).join('')
                + `<button class="vc-cat ${this.category === 'favorites' ? 'active' : ''}" data-cat="favorites" type="button">★ Favourites</button>`
                + `<button class="vc-cat ${this.category === 'custom' ? 'active' : ''}" data-cat="custom" type="button">My Themes</button>`;
            catsContainer.onclick = (e) => {
                const btn = e.target.closest('.vc-cat');
                if (!btn) return;
                this.setCategory(btn.dataset.cat);
                catsContainer.querySelectorAll('.vc-cat').forEach(b => b.classList.toggle('active', b === btn));
                this._renderCards(this._grid, this._selectedId);
            };
            this._wiredCats = catsContainer;
        }
        if (this._wiredGrid !== grid) {
            // Card interactions (delegated, wired once per host grid)
            grid.addEventListener('click', (e) => {
                const fav = e.target.closest('.vc-themefav');
                if (fav) { this.toggleFavorite(fav.dataset.id); this._renderCards(this._grid, this._selectedId); return; }
                const edit = e.target.closest('.vc-edit');
                if (edit) { this.onEdit(edit.dataset.id); return; }
                const del = e.target.closest('.vc-del');
                if (del) {
                    if (confirm(`Delete theme "${del.dataset.name}"?`)) {
                        this.deleteTheme(del.dataset.id);
                        this._renderCards(this._grid, this._selectedId);
                    }
                    return;
                }
                const card = e.target.closest('.vc-themecard');
                if (card) this.onSelect(card.dataset.id);
            });
            grid.addEventListener('mouseenter', (e) => {
                const card = e.target.closest('.vc-themecard');
                if (card) this._animateCard(card, true);
            }, true);
            grid.addEventListener('mouseleave', (e) => {
                const card = e.target.closest('.vc-themecard');
                if (card) this._animateCard(card, false);
            }, true);
            this._wiredGrid = grid;
        }
        this._selectedId = selectedId;
        this._grid = grid;
        this._renderCards(grid, selectedId);
    }

    _renderCards(grid, selectedId) {
        this._selectedId = selectedId;
        grid.innerHTML = '';
        const list = this.list();
        if (!list.length) {
            grid.innerHTML = '<div class="vc-empty">No themes match.</div>';
            return;
        }
        const W = 168, H = Math.round(W * 0.56);   // fixed 16:9-ish card, never aspect-dependent
        for (const theme of list) {
            const card = document.createElement('div');
            card.className = 'vc-themecard' + (theme.id === selectedId ? ' selected' : '');
            card.dataset.id = theme.id;
            card.innerHTML = `
                <canvas width="${W}" height="${H}"></canvas>
                <div class="vc-themeinfo">
                    <span class="vc-themename">${theme.emoji} ${ThemeLibraryUI._esc(theme.name)}</span>
                    <span class="vc-themefav ${this.favorites.has(theme.id) ? 'on' : ''}" data-id="${theme.id}" title="Favourite">★</span>
                    ${theme.custom ? `<span class="vc-edit" data-id="${theme.id}" title="Edit">✎</span><span class="vc-del" data-id="${theme.id}" data-name="${ThemeLibraryUI._esc(theme.name)}" title="Delete">✕</span>` : ''}
                </div>`;
            grid.appendChild(card);
            this._paintThumb(card.querySelector('canvas'), theme);
        }
    }

    _paintThumb(canvas, theme) {
        const composer = this._cardComposer;
        composer.ensureAssets().then(() => {
            composer.setTheme(theme, canvas.width, canvas.height, { thumbnail: true });
            composer.render(canvas.getContext('2d', { alpha: false }), canvas.width, canvas.height, ThemeLibraryUI.demoState(), { theme, thumbnail: true, elements: { attribution: false } }, 2.5);
        });
    }

    _animateCard(card, on) {
        const id = card.dataset.id;
        if (on) {
            if (this._anims.has(id)) return;
            const canvas = card.querySelector('canvas');
            const theme = this.themeById(id);
            if (!theme) return;
            const composer = this._hoverComposer;
            let raf;
            const loop = (now) => {
                if (!card.isConnected) { cancelAnimationFrame(raf); this._anims.delete(id); return; }
                composer.ensureAssets().then(() => {
                    composer.setTheme(theme, canvas.width, canvas.height, { thumbnail: true });
                    composer.render(canvas.getContext('2d', { alpha: false }), canvas.width, canvas.height, ThemeLibraryUI.demoState(), { theme, thumbnail: true, elements: { attribution: false } }, now / 1000);
                });
                raf = requestAnimationFrame(loop);
            };
            raf = requestAnimationFrame(loop);
            this._anims.set(id, raf);
        } else {
            const raf = this._anims.get(id);
            if (raf) { cancelAnimationFrame(raf); this._anims.delete(id); }
            const theme = this.themeById(id);
            if (theme) this._paintThumb(card.querySelector('canvas'), theme);
        }
    }

    static demoState() {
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

    static _esc(s) {
        return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
}
