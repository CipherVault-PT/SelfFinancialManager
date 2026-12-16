import { state } from './store.js';
import { closedM, qty } from './calc.js';
import { histRate } from './fx.js';
import { fetchJSON } from './net.js';
import { fetchYahooSeries } from './quotes/stocks.js';
import { todayISO } from './format.js';
import { HIGH_WITHHOLDING } from './dividends.js';

const DAY = 86_400_000;
const CENT = 0.005;
export const TAX_RATE = 0.28;
export const LONG_TERM_DAYS = 365;

const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const shiftDate = (d, n) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);

export { histRate };

/**
 * Uma linha por cada compra vendida (FIFO), com valores em EUR:
 * o valor de realização de cada venda é repartido pelas unidades de cada compra.
 * group: 'securities' (ações/ETFs), 'crypto' (< 365 dias) ou 'cryptoLong' (≥ 365 dias, excluída).
 */
export function taxLines(closed = state.closed) {
  const out = [];
  for (const s of closed) {
    const total = qty(s);
    if (!(total > 0)) continue;
    const proceeds = closedM(s, s.currency).proceeds;
    const saleDate = s.closedAt || null;
    const sale = histRate(saleDate, s.currency);
    (s.lots ?? []).forEach((l, i) => {
      if (!(l.shares > 0)) return;
      const acqDate = l.date || s.openedAt || null;
      const acq = histRate(acqDate, s.currency);
      const acqEUR = l.cost / acq.rate;
      const saleEUR = (proceeds * (l.shares / total)) / sale.rate;
      const days = acqDate && saleDate ? daysBetween(acqDate, saleDate) : null;
      const group = s.kind === 'crypto' ? (days != null && days >= LONG_TERM_DAYS ? 'cryptoLong' : 'crypto') : 'securities';
      out.push({
        id: `${s.id}:${i}`, saleId: s.id, name: s.name, symbol: s.symbol || '', platform: s.platform || '', kind: s.kind,
        units: l.shares, acqDate, saleDate, acqEUR, saleEUR, gain: saleEUR - acqEUR, days, group,
        approxFx: s.currency !== 'EUR' && !(acq.exact && sale.exact),
        missingDate: !acqDate || !saleDate,
      });
    });
  }
  return out.sort((a, b) => (a.saleDate || '').localeCompare(b.saleDate || '') || (a.acqDate || '').localeCompare(b.acqDate || ''));
}

/** Anos com vendas ou dividendos (mais recente primeiro). */
export const taxYears = lines =>
  [...new Set(lines.map(l => (l.saleDate ?? l.date)?.slice(0, 4)).filter(Boolean))].sort().reverse();

/** Ano por omissão: o anterior (o que se declara no IRS) se tiver vendas, senão o mais recente. */
export function defaultTaxYear(years, now = new Date()) {
  const prev = String(now.getFullYear() - 1);
  return years.includes(prev) ? prev : years[0];
}

const blank = () => ({ count: 0, gains: 0, losses: 0, net: 0, acquired: 0, realized: 0, tax: 0 });

export function taxSummary(lines, year) {
  const rows = lines.filter(l => l.saleDate?.startsWith(String(year)));
  const groups = { securities: blank(), crypto: blank(), cryptoLong: blank() };
  for (const l of rows) {
    const g = groups[l.group];
    g.count++;
    g.acquired += l.acqEUR;
    g.realized += l.saleEUR;
    if (l.gain >= 0) g.gains += l.gain; else g.losses -= l.gain;
  }
  for (const [k, g] of Object.entries(groups)) {
    g.net = g.gains - g.losses;
    g.tax = k === 'cryptoLong' ? 0 : Math.max(0, g.net) * TAX_RATE;
  }
  return {
    year: String(year), lines: rows, groups,
    taxTotal: groups.securities.tax + groups.crypto.tax,
    shortTermGains: rows.filter(l => l.group === 'securities' && l.days != null && l.days < LONG_TERM_DAYS && l.gain > CENT).length,
    approxFx: rows.filter(l => l.approxFx).length,
    missingDate: rows.filter(l => l.missingDate).length,
  };
}

/* ---------- reporte de prejuízos ---------- */

export const CARRY_YEARS = 5;

/** Prejuízo de anos anteriores, ainda por usar, que o utilizador indicou para o ano (o que declarou no IRS). */
export function carryFor(year, settings = state.settings) {
  const v = +settings?.taxCarry?.[String(year)];
  return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : 0;
}

