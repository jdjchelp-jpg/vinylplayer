/**
 * ParticleEngine — one reusable, deterministic particle renderer for all themes.
 *
 * Design goals (see Phase 6 of the video-creator spec):
 *  - A single engine serves every theme. Themes only supply a small spec:
 *      { shape, glyph, motion, count, size, speed, opacity, direction, drift, colors }
 *  - Fully deterministic: every particle's position is a pure function of time.
 *    Preview and exported video therefore render identically, and frame-by-frame
 *    (faster-than-realtime) export works without simulation state.
 *  - Zero per-frame allocations: all per-particle constants are computed once in
 *    configure(); draw() only reads them.
 *  - Bounded memory: particle count is capped.
 */

const MAX_PARTICLES = 400;

// Small deterministic hash -> [0,1)
function hash01(n) {
    let x = (n | 0) * 2654435761;
    x = (x ^ (x >>> 13)) * 1274126177;
    x = x ^ (x >>> 16);
    return (x >>> 0) / 4294967296;
}

export class ParticleEngine {
    constructor() {
        this.spec = null;
        this.parts = [];
        this.width = 0;
        this.height = 0;
    }

    /** @param {object} spec theme particle spec (may be null/empty) */
    configure(spec, width, height) {
        this.width = width;
        this.height = height;
        this.spec = spec || null;
        this.parts = [];
        if (!spec || !spec.shape || !spec.count) return;
        const count = Math.min(MAX_PARTICLES, Math.max(1, Math.round(spec.count)));
        for (let i = 0; i < count; i++) {
            const s = hash01(i * 7 + 13) , s2 = hash01(i * 31 + 7), s3 = hash01(i * 101 + 3), s4 = hash01(i * 211 + 1);
            const jitter = 0.55 + s4 * 0.9; // size/speed jitter
            this.parts.push({
                x0: s,                       // normalized base X
                y0: s2,                      // normalized base Y / phase offset
                speed: (spec.speed ?? 1) * jitter * (spec.movement === 'burst' ? 1 : 1),
                size: (spec.size ?? 6) * (0.6 + s3 * 0.9),
                phase: s3 * Math.PI * 2,
                alpha: (spec.opacity ?? 0.85) * (0.55 + s4 * 0.45),
                color: spec.colors ? spec.colors[i % spec.colors.length] : '#ffffff',
                rot: s * Math.PI * 2,
                rotSpeed: (s2 - 0.5) * 2.4,
                // firework ballistic params
                angle: s * Math.PI * 2,
                vel: (0.16 + s2 * 0.16),
            });
        }
    }

    resize(width, height) {
        this.width = width;
        this.height = height;
    }

