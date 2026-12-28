import { test } from 'node:test';
import assert from 'node:assert/strict';
import { state } from '../js/store.js';
import { supports, reinforceLevels, sizePlan, cashSources, exposure, isEtf, trend } from '../js/sizing.js';
import { reset, stockPos, lot } from './helpers.js';

const DAY = 86_400_000, T0 = Date.UTC(2026, 0, 1);
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

test('supports: médias, mínimo do ano e mínimos locais', () => {
  const pts = Array.from({ length: 60 }, (_, i) => [T0 + i * DAY, 100 - Math.max(0, 10 - Math.abs(i - 30) * 2)]);
  const s = supports(pts);
  const by = l => s.find(x => x.label === l);
  assert.equal(by('mínimo de 1 ano').price, 90);
  assert.equal(by('mínimo de jan 2026').price, 90);
  assert.ok(by('média de 50 dias').price > 90);
  assert.equal(by('média de 200 dias'), undefined);
  assert.deepEqual(supports([]), []);
});

test('reinforceLevels: suporte mais forte em cada zona, senão −10% e −20%', () => {
  const cands = [
    { price: 92, label: 'média de 50 dias' }, { price: 91, label: 'mínimo de mar 2026' },
    { price: 88, label: 'média de 200 dias' }, { price: 78, label: 'mínimo de 1 ano' }, { price: 78, label: 'mínimo de jun 2026' },
  ];
  const [r1, r2] = reinforceLevels(cands, 100);
  assert.equal(r1.price, 92);
  assert.deepEqual(r1.labels, ['média de 50 dias', 'mínimo de mar 2026']);
  assert.equal(r2.price, 78);
  assert.deepEqual(r2.labels, ['mínimo de 1 ano']);
  const [f1, f2] = reinforceLevels([], 100);
  assert.deepEqual([f1.price, f1.fixed, f2.price, f2.fixed], [90, true, 80, true]);
  assert.deepEqual(reinforceLevels(cands, 0), []);
});

const LEVELS = [{ price: 90, labels: ['a'] }, { price: 80, labels: ['b'] }];

test('sizePlan: máximo por posição, dinheiro disponível e ETF sem limite', () => {
  const p = sizePlan({ price: 100, levels: LEVELS, invested: 9000, cash: 1000, pct: 5 });
  assert.equal(p.base, 10000);
  assert.equal(p.cap, 500);
  assert.equal(p.limit, 'cap');
  assert.deepEqual(p.steps.map(s => s.amount), [200, 150, 150]);
  assert.deepEqual(p.steps.map(s => s.units), [2, 150 / 90, 150 / 80]);
  near(p.finalPct, 5);

  const full = sizePlan({ price: 100, levels: LEVELS, have: 600, invested: 9000, cash: 1000, pct: 5 });
  assert.equal(full.limit, 'full');
  assert.equal(full.total, 0);
  assert.equal(full.havePct, 6);

  const etf = sizePlan({ price: 100, levels: LEVELS, invested: 9000, cash: 1000, pct: 100, toQuote: 1.25, fee: 0.01 });
  assert.equal(etf.limit, 'cash');
  assert.deepEqual(etf.steps.map(s => s.amount), [400, 300, 300]);
  near(etf.steps[0].units, (400 * 1.25 * 0.99) / 100);

  assert.equal(sizePlan({ price: 100, levels: LEVELS, invested: 9000, cash: 0, pct: 5 }).limit, 'nocash');
});

