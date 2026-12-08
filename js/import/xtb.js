import { byQuote } from '../stocks.js';
import { excelDate } from './xlsx.js';

/** Sufixo da XTB → sufixo do Yahoo e moedas prováveis de cotação. */
const MARKETS = {
  US: ['', ['USD']], UK: ['.L', ['GBP', 'GBp', 'USD', 'EUR']], DE: ['.DE', ['EUR', 'USD']], PT: ['.LS', ['EUR']],
  FR: ['.PA', ['EUR']], NL: ['.AS', ['EUR', 'USD']], ES: ['.MC', ['EUR']], IT: ['.MI', ['EUR', 'USD']],
  BE: ['.BR', ['EUR']], AT: ['.VI', ['EUR']], FI: ['.HE', ['EUR']], IE: ['.IR', ['EUR']],
  CH: ['.SW', ['CHF', 'USD', 'EUR']], DK: ['.CO', ['DKK']], SE: ['.ST', ['SEK']], NO: ['.OL', ['NOK']],
  PL: ['.WA', ['PLN']], CZ: ['.PR', ['CZK']],
};

/** "EDP.PT" → { y: "EDP.LS", ticker: "EDP", market: "PT" }; CFDs (sem sufixo de bolsa) → null. */
export function xtbToYahoo(sym) {
  const m = /^(.+)\.([A-Z]{2})$/.exec(String(sym || '').trim().toUpperCase());
  if (!m || !MARKETS[m[2]]) return null;
  const [, base, market] = m;
  const yBase = market === 'US' ? base.replace(/\./g, '-') : base;
  return { y: yBase + MARKETS[market][0], ticker: base, market };
}

/**
 * Moeda de cotação pela relação entre o valor em ações e o valor pago na moeda da conta
 * (ex: 1,08 dólares por euro → USD). A base local, quando conhece a ação, tem a última palavra.
 */
export function guessQuoteCur(market, implied, rates, account = 'EUR') {
  const cands = MARKETS[market]?.[1] ?? ['EUR'];
  if (!(implied > 0)) return cands[0];
  const rate = c => (c === 'GBp' ? (rates.GBP || 0.86) * 100 : rates[c]) / (rates[account] || 1);
  let best = cands[0], err = Infinity;
  for (const c of cands) {
    const r = rate(c);
    const e = r > 0 ? Math.abs(Math.log(implied / r)) : Infinity;
    if (e < err) { best = c; err = e; }
  }
  return best;
}

const norm = s => String(s ?? '').trim().toLowerCase();

function findSheet(wb, prefix) {
  const k = Object.keys(wb).find(n => norm(n).startsWith(prefix));
  return k ? wb[k] : null;
}

/** Tabela a partir da linha de cabeçalho que contém todas as colunas pedidas. */
function table(rows, required) {
  if (!rows) return null;
  const h = rows.findIndex(r => required.every(c => r.some(x => norm(x) === c)));
  if (h < 0) return null;
  const col = {};
  rows[h].forEach((x, i) => { if (typeof x === 'string') col[norm(x)] = i; });
  const data = rows.slice(h + 1).filter(r => r.length && norm(r[col[required[0]]]) !== 'total' && r.some(x => x !== undefined && x !== ''));
  return { col, data, get: (r, name) => r[col[name]] };
}

/** Moeda da conta, no bloco de cabeçalho ("Currency" e o valor na linha de baixo). */
function accountCurrency(rows) {
  for (let i = 0; i < Math.min(rows?.length ?? 0, 20); i++) {
    const j = rows[i].findIndex(x => norm(x) === 'currency');
    const v = j >= 0 ? rows[i + 1]?.[j] : null;
    if (typeof v === 'string' && /^[A-Z]{3}$/.test(v.trim())) return v.trim();
  }
  return null;
}

function periodOf(rows) {
  for (const r of rows?.slice(0, 20) ?? []) {
    for (const x of r) {
      const m = /(\d{2})\/(\d{2})\/(\d{4})\s*-\s*(\d{2})\/(\d{2})\/(\d{4})/.exec(String(x ?? ''));
      if (m) return { from: `${m[3]}-${m[2]}-${m[1]}`, to: `${m[6]}-${m[5]}-${m[4]}` };
    }
  }
  return null;
}

const num = v => (typeof v === 'number' ? v : Number.parseFloat(String(v ?? '').replace(',', '.')));

