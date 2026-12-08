import { test } from 'node:test';
import assert from 'node:assert/strict';
import { state } from '../js/store.js';
import { toNum, toDate, toPlatform, normalize, parseTickets, ticketLink, findOpen, findDuplicate, aiInstructions } from '../js/ai/ticket.js';
import { geminiBody, parseGemini, readPrint, geminiError, cleanKey, pickFlash, checkGeminiKey, askGemini, DEFAULT_MODEL, LITE_MODEL, THINKING } from '../js/ai/gemini.js';
import { portfolioDigest } from '../js/ai/digest.js';
import { reset, lot } from './helpers.js';

const TODAY = '2026-03-10';
const APP = 'https://exemplo.test/aurora/';

test('números escritos de qualquer forma', () => {
  assert.equal(toNum('1536.715'), 1536.715);
  assert.equal(toNum('1.536,715'), 1536.715);
  assert.equal(toNum('1,536.715'), 1536.715);
  assert.equal(toNum('3,38 €'), 3.38);
  assert.equal(toNum('-12,5'), -12.5);
  assert.equal(toNum('1.234.567'), 1234567);
  assert.equal(toNum(42), 42);
  assert.ok(Number.isNaN(toNum('abc')));
  assert.ok(Number.isNaN(toNum('')));
});

test('datas: AAAA-MM-DD ou DD/MM/AAAA, nunca no futuro', () => {
  assert.equal(toDate('2026-03-01', TODAY), '2026-03-01');
  assert.equal(toDate('05/02/2026', TODAY), '2026-02-05');
  assert.equal(toDate('2026-3-9 14:02', TODAY), '2026-03-09');
  assert.equal(toDate('2026-04-01', TODAY), undefined);
  assert.equal(toDate('2026-13-01', TODAY), undefined);
  assert.equal(toDate('ontem', TODAY), undefined);
});

test('corretoras', () => {
  assert.equal(toPlatform('xStation 5'), 'XTB');
  assert.equal(toPlatform('Trade Republic'), 'Trade Republic');
  assert.equal(toPlatform('REVOLUT'), 'Revolut');
  assert.equal(toPlatform('Corretora Z'), 'Outra');
  assert.equal(toPlatform(''), undefined);
});

test('resposta de uma IA com o link duas vezes (clicável e em bloco de código) dá uma só operação', () => {
  const link = `${APP}#ia?op=abrir&tipo=acao&nome=Empresa%20ZZ&simbolo=ZZAA.US&qtd=12&preco=101.5&moeda=USD&total=1050.3&conta=EUR&data=2026-03-02&corretora=XTB`;
  const reply = `Aqui está:\n\n[Abrir na Aurora](${link})\n\n\`\`\`\n${link}\n\`\`\`\nCompra de 12 ZZAA a 101,50 $.`;
  const [t, ...rest] = parseTickets(reply, TODAY);
  assert.equal(rest.length, 0);
  assert.deepEqual(t, {
    op: 'abrir', tipo: 'acao', nome: 'Empresa ZZ', simbolo: 'ZZAA.US', qtd: 12, preco: 101.5, moeda: 'USD', total: 1050.3,
    conta: 'EUR', data: '2026-03-02', corretora: 'XTB',
  });
});

test('JSON (lista ou { operacoes }), linhas soltas e chaves em inglês', () => {
  const json = parseTickets('```json\n{"operacoes":[{"op":"fechar","tipo":"cripto","simbolo":"ZZC","qtd":"0,5","preco":"2000"},{"op":"abrir","tipo":"cripto","simbolo":"ZZD","qtd":3,"preco":1}]}\n```', TODAY);
  assert.equal(json.length, 2);
  assert.deepEqual([json[0].op, json[0].qtd, json[1].simbolo], ['fechar', 0.5, 'ZZD']);
  const line = parseTickets('op=venda&type=stock&ticker=ZZB&quantity=4&price=10&broker=Revolut', TODAY);
  assert.deepEqual(line, [{ op: 'fechar', tipo: 'acao', simbolo: 'ZZB', qtd: 4, preco: 10, corretora: 'Revolut' }]);
  assert.deepEqual(parseTickets('nada para ver aqui', TODAY), []);
  assert.deepEqual(parseTickets('#ia?tipo=acao&simbolo=ZZB', TODAY), [], 'sem op não é operação');
});

