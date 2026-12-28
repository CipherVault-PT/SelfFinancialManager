# Aurora Investments

Junta num só sítio as posições abertas das várias corretoras (Revolut, XTB, Trade Republic…), incluindo cripto, e vê o teu património e os ganhos ao vivo.

App web estática (HTML + CSS + JavaScript, sem build) e instalável como app (PWA). Os dados ficam **só no teu dispositivo** (`localStorage`). Faz backups regulares em **⚙ → Dados e segurança** — também servem para levar os dados para outro dispositivo.

## Funcionalidades

- **Cripto ao vivo**: CoinGecko, com a Binance como reserva quando a CoinGecko limita pedidos.
- **Ações e ETFs ao vivo**: Yahoo Finance, através do teu atalho Cloudflare ou de intermediários públicos, com a Twelve Data como reserva opcional. Inclui:
  - pesquisa nas ~1800 ações/ETFs da base local: S&P 500, S&P 600, Nasdaq-100, as principais bolsas europeias (DAX/MDAX/SDAX/TecDAX, CAC 40, FTSE 100, IBEX 35, FTSE MIB, AEX, BEL 20, SMI, nórdicas, Áustria, Irlanda, PSI) e ADRs/ações populares, todas com setor e país;
  - pesquisa global no Yahoo, para qualquer ticker do mundo, com a moeda de cada bolsa;
  - aceita o nome como aparece na corretora (ex.: "… USD (Acc)") e o **ISIN** dos ETFs principais. O "USD" no nome de um ETF é a moeda do fundo, não a da cotação: na Trade Republic escolhe a versão em € (Xetra, `.DE`) — a app avisa se escolheres outra;
  - preço pré-preenchido ao escolher a ação.