/** Reconhece um extrato da XTB (xStation → Histórico → Exportar para Excel). */
export const isXtb = wb => !!(findSheet(wb, 'cash operation history') || findSheet(wb, 'closed position history') || findSheet(wb, 'open position'));

/** Ação/ETF da XTB → símbolo do Yahoo, nome e moeda de cotação (a mesma em todo o extrato). */
function assets(rates, currency) {
  const curBySym = {};
  return (sym, units, price, value) => {
    const a = xtbToYahoo(sym);
    if (!a) return null;
    const db = byQuote(a.y);
    let cur = curBySym[a.y] ??= db?.c ?? guessQuoteCur(a.market, (units * price) / value, rates, currency);
    let px = price;
    if (cur === 'GBp') { cur = 'GBP'; px = price / 100; }
    return { ...a, name: db?.n ?? a.ticker, exchange: db?.x ?? null, quoteCur: cur, price: px, gbp: curBySym[a.y] === 'GBp' };
  };
}

/* ---------- CFDs ---------- */

// ticker da XTB → [id da CoinGecko, símbolo, nome]; cotam em dólares
const COINS = {
  BITCOIN: ['bitcoin', 'BTC', 'Bitcoin'], ETHEREUM: ['ethereum', 'ETH', 'Ethereum'], RIPPLE: ['ripple', 'XRP', 'XRP'],
  LITECOIN: ['litecoin', 'LTC', 'Litecoin'], BITCOINCASH: ['bitcoin-cash', 'BCH', 'Bitcoin Cash'], SOLANA: ['solana', 'SOL', 'Solana'],
  CARDANO: ['cardano', 'ADA', 'Cardano'], DOGECOIN: ['dogecoin', 'DOGE', 'Dogecoin'], POLKADOT: ['polkadot', 'DOT', 'Polkadot'],
  CHAINLINK: ['chainlink', 'LINK', 'Chainlink'], STELLAR: ['stellar', 'XLM', 'Stellar'], TRON: ['tron', 'TRX', 'TRON'],
  AVALANCHE: ['avalanche-2', 'AVAX', 'Avalanche'], UNISWAP: ['uniswap', 'UNI', 'Uniswap'], BINANCECOIN: ['binancecoin', 'BNB', 'BNB'],
  SHIBAINU: ['shiba-inu', 'SHIB', 'Shiba Inu'], TEZOS: ['tezos', 'XTZ', 'Tezos'], COSMOS: ['cosmos', 'ATOM', 'Cosmos'],
};
// ticker da XTB → [símbolo do Yahoo, moeda, nome, alavancagem habitual]
const MARKETS_CFD = {
  US500: ['^GSPC', 'USD', 'S&P 500', 20], US100: ['^NDX', 'USD', 'Nasdaq 100', 20], US30: ['^DJI', 'USD', 'Dow Jones', 20],
  US2000: ['^RUT', 'USD', 'Russell 2000', 10], DE40: ['^GDAXI', 'EUR', 'DAX', 20], DE30: ['^GDAXI', 'EUR', 'DAX', 20],
  UK100: ['^FTSE', 'GBP', 'FTSE 100', 20], FRA40: ['^FCHI', 'EUR', 'CAC 40', 20], EU50: ['^STOXX50E', 'EUR', 'Euro Stoxx 50', 20],
  SPA35: ['^IBEX', 'EUR', 'IBEX 35', 10], NED25: ['^AEX', 'EUR', 'AEX', 10], SUI20: ['^SSMI', 'CHF', 'SMI', 10],
  JP225: ['^N225', 'JPY', 'Nikkei 225', 20], VIX: ['^VIX', 'USD', 'VIX', 10],
  GOLD: ['GC=F', 'USD', 'Ouro', 20], SILVER: ['SI=F', 'USD', 'Prata', 10], 'OIL.WTI': ['CL=F', 'USD', 'Petróleo WTI', 10],
  OIL: ['BZ=F', 'USD', 'Petróleo Brent', 10], NATGAS: ['NG=F', 'USD', 'Gás natural', 10],
};
/** Criptomoeda conhecida pelo símbolo (BTC, ETH…): { coin, symbol, name }. */
export function coinBySymbol(symbol) {
  const s = String(symbol ?? '').trim().toUpperCase();
  const c = Object.values(COINS).find(x => x[1] === s);
  return c ? { coin: c[0], symbol: c[1], name: c[2] } : null;
}
const FX = new Set(['EUR', 'USD', 'GBP', 'JPY', 'CHF', 'AUD', 'CAD', 'NZD', 'NOK', 'SEK', 'DKK', 'PLN', 'CZK', 'HUF', 'TRY', 'MXN', 'ZAR', 'SGD', 'HKD', 'CNH']);
const LEVERAGES = [1, 2, 5, 10, 20, 30, 50, 100, 200, 500];
const SIZES = [0.001, 0.01, 0.1, 1, 2, 5, 10, 20, 25, 50, 100, 1000, 10_000, 100_000];

