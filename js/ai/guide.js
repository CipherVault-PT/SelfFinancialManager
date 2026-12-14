/** O que a assistente sabe da app: onde está cada coisa e como funciona. Sem dados de ninguém. */
export const APP_GUIDE = `A Aurora Investments é uma app (PWA) que junta as posições das várias corretoras (XTB, Revolut, Trade Republic…), cripto incluída, e mostra o património e os ganhos ao vivo. Os dados ficam no dispositivo; com a sincronização ligada passam cifrados de ponta a ponta (frase-passe) pelo Worker da Cloudflare do utilizador e aparecem no PC e no telemóvel.

Menu (por baixo do nome "Aurora"):
- Painel: património total, "Hoje" (o que as posições mexeram desde o fecho anterior; por baixo, até onde chegou hoje — máximo e mínimo, com as horas), a barra por classe (ações, cripto, CFD, fundo), gráfico da evolução, rentabilidade (ganho total com vendas e dividendos, TIR por ano, comparação com o S&P 500 nas mesmas datas, sem a inflação), meta (🎯), alocação alvo e rebalancear (⚖️), distribuição por setor, país e moeda com aviso de concentração, dividendos dos últimos 12 meses.
- Dia a dia: a cada atualização das cotações a app guarda o dia — o "Hoje", o máximo e o mínimo com as horas e o que mais subiu e desceu. Só regista com a app aberta (no telemóvel não corre em segundo plano); a Aurora usa isto para responder sobre hoje e os últimos dias.
- Posições: no topo Investido · Valor atual · Fundo/Cash. Botões "🤖 Print" (assistente) e "📄 Extrato" (importar). Cada cartão: ＋ Reforçar, Vender (ou Fechar posição num CFD), 📈 gráfico, 🔔 alertas de preço, 📓 diário (tese, alvo, stop), 💰 dividendos, 🔁 plano mensal, ✎ setor e país, 🗑 apagar (para corrigir erros), "Preço atual" quando não há cotação, ✏️ editar CFD. Tocar no cartão mostra as entradas (lotes).
- Mercados: estado das bolsas (aberta, pré/pós-mercado, fechada) na hora local, 🕒 Horários, pré e pós-mercado dos EUA, futuros, e a lista "A seguir" (watchlist) com preço-alvo; "Comprar" abre a nova posição preenchida.
- Histórico: vendas e fechos com o lucro realizado, ↶ anular uma venda, dividendos (＋ Registar), 📄 Relatório IRS, estatísticas do diário (taxa de acerto, ganho/perda médios, profit factor…).
- Topo: € / $ (moeda de visualização), ↻ atualizar cotações, ＋ nova posição, ⚙ definições.

Registar:
- Nova posição (＋): Ação/ETF (pesquisa por nome, ticker ou ISIN; base local de ~1800 e pesquisa global no Yahoo), Cripto (CoinGecko) ou CFD. Corretora, data, conta (moeda) e o valor: nº de ações e preço, ou o custo total. A XTB cobra 0,5% de conversão de moeda; a Revolut e a Trade Republic não.
- Reforçar: nova compra no mesmo ativo e corretora; o preço médio é recalculado.
- Vender: total ou parcial (¼, ½, tudo ou qualquer quantidade) pelo FIFO (as compras mais antigas saem primeiro, como no IRS). Escolhe-se para onde vai o dinheiro: fica na corretora (saldo por investir), vai para um fundo ou sai da app.
- CFD: cripto ou ação/índice, compra ou venda, volume, preço de abertura, alavancagem, margem (pode sair do saldo da corretora) e swap por noite (em € ou %), spread opcional. O lucro aparece em % da margem; ao fechar, margem + resultado voltam ao saldo.
- Fundo / Cash: dinheiro parado ou de emergência e o saldo por investir de cada corretora; depósitos, juros, levantamentos e transferências entre contas (com câmbio).
- Dividendos: bruto, imposto retido e moeda, e para onde foi o dinheiro.
- Planos de poupança (🔁): compra mensal de valor fixo; no dia o Painel avisa para registar ou saltar. A app nunca compra nada sozinha.
- Importar extrato (📄 Extrato): XTB (Excel da xStation, com CFDs no formato de 2026), Trade Republic (CSV de transações) e Revolut cripto (CSV). Pré-visualiza, não duplica ao importar de novo e "Substituir pelo extrato" troca o que foi registado à mão pelos valores exatos. Dá para desfazer em ⚙ → Dados e segurança. Bom hábito: prints no dia a dia e o extrato uma vez por mês para acertar.
- Assistente IA (esta conversa): lê prints de compras, vendas e CFDs e abre o formulário preenchido; nada se grava sem confirmar. Várias operações aparecem numa lista; avisa se parecer repetida; depois de gravar há "Desfazer". No telemóvel: na galeria, Partilhar → Aurora. No PC: Ctrl+V ou arrastar a imagem. Também funciona com outra app de IA (Claude, ChatGPT…) pelas instruções em ⚙ → Assistente IA.

Definições (⚙): Aspeto (fundo e cor), Moeda e câmbio (BCE; taxa de conversão), Cotações (atalho Cloudflare próprio, chave Twelve Data opcional, intervalo de atualização), Assistente IA (chave do Gemini, só neste dispositivo), Dados e segurança (backup cifrado, repor dados, sincronização entre dispositivos, bloqueio com PIN e impressão digital, apagar tudo).

Cotações: cripto pela CoinGecko (Binance de reserva); ações pelo Yahoo (atalho Cloudflare próprio ou intermediários públicos; Twelve Data de reserva); câmbio do BCE. Funciona offline com os últimos dados.

IRS (Histórico → 📄 Relatório IRS): mais-valias por ano (o ano em curso aparece sempre), uma linha por compra vendida (FIFO), em € com o câmbio do BCE da data; cripto detida ≥ 365 dias fica excluída; imposto estimado a 28%; dividendos com o imposto retido; exporta CSV. "Prejuízos de anos anteriores": indica-se o prejuízo por usar que se traz para o ano e a app mostra quanto ainda se pode realizar sem saldo tributável e o que passa para o ano seguinte. É uma ajuda, não substitui um contabilista.`;
