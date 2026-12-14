import { state, hasData, hydrate, commit } from '../store.js';
import { syncEnabled } from '../sync/engine.js';
import { CURRENCIES } from '../config.js';
import { findOpen, findDuplicate, KIND } from '../ai/ticket.js';
import { cfdUnderlying, xtbToYahoo, coinBySymbol } from '../import/xtb.js';
import { STOCKS, byQuote, searchLocal } from '../stocks.js';
import { searchCoins } from '../quotes/crypto.js';
import { searchYahoo } from '../quotes/stocks.js';
import { refresh } from '../quotes/index.js';
import { conv } from '../fx.js';
import { metrics, qty, quoteCurOf } from '../calc.js';
import { esc, money, price, units, signed } from '../format.js';
import { $, toast, toastAction, openModal, modalEl, onNextClose } from './dom.js';
import { modalAdd, modalReinforce, modalClose } from './modal-position.js';
import { modalCfd } from './modal-cfd.js';
import { knownCoins } from './modal-import.js';

/*
 * Operações lidas pela IA (print, link "#ia?…" ou chat): abre o formulário certo preenchido, avisa se parecer
 * repetida, junta várias numa lista para rever e deixa desfazer o que se gravou. Nada se grava sem confirmação.
 */

const upper = s => String(s ?? '').trim().toUpperCase();
const dmy = d => (d ? d.split('-').reverse().join('/') : '');

/* ---------- ativos ---------- */

async function findCoin(t) {
  const sym = upper(t.simbolo).replace(/[^A-Z0-9]/g, '');
  const known = knownCoins()[sym];
  if (known) return { id: known.id, name: known.name, symbol: sym, thumb: known.thumb || '' };
  const u = cfdUnderlying(t.simbolo ?? '', t.nome ?? '');
  const fixed = coinBySymbol(sym) ?? (u.coin ? { coin: u.coin, symbol: u.symbol, name: u.name } : null);
  const want = fixed?.symbol || sym;
  const res = await searchCoins(want || t.nome).catch(() => []);
  const hit = res.find(c => c.id === fixed?.coin)
    ?? res.filter(c => upper(c.symbol) === want).sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity))[0];
  if (hit) return { id: hit.id, name: hit.name, symbol: upper(hit.symbol), thumb: hit.thumb };
  return fixed ? { id: fixed.coin, name: fixed.name, symbol: fixed.symbol, thumb: '' } : null;
}

async function findStock(t) {
  if (t.isin) {
    const r = searchLocal(t.isin, 3);
    if (r.length) return { ...(r.find(s => s.c === t.moeda) ?? r[0]) };
  }
  const raw = upper(t.simbolo).replace(/_\d+$/, '');
  const x = xtbToYahoo(raw);
  if (x && byQuote(x.y)) return { ...byQuote(x.y) };
  const sym = x?.ticker ?? raw.replace(/\.[A-Z]{1,3}$/, '');
  const cands = sym ? STOCKS.filter(s => s.t === sym || s.y === raw) : [];
  const tr = t.corretora === 'Trade Republic';
  const best = cands.find(s => s.y === raw)
    ?? cands.find(s => s.c === (tr ? 'EUR' : t.moeda))
    ?? (cands.length === 1 ? cands[0] : null);
  if (best) return { ...best };
  if (x) return { n: t.nome || x.ticker, t: x.ticker, x: x.market, y: x.y, c: t.moeda ?? null };
  const res = await searchYahoo(sym || t.nome).catch(() => []);
  const hit = res.find(s => upper(s.t) === sym && (!t.moeda || !s.c || s.c === t.moeda));
  return hit ? { ...hit } : null;
}

function guessKind(t) {
  const sym = upper(t.simbolo);
  return knownCoins()[sym] || coinBySymbol(sym) || cfdUnderlying(t.simbolo ?? '', t.nome ?? '').coin ? 'cripto' : 'acao';
}

/* ---------- abrir uma operação no formulário certo ---------- */

// um link aberto noutro browser cai numa Aurora vazia e sem sincronização: o que se gravar lá não chega aos outros dispositivos
const LONELY = '⚠ Esta Aurora está vazia neste browser e sem sincronização. Se os teus dados estão noutro browser ou na app instalada, abre o link lá.';

