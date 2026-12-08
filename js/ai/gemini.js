import { FIELDS, RULES, normalize, parseTickets } from './ticket.js';
import { todayISO } from '../format.js';

/*
 * Leitura de prints pelo Gemini (Google AI Studio, plano grátis). A chave fica só neste dispositivo:
 * fora do estado da app, por isso não vai para backups nem para a sincronização.
 */

const KEY = 'aurora_ai_gemini', MODEL = 'aurora_ai_model';
export const DEFAULT_MODEL = 'gemini-flash-latest';
export const LITE_MODEL = 'gemini-flash-lite-latest';
const API = 'https://generativelanguage.googleapis.com/v1beta/models';

const read = k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const write = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* sem armazenamento */ } };
export const geminiKey = () => read(KEY);
export const setGeminiKey = k => write(KEY, cleanKey(k));
export const geminiModel = () => read(MODEL) || DEFAULT_MODEL;
export const setGeminiModel = m => write(MODEL, String(m ?? '').trim() === DEFAULT_MODEL ? '' : String(m ?? '').trim());

/** O que foi colado, sem espaços nem caracteres invisíveis; com texto à volta, fica só a chave "AIza…". */
export function cleanKey(s) {
  const t = String(s ?? '').replace(/[\s\u200b-\u200d\u2060\ufeff]/g, '');
  return /AIza[\w-]{30,}/.exec(t)?.[0] ?? t;
}

/** O Flash mais recente que a chave pode usar (sem as versões lite, de imagem, áudio ou experimentais). */
export function pickFlash(models) {
  const names = (models ?? []).filter(m => (m.supportedGenerationMethods ?? []).includes('generateContent'))
    .map(m => String(m.name ?? '').replace(/^models\//, '')).filter(n => /flash/.test(n) && !/lite|image|tts|audio|live|embed/.test(n));
  if (names.includes(DEFAULT_MODEL)) return DEFAULT_MODEL;
  const ver = n => +(/gemini-(\d+(?:\.\d+)?)/.exec(n)?.[1] ?? 0);
  const best = list => list.sort((a, b) => ver(b) - ver(a) || a.length - b.length)[0] ?? null;
  return best(names.filter(n => !/preview|exp/.test(n))) ?? best(names);
}

async function getJson(url, key, fetchImpl, timeout) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetchImpl(url, { headers: { 'x-goog-api-key': key }, signal: ctl.signal });
    return { status: res.status, body: await res.json().catch(() => null) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Confirma a chave na Google antes de a guardar e escolhe o modelo: o configurado, se existir, senão o Flash
 * mais recente da lista. { ok: true, model } · { ok: false, error } · { ok: null } sem ligação.
 */
export async function checkGeminiKey(key, { model = geminiModel(), fetchImpl = fetch, timeout = 15_000 } = {}) {
  try {
    let r = await getJson(`${API}/${encodeURIComponent(model)}`, key, fetchImpl, timeout);
    if (r.status === 200) return { ok: true, model };
    if (r.status !== 404) return { ok: false, error: geminiError(r.status, r.body, model) };
    r = await getJson(`${API}?pageSize=200`, key, fetchImpl, timeout);
    if (r.status !== 200) return { ok: false, error: geminiError(r.status, r.body, model) };
    const m = pickFlash(r.body?.models);
    return m ? { ok: true, model: m } : { ok: false, error: 'Esta chave não tem nenhum modelo Gemini Flash disponível.' };
  } catch {
    return { ok: null };
  }
}

const S = { type: 'STRING' }, N = { type: 'NUMBER' };
/** Esquema de uma operação (os campos do ticket) para as respostas em JSON. */
export const OP_SCHEMA = {
  type: 'OBJECT',
  properties: {
    op: { type: 'STRING', enum: ['abrir', 'fechar'] }, tipo: { type: 'STRING', enum: ['acao', 'cripto', 'cfd'] },
    nome: S, simbolo: S, isin: S, qtd: N, preco: N, moeda: S, total: N, conta: S, cambio: N, taxas: N, data: S, corretora: S,
    lado: { type: 'STRING', enum: ['compra', 'venda'] }, alav: N, margem: N, swap: N, swappago: N, spread: N, resultado: N, nota: S,
  },
  required: ['op', 'tipo'],
};
const SCHEMA = { type: 'OBJECT', properties: { operacoes: { type: 'ARRAY', items: OP_SCHEMA }, falta: S }, required: ['operacoes'] };

export const geminiPrompt = today => `Lês prints de corretoras (XTB, Revolut, Trade Republic…) e tiras deles as operações — compras, vendas, aberturas e fechos de CFD — para a app Aurora Investments.

Campos de cada operação:
${FIELDS}

${RULES}
Hoje é ${today}; se o print não mostrar o ano, usa o mais recente que não fique no futuro.
Se a imagem não mostrar nenhuma operação, devolve "operacoes" vazio e diz em "falta" o que viste. Se faltar algo importante, diz em "falta".
Responde só com JSON neste formato: {"operacoes":[{"op":"…","tipo":"…", e os outros campos que o print mostrar}],"falta":"…"}`;

/** Corpo do pedido generateContent: a imagem e, por omissão, o esquema JSON da resposta. */
export function geminiBody(data, mime, today = todayISO(), { schema = true } = {}) {
  return {
    systemInstruction: { parts: [{ text: geminiPrompt(today) }] },
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: mime, data } }, { text: 'Extrai as operações deste print.' }] }],
    generationConfig: { responseMimeType: 'application/json', ...(schema && { responseSchema: SCHEMA }) },
  };
}

