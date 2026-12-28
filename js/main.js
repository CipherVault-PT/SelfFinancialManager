import { REFRESH, STORAGE_KEY } from './config.js';
import { state, load, save, subscribe, commit, hasData } from './store.js';
import { snoozeBackup, requestPersistence } from './backup.js';
import { refresh, onAlerts, net } from './quotes/index.js';
import { renderAll, renderStatus, renderView, renderMarkets, rebalanceTable, ui } from './ui/render.js';
import { modalMarkets } from './ui/markets-ui.js';
import { modalWatchAdd, modalWatchEdit, watchBuy, watchDelete } from './ui/watch-ui.js';
import { modalJournal, modalTrade } from './ui/modal-journal.js';
import { modalChart, modalWatchChart } from './ui/modal-chart.js';
import { $, $$, toast, closeModal, modalOpen } from './ui/dom.js';
import { applyAccent } from './ui/theme.js';
import { initBackground } from './ui/background.js';
import { modalAdd, modalReinforce, modalClose, modalStockPrice, deletePosition, undoSale } from './ui/modal-position.js';
import { modalCfd } from './ui/modal-cfd.js';
import { takeIncoming, handleIncoming } from './ui/ai.js';
import { openChat, initChat } from './ui/chat.js';
import { modalAlert, notifyAlerts } from './ui/modal-alert.js';
import { modalCash } from './ui/modal-cash.js';
import { modalSettings, configureSettings } from './ui/modal-settings.js';
import { modalTax } from './ui/modal-tax.js';
import { modalDividend } from './ui/modal-dividend.js';
import { removeDividend } from './dividends.js';
import { modalClassify } from './ui/modal-classify.js';
import { modalImport } from './ui/modal-import.js';
import { modalBackup } from './ui/modal-backup.js';
import { modalPlan, modalPlanRun, skipPlan, modalGoal, modalTargets } from './ui/modal-planning.js';
import { modalSizing, modalWatchSizing } from './ui/modal-sizing.js';
import { initPWA } from './pwa.js';
import { initLock, isLocked } from './ui/lock-screen.js';
import { initSync, sync } from './sync/engine.js';
import { showConflict } from './ui/modal-sync.js';
import { num } from './format.js';

load();
state.settings.accent = applyAccent(state.settings.accent);
save();

// operação vinda de uma IA (link "#ia?…") ou de uma partilha para a app: abre depois de desbloquear
let incoming = takeIncoming();
const deliver = () => {
  const job = incoming;
  incoming = null;
  job?.then(inc => handleIncoming(inc, openChat)).catch(() => {});
};
initLock({ onUnlock: () => { refresh(); if (sync.conflict) showConflict(); deliver(); } });

const background = initBackground($('#aurC'), () => state.settings.bgStyle);

subscribe(renderAll);
onAlerts(notifyAlerts);
renderAll();

/* ---------- navegação e ações ---------- */

function switchTab(tab) {
  ui.tab = tab;
  for (const b of $$('.tabs button')) {
    b.classList.toggle('on', b.dataset.tab === tab);
    b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  }
  renderView();
  const v = $('#view');
  v.classList.remove('tabfx');
  void v.offsetWidth;
  v.classList.add('tabfx');
}

async function manualRefresh() {
  const job = refresh({ force: true });
  renderStatus();
  await job;
  const misses = net.stocks?.fail || 0;
  if (net.crypto === false && !state.positions.some(p => p.kind === 'stock')) toast('Sem ligação às cotações de cripto', true);
  else if (misses) toast(`${misses} ${misses === 1 ? 'ação ficou' : 'ações ficaram'} sem cotação — vê o atalho nas Definições`, true);
  else if (!net.alerts) toast('Cotações atualizadas'); // não tapa o aviso de um alerta que disparou
}