const nearest = (list, x) => list.reduce((b, v) => (Math.abs(Math.log(v / x)) < Math.abs(Math.log(b / x)) ? v : b));
const round = (x, d = 8) => Math.round(x * 10 ** d) / 10 ** d;

/** Ativo por trás de um CFD da XTB: cripto (CoinGecko), índice ou matéria-prima, par de moedas ou ação (Yahoo). */
export function cfdUnderlying(ticker, name = '') {
  const t = String(ticker || '').trim().toUpperCase(), key = s => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const coin = COINS[key(t)] ?? COINS[key(name)];
  if (coin) return { coin: coin[0], symbol: coin[1], name: coin[2], quoteCur: 'USD', leverage: 2 };
  const mk = MARKETS_CFD[t];
  if (mk) return { y: mk[0], symbol: t, name: mk[2], quoteCur: mk[1], leverage: mk[3] };
  if (/^[A-Z]{6}$/.test(t) && FX.has(t.slice(0, 3)) && FX.has(t.slice(3))) {
    return { y: `${t}=X`, symbol: t, name: `${t.slice(0, 3)}/${t.slice(3)}`, quoteCur: t.slice(3), leverage: 30 };
  }
  const a = xtbToYahoo(t.replace(/_\d+$/, ''));
  if (a) {
    const db = byQuote(a.y);
    return { y: a.y, symbol: a.ticker, name: db?.n ?? (name || a.ticker), quoteCur: db?.c ?? null, market: a.market, exchange: db?.x ?? null, leverage: 5 };
  }
  return { y: null, symbol: t, name: name || t, quoteCur: null, leverage: 5 };
}

/**
 * CFD da XTB → posição da app: o volume passa a unidades do ativo (volume × tamanho do contrato, que se deduz
 * do valor nominal), o custo é a margem e o swap é o que a corretora já cobrou (com a comissão).
 * A alavancagem sai do valor nominal ÷ margem.
 */
function cfdReader(rates, account) {
  const fxTo = qc => (rates[account] || 1) / (rates[qc] || 1);
  return ({ id, ticker, name, side, volume, price, date, nominal, margin, costs, last, close }) => {
    if (!(volume > 0) || !(price > 0)) return null;
    const u = cfdUnderlying(ticker, name);
    const ref = last > 0 ? last : price;
    let qc = u.quoteCur ?? (u.market ? guessQuoteCur(u.market, (volume * ref) / nominal, rates, account) : account), div = 1;
    if (qc === 'GBp') { qc = 'GBP'; div = 100; }
    const fx = fxTo(qc), size = nominal > 0 ? nearest(SIZES, nominal / (volume * (ref / div) * fx)) : 1;
    const leverage = margin > 0 && nominal > 0 ? nearest(LEVERAGES, nominal / margin) : u.leverage;
    const cost = margin > 0 ? margin : (volume * size * (price / div) * fx) / leverage;
    return {
      id: String(id), xtb: ticker, side, coin: u.coin ?? null, y: u.y ?? null, symbol: u.symbol, name: u.name,
      exchange: u.exchange ?? null, quoteCur: qc, priceCur: qc, units: round(volume * size), contracts: volume, size,
      price: price / div, date, cost: round(cost, 2), leverage, swap: round(costs || 0, 2),
      ...(last > 0 ? { lastPrice: last / div } : {}), ...(close > 0 ? { closePrice: close / div } : {}),
    };
  };
}

/** Custos de um CFD já cobrados (swap e rollover a pagar, comissão): positivo é custo. */
const cfdCosts = (swap, rollover, commission) => -((Number.isFinite(swap) ? swap : 0) + (Number.isFinite(rollover) ? rollover : 0))
  + Math.abs(Number.isFinite(commission) ? commission : 0);

