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

const header = title => `<div class="mh"><h3>${title}</h3><button type="button" class="x" data-action="modal-close" aria-label="Fechar">✕</button></div>`;
const platformOptions = sel => [...PLATFORMS, 'Outra'].map(p => `<option${p === sel ? ' selected' : ''}>${esc(p)}</option>`).join('');
const LEVERAGE = [1, 2, 5, 10, 20, 30];
const pctTxt = v => `${v.toLocaleString('pt-PT', { maximumFractionDigits: v < 0.1 ? 4 : 2 })}%`;
const ACCOUNT = 'EUR';

/** Novo CFD: ativo (cripto ou ação/índice), direção, volume, preço de abertura, alavancagem, margem e swap diário. */
export function modalCfd() {
  const d = { under: 'crypto', coin: null, stock: null, side: 'buy', qc: 'USD', marginTouched: false, token: 0, swapUnit: 'eur' };
  openModal(`${header('Novo CFD')}
    <p class="mlead">Contrato por diferença: ganhas ou perdes a variação do preço × o volume. A corretora empresta parte do valor (alavancagem) e cobra um swap por cada noite aberta. Não és dono do ativo. <small>Na XTB podes importar o extrato em vez de preencher.</small></p>
    <div class="field"><label>Ativo</label><div class="mseg" id="cUnder"><button type="button" data-u="crypto" class="on">Cripto</button><button type="button" data-u="stock">Ação / índice</button></div></div>
    <div id="cAsset"></div>
    <div class="field"><label>Direção</label><div class="mseg" id="cSide"><button type="button" data-s="buy" class="on">▲ Compra</button><button type="button" data-s="sell">▼ Venda</button></div></div>
    <div class="row2">
      <div class="field"><label for="cVol">Volume <span class="sublbl">unidades</span></label><input class="inp mono" id="cVol" inputmode="decimal" autocomplete="off" placeholder="ex: 0,5"></div>
      <div class="field"><label for="cPrice">Preço de abertura <span class="sublbl" id="cCur">${sym(d.qc)}</span></label><input class="inp mono" id="cPrice" inputmode="decimal" autocomplete="off"></div>
    </div>
    <div class="row2">
      <div class="field"><label for="cLev">Alavancagem</label><select class="inp" id="cLev">${LEVERAGE.map(l => `<option value="${l}"${l === 2 ? ' selected' : ''}>1:${l}</option>`).join('')}</select></div>
      <div class="field"><label for="cMargin">Margem <span class="sublbl">${sym(ACCOUNT)} · a da corretora</span></label><input class="inp mono" id="cMargin" inputmode="decimal" autocomplete="off"></div>
    </div>
    <div class="field"><label for="cSwap">Swap por noite <span class="sublbl">opcional · o que a corretora cobra</span></label>
      <div class="inunit"><input class="inp mono" id="cSwap" inputmode="decimal" autocomplete="off" placeholder="ex: 3,40">
        <div class="mseg" id="cSwapU"><button type="button" data-w="eur" class="on">${sym(ACCOUNT)}</button><button type="button" data-w="pct">%</button></div></div></div>
    <div class="row2">
      <div class="field"><label for="cPlat">Plataforma</label><select class="inp" id="cPlat">${platformOptions('XTB')}</select></div>
      <div class="field"><label for="cDate">Data de abertura</label><input class="inp" id="cDate" type="date" max="${todayISO()}" value="${todayISO()}"></div>
    </div>
    <div class="preview" id="cPrev" hidden></div>
    <button type="button" class="btn pri wide" id="cSave">Adicionar CFD</button>`);

  const read = () => ({ vol: num($('#cVol').value), px: num($('#cPrice').value), lev: +$('#cLev').value || 1, margin: num($('#cMargin').value), swap: num($('#cSwap').value) });
  // o swap guarda-se em % do valor do contrato por noite (acompanha o preço); em € converte-se pela exposição na abertura
  const swapPct = v => {
    if (!(v.swap > 0)) return 0;
    if (d.swapUnit === 'pct') return v.swap;
    const exposure = conv(v.vol * v.px, d.qc, ACCOUNT);
    return exposure > 0 ? (v.swap / exposure) * 100 : 0;
  };
  const autoMargin = () => {
    const v = read();
    if (d.marginTouched || !(v.vol > 0) || !(v.px > 0)) return;
    $('#cMargin').value = inputNum(Math.round(conv((v.vol * v.px) / v.lev, d.qc, ACCOUNT) * 100) / 100);
  };
  const preview = () => {
    const v = read(), pv = $('#cPrev');
    if (!(v.vol > 0) || !(v.px > 0)) { pv.hidden = true; return; }
    const exposure = conv(v.vol * v.px, d.qc, ACCOUNT), onePct = exposure / 100, pct = swapPct(v);
    pv.hidden = false;
    pv.innerHTML = `<div class="pr"><span>Exposição</span><b>${money(exposure, ACCOUNT)}</b></div>
      <div class="pr"><span>Cada 1% de variação</span><b>${signed(onePct, money(onePct, ACCOUNT))}</b></div>
      ${pct > 0 ? `<div class="pr"><span>Swap por noite</span><b class="down">−${money(exposure * pct / 100, ACCOUNT)} <small class="muted">(${pctTxt(pct)} do contrato)</small></b></div>` : ''}
      ${pct > 0.5 ? `<div class="pr warn">⚠ ${pctTxt(pct)} por noite é demasiado (seriam ${money(exposure * pct / 100 * 30, ACCOUNT)} num mês). ${d.swapUnit === 'pct' ? `Se ${esc($('#cSwap').value)} é o valor em ${sym(ACCOUNT)}, escolhe ${sym(ACCOUNT)}.` : 'Confirma o valor na corretora.'}</div>` : ''}`;
  };
  const changed = () => { autoMargin(); preview(); };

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
      <div class="results" id="cResults"></div></div>`;
    const done = () => { renderAsset(); changed(); };
    if (d.under === 'crypto') {
      coinSearch($('#cSearch'), $('#cResults'), coin => {
        d.coin = coin; d.qc = 'USD';
        const q = state.cache.prices[coin.id];
        if (q?.usd > 0 && !num($('#cPrice').value)) $('#cPrice').value = inputNum(q.usd);
        $('#cCur').textContent = sym(d.qc);
        done();
      });
    } else {
      stockSearch($('#cSearch'), $('#cResults'), async stock => {
        d.stock = stock; d.qc = stock.c || 'USD';
        $('#cCur').textContent = sym(d.qc);
        done();
        const my = ++d.token, q = await quoteFor(stock.y).catch(() => null);
        if (my !== d.token || !q) return;
        d.qc = q.cur; $('#cCur').textContent = sym(d.qc);
        if (!num($('#cPrice').value)) $('#cPrice').value = inputNum(q.price);
        changed();
      });
    }
  }

  segmented($('#cUnder'), 'u', u => { d.under = u; d.coin = d.stock = null; renderAsset(); });
  segmented($('#cSide'), 's', s => { d.side = s; });
  segmented($('#cSwapU'), 'w', w => { d.swapUnit = w; preview(); });
  for (const id of ['cVol', 'cPrice', 'cSwap']) $(`#${id}`).oninput = changed;
  $('#cLev').onchange = changed;
  $('#cMargin').oninput = () => { d.marginTouched = $('#cMargin').value.trim() !== ''; preview(); };
  renderAsset();

  $('#cSave').onclick = () => {
    const v = read(), date = $('#cDate').value || todayISO();
    if (!d.coin && !d.stock) return toast('Escolhe o ativo', true);
    if (!(v.vol > 0)) return toast('Mete o volume', true);
    if (!(v.px > 0)) return toast('Mete o preço de abertura', true);
    if (!(v.margin > 0)) return toast('Mete a margem', true);
    if (swapPct(v) > 0.5 && !d.swapOk) { d.swapOk = true; return toast('Swap muito alto — confirma o valor (toca outra vez para guardar assim)', true); }
    const asset = d.coin
      ? { name: d.coin.name, symbol: d.coin.symbol.toUpperCase(), coingeckoId: d.coin.id, ...(d.coin.thumb ? { thumb: d.coin.thumb } : {}) }
      : { name: d.stock.n, symbol: d.stock.t, quoteSymbol: d.stock.y };
    const p = {
      id: uid(), kind: 'cfd', platform: $('#cPlat').value, currency: ACCOUNT, ...asset, quoteCur: d.qc,
      side: d.side, leverage: v.lev, ...(swapPct(v) > 0 ? { swapPct: Math.round(swapPct(v) * 1e5) / 1e5 } : {}),
      lots: [{ shares: v.vol, cost: v.margin, priceQ: v.px, priceCur: d.qc, date }], openedAt: date,
    };
    state.positions.push(p);
    commit();
    closeModal();
    toast(`CFD de ${p.name} adicionado`);
    refresh({ crypto: !!d.coin, stocks: !!d.stock, force: true });
  };
}

