import { state } from '../store.js';
import { avgDisp } from '../calc.js';
import { RANGES, fetchChart, fetchCoinChart, viewStart } from '../quotes/chart.js';
import { marketOf, extPhaseAt, dayWord } from '../markets.js';
import { sma, bollinger, rsi, macd } from '../indicators.js';
import { esc, money, price, pct, signed, units } from '../format.js';
import { $, openModal, modalOpen } from './dom.js';

const fmt = opts => new Intl.DateTimeFormat('pt-PT', opts);
const HM = { hour: '2-digit', minute: '2-digit' };
const F = {
  time: fmt(HM),
  wday: fmt({ weekday: 'short', ...HM }),
  dayTime: fmt({ day: 'numeric', month: 'short', ...HM }),
  day: fmt({ day: 'numeric', month: 'short' }),
  date: fmt({ day: 'numeric', month: 'short', year: 'numeric' }),
  month: fmt({ month: 'short', year: 'numeric' }),
};
/** Formato da hora na dica (tip) e no eixo, e o nome do período. */
const LOOK = {
  '1d': { tip: F.time, axis: F.time },
  '5d': { tip: F.wday, axis: F.day, name: '1 semana' },
  '1mo': { tip: F.dayTime, axis: F.day, name: '1 mês' },
  '6mo': { tip: F.date, axis: F.day, name: '6 meses' },
  '1y': { tip: F.date, axis: F.month, name: '1 ano' },
  '5y': { tip: F.date, axis: F.month, name: '5 anos' },
  max: { tip: F.month, axis: F.month, name: 'desde o início' },
};

/** Indicadores que se podem ligar; as cores repetem-se na legenda. */
const IND = [
  { id: 'ma20', label: 'MM20', color: '#F2C14E', n: 20, tip: 'Média móvel de 20 períodos (tendência curta)' },
  { id: 'ma50', label: 'MM50', color: '#6FA8FF', n: 50, tip: 'Média móvel de 50 períodos (tendência média)' },
  { id: 'ma200', label: 'MM200', color: '#C792EA', n: 200, tip: 'Média móvel de 200 períodos (tendência longa)' },
  { id: 'bb', label: 'Bollinger', color: '#8B93A8', tip: 'Bandas de Bollinger (20, 2): a volatilidade à volta da média' },
  { id: 'vol', label: 'Volume', tip: 'Quantidade negociada em cada período' },
  { id: 'rsi', label: 'RSI', color: '#4FD1C5', tip: 'Índice de força relativa (14): acima de 70 sobrecomprado, abaixo de 30 sobrevendido' },
  { id: 'macd', label: 'MACD', color: '#6FA8FF', tip: 'MACD (12, 26, 9): cruzamentos da linha com o sinal indicam mudança de tendência' },
];
const SIG_COLOR = '#F2A65A';

const W = 680, PH = 220, RH = 72, MH = 84, GAP = 10, PAD = 10;
const PREF_KEY = 'aurora_chart';

function loadPrefs() {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
    return { type: p.type === 'candle' ? 'candle' : 'line', on: Array.isArray(p.on) ? p.on.filter(id => IND.some(x => x.id === id)) : [] };
  } catch { return { type: 'line', on: [] }; }
}
const prefs = loadPrefs();
const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch { /* sem armazenamento */ } };
const isOn = id => prefs.on.includes(id);

let lastRange = '1d', view = null, timer = 0;

