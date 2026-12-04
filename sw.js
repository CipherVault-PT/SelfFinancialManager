// Service worker: rede primeiro (para receber sempre a versão nova) e cache como reserva offline.
const CACHE = 'aurora-v35';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './js/alerts.js',
  './js/allocation.js',
  './js/backup.js',
  './js/calc.js',
  './js/cash.js',
  './js/config.js',
  './js/data/classification.js',
  './js/data/stocks.js',
  './js/data/stocks-world.js',
  './js/dividends.js',
  './js/format.js',
  './js/fx.js',
  './js/goals.js',
  './js/history.js',
  './js/import/apply.js',
  './js/import/revolut.js',
  './js/import/csv.js',
  './js/inflation.js',
  './js/fxeffect.js',
  './js/indicators.js',
  './js/journal.js',
  './js/markets.js',
  './js/import/xlsx.js',
  './js/import/tr.js',
  './js/import/xtb.js',
  './js/lock.js',
  './js/main.js',
  './js/net.js',
  './js/performance.js',
  './js/plans.js',
  './js/pwa.js',
  './js/quotes/crypto.js',
  './js/quotes/index.js',
  './js/quotes/stocks.js',
  './js/quotes/chart.js',
  './js/quotes/cnbc.js',
  './js/rebalance.js',
  './js/stocks.js',
  './js/watchlist.js',
  './js/sync/crypto.js',
  './js/sync/engine.js',
  './js/tax.js',
  './js/store.js',
  './js/ui/background.js',
  './js/ui/cash-pick.js',
  './js/ui/asset-search.js',
  './js/ui/dom.js',
  './js/ui/lock-screen.js',
  './js/ui/lot-form.js',
  './js/ui/markets-ui.js',
  './js/ui/modal-alert.js',
  './js/ui/modal-cash.js',
  './js/ui/modal-classify.js',
  './js/ui/modal-dividend.js',
  './js/ui/modal-import.js',
  './js/ui/modal-cfd.js',
  './js/ui/modal-chart.js',
  './js/ui/modal-journal.js',
  './js/ui/modal-backup.js',
  './js/ui/modal-lock.js',
  './js/ui/modal-planning.js',
  './js/ui/modal-position.js',
  './js/ui/modal-settings.js',
  './js/ui/modal-sync.js',
  './js/ui/modal-tax.js',
  './js/ui/render.js',
  './js/ui/theme.js',
  './js/ui/watch-ui.js',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy));
        }
        return res;
      })
      .catch(async () =>
        (await caches.match(req, { ignoreSearch: true }))
        ?? (req.mode === 'navigate' ? caches.match('./index.html') : Response.error())),
  );
});
