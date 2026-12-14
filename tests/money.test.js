import test from 'node:test';
import assert from 'node:assert/strict';
import { state } from '../js/store.js';
import { normalizeMoney, matchAccount, newFund, moneyEntry, sameEntry, describeMoney } from '../js/ai/money.js';
import { chatBody, parseChat, CHAT_SCHEMA } from '../js/ai/chat.js';
import { reset } from './helpers.js';

const TODAY = '2026-03-10';
const reply = obj => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] });
const acc = (id, label, platform, currency = 'EUR', extra = {}) =>
  ({ id, label, platform, currency, entries: [{ amount: 1000, kind: 'deposit', date: '2026-01-05' }], ...extra });

test('dinheiro: normaliza o que a IA devolve e recusa o que não chega', () => {
  assert.deepEqual(normalizeMoney({ tipo: 'deposito', valor: '1.250,50 €', moeda: 'eur', data: '05/03/2026', fundo: 'Fundo de emergência', corretora: 'Trade Republic' }, TODAY),
    { tipo: 'deposit', valor: 1250.5, moeda: 'EUR', data: '2026-03-05', fundo: 'Fundo de emergência', corretora: 'Trade Republic' });
  const j = normalizeMoney({ tipo: 'Juros', valor: 3.217, corretora: 'xStation', porInvestir: true, data: '2027-01-01' }, TODAY);
  assert.deepEqual(j, { tipo: 'interest', valor: 3.22, moeda: 'EUR', corretora: 'XTB', porInvestir: true }, 'data no futuro cai; XTB reconhecida');
  assert.equal(normalizeMoney({ tipo: 'levantamento', valor: -200 }, TODAY).valor, 200, 'o sinal vem do tipo');
  assert.equal(normalizeMoney({ tipo: 'saldo', valor: 0 }, TODAY).valor, 0, 'um saldo pode ser zero');
  assert.equal(normalizeMoney({ tipo: 'deposito', valor: 'Banco Exemplo', porInvestir: 'sim' }, TODAY), null);
  assert.equal(normalizeMoney({ tipo: 'compra', valor: 10 }, TODAY), null);
  assert.equal(normalizeMoney({ tipo: 'deposito', valor: 50, corretora: 'Banco Exemplo', porInvestir: true }, TODAY).porInvestir, undefined,
    '"por investir" só numa corretora conhecida');
});

test('dinheiro: escolhe o fundo pelo nome, pela corretora ou pelo saldo livre', () => {
  reset();
  const em = acc('em', 'Fundo de emergência', 'Trade Republic'), viag = acc('vg', 'Viagem', 'Outra');
  const xtbUsd = acc('xu', 'Saldo XTB', 'XTB', 'USD', { broker: true }), xtbEur = acc('xe', 'Saldo XTB', 'XTB', 'EUR', { broker: true });
  const cash = [em, viag, xtbUsd, xtbEur];
  assert.equal(matchAccount({ tipo: 'deposit', moeda: 'EUR', fundo: 'fundo de emergencia' }, cash), em, 'sem acentos nem maiúsculas');
  assert.equal(matchAccount({ tipo: 'deposit', moeda: 'EUR', fundo: 'emergência' }, cash), em, 'parte do nome');
  assert.equal(matchAccount({ tipo: 'interest', moeda: 'EUR', corretora: 'Trade Republic' }, cash), em, 'juros da corretora vão para o fundo dela');
  assert.equal(matchAccount({ tipo: 'deposit', moeda: 'USD', corretora: 'XTB', porInvestir: true }, cash), xtbUsd);
  assert.equal(matchAccount({ tipo: 'deposit', moeda: 'EUR', corretora: 'XTB', porInvestir: true }, cash), xtbEur);
  assert.equal(matchAccount({ tipo: 'deposit', moeda: 'EUR', fundo: 'Saldo XTB' }, cash), xtbEur, 'o nome do saldo por investir também serve, na mesma moeda');
  assert.equal(matchAccount({ tipo: 'deposit', moeda: 'EUR', fundo: 'Casa nova' }, cash), null, 'fundo que não existe: cria-se');
  assert.equal(matchAccount({ tipo: 'deposit', moeda: 'EUR', corretora: 'Revolut' }, cash), null);
  assert.equal(matchAccount({ tipo: 'deposit', moeda: 'EUR' }, [em]), em, 'só há um fundo: é esse');
  assert.equal(matchAccount({ tipo: 'deposit', moeda: 'EUR' }, cash), null, 'vários e nada que os distinga: pergunta-se');

  assert.deepEqual(newFund({ moeda: 'EUR', fundo: 'Casa nova', corretora: 'Revolut' }), { label: 'Casa nova', currency: 'EUR', platform: 'Revolut' });
  assert.deepEqual(newFund({ moeda: 'EUR', corretora: 'Trade Republic' }), { label: 'Liquidez', currency: 'EUR', platform: 'Trade Republic' });
  assert.deepEqual(newFund({ moeda: 'EUR', corretora: 'Outra' }), { label: 'Dinheiro parado', currency: 'EUR', platform: 'Outra' });
  assert.deepEqual(newFund({ moeda: 'USD', corretora: 'XTB', porInvestir: true }), { label: 'Saldo XTB', currency: 'USD', platform: 'XTB', broker: true });
});

