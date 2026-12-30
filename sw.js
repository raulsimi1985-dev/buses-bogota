// Permite instalar la app. Busca primero la versión nueva (así los cambios llegan solos),
// pero si la señal está mala o no hay, a los 3 segundos abre con la que quedó guardada en el celular.
const C = 'buses-v44';
const FILES = ['./', './manifest.json', './icon-192.png', './vista3d.js', './ciudad3d.js', './leaflet/leaflet.js', './leaflet/leaflet.css', './leaflet/images/marker-icon.png', './leaflet/images/marker-icon-2x.png', './leaflet/images/marker-shadow.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(FILES.map(f => new Request(f, {cache: 'reload'}))))); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('buses-') && x !== C && x !== 'buses-datos').map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin || u.pathname.endsWith('.pb') || u.pathname.includes('/data/') || e.request.method !== 'GET') return;
  const key = e.request.mode === 'navigate' ? './' : e.request; // con ?seguir=… es la misma página
  const saved = () => caches.open(C).then(c => c.match(key));
  if (u.pathname.includes('/leaflet/')){ e.respondWith(saved().then(r => r || fetch(e.request).then(n => { if (n.ok){ const cp = n.clone(); caches.open(C).then(c => c.put(key, cp)).catch(() => {}); } return n; }))); return; } // la librería del mapa no cambia
  const net = fetch(e.request).then(r => { if (r.ok){ const cp = r.clone(); caches.open(C).then(c => c.put(key, cp)).catch(() => {}); } return r; });
  e.waitUntil(net.catch(() => {}));
  const slow = new Promise(ok => setTimeout(ok, 3000)).then(saved).then(r => r || net);
  e.respondWith(Promise.race([net, slow]).catch(() => saved().then(r => r || Response.error())));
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