test('CFD: alavancagem 1:5, direção e "op=venda" sem lado quer dizer abrir a vender', () => {
  const [a] = parseTickets('#ia?op=abrir&tipo=cfd&simbolo=ZZIDX&lado=venda&alav=1:5&margem=200&swap=0.4&qtd=0.1&preco=5000', TODAY);
  assert.deepEqual([a.lado, a.alav, a.margem, a.swap], ['sell', 5, 200, 0.4]);
  const [b] = parseTickets('#ia?op=venda&tipo=cfd&simbolo=ZZIDX&qtd=1&preco=10', TODAY);
  assert.deepEqual([b.op, b.lado], ['abrir', 'sell']);
  const [c] = parseTickets('#ia?op=fechar&simbolo=ZZIDX&margem=100&resultado=-12.40', TODAY);
  assert.deepEqual([c.tipo, c.lado, c.resultado], ['cfd', 'buy', -12.4]);
});

test('texto que vem de fora não leva HTML', () => {
  const t = normalize({ op: 'abrir', nome: '<img src=x onerror=alert(1)>ZZ', simbolo: 'ZZ<b>', nota: 'a\u0007b' }, TODAY);
  assert.ok(!/[<>]/.test(t.nome + t.simbolo + t.nota));
});

test('o link gerado lê-se de volta igual', () => {
  const t = { op: 'abrir', tipo: 'cfd', lado: 'sell', nome: 'S&P ZZ', simbolo: 'ZZ500', qtd: 0.2, preco: 6000.5, alav: 20, data: '2026-03-01' };
  assert.deepEqual(parseTickets(ticketLink(t, APP), TODAY), [t]);
});

test('encontra a posição aberta: símbolo com sufixo da corretora, corretora, direção do CFD e nome', () => {
  const positions = [
    { id: 'a', kind: 'stock', platform: 'Trade Republic', name: 'Empresa ZZ', symbol: 'ZZAA', quoteSymbol: 'ZZAA', lots: [lot(5, 400)] },
    { id: 'b', kind: 'stock', platform: 'XTB', name: 'Empresa ZZ', symbol: 'ZZAA', quoteSymbol: 'ZZAA', lots: [lot(12, 900)] },
    { id: 'c', kind: 'cfd', side: 'buy', platform: 'XTB', name: 'Moeda ZZ', symbol: 'ZZC', coingeckoId: 'zz-coin', lots: [lot(2, 500)] },
    { id: 'd', kind: 'cfd', side: 'sell', platform: 'XTB', name: 'Moeda ZZ', symbol: 'ZZC', coingeckoId: 'zz-coin', lots: [lot(1, 300)] },
    { id: 'e', kind: 'crypto', platform: 'Revolut', name: 'Moeda ZZ', symbol: 'ZZC', coingeckoId: 'zz-coin', lots: [lot(3, 90)] },
  ];
  const find = t => findOpen(t, positions)?.id;
  assert.equal(find({ tipo: 'acao', simbolo: 'ZZAA.US', corretora: 'XTB' }), 'b');
  assert.equal(find({ tipo: 'acao', simbolo: 'ZZAA', corretora: 'Trade Republic' }), 'a');
  assert.equal(find({ tipo: 'acao', simbolo: 'ZZAA', qtd: 5 }), 'a', 'sem corretora: a quantidade desempata');
  assert.equal(find({ tipo: 'cfd', lado: 'sell', nome: 'moeda zz' }), 'd');
  assert.equal(find({ tipo: 'cfd', lado: 'buy', simbolo: 'ZZC' }), 'c');
  assert.equal(find({ tipo: 'cripto', simbolo: 'ZZC' }), 'e');
  assert.equal(find({ simbolo: 'ZZC' }), 'e', 'sem tipo não apanha CFDs');
  assert.equal(find({ tipo: 'acao', simbolo: 'ZZQ' }), undefined);
});

