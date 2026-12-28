import { state } from './store.js';
import { cashBal } from './calc.js';
import { conv, disp } from './fx.js';
import { byQuote } from './stocks.js';
import { accountLabel } from './cash.js';
import { assetKey, holdings, activeTargets } from './rebalance.js';
import { sma, rsi } from './indicators.js';

/**
 * Calculadora de entrada: quanto pôr num ativo e onde reforçar, com regras simples de investidor.
 * - Nenhuma ação (ou cripto) acima de uma % da carteira; ETFs diversificados podem ir mais longe.
 * - Entrada em três partes (40/30/30): agora e dois reforços em suportes do gráfico.
 * - Com um stop (preço em que a tese falha), a perda total se lá chegar fica limitada a uma % da carteira.
 * A carteira é o valor das posições (sem CFDs) mais o dinheiro escolhido para investir; o fundo de emergência fica de fora.
 */
export const SPLIT = [40, 30, 30];
export const MAX_STOCK = [5, 10, 15];
export const MAX_ETF = [25, 50, 100];
export const RISKS = [0.5, 1, 2];
const DEFAULTS = { maxStock: 5, maxEtf: 100, riskPct: 1, sources: {} };
const DAY = 86_400_000;
const EMERGENCY = /emerg/i;
const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export const sizingPrefs = () => ({ ...DEFAULTS, ...state.settings.sizing });

export function setSizingPrefs(patch) {
  state.settings.sizing = { ...sizingPrefs(), ...patch };
}

/** ETF (pela base local ou pelo nome): o limite por posição é outro, porque o próprio ETF já é diversificado. */
export const isEtf = a => a.kind === 'stock' && (!!byQuote(a.quoteSymbol)?.x?.startsWith('ETF') || /\b(ETF|UCITS)\b/i.test(a.name || ''));

/** Contas com saldo que podem pagar a entrada: as de corretora vêm escolhidas; o fundo de emergência nunca vem. */
export function cashSources(cur = disp(), picked = sizingPrefs().sources) {
  return state.cash
    .map(c => ({ id: c.id, label: accountLabel(c), bal: conv(cashBal(c), c.currency, cur), broker: !!c.broker, emergency: EMERGENCY.test(c.label || '') }))
    .filter(s => s.bal > 0.005)
    .map(s => ({ ...s, on: picked?.[s.id] ?? (s.broker && !s.emergency) }));
}

/** O que já tens do ativo (todas as corretoras juntas), o total investido e o alvo da alocação, se houver. */
export function exposure(a, cur = disp()) {
  const list = holdings(cur), key = assetKey(a);
  return {
    have: list.find(h => h.key === key)?.value ?? 0,
    invested: list.reduce((s, h) => s + h.value, 0),
    target: activeTargets(list)[key] ?? null,
  };
}

