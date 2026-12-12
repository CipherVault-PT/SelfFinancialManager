import { state } from '../store.js';
import { metrics, closedM, agg, avgDisp, cashBal } from '../calc.js';
import { conv, disp, fxRate } from '../fx.js';
import { accountLabel } from '../cash.js';
import { netOf } from '../dividends.js';
import { money, price, pct, units, signed, todayISO } from '../format.js';
import { dayWord } from '../markets.js';

/*
 * Resumo da carteira em Markdown, para colar numa app de IA e fazer perguntas ("quanto ganhei este ano?").
 * Só sai do telemóvel quando o utilizador o partilha ou copia.
 */

const KIND = { crypto: 'Cripto', stock: 'Ação/ETF', cfd: 'CFD' };
const line = cells => `| ${cells.join(' | ')} |`;
const table = (head, rows) => (rows.length ? [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n') : '_(nenhuma)_');
const cell = s => String(s ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
const label = p => cell(`${p.name}${p.symbol && p.symbol !== p.name ? ` (${p.symbol})` : ''}`);
const result = (v, cur, p) => `${signed(v, money(v, cur))} (${pct(p)})`;

export function portfolioDigest({ cur = disp(), today = todayISO() } = {}) {
  const a = agg(cur), year = today.slice(0, 4), weight = v => (a.val > 0 ? `${((v / a.val) * 100).toFixed(1).replace('.', ',')}%` : '—');
  const open = state.positions.map(p => ({ p, m: metrics(p, cur) })).sort((x, y) => y.m.valD - x.m.valD);
  const assets = open.filter(x => x.p.kind !== 'cfd'), cfds = open.filter(x => x.p.kind === 'cfd');
  const closed = state.closed.map(p => ({ p, m: closedM(p, cur) })).sort((x, y) => String(y.p.closedAt).localeCompare(String(x.p.closedAt)));
  const thisYear = closed.filter(x => String(x.p.closedAt).startsWith(year));
  const realizedYear = thisYear.reduce((s, x) => s + x.m.plD, 0);
  const divs = (state.dividends ?? []).filter(d => String(d.date).startsWith(year));
  const divGross = divs.reduce((s, d) => s + conv(d.gross, d.currency, cur), 0), divNet = divs.reduce((s, d) => s + conv(netOf(d), d.currency, cur), 0);

  const out = [
    '# Aurora — resumo da carteira',
    `Data: ${today} · valores em ${cur} · câmbio 1 € = ${String(+fxRate().toFixed(4)).replace('.', ',')} $`,
    '',
    '## Totais',
    `- Património: ${money(a.netWorth, cur)} (posições ${money(a.val, cur)} + dinheiro ${money(a.cashV, cur)})`,
    `- Investido nas posições abertas: ${money(a.inv, cur)} · valor atual ${money(a.val, cur)} · por realizar ${result(a.unreal, cur, a.unrealP)}`,
    `- Realizado em ${year}: ${signed(realizedYear, money(realizedYear, cur))} em ${thisYear.length} vendas/fechos · desde sempre: ${signed(a.realized, money(a.realized, cur))} (${a.closedN} vendas, ${a.winRate.toFixed(0)}% com lucro)`,
    `- Dividendos em ${year}: ${money(divNet, cur)} líquidos (${money(divGross, cur)} brutos, ${divs.length} pagamentos)`,
    '',
    ...todaySection(cur, today),
    '## Posições abertas',
    table(['Ativo', 'Tipo', 'Corretora', 'Qtd', 'Preço médio', 'Preço atual', 'Investido', 'Valor', 'Resultado', 'Peso'], assets.map(({ p, m }) => {
      const avg = avgDisp(p);
      return [label(p), KIND[p.kind], cell(p.platform), units(m.u), price(avg.value, avg.cur), `${price(m.nativePrice, m.nativeCur)}${m.live ? '' : ' (manual)'}`,
        money(m.invD, cur), money(m.valD, cur), result(m.plD, cur, m.plp), weight(m.valD)];
    })),
  ];
  if (cfds.length) {
    out.push('', '## CFDs abertos (custo = margem; valor = margem + resultado)', table(
      ['Ativo', 'Direção', 'Alavancagem', 'Volume', 'Abertura', 'Preço atual', 'Margem', 'Exposição', 'Resultado', 'Swap por noite', 'Swap acumulado', 'Corretora', 'Aberto em'],
      cfds.map(({ p, m }) => [label(p), m.cfd.side === 'sell' ? 'Venda' : 'Compra', m.cfd.leverage ? `1:${m.cfd.leverage}` : '—', units(m.u),
        price(m.cfd.open, m.nativeCur), `${price(m.nativePrice, m.nativeCur)}${m.live ? '' : ' (manual)'}`, money(m.invD, cur),
        money(conv(m.cfd.exposure, p.currency, cur), cur), result(m.plD, cur, m.plp), money(conv(m.cfd.swapDaily, p.currency, cur), cur),
        money(conv(m.cfd.swap, p.currency, cur), cur), cell(p.platform), cell(p.openedAt ?? p.lots?.[0]?.date)]),
    ));
  }
  out.push('', '## Dinheiro', table(['Conta', 'Saldo'], state.cash.map(c => [cell(accountLabel(c)), money(cashBal(c), c.currency)])));
  const recent = closed.slice(0, 60);
  out.push('', `## Vendas e fechos${closed.length > recent.length ? ` (os ${recent.length} mais recentes de ${closed.length})` : ''}`, table(
    ['Data', 'Ativo', 'Tipo', 'Corretora', 'Investido', 'Recebido', 'Resultado'],
    recent.map(({ p, m }) => [cell(p.closedAt), label(p), KIND[p.kind] ?? '', cell(p.platform), money(m.invD, cur), money(m.exD, cur), result(m.plD, cur, m.plp)]),
  ));
  out.push(...daysSection(cur, today));
  return out.join('\n');
}

const sgn = (v, cur) => signed(v, money(v, cur));
const hm = (v, t, cur) => `${sgn(v, cur)}${t ? ` às ${t}` : ''}`;

/** O "Hoje": total, máximo e mínimo do dia, recuperação e o que cada posição mexeu. */
function todaySection(cur, today) {
  const rows = state.positions.map(p => ({ p, m: metrics(p, cur) })).filter(x => x.m.dayPct != null).sort((x, y) => y.m.dayD - x.m.dayD);
  if (!rows.length) return [];
  const a = agg(cur), last = state.history.at(-1), h = last?.d === today && last.hi != null ? last : null, e = v => conv(v, 'EUR', cur);
  const sold = state.closed.filter(p => String(p.closedAt) === today).map(p => closedM(p, cur));
  const out = [`## Hoje (${today})`, `- Variação de hoje: ${sgn(a.dayChange, cur)} (${pct(a.dayP)}) — o que as posições mexeram desde o fecho anterior (cripto: últimas 24 h)`];
  if (h && h.t0 !== h.t1) {
    out.push(`- Máximo do dia: ${hm(e(h.hi), h.hiT, cur)} · mínimo: ${hm(e(h.lo), h.loT, cur)} (vistos com a app aberta, entre as ${h.t0} e as ${h.t1})`);
    if (h.pl > h.lo) out.push(`- Recuperou ${money(e(h.pl - h.lo), cur)} desde o mínimo${h.pl < h.hi ? ` e está ${money(e(h.hi - h.pl), cur)} abaixo do máximo` : ''}`);
    else if (h.pl < h.hi) out.push(`- Está ${money(e(h.hi - h.pl), cur)} abaixo do máximo`);
  }
  if (sold.length) out.push(`- Vendas e fechos hoje: ${sold.length}, realizado ${sgn(sold.reduce((s, m) => s + m.plD, 0), cur)}`);
  out.push('', table(['Ativo', 'Variação', 'Hoje', 'Preço atual', 'Nota'], rows.map(({ p, m }) => [label(p), pct(m.dayPct), sgn(m.dayD, cur),
    price(m.nativePrice, m.nativeCur), m.dayToday ? '' : `fora do "Hoje": a bolsa ainda não abriu (variação de ${dayWord(m.dayAt)})`])), '');
  return out;
}

const mondayOf = d => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return todayISO(x); };

/** Os últimos dias registados: o "Hoje" de cada um, máximo, mínimo, realizado e estatísticas. */
function daysSection(cur, today) {
  const days = state.history.filter(h => h.pl != null).slice(-30);
  if (!days.length) return [];
  const e = v => conv(v, 'EUR', cur), real = new Map();
  for (const p of state.closed) real.set(String(p.closedAt), (real.get(String(p.closedAt)) ?? 0) + closedM(p, cur).plD);
  const moves = h => (h.mv ?? []).map(x => `${x.s} ${sgn(e(x.e), cur)}`).join(', ');
  const sum = list => list.reduce((s, h) => s + e(h.pl), 0);
  const best = days.reduce((b, h) => (h.pl > b.pl ? h : b)), worst = days.reduce((b, h) => (h.pl < b.pl ? h : b));
  const up = days.filter(h => h.pl > 0).length, down = days.filter(h => h.pl < 0).length;
  const rev = [...days].reverse(), dir = Math.sign(rev[0].pl);
  let streak = 0;
  if (dir) for (const h of rev) { if (Math.sign(h.pl) !== dir) break; streak++; }
  const week = mondayOf(today), month = today.slice(0, 7);
  return ['', `## Dia a dia (últimos ${days.length} dias com a app aberta)`,
    'O "Hoje" de cada dia é o último valor registado nesse dia: se a app não abriu depois do fecho da bolsa, falta o fim da sessão. O máximo e o mínimo só contam o que a app viu aberta. Dias sem a app aberta não aparecem.',
    `- Dias positivos: ${up} · negativos: ${down} · melhor: ${sgn(e(best.pl), cur)} (${best.d}) · pior: ${sgn(e(worst.pl), cur)} (${worst.d})`,
    `- Soma: ${sgn(sum(days), cur)} · média por dia: ${sgn(sum(days) / days.length, cur)}${streak > 1 ? ` · sequência atual: ${streak} dias ${dir > 0 ? 'positivos' : 'negativos'} seguidos` : ''}`,
    `- Esta semana: ${sgn(sum(days.filter(h => h.d >= week)), cur)} · este mês: ${sgn(sum(days.filter(h => h.d.startsWith(month))), cur)}`,
    '', table(['Dia', 'Hoje (fecho registado)', 'Máximo', 'Mínimo', 'Realizado', 'Património', 'O que mais mexeu'], rev.map(h => [
      `${h.d}${h.d === today ? ' (até agora)' : ''}`, `${sgn(e(h.pl), cur)}${h.t1 ? ` (${h.t1})` : ''}`, h.hi != null && h.t0 !== h.t1 ? hm(e(h.hi), h.hiT, cur) : '—',
      h.lo != null && h.t0 !== h.t1 ? hm(e(h.lo), h.loT, cur) : '—', real.has(h.d) ? sgn(real.get(h.d), cur) : '—', money(e(h.v), cur), cell(moves(h)) || '—'])),
  ];
}