    /** Draw the particle layer at time `t` (seconds on the exported timeline). */
    draw(ctx, t) {
        if (!this.spec || !this.parts.length) return;
        const spec = this.spec;
        const w = this.width, h = this.height;
        const motion = spec.motion || 'fall';
        const direction = spec.direction || 'down'; // down | up | horizontal
        const drift = (spec.drift ?? 30);
        const speedScale = h * 0.055; // base pixels/second factor
        const dirSign = direction === 'up' ? -1 : 1;

        ctx.save();
        for (let i = 0; i < this.parts.length; i++) {
            const p = this.parts[i];
            let x, y, alpha = p.alpha, size = p.size, rot = p.rot, visible = true;

            switch (motion) {
                case 'fall': {
                    y = ((p.y0 + t * p.speed * 0.06 * dirSign) % 1 + 1) % 1 * h;
                    x = (p.x0 * w + Math.sin(t * 0.8 + p.phase) * drift + w) % w;
                    rot = p.rot + t * p.rotSpeed;
                    break;
                }
                case 'rise': {
                    y = (((p.y0 - t * p.speed * 0.05) % 1) + 1) % 1 * h;
                    x = (p.x0 * w + Math.sin(t * 0.7 + p.phase) * drift + w) % w;
                    rot = p.rot + t * p.rotSpeed * 0.5;
                    break;
                }
                case 'drift': { // fog / mist — slow horizontal, gentle vertical bob
                    x = ((p.x0 + t * p.speed * 0.012) % 1) * (w + 200) - 100;
                    y = p.y0 * h + Math.sin(t * 0.3 + p.phase) * h * 0.03;
                    size = p.size * 6;
                    alpha = p.alpha * 0.28;
                    break;
                }
                case 'twinkle': { // static stars with pulsing alpha
                    x = p.x0 * w;
                    y = p.y0 * h;
                    alpha = p.alpha * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 2.2 + p.phase)));
                    break;
                }
                case 'burst': { // fireworks — deterministic ballistic bursts
                    const interval = spec.interval ?? 2.4;
                    const burst = Math.floor(t / interval);
                    const tau = t - burst * interval;
                    const life = spec.life ?? 1.6;
                    if (tau >= life) { visible = false; break; }
                    const ox = (0.12 + hash01(burst * 71 + 5) * 0.76) * w;
                    const oy = (0.12 + hash01(burst * 131 + 9) * 0.4) * h;
                    const speed = p.vel * (spec.burstPower ?? 1.15) * Math.min(h, w * 1.2) * 0.9;
                    const g = h * 0.55;
                    x = ox + Math.cos(p.angle) * speed * tau;
                    y = oy + Math.sin(p.angle) * speed * tau + g * tau * tau * 0.5;
                    alpha = p.alpha * Math.max(0, 1 - tau / life);
                    size = p.size * (0.65 + 0.35 * (1 - tau / life));
                    break;
                }
                case 'float': { // gentle wandering (ghosts, letters)
                    x = (p.x0 * w + Math.sin(t * 0.5 + p.phase) * drift * 1.6) % w;
                    y = (((p.y0 - t * p.speed * 0.022) % 1) + 1) % 1 * h;
                    break;
                }
                case 'flicker': { // candlelight / embers — local glow with flicker
                    x = p.x0 * w;
                    y = p.y0 * h - (t * p.speed * 0.01 % 1) * h * 0.02;
                    const fl = 0.75 + 0.25 * Math.sin(t * 9 + p.phase) * Math.sin(t * 3.7 + p.phase * 2);
                    alpha = p.alpha * fl;
                    size = p.size * (0.85 + 0.3 * fl);
                    break;
                }
                default: { // fall
                    y = ((p.y0 + t * p.speed * 0.06) % 1) * h;
                    x = p.x0 * w + Math.sin(t + p.phase) * drift;
                }
            }

            if (!visible || alpha <= 0.02) continue;

            ctx.globalAlpha = Math.min(1, Math.max(0, alpha));
            this._drawShape(ctx, spec, x, y, size, rot, p, t);
        }
        ctx.restore();
    }

    _drawShape(ctx, spec, x, y, size, rot, p, t) {
        const color = p.color;
        switch (spec.shape) {
            case 'circle':
            case 'ember': {
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.arc(x, y, size * 0.5, 0, Math.PI * 2);
                ctx.fill();
                break;
            }
            case 'snowflake': {
                ctx.save();
                ctx.strokeStyle = color;
                ctx.lineWidth = Math.max(1, size * 0.16);
                ctx.translate(x, y);
                ctx.rotate(rot);
                for (let k = 0; k < 3; k++) {
                    ctx.rotate(Math.PI / 3);
                    ctx.beginPath();
                    ctx.moveTo(-size * 0.5, 0);
                    ctx.lineTo(size * 0.5, 0);
                    ctx.stroke();
                }
                ctx.restore();
                break;
            }
            case 'leaf':
            case 'petal': {
                ctx.save();
                ctx.fillStyle = color;
                ctx.translate(x, y);
                ctx.rotate(rot);
                ctx.beginPath();
                ctx.ellipse(0, 0, size * 0.65, size * 0.32, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
                break;
            }
            case 'confetti': {
                ctx.save();
                ctx.fillStyle = color;
                ctx.translate(x, y);
                ctx.rotate(rot);
                ctx.fillRect(-size * 0.5, -size * 0.22, size, size * 0.44);
                ctx.restore();
                break;
            }
            case 'star': {
                ctx.fillStyle = color;
                this._star(ctx, x, y, size * 0.5, size * 0.22, 5, rot);
                break;
            }
            case 'heart': {
                ctx.save();
                ctx.fillStyle = color;
                ctx.translate(x, y);
                ctx.scale(size / 24, size / 24);
                ctx.beginPath();
                ctx.moveTo(0, 6);
                ctx.bezierCurveTo(-12, -6, -6, -18, 0, -10);
                ctx.bezierCurveTo(6, -18, 12, -6, 0, 6);
                ctx.fill();
                ctx.restore();
                break;
            }
            case 'bubble': {
                ctx.strokeStyle = color;
                ctx.lineWidth = Math.max(1, size * 0.1);
                ctx.beginPath();
                ctx.arc(x, y, size * 0.5, 0, Math.PI * 2);
                ctx.stroke();
                break;
            }
            case 'spark': { // magical sparks — short glowing line
                ctx.save();
                ctx.strokeStyle = color;
                ctx.lineWidth = Math.max(1, size * 0.18);
                ctx.translate(x, y);
                ctx.rotate(rot);
                ctx.beginPath();
                ctx.moveTo(-size * 0.6, 0);
                ctx.lineTo(size * 0.6, 0);
                ctx.stroke();
                ctx.restore();
                break;
            }
            case 'egg': {
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.ellipse(x, y, size * 0.38, size * 0.5, rot * 0.3, 0, Math.PI * 2);
                ctx.fill();
                break;
            }
            case 'flower': {
                ctx.fillStyle = color;
                for (let k = 0; k < 5; k++) {
                    const a = rot + k * Math.PI * 2 / 5;
                    ctx.beginPath();
                    ctx.ellipse(x + Math.cos(a) * size * 0.3, y + Math.sin(a) * size * 0.3, size * 0.28, size * 0.16, a, 0, Math.PI * 2);
                    ctx.fill();
                }
                break;
            }
            case 'balloon': {
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.ellipse(x, y, size * 0.34, size * 0.44, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.strokeStyle = color;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.moveTo(x, y + size * 0.44);
                ctx.quadraticCurveTo(x + Math.sin(t + p.phase) * 4, y + size * 0.7, x, y + size * 0.95);
                ctx.stroke();
                break;
            }
            case 'ghost': {
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.arc(x, y - size * 0.12, size * 0.38, Math.PI, 0);
                ctx.lineTo(x + size * 0.38, y + size * 0.3);
                ctx.lineTo(x + size * 0.19, y + size * 0.2);
                ctx.lineTo(x, y + size * 0.3);
                ctx.lineTo(x - size * 0.19, y + size * 0.2);
                ctx.lineTo(x - size * 0.38, y + size * 0.3);
                ctx.closePath();
                ctx.fill();
                break;
            }
            case 'glow': { // soft radial glow (candlelight, neon haze)
                const g = ctx.createRadialGradient(x, y, 0, x, y, size);
                g.addColorStop(0, color);
                g.addColorStop(1, 'rgba(0,0,0,0)');
                ctx.fillStyle = g;
                ctx.beginPath();
                ctx.arc(x, y, size, 0, Math.PI * 2);
                ctx.fill();
                break;
            }
            case 'emoji': {
                ctx.font = `${Math.round(size * 2)}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(spec.glyph || '✦', x, y);
                break;
            }
            default: {
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.arc(x, y, size * 0.5, 0, Math.PI * 2);
                ctx.fill();
            }
        }
    }

    _star(ctx, cx, cy, outer, inner, points, rot) {
        ctx.beginPath();
        for (let i = 0; i < points * 2; i++) {
            const r = i % 2 === 0 ? outer : inner;
            const a = rot + i * Math.PI / points - Math.PI / 2;
            const px = cx + Math.cos(a) * r;
            const py = cy + Math.sin(a) * r;
            if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
    }
}
