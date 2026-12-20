/**
 * Shared theme library for the Vinyl Player video creator.
 *
 * A theme is plain JSON so the SAME format drives the on-page preview and the
 * video generator (browser + notebook):
 *
 * {
 *   id, name, emoji, category, group,
 *   colors: { bgTop, bgBottom, accent, text },
 *   particle: { shape, motion, count, size, speed, opacity, drift, direction, colors, ... },
 *   custom?: true        // user-created themes
 * }
 *
 * Particle shapes available in ParticleEngine:
 *   circle, snowflake, leaf, petal, confetti, star, heart, bubble, spark,
 *   egg, flower, balloon, ghost, glow, emoji (with glyph)
 * Motions: fall, rise, drift (fog), twinkle (stars), burst (fireworks),
 *          float, flicker (embers/candles)
 */

const P = (over = {}) => Object.assign({
    shape: 'circle', motion: 'fall', count: 70, size: 6, speed: 1,
    opacity: 0.85, drift: 30, direction: 'down', colors: ['#ffffff'],
}, over);

export const CATEGORIES = [
    { id: 'all', label: 'All themes' },
    { id: 'christmas', label: 'Christmas & Winter' },
    { id: 'halloween', label: 'Halloween' },
    { id: 'newyear', label: 'New Year' },
    { id: 'valentine', label: "Valentine's Day" },
    { id: 'easter', label: 'Easter & Spring' },
    { id: 'autumn', label: 'Thanksgiving & Autumn' },
    { id: 'birthday', label: 'Birthday' },
    { id: 'celebration', label: 'Celebrations' },
    { id: 'world', label: 'World Festivals' },
    { id: 'aesthetic', label: 'Aesthetic' },
    { id: 'custom', label: 'My Themes' },
    { id: 'favorites', label: 'Favourites' },
];

function T(id, name, emoji, category, bgTop, bgBottom, accent, particle, tags = '') {
    return {
        id, name, emoji, category,
        colors: { bgTop, bgBottom, accent, text: '#f5f8ff' },
        particle,
        tags,
    };
}

const SNOW = (colors = ['#ffffff', '#cfe4ff'], count = 70, size = 5) =>
    P({ shape: 'snowflake', motion: 'fall', count, size, speed: 1, opacity: 0.8, drift: 26, colors });

