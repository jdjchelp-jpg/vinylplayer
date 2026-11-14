/**
 * ExportEngine â€” turns the playlist into a video file.
 *
 * Three paths, tried in order (all render through VideoComposer so preview
 * == export):
 *
 * 1. Turbo (WebCodecs) â€” renders frames as fast as the machine allows and
 *    encodes with hardware acceleration where available. Writes directly to
 *    the chosen file via the File System Access API, so memory stays bounded
 *    even for multi-hour exports. Roughly 3-4x faster than real time.
 * 2. Streaming (MediaRecorder) â€” records the canvas in real time. Universal
 *    fallback; speed == playback speed.
 * 3. FFmpeg-wasm (legacy) â€” frame-by-frame JPEG + native wasm encode. Slowest,
 *    kept as a last-resort fallback for browsers without captureStream.
 */

import { VideoComposer, findActive } from './VideoComposer.js';
import { buildPlaylistState } from './VideoCreator.js';
import { THEME_MAP, DEFAULT_ELEMENTS } from './themes.js';

const MUXER_URL = new URL('../vendor/webm-muxer.js', import.meta.url).href;
const MP4_MUXER_URL = new URL('../vendor/mp4-muxer.js', import.meta.url).href;
export class ExportEngine {
    constructor(player) {
        this.player = player;
        this.isExporting = false;
        this.cancelRequested = false;
        this.fps = 30;
        this.canvas = null;
        this.ctx = null;
    }

    /** Legacy entry point kept for compatibility; prefers the Video Creator UI. */
    showExportModal() {
        if (this.player.videoCreator) { this.player.videoCreator.open(); return; }
        const modal = document.getElementById('exportModal');
        if (modal) modal.style.display = 'flex';
    }

    /**
     * Start export. Accepts the new VideoCreator config
     * ({ theme: <object>, layout, vinylSide, elements, collectionTitle })
     * or legacy opts ({ theme: 'midnight' | 'christmas' | ... }).
     */
    async startExport(opts) {
        if (this.isExporting) return;
        const { width, height, label, fps = 30, background = null } = opts;
        const config = this._normalizeConfig(opts);
        this.isExporting = true;
        this.cancelRequested = false;
        this.fps = fps;

        // Turbo path (faster than real time) when the platform supports it.
        if (await this._turboAvailable()) {
            try {
                await this.startTurboExport({ width, height, label, fps, background, config });
                return;
            } catch (e) {
                console.warn('Turbo export unavailable, falling back:', e);
                this._finishExport();
            }
        }

        if (typeof MediaRecorder !== 'undefined' && HTMLCanvasElement.prototype.captureStream) {
            await this.startStreamingExport({ width, height, label, fps, background, config });
            return;
        }

        await this.startFFmpegExport({ width, height, label, fps, background, config });
    }

    _normalizeConfig(opts) {
        const legacyMap = { midnight: 'midnight', christmas: 'classic-christmas', ocean: 'ocean', halloween: 'classic-halloween' };
        if (opts.config && opts.config.theme) return opts.config;
        const id = legacyMap[opts.theme] || 'midnight';
        return {
            theme: THEME_MAP.get(id),
            layout: 'side', vinylSide: 'left',
            elements: { ...DEFAULT_ELEMENTS },
            collectionTitle: '',
        };
    }

    /* ================= shared helpers ================= */

    _showOverlay(label, fps, mode) {
        const modal = document.getElementById('exportModal');
        if (modal) modal.style.display = 'none';
        const overlay = document.getElementById('exportProgressOverlay');
        if (overlay) overlay.style.display = 'flex';
        this._setProgress(0);
        this._setRes(`${label} â€¢ ${fps}fps â€¢ ${mode}`);
        this._setStatus('Preparingâ€¦');
        this._setTrack('');
        const cancelBtn = document.getElementById('exportCancelBtn');
        if (cancelBtn) cancelBtn.onclick = () => { this.cancelRequested = true; };
    }

    _finishExport() {
        this.isExporting = false;
        this.cancelRequested = false;
        const overlay = document.getElementById('exportProgressOverlay');
        if (overlay) overlay.style.display = 'none';
    }

