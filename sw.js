/* Offline-Cache: App läuft nach dem ersten Öffnen ohne Internet. Einträge werden nie gesendet; für Benachrichtigungen gehen nur Uhrzeiten und verschlüsselte Texte raus (melder.js). */
const CACHE = 'arbeitszeit-v10';
const FILES = ['./', 'index.html', 'melder.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  ...['sans-latin-400', 'sans-latin-500', 'sans-latin-600', 'mono-latin-500', 'mono-latin-600'].map((n) => `fonts/ibm-plex-${n}-normal.woff2`)];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Netz zuerst (damit Updates ankommen), sonst Cache
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))));
});

// Erinnerung vom Boten (melder.js). Immer etwas anzeigen, sonst nimmt das iPhone die Anmeldung weg.
self.addEventListener('push', (e) => {
  let x = {}; try { x = e.data.json() || {}; } catch (f) { /* ohne Text */ }
  e.waitUntil(self.registration.showNotification(String(x.titel || 'Arbeitszeit'), { body: String(x.text || 'Schau kurz in die App.'), icon: 'icon-192.png', tag: 'erinnerung', renotify: true }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => { const c = cs.find((w) => w.url.startsWith(self.registration.scope)); return c ? c.focus() : self.clients.openWindow('./'); }));
});