/** Símbolo no TradingView (bolsa:ticker) a partir do símbolo do Yahoo ou da cripto. */
const TV_EX = {
  '.DE': 'XETR', '.F': 'FWB', '.AS': 'EURONEXT', '.PA': 'EURONEXT', '.BR': 'EURONEXT', '.LS': 'EURONEXT', '.IR': 'EURONEXT',
  '.L': 'LSE', '.MI': 'MIL', '.MC': 'BME', '.SW': 'SIX', '.HE': 'OMXHEX', '.ST': 'OMXSTO', '.CO': 'OMXCOP', '.OL': 'OSL',
  '.VI': 'VIE', '.HK': 'HKEX', '.T': 'TSE', '.TO': 'TSX',
};
export function tvSymbol({ y, coin }) {
  if (coin) return coin.symbol ? `BINANCE:${String(coin.symbol).toUpperCase()}USDT` : null;
  if (!y || /[=^]/.test(y)) return null;
  const m = /^(.+?)(\.[A-Z]{1,3})$/.exec(y);
  if (!m) return y.replace(/-([A-Z])$/, '.$1');
  return TV_EX[m[2]] ? `${TV_EX[m[2]]}:${m[1]}` : m[1];
}
const tvUrl = v => {
  const s = tvSymbol(v);
  return s ? `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(s)}` : null;
};

/** Gráfico de uma posição: ação ou ETF (Yahoo) ou cripto (Binance/CoinGecko). */
export function modalChart(id) {
  const p = state.positions.find(x => x.id === id);
  const coin = (p?.kind === 'crypto' || p?.kind === 'cfd') && p.coingeckoId ? { id: p.coingeckoId, symbol: p.symbol, cur: p.kind === 'cfd' ? p.quoteCur || 'USD' : p.currency } : null;
  if (!p || (!coin && !p.quoteSymbol)) return;
  const ad = avgDisp(p);
  open({ y: coin ? null : p.quoteSymbol, coin, name: p.name, sub: `${p.symbol || p.quoteSymbol} · ${p.platform}`, avg: ad.value > 0 ? ad : null, lots: p.lots ?? [] });
}

/** Gráfico de um ativo da lista "A seguir". */
export function modalWatchChart(id) {
  const w = state.watchlist.find(x => x.id === id);
  const coin = w?.kind === 'crypto' && w.coingeckoId ? { id: w.coingeckoId, symbol: w.symbol, cur: w.cur } : null;
  if (!w || (!coin && !w.quoteSymbol)) return;
  open({ y: coin ? null : w.quoteSymbol, coin, name: w.name, sub: coin ? w.symbol : w.quoteSymbol,
    target: w.target > 0 ? { value: w.target, cur: coin ? w.cur : w.quoteCur } : null });
}

const chips = () => IND.map(x => `<button type="button" class="ch-chip${isOn(x.id) ? ' on' : ''}" data-ind="${x.id}" title="${esc(x.tip)}" aria-pressed="${isOn(x.id)}">
  ${x.color ? `<i style="background:${x.color}"></i>` : ''}${x.label}</button>`).join('');

