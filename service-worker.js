const CACHE_NAME = 'vinyl-player-v41';
const ASSETS = [
    './',
    './index.html',
    './css/styles.css',
    './js/main.js',
    './js/services/VinylPlayer.js',
    './js/services/ExportEngine.js',
    './js/services/ThemeLibraryUI.js',
    './js/services/PlaylistManager.js',
    './js/services/i18n.js',
    './js/services/HolidayManager.js',
    './js/mp4box.all.min.js',
    './js/jsmediatags.js',
    './manifest.json',
    './images/newfavicon.png',
    './images/newfavicon.svg',
    './images/xmasvinyl.png',
    './images/newvinyl-cover.png',
    './images/newtonearm(ai).png'
];

self.addEventListener('install', (event) => {
    self.skipWaiting();
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then((cache) => cache.addAll(ASSETS))
    );
});

self.addEventListener('activate', (event) => {
    self.clients.claim();
    event.waitUntil(
        caches.keys().then((keys) => {
            return Promise.all(
                keys.map((key) => {
                    if (key !== CACHE_NAME) {
                        return caches.delete(key);
                    }
                })
            );
        })
    );
});

self.addEventListener('fetch', (event) => {
    // Skip cross-origin requests
    if (!event.request.url.startsWith(self.location.origin)) {
        return;
    }

    // Local-first: when served from localhost or a LAN/private IP (a phone
    // reaching this PC's dev server), bypass the SW entirely and always hit
    // the network — the server sends no-cache headers, and stale-while-
    // revalidate would otherwise trap phones on old UI builds. The cache
    // still installs so the app shell is available if the server stops.
    const host = self.location.hostname;
    const isLocalHost = host === 'localhost' || host === '127.0.0.1' || host === '::1'
        || host.endsWith('.local')
        || /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(host);
    if (isLocalHost) {
        return;
    }

    // Navigation Fallback (SPA)
    if (event.request.mode === 'navigate') {
        event.respondWith(
            fetch(event.request).catch(() => {
                return caches.match('./index.html');
            })
        );
        return;
    }

    // Never cache user media or the large FFmpeg runtime response. This keeps
    // the web app from retaining full audio/video files in Cache Storage.
    const pathname = new URL(event.request.url).pathname;
    if (/\.(mp3|m4a|m4b|wav|flac|ogg|mp4|mkv|webm|wasm)$/i.test(pathname)) {
        return;
    }

    event.respondWith(
        caches.match(event.request).then((cachedResponse) => {
            if (cachedResponse) {
                // Stale-While-Revalidate
                fetch(event.request).then((networkResponse) => {
                    if (networkResponse && networkResponse.status === 200 && networkResponse.type === 'basic') {
                        caches.open(CACHE_NAME).then((cache) => {
                            cache.put(event.request, networkResponse);
                        });
                    }
                }).catch(() => { });
                return cachedResponse;
            }

            return fetch(event.request).then((networkResponse) => {
                if (!networkResponse || networkResponse.status !== 200 || networkResponse.type !== 'basic') {
                    return networkResponse;
                }
                const responseToCache = networkResponse.clone();
                caches.open(CACHE_NAME).then((cache) => {
                    cache.put(event.request, responseToCache);
                });
                return networkResponse;
            });
        })
    );
});

// Background Sync (Stub)
self.addEventListener('sync', (event) => {
    console.log('Background Sync event fired', event);
});

// Periodic Sync (Stub)
self.addEventListener('periodicsync', (event) => {
    console.log('Periodic Sync event fired', event);
});

// Push Notifications (Stub)
self.addEventListener('push', (event) => {
    console.log('Push event fired', event);
});