function banner(t, lines, step) {
  const dup = findDuplicate(t, state);
  const all = [
    !hasData() && !syncEnabled() && LONELY,
    dup && `⚠ <b>Parece repetida:</b> já tens uma operação igual de ${esc(dup.item.name)} a ${dmy(dup.date)}. Se for mesmo outra, grava na mesma.`,
    ...lines, t.nota && `Nota da IA: ${esc(t.nota)}`,
  ].filter(Boolean);
  modalEl().querySelector('.mh')?.insertAdjacentHTML('afterend',
    `<div class="aifill"><b>🤖 Lido do print${step}</b> — confirma os valores antes de guardar.${all.map(l => `<div>${l}</div>`).join('')}</div>`);
}

/** Valores de uma compra para o formulário: com o total pago fica exato. */
function buyFill(t, kind, moneyCur) {
  const total = t.total > 0 && (!t.conta || t.conta === moneyCur) ? t.total : undefined;
  if (kind === 'stock') return { shares: t.qtd, priceQ: t.preco, priceCur: t.moeda, cost: total, rate: total ? undefined : t.cambio };
  if (t.qtd > 0 && total) return { shares: t.qtd, cost: total };
  if (t.preco > 0 && total && (!t.moeda || t.moeda === moneyCur)) return { entry: t.preco, amount: total };
  if (t.qtd > 0 && t.preco > 0) {
    const fees = t.taxas > 0 && (!t.conta || t.conta === moneyCur) ? t.taxas : 0;
    return { shares: t.qtd, cost: conv(t.qtd * t.preco, t.moeda || moneyCur, moneyCur) + fees };
  }
  return { entry: t.preco, amount: total };
}

const SIZES = [0.001, 0.01, 0.1, 1, 2, 5, 10, 20, 25, 50, 100, 1000, 10_000, 100_000];
const nearest = x => SIZES.reduce((b, v) => (Math.abs(Math.log(v / x)) < Math.abs(Math.log(b / x)) ? v : b));

async function openCfd(t, step) {
  const u = cfdUnderlying(t.simbolo ?? '', t.nome ?? '');
  let coin = null, stock = null;
  if (u.coin || knownCoins()[upper(t.simbolo)] || coinBySymbol(t.simbolo)) coin = await findCoin(u.coin ? { ...t, simbolo: u.symbol, nome: u.name } : t);
  else if (u.y) stock = { n: u.name, t: u.symbol, y: u.y, c: u.quoteCur };
  else {
    const s = await findStock(t);
    if (s) stock = { n: s.n, t: s.t, y: s.y, c: s.c };
  }
  const qc = t.moeda ?? (coin ? 'USD' : stock?.c) ?? 'USD', lines = [];
  let vol = t.qtd;
  // na XTB o volume vem em lotes: com a margem e a alavancagem do print dá para saber quantas unidades vale cada lote
  if (vol > 0 && t.preco > 0 && t.margem > 0 && t.alav > 0) {
    const ratio = conv(t.margem * t.alav, t.conta || 'EUR', qc) / (vol * t.preco), size = nearest(ratio);
    if (size !== 1 && Math.abs(Math.log(ratio / size)) < 0.25) {
      vol = Math.round(vol * size * 1e8) / 1e8;
      lines.push(`Volume: ${units(t.qtd)} lotes × ${units(size)} = <b>${units(vol)} unidades</b> (pela margem e alavancagem do print).`);
    }
  } else if (u.y && /[\^=]/.test(u.y)) {
    lines.push('⚠ Num índice ou matéria-prima, 1 lote pode valer várias unidades — confirma o volume com o valor do contrato.');
  }
  modalCfd(null, {
    coin, stock, side: t.lado, vol, px: t.preco, qc, lev: t.alav ?? u.leverage, margin: t.margem, swap: t.swap, spread: t.spread,
    platform: t.corretora === 'Outra' ? undefined : t.corretora, date: t.data,
  });
  if (!coin && !stock) {
    lines.push('Escolhe o ativo na lista — não o encontrei sozinho.');
    const s = $('#cSearch');
    if (s) { s.value = t.simbolo || t.nome || ''; s.dispatchEvent(new Event('input')); }
  }
  banner(t, lines, step);
  return true;
}