export function setCarry(year, amount, settings = state.settings) {
  const v = Math.max(0, Math.round((+amount || 0) * 100) / 100);
  const all = { ...settings.taxCarry };
  if (v > 0) all[String(year)] = v; else delete all[String(year)];
  settings.taxCarry = all;
}

/**
 * O saldo do ano (ações, ETFs e CFDs) contra o prejuízo trazido: o que fica tributável, quanto ainda se pode
 * realizar sem saldo tributável (`room`), o prejuízo antigo que sobra (`left`) e o prejuízo novo do ano (`newLoss`).
 */
export function carryPlan(net, carry) {
  const used = Math.min(carry, Math.max(0, net));
  return { net, carry, used, taxable: Math.max(0, net - carry), room: Math.max(0, carry - net), left: carry - used, newLoss: Math.max(0, -net) };
}

/** O ano para o IRS (por omissão o em curso): mais-valias líquidas de ações, ETFs e CFDs, prejuízos trazidos e o que fica a tributar. */
export function taxNow(year = String(new Date().getFullYear()), lines = taxLines()) {
  const s = taxSummary(lines, year), g = s.groups.securities, p = carryPlan(g.net, carryFor(year));
  return { year: String(year), count: g.count, ...p, tax: p.taxable * TAX_RATE, approx: s.approxFx > 0 };
}

let fetched = '';

/** Câmbio das datas das vendas e dividendos fora do euro, para o realizado bater com o IRS (uma vez por conjunto). */
export function ensureSaleFx(closed = state.closed, dividends = state.dividends ?? []) {
  const key = [...closed, ...dividends].filter(s => s.currency && s.currency !== 'EUR').map(s => s.id).join();
  if (!key || key === fetched) return Promise.resolve(false);
  fetched = key;
  return ensureFxHistory(closed, dividends).catch(e => { fetched = ''; throw e; });
}

/** Câmbios diários do BCE pela Frankfurter (o endereço novo de reserva), em blocos de até um ano. */
async function ecbSeries(from, to, curs) {
  const out = {};
  for (let a = from; a <= to; a = shiftDate(a, 365)) {
    const b = [shiftDate(a, 364), to].sort()[0];
    let rates = null;
    for (const url of [
      `https://api.frankfurter.app/${a}..${b}?from=EUR&to=${curs.join(',')}`,
      `https://api.frankfurter.dev/v1/${a}..${b}?base=EUR&symbols=${curs.join(',')}`,
    ]) {
      try { rates = (await fetchJSON(url, { timeout: 12_000 }))?.rates; } catch { rates = null; }
      if (rates && Object.keys(rates).length) break;
    }
    if (!rates || !Object.keys(rates).length) return null;
    Object.assign(out, rates);
  }
  return out;
}

/** Reserva sem o BCE: o fecho diário do câmbio no Yahoo (EURUSD=X…), pelos caminhos das cotações. */
async function yahooSeries(from, curs) {
  const out = {};
  for (const c of curs) {
    for (const [day, v] of (await fetchYahooSeries(`EUR${c}=X`, from).catch(() => null)) ?? []) (out[day] ??= {})[c] = v;
  }
  return Object.keys(out).length ? out : null;
}

/** Vai buscar os câmbios históricos do BCE (Frankfurter) para vendas e dividendos fora do euro. */
export async function ensureFxHistory(closed = state.closed, dividends = state.dividends ?? []) {
  const foreign = closed.filter(s => s.currency && s.currency !== 'EUR');
  const foreignDivs = dividends.filter(d => d.currency && d.currency !== 'EUR');
  if (!foreign.length && !foreignDivs.length) return false;
  const curs = [...new Set([...foreign, ...foreignDivs].map(s => s.currency))];
  const hist = (state.cache.fxHist ||= {});
  const today = todayISO();
  const dates = [
    ...foreign.flatMap(s => [s.closedAt, s.openedAt, ...(s.lots ?? []).map(l => l.date)]),
    ...foreignDivs.map(d => d.date),
  ]
    .filter(d => d && d <= today && curs.some(c => !histRate(d, c, hist).exact))
    .sort();
  if (!dates.length) return false;
  const from = shiftDate(dates[0], -7);
  const rates = (await ecbSeries(from, dates.at(-1), curs)) ?? (await yahooSeries(from, curs));
  if (!rates) throw new Error('Não consegui o câmbio histórico');
  for (const [day, r] of Object.entries(rates)) hist[day] = { ...hist[day], ...r };
  return true;
}

