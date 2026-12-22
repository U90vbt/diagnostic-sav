/* Assistant AV — service worker : fonctionnement hors ligne après le premier chargement.
   - Fichiers de l'application (SHELL) : toujours ceux d'une même version, gardés ensemble à l'installation.
     Une nouvelle version se télécharge en entier, puis attend : l'application la propose ou l'applique à l'ouverture.
   - Données (data/*.json) : réseau d'abord, cache en secours, pour que les modifications soient visibles aussitôt.
   Incrémenter CACHE_VERSION à chaque modification, avec APP_VERSION (app.js) et index.html. */

const CACHE_VERSION = 'diagsav-v1.52.0';
const DATA_PATH = 'data/decisions.json';
const CATALOGUE_PATH = 'data/catalogue.json';
const SHELL = [
  CATALOGUE_PATH,
  'data/reco.json',
  'data/news.json',
  'data/firmware.json',
  'data/projet.json',
  'data/outils.json',
  'data/formation.json',
  'data/demos.json',
  'data/projets.json',
  'data/modeles.json',
  'modeles.js',
  'cablage.js',
  'fonts/archivo.woff2',
  'pages.js',
  'projets-engine.js',
  'fichiers.js',
  'projets.js',
  'reco-engine.js',
  'data/connectique.json',
  './',
  'index.html',
  'styles.css',
  'app.js',
  'editor.js',
  'pdf.js',
  DATA_PATH,
  'manifest.webmanifest',
  'icon.svg'
];

self.addEventListener('install', (event) => { event.waitUntil(install()); });
async function install() {
  const cache = await caches.open(CACHE_VERSION);
  await cache.addAll(SHELL.map(url => new Request(url, { cache: 'no-cache' })));   // jamais un ancien fichier gardé par le navigateur
  // publication en cours : page et script de versions différentes → on renonce, le navigateur réessaiera
  const text = async url => (await cache.match(url)).text(), find = (t, re) => (t.match(re) || [])[1];
  const page = find(await text('index.html'), /diagsav-version" content="([^"]+)/), root = find(await text('./'), /diagsav-version" content="([^"]+)/), app = find(await text('app.js'), /APP_VERSION = '([^']+)/);
  if (page !== app || root !== app) { await caches.delete(CACHE_VERSION); throw new Error('versions différentes : ' + [page, root, app].join(', ')); }
}
self.addEventListener('message', (event) => { if (event.data === 'activer') self.skipWaiting(); });

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // aucune ressource externe

  // Données (procédures, catalogue) : réseau d'abord, cache en secours
  if (url.pathname.includes('/data/') && url.pathname.endsWith('.json')) {
    event.respondWith(networkFirst(req));
  } else if (req.mode === 'navigate') {
    event.respondWith(shell('index.html', req));
  } else if (SHELL_URLS.has(url.origin + url.pathname)) {
    event.respondWith(shell(req, req));
  } else {
    event.respondWith(staleWhileRevalidate(req, event));
  }
});

/** Fichier de l'application : celui de cette version, sinon le réseau. */
const SHELL_URLS = new Set(SHELL.map(u => new URL(u, self.location.href).href));
async function shell(key, req) {
  const cached = await (await caches.open(CACHE_VERSION)).match(key, { ignoreSearch: true });
  return cached || fetch(req);
}

async function networkFirst(req, fallbackPath) {
  const cache = await caches.open(CACHE_VERSION);
  try {
    const res = await fetch(req, { cache: 'no-cache' });
    if (res && res.ok) cache.put(fallbackPath || req, res.clone());
    return res;
  } catch (err) {
    const cached = await cache.match(fallbackPath || req, { ignoreSearch: true });
    if (cached) return cached;
    throw err;
  }
}

async function staleWhileRevalidate(req, event) {
  const cache = await caches.open(CACHE_VERSION);
  const cached = await cache.match(req, { ignoreSearch: true });
  const network = fetch(req)
    .then(res => { if (res && res.ok) cache.put(req, res.clone()); return res; })
    .catch(() => null);
  if (cached) {
    event.waitUntil(network);
    return cached;
  }
  const res = await network;
  return res || Response.error();
}
