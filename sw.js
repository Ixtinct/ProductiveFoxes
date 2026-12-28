'use strict';
// App code: newest version when online, saved copy when offline.
// Art and fonts: saved copy right away, refreshed in the background.
const CACHE = 'notebook-app-v4', INBOX = 'notebook-inbox';
const FILES = ['./', 'app.css', 'app.js', 'sync.js', 'merge.js', 'sync-config.js', 'firebase.js', 'manifest.webmanifest', 'kalam.woff2', 'icon-192.png', 'icon-512.png', 'maskable-512.png',
  ...['pagoda', 'coast', 'coast-tall', 'wave', 'lanterns', 'serpent', 'tea', 'papyrus'].map(n => `${n}.webp`)];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(ks => Promise.all(ks.filter(k => k.startsWith('notebook-app-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));

async function refresh(req, key) {
  const r = await fetch(req, { cache: 'no-cache' });
  if (r.ok) await (await caches.open(CACHE)).put(key, r.clone());
  return r;
}
async function fromCache(key) { return (await caches.open(CACHE)).match(key); }
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (e.request.method === 'POST' && url.pathname.endsWith('/share-target')) return e.respondWith(receive(e.request));
  if (e.request.method !== 'GET') return;
  const page = e.request.mode === 'navigate', key = page ? './' : url.origin + url.pathname, req = page ? './' : e.request.url;
  if (/\.(webp|png|woff2)$/.test(url.pathname)) {
    const fresh = refresh(req, key); e.waitUntil(fresh.catch(() => {}));
    return e.respondWith(fromCache(key).then(c => c || fresh));
  }
  e.respondWith((async () => {
    const fresh = refresh(req, key), slow = new Promise((_, no) => setTimeout(no, 3000, new Error('slow')));
    e.waitUntil(fresh.catch(() => {}));
    try { return await Promise.race([fresh, slow]); } catch { return (await fromCache(key)) || fresh; }
  })());
});
async function receive(request) {
  try {
    const files = (await request.formData()).getAll('notes').filter(f => typeof f !== 'string' && f.size < 20e6);
    await (await caches.open(INBOX)).put('shared', new Response(JSON.stringify(await Promise.all(files.map(f => f.text())))));
  } catch { /* the app opens normally if the file can't be read */ }
  return Response.redirect('./?shared=1', 303);
}