function open(v) {
  view = { ...v, token: 0, data: null };
  const tv = tvUrl(v);
  openModal(`<div class="mh"><h3>${esc(v.name)}</h3><button type="button" class="x" data-action="modal-close" aria-label="Fechar">✕</button></div>
    <div class="ch-sub">${esc(v.sub)}</div>
    <div class="seg chart-seg ch-seg" id="chSeg">${RANGES.map(r => `<button type="button" data-r="${r.id}" class="${r.id === lastRange ? 'on' : ''}">${r.label}</button>`).join('')}</div>
    <div class="ch-tools">
      <div class="seg chart-seg" id="chType"><button type="button" data-t="line" class="${prefs.type === 'line' ? 'on' : ''}">Linha</button><button type="button" data-t="candle" class="${prefs.type === 'candle' ? 'on' : ''}">Velas</button></div>
      <button type="button" class="btn ghost sm" id="chIndBtn" aria-expanded="false">📊 Indicadores<span id="chIndN">${prefs.on.length ? ` · ${prefs.on.length}` : ''}</span></button>
      ${tv ? `<a class="btn ghost sm" href="${esc(tv)}" target="_blank" rel="noopener noreferrer" title="Análise avançada no TradingView">TradingView ↗</a>` : ''}
    </div>
    <div class="ch-inds" id="chInds" hidden>${chips()}</div>
    <div id="chBody"><div class="ch-load">A carregar o gráfico…</div></div>`, { wide: true });
  $('#chSeg').onclick = e => {
    const b = e.target.closest('button[data-r]');
    if (!b || b.dataset.r === lastRange) return;
    lastRange = b.dataset.r;
    for (const x of $('#chSeg').children) x.classList.toggle('on', x === b);
    load(true);
  };
  $('#chType').onclick = e => {
    const b = e.target.closest('button[data-t]');
    if (!b || b.dataset.t === prefs.type) return;
    prefs.type = b.dataset.t;
    savePrefs();
    for (const x of $('#chType').children) x.classList.toggle('on', x === b);
    redraw();
  };
  $('#chIndBtn').onclick = () => {
    const box = $('#chInds');
    box.hidden = !box.hidden;
    $('#chIndBtn').setAttribute('aria-expanded', String(!box.hidden));
  };
  $('#chInds').onclick = e => {
    const b = e.target.closest('button[data-ind]');
    if (!b) return;
    const id = b.dataset.ind;
    prefs.on = isOn(id) ? prefs.on.filter(x => x !== id) : [...prefs.on, id];
    savePrefs();
    b.classList.toggle('on', isOn(id));
    b.setAttribute('aria-pressed', String(isOn(id)));
    $('#chIndN').textContent = prefs.on.length ? ` · ${prefs.on.length}` : '';
    redraw();
  };
  load(true);
  clearInterval(timer);
  timer = setInterval(() => {
    if (!modalOpen() || !$('#chBody')) { clearInterval(timer); return; }
    if (lastRange === '1d' && document.visibilityState === 'visible') load(false);
  }, 60_000);
}

async function load(showLoading) {
  const my = ++view.token, range = lastRange, v = view;
  if (showLoading) $('#chBody').innerHTML = '<div class="ch-load">A carregar o gráfico…</div>';
  const data = await (v.coin ? fetchCoinChart(v.coin, range) : fetchChart(v.y, range)).catch(() => null);
  const body = $('#chBody');
  if (my !== v.token || v !== view || !body) return;
  if (!data) {
    if (showLoading) body.innerHTML = `<div class="ch-load">Sem dados agora — ${v.coin ? 'a Binance e a CoinGecko não responderam' : 'o Yahoo não respondeu'}. Tenta outra vez daqui a um minuto.</div>`;
    return;
  }
  v.data = data; v.range = range;
  redraw();
}

function redraw() {
  const v = view, body = $('#chBody');
  if (!v?.data || !body) return;
  const c = compute(v, v.data, v.range);
  body.innerHTML = draw(v, c);
  wire(body, v, c);
}

/* ---------- cálculo: janela visível, indicadores e escalas ---------- */

/** Linha de referência (fecho anterior, preço médio, alvo) que só entra se estiver perto dos preços do gráfico. */
const near = (r, lo, hi) => r > 0 && r >= lo - (hi - lo) * 0.35 && r <= hi + (hi - lo) * 0.35;
const finite = a => a.filter(x => x != null && Number.isFinite(x));

