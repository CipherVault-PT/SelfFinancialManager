import { state } from './store.js';
import { agg, metrics } from './calc.js';
import { todayISO } from './format.js';
import { MOVERS } from './day.js';

const MAX_POINTS = 400, MOVER_DAYS = 90;

/*
 * Um ponto por dia, sempre em EUR: { d, v } com o património e, com posições abertas, o "Hoje" (o que as posições
 * mexeram desde o fecho anterior) — o último valor (pl), o máximo e o mínimo vistos com a app aberta (hi/lo, às
 * hiT/loT), entre t0 e t1 — e o que mais subiu e desceu (mv: [{ s, e, p }]).
 */

const cents = v => Math.round(v * 100) / 100;
const clock = t => { const x = new Date(t); return `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`; };

function movers() {
  const all = state.positions.map(p => ({ p, m: metrics(p, 'EUR') })).filter(x => x.m.dayToday && x.m.dayD)
    .map(({ p, m }) => ({ s: String(p.symbol || p.name || '?').slice(0, 24), e: cents(m.dayD), p: cents(m.dayPct) }))
    .sort((a, b) => b.e - a.e);
  const up = all.filter(x => x.e > 0).slice(0, MOVERS), down = all.filter(x => x.e < 0).slice(-MOVERS);
  return [...up, ...down];
}

/** Regista o dia (chamado a cada atualização das cotações). */
export function recordHistory(now = Date.now()) {
  const a = agg('EUR');
  if (!(a.netWorth > 0)) return;
  const d = todayISO(new Date(now));
  let h = state.history.at(-1);
  if (h?.d !== d) {
    h = { d };
    state.history.push(h);
    for (const old of state.history.slice(0, -MOVER_DAYS)) delete old.mv;
  }
  h.v = a.netWorth;
  if (state.positions.length) {
    const pl = cents(a.dayChange), hm = clock(now);
    h.pl = pl;
    if (!(h.hi >= pl)) { h.hi = pl; h.hiT = hm; }
    if (!(h.lo <= pl)) { h.lo = pl; h.loT = hm; }
    h.t0 ??= hm;
    h.t1 = hm;
    const mv = movers();
    if (mv.length) h.mv = mv; else delete h.mv;
  }
  if (state.history.length > MAX_POINTS) state.history = state.history.slice(-MAX_POINTS);
}
