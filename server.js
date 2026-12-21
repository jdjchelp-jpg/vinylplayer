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
const { exec, spawn, spawnSync } = require('child_process');
const crypto = require('crypto');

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
            if (!name.startsWith('vinyl-render-') && !name.startsWith('vinyl-transcode-') && !name.startsWith('vinyl-tool-')) continue;
            const full = path.join(os.tmpdir(), name);
            fs.stat(full, (statErr, stat) => {
                if (!statErr && stat.mtimeMs < cutoff) fs.rm(full, { recursive: true, force: true }, () => { });
            });
        }
    });
}

// Extensions accepted as FFmpeg input (playback transcode, chapters, tools).
const AUDIO_INPUT_EXTENSIONS = ['.mp3', '.m4a', '.m4b', '.wav', '.flac', '.ogg', '.oga', '.mogg', '.opus', '.aac', '.mp4', '.webm', '.alac', '.aiff', '.aif', '.rf64', '.wma', '.ac3', '.ape', '.wv', '.tta', '.mpc', '.qoa', '.amr', '.3ga', '.au', '.awb', '.act', '.dss', '.dvf', '.gsm', '.iklax', '.mmf', '.msv', '.nmf', '.ra', '.rm', '.m4v', '.mov', '.movpkg', '.avi', '.wmv', '.ts', '.mts', '.m2ts', '.vob', '.mpg', '.mpeg', '.m1v', '.m2v', '.ogv', '.flv', '.f4v', '.swf', '.3gp', '.3g2', '.asf', '.rmvb', '.divx', '.xvid', '.amv', '.bik', '.nsv', '.dvr-ms', '.wtv', '.mka', '.mks', '.mid', '.midi', '.mod', '.s3m', '.xm', '.it', '.voc', '.vox', '.8svx', '.sln', '.mp1', '.mp2'];

// ---- Bounded FFmpeg queue, streamed outputs, disk checks, temp cleanup ----
// One heavy FFmpeg job runs at a time by default so a phone and the PC
// cannot start several huge conversions together. Raise BP_FFMPEG_CONCURRENCY
// if the machine can handle more.
const FFMPEG_CONCURRENCY = Math.max(1, parseInt(process.env.BP_FFMPEG_CONCURRENCY || '1', 10) || 1);
const FFMPEG_QUEUE_MAX = Math.max(1, parseInt(process.env.BP_FFMPEG_QUEUE_MAX || '6', 10) || 6);
let ffmpegActive = 0;
const ffmpegWaiting = [];
function enqueueFFmpeg(start) {
    return new Promise((resolve, reject) => {
        if (ffmpegWaiting.length >= FFMPEG_QUEUE_MAX) {
            const err = new Error('The server is busy with another FFmpeg job. Try again when it finishes.');
            err.statusCode = 429;
            reject(err);
            return;
        }
        const run = () => {
            ffmpegActive++;
            Promise.resolve().then(start).then(resolve, reject).finally(() => {
                ffmpegActive--;
                const next = ffmpegWaiting.shift();
                if (next) next();
            });
        };
        if (ffmpegActive < FFMPEG_CONCURRENCY) run();
        else ffmpegWaiting.push(run);
    });
}

// Finished outputs stay on disk briefly so the browser can stream them with
// Range requests (playback, seeking, direct download) without holding a whole
// 1–2 GB result in memory. TTL or an explicit DELETE removes them.
const toolJobs = new Map(); // jobId -> { dir, outputPath, outputName, timer }
const TOOL_JOB_TTL_MS = Math.max(60_000, parseInt(process.env.BP_TEMP_TTL_SECONDS || '1800', 10) * 1000 || 1800000);
function cleanupToolJob(jobId) {
    const job = toolJobs.get(jobId);
    if (!job) return;
    clearTimeout(job.timer);
    toolJobs.delete(jobId);
    fs.rm(job.dir, { recursive: true, force: true }, () => { });
}
function registerToolJob(jobId, job) {
    cleanupToolJob(jobId);
    job.timer = setTimeout(() => cleanupToolJob(jobId), TOOL_JOB_TTL_MS);
    if (job.timer.unref) job.timer.unref();
    toolJobs.set(jobId, job);
}
function uniqueJobDir(prefix, jobId) {
    const dir = path.join(os.tmpdir(), `${prefix}-${jobId}-${crypto.randomBytes(4).toString('hex')}`);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}

