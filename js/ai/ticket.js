import { qty } from '../calc.js';
import { todayISO } from '../format.js';

/*
 * "Senhas" de operações lidas de um print por uma IA (Gemini, Claude, ChatGPT…): uma compra, venda,
 * abertura ou fecho de CFD, com os valores que o print mostra. Chegam como link `…#ia?op=abrir&…`,
 * texto colado ou JSON; a app abre o formulário preenchido e nada se grava sem confirmação.
 */

export const fold = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
export const word = s => fold(s).replace(/[^a-z0-9]/g, '');

const OPS = {
  abrir: 'abrir', abre: 'abrir', abertura: 'abrir', compra: 'abrir', comprar: 'abrir', entrada: 'abrir', buy: 'abrir', open: 'abrir',
  fechar: 'fechar', fecha: 'fechar', fecho: 'fechar', venda: 'fechar', vender: 'fechar', saida: 'fechar', sell: 'fechar', close: 'fechar',
};
const TYPES = {
  acao: 'acao', acoes: 'acao', stock: 'acao', stocks: 'acao', etf: 'acao', etfs: 'acao', share: 'acao', shares: 'acao',
  cripto: 'cripto', crypto: 'cripto', criptomoeda: 'cripto', cryptocurrency: 'cripto', cfd: 'cfd', cfds: 'cfd',
};
const SIDES = { compra: 'buy', buy: 'buy', long: 'buy', comprar: 'buy', venda: 'sell', sell: 'sell', short: 'sell', vender: 'sell' };
export const KIND = { acao: 'stock', cripto: 'crypto', cfd: 'cfd' };

/** Número escrito de qualquer forma: 1536.715, 1.536,715, 1,536.715, "3,38 €". */
export function toNum(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  let t = String(v ?? '').replace(/[\s €$£]|EUR|USD|GBP|CHF/gi, '');
  const neg = /^[-−]/.test(t);
  t = t.replace(/^[-−+]/, '');
  const lc = t.lastIndexOf(','), ld = t.lastIndexOf('.');
  if (lc >= 0 && ld >= 0) t = lc > ld ? t.replace(/\./g, '').replace(',', '.') : t.replace(/,/g, '');
  else if (lc >= 0) t = t.split(',').length > 2 ? t.replace(/,/g, '') : t.replace(',', '.');
  else if (t.split('.').length > 2) t = t.replace(/\./g, '');
  return /^\d*\.?\d+(e-?\d+)?$/i.test(t) ? (neg ? -1 : 1) * Number(t) : NaN;
}

const pos = v => { const n = Math.abs(toNum(v)); return n > 0 ? n : undefined; };

/** Data em AAAA-MM-DD (aceita DD/MM/AAAA); nunca no futuro. */
export function toDate(s, today = todayISO()) {
  const t = String(s ?? '').trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t), y, mo, d;
  if (m) [, y, mo, d] = m;
  else if ((m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(t))) [, d, mo, y] = m;
  else return undefined;
  if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return undefined;
  const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return iso <= today ? iso : undefined;
}

export function toPlatform(s) {
  const k = word(s);
  if (!k) return undefined;
  if (k.includes('xtb') || k.includes('xstation')) return 'XTB';
  if (k.includes('revolut')) return 'Revolut';
  if (k.includes('traderepublic') || k === 'tr') return 'Trade Republic';
  return 'Outra';
}

export const toCur = s => { const c = String(s ?? '').trim().toUpperCase(); return /^[A-Z]{3}$/.test(c) ? c : undefined; };
const toLev = s => { const m = /(?:1\s*[:/]\s*)?(\d+(?:[.,]\d+)?)\s*$/.exec(String(s ?? '').trim()); const n = m ? toNum(m[1]) : NaN; return n >= 1 && n <= 1000 ? n : undefined; };
export const text = (s, max = 80) => {
  const t = [...String(s ?? '')].map(c => (c < ' ' || c === '<' || c === '>' ? ' ' : c)).join('').replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : undefined;
};

