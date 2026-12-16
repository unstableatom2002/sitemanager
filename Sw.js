const CACHE = 'site-manager-v3';
const ASSETS = ['./', './index.html', './manifest.json', './config.js'];
const NOTIF_ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 512 512'%3E%3Crect width='512' height='512' rx='96' fill='%230e1014'/%3E%3Ccircle cx='256' cy='256' r='140' fill='none' stroke='%236ee7b7' stroke-width='24'/%3E%3Cpath d='M190 260l50 50 100-100' fill='none' stroke='%236ee7b7' stroke-width='28' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E";

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const req = e.request;
  e.respondWith(
    caches.match(req).then(cached => {
      const network = fetch(req).then(res => {
        if (res && res.status === 200 && (res.type === 'basic' || res.type === 'cors')) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});

/* ---------- PUSH ---------- */
self.addEventListener('push', (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch (_) {}
  const title = data.title || 'Site Manager';
  const opts = {
    body: data.body || 'You have work to check',
    icon: NOTIF_ICON,
    badge: NOTIF_ICON,
    tag: data.tag || 'site-manager',
    renotify: false,
    data: { url: './' }
  };
  e.waitUntil(self.registration.showNotification(title, opts));
});

/* ---------- PERIODIC BACKGROUND SYNC (Android only) ---------- */
self.addEventListener('periodicsync', (e) => {
  if (e.tag === 'daily-reminder') {
    e.waitUntil(sendPeriodicReminder());
  }
});

async function sendPeriodicReminder() {
  try {
    // SW cannot read localStorage — use the client to check via message
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (clients.length) return; // app is open, client handles it

    // Check if we already reminded today
    const lastSent = await getLastReminder();
    const today = new Date().toISOString().slice(0, 10);
    if (lastSent === today) return;

    // Generic reminder — we can't read task data from the SW
    await self.registration.showNotification('📋 Site Manager', {
      body: 'Open the app to check today\'s work',
      icon: NOTIF_ICON,
      badge: NOTIF_ICON,
      tag: 'daily-reminder'
    });
    await setLastReminder(today);
  } catch (e) {
    console.warn('periodicsync:', e);
  }
}

/* Tiny IndexedDB helpers for the periodic reminder state */
function idbOpen() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open('site-manager-sw', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('meta'); };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function getLastReminder() {
  try {
    const db = await idbOpen();
    return await new Promise((resolve) => {
      const tx = db.transaction('meta', 'readonly');
      const req = tx.objectStore('meta').get('lastReminder');
      req.onsuccess = () => resolve(req.result || '');
      req.onerror = () => resolve('');
    });
  } catch (_) { return ''; }
}
async function setLastReminder(date) {
  try {
    const db = await idbOpen();
    await new Promise((resolve) => {
      const tx = db.transaction('meta', 'readwrite');
      tx.objectStore('meta').put(date, 'lastReminder');
      tx.oncomplete = resolve;
    });
  } catch (_) {}
}

/* ---------- NOTIFICATION CLICK ---------- */
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const c of list) {
        if (c.url.includes(self.location.origin) && 'focus' in c) return c.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow('./');
    })
  );
});