    _setProgress(pct) {
        const bar = document.getElementById('exportProgressBar');
        if (bar) bar.style.width = `${pct}%`;
    }
    _setStatus(msg) {
        const el = document.getElementById('exportProgressStatus');
        if (el) el.textContent = msg;
    }
    _setRes(msg) {
        const el = document.getElementById('exportProgressRes');
        if (el) el.textContent = msg;
    }
    _setTrack(msg) {
        const el = document.getElementById('exportProgressTrack');
        if (el) el.textContent = msg;
    }

    async _setupComposer(background, config, width, height) {
        const composer = new VideoComposer();
        await composer.ensureAssets();
        if (background) {
            const img = new Image();
            img.src = URL.createObjectURL(background);
            await new Promise(res => { img.onload = res; img.onerror = res; });
            composer.setBackground(img);
        }
        composer.setTheme(config.theme, width, height);
        return composer;
    }

    async _prepareAllTracks(queue) {
        let total = 0;
        const durations = [];
        for (let i = 0; i < queue.length; i++) {
            const track = queue[i];
            await this.player.prepareTrackForExport(track);
            if (typeof track.duration !== 'number' || isNaN(track.duration) || track.duration <= 0) {
                throw new Error(`Invalid duration for: ${track.title}`);
            }
            durations.push(track.duration);
            total += track.duration;
        }
        return { durations, total };
    }

    /** chapters = one entry per playlist track on the global timeline */
    _buildChapters(queue, durations, total) {
        const chapters = [];
        let t = 0;
        for (let i = 0; i < queue.length; i++) {
            const d = durations[i];
            chapters.push({ title: queue[i].title || `Chapter ${i + 1}`, artist: queue[i].author || '', start: t, end: t + d });
            t += d;
        }
        return { chapters, total };
    }

    /* ================= 1. Turbo (WebCodecs) ================= */

    async _turboAvailable() {
        if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined') return false;
        if (!window.showSaveFilePicker) return false;
        try {
            for (const codec of ['avc1.640033', 'vp09.00.51.08']) {
                const v = await VideoEncoder.isConfigSupported({ codec, width: 320, height: 180, bitrate: 500_000, framerate: 30 });
                if (v && v.supported) return true;
            }
            return false;
        } catch { return false; }
    }

