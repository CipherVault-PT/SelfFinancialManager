import { test } from 'node:test';
import assert from 'node:assert/strict';
import { state, hydrate } from '../js/store.js';
import { recordHistory } from '../js/history.js';
import { mergeDay } from '../js/day.js';
import { mergeHistory } from '../js/sync/engine.js';
import { portfolioDigest } from '../js/ai/digest.js';
import { todayISO } from '../js/format.js';
import { reset, stockPos, lot } from './helpers.js';

const at = (h, m) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.getTime(); };
const move = (sym, dayPct) => { state.cache.stockPrices[sym] = { price: 100, cur: 'EUR', dayPct, ts: Date.now(), mt: Date.now() }; };

function twoStocks() {
  reset();
  state.positions = [
    stockPos({ id: 'a', name: 'Empresa ZZD', symbol: 'ZZD', quoteSymbol: 'ZZD', quoteCur: 'EUR', lots: [lot(10, 900)] }),
    stockPos({ id: 'b', name: 'Empresa ZZE', symbol: 'ZZE', quoteSymbol: 'ZZE', quoteCur: 'EUR', lots: [lot(5, 600)] }),
  ];
}

test('dia a dia: guarda o "Hoje", o máximo e o mínimo com as horas e o que mais mexeu', () => {
  twoStocks();
  const samples = [[9, 5, 1, -1], [11, 30, -2, -3], [15, 0, 3, 2], [18, 0, 0.5, -1]];
  for (const [h, m, a, b] of samples) { move('ZZD', a); move('ZZE', b); recordHistory(at(h, m)); }
  assert.equal(state.history.length, 1);
  const d = state.history[0];
  assert.equal(d.d, todayISO());
  assert.equal(d.hiT, '15:00');
  assert.equal(d.loT, '11:30');
  assert.equal(d.t0, '09:05');
  assert.equal(d.t1, '18:00');
  assert.ok(d.hi > d.pl && d.pl > d.lo, JSON.stringify(d));
  assert.equal(d.lo, Math.round((1000 - 1000 / 0.98 + 500 - 500 / 0.97) * 100) / 100);
  assert.deepEqual(d.mv.map(x => x.s), ['ZZD', 'ZZE'], 'o que subiu primeiro, depois o que desceu');
  assert.equal(d.mv[1].p, -1);
});

test('dia a dia: o backup só guarda campos válidos e a sincronização junta o mesmo dia', () => {
  reset();
  hydrate({ version: 2, positions: [], closed: [], cash: [], alerts: [], history: [
    { d: '2026-01-05', v: 100, pl: '12.5', hi: 20, hiT: '10:00', lo: 'x', loT: '25h', t0: '09:00', mv: [{ s: 'ZZD', e: 3, p: 1 }, { s: 'ZZE' }, null], extra: 1 },
  ] });
  assert.deepEqual(state.history[0], { d: '2026-01-05', v: 100, pl: 12.5, hi: 20, hiT: '10:00', t0: '09:00', mv: [{ s: 'ZZD', e: 3, p: 1 }] });

  const phone = { d: '2026-01-06', v: 110, pl: 5, hi: 30, hiT: '10:00', lo: -10, loT: '09:30', t0: '09:00', t1: '12:00' };
  const pc = { d: '2026-01-06', v: 120, pl: 8, hi: 15, hiT: '16:00', lo: -40, loT: '15:00', t0: '14:00', t1: '22:00' };
  const m = mergeDay(phone, pc);
  assert.deepEqual([m.v, m.pl, m.hi, m.hiT, m.lo, m.loT, m.t0, m.t1], [120, 8, 30, '10:00', -40, '15:00', '09:00', '22:00']);
  assert.deepEqual(mergeDay(pc, phone), m, 'a ordem não importa');
  const h = mergeHistory([{ d: '2026-01-05', v: 1 }, phone], [pc]);
  assert.equal(h.length, 2);
  assert.equal(h[1].lo, -40);
  assert.deepEqual(mergeHistory([{ d: '2026-01-05', v: 1 }], [{ d: '2026-01-05', v: 2 }]), [{ d: '2026-01-05', v: 2 }], 'dias antigos, só com o património: fica o mais recente');
});

test('a Aurora recebe o movimento de hoje e as estatísticas dos últimos dias', () => {
  twoStocks();
  const today = todayISO();
  move('ZZD', 2); move('ZZE', -1);
  state.history = [
    { d: '2026-01-05', v: 1400, pl: -20, hi: 5, hiT: '09:10', lo: -30, loT: '15:00', t0: '09:00', t1: '22:00' },
    { d: '2026-01-06', v: 1410, pl: 15, hi: 18, hiT: '16:00', lo: -4, loT: '09:40', t0: '09:00', t1: '21:00', mv: [{ s: 'ZZD', e: 12, p: 1.2 }, { s: 'ZZE', e: -3, p: -0.6 }] },
    { d: '2026-01-07', v: 1420, pl: 10, t0: '20:00', t1: '20:00', hi: 10, hiT: '20:00', lo: 10, loT: '20:00' },
    { d: today, v: 1500, pl: 14.6, hi: 25, hiT: '10:15', lo: -12, loT: '14:20', t0: '09:00', t1: '17:45' },
  ];
  state.closed = [{ id: 'v1', kind: 'stock', platform: 'XTB', currency: 'EUR', name: 'Outra ZZ', symbol: 'ZZB', lots: [lot(1, 100)], proceeds: 90, closedAt: today }];
  const md = portfolioDigest({ cur: 'EUR', today }).replace(/[\u00a0\u202f]/g, ' ');
  for (const k of [`## Hoje (${today})`, 'Máximo do dia: +25,00 € às 10:15', 'mínimo: -12,00 € às 14:20', 'Recuperou 26,60 € desde o mínimo',
    'Vendas e fechos hoje: 1, realizado -10,00', '| Empresa ZZD (ZZD) | +2,00% |', '## Dia a dia (últimos 4 dias', 'Dias positivos: 3 · negativos: 1',
    'melhor: +15,00 € (2026-01-06)', 'pior: -20,00 € (2026-01-05)', 'sequência atual: 3 dias positivos', `${today} (até agora)`, 'ZZD +12,00 €, ZZE -3,00 €', '| 2026-01-07 | +10,00 € (20:00) | — | — |']) {
    assert.ok(md.includes(k), `${k}\n\n${md}`);
  }
  assert.ok(!/undefined|NaN|null/.test(md), md);

  reset();
  assert.ok(!portfolioDigest({ cur: 'EUR', today }).includes('## Dia a dia'), 'sem dias registados, sem a secção');
});