function openClose(t, step) {
  const p = findOpen(t, state.positions);
  if (!p) {
    toast(`Não encontrei ${t.nome || t.simbolo} em aberto${t.corretora && t.corretora !== 'Outra' ? ` na ${t.corretora}` : ''} — regista primeiro a compra.`, true);
    return false;
  }
  const lines = [], m = metrics(p), held = qty(p);
  if (t.corretora && t.corretora !== 'Outra' && p.platform !== t.corretora) lines.push(`⚠ O print é da ${esc(t.corretora)}, mas esta posição está na ${esc(p.platform)}.`);
  const px = t.preco > 0 ? (t.moeda && t.moeda !== m.nativeCur ? conv(t.preco, t.moeda, m.nativeCur) : t.preco) : 0;
  if (p.kind === 'cfd') {
    if (t.qtd > 0 && Math.abs(t.qtd - held) > held * 0.001) lines.push(`⚠ O print fala em ${units(t.qtd)} e o CFD tem ${units(held)} — aqui fecha-se o CFD todo.`);
    if (Number.isFinite(t.resultado)) lines.push(`Resultado na corretora: <b>${signed(t.resultado, money(t.resultado, t.conta || p.currency))}</b> — compara com o de baixo.`);
    modalClose(p.id, { price: px, swap: t.swappago, date: t.data });
  } else {
    if (t.qtd > held * 1.000001) lines.push(`⚠ O print vende ${units(t.qtd)}, mas só tens ${units(held)} registadas.`);
    const received = t.total > 0 && (!t.conta || t.conta === p.currency) ? t.total : undefined;
    const sold = t.qtd > 0 ? Math.min(t.qtd, held) : held;
    // na moeda da conta o recebido entra pelo preço: com as comissões descontadas, o resultado bate com a corretora
    const exact = received && m.nativeCur === p.currency;
    if (exact) lines.push(`Recebido segundo a corretora: <b>${money(received, p.currency)}</b> — o preço de venda fica ${money(received / sold, p.currency)} para bater certo.`);
    modalClose(p.id, { qty: t.qtd, price: exact ? received / sold : px, date: t.data, received, rate: t.cambio });
  }
  banner(t, lines, step);
  return true;
}

async function openTicket(t0, step) {
  const t = { ...t0, tipo: t0.tipo ?? guessKind(t0) };
  if (t.op === 'fechar') return openClose(t, step);
  if (t.tipo === 'cfd') return openCfd(t, step);
  const kind = KIND[t.tipo], platform = t.corretora === 'Outra' ? undefined : t.corretora;
  const same = platform ? findOpen(t, state.positions.filter(p => p.platform === platform)) : null;
  if (same) {
    modalReinforce(same.id, { ...buyFill(t, kind, same.currency), priceCur: kind === 'stock' ? t.moeda ?? quoteCurOf(same) : undefined, date: t.data });
    banner(t, [`Já tens ${esc(same.name)} na ${esc(same.platform)}: entra como <b>reforço</b> e o preço médio é recalculado.`], step);
    return true;
  }
  const opts = kind === 'crypto' ? ['EUR', 'USD'] : CURRENCIES;
  const account = opts.includes(t.conta) ? t.conta : 'EUR';
  const asset = kind === 'crypto' ? await findCoin(t) : await findStock(t);
  modalAdd({
    kind, coin: kind === 'crypto' ? asset : null, stock: kind === 'stock' ? asset : null,
    search: asset ? null : t.simbolo || t.nome, account, platform, date: t.data, fill: buyFill(t, kind, account),
  });
  banner(t, asset ? [] : ['Escolhe o ativo na lista — não o encontrei sozinho.'], step);
  return true;
}

/* ---------- gravar, desfazer e rever várias ---------- */

// o que uma operação muda; os preços e o histórico atualizam-se sozinhos e não contam
const sig = () => JSON.stringify([state.positions, state.closed, state.cash, state.dividends]);
export const snapshot = () => JSON.stringify({ ...state, cache: undefined });

function restore(snap) {
  hydrate(JSON.parse(snap), { keepCache: true });
  commit();
  refresh({ force: true });
}

/** Abre uma operação e diz no fim se foi gravada (`done(saved, snap)`); se nem abriu, `done(false)`. */
async function runOne(t, step, done) {
  const before = sig(), snap = snapshot();
  let opened = false;
  try {
    opened = await openTicket(t, step);
  } catch (e) {
    toast(e?.message || 'Não consegui abrir esta operação', true);
  }
  if (!opened) { done(false); return; }
  onNextClose(() => setTimeout(() => done(sig() !== before, snap), 0));
}

let review = null, last = null;

const undoable = snap => toastAction('Desfazer', () => { restore(snap); last = null; toast('Desfeito — ficou como estava antes'); });

/** Lembra o estado antes de uma gravação feita a partir da IA, para "Desfazer" e «desfaz» no chat. */
export function remember(snap) {
  last = snap;
  undoable(snap);
}

/** Desfaz a última operação gravada a partir da IA; devolve false se não houver nenhuma. */
export function undoLast() {
  if (!last) return false;
  restore(last);
  last = null;
  if (review) for (const x of review.items) if (x.st === 'saved') x.st = 'todo';
  return true;
}

