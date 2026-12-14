import { CHAT_KEY } from '../store.js';
import { sendChat } from '../ai/chat.js';
import { portfolioDigest } from '../ai/digest.js';
import { geminiKey, setGeminiKey, setGeminiModel, checkGeminiKey, cleanKey } from '../ai/gemini.js';
import { esc, money } from '../format.js';
import { md } from './md.js';
import { $, toast, modalOpen } from './dom.js';
import { openTickets, describe, opLabel, undoLast } from './ai-ops.js';
import { openMoney } from './money-ops.js';
import { MONEY_LABEL, describeMoney } from '../ai/money.js';
import { modalAi, prepImage } from './ai.js';

/*
 * Conversa com a Aurora: um painel por cima da app (como no Aurora Vault) onde se pergunta sobre a app e a carteira
 * e se pede para registar operações a partir de prints. A conversa fica só neste dispositivo; as mensagens, os
 * prints e, com "Carteira" ligado, um resumo da carteira vão para o Gemini.
 */

const STORE = CHAT_KEY, CTX = 'aurora_ai_ctx', MAX_IMAGES = 4;
const get = k => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* sem armazenamento */ } };

let msgs = load(), pending = [], busy = false, status = '', started = 0, ticker = null, stopper = null;
const ctxOn = () => get(CTX) !== '0';

function load() {
  try {
    const a = JSON.parse(get(STORE));
    return Array.isArray(a) ? a.filter(m => m && (m.role === 'user' || m.role === 'model')) : [];
  } catch { return []; }
}

// os prints ficam só em memória: guardados, só a contagem
function save() {
  const keep = msgs.filter(m => !m.local).slice(-40).map(({ images, urls, ...m }) => ({ ...m, nImages: m.nImages ?? images?.length ?? 0 }));
  put(STORE, keep.length ? JSON.stringify(keep) : null);
}

/* ---------- painel ---------- */

const panel = () => $('#chat');
export const chatOpen = () => panel()?.classList.contains('on') ?? false;

function build() {
  if (panel()) return;
  document.body.insertAdjacentHTML('beforeend', `
    <button type="button" class="chat-fab" id="chatFab" aria-label="Falar com a Aurora" title="Aurora — assistente IA">✨</button>
    <section class="chat" id="chat" role="dialog" aria-label="Conversa com a Aurora" aria-hidden="true">
      <div class="chat-head">
        <div class="chat-id"><span class="chat-orb" aria-hidden="true"></span><div><b>Aurora</b><small id="chatSub">assistente · Gemini</small></div></div>
        <div class="chat-tools">
          <button type="button" class="chat-ctx" id="chatCtx"></button>
          <button type="button" class="x" id="chatNew" title="Nova conversa" aria-label="Nova conversa">🗑</button>
          <button type="button" class="x" id="chatOpts" title="Opções da IA" aria-label="Opções da IA">⚙</button>
          <button type="button" class="x" id="chatX" aria-label="Fechar">✕</button>
        </div>
      </div>
      <div class="chat-msgs" id="chatMsgs" role="log" aria-live="polite"></div>
      <div class="chat-thumbs" id="chatThumbs"></div>
      <form class="chat-in" id="chatForm">
        <label class="chat-att" title="Juntar prints" aria-label="Juntar prints">📎<input type="file" id="chatFile" accept="image/*" multiple class="hide"></label>
        <textarea id="chatText" rows="1" placeholder="Pergunta ou cola um print…" enterkeyhint="send" autocomplete="off"></textarea>
        <button type="submit" class="chat-send" id="chatSend" aria-label="Enviar">➤</button>
      </form>
    </section>`);
  $('#chatFab').onclick = () => openChat();
  $('#chatX').onclick = closeChat;
  $('#chatOpts').onclick = () => modalAi();
  $('#chatNew').onclick = () => {
    if (msgs.length && !confirm('Começar uma conversa nova? Esta é apagada deste dispositivo.')) return;
    msgs = []; pending = []; save(); render();
  };
  $('#chatCtx').onclick = () => {
    put(CTX, ctxOn() ? '0' : null);
    note(ctxOn()
      ? '📊 **Carteira ligada:** em cada pergunta envio ao Gemini um resumo da tua carteira (posições, saldos, vendas e dividendos), para responder com os teus números.'
      : '📊 **Carteira desligada:** respondo sobre a app e sobre os prints, mas não vejo os teus números.');
  };
  $('#chatFile').onchange = e => { const f = [...e.target.files]; e.target.value = ''; attach(f); };
  $('#chatForm').onsubmit = e => { e.preventDefault(); send(); };
  const ta = $('#chatText');
  ta.oninput = grow;
  ta.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); } };
  const p = panel();
  p.ondragover = e => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); };
  p.ondrop = e => { const f = images(e.dataTransfer?.files); if (f.length) { e.preventDefault(); attach(f); } };
  p.onclick = e => {
    const b = e.target.closest('[data-ask],[data-rev],[data-money],[data-pick],[data-unthumb],[data-setup],[data-stop],[data-retry]');
    if (!b) return;
    if (b.dataset.stop !== undefined) stopper?.abort();
    else if (b.dataset.retry !== undefined) { if (!busy && msgs.filter(m => !m.local).at(-1)?.role === 'user') { msgs.splice(+b.dataset.retry, 1); ask(); } }
    else if (b.dataset.ask) send(b.dataset.ask);
    else if (b.dataset.rev) openTickets(msgs[+b.dataset.rev]?.tickets ?? []);
    else if (b.dataset.money) openMoney(msgs[+b.dataset.money]?.money ?? []);
    else if (b.dataset.pick !== undefined) $('#chatFile').click();
    else if (b.dataset.unthumb) { pending.splice(+b.dataset.unthumb, 1); thumbs(); }
    else if (b.dataset.setup === 'key') connect();
    else if (b.dataset.setup === 'other') modalAi();
  };
  // teclado do telemóvel: o painel sobe com ele
  window.visualViewport?.addEventListener('resize', keyboard);
  window.visualViewport?.addEventListener('scroll', keyboard);
}

