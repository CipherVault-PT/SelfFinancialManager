import { FIELDS, RULES, normalize, parseTickets } from './ticket.js';
import { MONEY_SCHEMA, MONEY_FIELDS, normalizeMoney } from './money.js';
import { askGemini, geminiModel, LITE_MODEL, OP_SCHEMA } from './gemini.js';
import { APP_GUIDE } from './guide.js';
import { todayISO } from '../format.js';

/*
 * Conversa com a Aurora (Gemini): perguntas sobre a app e a carteira, e registar operações e dinheiro a partir de prints.
 * Cada mensagem: { role: 'user' | 'model', text, images?: [{ data, mime }], nImages?, raw? }.
 */

export const CHAT_SCHEMA = {
  type: 'OBJECT',
  properties: { texto: { type: 'STRING' }, operacoes: { type: 'ARRAY', items: OP_SCHEMA }, dinheiro: { type: 'ARRAY', items: MONEY_SCHEMA } },
  required: ['texto'],
};

const MAX_MSGS = 16, IMG_TURNS = 4;

export const chatSystem = ({ today, digest }) => `És a Aurora, a assistente da app Aurora Investments. Falas português de Portugal, de forma amigável, direta e concisa (frases curtas, listas quando ajudam, sem introduções). Hoje é ${today}.

O que fazes:
1. Explicas a app — como funciona e onde está cada coisa — com base no GUIA abaixo. Se o guia não o disser, diz que não sabes; não inventes botões nem funções.
2. Respondes sobre a carteira do utilizador com base no RESUMO DA CARTEIRA. Faz as contas com cuidado e mostra-as quando ajudar. Nunca inventes valores; se faltar informação, diz qual.
3. Registas operações (compras, vendas, aberturas e fechos de CFD) a partir de prints ou do que o utilizador escrever, quando ele pedir para registar, adicionar ou gravar — ou quando enviar prints sem mais nada. Preenche "operacoes"; a app abre o formulário preenchido e o utilizador confirma (tu nunca gravas nada). Em "texto" diz numa frase o que leste.
   - Vários prints da mesma operação (ex.: um mostra o preço e a data, outro a quantidade ou a comissão): junta-os numa só operação.
   - Operações diferentes: uma entrada para cada. Um print com a abertura e outro com o fecho: duas.
   - Se faltar o essencial (ativo, quantidade ou preço), pergunta em "texto" e deixa "operacoes" vazio.
   - Se o utilizador só perguntar algo sobre um print, responde e deixa "operacoes" vazio.
4. Registas dinheiro nos fundos (Fundo / Cash): depósitos, levantamentos, juros ou o saldo de uma conta — fundo de emergência, poupança, dinheiro parado num banco ou o saldo livre numa corretora. Vem de prints (transferência, depósito, juros, ecrã com o saldo) ou do que o utilizador escrever ("pus 500 € no fundo de emergência"). Preenche "dinheiro", uma entrada por movimento; a app escolhe o fundo (ou cria-o, se não existir) e o utilizador confirma. Em "texto" diz numa frase o que leste.
   - Comprar ou vender um ativo vai em "operacoes", nunca aqui. Juros que a corretora paga sobre o dinheiro livre (ex.: "Free funds interest" na XTB, "Juros" na Trade Republic) são juros.
   - Se não perceberes se é um depósito novo ou só o saldo, usa saldo.
5. Sobre comprar ou vender: explicas, comparas e fazes contas, mas a decisão é do utilizador — não dês certezas sobre o mercado.

Campos de cada operação:
${FIELDS}

${RULES}

Campos de cada movimento de dinheiro:
${MONEY_FIELDS}

Responde sempre com JSON: {"texto": "a resposta, em markdown simples (negrito, listas)", "operacoes": [], "dinheiro": []}

# GUIA DA APP
${APP_GUIDE}

# RESUMO DA CARTEIRA
${digest || 'O utilizador não partilhou a carteira nesta conversa. Se perguntar por valores dele, diz que pode ligar "Partilhar a carteira" no topo da conversa.'}`;