    async startTurboExport({ width, height, label, fps, background, config }) {
        const queue = this.player.playlistManager.queue;
        if (!queue.length) { this.player.showNotification('Playlist is empty!', 'error'); return; }

        // Pick codecs BEFORE asking for a save location (so the file type
        // matches the container we will actually write).
        const bitrate = Math.round(width * height * fps * 0.1);
        // H.264 (ideally hardware-accelerated) in MP4 is the fastest, most
        // compatible path; VP9/VP8 in WebM is the fallback.
        let videoConfig = null, container = null;
        for (const [codec, hw, useMp4] of [
            ['avc1.640033', 'prefer-hardware', true],
            ['avc1.640033', 'no-preference', true],
            ['vp09.00.51.08', 'prefer-hardware', false],
            ['vp09.00.51.08', 'no-preference', false],
            ['vp8', 'no-preference', false],
        ]) {
            try {
                const s = await VideoEncoder.isConfigSupported({ codec, width, height, bitrate, framerate: fps, hardwareAcceleration: hw });
                if (s.supported) { videoConfig = { codec, width, height, bitrate, framerate: fps, hardwareAcceleration: hw }; container = useMp4 ? 'mp4' : 'webm'; break; }
            } catch { /* try next */ }
        }
        if (!videoConfig) throw new Error('No supported WebCodecs video encoder.');

        // Ask where to save while we still have the user gesture.
        let handle;
        try {
            handle = await window.showSaveFilePicker({
                suggestedName: `vinyl_export_${height}p.${container}`,
                types: [container === 'mp4'
                    ? { description: 'MP4 video', accept: { 'video/mp4': ['.mp4'] } }
                    : { description: 'WebM video', accept: { 'video/webm': ['.webm'] } }],
            });
        } catch (e) {
            if (e && e.name === 'AbortError') return; // user picked nothing
            throw e;
        }

        this._showOverlay(label, fps, 'turbo');

        // Guard: huge single files would need the whole PCM in memory.
        for (const track of queue) {
            if (track.file && track.file.size > 500 * 1024 * 1024) {
                throw new Error('Turbo export only supports files up to ~500MB each. Use the real-time fallback.');
            }
        }

        const { Muxer, FileSystemWritableFileStreamTarget } = await import(container === 'mp4' ? MP4_MUXER_URL : MUXER_URL);

        const audioConfig = { codec: 'opus', sampleRate: 48000, numberOfChannels: 2, bitrate: 128000 };
        const aSupport = await AudioEncoder.isConfigSupported(audioConfig);
        if (!aSupport.supported) throw new Error('No supported WebCodecs audio encoder.');

        // File stream â†’ muxer writes straight to disk (positional writes are
        // handled internally by FileSystemWritableFileStreamTarget).
        const writable = await handle.createWritable();
        const muxer = new Muxer(Object.assign({
            target: new FileSystemWritableFileStreamTarget(writable),
            video: container === 'mp4'
                ? { codec: 'avc', width, height, frameRate: fps }
                : { codec: 'V_VP9', width, height, frameRate: fps },
            audio: { codec: 'opus', numberOfChannels: 2, sampleRate: 48000 },
        }, container === 'mp4' ? { fastStart: false } : {}));

        const audioEncoder = new AudioEncoder({
            output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
            error: (e) => console.error('AudioEncoder:', e),
        });
        audioEncoder.configure(audioConfig);

        const videoEncoder = new VideoEncoder({
            output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
            error: (e) => console.error('VideoEncoder:', e),
        });
        videoEncoder.configure(videoConfig);

        const composer = await this._setupComposer(background, config, width, height);
        this.player.pause();
        this.canvas = document.createElement('canvas');
        this.canvas.width = width;
        this.canvas.height = height;
        this.ctx = this.canvas.getContext('2d', { alpha: false });

        const waitDequeue = (enc, max) => new Promise(res => {
            if (enc.encodeQueueSize <= max) return res();
            const h = () => { if (enc.encodeQueueSize <= max) { enc.removeEventListener('dequeue', h); res(); } };
            enc.addEventListener('dequeue', h);
        });

        try {
            /* ---- Phase A: decode + encode audio (0â€“15%) ---- */
            const durations = [];
            const audioCtx = new AudioContext({ sampleRate: 48000 });
            const BLOCK = 48000; // 1s blocks
            let globalSample = 0;
            for (let i = 0; i < queue.length; i++) {
                if (this.cancelRequested) throw new Error('Export cancelled.');
                const track = queue[i];
                this._setTrack(`Audio ${i + 1}/${queue.length}: ${track.title || 'Untitled'}`);
                this._setStatus('Encoding audioâ€¦');
                const buf = await audioCtx.decodeAudioData(await track.file.arrayBuffer());
                durations.push(buf.duration);
                const chL = buf.getChannelData(0);
                const chR = buf.numberOfChannels > 1 ? buf.getChannelData(1) : chL;
                for (let s = 0; s < buf.length && !this.cancelRequested; s += BLOCK) {
                    const n = Math.min(BLOCK, buf.length - s);
                    const data = new Float32Array(n * 2);
                    data.set(chL.subarray(s, s + n), 0);
                    if (chR !== chL) data.set(chR.subarray(s, s + n), n);
                    const ad = new AudioData({
                        format: 'f32-planar', sampleRate: 48000, numberOfFrames: n,
                        numberOfChannels: 2, timestamp: Math.round(globalSample / 48000 * 1e6),
                        data,
                    });
                    audioEncoder.encode(ad);
                    ad.close();
                    globalSample += n;
                    if (audioEncoder.encodeQueueSize > 40) await waitDequeue(audioEncoder, 10);
                }
                this._setProgress(Math.round(((i + 1) / queue.length) * 15));
            }
            await audioEncoder.flush();
            audioEncoder.close();
            await audioCtx.close();

            /* ---- chapters from actual decoded durations ---- */
            let total = 0;
            for (const d of durations) total += d;
            const { chapters } = this._buildChapters(queue, durations, total);
            const totalFrames = Math.max(1, Math.round(total * fps));

            /* ---- Phase B: render + encode video (15â€“95%) ---- */
            const frame = { w: width, h: height };
            let artworkImg = null;
            for (let f = 0; f < totalFrames; f++) {
                if (this.cancelRequested) throw new Error('Export cancelled.');
                const t = f / fps;
                const active = findActive(chapters, t);
                if (active) {
                    const track = queue[active.index];
                    if (track !== frame.lastTrack) {
                        frame.lastTrack = track;
                        artworkImg = await this._extractArtwork(track.file);
                    }
                }
                const state = {
                    title: active ? active.chapter.title : '',
                    artist: active ? active.chapter.artist : '',
                    artworkImg,
                    chapters,
                    currentTime: Math.min(t, total),
                    totalTime: total,
                };
                composer.render(this.ctx, width, height, state, config, t);
                const vf = new VideoFrame(this.canvas, { timestamp: Math.round(t * 1e6), duration: Math.round(1e6 / fps) });
                videoEncoder.encode(vf, { keyFrame: f % (fps * 5) === 0 });
                vf.close();
                if (videoEncoder.encodeQueueSize > 8) await waitDequeue(videoEncoder, 4);
                if (f % 12 === 0) {
                    this._setProgress(15 + Math.round((f / totalFrames) * 80));
                    this._setStatus(`Rendering ${f}/${totalFrames} framesâ€¦`);
                    this._setTrack(active ? `${active.index + 1}. ${active.chapter.title}` : '');
                    await new Promise(r => setTimeout(r, 0)); // yield to UI/cancel
                }
            }
            await videoEncoder.flush();
            videoEncoder.close();

            muxer.finalize();
            await writable.close();

            this._setProgress(100);
            this._setStatus('Done!');
            this.player.showNotification('Turbo export complete!', 'success');
        } catch (e) {
            try { videoEncoder.close(); } catch { /* already closed */ }
            try { audioEncoder.close(); } catch { /* already closed */ }
            try { await writable.abort(); } catch { try { await writable.close(); } catch { /* ignore */ } }
            console.warn('Turbo export ended:', e);
            this.player.showNotification(e.message === 'Export cancelled.' ? 'Export cancelled.' : `Export failed: ${e.message}`, 'error');
        } finally {
            // Canvas no longer needed
        }

        if (this.cancelRequested) { this._finishExport(); return; }
        setTimeout(() => this._finishExport(), 1500);
    }

