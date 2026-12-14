import { state, commit, uid } from '../store.js';
import { cashBal } from '../calc.js';
import { accountLabel, brokerAccount } from '../cash.js';
import { MONEY_LABEL, matchAccount, newFund, moneyEntry, sameEntry, describeMoney } from '../ai/money.js';
import { esc, money } from '../format.js';
import { $, $$, toast, openModal, closeModal, modalEl } from './dom.js';
import { snapshot, remember } from './ai-ops.js';

/*
 * Dinheiro lido pela Aurora: mostra para que fundo vai cada movimento (ou o fundo novo que cria),
 * o saldo antes e depois e avisos de repetido. Só grava ao confirmar; depois dá para desfazer.
 */

const dmy = d => d.split('-').reverse().join('/');
const ROLE = { deposit: 'Para', interest: 'Para', withdraw: 'De', balance: 'Fundo' };

const fundOf = r => ({ ...newFund(r.m), ...(r.m.porInvestir ? {} : { label: r.label.trim() || newFund(r.m).label }) });
const keyOf = f => [f.label, f.platform, f.currency, !!f.broker].join('|');

/** Simula os movimentos por ordem: o saldo de cada conta antes e depois, e o que não dá para gravar. */
function simulate(rows) {
  const bal = new Map();
  return rows.map(r => {
    const f = r.to === 'new' ? fundOf(r) : null;
    const acc = f ? null : state.cash.find(c => c.id === r.to);
    const k = f ? `new:${keyOf(f)}` : acc.id, cur = f ? f.currency : acc.currency;
    const before = bal.has(k) ? bal.get(k) : acc ? cashBal(acc) : 0;
    const e = moneyEntry(r.m, cur, before);
    const s = { cur, before, e, after: before + (e?.amount ?? 0) };
    if (!e) s.skip = `Já está certo: o saldo é ${money(before, cur)}.`;
    else if (s.after < -0.005) s.skip = `O levantamento é maior que o saldo (${money(before, cur)}).`;
    else if (sameEntry(acc, e)) s.dup = `Parece repetido: já há um movimento de ${money(e.amount, cur)} a ${dmy(e.date)}.`;
    if (r.on && !s.skip) bal.set(k, s.after);
    return s;
  });
}

function options(r) {
  const f = fundOf(r), here = r.m.porInvestir ? brokerAccount(f.platform, f.currency) : null;
  const opts = state.cash.map(c => `<option value="${esc(c.id)}"${c.id === r.to ? ' selected' : ''}>${esc(accountLabel(c))} — ${esc(money(cashBal(c), c.currency))}</option>`);
  const label = r.m.porInvestir ? accountLabel(f) : `Novo fundo${f.platform !== 'Outra' ? ` · ${f.platform}` : ''}`;
  if (!here) opts.push(`<option value="new"${r.to === 'new' ? ' selected' : ''}>＋ ${esc(label)} (${esc(f.currency)})</option>`);
  return opts.join('');
}

export function openMoney(list) {
  if (!list.length) return;
  const rows = list.map(m => {
    const acc = matchAccount(m, state.cash);
    return { m, to: acc ? acc.id : 'new', label: newFund(m).label, on: true };
  });
  for (const [i, s] of simulate(rows).entries()) if (s.dup || s.skip) rows[i].on = false;

  const draw = () => {
    const sims = simulate(rows), n = rows.length, ok = rows.filter((r, i) => r.on && !sims[i].skip).length;
    const html = rows.map((r, i) => {
      const s = sims[i], m = r.m;
      const warn = s.skip || s.dup;
      return `<div class="ai-op mo-op${r.on && !s.skip ? '' : ' done'}">
        ${n > 1 || s.dup ? `<input type="checkbox" class="mo-on" data-on="${i}"${r.on && !s.skip ? ' checked' : ''}${s.skip ? ' disabled' : ''} aria-label="Gravar este movimento">` : ''}
        <div class="ai-op-tx"><b>${MONEY_LABEL[m.tipo]} · ${money(m.valor, m.moeda)}</b><small>${esc(describeMoney(m))}</small>
          <div class="mo-to"><label for="moTo${i}">${ROLE[m.tipo]}</label><select class="inp" id="moTo${i}" data-to="${i}">${options(r)}</select></div>
          ${r.to === 'new' && !m.porInvestir ? `<input class="inp" data-label="${i}" value="${esc(r.label)}" placeholder="Nome do fundo" aria-label="Nome do fundo novo" autocomplete="off">` : ''}
          ${s.e ? `<small>Saldo: ${money(s.before, s.cur)} → <b>${money(s.after, s.cur)}</b></small>` : ''}
          ${warn ? `<small class="ai-op-warn">⚠ ${warn}</small>` : ''}
          ${m.nota ? `<small>Nota da IA: ${esc(m.nota)}</small>` : ''}</div></div>`;
    }).join('');
    openModal(`<div class="mh"><h3>🤖 Dinheiro lido</h3><button type="button" class="x" data-action="modal-close" aria-label="Fechar">✕</button></div>
      <p class="mlead">Confirma para onde vai cada movimento — se o fundo não existir, é criado. <b>Nada se grava sem confirmares.</b></p>
      <div class="ai-ops">${html}</div>
      <button type="button" class="btn pri wide" id="moDo" style="margin-top:14px"${ok ? '' : ' disabled'}>${ok > 1 ? `Gravar os ${ok} movimentos` : 'Gravar'}</button>`);

    for (const el of $$('[data-on]', modalEl())) el.onchange = () => { rows[+el.dataset.on].on = el.checked; draw(); };
    for (const el of $$('[data-to]', modalEl())) {
      el.onchange = () => {
        const r = rows[+el.dataset.to];
        r.to = el.value;
        const s = simulate(rows)[+el.dataset.to];
        r.on = !s.skip && !s.dup;
        draw();
      };
    }
    for (const el of $$('[data-label]', modalEl())) {
      el.oninput = () => { rows[+el.dataset.label].label = el.value; };
      el.onchange = draw;
    }
    $('#moDo').onclick = () => save(rows);
  };
  draw();
}

function save(rows) {
  const snap = snapshot(), made = new Map(), done = [];
  for (const r of rows) {
    if (!r.on) continue;
    let c, f = null;
    if (r.to === 'new') {
      f = fundOf(r);
      c = f.broker ? brokerAccount(f.platform, f.currency) : made.get(keyOf(f));
    } else c = state.cash.find(x => x.id === r.to);
    const e = moneyEntry(r.m, c?.currency ?? f.currency, c ? cashBal(c) : 0);
    if (!e || (c ? cashBal(c) : 0) + e.amount < -0.005) continue;
    const fresh = !c;
    if (fresh) {
      c = f.broker ? brokerAccount(f.platform, f.currency, true) : { id: uid(), label: f.label, currency: f.currency, platform: f.platform, entries: [] };
      if (!f.broker) { state.cash.push(c); made.set(keyOf(f), c); }
    }
    c.entries.push(e);
    const v = money(Math.abs(e.amount), c.currency);
    done.push(fresh ? `${c.label} criado com ${v}` : `${e.amount < 0 ? '−' : '+'}${v} em ${c.label}`);
  }
  if (!done.length) { toast('Nada para gravar', true); return; }
  commit();
  closeModal();
  toast(done.length > 2 ? `${done.length} movimentos gravados no Fundo / Cash` : done.join(' · '));
  remember(snap);
}
