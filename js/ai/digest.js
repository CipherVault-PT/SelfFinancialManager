import { state } from '../store.js';
import { metrics, closedM, agg, avgDisp, cashBal } from '../calc.js';
import { conv, disp, fxRate } from '../fx.js';
import { accountLabel } from '../cash.js';
import { netOf } from '../dividends.js';
import { money, price, pct, units, signed, todayISO } from '../format.js';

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
  return out.join('\n');
}
