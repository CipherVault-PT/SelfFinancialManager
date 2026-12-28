import { state, save, commit } from '../store.js';
import { metrics, avgDisp, feeFor } from '../calc.js';
import { conv, disp } from '../fx.js';
import { addAlert, alertsFor } from '../alerts.js';
import { watchQuote, updateWatch } from '../watchlist.js';
import { fetchChart, fetchCoinChart } from '../quotes/chart.js';
import { SPLIT, MAX_STOCK, MAX_ETF, RISKS, sizingPrefs, setSizingPrefs, isEtf, cashSources, exposure, supports, reinforceLevels, trend, sizePlan } from '../sizing.js';
import { esc, money, price, pct, sym, num, inputNum, units } from '../format.js';
import { $, $$, toast, openModal, closeModal, segmented, onNextClose } from './dom.js';
import { modalReinforce } from './modal-position.js';
import { watchBuy } from './watch-ui.js';

const header = title => `<div class="mh"><h3>${title}</h3><button type="button" class="x" data-action="modal-close" aria-label="Fechar">✕</button></div>`;
const fmt = v => String(+(+v).toFixed(1)).replace('.', ',');
const STEP_NAME = { now: 'Agora', r1: 'Reforço 1', r2: 'Reforço 2' };
const roundPrice = v => (v >= 1 ? Math.round(v * 100) / 100 : +v.toPrecision(4));

/** Calculadora a partir de uma posição aberta (reforçar). */
export function modalSizing(id) {
  const p = state.positions.find(x => x.id === id);
  if (!p || p.kind === 'cfd') return;
  const m = metrics(p), ad = avgDisp(p), j = p.journal;
  open({
    id: p.id, kind: p.kind, name: p.name, symbol: p.symbol, quoteSymbol: p.quoteSymbol, coingeckoId: p.coingeckoId,
    price: m.nativePrice > 0 ? m.nativePrice : null, live: m.live, cur: m.nativeCur, account: p.currency, crossFee: feeFor(p.platform),
    held: { units: m.u, avg: ad.value > 0 ? conv(ad.value, ad.cur, m.nativeCur) : 0 },
    stop: j?.stop && (!j.cur || j.cur === m.nativeCur) ? j.stop : null,
    chart: p.kind === 'crypto' && p.coingeckoId ? { coin: { id: p.coingeckoId, symbol: p.symbol, cur: p.currency } } : p.quoteSymbol ? { y: p.quoteSymbol } : null,
    posId: p.id,
  });
}

/** Calculadora a partir da lista "A seguir" (primeira entrada). */
export function modalWatchSizing(id) {
  const w = state.watchlist.find(x => x.id === id);
  if (!w) return;
  const q = watchQuote(w);
  open({
    id: w.id, kind: w.kind, name: w.name, symbol: w.symbol, quoteSymbol: w.quoteSymbol, coingeckoId: w.coingeckoId,
    price: q.price > 0 ? q.price : null, live: q.live, cur: q.cur || w.quoteCur || w.cur || 'EUR', account: null, crossFee: 0, held: null, stop: null,
    chart: w.kind === 'crypto' && w.coingeckoId ? { coin: { id: w.coingeckoId, symbol: w.symbol, cur: w.cur } } : w.quoteSymbol ? { y: w.quoteSymbol } : null,
    watchId: w.id,
  });
}

let token = 0;