test('operação já registada: mesmo ativo, quantidade, data e preço', () => {
  const positions = [
    { id: 'a', kind: 'stock', platform: 'XTB', name: 'Empresa ZZ', symbol: 'ZZAA', quoteSymbol: 'ZZAA', lots: [lot(10, 123, { priceQ: 12.3, priceCur: 'USD', date: '2026-03-02' })] },
    { id: 'c', kind: 'cfd', side: 'buy', platform: 'XTB', name: 'Índice ZZ', symbol: 'ZZIX', lots: [lot(20, 500, { priceQ: 5000, priceCur: 'USD', date: '2026-03-03' })] },
  ];
  const closed = [
    { id: 's', kind: 'crypto', platform: 'Revolut', name: 'Moeda ZZ', symbol: 'ZZC', lots: [lot(2, 60, { date: '2026-01-05' })], exitPrice: 40, proceeds: 79.5, closedAt: '2026-03-04' },
  ];
  const st = { positions, closed }, dup = t => findDuplicate(t, st)?.item.id ?? null;
  const buy = { op: 'abrir', tipo: 'acao', simbolo: 'ZZAA.US', qtd: 10, preco: 12.3, data: '2026-03-02' };
  assert.equal(dup(buy), 'a');
  assert.equal(dup({ ...buy, preco: 12.31 }), 'a', 'arredondamentos do print contam como iguais');
  assert.equal(dup({ ...buy, data: '2026-03-05' }), null, 'outro dia é outra compra');
  assert.equal(dup({ ...buy, qtd: 11 }), null);
  assert.equal(dup({ ...buy, preco: 13 }), null);
  assert.equal(dup({ op: 'abrir', tipo: 'acao', simbolo: 'ZZAA', qtd: 10 }), null, 'só a quantidade não chega');
  assert.equal(dup({ op: 'abrir', tipo: 'acao', simbolo: 'ZZAA', qtd: 10, total: 123 }), 'a');
  assert.equal(dup({ op: 'abrir', tipo: 'cfd', lado: 'buy', simbolo: 'ZZIX', qtd: 0.2, preco: 5000, data: '2026-03-03' }), 'c', 'CFD em lotes: data e preço');
  assert.equal(dup({ op: 'abrir', tipo: 'cfd', lado: 'sell', simbolo: 'ZZIX', qtd: 0.2, preco: 5000, data: '2026-03-03' }), null, 'outro lado');
  assert.equal(dup({ op: 'fechar', tipo: 'cripto', simbolo: 'ZZC', qtd: 2, preco: 40, data: '2026-03-04' }), 's');
  assert.equal(dup({ op: 'fechar', tipo: 'cripto', simbolo: 'ZZC', qtd: 2, total: 79.5, data: '2026-03-04' }), 's');
  assert.equal(dup({ op: 'fechar', tipo: 'cripto', simbolo: 'ZZC', qtd: 1, preco: 40, data: '2026-03-04' }), null);
  assert.equal(dup({ op: 'abrir', tipo: 'cripto', simbolo: 'ZZC', qtd: 2, total: 60, data: '2026-01-05' }), 's', 'a compra de algo já vendido também conta');
});

test('as instruções para a IA levam o endereço da app e os campos', () => {
  const s = aiInstructions(APP);
  assert.ok(s.includes(`${APP}#ia?op=abrir`));
  for (const k of ['op:', 'tipo:', 'qtd:', 'preco:', 'alav', 'swappago', '# Aurora — resumo da carteira']) assert.ok(s.includes(k), k);
});

/* ---------- Gemini ---------- */

const reply = obj => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] });

test('Gemini: o pedido leva a imagem e o esquema JSON', () => {
  const b = geminiBody('QUJD', 'image/jpeg', TODAY);
  assert.deepEqual(b.contents[0].parts[0], { inlineData: { mimeType: 'image/jpeg', data: 'QUJD' } });
  assert.equal(b.generationConfig.responseMimeType, 'application/json');
  assert.ok(b.generationConfig.responseSchema.properties.operacoes.items.properties.qtd);
  assert.ok(b.systemInstruction.parts[0].text.includes(TODAY));
});

test('Gemini: resposta → operações normalizadas e o que faltou', () => {
  const r = parseGemini(reply({ operacoes: [{ op: 'abrir', tipo: 'acao', simbolo: 'ZZB', qtd: 2, preco: 50, corretora: 'XTB' }, { op: 'abrir', tipo: 'acao' }], falta: 'a data não aparece' }), TODAY);
  assert.deepEqual(r.tickets, [{ op: 'abrir', tipo: 'acao', simbolo: 'ZZB', qtd: 2, preco: 50, corretora: 'XTB' }]);
  assert.equal(r.missing, 'a data não aparece');
  assert.throws(() => parseGemini({ promptFeedback: { blockReason: 'OTHER' } }), /recusou/);
  assert.throws(() => parseGemini({ candidates: [] }), /não devolveu/);
});

