/*
 * Os dias do histórico (ver history.js): validar o que vem de um backup e juntar o mesmo dia de dois dispositivos.
 * Sem dependências, porque o store.js usa isto ao carregar.
 */

export const MOVERS = 3;
const HM = /^\d{2}:\d{2}$/;
const num = v => (v != null && v !== '' && Number.isFinite(+v) ? +v : undefined);

/** Um dia guardado ou importado, só com campos válidos. */
export function normalizeDay(h) {
  const out = { d: String(h.d), v: +h.v };
  for (const k of ['pl', 'hi', 'lo']) if (num(h[k]) !== undefined) out[k] = num(h[k]);
  for (const k of ['hiT', 'loT', 't0', 't1']) if (HM.test(h[k])) out[k] = h[k];
  const mv = (Array.isArray(h.mv) ? h.mv : []).filter(x => x && num(x.e) !== undefined).slice(0, MOVERS * 2)
    .map(x => ({ s: String(x.s ?? '?').slice(0, 24), e: num(x.e), p: num(x.p) ?? 0 }));
  if (mv.length) out.mv = mv;
  return out;
}

/** O mesmo dia visto em dois dispositivos: o máximo e o mínimo de ambos; o resto do que registou mais tarde. */
export function mergeDay(a, b) {
  if (!a) return b;
  if (!b) return a;
  const later = (b.t1 ?? '') >= (a.t1 ?? '') ? b : a, out = { ...(later === b ? a : b), ...later };
  const hi = [a, b].filter(x => x.hi != null).sort((x, y) => y.hi - x.hi)[0];
  const lo = [a, b].filter(x => x.lo != null).sort((x, y) => x.lo - y.lo)[0];
  if (hi) { out.hi = hi.hi; out.hiT = hi.hiT; }
  if (lo) { out.lo = lo.lo; out.loT = lo.loT; }
  const t0 = [a.t0, b.t0].filter(Boolean).sort()[0];
  if (t0) out.t0 = t0;
  return out;
}