function keyboard() {
  const v = window.visualViewport;
  const kb = v ? Math.max(0, window.innerHeight - v.height - v.offsetTop) : 0;
  panel()?.style.setProperty('--kb', `${kb}px`);
}

function grow() {
  const ta = $('#chatText');
  ta.style.height = 'auto';
  ta.style.height = `${Math.min(ta.scrollHeight, 140)}px`;
}

/** Abre a conversa; `images` (prints partilhados) seguem logo, com `text` se houver. */
export function openChat({ images: imgs = [], text = '', send: auto = false, draft = '' } = {}) {
  build();
  const p = panel();
  p.classList.add('on');
  p.setAttribute('aria-hidden', 'false');
  $('#chatFab').classList.add('hide');
  render();
  if (draft) { $('#chatText').value = draft; grow(); }
  if (imgs.length) attach(imgs).then(() => { if (auto && geminiKey()) send(text); });
  else if (draft || matchMedia('(pointer: fine)').matches) $('#chatText').focus({ preventScroll: true });
}

export function closeChat() {
  const p = panel();
  if (!p) return;
  p.classList.remove('on');
  p.setAttribute('aria-hidden', 'true');
  $('#chatFab').classList.remove('hide');
}

/** Mostra o botão ✨ (depois de desbloquear). */
export function initChat() {
  build();
}

const images = files => [...(files ?? [])].filter(f => f.type?.startsWith('image/'));

async function attach(files) {
  const room = MAX_IMAGES - pending.length;
  if (files.length > room) toast(`No máximo ${MAX_IMAGES} prints por mensagem`, true);
  for (const f of files.slice(0, Math.max(0, room))) {
    try {
      const { data, mime } = await prepImage(f);
      pending.push({ data, mime, url: URL.createObjectURL(f) });
    } catch (e) {
      toast(e?.message || 'Não consegui ler a imagem', true);
    }
  }
  thumbs();
  if (matchMedia('(pointer: fine)').matches) $('#chatText')?.focus({ preventScroll: true });
}

function thumbs() {
  const box = $('#chatThumbs');
  if (!box) return;
  box.innerHTML = pending.map((p, i) => `<span class="chat-thumb"><img src="${p.url}" alt="Print ${i + 1}"><button type="button" data-unthumb="${i}" aria-label="Tirar este print">✕</button></span>`).join('');
  box.classList.toggle('hide', !pending.length);
}

/* ---------- mensagens ---------- */

