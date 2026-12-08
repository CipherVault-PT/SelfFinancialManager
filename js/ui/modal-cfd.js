import { PLATFORMS } from '../config.js';
import { state, commit, uid } from '../store.js';
import { conv } from '../fx.js';
import { metrics, cfdOpen, qty, pCost } from '../calc.js';
import { dropAlertsFor } from '../alerts.js';
import { refresh } from '../quotes/index.js';
import { quoteFor } from '../quotes/stocks.js';
import { esc, money, price, signed, units, sym, num, inputNum, todayISO } from '../format.js';
import { $, toast, openModal, closeModal, segmented } from './dom.js';
import { coinSearch, stockSearch } from './asset-search.js';
import { cashPicker } from './cash-pick.js';
import { debitBuy, creditSale } from '../cash.js';

const header = title => `<div class="mh"><h3>${title}</h3><button type="button" class="x" data-action="modal-close" aria-label="Fechar">✕</button></div>`;
const platformOptions = sel => [...PLATFORMS, 'Outra'].map(p => `<option${p === sel ? ' selected' : ''}>${esc(p)}</option>`).join('');
const LEVERAGE = [1, 2, 5, 10, 20, 30];
const pctTxt = v => `${v.toLocaleString('pt-PT', { maximumFractionDigits: v < 0.1 ? 4 : 2 })}%`;
const ACCOUNT = 'EUR';

/**
 * Novo CFD (ou editar um): ativo (cripto ou ação/índice), direção, volume, preço de abertura, alavancagem, margem,
 * swap por noite e spread. A margem pode sair do saldo da corretora registado em Fundo / Cash.
 */