test('dinheiro: o movimento a gravar — saldo vira acerto, câmbio e repetidos', () => {
  reset();
  assert.deepEqual(moneyEntry({ tipo: 'deposit', valor: 500, moeda: 'EUR', data: '2026-03-01' }, 'EUR', 1000, TODAY), { amount: 500, kind: 'deposit', date: '2026-03-01' });
  assert.deepEqual(moneyEntry({ tipo: 'interest', valor: 4.1, moeda: 'EUR' }, 'EUR', 1000, TODAY), { amount: 4.1, kind: 'interest', date: TODAY });
  assert.deepEqual(moneyEntry({ tipo: 'withdraw', valor: 125, moeda: 'USD' }, 'EUR', 1000, TODAY), { amount: -100, kind: 'deposit', date: TODAY }, '125 USD a 1,25');
  assert.deepEqual(moneyEntry({ tipo: 'balance', valor: 1234.56, moeda: 'EUR' }, 'EUR', 1000, TODAY), { amount: 234.56, kind: 'deposit', date: TODAY });
  assert.equal(moneyEntry({ tipo: 'balance', valor: 900, moeda: 'EUR' }, 'EUR', 1000, TODAY).amount, -100, 'saldo abaixo: sai a diferença');
  assert.equal(moneyEntry({ tipo: 'balance', valor: 1000, moeda: 'EUR' }, 'EUR', 1000, TODAY), null, 'já está certo');
  const c = acc('em', 'Fundo de emergência', 'Trade Republic');
  assert.ok(sameEntry(c, { amount: 1000, kind: 'deposit', date: '2026-01-05' }));
  assert.ok(!sameEntry(c, { amount: 1000, kind: 'interest', date: '2026-01-05' }));
  assert.ok(!sameEntry(null, { amount: 1000, kind: 'deposit', date: '2026-01-05' }));
  assert.equal(describeMoney({ fundo: 'Fundo de emergência', data: '2026-03-05', corretora: 'Trade Republic' }), 'Fundo de emergência · 05/03/2026 · Trade Republic');
});

test('chat: a Aurora sabe registar dinheiro e a resposta traz os movimentos', () => {
  state.cash = [];
  const sys = chatBody([{ role: 'user', text: 'x' }], { today: TODAY }).systemInstruction.parts[0].text;
  for (const k of ['Registas dinheiro nos fundos', 'porInvestir', '"dinheiro": []', 'Free funds interest']) assert.ok(sys.includes(k), k);
  assert.ok(CHAT_SCHEMA.properties.dinheiro.items.properties.tipo.enum.includes('saldo'));
  const r = parseChat(reply({
    texto: 'Depósito de 500 € no fundo de emergência.',
    operacoes: [],
    dinheiro: [{ tipo: 'deposito', valor: 500, moeda: 'EUR', fundo: 'Fundo de emergência', corretora: 'Trade Republic' }, { tipo: 'nada', valor: 1 }],
  }), TODAY);
  assert.equal(r.tickets.length, 0);
  assert.deepEqual(r.money, [{ tipo: 'deposit', valor: 500, moeda: 'EUR', fundo: 'Fundo de emergência', corretora: 'Trade Republic' }]);
  assert.deepEqual(parseChat(reply('só texto'), TODAY).money, []);
});
