const CACHE_NAME = 'spb-pwa-v4';
const STATIC_ASSETS = [
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/images/logo.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  // Never cache API, admin, or third-party payment/analytics calls
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/admin')
  ) {
    return;
  }

  // Network-first (no-store) for HTML navigations so installed apps always load the latest deploy
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request, { cache: 'no-store' })
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match('/')))
    );
    return;
  }

  // Cache-first for hashed Vite assets, images, and icons — never cache HTML error fallbacks
  if (
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/images/') ||
    url.pathname.startsWith('/icons/')
  ) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ||
          fetch(request).then((res) => {
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            if (res.ok && !ct.includes('text/html')) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
            }
            return res;
          })
      )
    );
  }
});

// Receive High-Priority Web Push messages even when phone is locked or app is closed
self.addEventListener('push', (event) => {
  let data = {
    title: 'Satish Pustak Bhandar',
    body: 'You have a new store update!',
    url: '/',
    vibrate: [300, 120, 300, 120, 500],
    requireInteraction: true,
    renotify: true,
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      data = { ...data, ...parsed };
    }
  } catch {
    const text = event.data?.text?.();
    if (text) data.body = text;
  }

  const showNotif = self.registration.showNotification(data.title || 'Satish Pustak Bhandar', {
    body: data.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data: { url: data.url || '/' },
    vibrate: Array.isArray(data.vibrate) ? data.vibrate : [300, 120, 300, 120, 500],
    requireInteraction: Boolean(data.requireInteraction),
    tag: data.tag || 'spb-alert',
    renotify: data.renotify !== false,
    silent: false,
  });

  // Also wake any open SPB Manager window immediately so voice + buzzer fire with 0s delay
  const notifyOpenTabs = self.clients
    .matchAll({ type: 'window', includeUncontrolled: true })
    .then((clientsList) => {
      for (const client of clientsList) {
        client.postMessage({ type: 'SPB_PUSH_RECEIVED', data });
      }
    })
    .catch(() => {});

  event.waitUntil(Promise.all([showNotif, notifyOpenTabs]));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification?.data?.url || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsList) => {
      for (const client of clientsList) {
        if ('focus' in client) {
          client.navigate(targetUrl).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
