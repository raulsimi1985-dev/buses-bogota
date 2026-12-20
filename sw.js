// Permite instalar la app. Siempre busca la versión nueva primero (así los cambios llegan solos).
const C = 'buses-v34';
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(['./', './index.html', './manifest.json', './icon-192.png']))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== C && x !== 'buses-datos').map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || u.pathname.endsWith('.pb') || u.pathname.includes('/data/') || e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then(r => { const cp = r.clone(); caches.open(C).then(c => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request)));
});

// Avisos con la app cerrada
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch(x){ d = {title: 'Buses Bogotá', body: e.data ? e.data.text() : ''}; }
  e.waitUntil(self.registration.showNotification(d.title || 'Buses Bogotá', {body: d.body || '', icon: 'icon-192.png', badge: 'icon-192.png', tag: d.tag || 'bus', renotify: !d.silent, silent: !!d.silent, vibrate: d.silent ? undefined : [400, 200, 400, 200, 600], requireInteraction: true}));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(list => { for (const c of list) if ('focus' in c) return c.focus(); return self.clients.openWindow('./'); }));
});
