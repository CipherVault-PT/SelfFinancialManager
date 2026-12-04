import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tvSymbol, signals } from '../js/ui/modal-chart.js';

test('TradingView: bolsa e ticker a partir do símbolo do Yahoo; cripto na Binance', () => {
  assert.equal(tvSymbol({ y: 'ZZA' }), 'ZZA');
  assert.equal(tvSymbol({ y: 'ZZB-B' }), 'ZZB.B');
  assert.equal(tvSymbol({ y: 'ZZE.DE' }), 'XETR:ZZE');
  assert.equal(tvSymbol({ y: 'ZZE.AS' }), 'EURONEXT:ZZE');
  assert.equal(tvSymbol({ y: 'ZZE.L' }), 'LSE:ZZE');
  assert.equal(tvSymbol({ y: 'ZZE.XX' }), 'ZZE', 'bolsa desconhecida: só o ticker');
  assert.equal(tvSymbol({ y: 'ES=F' }), null);
  assert.equal(tvSymbol({ coin: { symbol: 'zzc' } }), 'BINANCE:ZZCUSDT');
});

test('sinais: RSI, médias, MACD e Bollinger no último ponto', () => {
  const c = n => ({ pts: [[1, 10], [2, n]], ind: {} });
  const a = { ...c(12), ind: { rsi: [null, 75], ma50: [null, 11], macd: { line: [null, 0.5], signal: [null, 0.2] }, bb: { up: [null, 11.9], lo: [null, 9] } } };
  assert.deepEqual(signals(a), ['RSI 75 — sobrecomprado', 'acima da MM50', 'MACD acima do sinal', 'a tocar a banda de cima']);
  const b = { ...c(8), ind: { rsi: [null, 25], ma200: [null, 9], macd: { line: [null, -1], signal: [null, 0] } } };
  assert.deepEqual(signals(b), ['RSI 25 — sobrevendido', 'abaixo da MM200', 'MACD abaixo do sinal']);
  assert.deepEqual(signals(c(10)), []);
});
