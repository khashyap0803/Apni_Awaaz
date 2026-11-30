// Service worker: network-first for the app shell (always fresh when online),
// cache fallback so the app opens and quick phrases work offline.
const VERSION = 'apni-awaaz-v11';
const SHELL = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/css/app.css',
  '/icons/icon.svg',
  '/icons/icon-maskable.svg',
  '/icons/icon-192.png',
  '/icons/apple-touch-icon.png',
  '/js/app.js',
  '/js/state.js',
  '/js/ui.js',
  '/js/i18n.js',
  '/js/db.js',
  '/js/profile.js',
  '/js/api.js',
  '/js/speech.js',
  '/js/components.js',
  '/js/samples.js',
  '/js/yesno.js',
  '/js/data/conditions.js',
  '/js/data/languages.js',
  '/js/data/phrases.js',
  '/js/data/demo.js',
  '/js/audio/dsp.js',
  '/js/audio/dtw.js',
  '/js/audio/wav.js',
  '/js/audio/decode.js',
  '/js/audio/recorder.js',
  '/js/audio/capture-worklet.js',
  '/js/engine/translit.js',
  '/js/engine/textmatch.js',
  '/js/engine/acoustic.js',
  '/js/engine/fusion.js',
  '/js/engine/recognizer.js',
  '/js/screens/onboarding.js',
  '/js/screens/teach.js',
  '/js/screens/home.js',
  '/js/screens/confirm.js',
  '/js/screens/done.js',
  '/js/screens/phrases.js',
  '/js/screens/progress.js',
  '/js/screens/family.js',
  '/js/screens/settings.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(VERSION)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('apni-awaaz-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(async () => (await caches.match(req)) || (req.mode === 'navigate' ? caches.match('/index.html') : Response.error()))
  );
});