// Free space on the volume that holds the temp folder. Returns null when the
// runtime cannot report it (older Node), so the caller does not block.
async function ensureDiskSpace(dir, neededBytes) {
    if (typeof fs.promises.statfs !== 'function' || !Number.isFinite(neededBytes) || neededBytes <= 0) return null;
    try {
        const st = await fs.promises.statfs(dir);
        const free = Number(st.bavail) * Number(st.bsize);
        if (!Number.isFinite(free)) return null;
        if (free < neededBytes) {
            const gb = (n) => (n / (1024 ** 3)).toFixed(2) + ' GB';
            const err = new Error(`Not enough free disk space in the temporary folder (${gb(free)} free, about ${gb(neededBytes)} needed, including the temporary input copy). Free some space and try again.`);
            err.statusCode = 507;
            throw err;
        }
        return free;
    } catch (e) {
        if (e && e.statusCode) throw e;
        return null;
    }
}

// Stream a request body to disk with backpressure (req.pipe honours it).
// Never buffers the upload in memory. Cleans up a partial file on abort/error.
function receiveToFile(req, dest) {
    return new Promise((resolve, reject) => {
        const ws = fs.createWriteStream(dest);
        let settled = false;
        let failed = false;
        const fail = (err) => {
            if (settled) return;
            settled = true;
            failed = true;
            ws.destroy();
            reject(err);
        };
        const onAborted = () => fail(Object.assign(new Error('Upload interrupted by the client.'), { aborted: true }));
        req.on('aborted', onAborted);
        req.on('error', fail);
        ws.on('error', fail);
        ws.on('close', () => { if (failed) fs.rm(dest, { force: true }, () => { }); });
        ws.on('finish', () => {
            if (settled) return;
            settled = true;
            req.off('aborted', onAborted);
            resolve();
        });
        req.pipe(ws);
    });
}

function runFFmpeg(args, { onSpawn } = {}) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.env.FFMPEG_PATH || 'ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
        if (onSpawn) onSpawn(child);
        let stderrTail = '';
        child.stderr.on('data', (d) => { stderrTail = (stderrTail + d.toString()).slice(-8000); });
        child.on('error', reject);
        child.on('close', (code, signal) => resolve({ code, signal, stderrTail }));
    });
}
function ffmpegFailure(result) {
    const noSpace = /No space left on device|ENOSPC/i.test(result.stderrTail || '');
    const err = new Error(noSpace
        ? 'Not enough disk space in the temporary folder for the output file. Free some space and try again.'
        : 'FFmpeg failed: ' + String(result.stderrTail || '').slice(-300));
    err.statusCode = noSpace ? 507 : 500;
    return err;
}

