/* Mes Vencido · funciona sin internet y avisa cuando hay versión nueva.
   Este archivo no hay que tocarlo al subir un index.html nuevo. */
const CACHE = 'mesvencido-v1';
const SCOPE = self.registration.scope;              // https://…/Control-Finanzas/
const PAGE = new URL('index.html', SCOPE).href;
const SERVED = new URL('__servida', SCOPE).href;     // huella de la versión que tiene abierta la app
const LOCAL = ['manifest.json', 'icono-192.png', 'icono-512.png'].map(f => new URL(f, SCOPE).href);
const LIBS = ['https://cdn.jsdelivr.net/npm/lucide@0.468.0/dist/umd/lucide.min.js', 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2'];
const LIB_HOSTS = ['cdn.jsdelivr.net', 'cdnjs.cloudflare.com'];

const hash = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map(b => b.toString(16).padStart(2, '0')).join('');
const isApp = text => text.includes('mesvencido.finanzas.v1') && text.trimEnd().endsWith('</html>');   // evita guardar un 404 o la página de un wifi público

self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await refresh().catch(() => {});
    await Promise.allSettled(LOCAL.map(u => fetch(u, { cache: 'no-cache' }).then(r => r.ok && c.put(u, r))));
    await Promise.allSettled(LIBS.map(u => fetch(u, { mode: 'cors' }).then(r => r.ok && c.put(u, r))));
  })());
});
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('mesvencido-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

/* Descarga la última versión publicada y la deja lista para la próxima apertura. */
let busy = null;
function refresh() {
  return busy || (busy = (async () => {
    const r = await fetch(PAGE, { cache: 'no-store' });
    if (!r.ok) return;
    const text = await r.text();
    if (isApp(text)) await (await caches.open(CACHE)).put(PAGE, new Response(text, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  })().finally(() => { busy = null; }));
}

async function page() {
  const c = await caches.open(CACHE), hit = await c.match(PAGE);
  let text;
  if (hit) text = await hit.text();
  else {
    const r = await fetch(PAGE, { cache: 'no-store' });
    if (!r.ok) return r;
    text = await r.text();
    if (isApp(text)) await c.put(PAGE, new Response(text, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  }
  await c.put(SERVED, new Response(await hash(text)));
  return new Response(text, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  if (req.mode === 'navigate') {
    const root = new URL(SCOPE).pathname;
    if (url.origin === location.origin && (url.pathname === root || url.pathname === root + 'index.html')) {
      e.respondWith(page());
      e.waitUntil(refresh().catch(() => {}));      // así una versión dañada nunca se queda pegada
    }
    return;
  }
  if (LOCAL.includes(url.href)) {                   // ícono y ficha: lo guardado primero, y se renueva por detrás
    e.respondWith((async () => {
      const c = await caches.open(CACHE), hit = await c.match(url.href);
      const net = fetch(url.href, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(url.href, r.clone()); return r; });
      if (hit) { net.catch(() => {}); return hit; }
      return net;
    })());
    return;
  }
  if (LIB_HOSTS.includes(url.hostname)) {           // librerías con versión fija: una sola descarga
    e.respondWith((async () => {
      const c = await caches.open(CACHE), hit = await c.match(url.href);
      if (hit) return hit;
      const r = await fetch(url.href, { mode: 'cors', credentials: 'omit' });
      if (r.ok) c.put(url.href, r.clone());
      return r;
    })());
  }
  // Todo lo demás (la nube de Supabase) va directo a internet, sin guardarse aquí
});

self.addEventListener('message', e => {
  if (!e.data || e.data.type !== 'check') return;
  e.waitUntil((async () => {
    try { await refresh(); } catch (err) { return; }
    const c = await caches.open(CACHE), cur = await c.match(PAGE), srv = await c.match(SERVED);
    if (cur && srv && await srv.text() !== await hash(await cur.text())) e.source.postMessage({ type: 'update' });
  })());
});
