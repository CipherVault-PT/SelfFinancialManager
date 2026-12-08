import test from 'node:test';
import assert from 'node:assert/strict';
import { chatContents, chatBody, parseChat, sendChat, CHAT_SCHEMA } from '../js/ai/chat.js';
import { LITE_MODEL } from '../js/ai/gemini.js';
import { md } from '../js/ui/md.js';
import { forgetEverything } from '../js/lock.js';
import { wipe, CHAT_KEY } from '../js/store.js';

const TODAY = '2026-03-10';
const IMG = { data: 'QUJD', mime: 'image/jpeg' };
const reply = obj => ({ candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }] });

test('chat: o pedido leva o guia, o resumo da carteira e a data', () => {
  const b = chatBody([{ role: 'user', text: 'Olá' }], { today: TODAY, digest: '# Aurora — resumo da carteira\nZZQ 3 un.' });
  const sys = b.systemInstruction.parts[0].text;
  for (const k of [TODAY, '# GUIA DA APP', 'Reforçar', '# RESUMO DA CARTEIRA', 'ZZQ 3 un.', 'junta-os numa só operação', 'na dúvida, acao']) assert.ok(sys.includes(k), k);
  assert.equal(b.generationConfig.responseSchema, CHAT_SCHEMA);
  assert.equal(chatBody([{ role: 'user', text: 'x' }], { schema: false }).generationConfig.responseSchema, undefined);
  assert.ok(chatBody([{ role: 'user', text: 'x' }]).systemInstruction.parts[0].text.includes('não partilhou a carteira'));
});

test('chat: as imagens só seguem nas últimas perguntas e os papéis alternam', () => {
  const h = [
    { role: 'model', text: 'boas-vindas' },
    ...Array.from({ length: 5 }, (_, i) => [{ role: 'user', text: `p${i}`, images: [IMG] }, { role: 'model', text: `r${i}`, raw: `{"texto":"r${i}"}` }]).flat(),
    { role: 'user', text: 'falhou' },
    { role: 'user', text: '', images: [IMG, IMG] },
  ];
  const c = chatContents(h);
  assert.equal(c[0].role, 'user', 'começa sempre por uma pergunta');
  for (let i = 1; i < c.length; i++) assert.notEqual(c[i].role, c[i - 1].role);
  const imgs = c.map(x => x.parts.filter(p => p.inlineData).length);
  assert.deepEqual(imgs, [0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 2], 'só as últimas 4 perguntas levam prints');
  assert.match(c[0].parts.at(-1).text, /1 print\(s\) enviado\(s\) antes/);
  assert.deepEqual(c.at(-1).parts.map(p => p.text ?? 'img'), ['falhou', 'img', 'img', '(só prints)'], 'a pergunta sem resposta junta-se à seguinte');
  assert.equal(c[1].parts[0].text, '{"texto":"r0"}');
  const stored = chatContents([{ role: 'user', text: 'antes', nImages: 2 }]);
  assert.match(stored[0].parts[0].text, /2 print\(s\) enviado\(s\) antes/, 'depois de reabrir a app os prints já não existem');
});

test('chat: resposta com texto e operações, JSON em bloco de código ou texto solto', () => {
  const r = parseChat(reply({ texto: 'Li uma compra.', operacoes: [{ op: 'abrir', tipo: 'acao', simbolo: 'ZZQ', qtd: 3, preco: 10, data: '2026-03-02' }, { op: 'abrir' }] }), TODAY);
  assert.equal(r.text, 'Li uma compra.');
  assert.deepEqual(r.tickets.map(t => [t.op, t.simbolo, t.qtd]), [['abrir', 'ZZQ', 3]]);
  assert.equal(parseChat(reply('```json\n{"texto":"ok","operacoes":[]}\n```')).text, 'ok');
  const loose = parseChat(reply('Aqui está: https://exemplo.test/#ia?op=fechar&tipo=cripto&simbolo=ZZC&qtd=1'), TODAY);
  assert.equal(loose.tickets[0].simbolo, 'ZZC');
  assert.match(loose.text, /Aqui está/);
  assert.throws(() => parseChat({ candidates: [{ finishReason: 'SAFETY' }] }), /recusou/);
  assert.throws(() => parseChat({ candidates: [] }), /não devolveu/);
});