- **Câmbio do BCE** (Frankfurter) para EUR, USD, GBP, CHF, DKK e outras.
- **Taxa de conversão da XTB** (0,5%) aplicada na compra e na venda; a Revolut e a Trade Republic ficam isentas.
- **Várias entradas por posição**, com o preço médio recalculado.
- **Venda total ou parcial** (¼, ½, tudo ou qualquer quantidade) pelo método **FIFO** — as compras mais antigas saem primeiro, como manda o IRS.
- **Anular uma venda** (as unidades voltam à posição) para corrigir erros.
- Histórico de vendas com lucro realizado; fundos/cash com depósitos, juros e levantamentos.
- **Para onde vai o dinheiro**: ao vender escolhes o destino — fica na corretora (saldo por investir, criado automaticamente), vai para um fundo (ex: fundo de emergência na Trade Republic) ou sai da app. Ao comprar ou reforçar podes pagar com esses saldos, para o património não contar o mesmo dinheiro duas vezes. A app lembra a última escolha de cada corretora; anular uma venda ou apagar uma posição desfaz os movimentos.
- **Transferir dinheiro entre contas**: do saldo de uma corretora para o fundo de emergência ou para outra corretora para investir (ex: fechas cripto na Revolut e passas o dinheiro para a XTB). Converte moedas (podes indicar o valor exato que chegou), cria o saldo da corretora de destino se ainda não existir e apagar uma transferência desfaz os dois lados.
- **Proteção dos dados**: pedido de armazenamento persistente ao browser, lembrete de backup (primeiro aos 3 dias, depois a cada 30), backup pela folha de partilha do telemóvel (Drive, email…), **cifrado com palavra-passe** por omissão (AES-256-GCM; com a sincronização ligada usa a frase-passe dela e repõe sem perguntar) e **repor os dados** de antes de importar ou apagar tudo.
- **Dividendos**: valor bruto, imposto retido na fonte e moeda, por ação (aberta ou já vendida), e para onde foi o dinheiro (saldo da corretora, um fundo ou fora da app); total e **retorno total** em cada posição, lista no Histórico e resumo dos últimos 12 meses no Painel.
- **Relatório para o IRS**, por ano — mais-valias: uma linha por cada compra vendida (FIFO), valores em € (câmbio do BCE da data para contas noutra moeda), dias detido, totais de ações/ETFs e cripto (< 365 dias tributada; ≥ 365 dias excluída), imposto estimado à taxa de 28%; **prejuízos de anos anteriores** (indicas o que trazes por usar e a app mostra quanto ainda podes realizar no ano sem saldo tributável e o que passa para o ano seguinte; o ano em curso aparece sempre, para planear as vendas); dividendos em € com o imposto retido no estrangeiro e o imposto adicional estimado; exportação CSV para Excel. No topo do **Histórico**, o cartão **"IRS <ano> · a tributar"** mostra as mais-valias do ano em curso menos os prejuízos trazidos (toca para abrir o relatório); o realizado do Histórico e do diário usa o mesmo câmbio do BCE de cada data, por isso bate com o relatório. É uma ajuda — não substitui o guia da corretora nem um contabilista.
- **Distribuição por setor, país e moeda** no Painel, com aviso de concentração (≥ 40% num setor, país ou fora do euro). As ~1800 ações da base já vêm classificadas; as restantes ganham o país pela bolsa e podes completar ou corrigir o setor e o país à mão.
- **Rentabilidade real** no Painel: ganho total (inclui vendas e dividendos), rentabilidade **por ano (TIR)** que conta com o dia de cada compra e venda, e comparação com o **S&P 500** — o mesmo dinheiro, nas mesmas datas, num ETF em euros (SXR8.DE). Antes de 1 ano mostra a rentabilidade do período (anualizar poucos meses engana).
- **Importar extratos** — o ficheiro é lido só no dispositivo (leitores de .xlsx e .csv próprios, sem bibliotecas externas):
  - **XTB** (Excel exportado da xStation, formato antigo e o de 2026): posições abertas, vendas com a data e o custo de cada compra (prontas para o relatório do IRS) e dividendos com o imposto retido. A conta em euros e a conta em dólares ficam separadas; o **.zip** que a XTB dá com as duas contas pode ser escolhido tal como vem (a app importa um extrato a seguir ao outro) e também se podem escolher vários ficheiros de uma vez. No formato de 2026 lê também os **CFDs** abertos e fechados (cripto, índices, matérias-primas, moedas e ações): direção, volume × tamanho do contrato, margem, alavancagem e o swap já cobrado; a partir da data do extrato, o swap das noites seguintes é estimado pela média cobrada.
  - **Trade Republic** (transações em CSV): reconstrói as posições pelo FIFO, com planos de poupança, comissões e impostos de cada operação, dividendos e juros. O símbolo de cada ação vem do ISIN (base local para os ETFs principais, senão pesquisa do Yahoo). Nomes e IBAN das transferências não são lidos. Se o ficheiro começar depois das primeiras compras, avisa e usa o preço médio da corretora para essas unidades.
  - **Revolut — cripto** (extrato de conta em CSV): compras (incluindo Revolut X), vendas e comissões pelo FIFO; moedas recebidas entram pelo valor no dia em que chegaram (com aviso); envios saem sem contar como venda. Corrige o texto codificado duas vezes e as quantidades que a exportação escreve sem vírgula (usa valor ÷ preço). As moedas ficam ligadas às que já tens na app ou à CoinGecko.
  - Pré-visualização antes de aplicar, não duplica ao importar de novo, pode substituir o que registaste à mão (as outras corretoras e as cripto não mudam; o mesmo ETF noutra bolsa é reconhecido pelo ISIN, sem perder o plano) e dá para desfazer.