/** Mensagem legível para um erro da API. */
export function geminiError(status, body, model = DEFAULT_MODEL) {
  const msg = String(body?.error?.message ?? ''), reason = JSON.stringify(body?.error?.details ?? '');
  if (/API_KEY_INVALID|API key not valid/i.test(msg + reason)) return 'A chave do Gemini não é válida — copia-a outra vez do Google AI Studio.';
  if (status === 429) return 'Chegaste ao limite grátis do Gemini por agora. Tenta mais tarde ou usa a tua app de IA.';
  if (status === 404) return `O modelo "${model}" não existe ou já não está disponível — muda-o nas opções do Gemini.`;
  if (status === 403) return 'Esta chave não tem acesso ao Gemini. Cria uma no Google AI Studio.';
  if (status === 400 && /location|region|country/i.test(msg)) return 'O Gemini grátis não está disponível nesta região.';
  if (status >= 500) return `O Gemini está com problemas (${status}${msg ? `: ${msg.slice(0, 100)}` : ''}) — tenta daqui a pouco ou usa a tua app de IA.`;
  return `O Gemini devolveu um erro (${status})${msg ? `: ${msg.slice(0, 140)}` : ''}.`;
}

/** Resposta do Gemini → operações normalizadas e o aviso do que faltou. */
export function parseGemini(d, today = todayISO()) {
  const txt = (d?.candidates?.[0]?.content?.parts ?? []).map(p => p.text ?? '').join('').trim();
  if (!txt) {
    throw new Error(d?.promptFeedback?.blockReason || d?.candidates?.[0]?.finishReason === 'SAFETY'
      ? 'O Gemini recusou ler esta imagem.' : 'O Gemini não devolveu nada — tenta outra vez.');
  }
  let j = null;
  try { j = JSON.parse(txt); } catch { return { tickets: parseTickets(txt, today), missing: '' }; }
  const list = Array.isArray(j) ? j : j?.operacoes ?? [];
  return { tickets: list.map(o => normalize(o, today)).filter(Boolean), missing: String(j?.falta ?? '').slice(0, 300) };
}

const pause = ms => new Promise(r => setTimeout(r, ms));

