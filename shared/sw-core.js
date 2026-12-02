/**
 * Service worker COMPARTIDO (cache-first para el "app shell").
 * Cada marca tiene un sw.js mínimo que carga version.js, su marca.js y este archivo.
 * - Las llamadas a la API (POST / script.google.com / /api) NUNCA se cachean.
 * - Cachés con nombre por marca: varias apps en el mismo dominio no se pisan.
 * - Al cambiar la versión (shared/version.js o marca.js) se descarga el shell nuevo.
 */
const MARCA_ID = self.MARCA.id;
const SHELL_VERSION = `${self.PEDIDOS_VERSION}-${self.MARCA.version}`;
const SHELL_PREFIX = `${MARCA_ID}-shell-`;
const CACHE_NAME = `${SHELL_PREFIX}${SHELL_VERSION}`;
const IMG_CACHE = `${MARCA_ID}-img`; // imágenes de productos: NO se borra al cambiar de versión

// Rutas relativas a la carpeta de la marca (donde está su sw.js).
const SHELL_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './marca.js',
  '../shared/version.js',
  '../shared/css/styles.css',
  '../shared/js/config.js',
  '../shared/js/utils.js',
  '../shared/js/db.js',
  '../shared/js/api.js',
  '../shared/js/sync.js',
  '../shared/js/dashboard.js',
  '../shared/js/app.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // cache:'reload' evita guardar copias viejas del caché HTTP del navegador
      .then((cache) => cache.addAll(SHELL_FILES.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      // Solo borra cachés viejas de ESTA marca (las de otras marcas del mismo dominio no se tocan).
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith(SHELL_PREFIX) && k !== CACHE_NAME).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

/** true si la petición es a la API o no es cacheable. */
function isBypass(request, url) {
  if (request.method !== 'GET') return true;
  if (url.origin !== self.location.origin) return true; // script.google.com, googleusercontent, etc.
  if (/\/api(\/|$)/.test(url.pathname)) return true;     // mock server local
  return false;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (isBypass(request, url)) return; // deja pasar a la red sin tocar

  // Navegaciones (incluye ?api=...): siempre devolver el index.html del shell.
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html', { ignoreSearch: true, cacheName: CACHE_NAME })
        .then((cached) => cached || fetch(request))
        .catch(() => caches.match('./', { ignoreSearch: true, cacheName: CACHE_NAME }))
    );
    return;
  }

  // Imágenes de productos (carpeta img/ de la marca): primero el caché de imágenes, si no la red.
  if (/\/img\/[^/]+$/.test(url.pathname)) {
    event.respondWith(
      caches.open(IMG_CACHE).then((cache) => cache.match(request, { ignoreSearch: true }).then((cached) => cached || fetch(request).then((res) => {
        if (res && res.ok) cache.put(request, res.clone());
        return res;
      })))
    );
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then((cache) => cache.match(request, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((res) => {
        if (res && res.ok && res.type === 'basic') cache.put(request, res.clone());
        return res;
      });
    }))
  );
});

// Permite que la página pida activar una versión nueva inmediatamente.
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});