    _extractArtwork(file) {
        if (!file || !window.jsmediatags) return Promise.resolve(null);
        return new Promise(resolve => {
            try {
                window.jsmediatags.read(file, {
                    onSuccess: (result) => {
                        const pic = result.tags?.picture;
                        if (!pic) return resolve(null);
                        try {
                            let binary = '';
                            const data = pic.data;
                            for (let i = 0; i < data.length; i++) binary += String.fromCharCode(data[i]);
                            const img = new Image();
                            img.onload = () => resolve(img);
                            img.onerror = () => resolve(null);
                            img.src = `data:${pic.format};base64,${btoa(binary)}`;
                        } catch { resolve(null); }
                    },
                    onError: () => resolve(null),
                });
            } catch { resolve(null); }
        });
    }

    /* ================= 2. Streaming (MediaRecorder, real time) ================= */

    async startStreamingExport({ width, height, label, fps, background, config }) {
        this.isExporting = true;
        this.cancelRequested = false;
        this.fps = fps;
        const overlay = document.getElementById('exportProgressOverlay');
        if (overlay) overlay.style.display = 'flex';
        this._setProgress(0);
        this._setRes(`${label} â€¢ ${fps}fps â€¢ real-time`);

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d', { alpha: false });
        const composer = await this._setupComposer(background, config, width, height);

        const queue = this.player.playlistManager.queue;
        if (!queue.length) {
            this.player.showNotification('Playlist is empty!', 'error');
            this._finishExport();
            return;
        }

        const mimeTypes = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
        const mimeType = mimeTypes.find(type => MediaRecorder.isTypeSupported(type));
        if (!mimeType) {
            this.player.showNotification('Streaming video export is not supported in this browser.', 'error');
            this._finishExport();
            return;
        }

        let audioStream = null;
        let recorder;
        const chunks = [];
        const cancelBtn = document.getElementById('exportCancelBtn');
        const cancel = () => { this.cancelRequested = true; };
        cancelBtn?.addEventListener('click', cancel, { once: true });

        let durations, total, chapters;
        try {
            this.player.pause();
            ({ durations, total } = await this._prepareAllTracks(queue));
            ({ chapters } = this._buildChapters(queue, durations, total));
        } catch (e) {
            this.player.showNotification(e.message, 'error');
            this._finishExport();
            return;
        }

        const canvasStream = canvas.captureStream(fps);
        let elapsed = 0;
        let renderFrame;

        try {
            for (let i = 0; i < queue.length; i++) {
                if (this.cancelRequested) break;
                const track = queue[i];
                await this.player.prepareTrackForExport(track);
                const media = track.isVideo ? this.player.localVideo : this.player.localAudio;
                if (!audioStream) {
                    const captured = media.captureStream?.();
                    if (!captured) throw new Error('This browser cannot capture audio for export.');
                    audioStream = new MediaStream(captured.getAudioTracks());
                    audioStream.getTracks().forEach(track => canvasStream.addTrack(track));
                    recorder = new MediaRecorder(canvasStream, { mimeType, videoBitsPerSecond: 8_000_000, audioBitsPerSecond: 192_000 });
                    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
                    recorder.start(1000);
                }

                this._setTrack(`${i + 1}/${queue.length}: ${track.title || 'Untitled'}`);
                this._setStatus('Recording in real timeâ€¦');
                const start = performance.now();
                await media.play();
                await new Promise((resolve, reject) => {
                    const tick = () => {
                        if (this.cancelRequested) { resolve(); return; }
                        const current = Number.isFinite(media.currentTime) ? media.currentTime : ((performance.now() - start) / 1000);
                        const globalT = elapsed + current;
                        const active = findActive(chapters, globalT);
                        const state = {
                            title: active ? active.chapter.title : '',
                            artist: active ? active.chapter.artist : '',
                            artworkImg: this.player.albumCoverImg,
                            chapters,
                            currentTime: globalT,
                            totalTime: total,
                        };
                        composer.render(this.ctx, width, height, state, config, globalT);
                        this._setProgress(Math.min(94, Math.round((globalT / total) * 94)));
                        const done = media.ended || current >= (media.duration - 0.05);
                        if (done) { resolve(); return; }
                        renderFrame = requestAnimationFrame(tick);
                    };
                    media.addEventListener('error', () => reject(new Error('Unable to read media during export.')), { once: true });
                    tick();
                });
                cancelAnimationFrame(renderFrame);
                media.pause();
                elapsed += durations[i] || media.duration || 0;
                this.player.cleanupTrack(track);
            }

            recorder?.stop();
            await new Promise(resolve => recorder ? recorder.addEventListener('stop', resolve, { once: true }) : resolve());
            if (this.cancelRequested) throw new Error('Export cancelled.');
            const blob = new Blob(chunks, { type: mimeType });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `vinyl_export_${height}p.webm`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            this._setProgress(100);
            this._setStatus('Done!');
            this.player.showNotification('Export complete!', 'success');
        } catch (error) {
            recorder?.stop();
            console.error('Streaming export failed:', error);
            this.player.showNotification(error.message === 'Export cancelled.' ? error.message : `Export failed: ${error.message}`, 'error');
        } finally {
            canvasStream.getTracks().forEach(track => track.stop());
            audioStream?.getTracks().forEach(track => track.stop());
            this._finishExport();
        }
    }

