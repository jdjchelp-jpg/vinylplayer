/**
 * Tiny dev server for BP Vinyl (local files, local FFmpeg endpoints,
 * LAN/phone access).
 *
 * COOP/COEP cross-origin-isolation headers are OFF by default: the bundled
 * FFmpeg-WASM core is single-threaded (no SharedArrayBuffer needed), and
 * COEP makes Chrome refuse/flag the YouTube embed frames ("refused to
 * connect" / DevTools COEP issue) because YouTube's responses carry no
 * COEP header. Set BP_COEP=1 (with a multithreaded WASM core) to send
 * COOP same-origin + COEP credentialless + CORP same-origin instead.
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
// Cross-origin isolation headers (opt-in; see header comment). Off by
// default so embedded frames such as the YouTube player are not blocked.
const USE_COEP = process.env.BP_COEP === '1';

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

// ---- Local FFmpeg rendering (dev server only, started with `npm run dev`) ----
// The browser streams composited JPEG frames (uint32BE length + bytes) to
// POST /api/render; audio files are uploaded first to POST /api/render/audio.
// FFmpeg (from $FFMPEG_PATH or PATH) encodes the frames + audio to MP4,
// streamed back to the browser. This keeps heavy encoding off the GPU path
// that crashes some PCs (WebCodecs hardware) while staying fully local.
const { spawn, spawnSync } = require('child_process');
const os = require('os');
let ffmpegInfoCache = null;
function ffmpegInfo() {
    if (ffmpegInfoCache) return ffmpegInfoCache;
    const bin = process.env.FFMPEG_PATH || 'ffmpeg';
    try {
        const r = spawnSync(bin, ['-version'], { encoding: 'utf8', timeout: 5000 });
        const first = r.stdout ? r.stdout.split(/\r?\n/)[0] : '';
        ffmpegInfoCache = { available: r.status === 0, version: first || null };
    } catch {
        ffmpegInfoCache = { available: false, version: null };
    }
    return ffmpegInfoCache;
}
const renderJobs = new Map();
function cleanupRenderJob(jobId) {
    const job = renderJobs.get(jobId);
    if (!job) return;
    renderJobs.delete(jobId);
    fs.rm(job.dir, { recursive: true, force: true }, () => { });
}

// Sweep temp job dirs abandoned by a crashed/stopped previous server run.
// Only entries older than an hour are removed, so a concurrently running
// second instance is never disturbed.
function sweepStaleTempJobs() {
    const cutoff = Date.now() - 60 * 60 * 1000;
    fs.readdir(os.tmpdir(), (err, entries) => {
        if (err) return;
        for (const name of entries) {
            if (!name.startsWith('vinyl-render-') && !name.startsWith('vinyl-transcode-')) continue;
            const full = path.join(os.tmpdir(), name);
            fs.stat(full, (statErr, stat) => {
                if (!statErr && stat.mtimeMs < cutoff) fs.rm(full, { recursive: true, force: true }, () => { });
            });
        }
    });
}

const server = http.createServer((req, res) => {
    // Cross-origin isolation headers — opt-in only (BP_COEP=1). The bundled
    // FFmpeg-WASM core is single-threaded and needs no SharedArrayBuffer,
    // while COEP causes Chrome to block/flag third-party embed frames
    // (e.g. YouTube) whose responses carry no COEP header.
    if (USE_COEP) {
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        res.setHeader('Cross-Origin-Embedder-Policy', 'credentialless');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    }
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

    // Local FFmpeg rendering endpoints (see ffmpegInfo above).
    if (urlPath === '/api/ffmpeg' && req.method === 'GET') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return send(res, 200, JSON.stringify(ffmpegInfo()));
    }

    if (urlPath === '/api/render/audio' && req.method === 'POST') {
        const u = new URL(req.url, `http://${req.headers.host}`);
        const jobId = u.searchParams.get('job') || '';
        const name = path.basename(u.searchParams.get('name') || 'track.mp3');
        if (!/^[a-f0-9]{8,32}$/.test(jobId)) return send(res, 400, 'Bad job id');
        const ext = path.extname(name).toLowerCase();
        if (!['.mp3', '.m4a', '.m4b', '.wav', '.flac', '.ogg', '.opus', '.aac', '.mp4', '.webm'].includes(ext)) {
            return send(res, 400, 'Unsupported audio type');
        }
        let job = renderJobs.get(jobId);
        if (!job) {
            job = { dir: path.join(os.tmpdir(), `vinyl-render-${jobId}`), files: [], frameCount: 0 };
            renderJobs.set(jobId, job);
        }
        fs.mkdirSync(job.dir, { recursive: true });
        const dest = path.join(job.dir, `track${job.files.length}${ext}`);
        const ws = fs.createWriteStream(dest);
        req.pipe(ws);
        ws.on('finish', () => {
            job.files.push(dest);
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            send(res, 200, JSON.stringify({ ok: true, count: job.files.length }));
        });
        ws.on('error', () => { cleanupRenderJob(jobId); try { res.destroy(); } catch { } });
        return;
    }

    // Transcode an uploaded file the browser cannot decode (e.g. ALAC in
    // .m4a — Chromium has no ALAC decoder) to AAC/M4A with local FFmpeg.
    // Metadata (tags, embedded lyrics, cover) is carried over with -map_metadata 0.
    if (urlPath === '/api/transcode' && req.method === 'POST') {
        const info = ffmpegInfo();
        const u = new URL(req.url, `http://${req.headers.host}`);
        const jobId = u.searchParams.get('job') || '';
        const name = path.basename(u.searchParams.get('name') || 'track.m4a');
        if (!/^[a-f0-9]{8,32}$/.test(jobId)) return send(res, 400, 'Bad job id');
        if (!info.available) return send(res, 503, 'Local FFmpeg not available on the dev server.');
        const ext = path.extname(name).toLowerCase();
        if (!['.mp3', '.m4a', '.m4b', '.wav', '.flac', '.ogg', '.oga', '.mogg', '.opus', '.aac', '.mp4', '.webm', '.alac', '.aiff', '.aif', '.rf64', '.wma', '.ac3', '.ape', '.wv', '.tta', '.mpc', '.qoa', '.amr', '.3ga', '.au', '.awb', '.act', '.dss', '.dvf', '.gsm', '.iklax', '.mmf', '.msv', '.nmf', '.ra', '.rm', '.m4v', '.mov', '.movpkg', '.avi', '.wmv', '.ts', '.mts', '.m2ts', '.vob', '.mpg', '.mpeg', '.m1v', '.m2v', '.ogv', '.flv', '.f4v', '.swf', '.3gp', '.3g2', '.asf', '.rmvb', '.divx', '.xvid', '.amv', '.bik', '.nsv', '.dvr-ms', '.wtv', '.mka', '.mks', '.mid', '.midi', '.mod', '.s3m', '.xm', '.it', '.voc', '.vox', '.8svx', '.sln', '.mp1', '.mp2'].includes(ext)) {
            return send(res, 400, 'Unsupported audio type');
        }
        const dir = path.join(os.tmpdir(), `vinyl-transcode-${jobId}`);
        fs.mkdirSync(dir, { recursive: true });
        const inputPath = path.join(dir, `in${ext}`);
        const outputPath = path.join(dir, 'out.m4a');
        const ws = fs.createWriteStream(inputPath);
        req.pipe(ws);
        ws.on('finish', () => {
            const child = spawn(process.env.FFMPEG_PATH || 'ffmpeg', [
                '-y', '-i', inputPath,
                '-map', '0:a:0', '-map_metadata', '0',
                '-c:a', 'aac', '-b:a', '256k',
                '-f', 'mp4', '-movflags', '+faststart', outputPath,
            ]);
            let stderrTail = '';
            child.stderr.on('data', d => { stderrTail = (stderrTail + d.toString()).slice(-2000); });
            child.on('error', (err) => {
                console.error('[transcode] ffmpeg spawn failed:', err);
                fs.rm(dir, { recursive: true, force: true }, () => { });
                try { send(res, 500, 'Failed to start FFmpeg: ' + err.message); } catch { }
            });
            child.on('close', (code) => {
                if (code !== 0) {
                    console.error('[transcode] ffmpeg exited', code, stderrTail);
                    fs.rm(dir, { recursive: true, force: true }, () => { });
                    try { send(res, 500, 'FFmpeg failed: ' + stderrTail.slice(-300)); } catch { }
                    return;
                }
                try {
                    res.writeHead(200, { 'Content-Type': 'audio/mp4' });
                    const fileStream = fs.createReadStream(outputPath);
                    fileStream.on('end', () => fs.rm(dir, { recursive: true, force: true }, () => { }));
                    fileStream.on('error', () => fs.rm(dir, { recursive: true, force: true }, () => { }));
                    fileStream.pipe(res);
                } catch {
                    fs.rm(dir, { recursive: true, force: true }, () => { });
                }
            });
        });
        ws.on('error', () => { fs.rm(dir, { recursive: true, force: true }, () => { }); try { res.destroy(); } catch { } });
        return;
    }

    if (urlPath === '/api/render/frames' && req.method === 'POST') {
        // Body: repeated uint32BE length + JPEG bytes (one batch per request).
        const u = new URL(req.url, `http://${req.headers.host}`);
        const jobId = u.searchParams.get('job') || '';
        const job = renderJobs.get(jobId);
        if (!job) return send(res, 400, 'Unknown render job.');
        const chunks = [];
        let received = 0;
        const MAX_BATCH_BYTES = 150 * 1024 * 1024; // ~150 frames/batch, bounded
        req.on('data', chunk => {
            received += chunk.length;
            if (received > MAX_BATCH_BYTES) { req.destroy(); return; }
            chunks.push(chunk);
        });
        req.on('end', () => {
            try {
                let buf = Buffer.concat(chunks);
                let written = 0;
                while (buf.length >= 4) {
                    const len = buf.readUInt32BE(0);
                    if (len <= 0 || len > 10 * 1024 * 1024 || buf.length < 4 + len) break;
                    const name = `frame${String(job.frameCount).padStart(6, '0')}.jpg`;
                    fs.writeFileSync(path.join(job.dir, name), buf.subarray(4, 4 + len));
                    job.frameCount++;
                    written++;
                    buf = buf.subarray(4 + len);
                }
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                send(res, 200, JSON.stringify({ ok: true, written, total: job.frameCount }));
            } catch (err) {
                send(res, 500, 'Frame write failed: ' + err.message);
            }
        });
        return;
    }

    if (urlPath === '/api/render/finalize' && req.method === 'POST') {
        const u = new URL(req.url, `http://${req.headers.host}`);
        const jobId = u.searchParams.get('job') || '';
        const job = renderJobs.get(jobId);
        const info = ffmpegInfo();
        if (!info.available) return send(res, 503, 'Local FFmpeg not available on the dev server.');
        if (!job || !job.files.length || !job.frameCount) return send(res, 400, 'No audio/frames uploaded for this job.');
        const fps = Math.min(60, Math.max(1, parseInt(u.searchParams.get('fps') || '30', 10) || 30));
        const crf = Math.min(51, Math.max(0, parseInt(u.searchParams.get('crf') || '23', 10) || 23));
        const presetParam = u.searchParams.get('preset');
        const preset = ['ultrafast', 'superfast', 'veryfast', 'fast', 'medium'].includes(presetParam) ? presetParam : 'ultrafast';
        const threads = Math.min(8, Math.max(1, parseInt(u.searchParams.get('threads') || '2', 10) || 2));
        let audioArgs;
        if (job.files.length === 1) {
            audioArgs = ['-i', job.files[0]];
        } else {
            const listPath = path.join(job.dir, 'concat.txt');
            const listBody = job.files.map(f => `file '${f.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n');
            fs.writeFileSync(listPath, listBody);
            audioArgs = ['-f', 'concat', '-safe', '0', '-i', listPath];
        }
        const outPath = path.join(job.dir, 'out.mp4');
        const child = spawn(process.env.FFMPEG_PATH || 'ffmpeg', [
            '-y', '-framerate', String(fps), '-i', path.join(job.dir, 'frame%06d.jpg'),
            ...audioArgs,
            '-map', '0:v:0', '-map', '1:a:0',
            '-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-threads', String(threads),
            '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-f', 'mp4', '-movflags', '+faststart', outPath,
        ]);
        let stderrTail = '';
        child.stderr.on('data', d => { stderrTail = (stderrTail + d.toString()).slice(-2000); });
        child.on('error', (err) => {
            console.error('[render] ffmpeg spawn failed:', err);
            cleanupRenderJob(jobId);
            try { send(res, 500, 'Failed to start FFmpeg: ' + err.message); } catch { }
        });
        child.on('close', (code) => {
            if (code !== 0) {
                console.error('[render] ffmpeg exited', code, stderrTail);
                cleanupRenderJob(jobId);
                try { send(res, 500, 'FFmpeg failed: ' + stderrTail.slice(-300)); } catch { }
                return;
            }
            try {
                res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Disposition': 'attachment; filename="vinyl_export.mp4"' });
                const fileStream = fs.createReadStream(outPath);
                fileStream.on('end', () => cleanupRenderJob(jobId));
                fileStream.on('error', () => cleanupRenderJob(jobId));
                fileStream.pipe(res);
            } catch {
                cleanupRenderJob(jobId);
            }
        });
        res.on('close', () => {
            try { child.kill('SIGKILL'); } catch { }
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

sweepStaleTempJobs();

server.listen(PORT, '0.0.0.0', () => {
    const url = `http://localhost:${PORT}`;
    console.log(`Serving ${ROOT} at ${url}${USE_COEP ? ' (cross-origin isolated)' : ' (BP_COEP off; set BP_COEP=1 for COOP/COEP isolation)'}`);
    console.log(`On your phone, use this PC's LAN address: http://${Object.values(require('os').networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address)[0] || 'localhost'}:${PORT}`);
    console.log('Hit CTRL-C to stop the server');
    const open = process.platform === 'win32' ? 'start ""' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    exec(`${open} ${url}`, () => { });
});
