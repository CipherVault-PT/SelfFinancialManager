// Service worker: rede primeiro (para receber sempre a versão nova) e cache como reserva offline.
const CACHE = 'aurora-v55';
const SHARE = 'aurora-share';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './js/ai/chat.js',
  './js/ai/digest.js',
  './js/ai/gemini.js',
  './js/ai/guide.js',
  './js/ai/ticket.js',
  './js/ai/money.js',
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
  './js/day.js',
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
  './js/sizing.js',
  './js/stocks.js',
  './js/watchlist.js',
  './js/sync/crypto.js',
  './js/sync/engine.js',
  './js/tax.js',
  './js/store.js',
  './js/ui/ai-ops.js',
  './js/ui/money-ops.js',
  './js/ui/modal-sizing.js',
  './js/ui/ai.js',
  './js/ui/background.js',
  './js/ui/chat.js',
  './js/ui/cash-pick.js',
  './js/ui/asset-search.js',
  './js/ui/dom.js',
  './js/ui/lock-screen.js',
  './js/ui/lot-form.js',
  './js/ui/md.js',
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
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== SHARE).map(k => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/**
 * "Partilhar → Aurora" no Android: o print (ou texto) chega aqui num POST, fica guardado neste dispositivo
 * e a app abre-o — nada sai para o servidor.
 */
async function receiveShare(req) {
  const form = await req.formData().catch(() => null);
  await caches.delete(SHARE);
  const cache = await caches.open(SHARE), at = name => new URL(`shared/${name}`, self.registration.scope).href;
  const files = (form?.getAll('print') ?? []).filter(f => typeof f !== 'string' && f.size > 0 && f.size < 25e6).slice(0, 4);
  await Promise.all(files.map((f, i) => cache.put(at(`print-${i}`), new Response(f, { headers: { 'content-type': f.type || 'image/jpeg' } }))));
  const text = ['title', 'text', 'url'].map(k => form?.get(k)).filter(v => typeof v === 'string' && v).join('\n').slice(0, 20_000);
  if (text) await cache.put(at('text'), new Response(text, { headers: { 'content-type': 'text/plain;charset=utf-8' } }));
  return Response.redirect(new URL('./?partilha=1', self.registration.scope).href, 303);
}

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method === 'POST' && url.origin === self.location.origin && url.pathname.endsWith('/partilhar')) {
    e.respondWith(receiveShare(req));
    return;
  }
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  // no-cache: confirma sempre com o servidor (304 se nada mudou), para não juntar ficheiros novos com antigos
  e.respondWith(
    fetch(req, { cache: 'no-cache' })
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