/** Tudo o que o desenho precisa, já cortado à janela visível (os indicadores usam o histórico anterior). */
export function compute(v, data, range) {
  const s = viewStart(data, range, { crypto: !!v.coin });
  const all = data.pts.map(p => p[1]);
  const pts = data.pts.slice(s), ohlc = data.ohlc?.slice(s) ?? null, n = pts.length;
  const cut = a => a.slice(s);
  const ind = {};
  for (const x of IND.filter(x => x.n && isOn(x.id))) ind[x.id] = cut(sma(all, x.n));
  if (isOn('bb')) { const b = bollinger(all, 20, 2); ind.bb = { up: cut(b.up), mid: cut(b.mid), lo: cut(b.lo) }; }
  if (isOn('rsi')) ind.rsi = cut(rsi(all, 14));
  if (isOn('macd')) { const m = macd(all); ind.macd = { line: cut(m.line), signal: cut(m.signal), hist: cut(m.hist) }; }
  const candles = prefs.type === 'candle' && !!ohlc;
  const vol = isOn('vol') && !!ohlc && ohlc.some(k => k[5] > 0);

  const closes = pts.map(p => p[1]);
  let lo = Math.min(...(candles ? ohlc.map(k => k[3]) : closes)), hi = Math.max(...(candles ? ohlc.map(k => k[2]) : closes));
  for (const x of IND.filter(x => x.n && ind[x.id])) { const f = finite(ind[x.id]); if (f.length) { lo = Math.min(lo, ...f); hi = Math.max(hi, ...f); } }
  if (ind.bb) { const u = finite(ind.bb.up), l = finite(ind.bb.lo); if (u.length) { hi = Math.max(hi, ...u); lo = Math.min(lo, ...l); } }
  const refs = [];
  if (range === '1d' && data.prev) refs.push({ k: 'prev', v: data.prev, label: 'fecho anterior' });
  if (v.avg && v.avg.cur === data.cur) refs.push({ k: 'avg', v: v.avg.value, label: 'o teu preço médio' });
  if (v.target && (!v.target.cur || v.target.cur === data.cur)) refs.push({ k: 'target', v: v.target.value, label: 'alvo' });
  const shown = refs.filter(r => near(r.v, lo, hi));
  for (const r of shown) { lo = Math.min(lo, r.v); hi = Math.max(hi, r.v); }
  const span = hi - lo || hi * 0.01 || 1;
  lo -= span * 0.04; hi += span * 0.04;

  const bottom = vol ? PH * 0.78 : PH - PAD;
  let y = PH;
  const rsiTop = ind.rsi ? (y += GAP) : null;
  if (ind.rsi) y += RH;
  const macdTop = ind.macd ? (y += GAP) : null;
  if (ind.macd) y += MH;
  const mv = ind.macd ? finite([...ind.macd.line, ...ind.macd.signal, ...ind.macd.hist]) : [];
  const mAbs = Math.max(...mv.map(Math.abs), 1e-9);
  return {
    v, data, range, pts, ohlc, n, ind, candles, vol, refs: shown, lo, hi, H: y,
    min: Math.min(...closes), max: Math.max(...closes),
    base: range === '1d' && data.prev ? data.prev : closes[0],
    X: i => ((i + 0.5) / n) * W,
    Y: val => PAD + (1 - (val - lo) / (hi - lo)) * (bottom - PAD),
    rsiTop, macdTop,
    RY: val => rsiTop + (1 - val / 100) * RH,
    MY: val => macdTop + MH / 2 - (val / mAbs) * (MH / 2 - 4),
  };
}

/* ---------- desenho ---------- */

/** Caminho SVG de uma série com falhas (null): cada troço contínuo é um "M … L …". */
function path(vals, X, Y) {
  let d = '', pen = false;
  vals.forEach((val, i) => {
    if (val == null || !Number.isFinite(val)) { pen = false; return; }
    d += `${pen ? 'L' : 'M'}${X(i).toFixed(1)},${Y(val).toFixed(1)}`;
    pen = true;
  });
  return d;
}

/** Faixas do pré e do pós-mercado (só no 1D das ações dos EUA). */
function extBands(c) {
  const out = [], step = W / c.n;
  let start = -1;
  c.pts.forEach(([t], i) => {
    const ext = extPhaseAt(t) != null;
    if (ext && start < 0) start = i;
    if ((!ext || i === c.n - 1) && start >= 0) {
      const end = ext ? i : i - 1;
      out.push(`<rect x="${(start * step).toFixed(1)}" y="0" width="${Math.max(2, (end - start + 1) * step).toFixed(1)}" height="${PH}" class="ch-ext"/>`);
      start = -1;
    }
  });
  return out.join('');
}

