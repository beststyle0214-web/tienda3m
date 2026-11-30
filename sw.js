// Service worker de Tienda 3M: la tienda abre aunque no haya internet.
//  - Archivos propios: primero la red (para recibir actualizaciones) y, si no hay, la copia guardada.
//  - Librerías de Firebase: copia guardada primero y se renueva en segundo plano.
//  - Firestore/Auth NO pasan por aquí: su propio caché guarda los datos.
// IMPORTANTE: solo borra copias que empiecen por "t3m-" para no tocar las del gestor Punto 3 M.
// Al cambiar archivos de la app, sube VERSION.
const VERSION = 't3m-v13';
const ARCHIVOS = ['./', 'index.html', 'app.js', 'estilos.css', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable.png'];
const CDN_URLS = [
  'https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth-compat.js',
  'https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore-compat.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(VERSION)
      .then(async (c) => {
        await c.addAll(ARCHIVOS);
        await Promise.all(CDN_URLS.map((u) => c.add(new Request(u, { mode: 'no-cors' })).catch(() => {})));
      })
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((claves) => Promise.all(claves.filter((k) => k.startsWith('t3m-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // La página de descarga y el APK pasan directo (no se guardan en la caché de la app).
  if (url.origin === self.location.origin && (/\.apk$/i.test(url.pathname) || /descargar\.html$/i.test(url.pathname))) return;

  if (url.origin === self.location.origin) {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copia = res.clone();
            caches.open(VERSION).then((c) => c.put(req, copia));
          }
          return res;
        })
        .catch(() =>
          caches.match(req, { ignoreSearch: true }).then((r) => r || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())),
        ),
    );
    return;
  }

  if (url.hostname === 'www.gstatic.com') {
    e.respondWith(
      caches.match(req).then((guardado) => {
        const red = fetch(req)
          .then((res) => {
            if (res && (res.ok || res.type === 'opaque')) {
              const copia = res.clone();
              caches.open(VERSION).then((c) => c.put(req, copia));
            }
            return res;
          })
          .catch(() => guardado || Response.error());
        return guardado || red;
      }),
    );
  }
});

// Al tocar un aviso de pedido: abre la app (o la trae al frente).
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((lista) => {
      for (const c of lista) if ('focus' in c) return c.focus();
      return self.clients.openWindow('./');
    }),
  );
});

// Aviso que llega del servidor aunque la app esté cerrada (pedido nuevo / cancelado).
self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch (err) {}
  const titulo = d.titulo || 'Pedido nuevo';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((lista) => {
      // Si la app está a la vista, ella misma ya avisa con sonido: no duplicar.
      if (lista.some((c) => c.visibilityState === 'visible')) return;
      return self.registration.showNotification(titulo, {
        body: d.cuerpo || '',
        icon: 'icon-192.png',
        badge: 'icon-192.png',
        tag: d.tag || 'pedido',
        renotify: true,
        vibrate: [250, 100, 250, 100, 400],
      });
    }),
  );
});
