const VERSION = 'local-v1';
const SHELL = [
 './js/ui/components/tags.js', './js/data/tags.js',
 './js/ui/components/photo-editor.js',
 './', './index.html', './manifest.webmanifest', './config.js',
 './css/tokens.css', './css/base.css', './css/layout.css', './css/components.css', './css/screens.css',
 './js/main.js', './js/router.js', './js/state.js', './js/i18n/index.js', './js/i18n/he.js',
 './js/data/access.js', './js/data/envelope.js', './js/data/dropbox.js', './js/data/auth.js', './js/data/cache.js', './js/data/recipes.js', './js/data/images.js',
 './js/ui/components/ingredient-list.js', './js/ui/components/growing-text.js', './js/ui/dom.js', './js/ui/components/header.js', './js/ui/components/banner.js', './js/ui/components/card.js', './js/ui/components/dialog.js',
 './js/ui/screens/access.js', './js/ui/screens/auth.js', './js/ui/screens/home.js', './js/ui/screens/recipe-view.js', './js/ui/screens/recipe-edit.js', './js/ui/screens/admin.js',
 './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'
];
const PREFIX = 'recipe-book-shell:' + new URL(self.registration.scope).pathname + ':';
const CACHE = PREFIX + VERSION;
const url = path => new URL(path, self.registration.scope).href;
const files = new Set(SHELL.map(url));
self.addEventListener('install', event => {
 event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  // Failed installs never replace a working shell.
  try { await cache.addAll(SHELL.map(path => new Request(url(path), {cache: 'reload'}))); }
  catch (error) { await caches.delete(CACHE); throw error; }
 })());
});
self.addEventListener('activate', event => {
 event.waitUntil((async () => {
  const names = await caches.keys(); await Promise.all(names.filter(name => name.startsWith(PREFIX) && name !== CACHE).map(name => caches.delete(name)));
  await self.clients.claim();
 })());
});
self.addEventListener('message', event => { if (event.data?.type === 'ACTIVATE') void self.skipWaiting(); });
self.addEventListener('fetch', event => {
 const request = event.request;
 if (request.method !== 'GET') return;
 const target = new URL(request.url); target.search = ''; target.hash = '';
 if (!files.has(target.href)) return; // Includes no Dropbox endpoints or setup tools.
 event.respondWith((async () => {
  const cache = await caches.open(CACHE);
  if (target.href === url('./config.js')) {
   try {
    const response = await fetch(request, {cache: 'no-store'});
    if (response.ok) { await cache.put(target.href, response.clone()); return response; }
    // Do not silently hide an online configuration error behind a stale envelope.
    return response;
   } catch { return (await cache.match(target.href)) ?? Response.error(); }
  }
  return (await cache.match(target.href)) ?? fetch(request);
 })());
});