/** Compras da posição que caem dentro do período (no preço registado, se estiver na moeda do gráfico). */
function buyDots(c) {
  const { v, data, pts } = c;
  if (!v.lots?.length || c.range === '1d') return '';
  const t0 = pts[0][0], tN = pts.at(-1)[0];
  return v.lots.flatMap(l => {
    const t = Date.parse(`${l.date}T12:00:00`);
    if (!Number.isFinite(t) || t < t0 - 86_400_000 || t > tN + 86_400_000) return [];
    let i = pts.findIndex(p => p[0] >= t - 43_200_000);
    if (i < 0) i = c.n - 1;
    const own = l.priceQ > 0 && l.priceCur === data.cur && l.priceQ >= c.lo && l.priceQ <= c.hi;
    const at = own ? l.priceQ : pts[i][1];
    const tip = `Compra ${l.date}: ${units(l.shares)}${l.priceQ > 0 ? ` a ${price(l.priceQ, l.priceCur || data.cur)}` : ''}`;
    return [`<i class="ch-buy" style="left:${(c.X(i) / W) * 100}%;top:${(c.Y(at) / c.H) * 100}%" title="${esc(tip)}"></i>`];
  }).join('');
}

function priceSeries(c, col) {
  if (!c.candles) {
    const line = c.pts.map(([, p], i) => `${c.X(i).toFixed(1)},${c.Y(p).toFixed(1)}`).join(' ');
    return `<polygon points="${c.X(0).toFixed(1)},${PH} ${line} ${c.X(c.n - 1).toFixed(1)},${PH}" fill="url(#chg)"/>
      <polyline points="${line}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`;
  }
  const bw = Math.max((W / c.n) * 0.7, 0.6);
  return c.ohlc.map(([, o, h, l, cl], i) => {
    const x = c.X(i), k = cl >= o ? 'var(--up)' : 'var(--down)';
    const top = Math.min(c.Y(o), c.Y(cl)), hgt = Math.max(Math.abs(c.Y(o) - c.Y(cl)), 0.8);
    return `<line x1="${x.toFixed(2)}" x2="${x.toFixed(2)}" y1="${c.Y(h).toFixed(1)}" y2="${c.Y(l).toFixed(1)}" stroke="${k}" stroke-width="1" vector-effect="non-scaling-stroke"/>
      <rect x="${(x - bw / 2).toFixed(2)}" y="${top.toFixed(1)}" width="${bw.toFixed(2)}" height="${hgt.toFixed(1)}" fill="${k}"/>`;
  }).join('');
}

function overlays(c) {
  let out = '';
  if (c.ind.bb) {
    const { up, lo, mid } = c.ind.bb, idx = up.map((u, i) => (u != null ? i : -1)).filter(i => i >= 0);
    if (idx.length > 1) {
      const top = idx.map(i => `${c.X(i).toFixed(1)},${c.Y(up[i]).toFixed(1)}`), bot = idx.slice().reverse().map(i => `${c.X(i).toFixed(1)},${c.Y(lo[i]).toFixed(1)}`);
      out += `<polygon points="${[...top, ...bot].join(' ')}" class="ch-bb"/>
        <path d="${path(up, c.X, c.Y)}" class="ch-ind" stroke="#8B93A8" vector-effect="non-scaling-stroke"/>
        <path d="${path(lo, c.X, c.Y)}" class="ch-ind" stroke="#8B93A8" vector-effect="non-scaling-stroke"/>
        <path d="${path(mid, c.X, c.Y)}" class="ch-ind dash" stroke="#8B93A8" vector-effect="non-scaling-stroke"/>`;
    }
  }
  for (const x of IND.filter(x => x.n && c.ind[x.id])) {
    out += `<path d="${path(c.ind[x.id], c.X, c.Y)}" class="ch-ind" stroke="${x.color}" vector-effect="non-scaling-stroke"/>`;
  }
  return out;
}