export const THEMES = [
    // ---------- Christmas & Winter (10) ----------
    T('classic-christmas', 'Classic Christmas', '🎄', 'christmas', '#681d28', '#210b16', '#ffd166', SNOW(['#ffffff', '#cfe4ff']), 'christmas snow'),
    T('christmas-fireplace', 'Christmas Fireplace', '🔥', 'christmas', '#3a120c', '#160607', '#ffb347', P({ shape: 'glow', motion: 'flicker', count: 26, size: 14, speed: 0.7, opacity: 0.5, colors: ['#ff9a3d', '#ffd166', '#ff5d3d'] }), 'christmas fire cozy'),
    T('winter-wonderland', 'Winter Wonderland', '❄️', 'christmas', '#123a5c', '#071622', '#9fd7ff', SNOW(['#ffffff', '#bfe3ff', '#9fd7ff'], 110, 6), 'winter snow ice'),
    T('santas-workshop', "Santa's Workshop", '🛠️', 'christmas', '#4a2410', '#180c06', '#ffd166', P({ shape: 'snowflake', motion: 'fall', count: 40, size: 5, speed: 1.1, colors: ['#ffffff'], drift: 18 }), 'christmas festive lights'),
    T('christmas-eve', 'Christmas Eve', '🌙', 'christmas', '#0d1e3c', '#060a18', '#cfe0ff', P({ shape: 'star', motion: 'twinkle', count: 46, size: 9, opacity: 0.9, colors: ['#ffffff', '#ffe9a8'] }), 'night stars snow'),
    T('gingerbread-christmas', 'Gingerbread Christmas', '🍪', 'christmas', '#4a2611', '#1c0d06', '#ffb37b', P({ shape: 'emoji', glyph: '🍪', motion: 'fall', count: 22, size: 9, speed: 0.9, opacity: 0.9 }), 'gingerbread cookie'),
    T('candy-cane-christmas', 'Candy Cane Christmas', '🍬', 'christmas', '#4c1220', '#180711', '#ff6b8a', P({ shape: 'emoji', glyph: '🍬', motion: 'fall', count: 24, size: 10, speed: 0.9, colors: ['#ff6b8a', '#ffffff'] }), 'candy sweet'),
    T('golden-christmas', 'Golden Christmas', '✨', 'christmas', '#3d2a08', '#150e04', '#ffd166', SNOW(['#ffd166', '#ffe9a8', '#ffffff'], 80, 6), 'gold luxury snow'),
    T('blue-christmas', 'Blue Christmas', '🩵', 'christmas', '#0d2648', '#050b18', '#7fb8ff', SNOW(['#bfe3ff', '#7fb8ff', '#ffffff'], 90, 5), 'blue snow'),
    T('christmas-village', 'Christmas Village', '🏘️', 'christmas', '#14324e', '#0a1526', '#ffcf7a', P({ shape: 'snowflake', motion: 'fall', count: 85, size: 5, speed: 0.85, colors: ['#ffffff', '#dbeaff'], drift: 34 }), 'village snow windows'),

    // ---------- Halloween (8) ----------
    T('classic-halloween', 'Classic Halloween', '🎃', 'halloween', '#4a2410', '#170a06', '#ff9a3d', P({ shape: 'leaf', motion: 'fall', count: 55, size: 10, speed: 1, colors: ['#c96a1e', '#8a4b12', '#e08a2e'] }), 'halloween leaves'),
    T('haunted-house', 'Haunted House', '🏚️', 'halloween', '#1c2430', '#0a0e14', '#9fb4cc', P({ shape: 'circle', motion: 'drift', count: 16, size: 12, speed: 0.6, opacity: 0.3, colors: ['#8fa3bd', '#6c7f96'] }), 'fog haunted'),
    T('pumpkin-night', 'Pumpkin Night', '🎃', 'halloween', '#3d1c0a', '#120704', '#ff8a2e', P({ shape: 'emoji', glyph: '🎃', motion: 'fall', count: 16, size: 12, speed: 0.85, opacity: 0.9 }), 'pumpkin halloween'),
    T('gothic-halloween', 'Gothic Halloween', '🖤', 'halloween', '#20141f', '#0a060c', '#b48ae0', P({ shape: 'circle', motion: 'drift', count: 20, size: 10, speed: 0.5, opacity: 0.22, colors: ['#3a2a44', '#241830'] }), 'gothic mist dark'),
    T('witching-hour', 'Witching Hour', '🧙', 'halloween', '#123a2a', '#050f0b', '#7fe3a0', P({ shape: 'spark', motion: 'float', count: 42, size: 8, speed: 0.9, opacity: 0.75, colors: ['#7fe3a0', '#d3ffe6', '#ffe97f'] }), 'witch magic sparks'),
    T('spiderweb-halloween', 'Spiderweb Halloween', '🕸️', 'halloween', '#14181f', '#06080c', '#aebdcf', P({ shape: 'emoji', glyph: '🕸️', motion: 'drift', count: 12, size: 9, speed: 0.4, opacity: 0.5 }), 'spider web'),
    T('ghost-parade', 'Ghost Parade', '👻', 'halloween', '#1a2030', '#0a0c14', '#d5e4ff', P({ shape: 'ghost', motion: 'float', count: 18, size: 16, speed: 0.8, opacity: 0.5, colors: ['#e8f0ff', '#c3d4f0'] }), 'ghost float'),
    T('vampire-night', 'Vampire Night', '🧛', 'halloween', '#2a0a10', '#0d0407', '#ff5d5d', P({ shape: 'circle', motion: 'fall', count: 50, size: 5, speed: 1, opacity: 0.7, colors: ['#ff5d5d', '#8a1f2f', '#4a0d16'] }), 'vampire blood dark'),

    // ---------- New Year (5) ----------
    T('new-years-eve', "New Year's Eve", '🎆', 'newyear', '#0d1e3c', '#050a18', '#ffd166', P({ shape: 'circle', motion: 'burst', count: 70, size: 4, opacity: 0.9, interval: 2.2, colors: ['#ffd166', '#ff6b8a', '#7fb8ff', '#7fe3a0'] }), 'fireworks nye'),
    T('midnight-celebration', 'Midnight Celebration', '🥂', 'newyear', '#160d24', '#080510', '#ffd166', P({ shape: 'confetti', motion: 'fall', count: 80, size: 8, speed: 1.2, colors: ['#ffd166', '#ffffff', '#ff6b8a', '#7fb8ff'] }), 'confetti celebration'),
    T('golden-countdown', 'Golden Countdown', '⏳', 'newyear', '#2e2208', '#0f0a03', '#ffd166', P({ shape: 'circle', motion: 'fall', count: 90, size: 4, speed: 1.1, opacity: 0.85, colors: ['#ffd166', '#ffe9a8', '#c99a2e'] }), 'gold countdown glitter'),
    T('neon-new-year', 'Neon New Year', '🌈', 'newyear', '#0a0a1c', '#04040c', '#00e5ff', P({ shape: 'spark', motion: 'float', count: 40, size: 9, speed: 1, opacity: 0.8, colors: ['#00e5ff', '#ff00e5', '#e5ff00'] }), 'neon glow cyber'),
    T('celebration', 'Celebration', '🎉', 'newyear', '#1c1440', '#0a0718', '#c9a8ff', P({ shape: 'bubble', motion: 'rise', count: 40, size: 9, speed: 0.9, opacity: 0.5, colors: ['#c9a8ff', '#ffffff', '#9fd7ff'] }), 'bubbles party'),

    // ---------- Valentine's Day (5) ----------
    T('classic-valentines', "Classic Valentine's", '💖', 'valentine', '#4a0d1e', '#180510', '#ff6b8a', P({ shape: 'heart', motion: 'rise', count: 34, size: 14, speed: 0.8, opacity: 0.75, colors: ['#ff6b8a', '#ff9ab0', '#e03a5e'] }), 'valentine hearts love'),
    T('dark-romance', 'Dark Romance', '🌹', 'valentine', '#20060e', '#0a0206', '#e03a5e', P({ shape: 'heart', motion: 'rise', count: 22, size: 11, speed: 0.6, opacity: 0.45, colors: ['#8a1f3a', '#5c1226', '#e03a5e'] }), 'dark romance moody'),
    T('rose-garden', 'Rose Garden', '🌺', 'valentine', '#3a1020', '#140610', '#ff8aa8', P({ shape: 'petal', motion: 'fall', count: 60, size: 9, speed: 0.95, colors: ['#ff8aa8', '#e0557e', '#ffd0dd'] }), 'rose petals garden'),
    T('pink-romance', 'Pink Romance', '🩷', 'valentine', '#4a2038', '#1c0c16', '#ffb0d0', P({ shape: 'heart', motion: 'rise', count: 26, size: 12, speed: 0.8, opacity: 0.6, colors: ['#ffb0d0', '#ffd9e8', '#ff6bb0'] }), 'pink glow'),
    T('love-letters', 'Love Letters', '💌', 'valentine', '#3c2438', '#140a12', '#ffd9e8', P({ shape: 'emoji', glyph: '💌', motion: 'float', count: 14, size: 11, speed: 0.7, opacity: 0.85 }), 'letters romance'),

    // ---------- Easter & Spring (5) ----------
    T('easter-eggs', 'Easter Eggs', '🥚', 'easter', '#204a3c', '#0a1a14', '#a8e6a3', P({ shape: 'egg', motion: 'fall', count: 24, size: 10, speed: 0.85, colors: ['#f5c6e0', '#c6e8f5', '#fff3b0', '#c9f0c8'] }), 'easter eggs spring'),
    T('easter-garden', 'Easter Garden', '🌷', 'easter', '#2e4a2a', '#101a0e', '#ffd166', P({ shape: 'flower', motion: 'fall', count: 30, size: 10, speed: 0.8, colors: ['#ff9ab0', '#ffd166', '#c9a8ff', '#ffffff'] }), 'garden flowers'),
    T('bunny-easter', 'Bunny Easter', '🐰', 'easter', '#2e4a44', '#101a18', '#ffd9e8', P({ shape: 'emoji', glyph: '🐰', motion: 'float', count: 12, size: 11, speed: 0.6, opacity: 0.85 }), 'bunny cute'),
    T('spring-blossom', 'Spring Blossom', '🌸', 'easter', '#3c5c34', '#161f12', '#ffb7d5', P({ shape: 'flower', motion: 'fall', count: 40, size: 9, speed: 0.85, colors: ['#ffb7d5', '#ffd9e8', '#ffffff'] }), 'blossom flowers spring'),
    T('cherry-blossom', 'Cherry Blossom', '🌸', 'easter', '#48344a', '#1a121c', '#ffc2dd', P({ shape: 'petal', motion: 'fall', count: 65, size: 8, speed: 0.75, drift: 42, colors: ['#ffc2dd', '#ff9ec6', '#ffe4ee'] }), 'cherry sakura japan'),

    // ---------- Thanksgiving & Autumn (5) ----------
    T('thanksgiving-feast', 'Thanksgiving Feast', '🦃', 'autumn', '#4a2c14', '#1a0f06', '#ffb347', P({ shape: 'leaf', motion: 'fall', count: 50, size: 10, speed: 1, colors: ['#c96a1e', '#a34d16', '#e09a3e'] }), 'thanksgiving autumn'),
    T('harvest-festival', 'Harvest Festival', '🌾', 'autumn', '#4a3414', '#1a1206', '#ffd166', P({ shape: 'circle', motion: 'drift', count: 30, size: 7, speed: 0.7, opacity: 0.4, colors: ['#ffd166', '#e09a3e', '#c9761e'] }), 'harvest warm'),
    T('autumn-gold', 'Autumn Gold', '🍂', 'autumn', '#4a2810', '#180c05', '#ffb347', P({ shape: 'leaf', motion: 'fall', count: 65, size: 9, speed: 1.1, drift: 40, colors: ['#ffb347', '#e08a2e', '#ffe0a8'] }), 'autumn leaves gold'),
    T('thanksgiving-turkey', 'Thanksgiving Turkey', '🦃', 'autumn', '#3c2410', '#140c05', '#ff9a5d', P({ shape: 'emoji', glyph: '🦃', motion: 'fall', count: 10, size: 12, speed: 0.7, opacity: 0.9 }), 'turkey thanksgiving'),
    T('pumpkin-harvest', 'Pumpkin Harvest', '🎃', 'autumn', '#3e2008', '#150a03', '#ff9a3d', P({ shape: 'emoji', glyph: '🎃', motion: 'fall', count: 12, size: 11, speed: 0.8, opacity: 0.85 }), 'pumpkin autumn'),

    // ---------- Birthday (5) ----------
    T('birthday-cake', 'Birthday Cake', '🎂', 'birthday', '#3c2050', '#140a1c', '#ff9ad5', P({ shape: 'emoji', glyph: '🎂', motion: 'drift', count: 8, size: 14, speed: 0.4, opacity: 0.9 }), 'cake candles birthday'),
    T('birthday-party', 'Birthday Party', '🥳', 'birthday', '#2a1a4a', '#100a1c', '#ffd166', P({ shape: 'confetti', motion: 'fall', count: 95, size: 8, speed: 1.3, colors: ['#ff6b8a', '#ffd166', '#7fb8ff', '#7fe3a0', '#c9a8ff'] }), 'confetti party birthday'),
    T('golden-birthday', 'Golden Birthday', '🏆', 'birthday', '#332608', '#120d03', '#ffd166', P({ shape: 'circle', motion: 'fall', count: 80, size: 4, speed: 1.15, opacity: 0.9, colors: ['#ffd166', '#ffe9a8', '#b8860b'] }), 'gold glitter birthday'),
    T('balloon-celebration', 'Balloon Celebration', '🎈', 'birthday', '#2c1a44', '#100a18', '#ff8ab0', P({ shape: 'balloon', motion: 'rise', count: 22, size: 16, speed: 0.55, opacity: 0.85, colors: ['#ff8ab0', '#8ab0ff', '#ffd166', '#8affc4'] }), 'balloons birthday'),
    T('candlelight-birthday', 'Candlelight Birthday', '🕯️', 'birthday', '#3a2410', '#140c05', '#ffcf7a', P({ shape: 'glow', motion: 'flicker', count: 24, size: 12, speed: 0.6, opacity: 0.45, colors: ['#ffcf7a', '#ff9a3d'] }), 'candles glow'),

    // ---------- Other celebrations (7) ----------
    T('independence-day', 'Independence Day', '🇺🇸', 'celebration', '#12203c', '#060a14', '#ff5d5d', P({ shape: 'circle', motion: 'burst', count: 80, size: 4, opacity: 0.9, interval: 2, colors: ['#ff5d5d', '#ffffff', '#5d8aff'] }), 'fireworks usa july4'),
    T('summer-paradise', 'Summer Paradise', '🌺', 'celebration', '#1a4a5c', '#0a1a20', '#ffd166', P({ shape: 'flower', motion: 'drift', count: 26, size: 10, speed: 0.6, colors: ['#ff8a5d', '#ffd166', '#ff6bb0'] }), 'summer tropical'),
    T('beach-party', 'Beach Party', '🏖️', 'celebration', '#145c5c', '#082020', '#7fe3d0', P({ shape: 'bubble', motion: 'rise', count: 45, size: 9, speed: 1, opacity: 0.5, colors: ['#7fe3d0', '#ffffff', '#9fd7ff'] }), 'beach bubbles'),
    T('music-festival', 'Music Festival', '🎤', 'celebration', '#1a1030', '#0a0616', '#00e5ff', P({ shape: 'spark', motion: 'rise', count: 55, size: 8, speed: 1.2, opacity: 0.75, colors: ['#00e5ff', '#ff00e5', '#ffe600', '#7fff5d'] }), 'concert lights'),
    T('graduation-celebration', 'Graduation Celebration', '🎓', 'celebration', '#14203c', '#080c16', '#ffd166', P({ shape: 'emoji', glyph: '🎓', motion: 'fall', count: 12, size: 11, speed: 0.8, opacity: 0.9 }), 'graduation caps'),
    T('wedding-celebration', 'Wedding Celebration', '💍', 'celebration', '#3c3444', '#16121c', '#f0e6ff', P({ shape: 'petal', motion: 'fall', count: 55, size: 9, speed: 0.8, colors: ['#f0e6ff', '#ffe4f0', '#e0d0ff'] }), 'wedding petals'),
    T('new-beginnings', 'New Beginnings', '🌱', 'celebration', '#123a30', '#060f0c', '#a8e6a3', P({ shape: 'star', motion: 'twinkle', count: 40, size: 8, opacity: 0.85, colors: ['#a8e6a3', '#ffffff', '#d3ffe6'] }), 'stars growth'),

    // ---------- World festivals (10) ----------
    T('diwali-lights', 'Diwali Lights', '🪔', 'world', '#3c1808', '#140a03', '#ffb347', P({ shape: 'glow', motion: 'flicker', count: 30, size: 11, speed: 0.7, opacity: 0.55, colors: ['#ffb347', '#ff6b3d', '#ffd166'] }), 'diwali india lamps'),
    T('lunar-new-year', 'Lunar New Year', '🧧', 'world', '#5c0e12', '#1c0507', '#ffd166', P({ shape: 'confetti', motion: 'fall', count: 70, size: 8, speed: 1.1, colors: ['#ffd166', '#ff5d5d', '#ffe9a8'] }), 'chinese lunar new year red gold'),
    T('hanukkah-lights', 'Hanukkah Lights', '🕎', 'world', '#12244c', '#060a18', '#7fd0ff', P({ shape: 'glow', motion: 'flicker', count: 22, size: 12, speed: 0.5, opacity: 0.5, colors: ['#7fd0ff', '#ffffff'] }), 'hanukkah menorah'),
    T('eid-nights', 'Eid Nights', '🌙', 'world', '#12303c', '#06121a', '#7fe3c4', P({ shape: 'star', motion: 'twinkle', count: 44, size: 8, opacity: 0.85, colors: ['#7fe3c4', '#ffffff', '#ffe9a8'] }), 'eid ramadan islam'),
    T('carnival-rio', 'Carnival Rio', '🥁', 'world', '#3c1054', '#140618', '#ffd166', P({ shape: 'confetti', motion: 'fall', count: 95, size: 8, speed: 1.35, colors: ['#ffd166', '#00e5ff', '#ff5da8', '#7fff5d'] }), 'brazil carnival rio'),
    T('kwanzaa-unity', 'Kwanzaa Unity', '🕯️', 'world', '#2c1410', '#100705', '#ff5d5d', P({ shape: 'glow', motion: 'flicker', count: 18, size: 11, speed: 0.5, opacity: 0.5, colors: ['#ff5d5d', '#3d2b1f', '#ffd166'] }), 'kwanzaa africa'),
    T('st-patricks', "St Patrick's Day", '☘️', 'world', '#0e3c1c', '#04160a', '#7fe3a0', P({ shape: 'emoji', glyph: '☘️', motion: 'fall', count: 26, size: 9, speed: 0.85, opacity: 0.9 }), 'ireland irish clover'),
    T('oktoberfest', 'Oktoberfest', '🍺', 'world', '#2c3410', '#101404', '#ffd166', P({ shape: 'emoji', glyph: '🍺', motion: 'float', count: 10, size: 12, speed: 0.55, opacity: 0.85 }), 'germany bavaria beer'),
    T('day-of-the-dead', 'Day of the Dead', '💀', 'world', '#2c0e3c', '#100518', '#ff8ad0', P({ shape: 'emoji', glyph: '💀', motion: 'float', count: 12, size: 10, speed: 0.6, opacity: 0.85 }), 'mexico dia de muertos'),
    T('songkran-splash', 'Songkran Splash', '💦', 'world', '#0e3c54', '#05161c', '#7fd0ff', P({ shape: 'bubble', motion: 'rise', count: 55, size: 8, speed: 1.1, opacity: 0.5, colors: ['#7fd0ff', '#ffffff', '#b0e8ff'] }), 'thailand water festival'),

    // ---------- Aesthetic / general (5) ----------
    T('midnight', 'Midnight', '🌌', 'aesthetic', '#132b4d', '#090f1d', '#75e6a8', P({ shape: 'star', motion: 'twinkle', count: 42, size: 7, opacity: 0.8, colors: ['#ffffff', '#9fd7ff'] }), 'default night stars'),
    T('ocean', 'Ocean', '🌊', 'aesthetic', '#12466a', '#071622', '#73d2ff', P({ shape: 'bubble', motion: 'rise', count: 40, size: 8, speed: 0.9, opacity: 0.45, colors: ['#73d2ff', '#b0e8ff', '#ffffff'] }), 'ocean water'),
    T('northern-lights', 'Northern Lights', '🌠', 'aesthetic', '#0a2e3c', '#040e14', '#7fffd4', P({ shape: 'spark', motion: 'float', count: 36, size: 8, speed: 0.7, opacity: 0.6, colors: ['#7fffd4', '#8ab0ff', '#c98aff'] }), 'aurora arctic'),
    T('velvet-jazz', 'Velvet Jazz', '🎷', 'aesthetic', '#2c1020', '#100610', '#ffb347', P({ shape: 'circle', motion: 'drift', count: 24, size: 6, speed: 0.5, opacity: 0.3, colors: ['#ffb347', '#8a5a2e'] }), 'jazz lounge warm'),
    T('pure-white', 'Pure White', '🤍', 'aesthetic', '#2a2e38', '#0e1014', '#ffffff', P({ shape: 'circle', motion: 'fall', count: 40, size: 4, speed: 0.8, opacity: 0.5, colors: ['#ffffff'] }), 'minimal clean'),
];