test('chat: envia a conversa ao Gemini e devolve a resposta', async () => {
  let body;
  const r = await sendChat([{ role: 'user', text: 'Regista', images: [IMG] }], {
    key: 'k'.repeat(30), model: 'modelo-zz', today: TODAY, digest: 'RESUMO-ZZ',
    fetchImpl: async (url, init) => { body = JSON.parse(init.body); return new Response(JSON.stringify(reply({ texto: 'Feito', operacoes: [{ op: 'fechar', tipo: 'cripto', simbolo: 'ZZC', qtd: 2 }] }))); },
  });
  assert.equal(r.text, 'Feito');
  assert.equal(r.tickets[0].qtd, 2);
  assert.ok(body.systemInstruction.parts[0].text.includes('RESUMO-ZZ'));
  assert.equal(body.contents[0].parts[0].inlineData.data, 'QUJD');
  await assert.rejects(sendChat([{ role: 'user', text: 'x' }], { key: '' }), /Falta a chave/);
});

test('chat: perguntas de texto vão ao Flash-Lite; com prints, ao Flash', async () => {
  const models = [];
  const opts = { key: 'k'.repeat(30), model: 'modelo-zz', today: TODAY, fetchImpl: async url => { models.push(url.split('/').pop().split(':')[0]); return new Response(JSON.stringify(reply({ texto: 'ok' }))); } };
  await sendChat([{ role: 'user', text: 'Quanto ganhei este ano?' }], opts);
  await sendChat([{ role: 'user', text: 'Regista', images: [IMG] }], opts);
  await sendChat([{ role: 'user', text: 'Regista', images: [IMG] }, { role: 'model', text: 'Feito' }, { role: 'user', text: 'E quanto ganhei?' }], opts);
  assert.deepEqual(models, [LITE_MODEL, 'modelo-zz', LITE_MODEL]);
});

test('markdown simples da resposta, sem HTML', () => {
  assert.equal(md('**Total:** 10 €\n- a\n- b\n\n1. um\n2) dois'), '<p><b>Total:</b> 10 €</p><ul><li>a</li><li>b</li></ul><ol><li>um</li><li>dois</li></ol>');
  assert.equal(md('## Título\ntexto *itálico* e `código`'), '<p><b>Título</b></p><p>texto <i>itálico</i> e <code>código</code></p>');
  assert.equal(md('<img src=x onerror=alert(1)>'), '<p>&lt;img src=x onerror=alert(1)&gt;</p>');
  assert.equal(md('2*3*4 e a_b_c'), '<p>2*3*4 e a_b_c</p>', 'asteriscos no meio de contas ficam');
});

test('a conversa e a chave da IA saem com "Esqueci-me do PIN"; a conversa sai com "apagar tudo"', () => {
  const store = {};
  Object.defineProperties(store, {
    getItem: { value: k => (Object.hasOwn(store, k) ? store[k] : null) },
    setItem: { value: (k, v) => { store[k] = String(v); } },
    removeItem: { value: k => { delete store[k]; } },
  });
  const before = globalThis.localStorage;
  globalThis.localStorage = store;
  try {
    localStorage.setItem(CHAT_KEY, '[{"role":"user","text":"zz"}]');
    localStorage.setItem('aurora_ai_gemini', 'chave-zz');
    localStorage.setItem('outra-app', 'x');
    wipe();
    assert.equal(localStorage.getItem(CHAT_KEY), null);
    assert.equal(localStorage.getItem('aurora_ai_gemini'), 'chave-zz', 'apagar tudo não tira a chave');
    localStorage.setItem(CHAT_KEY, '[]');
    forgetEverything();
    assert.deepEqual(Object.keys(store), ['outra-app']);
  } finally {
    globalThis.localStorage = before;
  }
});