/** Uma operação abre logo no formulário; várias aparecem numa lista para rever uma a uma ou todas por ordem. */
export function openTickets(list) {
  if (!list.length) return;
  if (list.length === 1) {
    review = null;
    runOne(list[0], '', (saved, snap) => { if (saved) { last = snap; undoable(snap); } });
    return;
  }
  review = { items: list.map(t => ({ t: { ...t, tipo: t.tipo ?? guessKind(t) }, st: 'todo' })), snap: snapshot() };
  showReview();
}

export function opLabel(t) {
  if (t.tipo === 'cfd') return t.op === 'fechar' ? '📉 Fecho de CFD' : `📈 CFD ${t.lado === 'sell' ? 'de venda' : 'de compra'}`;
  return t.op === 'fechar' ? '🔴 Venda' : '🟢 Compra';
}

export function describe(t) {
  const cur = t.moeda || t.conta || 'EUR';
  return [
    t.qtd > 0 && `${units(t.qtd)}${t.tipo === 'cfd' ? '' : ' un.'}${t.preco > 0 ? ` × ${price(t.preco, cur)}` : ''}`,
    !(t.qtd > 0) && t.preco > 0 && `a ${price(t.preco, cur)}`,
    t.total > 0 && `total ${money(t.total, t.conta || cur)}`,
    Number.isFinite(t.resultado) && `resultado ${signed(t.resultado, money(t.resultado, t.conta || 'EUR'))}`,
    t.data && dmy(t.data),
    t.corretora,
  ].filter(Boolean).join(' · ');
}

function showReview() {
  if (!review) return;
  const { items } = review, n = items.length, saved = items.filter(x => x.st === 'saved').length;
  const rows = items.map((x, i) => {
    const t = x.t, dup = x.st === 'todo' && findDuplicate(t, state);
    const missing = x.st === 'todo' && t.op === 'fechar' && !findOpen(t, state.positions);
    const warn = dup ? `⚠ Parece repetida: já tens uma igual a ${dmy(dup.date)}`
      : missing ? `⚠ Não está em aberto${t.corretora ? ` na ${esc(t.corretora)}` : ''} — grava primeiro a compra` : '';
    return `<div class="ai-op${x.st === 'saved' ? ' done' : ''}">
      <div class="ai-op-tx"><b>${opLabel(t)} · ${esc(t.nome || t.simbolo || 'ativo')}</b><small>${esc(describe(t))}</small>${warn ? `<small class="ai-op-warn">${warn}</small>` : ''}</div>
      ${x.st === 'saved' ? '<span class="ai-op-ok">✓ Gravada</span>' : `<button type="button" class="btn ghost sm" data-op="${i}">Rever</button>`}</div>`;
  }).join('');
  const left = n - saved;
  openModal(`<div class="mh"><h3>🤖 ${n} operações lidas</h3><button type="button" class="x" data-action="modal-close" aria-label="Fechar">✕</button></div>
    <p class="mlead">Cada uma abre no formulário preenchido para confirmares. <b>Nada se grava sem confirmares.</b></p>
    <div class="ai-ops">${rows}</div>
    ${left ? `<button type="button" class="btn pri wide" id="aiAll" style="margin-top:14px">Rever ${left === n ? 'todas' : `as ${left} que faltam`} por ordem</button>` : '<div class="aifill">✓ Tudo gravado.</div>'}
    ${saved ? `<button type="button" class="btn ghost wide" id="aiUndoAll" style="margin-top:10px">↩ Desfazer ${saved === 1 ? 'a que gravei' : `as ${saved} que gravei`} aqui</button>` : ''}`);

  const one = (i, then) => {
    const x = items[i];
    runOne(x.t, ` · ${i + 1} de ${n}`, (ok, snap) => { if (ok) { x.st = 'saved'; last = snap; } setTimeout(then, 300); });
  };
  for (const b of modalEl().querySelectorAll('[data-op]')) b.onclick = () => one(+b.dataset.op, showReview);
  const all = $('#aiAll');
  if (all) {
    all.onclick = () => {
      const tried = new Set();
      const go = () => {
        const i = items.findIndex((x, k) => x.st === 'todo' && !tried.has(k));
        if (i < 0 || !review) { showReview(); return; }
        tried.add(i);
        one(i, go);
      };
      go();
    };
  }
  const undo = $('#aiUndoAll');
  if (undo) {
    undo.onclick = () => {
      restore(review.snap);
      last = null;
      for (const x of items) x.st = 'todo';
      toast('Desfeito — ficou como estava antes');
      showReview();
    };
  }
}
