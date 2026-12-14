import { PLATFORMS } from '../config.js';
import { conv } from '../fx.js';
import { brokerLabel } from '../cash.js';
import { todayISO } from '../format.js';
import { fold, word, toNum, toDate, toPlatform, toCur, text } from './ticket.js';

/*
 * Dinheiro lido pela IA (print ou pedido escrito): depósitos, levantamentos, juros ou o saldo de um fundo
 * (Fundo / Cash). A app escolhe o fundo — ou propõe criá-lo — e nada se grava sem confirmação.
 */

const KINDS = {
  deposito: 'deposit', depositar: 'deposit', deposit: 'deposit', entrada: 'deposit', reforco: 'deposit',
  levantamento: 'withdraw', levantar: 'withdraw', withdraw: 'withdraw', withdrawal: 'withdraw', saida: 'withdraw', retirada: 'withdraw',
  juros: 'interest', juro: 'interest', interest: 'interest', rendimento: 'interest',
  saldo: 'balance', balance: 'balance',
};

export const MONEY_LABEL = { deposit: '💶 Depósito', withdraw: '↘ Levantamento', interest: '💰 Juros', balance: '⚖ Saldo' };

const S = { type: 'STRING' };
export const MONEY_SCHEMA = {
  type: 'OBJECT',
  properties: {
    tipo: { type: 'STRING', enum: ['deposito', 'levantamento', 'juros', 'saldo'] }, valor: { type: 'NUMBER' },
    moeda: S, data: S, fundo: S, corretora: S, porInvestir: { type: 'BOOLEAN' }, nota: S,
  },
  required: ['tipo', 'valor'],
};

export const MONEY_FIELDS = `- tipo: deposito (entrou dinheiro), levantamento (saiu), juros (juros ou rendimento pagos) ou saldo (o print só mostra o saldo atual da conta — a app acerta o fundo para esse valor)
- valor: positivo, na moeda do print · moeda: EUR, USD… · data: AAAA-MM-DD
- fundo: o nome do fundo — o mesmo do RESUMO DA CARTEIRA se já existir; senão o que o utilizador disser (ex.: Fundo de emergência); senão vazio
- corretora: Trade Republic, XTB, Revolut ou o banco que aparecer
- porInvestir: true só quando é o dinheiro livre na conta da corretora, à espera de ser investido (não um fundo à parte)
- nota: aviso curto se algo for ambíguo`;

const yes = v => v === true || /^(true|sim|yes|1)$/i.test(String(v ?? '').trim());

/** Normaliza um movimento de dinheiro; null se faltar o tipo ou o valor. */
export function normalizeMoney(raw, today = todayISO()) {
  if (!raw || typeof raw !== 'object') return null;
  const o = {};
  for (const [k, v] of Object.entries(raw)) if (v != null && v !== '') o[word(k)] = v;
  const get = (...keys) => keys.map(k => o[k]).find(v => v != null);
  const tipo = KINDS[word(get('tipo', 'op', 'type', 'movimento'))];
  const valor = Math.abs(toNum(get('valor', 'amount', 'montante', 'total')));
  if (!tipo || !Number.isFinite(valor) || (valor <= 0 && tipo !== 'balance')) return null;
  const corretora = toPlatform(get('corretora', 'plataforma', 'banco', 'platform', 'broker'));
  const m = {
    tipo, valor: Math.round(valor * 100) / 100, moeda: toCur(get('moeda', 'currency')) ?? 'EUR', data: toDate(get('data', 'date'), today),
    fundo: text(get('fundo', 'nome', 'label', 'account'), 40), corretora,
    porInvestir: PLATFORMS.includes(corretora) && yes(get('porinvestir', 'livre', 'saldolivre')) ? true : undefined,
    nota: text(get('nota', 'note', 'aviso'), 200),
  };
  for (const k of Object.keys(m)) if (m[k] === undefined) delete m[k];
  return m;
}

const platOf = m => (m.corretora && m.corretora !== 'Outra' ? m.corretora : null);

/** O fundo a que o movimento se refere, ou null se for preciso criar um. */
export function matchAccount(m, cash) {
  const plat = platOf(m);
  if (m.porInvestir) {
    const br = cash.filter(c => c.broker && c.platform === plat);
    return br.find(c => c.currency === m.moeda) ?? br[0] ?? null;
  }
  const funds = cash.filter(c => !c.broker);
  const score = c => (c.currency === m.moeda ? 2 : 0) + (plat && c.platform === plat ? 1 : 0);
  const best = list => [...list].sort((a, b) => score(b) - score(a))[0] ?? null;
  const name = fold(m.fundo);
  if (name) {
    const like = l => l === name || (l.length >= 3 && name.length >= 3 && (l.includes(name) || name.includes(l)));
    return best(funds.filter(c => like(fold(c.label)))) ?? best(cash.filter(c => c.broker && fold(c.label) === name));
  }
  if (plat) return best(funds.filter(c => c.platform === plat));
  return funds.length === 1 && funds[0].currency === m.moeda ? funds[0] : null;
}

/** O fundo novo que o movimento cria, se não houver nenhum. */
export function newFund(m) {
  const plat = platOf(m);
  if (m.porInvestir) return { label: brokerLabel(plat), currency: m.moeda, platform: plat, broker: true };
  return { label: m.fundo || (plat ? 'Liquidez' : 'Dinheiro parado'), currency: m.moeda, platform: m.corretora ?? 'Outra' };
}

/**
 * O movimento a gravar numa conta com o saldo `bal` (na moeda dela): o saldo de um print vira a diferença
 * para o saldo da app. Devolve { amount, kind, date } ou null se não houver nada a mudar.
 */
export function moneyEntry(m, currency, bal, today = todayISO()) {
  const v = conv(m.valor, m.moeda, currency), date = m.data ?? today;
  const amount = Math.round((m.tipo === 'balance' ? v - bal : m.tipo === 'withdraw' ? -v : v) * 100) / 100;
  if (Math.abs(amount) < 0.005) return null;
  return { amount, kind: m.tipo === 'interest' ? 'interest' : 'deposit', date };
}

/** Já há um movimento igual (valor e data) nesta conta? */
export const sameEntry = (c, e) => !!c && (c.entries ?? []).some(x => x.date === e.date && x.kind === e.kind && Math.abs(x.amount - e.amount) < 0.005);

export function describeMoney(m) {
  return [m.fundo, m.porInvestir && 'por investir', m.data?.split('-').reverse().join('/'), m.corretora !== 'Outra' && m.corretora].filter(Boolean).join(' · ');
}