/** As últimas mensagens para o Gemini; as imagens só seguem nas últimas perguntas, para poupar a quota. */
export function chatContents(history) {
  const recent = history.slice(-MAX_MSGS);
  while (recent.length && recent[0].role !== 'user') recent.shift();
  // uma pergunta sem resposta (erro) junta-se à seguinte: os papéis têm de alternar
  const groups = [];
  for (const m of recent) {
    const role = m.role === 'user' ? 'user' : 'model', g = groups.at(-1);
    if (g?.role === role) g.msgs.push(m); else groups.push({ role, msgs: [m] });
  }
  let turns = 0;
  for (let i = groups.length - 1; i >= 0; i--) if (groups[i].role === 'user') groups[i].images = turns++ < IMG_TURNS;
  const partsOf = (m, withImages) => {
    if (m.role !== 'user') return [{ text: m.raw || JSON.stringify({ texto: m.text ?? '', operacoes: [], dinheiro: [] }) }];
    const imgs = withImages ? m.images ?? [] : [];
    const gone = (m.nImages ?? m.images?.length ?? 0) - imgs.length;
    const text = [m.text?.trim() || (imgs.length ? '(só prints)' : '…'), gone > 0 && `[${gone} print(s) enviado(s) antes]`].filter(Boolean).join('\n');
    return [...imgs.map(x => ({ inlineData: { mimeType: x.mime, data: x.data } })), { text }];
  };
  return groups.map(g => ({ role: g.role, parts: g.msgs.flatMap(m => partsOf(m, g.images)) }));
}

export function chatBody(history, { today = todayISO(), digest = '', schema = true } = {}) {
  return {
    systemInstruction: { parts: [{ text: chatSystem({ today, digest }) }] },
    contents: chatContents(history),
    generationConfig: { responseMimeType: 'application/json', ...(schema && { responseSchema: CHAT_SCHEMA }) },
  };
}

/** Resposta do Gemini → { text, tickets, money, raw }. Aceita também texto solto ou links "#ia?…". */
export function parseChat(d, today = todayISO()) {
  const raw = (d?.candidates?.[0]?.content?.parts ?? []).filter(p => !p.thought).map(p => p.text ?? '').join('').trim();
  if (!raw) {
    throw new Error(d?.promptFeedback?.blockReason || d?.candidates?.[0]?.finishReason === 'SAFETY'
      ? 'O Gemini recusou responder a isto.' : 'O Gemini não devolveu nada — tenta outra vez.');
  }
  let j = null;
  try { j = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { /* texto solto */ }
  if (!j || typeof j !== 'object' || Array.isArray(j)) return { text: raw, tickets: parseTickets(raw, today), money: [], raw };
  const list = k => (Array.isArray(j[k]) ? j[k] : []);
  return {
    text: String(j.texto ?? '').trim(), raw,
    tickets: list('operacoes').map(o => normalize(o, today)).filter(Boolean),
    money: list('dinheiro').map(o => normalizeMoney(o, today)).filter(Boolean),
  };
}

/**
 * Envia a conversa e devolve a resposta da Aurora. Perguntas de texto vão ao Flash-Lite, que responde em segundos;
 * com prints vai ao Flash, que os lê melhor. Cada um fica de reserva do outro.
 */
export async function sendChat(history, { today = todayISO(), digest = '', ...opts } = {}) {
  const prints = !!history.findLast(m => m.role === 'user')?.images?.length, flash = opts.model ?? geminiModel();
  const route = prints ? { model: flash, backup: LITE_MODEL } : { model: LITE_MODEL, backup: flash };
  return parseChat(await askGemini(schema => chatBody(history, { today, digest, schema }), { ...route, ...opts, model: route.model }), today);
}
