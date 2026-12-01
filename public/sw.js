const CACHE = 'porta-al-sole-v2';
// 2026-12-01: copia de las últimas listas que se vieron con señal (tareas, reservas…), para verlas sin señal
const CACHE_API = 'porta-al-sole-api-v1';

// Solo íconos y manifest — recursos que NO cambian de nombre entre deploys.
// OJO: no cacheamos '/' ni '/index.html' aquí a propósito (van por red primero).
const STATIC = [
  '/manifest.json',
  '/apple-touch-icon.png',
  '/icon-192.png',
  '/icon-512.png',
  '/customcolor_text-logoname_transparent_background.png',
  '/customcolor_icon_transparent_background.png',
];

// Install - cachear íconos, tolerante a que falte alguno
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.allSettled([
        ...STATIC.map(u => c.add(u)),
        // Copia de la página para poder abrir la app sin señal (se renueva en cada visita con señal)
        fetch('/', { cache: 'no-store' }).then(async r => {
          if (!r.ok) return;
          const html = await r.clone().text();
          await c.put('/index.html', r);
          // y los archivos de la app que nombra la página (JS y CSS del último deploy)
          const archivos = [...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(m => m[1]))];
          await Promise.allSettled(archivos.map(u => c.add(u)));
        }),
      ]))
      .then(() => self.skipWaiting())
  );
});

// Activate - borrar cachés viejos y tomar control de inmediato
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE && k !== CACHE_API).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);

  // Solo manejamos GET; el resto va directo a la red
  if (req.method !== 'GET') return;

  // 1) API - siempre a la red primero. Si responde bien se guarda una copia; si no hay
  //    señal se usa la última copia guardada (así se pueden consultar las listas sin señal).
  if (url.pathname.startsWith('/api/') && url.origin === self.location.origin) {
    e.respondWith(
      fetch(req).then(res => {
        if (res.ok) { const copia = res.clone(); caches.open(CACHE_API).then(c => c.put(req, copia)); }
        return res;
      }).catch(() => caches.open(CACHE_API).then(c => c.match(req, { ignoreVary: true })).then(r => r || new Response(JSON.stringify({ error: 'Sin señal' }), { status: 503, headers: { 'Content-Type': 'application/json' } })))
    );
    return;
  }
  if (url.hostname.includes('onrender.com') || url.hostname.includes('supabase')) {
    e.respondWith(fetch(req).catch(() => caches.match(req)));
    return;
  }

  // Solo cacheamos cosas de nuestro propio origen
  const sameOrigin = url.origin === self.location.origin;

  // 2) Navegación / HTML - NETWORK FIRST.
  //    Esto es lo que arregla la pantalla negra: el index.html siempre
  //    se pide fresco, así apunta a los JS nuevos del último deploy.
  //    Si no hay red, caemos al index.html cacheado (modo offline).
  const isHTML = req.mode === 'navigate' ||
                 (req.headers.get('accept') || '').includes('text/html');
  if (isHTML) {
    e.respondWith(
      fetch(req)
        .then(res => {
          const clone = res.clone();
          caches.open(CACHE).then(c => c.put('/index.html', clone));
          return res;
        })
        .catch(() => caches.match('/index.html', { ignoreVary: true }).then(r => r || caches.match('/', { ignoreVary: true })))
    );
    return;
  }

  // 3) Assets con hash de Vite (/assets/*.js, *.css) - CACHE FIRST.
  //    Su nombre cambia cuando cambia el contenido, así que es seguro
  //    cachearlos para siempre. Si no está en caché, se busca en red.
  if (sameOrigin) {
    e.respondWith(
      caches.match(req, { ignoreVary: true }).then(cached => {
        if (cached) return cached;
        return fetch(req).then(res => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE).then(c => c.put(req, clone));
          }
          return res;
        }).catch(() => cached);
      })
    );
    return;
  }

  // 4) Todo lo demás (dominios externos): red directa
  e.respondWith(fetch(req).catch(() => caches.match(req)));
});

// ── Avisos en el celular (2026-12-01) ─────────────────────────────
// El servidor manda el aviso; acá se muestra como notificación del teléfono.
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Porta al Sole', {
    body: d.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: d.tag || undefined,
    data: { url: d.url || '/' },
  }));
});

// Al tocar el aviso se abre la app (o se trae al frente si ya estaba abierta)
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
      const w = ws.find(c => c.url.startsWith(self.location.origin));
      if (w) { w.focus(); return w.navigate ? w.navigate(url) : null; }
      return self.clients.openWindow(url);
    })
  );
});