export const THEME_MAP = new Map(THEMES.map(t => [t.id, t]));

/* ---------------- Custom theme store (localStorage) ---------------- */

const STORAGE_KEY = 'vinylPlayerCustomThemes';
const FAV_KEY = 'vinylPlayerFavoriteThemes';

export const DEFAULT_ELEMENTS = {
    collectionTitle: false, songTitle: true, artist: true, artwork: true,
    chapterNumber: true, chapterTitle: true, chapterTimestamps: true,
    chapterList: true, currentTime: true, totalTime: true,
    progressBar: true, vinyl: true, tonearm: true,
    lyrics: false,   // sing-along line in exported video — opt-in per export
    animations: true, attribution: false,   // attribution OFF by default
};

export function newCustomTheme(base = {}) {
    return Object.assign({
        id: 'custom-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7),
        name: 'My Theme',
        emoji: '🎨',
        category: 'custom',
        custom: true,
        colors: { bgTop: '#1a2450', bgBottom: '#0a0e1c', accent: '#7fb8ff', text: '#f5f8ff' },
        particle: P({ shape: 'circle', motion: 'fall', count: 60, size: 6, speed: 1, opacity: 0.8, colors: ['#7fb8ff'] }),
    }, base);
}

export function loadCustomThemes() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        const list = raw ? JSON.parse(raw) : [];
        return Array.isArray(list) ? list.filter(t => t && t.id && t.colors) : [];
    } catch { return []; }
}

export function saveCustomThemes(list) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); } catch { /* storage full */ }
}

export function upsertCustomTheme(theme) {
    const list = loadCustomThemes();
    const i = list.findIndex(t => t.id === theme.id);
    if (i >= 0) list[i] = theme; else list.push(theme);
    saveCustomThemes(list);
    return list;
}

export function deleteCustomTheme(id) {
    const list = loadCustomThemes().filter(t => t.id !== id);
    saveCustomThemes(list);
    return list;
}

export function loadFavorites() {
    try { return new Set(JSON.parse(localStorage.getItem(FAV_KEY) || '[]')); } catch { return new Set(); }
}

export function saveFavorites(set) {
    try { localStorage.setItem(FAV_KEY, JSON.stringify([...set])); } catch { /* ignore */ }
}