    /* ================= 3. FFmpeg-wasm (legacy fallback) ================= */

    async startFFmpegExport({ width, height, label, fps, background, config }) {
        this.fps = fps;
        this._showOverlay(label, fps, 'ffmpeg-wasm');
        this._setStatus('Loading FFmpeg...');

        this.canvas = document.createElement('canvas');
        this.canvas.width = width;
        this.canvas.height = height;
        this.ctx = this.canvas.getContext('2d', { alpha: false });
        const composer = await this._setupComposer(background, config, width, height);

        const ffmpeg = this.player.ffmpeg;
        try {
            if (!ffmpeg.loaded) await ffmpeg.load(this.player._ffmpegCoreURLs());
        } catch (e) {
            this.player.showNotification('Failed to load FFmpeg: ' + e.message, 'error');
            this._finishExport();
            return;
        }

        const queue = this.player.playlistManager.queue;
        if (!queue.length) {
            this.player.showNotification('Playlist is empty!', 'error');
            this._finishExport();
            return;
        }

        this.player.pause();

        try {
            const { durations, total } = await this._prepareAllTracks(queue);
            const { chapters } = this._buildChapters(queue, durations, total);
            const totalFrames = Math.max(1, Math.round(total * this.fps));
            const audioFiles = [];
            let renderedFrames = 0;
            let completedDuration = 0;

            for (let i = 0; i < queue.length; i++) {
                if (this.cancelRequested) {
                    this.player.showNotification('Export cancelled.', 'error');
                    for (let k = 0; k < renderedFrames; k++) await ffmpeg.deleteFile(`frame_${String(k).padStart(6, '0')}.jpg`).catch(() => {});
                    for (const f of audioFiles) await ffmpeg.deleteFile(f).catch(() => {});
                    this._finishExport();
                    return;
                }

                const track = queue[i];
                const duration = durations[i];
                const frameCount = Math.max(1, Math.round(duration * this.fps));
                this._setTrack(`Track ${i + 1}/${queue.length}: ${track.title || 'Unknown'}`);

                this._setStatus(`Capturing audio for track ${i + 1}...`);
                const audioData = await this.player.captureTrackAudio(track);
                const audioFileName = `audio_${i}.wav`;
                await ffmpeg.writeFile(audioFileName, audioData);
                audioFiles.push(audioFileName);

                const PIPELINE_WINDOW = 6;
                let nextFrameInTrack = 0;
                const activeTasks = new Set();
                let firstError = null;

                const encodeAndWrite = async (frameName) => {
                    const blob = await new Promise(resolve => this.canvas.toBlob(resolve, 'image/jpeg', 0.7));
                    if (!blob) throw new Error(`Failed to encode frame ${frameName}`);
                    const buffer = await blob.arrayBuffer();
                    await ffmpeg.writeFile(frameName, new Uint8Array(buffer));
                };

                while (nextFrameInTrack < frameCount && !this.cancelRequested) {
                    const t = completedDuration + (nextFrameInTrack / this.fps);
                    const active = findActive(chapters, t);
                    const state = {
                        title: active ? active.chapter.title : '',
                        artist: active ? active.chapter.artist : '',
                        artworkImg: this.player.albumCoverImg,
                        chapters,
                        currentTime: t,
                        totalTime: total,
                    };
                    composer.render(this.ctx, width, height, state, config, t);
                    const frameName = `frame_${String(renderedFrames).padStart(6, '0')}.jpg`;
                    renderedFrames++;
                    nextFrameInTrack++;

                    const task = encodeAndWrite(frameName)
                        .catch(e => { if (!firstError) firstError = e; })
                        .finally(() => activeTasks.delete(task));
                    activeTasks.add(task);

                    if (activeTasks.size >= PIPELINE_WINDOW) {
                        await Promise.race(activeTasks);
                        if (firstError) break;
                        this._setProgress(Math.round((renderedFrames / totalFrames) * 85));
                        this._setStatus(`Rendering frames... ${renderedFrames}/${totalFrames}`);
                    }
                }
                await Promise.all(activeTasks);
                if (firstError) throw firstError;

                this.player.cleanupTrack(track);
                completedDuration += duration;
            }

            if (this.player.currentExportTrack) {
                this.player.cleanupTrack(this.player.currentExportTrack);
                this.player.currentExportTrack = null;
            }

            let audioListContent = '';
            for (const file of audioFiles) audioListContent += `file '${file}'\n`;
            await ffmpeg.writeFile('audio_list.txt', new TextEncoder().encode(audioListContent));

            this._setProgress(88);
            this._setStatus('Encoding video...');
            await ffmpeg.exec([
                '-f', 'concat', '-safe', '0', '-i', 'audio_list.txt',
                '-framerate', String(this.fps),
                '-i', 'frame_%06d.jpg',
                '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast', '-crf', '28',
                '-c:a', 'aac', '-b:a', '128k',
                '-map', '0:a', '-map', '1:v', '-shortest',
                'output.mp4',
            ]);

            this._setProgress(95);
            this._setStatus('Preparing download...');
            const data = await ffmpeg.readFile('output.mp4');
            const outBlob = new Blob([data.buffer], { type: 'video/mp4' });
            const url = URL.createObjectURL(outBlob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `vinyl_export_${height}p.mp4`;
            a.click();
            URL.revokeObjectURL(url);

            this._setProgress(100);
            this._setStatus('Done!');
            this.player.showNotification('Export complete! Downloading...', 'success');

            for (let i = 0; i < renderedFrames; i++) await ffmpeg.deleteFile(`frame_${String(i).padStart(6, '0')}.jpg`).catch(() => {});
            for (const f of audioFiles) await ffmpeg.deleteFile(f).catch(() => {});
            await ffmpeg.deleteFile('audio_list.txt').catch(() => {});
            await ffmpeg.deleteFile('output.mp4').catch(() => {});
        } catch (error) {
            console.error('Export failed:', error);
            this.player.showNotification('Export Failed: ' + error.message, 'error');
        } finally {
            setTimeout(() => this._finishExport(), 1500);
        }
    }
}