export function modalCfd(editId = null, fill = null) {
  const p0 = editId ? state.positions.find(x => x.id === editId && x.kind === 'cfd') : null;
  if (editId && !p0) return;
  const f = p0 || !fill || fill.nodeType ? null : fill; // valores de um print lido pela IA
  // um CFD importado (com vários lotes ou ligado ao extrato) só muda nos campos que o extrato não traz
  const lotsLocked = !!p0 && (p0.lots.length !== 1 || !!p0.lots[0].src);
  const d = {
    under: f ? (f.stock ? 'stock' : 'crypto') : p0 && !p0.coingeckoId && p0.quoteSymbol ? 'stock' : 'crypto',
    coin: f ? f.coin ?? null : p0?.coingeckoId ? { id: p0.coingeckoId, name: p0.name, symbol: p0.symbol || '', thumb: p0.thumb } : null,
    stock: f ? f.stock ?? null : p0 && !p0.coingeckoId && p0.quoteSymbol ? { n: p0.name, t: p0.symbol, y: p0.quoteSymbol, c: p0.quoteCur } : null,
    side: f?.side ?? p0?.side ?? 'buy', qc: f?.qc ?? p0?.quoteCur ?? 'USD', marginTouched: !!p0 || f?.margin > 0, token: 0, swapUnit: 'eur',
  };
  const lev0 = f?.lev ?? p0?.leverage ?? 2, open0 = p0 ? cfdOpen(p0) : f?.px ?? 0, vol0 = p0 ? qty(p0) : f?.vol ?? 0;
  const swap0 = p0?.swapPct > 0 ? Math.round(conv(vol0 * open0, d.qc, ACCOUNT) * p0.swapPct) / 100 : f?.swap > 0 ? f.swap : 0;
  const levs = LEVERAGE.includes(lev0) ? LEVERAGE : [...LEVERAGE, lev0].sort((a, b) => a - b);
  const dis = lotsLocked ? ' disabled' : '';
  openModal(`${header(p0 ? `Editar CFD · ${esc(p0.name)}` : 'Novo CFD')}
    ${p0 ? (lotsLocked ? '<p class="mlead">O volume, o preço e a margem vêm do extrato; aqui acertas o resto.</p>' : '')
    : '<p class="mlead">Contrato por diferença: ganhas ou perdes a variação do preço × o volume. A corretora empresta parte do valor (alavancagem) e cobra um swap por cada noite aberta. Não és dono do ativo. <small>Na XTB podes importar o extrato em vez de preencher.</small></p>'}
    <div class="field"><label>Ativo</label><div class="mseg" id="cUnder"><button type="button" data-u="crypto"${d.under === 'crypto' ? ' class="on"' : ''}>Cripto</button><button type="button" data-u="stock"${d.under === 'stock' ? ' class="on"' : ''}>Ação / índice</button></div></div>
    <div id="cAsset"></div>
    <div class="field"><label>Direção</label><div class="mseg" id="cSide"><button type="button" data-s="buy"${d.side === 'buy' ? ' class="on"' : ''}>▲ Compra</button><button type="button" data-s="sell"${d.side === 'sell' ? ' class="on"' : ''}>▼ Venda</button></div></div>
    <div class="row2">
      <div class="field"><label for="cVol">Volume <span class="sublbl">unidades</span></label><input class="inp mono" id="cVol" inputmode="decimal" autocomplete="off" placeholder="ex: 0,5"${vol0 > 0 ? ` value="${inputNum(vol0)}"` : ''}${dis}></div>
      <div class="field"><label for="cPrice">Preço de abertura <span class="sublbl" id="cCur">${sym(d.qc)}</span></label><input class="inp mono" id="cPrice" inputmode="decimal" autocomplete="off"${open0 > 0 ? ` value="${inputNum(open0)}"` : ''}${dis}></div>
    </div>
    <div class="row2">
      <div class="field"><label for="cLev">Alavancagem</label><select class="inp" id="cLev">${levs.map(l => `<option value="${l}"${l === lev0 ? ' selected' : ''}>1:${l}</option>`).join('')}</select></div>
      <div class="field"><label for="cMargin">Margem <span class="sublbl">${sym(ACCOUNT)} · a da corretora</span></label><input class="inp mono" id="cMargin" inputmode="decimal" autocomplete="off"${p0 ? ` value="${inputNum(pCost(p0))}"` : f?.margin > 0 ? ` value="${inputNum(f.margin)}"` : ''}${dis}></div>
    </div>
    <div class="field"><label for="cSwap">Swap por noite <span class="sublbl">opcional · o que a corretora cobra</span></label>
      <div class="inunit"><input class="inp mono" id="cSwap" inputmode="decimal" autocomplete="off" placeholder="ex: 3,40"${swap0 > 0 ? ` value="${inputNum(swap0)}"` : ''}>
        <div class="mseg" id="cSwapU"><button type="button" data-w="eur" class="on">${sym(ACCOUNT)}</button><button type="button" data-w="pct">%</button></div></div></div>
    <div class="field"><label for="cSpread">Spread <span class="sublbl"><span id="cSpCur">${sym(d.qc)}</span> · opcional · preço de Compra − Venda</span></label>
      <input class="inp mono" id="cSpread" inputmode="decimal" autocomplete="off" placeholder="ex: 5,18"${(p0 ?? f)?.spread > 0 ? ` value="${inputNum((p0 ?? f).spread)}"` : ''}>
      <div class="curhint">Com ele, a app avalia o CFD pelo preço a que a corretora o fecha (o de Venda numa compra), como a XTB.</div></div>
    <div class="row2">
      <div class="field"><label for="cPlat">Plataforma</label><select class="inp" id="cPlat"${p0 ? ' disabled' : ''}>${platformOptions(p0?.platform ?? f?.platform ?? 'XTB')}</select></div>
      <div class="field"><label for="cDate">Data de abertura</label><input class="inp" id="cDate" type="date" max="${todayISO()}" value="${esc(p0?.lots[0]?.date ?? f?.date ?? todayISO())}"${dis}></div>
    </div>
    ${p0 ? '' : '<div id="cCash"></div>'}
    <div class="preview" id="cPrev" hidden></div>
    <button type="button" class="btn pri wide" id="cSave">${p0 ? 'Guardar' : 'Adicionar CFD'}</button>`);

  const read = () => ({
    vol: num($('#cVol').value), px: num($('#cPrice').value), lev: +$('#cLev').value || 1, margin: num($('#cMargin').value),
    swap: num($('#cSwap').value), spread: num($('#cSpread').value),
  });
  // o swap guarda-se em % do valor do contrato por noite (acompanha o preço); em € converte-se pela exposição na abertura
  const swapPct = v => {
    if (!(v.swap > 0)) return 0;
    if (d.swapUnit === 'pct') return v.swap;
    const exposure = conv(v.vol * v.px, d.qc, ACCOUNT);
    return exposure > 0 ? (v.swap / exposure) * 100 : 0;
  };
  const pick = p0 ? null : cashPicker($('#cCash'), {
    mode: 'buy', label: 'De onde sai a margem', platform: () => $('#cPlat').value, currency: () => ACCOUNT, amount: () => read().margin,
    empty: 'Para a margem sair do saldo da corretora, regista esse saldo em Posições → Fundo / Cash.',
  });
  const autoMargin = () => {
    const v = read();
    if (d.marginTouched || !(v.vol > 0) || !(v.px > 0)) return;
    $('#cMargin').value = inputNum(Math.round(conv((v.vol * v.px) / v.lev, d.qc, ACCOUNT) * 100) / 100);
  };
  const preview = () => {
    pick?.update();
    const v = read(), pv = $('#cPrev');
    if (!(v.vol > 0) || !(v.px > 0)) { pv.hidden = true; return; }
    const exposure = conv(v.vol * v.px, d.qc, ACCOUNT), onePct = exposure / 100, pct = swapPct(v);
    const spreadCost = v.spread > 0 ? conv(v.vol * v.spread, d.qc, ACCOUNT) : 0;
    pv.hidden = false;
    pv.innerHTML = `<div class="pr"><span>Exposição</span><b>${money(exposure, ACCOUNT)}</b></div>
      <div class="pr"><span>Cada 1% de variação</span><b>${signed(onePct, money(onePct, ACCOUNT))}</b></div>
      ${spreadCost > 0 ? `<div class="pr"><span>Spread (custo de entrar e sair)</span><b class="down">−${money(spreadCost, ACCOUNT)}</b></div>` : ''}
      ${pct > 0 ? `<div class="pr"><span>Swap por noite</span><b class="down">−${money(exposure * pct / 100, ACCOUNT)} <small class="muted">(${pctTxt(pct)} do contrato)</small></b></div>` : ''}
      ${pct > 0.5 ? `<div class="pr warn">⚠ ${pctTxt(pct)} por noite é demasiado (seriam ${money(exposure * pct / 100 * 30, ACCOUNT)} num mês). ${d.swapUnit === 'pct' ? `Se ${esc($('#cSwap').value)} é o valor em ${sym(ACCOUNT)}, escolhe ${sym(ACCOUNT)}.` : 'Confirma o valor na corretora.'}</div>` : ''}
      ${v.spread > 0 && v.px > 0 && v.spread / v.px > 0.05 ? `<div class="pr warn">⚠ Spread de ${pctTxt((v.spread / v.px) * 100)} do preço é demasiado — é a diferença entre os preços de Compra e de Venda, em ${sym(d.qc)}.</div>` : ''}`;
  };
  const changed = () => { autoMargin(); preview(); };
  const setCur = qc => { d.qc = qc; $('#cCur').textContent = $('#cSpCur').textContent = sym(qc); };

  function renderAsset() {
    const a = $('#cAsset');
    const picked = d.coin || d.stock;
    if (picked) {
      const name = d.coin ? d.coin.name : d.stock.n, sub = d.coin ? d.coin.symbol.toUpperCase() : d.stock.y;
      a.innerHTML = `<div class="field"><div class="picked"><div class="tkn" style="width:30px;height:30px;font-size:11px">${esc(sub.slice(0, 3))}</div>
        <div style="min-width:0"><div class="rn">${esc(name)}</div><div class="rs" style="color:var(--brass-2)">${esc(sub)}</div></div>
        <button type="button" class="x" id="cClear" style="margin-left:auto" aria-label="Escolher outro">✕</button></div></div>`;
      $('#cClear').onclick = () => { d.coin = d.stock = null; renderAsset(); };
      return;
    }
    a.innerHTML = `<div class="field"><label for="cSearch">Procurar ${d.under === 'crypto' ? 'criptomoeda' : 'ação ou índice'}</label>
      <input class="inp" id="cSearch" placeholder="${d.under === 'crypto' ? 'Ethereum, Bitcoin…' : 'Nvidia, S&P 500…'}" autocomplete="off" data-autofocus>
      <div class="results" id="cResults"></div>${p0 ? `<div class="curhint">Sem escolher, fica como está (${esc(p0.name)}).</div>` : ''}</div>`;
    const done = () => { renderAsset(); changed(); };
    if (d.under === 'crypto') {
      coinSearch($('#cSearch'), $('#cResults'), coin => {
        d.coin = coin; setCur('USD');
        const q = state.cache.prices[coin.id];
        if (q?.usd > 0 && !num($('#cPrice').value)) $('#cPrice').value = inputNum(q.usd);
        done();
      });
    } else {
      stockSearch($('#cSearch'), $('#cResults'), async stock => {
        d.stock = stock; setCur(stock.c || 'USD');
        done();
        const my = ++d.token, q = await quoteFor(stock.y).catch(() => null);
        if (my !== d.token || !q) return;
        setCur(q.cur);
        if (!num($('#cPrice').value)) $('#cPrice').value = inputNum(q.price);
        changed();
      });
    }
  }

  segmented($('#cUnder'), 'u', u => { d.under = u; d.coin = d.stock = null; renderAsset(); });
  segmented($('#cSide'), 's', s => { d.side = s; });
  segmented($('#cSwapU'), 'w', w => { d.swapUnit = w; preview(); });
  for (const id of ['cVol', 'cPrice', 'cSwap', 'cSpread']) $(`#${id}`).oninput = changed;
  $('#cLev').onchange = changed;
  $('#cPlat').onchange = () => pick?.render();
  $('#cMargin').oninput = () => { d.marginTouched = $('#cMargin').value.trim() !== ''; preview(); };
  renderAsset();
  autoMargin();
  preview();

  $('#cSave').onclick = () => {
    const v = read(), date = $('#cDate').value || todayISO();
    if (!d.coin && !d.stock && !p0) return toast('Escolhe o ativo', true);
    if (!(v.vol > 0)) return toast('Mete o volume', true);
    if (!(v.px > 0)) return toast('Mete o preço de abertura', true);
    if (!(v.margin > 0)) return toast('Mete a margem', true);
    if (swapPct(v) > 0.5 && !d.swapOk) { d.swapOk = true; return toast('Swap muito alto — confirma o valor (toca outra vez para guardar assim)', true); }
    const asset = d.coin
      ? { name: d.coin.name, symbol: d.coin.symbol.toUpperCase(), coingeckoId: d.coin.id, ...(d.coin.thumb ? { thumb: d.coin.thumb } : {}) }
      : d.stock ? { name: d.stock.n, symbol: d.stock.t, quoteSymbol: d.stock.y } : null;
    const pct = swapPct(v);
    const fields = { quoteCur: d.qc, side: d.side, leverage: v.lev };

    if (p0) {
      if (asset) { for (const k of ['coingeckoId', 'quoteSymbol', 'thumb']) delete p0[k]; Object.assign(p0, asset); }
      Object.assign(p0, fields);
      if (pct > 0) p0.swapPct = Math.round(pct * 1e5) / 1e5; else delete p0.swapPct;
      if (v.spread > 0) p0.spread = v.spread; else delete p0.spread;
      if (!lotsLocked) {
        p0.lots = [{ ...p0.lots[0], shares: v.vol, cost: v.margin, priceQ: v.px, priceCur: d.qc, date }];
        p0.openedAt = date;
      }
      commit();
      closeModal();
      toast('CFD atualizado');
      refresh({ crypto: !!p0.coingeckoId, stocks: !!p0.quoteSymbol, force: true });
      return;
    }

    const p = {
      id: uid(), kind: 'cfd', platform: $('#cPlat').value, currency: ACCOUNT, ...asset, ...fields,
      ...(pct > 0 ? { swapPct: Math.round(pct * 1e5) / 1e5 } : {}), ...(v.spread > 0 ? { spread: v.spread } : {}),
      lots: [{ shares: v.vol, cost: v.margin, priceQ: v.px, priceCur: d.qc, date }], openedAt: date,
    };
    state.positions.push(p);
    const used = debitBuy(pick.value(), { amount: v.margin, currency: ACCOUNT, platform: p.platform, date, posId: p.id });
    commit();
    closeModal();
    toast(`CFD de ${p.name} adicionado${used > 0 ? ` · ${money(used, ACCOUNT)} de margem saíram do saldo` : ''}`);
    refresh({ crypto: !!d.coin, stocks: !!d.stock, force: true });
  };
}