/** Juros, dividendos e impostos retidos das operações de caixa (os dois formatos). */
function cashOps(rows, out, { type, time, sym, id }) {
  const divs = [], taxes = [];
  for (const r of rows) {
    const t = norm(type(r)), amount = num(r.amount), s = sym(r), date = excelDate(num(time(r)));
    if (!Number.isFinite(amount) || !date) continue;
    if (t.startsWith('free-funds interest') || t.startsWith('free funds interest')) {
      if (t.includes('tax')) out.interest.tax -= amount; else out.interest.gross += amount;
    } else if (t.startsWith('divid')) {
      if (s && amount > 0) divs.push({ id: String(id(r)), sym: s, date, gross: amount, withheld: 0 });
    } else if (s && (t.includes('withholding') || t === 'tax' || t.includes('wht'))) {
      taxes.push({ sym: s, date, amount: -amount });
    } else if (t === 'deposit') out.deposits = (out.deposits || 0) + amount;
  }
  for (const t of taxes) {
    const day = Date.parse(t.date);
    const d = divs
      .filter(x => x.sym === t.sym && Math.abs(Date.parse(x.date) - day) <= 3 * 86_400_000)
      .sort((x, y) => Math.abs(Date.parse(x.date) - day) - Math.abs(Date.parse(y.date) - day))[0];
    if (d) d.withheld = Math.max(0, d.withheld + t.amount);
  }
  for (const d of divs) {
    const a = xtbToYahoo(d.sym);
    if (!a) continue;
    const db = byQuote(a.y);
    out.dividends.push({ ...d, xtb: d.sym, y: a.y, ticker: a.ticker, name: db?.n ?? a.ticker, withheld: Math.min(d.withheld, d.gross) });
  }
}

/**
 * Lê o extrato da XTB: posições abertas, posições fechadas (cada compra com a sua data, custo
 * e valor de venda na moeda da conta) e dividendos. Aceita o formato antigo ("Closed Position History"…),
 * que fica só pelas ações e ETFs, e o de 2026 ("Closed Positions", com "Ticker"), que também traz os CFDs.
 */
export function parseXtb(wb, { rates = { EUR: 1, USD: 1.17, GBP: 0.86 } } = {}) {
  if (isNewXtb(wb)) return parseXtbNew(wb, rates);
  const openRows = findSheet(wb, 'open position'), closedRows = findSheet(wb, 'closed position history');
  const cashRows = findSheet(wb, 'cash operation history');
  const currency = accountCurrency(cashRows ?? closedRows ?? openRows ?? []) ?? 'EUR';
  const period = periodOf(cashRows) ?? periodOf(closedRows);
  const cfd = { count: 0, pl: 0 };
  const out = { broker: 'XTB', currency, period, snapshot: null, open: [], closed: [], dividends: [], cfd, interest: { gross: 0, tax: 0 } };

  const assetOf = assets(rates, currency);

  const op = table(openRows, ['position', 'symbol', 'volume', 'open time', 'open price', 'purchase value']);
  if (op) {
    const name = Object.keys(wb).find(n => norm(n).startsWith('open position')) ?? '';
    const m = /(\d{2})(\d{2})(\d{4})/.exec(name);
    const serial = openRows.slice(0, 15).flat().find(x => Number.isInteger(x) && x > 30000 && x < 80000);
    out.snapshot = m ? `${m[3]}-${m[2]}-${m[1]}` : excelDate(serial) || null;
    for (const r of op.data) {
      const units = num(op.get(r, 'volume')), price = num(op.get(r, 'open price')), cost = num(op.get(r, 'purchase value'));
      if (!(cost > 0) || norm(op.get(r, 'type')) === 'sell') {
        if (units > 0) cfd.count++;
        continue;
      }
      const a = assetOf(op.get(r, 'symbol'), units, price, cost);
      if (!a || !(units > 0)) continue;
      const mkt = num(op.get(r, 'market price'));
      out.open.push({
        id: String(op.get(r, 'position')), xtb: op.get(r, 'symbol'), ...a, units, cost,
        date: excelDate(num(op.get(r, 'open time'))), lastPrice: mkt > 0 ? (a.gbp ? mkt / 100 : mkt) : null,
      });
    }
  }

  const cl = table(closedRows, ['position', 'symbol', 'volume', 'open time', 'close time', 'purchase value', 'sale value']);
  if (cl) {
    for (const r of cl.data) {
      const units = num(cl.get(r, 'volume')), price = num(cl.get(r, 'open price')), cost = num(cl.get(r, 'purchase value'));
      const proceeds = num(cl.get(r, 'sale value'));
      if (!(cost > 0) || !(proceeds >= 0) || norm(cl.get(r, 'type')) === 'sell') {
        if (units > 0) { cfd.count++; cfd.pl += num(cl.get(r, 'gross p/l')) || 0; }
        continue;
      }
      const a = assetOf(cl.get(r, 'symbol'), units, price, cost);
      if (!a || !(units > 0)) continue;
      const closeTs = num(cl.get(r, 'close time')), cp = num(cl.get(r, 'close price'));
      out.closed.push({
        id: String(cl.get(r, 'position')), xtb: cl.get(r, 'symbol'), ...a, units, cost, proceeds,
        date: excelDate(num(cl.get(r, 'open time'))), closeTs: String(closeTs), closeDate: excelDate(closeTs),
        closePrice: cp > 0 ? (a.gbp ? cp / 100 : cp) : null,
      });
    }
  }

  const ca = table(cashRows, ['id', 'type', 'time', 'amount']);
  if (ca) {
    cashOps(ca.data.map(r => ({ r, amount: ca.get(r, 'amount') })), out, {
      type: x => ca.get(x.r, 'type'), time: x => ca.get(x.r, 'time'), sym: x => ca.get(x.r, 'symbol'), id: x => ca.get(x.r, 'id'),
    });
  }

  if (!op && !cl && !ca) throw new Error('Não encontrei as folhas do extrato da XTB');
  return out;
}

