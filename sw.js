/* Service worker: primero la red (así las actualizaciones llegan en la siguiente carga);
   la caché solo se usa sin conexión. Los clips de voz son la excepción: no cambian, así que se
   guardan aparte y se sirven primero desde la caché. VOZ_V es la huella de las grabaciones: la escribe
   tools/cortar-voz.py y va en la dirección de cada clip, para que nunca suene una copia antigua. */
const CACHE = 'bosque-letras-v11';
const VOZ_V = '2da2d145';
const VOZ = 'bosque-voz-' + VOZ_V;
importScripts('js/voces.js?v=' + VOZ_V);
const FONTS = ['andika-latin-400', 'andika-latin-700', 'baloo-2-latin-600', 'baloo-2-latin-800', 'nunito-latin-600', 'nunito-latin-700', 'nunito-latin-900'].map(f => `fonts/${f}-normal.woff2`);
const ASSETS = ['./', 'index.html', 'fichas.html', 'manifest.webmanifest', 'css/style.css', 'css/fuentes.css',
  ...['data', 'voces', 'store', 'audio', 'strokes', 'tracing', 'icons', 'confetti', 'twotap', 'activities', 'app'].map(f => `js/${f}.js`),
  ...['lia.webp', 'lia-feliz.webp', 'lia-duerme.webp', 'bosque.webp', 'icono-48.png', 'icono-180.png', 'icono-192.png', 'icono-512.png'].map(f => `img/${f}`),
  ...FONTS];
const CLIPS = [...new Set(Object.values(VOCES).map(v => `audio/voz/${v[0]}.mp3?v=${VOZ_V}`))];

/* Baja toda la voz en segundo plano, de pocos en pocos, para poder jugar sin conexión. */
async function guardarVoz() {
  const c = await caches.open(VOZ), hay = new Set((await c.keys()).map(r => r.url));
  const faltan = CLIPS.filter(u => !hay.has(new URL(u, self.registration.scope).href));
  const uno = async () => { while (faltan.length) await c.add(new Request(faltan.pop(), { cache: 'reload' })).catch(() => {}); };
  await Promise.all([uno(), uno(), uno(), uno()]);
}
/* Safari pide el audio por trozos (Range) y no acepta la respuesta entera: se le da el trozo pedido. */
async function trozo(req, res) {
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.get('range') || '');
  if (!m || !res || res.status !== 200) return res;
  const b = await res.arrayBuffer(), a = +m[1], z = m[2] ? Math.min(+m[2], b.byteLength - 1) : b.byteLength - 1;
  if (a > z) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${b.byteLength}` } });
  return new Response(b.slice(a, z + 1), { status: 206, headers: { 'content-type': 'audio/mpeg', 'content-range': `bytes ${a}-${z}/${b.byteLength}`, 'content-length': String(z - a + 1), 'accept-ranges': 'bytes' } });
}
async function voz(req) {
  const c = await caches.open(VOZ);
  let hit = await c.match(req.url);
  if (!hit) {
    hit = await fetch(req.url, { cache: 'reload' });
    if (hit.ok) await c.put(req.url, hit.clone());
  }
  return trozo(req, hit);
}

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith('bosque-') && k !== CACHE && k !== VOZ).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('message', e => { if (e.data === 'guardar-voz') e.waitUntil(guardarVoz()); });
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.location.origin)) return;
  if (e.request.url.includes('/audio/voz/')) { e.respondWith(voz(e.request)); return; }
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request).then(hit => hit || (e.request.mode === 'navigate' ? caches.match('index.html') : undefined)))
  );
});
