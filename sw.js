// Think Twice: работа без сети.
// Страницы, скрипт, стили и база кейсов: сначала сеть, без сети — сохранённая копия.
// Шрифты и картинки: сначала сохранённая копия, они не меняются.
const VERSION = 'tt-v15';
const CORE = [
  './', 'index.html', 'cases.html', 'case.html', 'check.html', 'result.html',
  'account.html', 'plans.html', 'checkout.html', 'oferta.html', 'politika.html', 'support.html', 'flow.html', '404.html',
  'assets/app.js', 'assets/style.css', 'assets/fonts.css',
  'assets/fonts/inter-cyrillic.woff2', 'assets/fonts/inter-latin.woff2',
  'assets/fonts/unbounded-cyrillic.woff2', 'assets/fonts/unbounded-latin.woff2',
  'data/cases.json', 'manifest.webmanifest', 'favicon.svg',
  'img/logo.svg', 'img/logo-mark-white.svg', 'img/ill-cases.svg', 'img/ill-profile.svg', 'img/ill-text.svg',
  'img/icons/icon-192.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const STATIC = /\.(woff2|png|jpg|jpeg|svg|webp)$/;

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;

  if (STATIC.test(url.pathname)) {
    e.respondWith(
      caches.match(req, { ignoreSearch: true }).then(hit => hit || fetch(req).then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
        return res;
      }))
    );
    return;
  }

  // no-cache: браузер обязательно спрашивает сервер, изменился ли файл, и не показывает старую версию
  e.respondWith(
    fetch(url.href, { cache: 'no-cache', credentials: 'same-origin' }).then(res => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(VERSION).then(c => c.put(url.origin + url.pathname, copy));
      }
      return res;
    }).catch(() =>
      caches.match(url.origin + url.pathname, { ignoreSearch: true })
        .then(hit => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error()))
    )
  );
});