function volumeBars(c) {
  if (!c.vol) return '';
  const max = Math.max(...c.ohlc.map(k => k[5]), 1), h = PH * 0.2, bw = Math.max((W / c.n) * 0.7, 0.6);
  return c.ohlc.map(([, o, , , cl, vv], i) => {
    const bh = (vv / max) * h;
    return bh > 0 ? `<rect x="${(c.X(i) - bw / 2).toFixed(2)}" y="${(PH - bh).toFixed(1)}" width="${bw.toFixed(2)}" height="${bh.toFixed(1)}" class="ch-vol ${cl >= o ? 'up' : 'down'}"/>` : '';
  }).join('');
}

function rsiPane(c) {
  if (!c.ind.rsi) return '';
  const t = c.rsiTop, l = (val, cls) => `<line x1="0" x2="${W}" y1="${c.RY(val).toFixed(1)}" y2="${c.RY(val).toFixed(1)}" class="${cls}" vector-effect="non-scaling-stroke"/>`;
  return `<rect x="0" y="${t}" width="${W}" height="${RH}" class="ch-pane"/>
    <rect x="0" y="${c.RY(70).toFixed(1)}" width="${W}" height="${(c.RY(30) - c.RY(70)).toFixed(1)}" class="ch-rsi-band"/>
    ${l(70, 'ch-guide')}${l(30, 'ch-guide')}
    <path d="${path(c.ind.rsi, c.X, c.RY)}" class="ch-ind" stroke="#4FD1C5" vector-effect="non-scaling-stroke"/>`;
}

function macdPane(c) {
  if (!c.ind.macd) return '';
  const t = c.macdTop, { line, signal, hist } = c.ind.macd, z = c.MY(0), bw = Math.max((W / c.n) * 0.6, 0.6);
  const bars = hist.map((h, i) => {
    if (h == null) return '';
    const y = c.MY(h);
    return `<rect x="${(c.X(i) - bw / 2).toFixed(2)}" y="${Math.min(y, z).toFixed(1)}" width="${bw.toFixed(2)}" height="${Math.max(Math.abs(y - z), 0.5).toFixed(1)}" class="ch-hist ${h >= 0 ? 'up' : 'down'}"/>`;
  }).join('');
  return `<rect x="0" y="${t}" width="${W}" height="${MH}" class="ch-pane"/>
    <line x1="0" x2="${W}" y1="${z.toFixed(1)}" y2="${z.toFixed(1)}" class="ch-guide" vector-effect="non-scaling-stroke"/>
    ${bars}
    <path d="${path(line, c.X, c.MY)}" class="ch-ind" stroke="#6FA8FF" vector-effect="non-scaling-stroke"/>
    <path d="${path(signal, c.X, c.MY)}" class="ch-ind" stroke="${SIG_COLOR}" vector-effect="non-scaling-stroke"/>`;
}

const lastOf = a => { for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) return a[i]; return null; };
const num = (v, d = 2) => (v == null ? '—' : v.toFixed(d).replace('.', ','));

/** Leitura simples dos indicadores ligados, no último ponto. */
export function signals(c) {
  const out = [], last = c.pts.at(-1)[1];
  const r = c.ind.rsi && lastOf(c.ind.rsi);
  if (r != null) out.push(r >= 70 ? `RSI ${num(r, 0)} — sobrecomprado` : r <= 30 ? `RSI ${num(r, 0)} — sobrevendido` : `RSI ${num(r, 0)} — neutro`);
  for (const x of IND.filter(x => x.n && c.ind[x.id])) {
    const m = lastOf(c.ind[x.id]);
    if (m != null) out.push(`${last >= m ? 'acima' : 'abaixo'} da ${x.label}`);
  }
  if (c.ind.macd) {
    const l = lastOf(c.ind.macd.line), s = lastOf(c.ind.macd.signal);
    if (l != null && s != null) out.push(`MACD ${l >= s ? 'acima' : 'abaixo'} do sinal`);
  }
  if (c.ind.bb) {
    const u = lastOf(c.ind.bb.up), l = lastOf(c.ind.bb.lo);
    if (u != null && last >= u) out.push('a tocar a banda de cima');
    else if (l != null && last <= l) out.push('a tocar a banda de baixo');
  }
  return out;
}