test('sizePlan: o stop tira reforços abaixo dele e limita a perda', () => {
  const ok = sizePlan({ price: 100, levels: LEVELS, invested: 9000, cash: 1000, pct: 5, stop: 85, riskPct: 1 });
  assert.equal(ok.dropped, 1);
  assert.deepEqual(ok.steps.map(s => s.key), ['now', 'r1']);
  near(ok.total, 500);
  assert.equal(ok.limit, 'cap');
  near(ok.risk.loss, (500 * 4) / 7 * 0.15 + (500 * 3) / 7 * (1 - 85 / 90));

  const cut = sizePlan({ price: 100, levels: LEVELS, invested: 9000, cash: 1000, pct: 5, stop: 85, riskPct: 0.5 });
  assert.equal(cut.limit, 'risk');
  near(cut.risk.loss, 50);
  assert.ok(cut.total < 500);

  const over = sizePlan({ price: 100, levels: LEVELS, have: 400, invested: 9000, cash: 1000, pct: 10, stop: 50, riskPct: 1 });
  assert.equal(over.risk.over, true);
  assert.equal(over.total, 0);

  assert.equal(sizePlan({ price: 100, levels: LEVELS, invested: 9000, cash: 1000, pct: 5, stop: 120 }).badStop, true);
});

test('sizePlan: novo preço médio com a posição que já existe', () => {
  const p = sizePlan({ price: 100, levels: LEVELS, invested: 9000, cash: 1000, pct: 10, held: { units: 5, avg: 120 } });
  const bought = p.steps.reduce((s, x) => s + x.units, 0);
  near(p.avgAfter, (5 * 120 + 1000) / (5 + bought));
});

test('cashSources: corretoras escolhidas, fundo de emergência nunca por omissão', () => {
  reset();
  state.cash = [
    { id: 'b', label: 'Saldo XTB', currency: 'EUR', platform: 'XTB', broker: true, entries: [{ amount: 1000, kind: 'deposit', date: '2026-01-02' }] },
    { id: 'e', label: 'Fundo de emergência', currency: 'EUR', platform: '', entries: [{ amount: 5000, kind: 'deposit', date: '2026-01-02' }] },
    { id: 'l', label: 'Casa nova', currency: 'USD', platform: '', entries: [{ amount: 250, kind: 'deposit', date: '2026-01-02' }] },
    { id: 'z', label: 'Vazia', currency: 'EUR', platform: '', entries: [] },
  ];
  const s = cashSources('EUR', {});
  assert.deepEqual(s.map(x => [x.id, x.on, x.emergency]), [['b', true, false], ['e', false, true], ['l', false, false]]);
  assert.equal(s[2].bal, 200);
  assert.deepEqual(cashSources('EUR', { b: false, l: true }).map(x => x.on), [false, false, true]);
});

test('exposure: o mesmo ativo em várias corretoras conta junto, com o alvo da alocação', () => {
  reset({ settings: { targets: { 's:ZZEX': 30, 's:ZZWD': 70 } } });
  state.positions = [
    stockPos({ id: 'a', name: 'Empresa Exemplo', symbol: 'EXMP', quoteSymbol: 'ZZEX', currency: 'EUR', lots: [lot(1, 300)] }),
    stockPos({ id: 'b', platform: 'Trade Republic', name: 'Empresa Exemplo', symbol: 'EXMP', quoteSymbol: 'ZZEX', currency: 'EUR', lots: [lot(1, 200)] }),
    stockPos({ id: 'c', name: 'Exemplo World UCITS ETF', symbol: 'ZZWD', quoteSymbol: 'ZZWD', currency: 'EUR', lots: [lot(10, 1500)] }),
  ];
  const ex = exposure({ kind: 'stock', quoteSymbol: 'ZZEX' }, 'EUR');
  assert.deepEqual([ex.have, ex.invested, ex.target], [500, 2000, 30]);
  assert.equal(exposure({ kind: 'stock', quoteSymbol: 'ZZNO' }, 'EUR').target, null);
  assert.equal(isEtf(state.positions[2]), true);
  assert.equal(isEtf(state.positions[0]), false);
  assert.equal(isEtf({ kind: 'crypto', name: 'ETF coin' }), false);
});

test('trend: distância à média de 200 dias', () => {
  const pts = Array.from({ length: 220 }, (_, i) => [T0 + i * DAY, 100]);
  const t = trend(pts, 125);
  near(t.vs200, 25);
  assert.equal(trend([], 100).vs200, null);
});