- **Bloqueio com PIN** (4 a 8 algarismos, guardado só como hash PBKDF2) e, onde o dispositivo o permite, **impressão digital / Face ID** (WebAuthn). Bloqueia ao abrir e ao voltar à app (logo, 1, 5 ou 15 min), espera progressiva depois de 5 erros e "Esqueci-me do PIN" (apaga os dados do dispositivo; depois repões um backup). É uma proteção contra quem pegue no telemóvel — não cifra os dados.
- **Planos de poupança**: compra mensal de valor fixo numa posição (ex: 100 € de VWCE no dia 2). No dia, o Painel avisa para registar a compra — valor e preço pré-preenchidos, unidades estimadas e editáveis, pagamento com um saldo — ou saltar o mês. A app não compra nada sozinha.
- **Meta**: objetivo de património, valor por mês e rentabilidade estimada (ou a tua TIR); progresso, data estimada para lá chegares, cenários a ±2% e a regra dos 4%.
- **Calculadora de entrada e reforços** (🧮 no cartão da posição e na lista "A seguir"): quanto pôr num ativo com regras simples de investidor — máximo por ação de 5%, 10% ou 15% da carteira (ETF diversificado até sem limite; com alocação alvo, usa o alvo), contando o que já tens; entrada em 3 partes (40/30/30) com os reforços nos suportes do gráfico (médias de 50 e 200 dias, mínimo de 1 ano e mínimos locais; sem suportes, −10% e −20%); stop opcional que tira os reforços abaixo dele e limita a perda a 0,5–2% da carteira. O dinheiro é o saldo por investir das corretoras (o fundo de emergência fica de fora). Mostra unidades, novo preço médio, peso final, distância à média de 200 dias e RSI, e cria alertas nos reforços.
- **Rebalancear**: alocação alvo por ativo (o mesmo ETF em várias corretoras conta junto) e quanto pôr em cada um no próximo investimento para te aproximares do alvo sem vender.
- **Rentabilidade sem a inflação**: o ganho em poder de compra, descontando a inflação de Portugal (IHPC mensal do BCE).
- **Sincronização entre dispositivos** cifrada de ponta a ponta, através do teu Worker da Cloudflare (ver abaixo).
- **Menu simples**, fixo por baixo do "Aurora": **Painel** (património, Hoje, distribuição e os gráficos da carteira), **Posições** (com Investido · Valor atual · Fundo/Cash no topo), **Mercados** (bolsas, pré/pós-mercado, futuros e a lista "A seguir"; uma bolinha avisa quando os EUA estão no pré ou pós-mercado) e **Histórico** (com o Realizado e os dividendos no topo).
- **Estado das bolsas** (em Mercados): as bolsas das tuas ações — aberta, pré-mercado, pós-mercado ou fechada, até quando e quando abre — na tua hora, com a mudança de hora de cada país, feriados principais e meios-dias (o Yahoo corrige o horário do próprio dia). Toca para ver o horário de todas as bolsas.
- **Pré e pós-mercado dos EUA** (como no Investing): fora do horário normal aparece no topo um painel com as tuas ações dos EUA — preço do pré/pós-mercado, variação e quanto mexe em cada posição e no total. Para ETFs europeus do S&P 500 ou do Nasdaq 100 (ex.: VUAA, CSPX, EQQQ) mostra os **futuros** do índice, que indicam como podem abrir. O valor da carteira continua a contar com o preço do horário normal. Fontes: o Yahoo e, como experiência, a CNBC — fica o negócio mais recente das duas (o Yahoo só apanha negócios de algumas bolsas fora de horas). Com o atalho próprio, a CNBC é consultada a cada minuto no pré/pós-mercado e ainda depois do fecho (preço final do pós-mercado); cada linha mostra a hora do último negócio e o painel a hora dos dados. Só contam negócios depois do último fecho, e a variação é sempre face ao fecho atual, como no Investing. A **sessão noturna** dos EUA (Blue Ocean, 20:00–4:00 de Nova Iorque, de domingo a quinta) não vem nas fontes gratuitas: nessas horas o painel avisa e mostra o fecho do pós-mercado (o Investing mostra a sessão noturna com o mesmo ícone 🌙). Tocar na faixa das bolsas mostra, por ação, de onde vem o preço.
- **"Hoje" honesto**: antes de uma bolsa abrir, as fontes dão a variação da sessão anterior — essas ações ficam fora do "Hoje" (com a nota "«Hoje» ainda sem EUA — abre às 14:30" ou "Bolsas fechadas hoje") e o cartão diz de quando é a variação ("ontem +2%", "sex. −1%").
- **Efeito do câmbio**: nas ações cotadas noutra moeda, o resultado aparece separado em **ação** (quanto subiu ou desceu na moeda dela) e **câmbio** (o que a moeda mudou desde as compras, mais as taxas de conversão). No painel, por moeda: câmbio médio das compras vs o de hoje. Usa o preço em moeda estrangeira de cada compra ou, sem ele, o câmbio do BCE nesse dia.
- **A seguir (watchlist)**: ações, ETFs e cripto que ainda não tens — preço ao vivo, variação do dia, pré/pós-mercado, variação desde que começaste a seguir, nota e **preço-alvo** (descer até / subir até) com aviso quando lá chega. "Comprar" abre a nova posição já preenchida e tira o ativo da lista. Sincroniza e entra no backup.
- **Diário de trades**: em cada posição, a **tese** (porque compraste), o **alvo** e o **stop** — com a distância ao preço atual, quanto ganhas face ao que arriscas e, se quiseres, alertas nesses preços. Ao vender, a app mostra o plano e pede uma nota. No Histórico, estatísticas por ano / 12 meses / tudo: taxa de acerto, ganho e perda médios, rácio ganho ÷ perda, profit factor, resultado por trade, tempo médio (ganhos vs perdas), melhor e pior — e avisos como "seguras as perdas mais tempo do que os ganhos" (a partir de 5 vendas).
- **Gráfico de cada ação, ETF e cripto** (📈 no cartão e na lista "A seguir"): 1D por minuto (nos EUA com pré e pós-mercado sombreados e o fecho anterior), 1S e 1M por hora, 6M e 1A por dia, 5A por semana e Máx por mês. **Linha ou velas**, e **indicadores**: médias móveis de 20, 50 e 200, Bandas de Bollinger, volume, RSI e MACD (em painéis por baixo), calculados com o histórico anterior ao período, como nas plataformas. Arrasta o dedo para ver preço, abertura/máximo/mínimo/fecho e o valor de cada indicador; um resumo diz o que os indicadores mostram (ex.: "RSI 28 — sobrevendido · acima da MM200"). Mostra o teu preço médio, as tuas compras e o preço-alvo, e tem um botão para abrir o mesmo ativo no TradingView. O 1D atualiza-se sozinho a cada minuto. Nas cripto, os dados vêm da Binance no par em € (com velas e volume) ou da CoinGecko (só o preço; a versão gratuita dá o último ano).
- **CFDs** (Nova posição → CFD): cripto ou ação/índice, compra ou venda, volume, preço de abertura, alavancagem, margem e swap por noite (em € — o que a corretora mostra — ou em %; avisa se o valor não fizer sentido) e spread (com ele, o CFD é avaliado pelo preço a que a corretora o fecha). A margem pode sair do saldo da corretora em Fundo / Cash e, ao fechar, a margem + o resultado voltam para lá. Dá para editar um CFD (✏️). O cartão mostra o lucro (em % da margem, como na corretora), a exposição e o custo do swap por noite (estimado ou o que registares). No património conta a margem + o lucro; ficam fora do rebalanceamento. Ao fechar, o resultado vai para o Histórico e para o relatório do IRS.
- **Dia a dia**: a cada atualização das cotações a app guarda o dia — o "Hoje", o máximo e o mínimo com as horas (no Painel, por baixo do "Hoje") e o que mais subiu e desceu. Só regista com a app aberta. A Aurora usa isto para responder a "como correu hoje?", "qual foi o pior dia do mês?" ou "quanto recuperei desde o mínimo?".
- **Conversa com a Aurora** (botão ✨ em todos os ecrãs, ou 🤖 Print em Posições): um chat com a IA (Gemini, chave grátis) que conhece a app e — com **📊 Carteira** ligado — a tua carteira, para perguntares "quanto ganhei este ano?", "quanto pago de swap?" ou "como importo o extrato?". Junta prints (📎, Ctrl+V, arrastar ou **Partilhar → Aurora** na galeria, até 4 de cada vez) e diz "regista": se a operação estiver em dois prints, a Aurora junta-os numa só; várias operações vão para a lista de revisão. Também guarda **dinheiro** no Fundo / Cash: um print de um depósito, de juros ou do saldo (ou "pus 500 € no fundo de emergência") mostra para que fundo vai cada movimento, com o saldo antes e depois, cria o fundo se não existir e avisa se parecer repetido; um saldo lido acerta o fundo para esse valor. Escreve "desfaz" para anular a última gravada. As perguntas de texto vão ao Gemini Flash-Lite (responde em segundos) e os prints ao Flash (lê-os melhor); se um falhar ou demorar, tenta o outro. A conversa fica só no dispositivo (sem os prints); as mensagens, os prints e, com 📊 ligado, um resumo da carteira vão para a Google.
- **Assistente IA** (⚙ na conversa, ou ⚙ → Assistente IA): tira um print de uma compra, venda, abertura ou fecho de CFD e a IA preenche o formulário certo — nova posição, reforço (se já tens o ativo nessa corretora), venda ou fecho do CFD. **Nada se grava sem confirmares**; um aviso no topo diz o que foi lido e o que não bate certo (ex.: vendes mais do que tens, a corretora é outra). Duas formas, sem custos:
  - **Gemini (automático)**: com uma chave grátis do Google AI Studio, escolhes o print na app, no Android fazes **Partilhar → Aurora** na galeria e no PC colas o print (**Ctrl+V**) ou arrastas a imagem para o assistente. A chave fica só no dispositivo (fora dos backups e da sincronização). O print vai para a Google — no plano grátis pode ser usado para melhorar os produtos dela — e há um limite diário de pedidos.
  - **A tua app de IA** (Claude, Gemini, ChatGPT…): copias uma vez as instruções da Aurora para um projeto / Gem / GPT; depois envias-lhe o print e ela responde com um link **Abrir na Aurora** (os valores vão depois do `#`, que nunca sai do dispositivo). Se o link não abrir a app, colas a resposta no assistente. Com a sincronização ligada, o que confirmares num dispositivo aparece nos outros; se o link abrir num browser onde a Aurora está vazia e sem sincronização, a app avisa.
  - **Várias operações e enganos**: se o print tiver várias operações, aparecem numa lista para rever uma a uma ou todas por ordem, com "Desfazer" do que gravaste ali; uma só abre logo o formulário e o aviso de gravado traz **Desfazer**. Se a operação já estiver registada (mesmo ativo, quantidade, data e preço), a app avisa que parece repetida.
  - **Perguntas sobre a carteira**: "Partilhar resumo" envia para a app de IA um resumo em texto (posições, CFDs, saldos, vendas e dividendos) para perguntares "quanto ganhei este ano?" ou "e se a ação X cair 10%?".