/* ---------- formato de 2026 ---------- */

const isNewXtb = wb => [findSheet(wb, 'closed position'), findSheet(wb, 'open position')]
  .some(rows => rows?.slice(0, 15).some(r => r.some(x => norm(x) === 'ticker')));

/** Valor numa linha de cabeçalho do tipo ["Date from (UTC)", 46023]. */
const metaOf = (rows, label) => rows?.slice(0, 12).find(r => norm(r[0]) === label)?.[1];

function parseXtbNew(wb, rates) {
  const openRows = findSheet(wb, 'open position'), closedRows = findSheet(wb, 'closed position');
  const cashRows = findSheet(wb, 'cash operation');
  const currency = openRows?.slice(0, 12).find(r => norm(r[1]) === 'open position value')?.[3] ?? 'EUR';
  const from = excelDate(num(metaOf(closedRows ?? cashRows, 'date from (utc)')));
  const to = excelDate(num(metaOf(closedRows ?? cashRows, 'date to (utc)')));
  const cfd = { count: 0, pl: 0 };
  const out = {
    broker: 'XTB', currency: /^[A-Z]{3}$/.test(currency) ? currency : 'EUR', period: from && to ? { from, to } : null,
    snapshot: excelDate(num(metaOf(openRows, 'data as of report generated'))) || to || null,
    open: [], closed: [], dividends: [], cfd, cfds: { open: [], closed: [] }, interest: { gross: 0, tax: 0 },
  };
  const assetOf = assets(rates, out.currency), cfdOf = cfdReader(rates, out.currency);
  const real = c => c === 'stock' || c === 'etf';
  // CFD: venda, categoria que não é ação/ETF, produto CFD ou margem bem abaixo do valor (alavancado)
  const isCfd = (type, category, product, value, margin) => type === 'sell' || !real(category) || product.includes('cfd')
    || (margin > 0 && Math.abs(value) > margin * 1.5);

  const op = table(openRows, ['instrument/position', 'ticker', 'type', 'volume', 'open price', 'open time (utc)']);
  if (op) {
    let group = { category: '', name: '' };
    for (const r of op.data) {
      const type = norm(op.get(r, 'type'));
      if (!type) { group = { category: norm(op.get(r, 'category')), name: String(op.get(r, 'instrument/position') ?? '') }; continue; } // resumo de cada ativo
      const units = num(op.get(r, 'volume')), price = num(op.get(r, 'open price')), value = num(op.get(r, 'value'));
      const margin = num(op.get(r, 'margin')), mkt = num(op.get(r, 'current price'));
      if (isCfd(type, group.category, norm(op.get(r, 'product')), value, margin)) {
        const c = cfdOf({
          id: op.get(r, 'instrument/position'), ticker: op.get(r, 'ticker'), name: group.name, side: type === 'sell' ? 'sell' : 'buy',
          volume: units, price, date: excelDate(num(op.get(r, 'open time (utc)'))), nominal: Math.abs(value), last: mkt,
          // a margem da corretora é a do preço atual; a da app é a da abertura
          margin: margin > 0 && mkt > 0 ? margin * (price / mkt) : margin,
          costs: cfdCosts(num(op.get(r, 'swap')), num(op.get(r, 'rollover')), num(op.get(r, 'open commission'))),
        });
        if (c) out.cfds.open.push(c); else if (units > 0) cfd.count++;
        continue;
      }
      const gross = num(op.get(r, 'gross profit')), cost = value - (Number.isFinite(gross) ? gross : num(op.get(r, 'net profit')));
      if (!(cost > 0)) { if (units > 0) cfd.count++; continue; }
      const a = assetOf(op.get(r, 'ticker'), units, price, cost);
      if (!a || !(units > 0)) continue;
      out.open.push({
        id: String(op.get(r, 'instrument/position')), xtb: op.get(r, 'ticker'), ...a, units, cost,
        date: excelDate(num(op.get(r, 'open time (utc)'))), lastPrice: mkt > 0 ? (a.gbp ? mkt / 100 : mkt) : null,
      });
    }
  }

  const cl = table(closedRows, ['ticker', 'type', 'volume', 'open time (utc)', 'close time (utc)', 'purchase value', 'sale value', 'position id']);
  if (cl) {
    for (const r of cl.data) {
      const units = num(cl.get(r, 'volume')), price = num(cl.get(r, 'open price')), cost = num(cl.get(r, 'purchase value'));
      const proceeds = num(cl.get(r, 'sale value')), margin = num(cl.get(r, 'margin')), type = norm(cl.get(r, 'type'));
      if (!cl.get(r, 'ticker')) continue; // total
      const closeTs = num(cl.get(r, 'close time (utc)')), cp = num(cl.get(r, 'close price'));
      if (isCfd(type, norm(cl.get(r, 'category')), norm(cl.get(r, 'product')), cost, margin)) {
        const swap = num(cl.get(r, 'swap')), rollover = num(cl.get(r, 'rollover')), commission = num(cl.get(r, 'commission'));
        const gross = num(cl.get(r, 'gross profit')), net = num(cl.get(r, 'profit/loss'));
        const costs = cfdCosts(swap, rollover, commission);
        const pl = Number.isFinite(net) ? net : (Number.isFinite(gross) ? gross : 0) - costs;
        const c = cfdOf({
          id: cl.get(r, 'position id'), ticker: cl.get(r, 'ticker'), name: cl.get(r, 'instrument'), side: type === 'sell' ? 'sell' : 'buy',
          volume: units, price, date: excelDate(num(cl.get(r, 'open time (utc)'))), nominal: Math.abs(cost), margin, costs, close: cp,
        });
        if (!c) { if (units > 0) { cfd.count++; cfd.pl += pl; } continue; }
        out.cfds.closed.push({ ...c, pl: round(pl, 2), proceeds: round(c.cost + pl, 2), closeTs: String(closeTs), closeDate: excelDate(closeTs) });
        continue;
      }
      if (type !== 'buy' || !(cost > 0) || !(proceeds >= 0)) {
        if (units > 0) { cfd.count++; cfd.pl += num(cl.get(r, 'gross profit')) || 0; }
        continue;
      }
      const a = assetOf(cl.get(r, 'ticker'), units, price, cost);
      if (!a || !(units > 0)) continue;
      out.closed.push({
        id: String(cl.get(r, 'position id')), xtb: cl.get(r, 'ticker'), ...a, units, cost, proceeds,
        date: excelDate(num(cl.get(r, 'open time (utc)'))), closeTs: String(closeTs), closeDate: excelDate(closeTs),
        closePrice: cp > 0 ? (a.gbp ? cp / 100 : cp) : null,
      });
    }
  }

  // swap médio por noite (em % do valor nominal), para a app estimar o que se vai acumulando
  for (const c of out.cfds.open) {
    const nights = out.snapshot && c.date ? Math.round((Date.parse(out.snapshot) - Date.parse(c.date)) / 86_400_000) : 0;
    const nominal = c.units * (c.lastPrice ?? c.price) * ((rates[out.currency] || 1) / (rates[c.quoteCur] || 1));
    if (nights >= 1 && c.swap > 0 && nominal > 0) c.swapPct = round((c.swap / nominal / nights) * 100, 5);
  }

  const ca = table(cashRows, ['type', 'ticker', 'time', 'amount', 'id']);
  if (ca) {
    cashOps(ca.data.map(r => ({ r, amount: ca.get(r, 'amount') })), out, {
      type: x => ca.get(x.r, 'type'), time: x => ca.get(x.r, 'time'), sym: x => ca.get(x.r, 'ticker'), id: x => ca.get(x.r, 'id'),
    });
  }
  if (!op && !cl && !ca) throw new Error('Não encontrei as folhas do extrato da XTB');
  return out;
}