async function post(model, body, { key, timeout, fetchImpl, signal }) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeout);
  const stop = () => ctl.abort();
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const res = await fetchImpl(`${API}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify(body),
    });
    return { ok: res.ok, status: res.status, body: await res.json().catch(() => null) };
  } catch (e) {
    if (signal?.aborted) throw Object.assign(new Error('Parado.'), { cancelled: true });
    if (e?.name === 'AbortError') return { ok: false, status: 0, slow: true, body: null };
    throw new Error('Sem ligação ao Gemini — confirma a internet.');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

// quanto o modelo "pensa" antes de responder (os Gemini 3 usam o nível, os 2.5 o orçamento): sem limite, uma
// pergunta com contas chega a demorar um minuto
export const THINKING = [{ thinkingLevel: 'low' }, { thinkingBudget: 1024 }];
const thinkFit = new Map(); // modelo → a primeira variante de THINKING que aceitou
const NAME = { [LITE_MODEL]: 'Flash-Lite', [DEFAULT_MODEL]: 'Flash' };

/**
 * Pede ao Gemini o corpo que `makeBody(comEsquema)` devolver e dá a resposta em bruto. Sobrecarregado (5xx): tenta
 * outra vez sem o esquema; se continuar, se o limite acabou (429) ou o modelo deixou de existir (404), passa ao `backup`, que tem limite próprio — e
 * também se passar de `timeout`, quando o backup é o Flash-Lite (mais rápido). `thinking` limita o raciocínio (o
 * Flash-Lite não o usa); se o modelo não aceitar uma variante, tenta a seguinte e depois sem nenhuma. `signal` para.
 */
export async function askGemini(makeBody, {
  key = geminiKey(), model = geminiModel(), backup = LITE_MODEL, timeout = 30_000, backupTimeout = 45_000,
  fetchImpl = fetch, wait = pause, onRetry = () => {}, thinking = THINKING, signal,
} = {}) {
  if (!key) throw new Error('Falta a chave do Gemini.');
  const ways = [thinking].flat().filter(Boolean);
  const ask = async (m, schema, limit) => {
    const body = makeBody(schema), opts = { key, timeout: limit, fetchImpl, signal };
    for (let i = m === LITE_MODEL ? ways.length : thinkFit.get(m) ?? 0; i < ways.length; i++) {
      const r = await post(m, { ...body, generationConfig: { ...body.generationConfig, thinkingConfig: ways[i] } }, opts);
      if (!(r.status === 400 && /thinking/i.test(r.body?.error?.message ?? ''))) { thinkFit.set(m, i); return r; }
    }
    if (m !== LITE_MODEL) thinkFit.set(m, ways.length);
    return post(m, body, opts);
  };
  let r = await ask(model, true, timeout);
  if (r.status >= 500) {
    onRetry('O Gemini está ocupado — a tentar outra vez…');
    await wait(2000);
    r = await ask(model, false, timeout);
  }
  if (backup && backup !== model && (r.status >= 500 || r.status === 429 || r.status === 404 || (r.slow && backup === LITE_MODEL))) {
    const name = NAME[backup] ?? backup;
    onRetry(r.slow ? `O Gemini está lento — a tentar com o ${name}, que é mais rápido…` : `A tentar com o Gemini ${name}…`);
    const alt = await ask(backup, false, backupTimeout);
    if (alt.ok) r = alt;
  }
  if (r.slow) throw new Error('O Gemini demorou demasiado — tenta outra vez daqui a pouco.');
  if (!r.ok) throw Object.assign(new Error(geminiError(r.status, r.body, model)), { status: r.status });
  return r.body;
}

/** Lê um print (base64) e devolve { tickets, missing }. */
export async function readPrint(data, mime, { today = todayISO(), ...opts } = {}) {
  return parseGemini(await askGemini(schema => geminiBody(data, mime, today, { schema }), opts), today);
}