function draw(v, c) {
  const { data, range, pts } = c, last = pts.at(-1)[1];
  const up = last >= c.base, col = up ? 'var(--up)' : 'var(--down)';
  const look = LOOK[range];
  const mid = pts[Math.floor((c.n - 1) / 2)][0];
  const refs = c.refs.map(r => `<line x1="0" x2="${W}" y1="${c.Y(r.v).toFixed(1)}" y2="${c.Y(r.v).toFixed(1)}" class="ch-line ${r.k}" vector-effect="non-scaling-stroke"/>`).join('');
  const refLabels = c.refs.map(r => `<span class="ch-ref ${r.k}" style="top:${(c.Y(r.v) / c.H) * 100}%">${esc(r.label)} ${price(r.v, data.cur)}</span>`).join('');
  const ext = range === '1d' && marketOf(v.y) === 'us' ? extBands(c) : '';
  const paneLabels = [
    c.ind.rsi && `<span class="ch-pl" style="top:${(c.rsiTop / c.H) * 100}%">RSI 14</span>`,
    c.ind.macd && `<span class="ch-pl" style="top:${(c.macdTop / c.H) * 100}%">MACD 12·26·9</span>`,
  ].filter(Boolean).join('');
  const sig = signals(c);
  const stats = [
    `Mín <b>${price(c.min, data.cur)}</b>`, `Máx <b>${price(c.max, data.cur)}</b>`,
    v.avg && v.avg.cur === data.cur && `Preço médio <b>${price(v.avg.value, data.cur)}</b> <span class="${last >= v.avg.value ? 'up' : 'down'}">${pct((last / v.avg.value - 1) * 100)}</span>`,
    v.target && `Alvo <b>${price(v.target.value, v.target.cur || data.cur)}</b>`,
  ].filter(Boolean);
  const notes = [
    ext && 'Zonas sombreadas: pré e pós-mercado.',
    prefs.type === 'candle' && !c.ohlc && 'Esta fonte só dá o preço de fecho: velas e volume não estão disponíveis.',
    isOn('vol') && c.ohlc && !c.vol && 'Sem volume nesta fonte.',
    v.coin && `Fonte: ${data.src === 'binance' ? 'Binance' : 'CoinGecko'}${data.approx ? ' — preços em dólares convertidos ao câmbio de hoje (aproximado)' : ''}${data.capped ? ' — só há o último ano para esta moeda' : ''}.`,
    v.lots?.length && range !== '1d' && 'Os pontos dourados são as tuas compras.',
    prefs.on.length && 'Indicadores calculados com o histórico anterior ao período, como nas plataformas.',
  ].filter(Boolean);
  return `<div class="ch-top">
      <div class="ch-px mono" id="chPx">${price(last, data.cur)}</div>
      <div class="ch-chg ${up ? 'up' : 'down'}" id="chChg"></div>
    </div>
    <div class="ch-ohlc mono" id="chOhlc"${c.candles ? '' : ' hidden'}></div>
    <div class="ch-legend" id="chLeg"></div>
    <div class="ch-wrap" id="chWrap">
      <svg viewBox="0 0 ${W} ${c.H}" preserveAspectRatio="none" class="ch-svg" style="height:${c.H}px" role="img" aria-label="Gráfico de ${esc(v.name)}">
        <defs><linearGradient id="chg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${up ? 'rgba(84,194,149,.28)' : 'rgba(227,123,97,.28)'}"/><stop offset="1" stop-color="rgba(0,0,0,0)"/></linearGradient></defs>
        ${ext}${refs}${volumeBars(c)}${overlays(c)}${priceSeries(c, col)}${rsiPane(c)}${macdPane(c)}
      </svg>
      ${refLabels}${paneLabels}${buyDots(c)}
      <i class="ch-x" id="chX" hidden></i><i class="ch-dot" id="chDot" hidden style="--c:${col}"></i>
    </div>
    <div class="chart-axis"><span>${esc(look.axis.format(pts[0][0]))}</span><span>${esc(look.axis.format(mid))}</span><span>${esc(look.axis.format(pts.at(-1)[0]))}</span></div>
    <div class="ch-stats">${stats.map(s => `<span>${s}</span>`).join('')}</div>
    ${sig.length ? `<div class="ch-sig">📍 ${sig.map(s => esc(s)).join(' · ')}</div>` : ''}
    ${notes.map(n => `<div class="ch-note">${n}</div>`).join('')}`;
}