test('Gemini: chama a API com a chave no cabeçalho e traduz os erros', async () => {
  let seen;
  const ok = await readPrint('QUJD', 'image/png', {
    key: 'chave-de-teste-123456789', model: 'modelo-zz', today: TODAY,
    fetchImpl: async (url, init) => { seen = { url, init }; return new Response(JSON.stringify(reply({ operacoes: [{ op: 'fechar', tipo: 'cripto', simbolo: 'ZZC', qtd: 1 }] }))); },
  });
  assert.equal(seen.url, 'https://generativelanguage.googleapis.com/v1beta/models/modelo-zz:generateContent');
  assert.equal(seen.init.headers['x-goog-api-key'], 'chave-de-teste-123456789');
  assert.ok(!seen.url.includes('chave-de-teste'), 'a chave não vai no endereço');
  assert.equal(ok.tickets[0].simbolo, 'ZZC');

  const fail = (status, body) => readPrint('QUJD', 'image/png', { key: 'k'.repeat(30), today: TODAY, fetchImpl: async () => new Response(JSON.stringify(body), { status }) });
  await assert.rejects(fail(429, { error: { message: 'Resource exhausted' } }), /limite grátis/);
  await assert.rejects(fail(400, { error: { message: 'API key not valid. Please pass a valid API key.' } }), /não é válida/);
  await assert.rejects(fail(404, { error: { message: 'not found' } }), new RegExp(DEFAULT_MODEL));
  await assert.rejects(readPrint('QUJD', 'image/png', { key: 'k'.repeat(30), fetchImpl: async () => { throw new TypeError('Failed to fetch'); } }), /Sem ligação/);
  await assert.rejects(readPrint('QUJD', 'image/png', { key: '' }), /Falta a chave/);
  assert.match(geminiError(503, null), /problemas/);
});

test('Gemini sobrecarregado: tenta outra vez sem o esquema e depois com o Flash-Lite', async () => {
  const run = (statuses, model = 'modelo-zz') => {
    const calls = [], said = [];
    const p = readPrint('QUJD', 'image/png', {
      key: 'k'.repeat(30), model, today: TODAY, wait: async () => {}, onRetry: m => said.push(m),
      fetchImpl: async (url, init) => {
        const status = statuses[calls.length] ?? 200;
        calls.push({ model: url.split('/').pop().split(':')[0], schema: !!JSON.parse(init.body).generationConfig.responseSchema });
        return status === 200
          ? new Response(JSON.stringify(reply({ operacoes: [{ op: 'abrir', tipo: 'acao', simbolo: 'ZZD', qtd: 3 }] })))
          : new Response(JSON.stringify({ error: { message: status === 429 ? 'Resource exhausted' : 'The model is overloaded.' } }), { status });
      },
    });
    return { p, calls, said };
  };

  let r = run([503]);
  assert.equal((await r.p).tickets[0].simbolo, 'ZZD');
  assert.deepEqual(r.calls, [{ model: 'modelo-zz', schema: true }, { model: 'modelo-zz', schema: false }]);
  assert.equal(r.said.length, 1);

  r = run([500, 503]);
  assert.equal((await r.p).tickets[0].simbolo, 'ZZD');
  assert.deepEqual(r.calls.map(c => c.model), ['modelo-zz', 'modelo-zz', LITE_MODEL]);

  r = run([429]);
  assert.equal((await r.p).tickets[0].simbolo, 'ZZD');
  assert.deepEqual(r.calls.map(c => c.model), ['modelo-zz', LITE_MODEL]);

  r = run([503, 503, 503]);
  await assert.rejects(r.p, /problemas \(503: The model is overloaded\.\)/);
  assert.equal(r.calls.length, 3);

  r = run([503, 503], LITE_MODEL);
  await assert.rejects(r.p, /503/);
  assert.equal(r.calls.length, 2, 'já no Flash-Lite: não repete');

  r = run([400]);
  await assert.rejects(r.p, /erro \(400\)/);
  assert.equal(r.calls.length, 1, 'erros do pedido não se repetem');
});