- **Alertas de preço** com notificações.
- **Gráfico da evolução do património** (1M / 3M / 1A / Tudo).
- Funciona offline com os últimos dados (service worker).

## Usar

A app usa módulos ES, por isso tem de ser servida por HTTP (não abre com duplo clique no ficheiro).

- **GitHub Pages**: *Settings → Pages → Deploy from a branch →* `main` / `(root)`.
- **Localmente**:
  ```bash
  npm start            # ou: python3 -m http.server 5173
  ```
  Depois abre <http://localhost:5173>.

### Worker da Cloudflare: cotações fiáveis + sincronização (recomendado)

Um único Worker grátis na Cloudflare, criado com 1 clique — [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/CipherVault-PT/SelfFinancialManager/tree/main/worker) (detalhes em [`worker/README.md`](worker/README.md) ou, na app, **⚙ → Sincronização → Como criar**):

- **Cotações**: o Yahoo não permite pedidos diretos do browser; com o teu Worker todas as ações ficam ao vivo de forma fiável. Sem ele, a app usa intermediários públicos (allorigins, corsproxy, codetabs), que às vezes falham.
- **Sincronização**: os mesmos dados no telemóvel e no computador, automaticamente. Os dados vão **cifrados no dispositivo** com a tua frase-passe (AES-256-GCM, PBKDF2) — nem a Cloudflare os consegue ler. Se mudares dados nos dois lados ao mesmo tempo, a app pergunta qual versão manter.