/** Fecha um CFD: preço de fecho e swap pago; o resultado vai para o Histórico (a margem volta à conta). */
export function modalCfdClose(id, fill = null) {
  const p = state.positions.find(x => x.id === id);
  if (!p || p.kind !== 'cfd') return;
  const f = fill?.nodeType ? null : fill;
  const m = metrics(p), c = m.cfd, qc = m.nativeCur, cur = p.currency, u = qty(p), margin = pCost(p);
  const side = c.side === 'sell' ? -1 : 1, open = cfdOpen(p);
  openModal(`${header(`Fechar CFD · ${esc(p.name)}`)}
    <p class="mlead">${c.side === 'buy' ? 'Compra' : 'Venda'} de ${units(u)} ${esc(p.symbol || '')} aberta a <b>${price(open, qc)}</b>, com ${money(margin, cur)} de margem.</p>
    <div class="row2">
      <div class="field"><label for="xPrice">Preço de fecho <span class="sublbl">${sym(qc)}</span></label><input class="inp mono" id="xPrice" inputmode="decimal" autocomplete="off" value="${inputNum(f?.price > 0 ? f.price : m.nativePrice)}" data-autofocus></div>
      <div class="field"><label for="xSwap">Swap pago <span class="sublbl">${sym(cur)} · vê na corretora</span></label><input class="inp mono" id="xSwap" inputmode="decimal" autocomplete="off" value="${inputNum(f?.swap > 0 ? f.swap : Math.round(c.swap * 100) / 100)}"></div>
    </div>
    <div class="field"><label for="xDate">Data de fecho</label><input class="inp" id="xDate" type="date" max="${todayISO()}" value="${esc(f?.date ?? todayISO())}"></div>
    <div id="xCash"></div>
    <div class="preview" id="xPrev"></div>
    <button type="button" class="btn pri wide" id="xDo">Fechar posição</button>`);
  const result = () => {
    const px = num($('#xPrice').value), swap = Math.max(num($('#xSwap').value) || 0, 0);
    return { px, swap, pl: px > 0 ? conv(side * (px - open) * u, qc, cur) - swap : NaN };
  };
  const pick = cashPicker($('#xCash'), {
    mode: 'sale', label: 'Para onde vai o dinheiro (margem + resultado)', platform: () => p.platform, currency: () => cur,
    amount: () => Math.max(0, margin + (Number.isFinite(result().pl) ? result().pl : 0)),
  });
  const show = () => {
    pick.update();
    const r = result();
    $('#xPrev').innerHTML = Number.isFinite(r.pl)
      ? `<div class="pr"><span>Resultado</span><b class="${r.pl >= 0 ? 'up' : 'down'}">${signed(r.pl, money(r.pl, cur))}</b></div>
        <div class="pr"><span>Volta à conta</span><b>${money(margin + r.pl, cur)}</b></div>`
      : '';
  };
  $('#xPrice').oninput = $('#xSwap').oninput = show;
  show();
  $('#xDo').onclick = () => {
    const r = result();
    if (!(r.px > 0)) return toast('Mete o preço de fecho', true);
    const rest = { ...p };
    delete rest.manualPrice;
    const rec = {
      ...rest, id: uid(), parentId: p.id, lots: p.lots.map(l => ({ ...l })),
      exitPrice: r.px, exitCur: qc, proceeds: margin + r.pl, swapPaid: r.swap, closedAt: $('#xDate').value || todayISO(),
    };
    state.closed.push(rec);
    state.positions = state.positions.filter(x => x.id !== p.id);
    dropAlertsFor(p.id);
    const back = Math.max(0, margin + r.pl);
    const dest = creditSale(pick.value(), { amount: back, currency: cur, platform: p.platform, date: rec.closedAt, saleId: rec.id });
    commit();
    closeModal();
    toast(`CFD fechado · ${signed(r.pl, money(r.pl, cur))}${dest ? ` · ${money(back, cur)} → ${dest.label}` : ''}`);
  };
}
