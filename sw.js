const CACHE_NAME = 'the-loud-one-v2.9.103';
const CORE_SHELL = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/apple-touch-icon.png',
];

function isValidResponseForPath(res, pathname) {
  if (!res || !res.ok || res.redirected) return false;
  if (res.type && res.type !== 'basic' && res.type !== 'default') return false;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (/\.css$/i.test(pathname)) return ct.includes('text/css');
  if (/\.js$/i.test(pathname)) return ct.includes('javascript') || ct.includes('ecmascript');
  if (/\.json$/i.test(pathname)) return ct.includes('json');
  if (pathname === '/' || /\.html$/i.test(pathname)) return ct.includes('text/html');
  return true;
}

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache =>
      Promise.all(
        CORE_SHELL.map(url =>
          fetch(new Request(url, { cache: 'reload' }))
            .then(res => (isValidResponseForPath(res, url) ? cache.put(url, res) : null))
            .catch(() => {})
        )
      )
    )
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys.filter(k => k.startsWith('the-loud-one-') && k !== CACHE_NAME).map(k => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (_) { return; }

  // Never intercept live API routes, testing routes, or peer/socket traffic
  if (url.pathname.startsWith('/api/') || /^\/testing(\/|$)/i.test(url.pathname)) {
    return;
  }

  const sameOrigin = url.origin === self.location.origin;
  const isGoogleFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (!sameOrigin && !isGoogleFont) return;

  // Navigation requests: network-first so updates land immediately, cached shell offline
  if (req.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (isValidResponseForPath(res, '/index.html')) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put('/index.html', copy)).catch(() => {});
          }
          return res;
        })
        .catch(() =>
          caches.match('/index.html')
            .then(r => (r && isValidResponseForPath(r, '/index.html')) ? r : caches.match('/'))
            .then(r => r || Response.error())
        )
    );
    return;
  }

  // Immutable assets & fonts: cache-first
  if (isGoogleFont || url.pathname.startsWith('/assets/') || /\.(png|jpg|jpeg|webp|svg|woff2?|mp3)$/i.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then(hit => {
        if (hit) return hit;
        return fetch(req).then(res => {
          if (res && (res.ok || res.type === 'opaque')) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
          }
          return res;
        });
      })
    );
    return;
  }

  // App JS/CSS/JSON: network-first with strict MIME validation so updates never stall or serve HTML as CSS
  if (/\.(js|css|json)$/i.test(url.pathname)) {
    event.respondWith(
      fetch(req)
        .then(res => {
          if (isValidResponseForPath(res, url.pathname)) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() =>
          caches.match(req).then(hit =>
            (hit && isValidResponseForPath(hit, url.pathname)) ? hit : Response.error()
          )
        )
    );
  }
});