const monthOf = t => { const d = new Date(t); return `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const YEAR_LOW = 'mínimo de 1 ano', LOCAL_LOW = /^mínimo de [a-z]{3} \d{4}$/;

/**
 * Suportes de uma série diária ([[ms, fecho]] ou velas [[ms, abertura, máximo, mínimo, fecho, volume]]):
 * médias de 50 e 200 dias, o mínimo do último ano e os mínimos locais (o mais baixo de 10 sessões para cada lado;
 * num patamar plano, só a primeira sessão).
 */
export function supports(series, k = 10) {
  const rows = (series ?? []).map(r => (r.length > 2 ? { t: r[0], low: r[3], close: r[4] } : { t: r[0], low: r[1], close: r[1] }))
    .filter(r => r.low > 0 && r.close > 0);
  if (rows.length < 2) return [];
  const closes = rows.map(r => r.close), out = [];
  for (const [n, label] of [[50, 'média de 50 dias'], [200, 'média de 200 dias']]) {
    const v = sma(closes, n).at(-1);
    if (v > 0) out.push({ price: v, label });
  }
  const from = rows.at(-1).t - 365 * DAY, year = rows.filter(r => r.t >= from);
  out.push({ price: Math.min(...year.map(r => r.low)), label: YEAR_LOW });
  for (let i = k; i < rows.length - k; i++) {
    if (rows[i].t < from) continue;
    const l = rows[i].low;
    let low = true;
    for (let j = i - k; j <= i + k && low; j++) if (j < i ? rows[j].low <= l : j > i && rows[j].low < l) low = false;
    if (low) out.push({ price: l, label: `mínimo de ${monthOf(rows[i].t)}` });
  }
  return out;
}

/** Junta suportes a menos de `tol` uns dos outros (vários juntos = suporte mais forte). Do mais alto para o mais baixo. */
function cluster(list, tol = 0.015) {
  const groups = [];
  for (const s of [...list].sort((a, b) => b.price - a.price)) {
    const g = groups.at(-1);
    if (g && s.price >= g.price * (1 - tol)) { if (!g.labels.includes(s.label)) g.labels.push(s.label); }
    else groups.push({ price: s.price, labels: [s.label] });
  }
  // o mínimo do ano também é um mínimo local: não conta duas vezes
  for (const g of groups) if (g.labels.includes(YEAR_LOW)) g.labels = g.labels.filter(l => l === YEAR_LOW || !LOCAL_LOW.test(l));
  return groups;
}

const strongest = gs => gs.reduce((best, g) => (!best || g.labels.length > best.labels.length ? g : best), null);

/**
 * Preços dos dois reforços: o suporte mais forte entre 5% e 15% abaixo do preço e o seguinte, até 30% abaixo
 * e pelo menos 6% abaixo do primeiro. Sem suportes nessas zonas, −10% e −20%.
 */
export function reinforceLevels(list, price) {
  if (!(price > 0)) return [];
  const gs = cluster((list ?? []).filter(s => s.price > 0 && s.price < price * 0.97));
  const r1 = strongest(gs.filter(g => g.price >= price * 0.85 && g.price <= price * 0.95)) ?? { price: price * 0.9, labels: ['−10%'], fixed: true };
  const r2 = strongest(gs.filter(g => g.price <= r1.price * 0.94 && g.price >= price * 0.7))
    ?? { price: Math.min(price * 0.8, r1.price * 0.9), labels: ['−20%'], fixed: true };
  return [r1, r2];
}

/** Tendência: distância à média de 200 dias e RSI de 14 (para avisar quando o preço está esticado). */
export function trend(series, price) {
  const closes = (series ?? []).map(r => (r.length > 2 ? r[4] : r[1])).filter(v => v > 0);
  const m200 = sma(closes, 200).at(-1), r = rsi(closes, 14).at(-1);
  return { vs200: m200 > 0 && price > 0 ? (price / m200 - 1) * 100 : null, rsi: Number.isFinite(r) ? r : null };
}

/**
 * Plano de entrada. Valores em dinheiro na moeda de visualização; preços na moeda de cotação.
 * `toQuote`: quanto vale 1 da moeda de visualização na de cotação; `fee`: taxa de câmbio da corretora.
 * `held`: { units, avg } da posição (para o novo preço médio). `pct` ≥ 100 = sem limite por posição.
 */
export function sizePlan({ price, levels = [], have = 0, invested = 0, cash = 0, pct, stop = null, riskPct = 1, split = SPLIT, toQuote = 1, fee = 0, held = null }) {
  const base = invested + cash;
  const cap = pct >= 100 ? Infinity : (base * pct) / 100;
  const badStop = stop > 0 && stop >= price;
  const useStop = stop > 0 && !badStop;
  const all = [{ key: 'now', price, labels: [] }, ...levels.map((l, i) => ({ key: `r${i + 1}`, ...l }))].map((s, i) => ({ ...s, w: split[i] ?? 0 }));
  const steps = all.filter(s => s.price > 0 && (!useStop || s.price > stop));
  const room = Math.max(0, Math.min(cap - have, cash));
  const wsum = steps.reduce((s, x) => s + x.w, 0) || 1;
  for (const s of steps) s.amount = (room * s.w) / wsum;
  let limit = have >= cap ? 'full' : !(cash > 0) ? 'nocash' : cap - have <= cash ? 'cap' : 'cash';
  let risk = null;
  if (useStop) {
    const drop = l => Math.max(0, 1 - stop / l);
    const budget = (base * riskPct) / 100, now = have * drop(price);
    const added = steps.reduce((s, x) => s + x.amount * drop(x.price), 0);
    if (added > 0 && now + added > budget) {
      const f = Math.max(0, (budget - now) / added);
      for (const s of steps) s.amount *= f;
      limit = 'risk';
    }
    const loss = now + steps.reduce((s, x) => s + x.amount * drop(x.price), 0);
    risk = { budget, loss, pct: base > 0 ? (loss / base) * 100 : 0, over: now > budget };
  }
  for (const s of steps) {
    s.units = s.price > 0 ? (s.amount * toQuote * (1 - fee)) / s.price : 0;
    s.dist = s.key === 'now' ? 0 : (s.price / price - 1) * 100;
  }
  const total = steps.reduce((s, x) => s + x.amount, 0), bought = steps.reduce((s, x) => s + x.units, 0);
  const avgAfter = held?.units > 0 && held.avg > 0 && bought > 0
    ? (held.units * held.avg + steps.reduce((s, x) => s + x.units * x.price, 0)) / (held.units + bought) : null;
  return {
    base, cap, have, room, limit, steps, total, risk, avgAfter, badStop,
    dropped: all.length - steps.length,
    havePct: base > 0 ? (have / base) * 100 : 0,
    finalPct: base > 0 ? ((have + total) / base) * 100 : 0,
  };
}