/** Normaliza uma operação (chaves em português ou inglês); null se faltar o essencial. */
export function normalize(raw, today = todayISO()) {
  if (!raw || typeof raw !== 'object') return null;
  const o = {};
  for (const [k, v] of Object.entries(raw)) if (v != null && v !== '') o[word(k)] = v;
  const get = (...keys) => keys.map(k => o[k]).find(v => v != null);
  const opRaw = word(get('op', 'operacao', 'action', 'operation'));
  let tipo = TYPES[word(get('tipo', 'type', 'classe', 'kind'))];
  let lado = SIDES[word(get('lado', 'side', 'direcao', 'direction'))];
  const t = {
    op: OPS[opRaw],
    nome: text(get('nome', 'name', 'ativo', 'asset')), simbolo: text(get('simbolo', 'symbol', 'ticker'), 24),
    isin: /^[A-Z]{2}[A-Z0-9]{9}\d$/.test(String(get('isin') ?? '').toUpperCase()) ? String(get('isin')).toUpperCase() : undefined,
    qtd: pos(get('qtd', 'quantidade', 'qty', 'quantity', 'volume', 'unidades')), preco: pos(get('preco', 'price')),
    moeda: toCur(get('moeda', 'currency', 'moedapreco')), total: pos(get('total', 'valor', 'amount')),
    conta: toCur(get('conta', 'moedaconta', 'account', 'accountcurrency')), cambio: pos(get('cambio', 'fx', 'rate')),
    taxas: pos(get('taxas', 'comissao', 'comissoes', 'fees', 'fee', 'commission')),
    data: toDate(get('data', 'date'), today), corretora: toPlatform(get('corretora', 'broker', 'plataforma', 'platform')),
    alav: toLev(get('alav', 'alavancagem', 'leverage')), margem: pos(get('margem', 'margin')),
    swap: pos(get('swap', 'swapnoite')), swappago: pos(get('swappago', 'swappaid')), spread: pos(get('spread')),
    resultado: Number.isFinite(toNum(get('resultado', 'lucro', 'pl', 'profit'))) ? toNum(get('resultado', 'lucro', 'pl', 'profit')) : undefined,
    nota: text(get('nota', 'note', 'aviso'), 200),
  };
  if (!tipo && (lado || t.alav || t.margem || t.swap)) tipo = 'cfd';
  // num CFD, "op=compra/venda" sem lado quer dizer abrir nessa direção
  if (tipo === 'cfd' && !lado && SIDES[opRaw]) { lado = SIDES[opRaw]; t.op = 'abrir'; }
  if (!t.op || !(t.simbolo || t.nome || t.isin)) return null;
  t.tipo = tipo;
  t.lado = tipo === 'cfd' ? lado ?? 'buy' : undefined;
  for (const k of Object.keys(t)) if (t[k] === undefined) delete t[k];
  return t;
}

const fromQuery = q => Object.fromEntries(new URLSearchParams(q));

