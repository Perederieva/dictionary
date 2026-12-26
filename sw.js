const CACHE = 'slovnychok-2.15.5';
const SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/styles.css',
  'css/skins.css',
  'js/access.js',
  'js/ai.js',
  'js/cats.js',
  'js/retag.js',
  'js/api.js',
  'js/backup.js',
  'js/config.js',
  'js/learn.js',
  'js/lists.js',
  'js/main.js',
  'js/meta.js',
  'js/prefs.js',
  'js/push.js',
  'js/starter.js',
  'js/stats.js',
  'js/gram.js',
  'js/review.js',
  'js/vex.js',
  'data/grammar-b1.json', 'data/grammar-review.json', 'data/gerund-infinitive-1.png', 'data/gerund-infinitive-2.png', 'data/gerund-infinitive-3.png',
  'js/store.js',
  'js/teacher.js',
  'js/text.js',
  'js/theme.js',
  'js/util.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png'
];
const WAIT_MS = 4000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function fromCache(req) {
  return caches.match(req, { ignoreSearch: true }).then((r) => r || (req.mode === 'navigate' ? caches.match('./') : null));
}

function networkFirst(req) {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (r) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(r);
    };
    const timer = setTimeout(() => {
      fromCache(req).then((r) => { if (r) finish(r); });
    }, WAIT_MS);
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        finish(res);
      })
      .catch(() => {
        fromCache(req).then((r) => {
          if (r) finish(r);
          else if (!done) {
            done = true;
            clearTimeout(timer);
            reject(new Error('offline'));
          }
        });
      });
  });
}

function cacheFirst(req) {
  return caches.open(CACHE).then((c) => c.match(req, { ignoreSearch: true }).then((hit) => {
    if (hit) return hit;
    if (req.mode === 'navigate') return c.match('./').then((r) => r || networkFirst(req));
    return networkFirst(req);
  }));
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(cacheFirst(req));
});

self.addEventListener('push', (e) => {
  let data = {};
  try {
    data = e.data ? e.data.json() : {};
  } catch (err) {
    data = { body: e.data ? e.data.text() : '' };
  }
  e.waitUntil(self.registration.showNotification(data.title || 'Словничок', {
    body: data.body || '',
    icon: 'icons/icon-192.png',
    badge: 'icons/icon-192.png',
    tag: 'slovnychok-daily',
    data: { url: data.url || './' }
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const c of list) {
        if (c.url.startsWith(self.registration.scope) && 'focus' in c) return c.focus();
      }
      return self.clients.openWindow(url);
    })
  );
});