const num2 = v => (Number.isFinite(v) ? v.toFixed(2).replace('.', ',') : '');
const qtyTxt = v => v.toFixed(8).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');

function cell(v) {
  let s = String(v ?? '');
  if (/^[=+@]/.test(s)) s = `'${s}`; // evita fórmulas ao abrir no Excel
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function lineNotes(l) {
  return [
    l.group === 'cryptoLong' && 'cripto ≥ 365 dias (excluída)',
    l.group === 'securities' && l.days != null && l.days < LONG_TERM_DAYS && '< 365 dias',
    l.approxFx && 'câmbio aproximado',
    l.missingDate && 'data em falta',
  ].filter(Boolean).join(', ');
}

/** CSV para Excel PT (separador ";", vírgula decimal, UTF-8 com BOM). */
const toCSV = (head, rows) => `\uFEFF${[head, ...rows].map(r => r.map(cell).join(';')).join('\r\n')}\r\n`;

export function taxCSV(lines) {
  const head = ['Ativo', 'Símbolo', 'Corretora', 'Tipo', 'Quantidade', 'Data aquisição', 'Valor aquisição (EUR)',
    'Data realização', 'Valor realização (EUR)', 'Mais/menos-valia (EUR)', 'Dias detido', 'Observações'];
  const rows = lines.map(l => [
    l.name, l.symbol, l.platform, l.kind === 'crypto' ? 'Cripto' : l.kind === 'cfd' ? 'CFD' : 'Ação/ETF', qtyTxt(l.units),
    l.acqDate || '', num2(l.acqEUR), l.saleDate || '', num2(l.saleEUR), num2(l.gain), l.days ?? '', lineNotes(l),
  ]);
  return toCSV(head, rows);
}

/* ---------- dividendos ---------- */

/** Dividendos em EUR (câmbio do BCE da data de pagamento quando a moeda não é o euro). */
export function dividendLines(dividends = state.dividends ?? []) {
  return dividends
    .map(d => {
      const fx = histRate(d.date, d.currency);
      const grossEUR = d.gross / fx.rate, withheldEUR = d.withheld / fx.rate;
      return {
        ...d, grossEUR, withheldEUR, netEUR: grossEUR - withheldEUR,
        approxFx: d.currency !== 'EUR' && !fx.exact,
        highWithholding: d.gross > 0 && d.withheld / d.gross > HIGH_WITHHOLDING + 1e-6,
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Resumo anual dos dividendos. O imposto adicional estimado em Portugal é, por dividendo,
 * 28% do bruto menos o imposto retido no estrangeiro (sem ficar negativo).
 */
export function dividendSummary(lines, year) {
  const rows = lines.filter(l => l.date.startsWith(String(year)));
  const sum = k => rows.reduce((s, l) => s + l[k], 0);
  return {
    lines: rows, count: rows.length,
    gross: sum('grossEUR'), withheld: sum('withheldEUR'), net: sum('netEUR'),
    ptTax: rows.reduce((s, l) => s + Math.max(0, l.grossEUR * TAX_RATE - l.withheldEUR), 0),
    highWithholding: rows.filter(l => l.highWithholding).length,
    approxFx: rows.filter(l => l.approxFx).length,
  };
}

export function dividendNotes(l) {
  return [
    l.highWithholding && `retenção acima de ${HIGH_WITHHOLDING * 100}%`,
    l.approxFx && 'câmbio aproximado',
  ].filter(Boolean).join(', ');
}

export function dividendCSV(lines) {
  const head = ['Data', 'Ativo', 'Símbolo', 'Corretora', 'Moeda', 'Bruto (moeda)', 'Retido (moeda)',
    'Bruto (EUR)', 'Imposto retido no estrangeiro (EUR)', 'Líquido (EUR)', 'Observações'];
  const rows = lines.map(l => [
    l.date, l.name, l.symbol, l.platform, l.currency, num2(l.gross), num2(l.withheld),
    num2(l.grossEUR), num2(l.withheldEUR), num2(l.netEUR), dividendNotes(l),
  ]);
  return toCSV(head, rows);
}