test('Gemini: raciocínio limitado no Flash, lento passa ao Flash-Lite, e dá para parar', async () => {
  const ok = () => new Response(JSON.stringify(reply({ operacoes: [] })));
  const hang = (url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('abortado'), { name: 'AbortError' }))));
  const body = schema => ({ contents: [], generationConfig: { responseMimeType: 'application/json', ...(schema && { responseSchema: {} }) } });
  const base = { key: 'k'.repeat(30), model: 'modelo-zz', wait: async () => {} };

  const record = list => async (url, init) => { list.push(JSON.parse(init.body).generationConfig.thinkingConfig ?? null); return ok(); };
  let seen = [];
  await askGemini(body, { ...base, model: 'modelo-t1', fetchImpl: record(seen) });
  assert.deepEqual(seen, [THINKING[0]]);

  seen = [];
  const picky = refuse => async (url, init) => {
    const t = JSON.parse(init.body).generationConfig.thinkingConfig;
    seen.push(t ?? null);
    return t && refuse(t) ? new Response(JSON.stringify({ error: { message: `Unknown name "${Object.keys(t)[0]}"` } }), { status: 400 }) : ok();
  };
  await askGemini(body, { ...base, model: 'modelo-t2', fetchImpl: picky(t => t.thinkingLevel) });
  await askGemini(body, { ...base, model: 'modelo-t2', fetchImpl: picky(t => t.thinkingLevel) });
  assert.deepEqual(seen, [THINKING[0], THINKING[1], THINKING[1]], 'Gemini 2.5: passa ao orçamento e lembra-se');

  seen = [];
  await askGemini(body, { ...base, model: 'modelo-t3', fetchImpl: picky(() => true) });
  assert.deepEqual(seen, [THINKING[0], THINKING[1], null], 'se o modelo não aceitar o limite, segue sem ele');

  seen = [];
  await askGemini(body, { ...base, model: LITE_MODEL, fetchImpl: record(seen) });
  assert.deepEqual(seen, [null], 'o Flash-Lite não pensa');

  const urls = [], said = [];
  await askGemini(body, { ...base, timeout: 20, onRetry: m => said.push(m), fetchImpl: (url, init) => { urls.push(url); return urls.length === 1 ? hang(url, init) : ok(); } });
  assert.ok(urls[1].includes(LITE_MODEL));
  assert.match(said[0], /lento/);
  await assert.rejects(askGemini(body, { ...base, timeout: 20, fetchImpl: hang }), /demorou demasiado/);

  urls.length = 0;
  await assert.rejects(askGemini(body, { ...base, model: LITE_MODEL, backup: 'modelo-zz', timeout: 20, fetchImpl: (url, init) => { urls.push(url); return hang(url, init); } }), /demorou/);
  assert.equal(urls.length, 1, 'o Flash-Lite lento não passa a um modelo mais lento');
  urls.length = 0;
  await askGemini(body, {
    ...base, model: LITE_MODEL, backup: 'modelo-zz', onRetry: m => said.push(m),
    fetchImpl: async url => { urls.push(url); return urls.length === 1 ? new Response('{}', { status: 429 }) : ok(); },
  });
  assert.ok(urls[1].includes('modelo-zz:'), 'sem quota no Flash-Lite, usa o Flash');
  assert.match(said.at(-1), /modelo-zz/);
  urls.length = 0;
  await askGemini(body, { ...base, model: LITE_MODEL, backup: 'modelo-zz', fetchImpl: async url => { urls.push(url); return urls.length === 1 ? new Response('{}', { status: 404 }) : ok(); } });
  assert.ok(urls[1].includes('modelo-zz:'), 'o Flash-Lite deixou de existir: usa o Flash');

  const ctl = new AbortController();
  const p = askGemini(body, { ...base, signal: ctl.signal, fetchImpl: hang });
  ctl.abort();
  await assert.rejects(p, e => e.cancelled === true);
});

test('chave colada: sem espaços nem caracteres invisíveis; com texto à volta fica só a chave', () => {
  const key = `AIza${'x'.repeat(35)}`;
  assert.equal(cleanKey(` ${key}\n`), key);
  assert.equal(cleanKey(`\u200b${key}\ufeff`), key);
  assert.equal(cleanKey(`Chave de API: ${key} (Default Gemini Project)`), key);
  assert.equal(cleanKey('outro-formato.de.chave_123456789'), 'outro-formato.de.chave_123456789');
});

