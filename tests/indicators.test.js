import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sma, ema, bollinger, rsi, macd } from '../js/indicators.js';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

test('médias móveis: simples e exponencial', () => {
  assert.deepEqual(sma([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  assert.deepEqual(sma([1, 2], 3), [null, null]);
  const e = ema([1, 2, 3, 4, 5, 6], 3);
  assert.deepEqual(e.slice(0, 2), [null, null]);
  close(e[2], 2); close(e[3], 3); close(e[5], 5, 1e-12);
  assert.deepEqual(ema([1, 2], 3), [null, null]);
});

test('Bollinger: série constante sem largura; desvio-padrão populacional', () => {
  const flat = bollinger(Array(25).fill(10), 20, 2);
  close(flat.up[24], 10); close(flat.lo[24], 10);
  const b = bollinger([2, 4, 4, 4, 5, 5, 7, 9], 8, 2);
  close(b.mid[7], 5); close(b.up[7], 9); close(b.lo[7], 1);
  assert.equal(b.up[6], null);
});

test('RSI: só subidas → 100, só descidas → 0, sobe e desce igual → 50', () => {
  const up = Array.from({ length: 30 }, (_, i) => 10 + i);
  assert.equal(rsi(up)[29], 100);
  assert.equal(rsi(up)[13], null);
  assert.equal(rsi(up.slice().reverse())[29], 0);
  const zig = Array.from({ length: 31 }, (_, i) => (i % 2 ? 11 : 10));
  close(rsi(zig)[30], 50, 3);
  assert.equal(rsi(Array(20).fill(5))[19], 50, 'sem movimento');
});

test('MACD: numa subida constante a linha estabiliza em 7× a inclinação e o histograma vai a zero', () => {
  const line = Array.from({ length: 200 }, (_, i) => 100 + 2 * i);
  const m = macd(line);
  assert.equal(m.line[24], null);
  close(m.line[199], 14, 1e-6);
  close(m.signal[199], 14, 1e-6);
  close(m.hist[199], 0, 1e-6);
  assert.equal(m.signal[25 + 7], null, 'o sinal só começa 9 pontos depois da linha');
  assert.ok(m.signal[25 + 8] != null);
});