## Estrutura

```
index.html              estrutura da página
css/styles.css          estilos
manifest.webmanifest    PWA
sw.js                   service worker (offline)
icons/                  ícones da app
js/
  main.js               arranque, eventos e atualizações automáticas
  config.js             constantes (corretoras, moedas, cores, intervalos)
  store.js              estado, gravação, migração de dados antigos, importar/exportar, desfazer
  backup.js             lembrete de backup, cifra do backup, armazenamento persistente, guardar ficheiro
  lock.js               bloqueio: PIN (PBKDF2), tentativas, impressão digital/Face ID (WebAuthn)
  format.js             formatação de valores, datas e números
  fx.js                 câmbio e conversões
  calc.js               cálculos de posições, P/L, taxas e totais
  cash.js               dinheiro entre vendas, compras e fundos/saldos das corretoras
  history.js            histórico diário do património (em EUR)
  dividends.js          dividendos (registo, totais por posição, estatísticas)
  allocation.js         distribuição por setor, país e moeda; concentração
  performance.js        rentabilidade: TIR (XIRR) e comparação com o S&P 500
  inflation.js          inflação de Portugal (IHPC do BCE) e rentabilidade real
  markets.js            horário das bolsas, feriados, fusos horários e pré/pós-mercado
  watchlist.js          lista "A seguir": cotação, alvo e avisos
  journal.js            diário de trades: dias na carteira, estatísticas e observações
  indicators.js         indicadores técnicos: médias móveis, Bollinger, RSI, MACD
  fxeffect.js           efeito do câmbio: separa o resultado em ação e câmbio
  plans.js              planos de poupança mensais
  goals.js              metas: projeção com juros compostos, regra dos 4%
  rebalance.js          alocação alvo e sugestão de onde investir
  sizing.js             calculadora de entrada: tamanho da posição, reforços em suportes e risco no stop
  ai/                   assistente IA: ticket.js (operações lidas de um print: link "#ia?…", texto ou JSON; operações repetidas), money.js (dinheiro lido para o Fundo / Cash), gemini.js (pedido ao Gemini, com novas tentativas), chat.js (conversa), guide.js (o que a IA sabe da app), digest.js (resumo da carteira)
  import/               extratos: xlsx.js e csv.js (leitores), xtb.js (XTB), tr.js (Trade Republic), revolut.js (cripto da Revolut), apply.js (pré-visualizar e aplicar)
  tax.js                relatório IRS: mais-valias FIFO e dividendos (câmbio histórico, resumo anual, CSV)
  alerts.js             alertas de preço
  net.js                pedidos com timeout e concorrência limitada
  stocks.js             pesquisa e símbolos da base de ações
  data/stocks.js        base local de ações e ETFs (símbolo Yahoo único)
  data/stocks-world.js  restantes ações dos EUA e da Europa (gerado a partir das listas dos índices)
  data/classification.js setores, países e classificação das ações europeias e temáticas
  quotes/               cotações: crypto.js, stocks.js, chart.js (gráficos) e index.js (orquestração)
  ui/                   render, modais, formulário de entradas, tema, fundo animado, conversa com a Aurora (chat.js, md.js) e operações e dinheiro lidos pela IA (ai-ops.js, money-ops.js) e a calculadora de entrada (modal-sizing.js)
  pwa.js                instalação e service worker
  sync/                 sincronização: crypto.js (cifra) e engine.js (enviar, receber, conflitos)
worker/                 Cloudflare Worker (cotações + cofre cifrado) + wrangler.jsonc para o botão "Deploy to Cloudflare"
tests/                  testes (node --test)
```

## Ideias

Ideias faladas mas ainda por fazer (ou postas de parte) estão em [`IDEIAS.md`](IDEIAS.md).

## Testes

```bash
npm test
```

Os testes cobrem os cálculos (taxas, conversões, P/L, vendas FIFO, alertas, histórico), o relatório IRS, os dividendos, a rentabilidade (TIR e comparação com o índice), a importação de extratos (Excel gerado nos testes), o PIN do bloqueio, o destino do dinheiro das vendas e compras, as transferências, os planos de poupança, as metas, o rebalanceamento, a calculadora de entrada e reforços, a inflação, a sincronização (dois dispositivos contra o Worker com um cofre simulado), a distribuição (incluindo que todas as ações da base têm setor e país), os backups (incluindo os cifrados: palavra errada, ficheiro adulterado), o horário das bolsas (feriados, mudança de hora, pré/pós-mercado), a lista "A seguir", o diário de trades, a migração dos dados da versão anterior, os parsers das APIs com respostas simuladas, a base de ações e o Worker.