test('escolhe o Flash mais recente quando o modelo configurado não existe', () => {
  const m = (name, gen = true) => ({ name: `models/${name}`, supportedGenerationMethods: gen ? ['generateContent'] : ['embedContent'] });
  assert.equal(pickFlash([m('gemini-2.0-flash'), m(DEFAULT_MODEL)]), DEFAULT_MODEL);
  assert.equal(pickFlash([m('gemini-2.0-flash'), m('gemini-2.5-flash'), m('gemini-2.5-flash-lite'), m('gemini-3.0-flash-image'), m('gemini-2.5-pro')]), 'gemini-2.5-flash');
  assert.equal(pickFlash([m('gemini-9-flash-preview'), m('gemini-2.0-flash')]), 'gemini-2.0-flash', 'estável antes de preview');
  assert.equal(pickFlash([m('gemini-9-flash-preview')]), 'gemini-9-flash-preview');
  assert.equal(pickFlash([m('text-embedding', false), m('gemini-2.5-pro')]), null);
});

test('confirmar a chave: modelo existe, modelo em falta (escolhe da lista), chave errada, sem ligação', async () => {
  const key = `AIza${'y'.repeat(35)}`;
  const api = routes => async url => {
    for (const [match, status, body] of routes) if (String(url).includes(match)) return new Response(JSON.stringify(body), { status });
    throw new Error(`inesperado: ${url}`);
  };
  assert.deepEqual(await checkGeminiKey(key, { model: 'modelo-zz', fetchImpl: api([['/models/modelo-zz', 200, { name: 'models/modelo-zz' }]]) }), { ok: true, model: 'modelo-zz' });
  const list = { models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }] };
  assert.deepEqual(await checkGeminiKey(key, { model: 'modelo-zz', fetchImpl: api([['/models/modelo-zz', 404, {}], ['?pageSize', 200, list]]) }), { ok: true, model: 'gemini-2.5-flash' });
  const bad = await checkGeminiKey(key, { model: 'modelo-zz', fetchImpl: api([['/models/modelo-zz', 400, { error: { message: 'API key not valid. Please pass a valid API key.' } }]]) });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /não é válida/);
  assert.deepEqual(await checkGeminiKey(key, { fetchImpl: async () => { throw new TypeError('Failed to fetch'); } }), { ok: null });
});

/* ---------- resumo da carteira ---------- */

test('resumo da carteira para a IA: totais, posições, CFDs, dinheiro e vendas, sem buracos', () => {
  reset();
  state.positions = [
    { id: 's1', kind: 'stock', platform: 'XTB', currency: 'EUR', name: 'Empresa ZZ', symbol: 'ZZAA', quoteSymbol: 'ZZAA', quoteCur: 'USD', manualPrice: 110, lots: [lot(10, 800, { priceQ: 100, priceCur: 'USD' })] },
    { id: 'f1', kind: 'cfd', platform: 'XTB', currency: 'EUR', name: 'Moeda ZZ', symbol: 'ZZC', coingeckoId: 'zz-coin', quoteCur: 'USD', side: 'sell', leverage: 2, swapPct: 0.05, lots: [lot(2, 800, { priceQ: 1000, priceCur: 'USD', date: '2026-03-01' })] },
  ];
  state.cache.prices['zz-coin'] = { usd: 900, ts: Date.now() };
  state.cash = [{ id: 'c1', label: 'Saldo XTB', platform: 'XTB', currency: 'EUR', broker: true, entries: [{ amount: 150, kind: 'deposit' }] }];
  state.closed = [{ id: 'v1', kind: 'stock', platform: 'Revolut', currency: 'EUR', name: 'Outra ZZ', symbol: 'ZZB', lots: [lot(1, 100)], proceeds: 130, closedAt: '2026-02-01' }];
  const md = portfolioDigest({ cur: 'EUR', today: TODAY });
  for (const k of ['# Aurora — resumo da carteira', '## Posições abertas', '## CFDs abertos', '## Dinheiro', '## Vendas e fechos', 'Empresa ZZ (ZZAA)', 'Moeda ZZ (ZZC)', 'Venda', '1:2', 'Outra ZZ (ZZB)', 'Realizado em 2026: +30,00']) {
    assert.ok(md.includes(k), k);
  }
  assert.ok(!/undefined|NaN|null/.test(md), md);
});
