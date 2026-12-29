// Offline support: serve the app from cache, refresh the cache in the background.
const CACHE = 'finance-tracker-v20';
const ASSETS = ['./', './index.html', './styles.css', './app.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './maskable-512.png', './pdf.min.mjs', './pdf.worker.min.mjs'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Files shared to the app from Android's Share menu: keep them on the phone for the app to pick up, then open it
const SHARED = 'finance-tracker-shared';
async function receiveShare(req) {
  const form = await req.formData(), files = form.getAll('files').filter(f => f && f.size), cache = await caches.open(SHARED);
  for (const k of await cache.keys()) await cache.delete(k);
  await Promise.all(files.map((f, i) => cache.put(new Request(`./shared-file-${i}`), new Response(f, { headers: { 'content-type': f.type || 'application/octet-stream', 'x-name': encodeURIComponent(f.name || `shared-${i}`) } }))));
  return Response.redirect(`./?shared=${files.length}`, 303);
}
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method === 'POST' && new URL(req.url).pathname.endsWith('/share')) { e.respondWith(receiveShare(req).catch(() => Response.redirect('./?shared=0', 303))); return; }
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async cache => {
    const cached = await cache.match(req, { ignoreSearch: true });
    const network = fetch(req, { cache: 'no-cache' }).then(res => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => cached);
    return cached || network;
  }));
});
