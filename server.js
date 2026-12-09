/**
 * Tiny dev server with Cross-Origin Opener/Embedder Policy headers so the
 * page is cross-origin isolated. That gives FFmpeg-wasm access to
 * SharedArrayBuffer (required by multithreaded cores and needed for best
 * performance). COEP uses `credentialless` so cross-origin subresources
 * (e.g. Google Fonts) keep loading without CORP headers.
 *
 * Drop-in replacement for `npx http-server . -p 8080 -c-1 -o`:
 *   npm run dev   ->  http://127.0.0.1:8080
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');

const PORT = process.env.PORT || 8080;
const ROOT = __dirname;

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.webmanifest': 'application/manifest+json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.wasm': 'application/wasm',
    '.map': 'application/json; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.xml': 'application/xml; charset=utf-8',
    '.mp3': 'audio/mpeg',
    '.m4a': 'audio/mp4',
    '.m4b': 'audio/mp4',
    '.mp4': 'video/mp4',
    '.m4v': 'video/mp4',
    '.webm': 'video/webm',
    '.ogg': 'audio/ogg',
    '.oga': 'audio/ogg',
    '.ogv': 'video/ogg',
    '.opus': 'audio/opus',
    '.wav': 'audio/wav',
    '.flac': 'audio/flac',
    '.aac': 'audio/aac',
};

function send(res, status, body, headers = {}) {
    res.writeHead(status, headers);
    res.end(body);
}

const server = http.createServer((req, res) => {
    // Cross-origin isolation for SharedArrayBuffer / FFmpeg-wasm.
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    // Dev mode: never cache.
    res.setHeader('Cache-Control', 'no-cache');

    let urlPath;
    try {
        urlPath = decodeURIComponent(new URL(req.url, `http://${req.headers.host}`).pathname);
    } catch {
        return send(res, 400, 'Bad request');
    }

    if (urlPath.endsWith('/')) urlPath += 'index.html';

    // Dev helper: save a base64 file (used by automated tests to export canvases).
    if (req.method === 'POST' && urlPath === '/__save') {
        let body = '';
        req.on('data', chunk => { body += chunk; if (body.length > 8e6) req.destroy(); });
        req.on('end', () => {
            try {
                const { name, base64 } = JSON.parse(body);
                if (!/^[\w.-]+$/.test(name)) return send(res, 400, 'Bad name');
                fs.mkdirSync(path.join(ROOT, '.dev-shots'), { recursive: true });
                fs.writeFileSync(path.join(ROOT, '.dev-shots', name), Buffer.from(base64, 'base64'));
                send(res, 200, 'ok');
            } catch (e) { send(res, 400, String(e)); }
        });
        return;
    }

    const filePath = path.normalize(path.join(ROOT, urlPath));
    if (!filePath.startsWith(ROOT)) {
        return send(res, 403, 'Forbidden');
    }

    fs.stat(filePath, (err, stat) => {
        if (err || !stat.isFile()) {
            return send(res, 404, 'Not found');
        }
        res.setHeader('Content-Type', MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream');
        res.setHeader('Accept-Ranges', 'bytes');

        // Range support so browsers can seek media (chapter jumps, ±30s, scrubbing).
        const rangeMatch = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
        if (rangeMatch) {
            let start = rangeMatch[1] ? parseInt(rangeMatch[1], 10) : 0;
            let end = rangeMatch[2] ? parseInt(rangeMatch[2], 10) : stat.size - 1;
            if (!rangeMatch[1] && rangeMatch[2]) {
                start = Math.max(0, stat.size - parseInt(rangeMatch[2], 10));
                end = stat.size - 1;
            }
            if (rangeMatch[1] && rangeMatch[2] && start > end) {
                res.setHeader('Content-Range', `bytes */${stat.size}`);
                return send(res, 416, 'Range Not Satisfiable');
            }
            start = Math.min(start, stat.size - 1);
            end = Math.min(end, stat.size - 1);
            res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
            res.setHeader('Content-Length', end - start + 1);
            res.statusCode = 206;
            if (req.method === 'HEAD') return res.end();
            const stream = fs.createReadStream(filePath, { start, end });
            stream.on('error', () => send(res, 500, 'Internal error'));
            return stream.pipe(res);
        }

        res.setHeader('Content-Length', stat.size);
        if (req.method === 'HEAD') return res.end();
        const stream = fs.createReadStream(filePath);
        stream.on('error', () => send(res, 500, 'Internal error'));
        stream.pipe(res);
    });
});

server.listen(PORT, '0.0.0.0', () => {
    const url = `http://localhost:${PORT}`;
    console.log(`Serving ${ROOT} at ${url} (cross-origin isolated)`);
    console.log(`On your phone, use this PC's LAN address: http://${Object.values(require('os').networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address)[0] || 'localhost'}:${PORT}`);
    console.log('Hit CTRL-C to stop the server');
    const open = process.platform === 'win32' ? 'start ""' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    exec(`${open} ${url}`, () => { });
});