const WELCOME = `Olá! Sou a **Aurora**. Posso:
- **registar** compras, vendas e CFDs a partir de prints — 📎, Ctrl+V, arrastar, ou na galeria **Partilhar → Aurora**. Se a operação estiver em dois prints, manda os dois juntos;
- guardar **dinheiro** nos fundos — depósitos, juros, levantamentos ou o saldo de um print (fundo de emergência, liquidez na corretora). Se o fundo não existir, crio-o;
- responder sobre a **app** e sobre a tua **carteira**.

Nada se grava sem confirmares, e depois de gravar dá para desfazer (escreve «desfaz»).`;

const CHIPS = [
  ['📷 Escolher print', null],
  ['Como correu hoje?', 'Como correu hoje? O que mais subiu e desceu, e até onde chegou o dia?'],
  ['Quanto ganhei este ano?', 'Quanto ganhei este ano, com vendas e dividendos?'],
  ['Quanto pago de swap?', 'Quanto pago de swap por mês nos CFDs abertos?'],
  ['Importar o extrato', 'Como importo o extrato da XTB e o que acontece ao que já registei?'],
];

function bubble(m, i) {
  if (m.role === 'user') {
    const n = m.nImages ?? m.images?.length ?? 0;
    const pics = m.urls?.length
      ? `<div class="chat-pics">${m.urls.map(u => `<img src="${u}" alt="">`).join('')}</div>`
      : n ? `<div class="chat-pics-n">🖼 ${n} print${n > 1 ? 's' : ''}</div>` : '';
    return `<div class="msg me">${pics}${m.text ? `<p>${esc(m.text).replace(/\n/g, '<br>')}</p>` : ''}</div>`;
  }
  const ops = m.tickets?.length
    ? `<div class="chat-ops">${m.tickets.map(t => `<div><b>${opLabel(t)} · ${esc(t.nome || t.simbolo || 'ativo')}</b><small>${esc(describe(t))}</small></div>`).join('')}
        <button type="button" class="btn pri sm" data-rev="${i}">${m.tickets.length > 1 ? 'Rever e gravar' : 'Abrir o formulário'}</button></div>`
    : '';
  const cash = m.money?.length
    ? `<div class="chat-ops">${m.money.map(x => `<div><b>${MONEY_LABEL[x.tipo]} · ${money(x.valor, x.moeda)}</b><small>${esc(describeMoney(x))}</small></div>`).join('')}
        <button type="button" class="btn pri sm" data-money="${i}">Rever e gravar</button></div>`
    : '';
  const again = m.retry && i === msgs.length - 1 && !busy ? `<button type="button" class="btn ghost sm" data-retry="${i}">↻ Tentar outra vez</button>` : '';
  return `<div class="msg ai${m.err ? ' err' : ''}">${md(m.text || '')}${ops}${cash}${again}</div>`;
}

function setupBubble() {
  return `<div class="msg ai">${md('Para conversar comigo preciso de uma **chave grátis do Gemini** (Google):')}
    <ol><li>Entra em <a class="lnk" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> e carrega em <b>Create API key</b>.</li><li>Copia a chave e cola-a aqui.</li></ol>
    <div class="pqrow"><input class="inp mono" id="chatKey" type="password" placeholder="AIza…" autocomplete="off" spellcheck="false">
      <button type="button" class="btn pri" data-setup="key">Ligar</button></div>
    <small class="chat-note" id="chatKeySt">A chave fica só neste dispositivo (no PC e no telemóvel cola-se uma vez em cada).</small>
    <button type="button" class="btn ghost sm" data-setup="other" style="margin-top:8px">Prefiro usar a minha app de IA</button></div>`;
}

function waitText() {
  const sec = Math.round((Date.now() - started) / 1000);
  return [status || 'a pensar…', sec >= 3 && `${sec} s`].filter(Boolean).join(' · ');
}

function render() {
  const box = $('#chatMsgs');
  if (!box) return;
  // a conversa guardada desapareceu (apagar tudo): esquece também a que está em memória
  if (!busy && !get(STORE) && msgs.some(m => !m.local)) msgs = [];
  const ctx = $('#chatCtx');
  ctx.textContent = ctxOn() ? '📊 Carteira' : '📊 Sem carteira';
  ctx.classList.toggle('off', !ctxOn());
  ctx.title = ctxOn() ? 'Envio um resumo da carteira com cada pergunta — toca para desligar' : 'Não envio a carteira — toca para ligar';
  const head = geminiKey()
    ? `<div class="msg ai">${md(WELCOME)}<div class="chat-chips">${CHIPS.map(([l, q]) => (q ? `<button type="button" data-ask="${esc(q)}">${esc(l)}</button>` : `<button type="button" data-pick>${esc(l)}</button>`)).join('')}</div>
        <small class="chat-note">As mensagens, os prints e (com 📊 ligado) um resumo da carteira vão para a Google. No plano grátis podem ser usados para melhorar os produtos dela.</small></div>`
    : setupBubble();
  box.innerHTML = head + msgs.map(bubble).join('')
    + (busy ? `<div class="msg ai typing"><span class="dots"><i></i><i></i><i></i></span><small id="chatWait">${waitText()}</small><button type="button" class="btn ghost sm" data-stop>Parar</button></div>` : '');
  $('#chatSend').disabled = busy;
  thumbs();
  requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
}