// Serve a temp output file with HTTP Range (206) support so media elements
// seek without re-downloading the whole file.
function serveFileWithRanges(req, res, filePath, { contentType, downloadName } = {}) {
    fs.stat(filePath, (err, stat) => {
        if (err || !stat.isFile()) return send(res, 404, 'File not found or already cleaned up.');
        res.setHeader('Content-Type', contentType || MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream');
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Cache-Control', 'no-store');
        if (downloadName) {
            const safe = path.basename(downloadName).replace(/["\r\n]/g, '_');
            res.setHeader('Content-Disposition', `attachment; filename="${safe}"`);
        }
        const rangeMatch = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
        if (rangeMatch) {
            let start = rangeMatch[1] ? parseInt(rangeMatch[1], 10) : 0;
            let end = rangeMatch[2] ? parseInt(rangeMatch[2], 10) : stat.size - 1;
            if (!rangeMatch[1] && rangeMatch[2]) {
                start = Math.max(0, stat.size - parseInt(rangeMatch[2], 10));
                end = stat.size - 1;
            }
            if ((rangeMatch[1] && rangeMatch[2] && start > end) || (stat.size > 0 && start >= stat.size)) {
                res.setHeader('Content-Range', `bytes */${stat.size}`);
                return send(res, 416, 'Range Not Satisfiable');
            }
            start = Math.max(0, Math.min(start, Math.max(0, stat.size - 1)));
            end = Math.min(end, stat.size - 1);
            res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
            res.setHeader('Content-Length', end - start + 1);
            res.statusCode = 206;
            if (req.method === 'HEAD') return res.end();
            const stream = fs.createReadStream(filePath, { start, end });
            stream.on('error', () => { try { res.destroy(); } catch { } });
            res.on('close', () => { if (!res.writableEnded) stream.destroy(); });
            return stream.pipe(res);
        }
        res.setHeader('Content-Length', stat.size);
        if (req.method === 'HEAD') return res.end();
        const stream = fs.createReadStream(filePath);
        stream.on('error', () => { try { res.destroy(); } catch { } });
        res.on('close', () => { if (!res.writableEnded) stream.destroy(); });
        stream.pipe(res);
    });
}

// YouTube playlist expansion (dev server only): resolves every video in a
// public playlist into { id, title, author } using the playlist page HTML
// plus the public oEmbed endpoint (no API key, no CORS issues).
const YOUTUBE_FETCH_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36';
async function fetchYouTubePlaylistVideos(listId) {
    const listUrl = `https://www.youtube.com/playlist?list=${encodeURIComponent(listId)}`;
    const pageRes = await fetch(listUrl, { headers: { 'User-Agent': YOUTUBE_FETCH_UA } });
    if (!pageRes.ok) throw new Error('Playlist page failed: ' + pageRes.status);
    const html = await pageRes.text();
    const seen = new Set();
    const ids = [];
    for (const m of html.matchAll(/"videoId":"([A-Za-z0-9_-]{11})"/g)) {
        if (!seen.has(m[1])) { seen.add(m[1]); ids.push(m[1]); }
    }
    if (!ids.length) throw new Error('No videos found in playlist');
    const videos = [];
    for (const id of ids) {
        try {
            const oUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + id)}&format=json`;
            const oRes = await fetch(oUrl, { headers: { 'User-Agent': YOUTUBE_FETCH_UA } });
            if (!oRes.ok) continue;
            const data = await oRes.json();
            if (data && data.title) videos.push({ id, title: data.title, author: data.author_name || '' });
        } catch { /* one video failing oEmbed should not kill the list */ }
    }
    return videos;
}

const server = http.createServer(async (req, res) => {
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
        const info = ffmpegInfo();
        let tempFreeBytes = null;
        try {
            if (typeof fs.promises.statfs === 'function') {
                const st = await fs.promises.statfs(os.tmpdir());
                tempFreeBytes = Number(st.bavail) * Number(st.bsize);
            }
        } catch { /* free space unknown on this runtime */ }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return send(res, 200, JSON.stringify({ ...info, tempFreeBytes }));
    }

    // YouTube playlist expansion (dev server only): GET /api/ytplaylist?list=ID
    // Fetches the public playlist page server-side (no CORS issues) and
    // resolves each video's title/author via the public oEmbed endpoint.
    if (urlPath === '/api/ytplaylist' && req.method === 'GET') {
        const u = new URL(req.url, `http://${req.headers.host}`);
        const list = u.searchParams.get('list');
        if (!list) return send(res, 400, 'Missing list');
        fetchYouTubePlaylistVideos(list)
            .then((videos) => { send(res, 200, JSON.stringify({ videos })); })
            .catch((err) => { console.error('[ytplaylist]', err && err.message); send(res, 502, 'Playlist unavailable'); });
        return;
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
        let uploadDone = false;
        req.on('aborted', () => { ws.destroy(); });
        req.pipe(ws);
        ws.on('finish', () => {
            uploadDone = true;
            job.files.push(dest);
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            send(res, 200, JSON.stringify({ ok: true, count: job.files.length }));
        });
        ws.on('error', () => { cleanupRenderJob(jobId); try { res.destroy(); } catch { } });
        ws.on('close', () => { if (!uploadDone) fs.rm(dest, { force: true }, () => { }); });
        return;
    }

    // Transcode an uploaded file the browser cannot decode (e.g. ALAC in
    // .m4a — Chromium has no ALAC decoder) to AAC/M4A with local FFmpeg.
    // The upload is streamed to a temp file, FFmpeg writes a temp output file,
    // and the browser plays it through /api/transcode/out with Range requests.
    // No audio is buffered in server or browser memory.
    if (urlPath === '/api/transcode' && (req.method === 'POST' || req.method === 'DELETE')) {
        const u = new URL(req.url, `http://${req.headers.host}`);
        const jobId = u.searchParams.get('job') || '';
        if (!/^[a-f0-9]{8,32}$/.test(jobId)) return send(res, 400, 'Bad job id');
        if (req.method === 'DELETE') { cleanupToolJob(jobId); return send(res, 200, 'ok'); }
        const info = ffmpegInfo();
        if (!info.available) return send(res, 503, 'Local FFmpeg not available on the dev server.');
        const name = path.basename(u.searchParams.get('name') || 'track.m4a');
        const ext = path.extname(name).toLowerCase();
        if (!AUDIO_INPUT_EXTENSIONS.includes(ext)) return send(res, 400, 'Unsupported audio type');
        const dir = uniqueJobDir('vinyl-transcode', jobId);
        const inputPath = path.join(dir, `in${ext}`);
        const outputPath = path.join(dir, 'out.m4a');
        let child = null;
        let stored = false;
        res.on('close', () => {
            if (!res.writableEnded && !stored) {
                try { child?.kill('SIGKILL'); } catch { }
                fs.rm(dir, { recursive: true, force: true }, () => { });
            }
        });
        try {
            await receiveToFile(req, inputPath);
            const inSize = fs.statSync(inputPath).size;
            await ensureDiskSpace(dir, Math.round(inSize * 1.15) + 64 * 1024 * 1024);
            const result = await enqueueFFmpeg(() => runFFmpeg([
                '-y', '-hide_banner', '-loglevel', 'error', '-i', inputPath,
                '-map', '0:a:0', '-map_metadata', '0', '-map_chapters', '0',
                '-c:a', 'aac', '-b:a', '256k',
                '-f', 'mp4', '-movflags', '+faststart', outputPath,
            ], { onSpawn: (c) => { child = c; } }));
            if (result.code !== 0) throw ffmpegFailure(result);
            fs.rmSync(inputPath, { force: true }); // drop the temp input copy early
            registerToolJob(jobId, { dir, outputPath, outputName: path.basename(name, ext) + '.m4a' });
            stored = true;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            send(res, 200, JSON.stringify({ ok: true, url: `/api/transcode/out?job=${jobId}` }));
        } catch (err) {
            try { child?.kill('SIGKILL'); } catch { }
            fs.rm(dir, { recursive: true, force: true }, () => { });
            if (res.headersSent) { try { res.destroy(); } catch { } }
            else if (!res.destroyed) send(res, err.statusCode || (err.aborted ? 499 : 500), err.message || 'Transcode failed');
        }
        return;
    }

    if (urlPath === '/api/transcode/out' && (req.method === 'GET' || req.method === 'HEAD')) {
        const u = new URL(req.url, `http://${req.headers.host}`);
        const jobId = u.searchParams.get('job') || '';
        const job = toolJobs.get(jobId);
        if (!job || !job.outputPath) return send(res, 404, 'Transcode result expired. Open the track again.');
        return serveFileWithRanges(req, res, job.outputPath, { contentType: 'audio/mp4' });
    }

    // Chapter metadata extraction for large non-MP4 files (e.g. 2 GB MP3).
    // Upload streams to disk; FFmpeg writes only the small ffmetadata text;
    // the temp input and output are deleted before the response ends.
    if (urlPath === '/api/chapters' && req.method === 'POST') {
        const u = new URL(req.url, `http://${req.headers.host}`);
        const jobId = u.searchParams.get('job') || '';
        if (!/^[a-f0-9]{8,32}$/.test(jobId)) return send(res, 400, 'Bad job id');
        const info = ffmpegInfo();
        if (!info.available) return send(res, 503, 'Local FFmpeg not available on the dev server.');
        const name = path.basename(u.searchParams.get('name') || 'track.m4b');
        const ext = path.extname(name).toLowerCase();
        if (!AUDIO_INPUT_EXTENSIONS.includes(ext)) return send(res, 400, 'Unsupported audio type');
        const dir = uniqueJobDir('vinyl-tool', jobId);
        const inputPath = path.join(dir, `in${ext}`);
        const metaPath = path.join(dir, 'metadata.txt');
        let child = null;
        res.on('close', () => {
            if (!res.writableEnded) {
                try { child?.kill('SIGKILL'); } catch { }
                fs.rm(dir, { recursive: true, force: true }, () => { });
            }
        });
        try {
            await receiveToFile(req, inputPath);
            const result = await enqueueFFmpeg(() => runFFmpeg([
                '-y', '-hide_banner', '-loglevel', 'error', '-i', inputPath,
                '-f', 'ffmetadata', metaPath,
            ], { onSpawn: (c) => { child = c; } }));
            if (result.code !== 0) throw ffmpegFailure(result);
            const stat = await fs.promises.stat(metaPath).catch(() => null);
            if (!stat || stat.size > 32 * 1024 * 1024) throw new Error('Chapter metadata is missing or too large.');
            const metadata = await fs.promises.readFile(metaPath, 'utf8');
            fs.rm(dir, { recursive: true, force: true }, () => { });
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            send(res, 200, JSON.stringify({ ok: true, metadata }));
        } catch (err) {
            try { child?.kill('SIGKILL'); } catch { }
            fs.rm(dir, { recursive: true, force: true }, () => { });
            if (res.headersSent) { try { res.destroy(); } catch { } }
            else if (!res.destroyed) send(res, err.statusCode || (err.aborted ? 499 : 500), err.message || 'Chapter extraction failed');
        }
        return;
    }

    // Local FFmpeg tools for large files: analyze, convert, trim. Uploads
    // stream to disk, outputs stay in a temp file served with Range support
    // (never loaded back into JS memory), and temp folders expire by TTL or
    // are removed with DELETE.
    if (urlPath === '/api/tools' && (req.method === 'POST' || req.method === 'DELETE')) {
        const u = new URL(req.url, `http://${req.headers.host}`);
        const jobId = u.searchParams.get('job') || '';
        if (!/^[a-f0-9]{8,32}$/.test(jobId)) return send(res, 400, 'Bad job id');
        if (req.method === 'DELETE') { cleanupToolJob(jobId); return send(res, 200, 'ok'); }
        const mode = u.searchParams.get('mode') || 'analyze';
        if (!['analyze', 'convert', 'trim'].includes(mode)) return send(res, 400, 'Bad mode');
        const info = ffmpegInfo();
        if (!info.available) return send(res, 503, 'Local FFmpeg not available on the dev server.');
        const name = path.basename(u.searchParams.get('name') || 'track.mp3');
        const ext = path.extname(name).toLowerCase();
        if (!AUDIO_INPUT_EXTENSIONS.includes(ext)) return send(res, 400, 'Unsupported audio type');

        const FORMATS = {
            mp3: { codec: ['-c:a', 'libmp3lame', '-b:a', '192k', '-id3v2_version', '3'], extra: [], factor: 1.3 },
            m4a: { codec: ['-c:a', 'aac', '-b:a', '192k'], extra: ['-movflags', '+faststart'], factor: 1.3 },
            m4b: { codec: ['-c:a', 'aac', '-b:a', '128k'], extra: ['-movflags', '+faststart'], factor: 1.2 },
            flac: { codec: ['-c:a', 'flac'], extra: [], factor: 3 },
            wav: { codec: ['-c:a', 'pcm_s16le'], extra: [], factor: 12 },
            ogg: { codec: ['-c:a', 'libopus', '-b:a', '128k'], extra: [], factor: 1.2 },
        };
        let format = null;
        let trimStart = 0;
        let trimEnd = 0;
        if (mode === 'convert') {
            format = (u.searchParams.get('format') || 'mp3').toLowerCase();
            if (!FORMATS[format]) return send(res, 400, 'Unsupported output format');
        } else if (mode === 'trim') {
            trimStart = parseFloat(u.searchParams.get('start') || '');
            trimEnd = parseFloat(u.searchParams.get('end') || '');
            if (!Number.isFinite(trimStart) || !Number.isFinite(trimEnd) || trimStart < 0 || trimEnd <= trimStart) {
                return send(res, 400, 'Bad trim range');
            }
        }

        const dir = uniqueJobDir('vinyl-tool', jobId);
        const inputPath = path.join(dir, `in${ext}`);
        let child = null;
        let stored = false;
        res.on('close', () => {
            if (!res.writableEnded && !stored) {
                try { child?.kill('SIGKILL'); } catch { }
                cleanupToolJob(jobId);
                fs.rm(dir, { recursive: true, force: true }, () => { });
            }
        });
        try {
            await receiveToFile(req, inputPath);
            const inSize = fs.statSync(inputPath).size;
            if (mode === 'analyze') {
                await ensureDiskSpace(dir, inSize + 32 * 1024 * 1024);
                const result = await enqueueFFmpeg(() => runFFmpeg(
                    ['-hide_banner', '-i', inputPath],
                    { onSpawn: (c) => { child = c; } }
                ));
                // FFmpeg exits 1 when no output is requested; the log is the result.
                const log = result.stderrTail || '';
                if (!/Input #0|Duration:/.test(log)) throw new Error('Could not read media info: ' + (log.slice(-300) || 'FFmpeg failed'));
                fs.rm(dir, { recursive: true, force: true }, () => { });
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                return send(res, 200, JSON.stringify({ ok: true, log }));
            }
            let outputPath, outputName;
            if (mode === 'convert') {
                const spec = FORMATS[format];
                outputPath = path.join(dir, `out.${format}`);
                outputName = path.basename(name, ext) + `_converted.${format}`;
                // Account for the temporary input copy plus a generous output estimate.
                await ensureDiskSpace(dir, Math.round(inSize * (1 + spec.factor)) + 64 * 1024 * 1024);
                const result = await enqueueFFmpeg(() => runFFmpeg([
                    '-y', '-hide_banner', '-loglevel', 'error', '-i', inputPath,
                    '-map', '0:a:0', '-map_metadata', '0', '-map_chapters', '0',
                    ...spec.codec, ...spec.extra, outputPath,
                ], { onSpawn: (c) => { child = c; } }));
                if (result.code !== 0) throw ffmpegFailure(result);
            } else {
                outputPath = path.join(dir, `out${ext}`);
                outputName = path.basename(name, ext) + `_trim_${trimStart}-${trimEnd}${ext}`;
                await ensureDiskSpace(dir, inSize * 2 + 64 * 1024 * 1024);
                const result = await enqueueFFmpeg(() => runFFmpeg([
                    '-y', '-hide_banner', '-loglevel', 'error',
                    '-ss', String(trimStart), '-to', String(trimEnd),
                    '-i', inputPath, '-map', '0:a:0', '-map_metadata', '0',
                    '-c', 'copy', outputPath,
                ], { onSpawn: (c) => { child = c; } }));
                if (result.code !== 0) throw ffmpegFailure(result);
            }
            try { fs.rmSync(inputPath, { force: true }); } catch { }
            registerToolJob(jobId, { dir, outputPath, outputName });
            stored = true;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            send(res, 200, JSON.stringify({ ok: true, url: `/api/tools/out?job=${jobId}`, name: outputName }));
        } catch (err) {
            try { child?.kill('SIGKILL'); } catch { }
            fs.rm(dir, { recursive: true, force: true }, () => { });
            if (res.headersSent) { try { res.destroy(); } catch { } }
            else if (!res.destroyed) send(res, err.statusCode || (err.aborted ? 499 : 500), err.message || 'FFmpeg job failed');
        }
        return;
    }

    if (urlPath === '/api/tools/out' && (req.method === 'GET' || req.method === 'HEAD')) {
        const u = new URL(req.url, `http://${req.headers.host}`);
        const jobId = u.searchParams.get('job') || '';
        const job = toolJobs.get(jobId);
        if (!job || !job.outputPath) return send(res, 404, 'Result expired or was cleaned up. Run the tool again.');
        return serveFileWithRanges(req, res, job.outputPath, {
            contentType: MIME[path.extname(job.outputPath).toLowerCase()] || 'application/octet-stream',
            downloadName: u.searchParams.get('download') === '1' ? job.outputName : undefined,
        });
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
        let child = null;
        let cancelled = false;
        res.on('close', () => {
            if (!res.writableEnded) {
                cancelled = true;
                try { child?.kill('SIGKILL'); } catch { }
                cleanupRenderJob(jobId);
            }
        });
        try {
            const result = await enqueueFFmpeg(async () => {
                if (cancelled) throw Object.assign(new Error('Client cancelled.'), { aborted: true });
                return runFFmpeg([
                    '-y', '-framerate', String(fps), '-i', path.join(job.dir, 'frame%06d.jpg'),
                    ...audioArgs,
                    '-map', '0:v:0', '-map', '1:a:0',
                    '-c:v', 'libx264', '-preset', preset, '-crf', String(crf), '-threads', String(threads),
                    '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-f', 'mp4', '-movflags', '+faststart', outPath,
                ], { onSpawn: (c) => { child = c; } });
            });
            if (cancelled) return;
            if (result.code !== 0) {
                console.error('[render] ffmpeg exited', result.code, result.stderrTail);
                throw ffmpegFailure(result);
            }
            res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Disposition': 'attachment; filename="vinyl_export.mp4"' });
            const fileStream = fs.createReadStream(outPath);
            fileStream.on('end', () => cleanupRenderJob(jobId));
            fileStream.on('error', () => cleanupRenderJob(jobId));
            res.on('close', () => { if (!res.writableEnded) { fileStream.destroy(); cleanupRenderJob(jobId); } });
            fileStream.pipe(res);
        } catch (err) {
            console.error('[render] finalize failed:', err && err.message);
            cleanupRenderJob(jobId);
            if (!res.headersSent && !res.destroyed) send(res, err.statusCode || (err.aborted ? 499 : 500), err.message || 'Render failed');
        }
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