/** Encontra as operações num texto: links "#ia?…", linhas "op=…&…" ou JSON (objeto, lista ou { operacoes: [] }). */
export function parseTickets(input, today = todayISO()) {
  const src = String(input ?? '').slice(0, 50_000), raws = [];
  const json = src.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  if (/^[[{]/.test(json)) {
    try {
      const j = JSON.parse(json);
      raws.push(...[].concat(Array.isArray(j) ? j : j.operacoes ?? j.operations ?? j));
    } catch { /* não é JSON: procura links */ }
  }
  for (const m of src.matchAll(/(?:#|^|[\s(`])ia\?([^\s)\]`"'<>]+)/gm)) raws.push(fromQuery(m[1]));
  if (!raws.length) for (const line of src.split('\n')) if (/(^|[?&])op=/.test(line.trim())) raws.push(fromQuery(line.trim().replace(/^.*?\?/, '')));
  const seen = new Set(), out = [];
  for (const r of raws) {
    const t = normalize(r, today);
    const key = t && JSON.stringify(t);
    if (t && !seen.has(key)) { seen.add(key); out.push(t); }
  }
  return out;
}

/** Link "#ia?…" de uma operação (o mesmo formato que as IAs devolvem). */
export function ticketLink(t, base) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(t)) if (v != null) q.set(k, k === 'lado' ? (v === 'sell' ? 'venda' : 'compra') : String(v));
  return `${base}#ia?${q.toString().replace(/\+/g, '%20')}`;
}

const base = s => String(s ?? '').toUpperCase().replace(/_\d+$/, '').replace(/\.[A-Z]{1,3}$/, '').replace(/^\^/, '');

/**
 * A posição aberta a que a operação se refere: mesmo tipo (e direção, num CFD), símbolo ou nome;
 * em empate, a da mesma corretora e com a quantidade mais parecida.
 */
export function findOpen(t, positions) {
  const sym = base(t.simbolo), name = fold(t.nome), want = t.tipo ? KIND[t.tipo] : null;
  const hits = [];
  for (const p of positions) {
    if (want ? p.kind !== want : p.kind === 'cfd') continue;
    if (p.kind === 'cfd' && t.lado && (p.side ?? 'buy') !== t.lado) continue;
    let s = 0;
    if (sym && [p.symbol, p.quoteSymbol, p.xtb].filter(Boolean).map(base).includes(sym)) s = 3;
    else if (t.isin && p.isin === t.isin) s = 3;
    else if (name.length >= 3 && p.name) {
      const pn = fold(p.name);
      if (pn === name || (pn.length >= 3 && (pn.includes(name) || name.includes(pn)))) s = 2;
    }
    if (!s) continue;
    if (t.corretora && p.platform === t.corretora) s += 1;
    hits.push({ p, s, dq: t.qtd > 0 ? Math.abs(qty(p) - t.qtd) / t.qtd : 0 });
  }
  hits.sort((a, b) => b.s - a.s || a.dq - b.dq);
  return hits[0]?.p ?? null;
}

const near = (a, b, tol) => a > 0 && b > 0 && Math.abs(a - b) <= Math.max(a, b) * tol;

/**
 * Uma operação igual já registada: mesmo ativo e quantidade, e a data e o preço (ou o total) que o print mostrar.
 * Nos CFDs o volume pode vir em lotes, por isso chega a mesma data e o mesmo preço.
 * Devolve { item, date } ou null.
 */
export function findDuplicate(t, { positions = [], closed = [] } = {}) {
  if (!t.data && !(t.preco > 0) && !(t.total > 0)) return null;
  const same = p => findOpen(t, [p]) === p;
  const exact = (price, cost, shares, cfd) => {
    const byPrice = t.preco > 0 && price > 0 ? near(price, t.preco, 0.01) : null;
    if (cfd) return !!t.data && byPrice === true;
    if (!near(shares, t.qtd, 0.005)) return false;
    if (byPrice !== null) return byPrice;
    return t.total > 0 && cost > 0 ? near(cost, t.total, 0.01) : !!t.data;
  };
  if (t.op === 'fechar') {
    for (const c of closed) {
      if (!same(c) || (t.data && c.closedAt !== t.data)) continue;
      if (exact(c.exitPrice, c.proceeds, qty(c), c.kind === 'cfd')) return { item: c, date: c.closedAt };
    }
    return null;
  }
  for (const p of [...positions, ...closed]) {
    if (!same(p)) continue;
    const l = p.lots.find(x => (!t.data || x.date === t.data) && exact(x.priceQ, x.cost, x.shares, p.kind === 'cfd'));
    if (l) return { item: p, date: l.date };
  }
  return null;
}

/* ---------- o que se ensina à IA ---------- */

export const FIELDS = `- op: abrir (compra / abertura) ou fechar (venda / fecho)
- tipo: acao (ações e ETFs), cripto ou cfd. Só é cfd se o print o mostrar: a palavra CFD, alavancagem (1:5, 1:10…), margem, swap ou volume em lotes. Se disser ação, ações, stock ou ETF, ou não tiver nenhum destes sinais, é acao — na dúvida, acao. O ticker não chega para decidir (na XTB, a ação e o CFD podem ter o mesmo, ex.: AAPL.US), nem "Compra"/"BUY" sozinho.
- nome: nome do ativo · simbolo: o ticker como aparece (ex.: AAPL.US, BITCOIN, US500) · isin: se aparecer
- qtd: quantidade (ações, unidades; num CFD, o volume)
- preco: preço por unidade · moeda: moeda desse preço (USD, EUR…)
- total: valor total pago (compra) ou recebido (venda), já com comissões, na moeda da conta
- conta: moeda da conta (normalmente EUR) · cambio: taxa de câmbio, se aparecer · taxas: comissões
- data: AAAA-MM-DD · corretora: XTB, Revolut, Trade Republic ou a que aparecer
- só CFD: lado (compra ou venda — a direção da posição), alav (alavancagem: 5 para 1:5), margem (na moeda da conta), swap (por noite), spread, swappago (swap total já cobrado, no fecho), resultado (lucro/prejuízo que a corretora mostra, no fecho)
- nota: aviso curto se algo no print for ambíguo`;

export const RULES = `Regras: põe só o que o print mostra — nunca inventes nem estimes. Números com ponto decimal e sem separador de milhares (1536.715). Se faltar o essencial (ativo, quantidade ou preço), diz o que falta. Várias operações no mesmo print: uma para cada.`;

/** Instruções para colar num projeto do Claude, num Gem do Gemini ou num GPT. */
export function aiInstructions(appUrl) {
  return `És o assistente da Aurora Investments, a app onde registo a minha carteira (ações, ETFs, cripto e CFDs na XTB, Revolut e Trade Republic). Responde em português de Portugal, curto e direto.

## 1. Quando te mando um print de uma operação
Devolve UM link por operação (compra, venda, abertura ou fecho de CFD), assim:

${appUrl}#ia?op=abrir&tipo=acao&nome=Empresa%20Exemplo&simbolo=EXMP.US&qtd=10&preco=135.2&moeda=USD&total=1160.4&conta=EUR&data=2026-01-15&corretora=XTB

Mostra cada link como link clicável [Abrir na Aurora](…) e, por baixo, o mesmo link num bloco de código (para eu copiar). Depois, uma linha a resumir o que leste. Mais nada.

Campos:
${FIELDS}

${RULES} No link, espaços como %20 e "&" dentro de um nome como %26.

## 2. Perguntas sobre a carteira
Quando eu colar o resumo da carteira (começa por "# Aurora — resumo da carteira"), responde só com esses números: ganhos, perdas, peso de cada ativo, swap dos CFDs, impostos, cenários ("e se a ação X cair 10%?"). Mostra as contas de forma simples. Se faltar informação, diz o que falta.

Como a Aurora conta:
- O custo inclui as comissões; vendas parciais saem por FIFO (as compras mais antigas primeiro), como no IRS.
- CFD: o custo é a margem; o valor é margem + lucro/prejuízo; o swap é cobrado por noite e reduz o resultado; a alavancagem multiplica ganhos e perdas.
- Impostos: segue as regras do IRS português e lembra que não substituis um contabilista.
- Não és consultor financeiro: analisa riscos, concentração e cenários, mas não prometas retornos nem dês certezas sobre o mercado.`;
}