/** Arrastar o dedo (ou o rato) pelo gráfico mostra o preço, a hora e os indicadores de cada ponto. */
function wire(body, v, c) {
  const { data, range, pts } = c, look = LOOK[range];
  const wrap = $('#chWrap', body), x = $('#chX', body), dot = $('#chDot', body);
  const legend = i => {
    const items = [];
    for (const k of IND.filter(k => k.n && c.ind[k.id])) items.push([k.color, k.label, price(c.ind[k.id][i] ?? NaN, data.cur)]);
    if (c.ind.bb) items.push(['#8B93A8', 'Bollinger', `${price(c.ind.bb.lo[i] ?? NaN, data.cur)} – ${price(c.ind.bb.up[i] ?? NaN, data.cur)}`]);
    if (c.ind.rsi) items.push(['#4FD1C5', 'RSI', num(c.ind.rsi[i], 1)]);
    if (c.ind.macd) items.push(['#6FA8FF', 'MACD', `${num(c.ind.macd.line[i], 3)} / ${num(c.ind.macd.signal[i], 3)}`]);
    if (c.vol) items.push(['', 'Vol.', c.ohlc[i][5].toLocaleString('pt-PT', { notation: 'compact', maximumFractionDigits: 1 })]);
    $('#chLeg', body).innerHTML = items.map(([col, l, val]) => `<span>${col ? `<i style="background:${col}"></i>` : ''}${l} <b>${esc(val)}</b></span>`).join('');
  };
  const show = i => {
    const [t, p] = pts[i], d = p - c.base, isLast = i === c.n - 1;
    $('#chPx', body).textContent = price(p, data.cur);
    const chg = $('#chChg', body);
    chg.className = `ch-chg ${d >= 0 ? 'up' : 'down'}`;
    const when = isLast ? (range !== '1d' ? (data.capped ? '1 ano' : look.name) : v.coin ? '24 h' : dayWord(t)) : look.tip.format(t);
    chg.innerHTML = `${signed(d, money(d, data.cur))} · ${pct(c.base > 0 ? (d / c.base) * 100 : 0)} <span>${esc(when)}</span>`;
    if (c.candles) {
      const [, o, h, l, cl] = c.ohlc[i];
      $('#chOhlc', body).textContent = `A ${price(o, data.cur)} · Máx ${price(h, data.cur)} · Mín ${price(l, data.cur)} · F ${price(cl, data.cur)}`;
    }
    legend(i);
  };
  const move = e => {
    const r = wrap.getBoundingClientRect();
    const i = Math.max(0, Math.min(c.n - 1, Math.floor(((e.clientX - r.left) / r.width) * c.n)));
    const left = `${(c.X(i) / W) * 100}%`;
    x.hidden = dot.hidden = false;
    x.style.left = dot.style.left = left;
    dot.style.top = `${(c.Y(pts[i][1]) / c.H) * 100}%`;
    show(i);
  };
  const reset = () => { x.hidden = dot.hidden = true; show(c.n - 1); };
  wrap.onpointerdown = wrap.onpointermove = move;
  wrap.onpointerleave = wrap.onpointercancel = reset;
  wrap.onpointerup = e => { if (e.pointerType !== 'mouse') reset(); };
  reset();
}