const ACTIONS = {
  add: modalAdd,
  cash: modalCash,
  import: () => modalImport(),
  ai: () => { if (modalOpen()) closeModal(); openChat(); },
  settings: modalSettings,
  refresh: manualRefresh,
  markets: modalMarkets,
  'watch-add': () => modalWatchAdd(),
  'watch-edit': modalWatchEdit,
  'watch-buy': watchBuy,
  'watch-del': watchDelete,
  journal: modalJournal,
  trade: modalTrade,
  chart: modalChart,
  'watch-chart': modalWatchChart,
  'journal-period': (_, el) => { ui.journalPeriod = el.dataset.p; renderView(); },
  'modal-close': closeModal,
  'go-positions': () => switchTab('posicoes'),
  reinforce: id => modalReinforce(id),
  close: id => modalClose(id),
  alert: modalAlert,
  price: modalStockPrice,
  'cfd-edit': id => modalCfd(id),
  delete: deletePosition,
  'undo-sale': undoSale,
  plan: modalPlan,
  size: modalSizing,
  'watch-size': modalWatchSizing,
  'plan-run': modalPlanRun,
  'plan-skip': skipPlan,
  goal: () => modalGoal(),
  targets: () => modalTargets(),
  tax: modalTax,
  dividend: modalDividend,
  'dividend-del': id => {
    if (!confirm('Apagar este dividendo?')) return;
    removeDividend(id);
    commit();
    toast('Dividendo apagado');
  },
  'toggle-lots': id => {
    if (!ui.expanded.delete(id)) ui.expanded.add(id);
    renderView();
  },
  'chart-range': (_, el) => { ui.chartDays = +el.dataset.days; renderView(); },
  'alloc-dim': (_, el) => { ui.allocDim = el.dataset.dim; renderView(); },
  classify: modalClassify,
  'backup-now': () => modalBackup({
    onSaved: sealed => {
      closeModal();
      commit();
      toast(sealed ? 'Backup cifrado guardado' : 'Backup guardado');
    },
  }),
  'backup-later': () => {
    snoozeBackup();
    commit();
    toast('Lembro-te daqui a 7 dias');
  },
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  ACTIONS[el.dataset.action]?.(el.dataset.id, el);
});

for (const b of $$('.tabs button')) b.addEventListener('click', () => switchTab(b.dataset.tab));

$('#view').addEventListener('input', e => {
  if (e.target.id !== 'rbAmt') return;
  ui.rbAmount = Math.max(0, num(e.target.value) || 0);
  $('#rbRows').innerHTML = rebalanceTable();
});

$('#curSeg').addEventListener('click', e => {
  const b = e.target.closest('button[data-cur]');
  if (!b) return;
  state.settings.displayCurrency = b.dataset.cur;
  commit();
});

// Outra aba alterou os dados: recarrega em vez de os sobrescrever.
addEventListener('storage', e => {
  if (e.key !== STORAGE_KEY || !e.newValue) return;
  load();
  if (modalOpen()) closeModal();
  renderAll();
});

$('#ov').addEventListener('click', e => { if (e.target.id === 'ov') closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && modalOpen()) closeModal(); });

/* ---------- atualizações automáticas ---------- */

let cryptoTimer, stockTimer, lastAuto = Date.now();

function schedule() {
  clearInterval(cryptoTimer);
  clearInterval(stockTimer);
  cryptoTimer = setInterval(() => {
    if (document.hidden) return;
    lastAuto = Date.now();
    refresh({ stocks: false });
  }, REFRESH.cryptoMs);
  const m = state.settings.refreshMin;
  if (m > 0) {
    stockTimer = setInterval(() => {
      if (!document.hidden) refresh({ crypto: false });
    }, m * 60_000);
  }
}

configureSettings({ onBackground: () => background.restart(), onSchedule: schedule });

document.addEventListener('visibilitychange', () => {
  if (document.hidden || Date.now() - lastAuto < REFRESH.cryptoMs) return;
  lastAuto = Date.now();
  refresh();
});

setInterval(renderStatus, 30_000);
setInterval(() => { if (!document.hidden) renderMarkets(); }, 60_000);
schedule();
refresh();
initSync({
  onApplied: () => {
    state.settings.accent = applyAccent(state.settings.accent);
    background.restart();
    schedule();
  },
  onConflict: () => { if (!isLocked()) showConflict(); },
  onStatus: () => renderStatus(),
});
initPWA();
initChat();
if (hasData()) requestPersistence();
if (!isLocked()) deliver();
addEventListener('hashchange', () => {
  if (!location.hash.startsWith('#ia?')) return;
  incoming = takeIncoming();
  if (!isLocked()) deliver();
});
