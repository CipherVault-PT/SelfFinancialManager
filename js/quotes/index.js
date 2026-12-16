import { commit } from '../store.js';
import { fetchFx } from '../fx.js';
import { recordHistory } from '../history.js';
import { checkAlerts } from '../alerts.js';
import { checkWatch } from '../watchlist.js';
import { fetchCryptoPrices } from './crypto.js';
import { fetchStockQuotes, fetchFutures, refreshExtended } from './stocks.js';
import { ensureBenchmark, firstBuyDate } from '../performance.js';
import { ensureInflation } from '../inflation.js';
import { ensureLotFx } from '../fxeffect.js';
import { ensureSaleFx } from '../tax.js';

/** Estado das últimas atualizações (não é guardado). */
export const net = { busy: 0, manual: false, fx: null, crypto: null, stocks: null, alerts: 0 };

let alertHandler = () => {};
export const onAlerts = fn => { alertHandler = fn; };

/** Atualiza câmbio + cotações, regista o histórico, verifica alertas e redesenha. */
export async function refresh({ crypto = true, stocks = true, force = false } = {}) {
  net.busy++;
  if (force) net.manual = true;
  try {
    net.fx = await fetchFx({ force });
    if (stocks) {
      ensureBenchmark().then(changed => changed && commit());
      ensureInflation(firstBuyDate()).then(changed => changed && commit());
    }
    const [c, s] = await Promise.all([
      crypto ? fetchCryptoPrices({ force }) : null,
      stocks ? fetchStockQuotes({ force }) : null,
    ]);
    if (c !== null) net.crypto = c;
    if (s !== null) net.stocks = s;
    if (!stocks) await refreshExtended().catch(() => 0);
    if (stocks) {
      await fetchFutures().catch(() => 0);
      ensureLotFx().then(changed => changed && commit(), () => {});
      ensureSaleFx().then(changed => changed && commit(), () => {});
    }
    recordHistory();
    const fired = [...checkAlerts(), ...checkWatch()];
    net.alerts = fired.length;
    if (fired.length) alertHandler(fired);
  } finally {
    net.busy--;
    if (!net.busy) net.manual = false;
    commit();
  }
}