function open(a) {
  const d = disp(), prefs = sizingPrefs(), etf = isEtf(a), ex = exposure(a, d), srcs = cashSources(d, prefs.sources);
  const my = ++token;
  const v = { max: ex.target ? 't' : String(etf ? prefs.maxEtf : prefs.maxStock), risk: prefs.riskPct, cands: null, series: null, status: a.chart ? 'loading' : 'none', plan: null };
  const maxOpts = [...(ex.target ? [['t', `alvo ${fmt(ex.target)}%`]] : []), ...(etf ? MAX_ETF : MAX_STOCK).map(c => [String(c), c >= 100 ? 'sem limite' : `${c}%`])];
  if (!maxOpts.some(([k]) => k === v.max)) v.max = maxOpts[0][0];
  openModal(`${header(`🧮 ${esc(a.name)}`)}
    <p class="mlead">Quanto pôr e onde reforçar: ${etf ? '<b>ETF diversificado</b> (pode pesar mais)' : `<b>nenhuma ${a.kind === 'crypto' ? 'cripto' : 'ação'} acima de uma % da carteira</b>`}, entrada em <b>3 partes</b> (${SPLIT.join('/')}: agora e dois reforços) e reforços nos <b>suportes do gráfico</b>.</p>
    <div class="field"><label for="szCash">Dinheiro para investir (${esc(sym(d))})</label>
      ${srcs.length ? `<div class="sz-src">${srcs.map(s => `<label class="chk"><input type="checkbox" data-src="${esc(s.id)}"${s.on ? ' checked' : ''}><span>${esc(s.label)}</span><b class="mono">${money(s.bal, d)}</b></label>`).join('')}</div>` : ''}
      <input class="inp mono" id="szCash" inputmode="decimal" autocomplete="off" placeholder="0,00">
      <div class="curhint">${srcs.length ? 'A soma dos saldos escolhidos; podes escrever outro valor.' : 'Não há saldos na app: escreve quanto tens para investir.'} O fundo de emergência fica de fora.</div></div>
    <div class="field"><label>Máximo nesta posição <span class="sublbl">da carteira</span></label>
      <div class="mseg" id="szMax">${maxOpts.map(([k, l]) => `<button type="button" data-m="${k}" class="${k === v.max ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <div class="row2">
      <div class="field"><label for="szPrice">Preço agora (<span id="szCur">${esc(a.cur)}</span>)</label><input class="inp mono" id="szPrice" inputmode="decimal" autocomplete="off" value="${a.price ? inputNum(a.price) : ''}" data-autofocus></div>
      <div class="field"><label for="szStop">Stop <span class="sublbl">opcional</span></label><input class="inp mono" id="szStop" inputmode="decimal" autocomplete="off" placeholder="a tese falha" value="${a.stop ? inputNum(a.stop) : ''}"></div>
    </div>
    <div class="field" id="szRiskF" hidden><label>Perda máxima se chegar ao stop <span class="sublbl">da carteira</span></label>
      <div class="mseg" id="szRisk">${RISKS.map(r => `<button type="button" data-r="${r}" class="${r === v.risk ? 'on' : ''}">${fmt(r)}%</button>`).join('')}</div></div>
    <div id="szOut"></div>
    <div class="row2" style="margin-top:14px">
      <button type="button" class="btn ghost" id="szAlert" style="justify-content:center">🔔 Avisar nos reforços</button>
      <button type="button" class="btn pri" id="szBuy" style="justify-content:center">${a.posId ? '＋ Reforçar' : '＋ Comprar'}</button></div>`);

  const picked = () => Object.fromEntries($$('[data-src]').map(i => [i.dataset.src, i.checked]));
  const sumPicked = () => srcs.reduce((s, x) => s + ($(`[data-src="${CSS.escape(x.id)}"]`)?.checked ? x.bal : 0), 0);
  const setCash = () => { const t = sumPicked(); $('#szCash').value = t > 0 ? String(+t.toFixed(2)).replace('.', ',') : ''; };
  const pctNow = () => (v.max === 't' ? ex.target : +v.max);

  function compute() {
    const out = $('#szOut');
    if (!out) return;
    const pr = num($('#szPrice').value), stop = num($('#szStop').value) || null;
    $('#szRiskF').hidden = !stop;
    if (!(pr > 0)) { out.innerHTML = '<div class="sz-msg">Indica o preço para calcular.</div>'; v.plan = null; return; }
    const levels = reinforceLevels(v.cands ?? [], pr);
    const fee = a.account && a.cur !== a.account ? a.crossFee : 0;
    v.plan = sizePlan({ price: pr, levels, have: ex.have, invested: ex.invested, cash: num($('#szCash').value) || 0, pct: pctNow(), stop, riskPct: v.risk, toQuote: conv(1, d, a.cur), fee, held: a.held });
    out.innerHTML = result(v.plan, { a, d, pct: pctNow(), stop, risk: v.risk, status: v.status, tr: v.series ? trend(v.series, pr) : null });
  }

  setCash();
  for (const i of $$('[data-src]')) i.onchange = () => { setCash(); compute(); };
  for (const id of ['#szCash', '#szPrice', '#szStop']) $(id).oninput = compute;
  segmented($('#szMax'), 'm', k => { v.max = k; compute(); });
  segmented($('#szRisk'), 'r', r => { v.risk = +r; compute(); });
  compute();

  onNextClose(() => {
    const keep = { riskPct: v.risk, sources: { ...prefs.sources, ...picked() } };
    if (v.max !== 't') keep[etf ? 'maxEtf' : 'maxStock'] = +v.max;
    setSizingPrefs(keep);
    save();
  });

  $('#szAlert').onclick = () => setAlerts(a, v.plan);
  $('#szBuy').onclick = () => {
    closeModal();
    if (a.posId) modalReinforce(a.posId); else watchBuy(a.watchId);
  };

  if (!a.chart) return;
  (a.chart.coin ? fetchCoinChart(a.chart.coin, '1y') : fetchChart(a.chart.y, '1y')).catch(() => null).then(data => {
    if (my !== token || !$('#szOut')) return;
    const series = data?.ohlc?.length ? data.ohlc : data?.pts;
    if (!(series?.length > 20) || !data.cur || (a.live && data.cur !== a.cur)) { v.status = 'fail'; compute(); return; }
    const last = series.at(-1).length > 2 ? series.at(-1)[4] : series.at(-1)[1];
    if (data.cur !== a.cur) {
      // sem cotação ao vivo: usa o último fecho do gráfico, na moeda em que o ativo cota
      if (a.held?.avg > 0) a.held = { ...a.held, avg: conv(a.held.avg, a.cur, data.cur) };
      a.cur = data.cur;
      $('#szCur').textContent = a.cur;
      $('#szPrice').value = inputNum(last);
      $('#szStop').value = '';
    } else if (!(num($('#szPrice').value) > 0)) $('#szPrice').value = inputNum(last);
    v.cands = supports(series);
    v.series = series;
    v.status = 'ok';
    compute();
  });
}

function limitMsg(pl, { d, pct: max, stop, risk, a }) {
  if (pl.badStop) return '<div class="sz-msg warn">O stop tem de ficar abaixo do preço de agora.</div>';
  if (pl.limit === 'full') {
    return `<div class="sz-msg warn">Já tens <b>${fmt(pl.havePct)}%</b> da carteira aqui (máximo ${fmt(max)}%). <b>Não reforces</b>: o dinheiro novo fica para outras posições.</div>`;
  }
  if (pl.limit === 'nocash') return '<div class="sz-msg">Escolhe ou escreve o dinheiro que tens para investir.</div>';
  if (pl.risk?.over) {
    return `<div class="sz-msg warn">Só o que já tens perde mais de ${fmt(risk)}% da carteira se chegar a ${price(stop, a.cur)}. <b>Não reforces</b>, ou revê o stop.</div>`;
  }
  if (pl.limit === 'risk') {
    return `<div class="sz-msg">Limitado pelo stop: se chegar a <b>${price(stop, a.cur)}</b>, perdes no máximo ${fmt(risk)}% da carteira (${money(pl.risk.budget, d)}).</div>`;
  }
  if (pl.limit === 'cap') return `<div class="sz-msg">Podes pôr até <b>${money(pl.room, d)}</b> aqui; o resto do dinheiro fica para outras posições.</div>`;
  return Number.isFinite(pl.cap)
    ? `<div class="sz-msg">Limitado pelo dinheiro: com mais ${money(pl.cap - pl.have - pl.room, d)} chegavas ao máximo.</div>`
    : '<div class="sz-msg">Usa o dinheiro escolhido, dividido em 3 partes.</div>';
}

function trendMsg(tr) {
  if (tr?.vs200 == null) return '';
  const r = tr.rsi != null ? ` · RSI ${Math.round(tr.rsi)}` : '';
  const hot = tr.vs200 > 25 || tr.rsi > 70, down = tr.vs200 < 0;
  return `<div class="sz-ctx">📈 ${pct(tr.vs200)} face à média de 200 dias${r}${hot ? ' — <b>esticada</b>: entra com menos agora ou espera pelo reforço 1.'
    : down ? ' — <b>tendência de queda</b>: reforça só se a razão por que compraste se mantiver.' : '.'}</div>`;
}

function result(pl, ctx) {
  const { a, d, pct: max, status } = ctx;
  const unit = a.kind === 'crypto' ? 'un.' : 'ações';
  const capTxt = Number.isFinite(pl.cap) ? `máximo <b>${money(pl.cap, d)}</b> (${fmt(max)}%)` : 'sem limite por posição';
  const rows = pl.steps.map((s, i) => {
    const why = s.key === 'now' ? (pl.total > 0.005 ? `${Math.round((s.amount / pl.total) * 100)}% do plano` : 'preço de agora')
      : status === 'loading' ? 'a procurar suportes…'
      : `${s.fixed ? 'sem suporte claro' : esc(s.labels.join(' · '))} · ${pct(s.dist)}`;
    return `<div class="sz-row"><div class="sz-n"><b>${STEP_NAME[s.key] ?? `Reforço ${i}`}</b><small>${why}</small></div>
      <div class="mono">${price(s.price, a.cur)}</div>
      <div class="mono">${s.amount > 0.005 ? money(s.amount, d) : '—'}${s.units > 0 ? `<small>≈ ${units(+s.units.toFixed(a.kind === 'crypto' ? 6 : 3))} ${unit}</small>` : ''}</div></div>`;
  }).join('');
  const parts = pl.steps.filter(s => s.amount > 0.005).length;
  const foot = pl.total > 0.005 ? `<div class="sz-foot">${parts === 1 ? 'Com a entrada' : `Com as ${parts} partes`}: <b>${money(pl.have + pl.total, d)}</b> nesta posição (${fmt(pl.finalPct)}% da carteira)${pl.avgAfter ? ` · preço médio <b>${price(pl.avgAfter, a.cur)}</b> (agora ${price(a.held.avg, a.cur)})` : ''}${pl.risk ? ` · no stop perdes ~${money(pl.risk.loss, d)} (${fmt(pl.risk.pct)}%)` : ''}.</div>` : '';
  return `<div class="sz-sum">Carteira para investir <b>${money(pl.base, d)}</b> · ${capTxt}${pl.have > 0.005 ? ` · já tens <b>${money(pl.have, d)}</b> (${fmt(pl.havePct)}%)` : ''}</div>
    ${limitMsg(pl, ctx)}
    <div class="sz-head"><span>Quando</span><span>Preço</span><span>Valor</span></div>
    ${rows}
    ${pl.dropped ? `<div class="curhint">${pl.dropped === 1 ? 'Um reforço fica' : 'Os reforços ficam'} de fora: abaixo do stop.</div>` : ''}
    ${foot}
    ${status === 'fail' ? '<div class="curhint">Sem gráfico agora: reforços a −10% e −20%.</div>' : trendMsg(ctx.tr)}
    <div class="alloc-notes"><div>Regras de referência, não são conselhos. Antes de cada reforço, confirma que a razão por que compraste se mantém.</div></div>`;
}

function setAlerts(a, pl) {
  const lv = (pl?.steps ?? []).filter(s => s.key !== 'now' && s.price > 0);
  if (!pl || pl.limit === 'full' || pl.risk?.over || !lv.length) return toast('Sem reforços para avisar', true);
  if (a.watchId) {
    updateWatch(a.watchId, { target: roundPrice(lv[0].price), above: false, notify: true });
    commit();
    return toast(`Aviso quando descer até ${price(lv[0].price, a.cur)}`);
  }
  const p = state.positions.find(x => x.id === a.posId);
  if (!p) return;
  const near = l => alertsFor(p.id).some(x => !x.above && x.active && x.cur === a.cur && Math.abs(x.price - l) / l < 0.005);
  let made = 0;
  for (const s of lv) if (!near(s.price)) { addAlert(p, { above: false, price: roundPrice(s.price), cur: a.cur }); made++; }
  if (!made) return toast('Esses alertas já existem');
  commit();
  toast(made === 1 ? 'Alerta criado no reforço' : `${made} alertas criados nos reforços`);
}
