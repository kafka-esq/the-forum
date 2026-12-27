// Keep only the chosen static client files here. Private data is never a shell asset.
// build.mjs stamps the client type, final asset bytes and worker logic into the release.
const scope = self.registration.scope;
const prefix = 'common-room-shell:' + scope + ':';
const release = 'desktop-3c6a3d0d26e400068eddc342d4c698f92ac5eec43c508a5afa6a192b8872c2fa';
const files = ["./","./index.html","./Memory-Lab.html","./Governance-Lab.html","./app.webmanifest","./icon-192.png","./icon-512.png","./apple-touch-icon.png","./advanced.html","./Common-Room-Client.html"];
const version = prefix + release;
const assets = new Set(files.map(path => new URL(path, scope).href));

function assetRequest(url) {
  return new Request(url, {
    mode: 'same-origin', credentials: 'omit', redirect: 'error',
    cache: 'no-store', referrerPolicy: 'no-referrer'
  });
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(version);
    // Install into the new release only. A failed batch leaves the active
    // worker and its complete offline copy untouched.
    await cache.addAll([...assets].map(assetRequest));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name.startsWith(prefix) && name !== version)
      .map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

// A late window can ask the active worker for control once it is ready.
// The fixed signal contains no URL, invitation, user data or cache commands.
self.addEventListener('message', event => {
  if (event.data === 'forum-claim-v1' && event.origin === self.location.origin &&
      event.source?.type === 'window' && event.source.url.startsWith(scope)) {
    event.waitUntil(self.clients.claim());
  }
});

async function loadAsset(url) {
  // Only installation writes to Cache Storage. No browser request headers,
  // fragments or session-dependent responses enter the offline bundle.
  try {
    const response = await fetch(assetRequest(url));
    if (response.status < 500) return response;
    return (await caches.match(url, {cacheName: version})) || response;
  } catch (error) {
    const offline = await caches.match(url, {cacheName: version});
    if (offline) return offline;
    throw error;
  }
}

self.addEventListener('fetch', event => {
  const {request} = event;
  if (request.method !== 'GET' || request.headers.has('authorization') ||
      request.headers.has('range')) return;
  const url = new URL(request.url);
  url.hash = '';
  // Exact URLs only. API traffic, query strings and other origins pass through.
  if (assets.has(url.href)) event.respondWith(loadAsset(url.href));
});
