const PREFIX = 'kagejitsu-shell:';
const CACHE = PREFIX + 'v1.8.1-knowledge-formulas';
const files = [
  './', './index.html', './style.css', './core.mjs', './ui.mjs', './views.mjs',
  './adaptive.mjs', './timing.mjs', './focus.mjs', './focus-ui.mjs', './knowledge.mjs', './knowledge-ui.mjs', './study-plan.mjs', './strategy.mjs', './strategy-ui.mjs', './study-material.mjs', './exam-labels.mjs', './section-progress.mjs', './section-ui.mjs', './study-plan-ui.mjs', './paper.mjs', './paper-ui.mjs', './forms.mjs', './app.mjs', './demo.mjs', './manifest.webmanifest',
  './assets/library.webp', './assets/icon-192.png', './assets/icon-512.png',
  './assets/apple-touch-icon.png', './templates/answer-key.json', './templates/practice-templates.json', './templates/reference-books.json',
].map(path => new URL(path, self.registration.scope).href);

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache =>
    cache.addAll(files.map(url => new Request(url,{cache:'reload'})))));
});
self.addEventListener('message', event => {
  if (event.data === 'ACTIVATE_UPDATE') event.waitUntil(self.skipWaiting());
});
self.addEventListener('activate', event => {
  event.waitUntil(Promise.all([
    caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key)))),
    self.clients.claim(),
  ]));
});
self.addEventListener('fetch', event => {
  const {request}=event;
  if (request.method !== 'GET') return;
  const url=new URL(request.url);
  const isShell = request.mode==='navigate' && [new URL('./',self.registration.scope).pathname,new URL('./index.html',self.registration.scope).pathname].includes(url.pathname);
  if (url.origin !== self.location.origin || (!isShell&&!files.includes(url.href))) return;
  const key=isShell ? new URL('./index.html',self.registration.scope).href : url.href;
  event.respondWith(caches.open(CACHE).then(cache=>cache.match(key)).then(hit=>hit??fetch(request)));
});
