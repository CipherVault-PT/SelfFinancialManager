import { test } from 'node:test';
import assert from 'node:assert/strict';
import { state } from '../js/store.js';
import { cfdMetrics, metrics, agg, priceInfo, closedM } from '../js/calc.js';
import { allocation, CRYPTO } from '../js/allocation.js';
import { holdings } from '../js/rebalance.js';
import { reset } from './helpers.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);
const DAY = 86_400_000;
const iso = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// CFD inventado: 2 unidades de uma cripto fictícia a 1000 $, alavancagem 1:2, conta em euros (1 € = 1,25 $)
const cfd = (extra = {}) => ({
  id: 'f1', kind: 'cfd', platform: 'XTB', currency: 'EUR', name: 'Moeda Z', symbol: 'ZZC', coingeckoId: 'zz-coin', quoteCur: 'USD',
  side: 'buy', leverage: 2, swapPct: 0.1, lots: [{ shares: 2, cost: 800, priceQ: 1000, priceCur: 'USD', date: iso(Date.now() - 3 * DAY) }], ...extra,
});

test('CFD de compra: lucro = (preço − abertura) × volume, menos o swap das noites abertas; % sobre a margem', () => {
  reset();
  state.positions = [cfd()];
  state.cache.prices['zz-coin'] = { usd: 1100, usd_24h_change: 10, ts: Date.now() };
  const pi = priceInfo(state.positions[0]);
  assert.deepEqual([pi.price, pi.cur, pi.live], [1100, 'USD', true]);
  const m = cfdMetrics(state.positions[0], 'EUR');
  close(m.cfd.exposure, 2 * 1100 / 1.25);
  close(m.cfd.swapDaily, 1760 * 0.001);
  close(m.cfd.swap, 1760 * 0.001 * 3);
  close(m.plPos, 200 / 1.25 - 5.28);
  close(m.valPos, 800 + m.plPos);
  close(m.plp, (m.plPos / 800) * 100);
  assert.deepEqual([m.cost, m.avg, m.cfd.side, m.cfd.leverage, m.cfd.estimated], [800, 1000, 'buy', 2, true]);
  close(m.dayD, 2 * (1100 - 1000) / 1.25, 1e-6);
  assert.equal(metrics(state.positions[0], 'EUR').valPos, m.valPos, 'metrics() encaminha para o CFD');
});

test('CFD de venda ganha quando o preço desce; swap registado substitui a estimativa', () => {
  reset();
  state.positions = [cfd({ side: 'sell', swapPaid: 2 })];
  state.cache.prices['zz-coin'] = { usd: 900, usd_24h_change: -5, ts: Date.now() };
  const m = cfdMetrics(state.positions[0], 'EUR');
  close(m.plPos, 200 / 1.25 - 2);
  assert.equal(m.cfd.estimated, false);
  assert.ok(m.dayPct > 0, 'na venda, a descida do dia é positiva');
  assert.ok(m.dayD > 0);
});

test('CFD sem cotação: usa o preço registado à mão ou o de abertura', () => {
  reset();
  state.positions = [cfd({ coingeckoId: undefined, quoteSymbol: 'ZZI', swapPct: 0 })];
  let m = cfdMetrics(state.positions[0], 'EUR');
  assert.deepEqual([m.live, m.nativePrice, m.plPos], [false, 1000, 0]);
  state.positions[0].manualPrice = 1050;
  m = cfdMetrics(state.positions[0], 'EUR');
  close(m.plPos, 100 / 1.25);
  state.cache.stockPrices.ZZI = { price: 1200, cur: 'USD', dayPct: 1, ts: Date.now() };
  assert.equal(cfdMetrics(state.positions[0], 'EUR').nativePrice, 1200);
});

test('CFD no património (margem + lucro), na cripto da distribuição e fora do rebalanceamento; fechado conta o resultado', () => {
  reset();
  state.positions = [cfd({ swapPct: 0 })];
  state.cache.prices['zz-coin'] = { usd: 1100, ts: Date.now() };
  const a = agg('EUR');
  close(a.inv, 800); close(a.val, 800 + 160); close(a.cryptoV, 960);
  assert.deepEqual(allocation('sector', 'EUR').rows.map(r => r.key), [CRYPTO]);
  assert.equal(holdings('EUR').length, 0);
  const sale = { ...cfd(), id: 's1', exitPrice: 1100, exitCur: 'USD', proceeds: 800 + 150, closedAt: '2026-12-04' };
  close(closedM(sale, 'EUR').pl, 150);
});

test('CFD com spread: avaliado pelo preço a que a corretora fecha (venda numa compra, compra numa venda)', () => {
  reset();
  state.cache.prices['zz-coin'] = { usd: 1100, usd_24h_change: 0, ts: Date.now() };
  const buy = cfd({ spread: 6, swapPct: 0 });
  close(priceInfo(buy).price, 1097);
  close(cfdMetrics(buy, 'EUR').plPos, (2 * 97) / 1.25);
  const sell = cfd({ side: 'sell', spread: 6, swapPct: 0 });
  close(priceInfo(sell).price, 1103);
  close(cfdMetrics(sell, 'EUR').plPos, (-2 * 103) / 1.25);
  const manual = cfd({ spread: 6, swapPct: 0, coingeckoId: 'sem-cotacao', manualPrice: 1050 });
  close(priceInfo(manual).price, 1050); // o preço escrito à mão já é o da corretora
});