/** Fecha um CFD: preço de fecho e swap pago; o resultado vai para o Histórico (a margem volta à conta). */
export function modalCfdClose(id) {
  const p = state.positions.find(x => x.id === id);
  if (!p || p.kind !== 'cfd') return;
  const m = metrics(p), c = m.cfd, qc = m.nativeCur, cur = p.currency, u = qty(p), margin = pCost(p);
  const side = c.side === 'sell' ? -1 : 1, open = cfdOpen(p);
  openModal(`${header(`Fechar CFD · ${esc(p.name)}`)}
    <p class="mlead">${c.side === 'buy' ? 'Compra' : 'Venda'} de ${units(u)} ${esc(p.symbol || '')} aberta a <b>${price(open, qc)}</b>, com ${money(margin, cur)} de margem.</p>
    <div class="row2">
      <div class="field"><label for="xPrice">Preço de fecho <span class="sublbl">${sym(qc)}</span></label><input class="inp mono" id="xPrice" inputmode="decimal" autocomplete="off" value="${inputNum(m.nativePrice)}" data-autofocus></div>
      <div class="field"><label for="xSwap">Swap pago <span class="sublbl">${sym(cur)} · vê na corretora</span></label><input class="inp mono" id="xSwap" inputmode="decimal" autocomplete="off" value="${inputNum(Math.round(c.swap * 100) / 100)}"></div>
    </div>
    <div class="field"><label for="xDate">Data de fecho</label><input class="inp" id="xDate" type="date" max="${todayISO()}" value="${todayISO()}"></div>
    <div class="preview" id="xPrev"></div>
    <button type="button" class="btn pri wide" id="xDo">Fechar posição</button>`);
  const result = () => {
    const px = num($('#xPrice').value), swap = Math.max(num($('#xSwap').value) || 0, 0);
    return { px, swap, pl: px > 0 ? conv(side * (px - open) * u, qc, cur) - swap : NaN };
  };
  const show = () => {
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
    state.closed.push({
      ...rest, id: uid(), parentId: p.id, lots: p.lots.map(l => ({ ...l })),
      exitPrice: r.px, exitCur: qc, proceeds: margin + r.pl, swapPaid: r.swap, closedAt: $('#xDate').value || todayISO(),
    });
    state.positions = state.positions.filter(x => x.id !== p.id);
    dropAlertsFor(p.id);
    commit();
    closeModal();
    toast(`CFD fechado · ${signed(r.pl, money(r.pl, cur))}`);
  };
}