/** Uma mensagem só da app (não vai para o Gemini). */
function note(text, err = false) {
  msgs.push({ role: 'model', text, local: true, err });
  render();
}

async function connect() {
  const k = cleanKey($('#chatKey')?.value), st = $('#chatKeySt');
  const say = (m, err = false) => { st.textContent = m; st.classList.toggle('err', err); };
  if (k.length < 20) return say('Cola a chave completa — começa por AIza…', true);
  say('A confirmar a chave na Google…');
  const r = await checkGeminiKey(k);
  if (r.ok === false) return say(r.error, true);
  setGeminiKey(k);
  if (r.model) setGeminiModel(r.model);
  toast(r.ok ? 'Gemini ligado' : 'Chave guardada — não deu para a confirmar agora', !r.ok);
  render();
}

const UNDO = /^(desfaz|desfazer|anula|anular|volta atr[aá]s|undo)\b/i;

async function send(textIn) {
  const ta = $('#chatText');
  const text = String(textIn ?? ta?.value ?? '').trim();
  if (busy || (!text && !pending.length)) return;
  if (!geminiKey()) { toast('Liga primeiro o Gemini (grátis)', true); return; }
  if (ta && textIn === undefined) { ta.value = ''; grow(); }
  if (UNDO.test(text) && !pending.length) {
    msgs.push({ role: 'user', text, local: true });
    note(undoLast() ? '↩ Desfeito — a última operação que gravei contigo saiu e ficou tudo como antes.' : 'Não há nada para desfazer. (Desfaço a última operação gravada a partir da IA.)');
    return;
  }
  const imgs = pending, prev = msgs.filter(m => !m.local).at(-1);
  pending = [];
  // a mesma pergunta outra vez, depois de um erro: não a repete na conversa
  if (imgs.length || prev?.role !== 'user' || prev.text !== text || prev.nImages) {
    msgs.push({ role: 'user', text, images: imgs.map(({ data, mime }) => ({ data, mime })), urls: imgs.map(p => p.url), nImages: imgs.length });
  }
  ask();
}

/** Pede a resposta à pergunta que está no fim da conversa. */
async function ask() {
  busy = true; status = ''; started = Date.now(); stopper = new AbortController();
  ticker = setInterval(() => { const w = $('#chatWait'); if (w) w.textContent = waitText(); }, 1000);
  render();
  const done = () => { busy = false; clearInterval(ticker); stopper = null; save(); };
  try {
    const r = await sendChat(msgs.filter(m => !m.local), {
      digest: ctxOn() ? portfolioDigest() : '',
      onRetry: s => { status = s; render(); },
      signal: stopper.signal,
    });
    const read = r.tickets.length || r.money.length;
    msgs.push({ role: 'model', text: r.text || (read ? 'Li isto — confirma antes de gravar:' : '…'), raw: r.raw, tickets: r.tickets, money: r.money });
    done();
    render();
    if (chatOpen()) {
      if (r.tickets.length) openTickets(r.tickets);
      else if (r.money.length) openMoney(r.money);
    }
  } catch (e) {
    done();
    msgs.push({ role: 'model', text: e?.cancelled ? 'Parei. Podes perguntar outra vez, ou de outra forma.' : e?.message || 'Não consegui falar com o Gemini.', local: true, err: !e?.cancelled, retry: true });
    render();
  }
}

// Ctrl+V de um print com a conversa aberta (e nenhum formulário por cima)
document.addEventListener('paste', e => {
  if (!chatOpen() || modalOpen()) return;
  const f = images(e.clipboardData?.files);
  if (!f.length) return;
  e.preventDefault();
  attach(f);
});

document.addEventListener('keydown', e => { if (e.key === 'Escape' && chatOpen() && !modalOpen()) closeChat(); });
