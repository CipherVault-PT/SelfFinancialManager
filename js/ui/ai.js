import { parseTickets, aiInstructions } from '../ai/ticket.js';
import { readPrint, geminiKey, setGeminiKey, geminiModel, setGeminiModel, checkGeminiKey, cleanKey, DEFAULT_MODEL } from '../ai/gemini.js';
import { portfolioDigest } from '../ai/digest.js';
import { esc } from '../format.js';
import { $, toast, openModal, modalEl } from './dom.js';
import { openTickets } from './ai-ops.js';

/*
 * Assistente de IA: lê prints de operações (pelo Gemini, com a chave do utilizador, ou pela app de IA que ele
 * já usa, que responde com um link "#ia?…") e abre o formulário certo preenchido. Nada se grava sem confirmação.
 */

const SHARE_CACHE = 'aurora-share';
const appUrl = () => location.origin + location.pathname.replace(/index\.html$/, '');
const sharedUrl = name => new URL(`shared/${name}`, appUrl()).href;
/* ---------- prints ---------- */

const b64 = blob => new Promise((res, rej) => {
  const fr = new FileReader();
  fr.onload = () => res(String(fr.result).split(',')[1] ?? '');
  fr.onerror = () => rej(new Error('Não consegui ler a imagem.'));
  fr.readAsDataURL(blob);
});

/** Reduz o print (lado maior até 2000 px, JPEG) para ir mais depressa e gastar menos quota. */
export async function prepImage(file) {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) {
    if (file.size > 6e6) throw new Error('Imagem demasiado grande.');
    return { data: await b64(file), mime: file.type || 'image/jpeg' };
  }
  const k = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88));
  return { data: await b64(blob ?? file), mime: blob ? 'image/jpeg' : file.type || 'image/jpeg' };
}

async function runPrint(file) {
  const st = $('#aiStatus');
  const say = (msg, err = false) => { if (st) { st.textContent = msg; st.classList.toggle('err', err); } };
  say('A ler o print…');
  try {
    const { data, mime } = await prepImage(file);
    const opts = { onRetry: say };
    const { tickets, missing } = await readPrint(data, mime, opts).catch(async e => {
      // o modelo deixou de existir: escolhe outro Flash e tenta outra vez
      const r = e?.status === 404 ? await checkGeminiKey(geminiKey(), { model: DEFAULT_MODEL }) : null;
      if (!r?.ok || r.model === geminiModel()) throw e;
      setGeminiModel(r.model);
      return readPrint(data, mime, opts);
    });
    if (!tickets.length) { say(missing || 'Não encontrei nenhuma operação neste print.', true); return; }
    if (missing) tickets[0] = { ...tickets[0], nota: [tickets[0].nota, missing].filter(Boolean).join(' · ') };
    openTickets(tickets);
  } catch (e) {
    say(e?.message || 'Não consegui ler o print.', true);
  }
}

/* ---------- copiar / partilhar ---------- */

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = Object.assign(document.createElement('textarea'), { value: text });
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

async function copyToast(text, msg) {
  const ok = await copy(text);
  toast(ok ? msg : 'Não consegui copiar', !ok);
}

async function shareText(title, text) {
  if (navigator.share) {
    try { await navigator.share({ title, text }); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
  await copyToast(text, 'Copiado — cola na tua app de IA');
}

/* ---------- o ecrã do assistente ---------- */

const step = (n, html) => `<div class="guide-step"><span class="guide-n">${n}</span><div>${html}</div></div>`;

/** Assistente de IA. `image` é um print partilhado para a app; `text` e `msg`, o que veio numa partilha de texto. */
export function modalAi({ image = null, text = '', msg = '' } = {}) {
  const key = geminiKey();
  openModal(`<div class="mh"><h3>🤖 Assistente IA</h3><button type="button" class="x" data-action="modal-close" aria-label="Fechar">✕</button></div>
    <p class="mlead">Tira um print da compra ou venda e a IA preenche o formulário por ti. <b>Nada se grava sem confirmares.</b></p>
    ${key ? '<button type="button" class="btn pri wide" data-action="ai" style="justify-content:center;margin-bottom:14px">✨ Conversar com a Aurora</button>' : ''}
    ${msg ? `<div class="aifill warnbox">${esc(msg)}</div>` : ''}

    <div class="set-sec">📷 Automático, com o Gemini (grátis)</div>
    ${key
      ? `<label class="btn pri wide ai-pick">📷 Escolher print<input type="file" id="aiFile" accept="image/*" class="hide"></label>
         <div class="curhint ai-status" id="aiStatus" aria-live="polite">No telemóvel: na galeria, <b>Partilhar → Aurora</b>. No PC: copia o print e carrega <b>Ctrl+V</b> aqui, ou arrasta a imagem para esta janela.</div>
         <details class="guide-alt"><summary>Opções do Gemini</summary>
           <div class="field"><label for="aiModel">Modelo</label><input class="inp mono" id="aiModel" value="${esc(geminiModel())}" placeholder="${DEFAULT_MODEL}" autocomplete="off" spellcheck="false"></div>
           <div class="row2"><button type="button" class="btn ghost" id="aiModelSave" style="justify-content:center">Guardar modelo</button>
             <button type="button" class="btn danger ghost" id="aiKeyDel" style="justify-content:center">Remover chave</button></div></details>`
      : `<div class="guide">
          ${step(1, 'Entra em <a class="lnk" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> com a tua conta Google e carrega em <b>Create API key</b>. É grátis.')}
          ${step(2, 'Copia a chave e cola-a aqui.')}
        </div>
        <div class="pqrow"><input class="inp mono" id="aiKey" type="password" placeholder="AIza…" autocomplete="off" spellcheck="false">
          <button type="button" class="btn pri" id="aiKeySave">Ligar</button></div>
        <div class="curhint ai-status" id="aiStatus" aria-live="polite"></div>`}
    <div class="curhint">A chave fica <b>só neste dispositivo</b> (fora dos backups e da sincronização: no PC e no telemóvel cola-se uma vez em cada). O print vai para a Google; no plano grátis ela pode usá-lo para melhorar os produtos, com revisão humana — corta o nome ou o nº de conta, se aparecerem. Há um limite diário de pedidos.</div>

    <div class="sep"></div>
    <div class="set-sec">💬 Com a tua app de IA (Claude, Gemini, ChatGPT)</div>
    <div class="guide">
      ${step(1, `<b>Uma vez:</b> cria um projeto (Claude), um Gem (Gemini) ou um GPT e cola lá as instruções da Aurora.<br><button type="button" class="btn ghost sm" id="aiInstr" style="margin-top:8px">📋 Copiar instruções</button>`)}
      ${step(2, 'Envia o print a essa IA, nesse projeto. Responde com um link <b>Abrir na Aurora</b>: toca nele.')}
      ${step(3, 'Se o link não abrir a app, copia a resposta e cola aqui.')}
    </div>
    <textarea class="inp" id="aiText" rows="3" placeholder="Cola aqui a resposta da IA">${esc(text)}</textarea>
    <div class="row2" style="margin-top:10px"><button type="button" class="btn ghost" id="aiPaste" style="justify-content:center">📋 Colar</button>
      <button type="button" class="btn pri" id="aiGo" style="justify-content:center">Abrir operação</button></div>

    <div class="sep"></div>
    <div class="set-sec">🧠 Perguntas sobre a carteira</div>
    <p class="mlead">Partilha o resumo da carteira com a IA e pergunta: "quanto ganhei este ano?", "quanto pago de swap por mês?", "e se a ação X cair 10%?". O resumo leva posições, saldos e vendas, e só sai daqui quando o partilhas.</p>
    <div class="row2"><button type="button" class="btn ghost" id="aiShare" style="justify-content:center">↗ Partilhar resumo</button>
      <button type="button" class="btn ghost" id="aiCopy" style="justify-content:center">📋 Copiar resumo</button></div>`);

  let pending = image;
  const modal = modalEl();
  // o #modal é partilhado por todos os ecrãs: só reage enquanto o assistente estiver aberto
  modal.ondragover = e => { if ($('#aiText') && e.dataTransfer?.types?.includes('Files')) e.preventDefault(); };
  modal.ondrop = e => {
    const f = $('#aiText') && imageIn(e.dataTransfer?.files);
    if (!f) return;
    e.preventDefault();
    gotImage(f);
  };
  $('#aiFile')?.addEventListener('change', e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) runPrint(f); });
  const on = (id, fn) => { const el = $(`#${id}`); if (el) el.onclick = fn; };
  on('aiKeySave', async () => {
    const k = cleanKey($('#aiKey').value), btn = $('#aiKeySave'), st = $('#aiStatus');
    const say = (msg, err = false) => { st.textContent = msg; st.classList.toggle('err', err); };
    if (k.length < 20) return say('Cola a chave completa — começa por AIza… (no AI Studio, toca na chave para a copiar inteira).', true);
    btn.disabled = true;
    say('A confirmar a chave na Google…');
    const r = await checkGeminiKey(k);
    btn.disabled = false;
    if (r.ok === false) return say(r.error, true);
    setGeminiKey(k);
    if (r.model) setGeminiModel(r.model);
    toast(r.ok ? 'Gemini ligado' : 'Chave guardada — não deu para a confirmar agora (sem internet?)', !r.ok);
    modalAi({ image: pending });
  });
  on('aiModelSave', () => { setGeminiModel($('#aiModel').value); toast('Modelo guardado'); });
  on('aiKeyDel', () => {
    if (!confirm('Remover a chave do Gemini deste dispositivo?')) return;
    setGeminiKey('');
    modalAi();
  });
  $('#aiInstr').onclick = () => copyToast(aiInstructions(appUrl()), 'Instruções copiadas — cola-as no projeto da tua IA');
  $('#aiPaste').onclick = async () => {
    try {
      $('#aiText').value = await navigator.clipboard.readText();
    } catch {
      toast('Mantém o dedo na caixa e escolhe Colar', true);
      $('#aiText').focus();
    }
  };
  $('#aiGo').onclick = () => {
    const tickets = parseTickets($('#aiText').value);
    if (!tickets.length) return toast('Não encontrei nenhuma operação — cola a resposta com o link “Abrir na Aurora”', true);
    openTickets(tickets);
  };
  $('#aiShare').onclick = () => shareText('Aurora — carteira', portfolioDigest());
  $('#aiCopy').onclick = () => copyToast(portfolioDigest(), 'Resumo copiado — cola-o na tua app de IA');
  if (pending && key) { runPrint(pending); pending = null; }
}

const imageIn = files => [...(files ?? [])].find(f => f.type?.startsWith('image/'));

/** Um print colado ou largado no assistente: lê-o logo, ou guarda-o até o Gemini ficar ligado. */
function gotImage(f) {
  if (geminiKey()) runPrint(f);
  else modalAi({ image: f, msg: 'Para a Aurora ler o print sozinha, liga o Gemini (grátis) aqui em baixo.' });
}

// Ctrl+V de um print com o assistente aberto (no PC: Win+Shift+S e depois Ctrl+V)
document.addEventListener('paste', e => {
  const f = $('#aiText') && imageIn(e.clipboardData?.files);
  if (!f) return;
  e.preventDefault();
  gotImage(f);
});

/* ---------- o que chega de fora: links "#ia?…" e partilhas para a app ---------- */

/** Lê (e limpa do endereço) o que chegou: um link da IA, texto ou prints partilhados. */
export async function takeIncoming() {
  const u = new URL(location.href);
  const hash = u.hash.startsWith('#ia?') ? u.hash : '';
  const shared = u.searchParams.has('partilha');
  let text = ['title', 'text', 'url'].map(k => u.searchParams.get(k)).filter(Boolean).join('\n');
  if (!hash && !shared && !text) return null;
  history.replaceState(null, '', u.pathname);
  const images = [];
  if (shared && 'caches' in self) {
    try {
      const cache = await caches.open(SHARE_CACHE);
      for (const name of ['print', 'print-0', 'print-1', 'print-2', 'print-3']) {
        const r = await cache.match(sharedUrl(name));
        if (r) images.push(await r.blob());
      }
      const txt = await cache.match(sharedUrl('text'));
      if (txt) text = `${text}\n${await txt.text()}`;
      await caches.delete(SHARE_CACHE);
    } catch { /* sem cache: segue sem os prints */ }
  }
  return { tickets: parseTickets(`${hash}\n${text}`), text: text.trim(), images };
}

/** Abre o que chegou: operações num link vão para o formulário; prints e texto, para a conversa (`toChat`). */
export function handleIncoming(inc, toChat) {
  if (!inc) return;
  if (inc.images?.length) {
    if (toChat) toChat({ images: inc.images, send: true });
    else modalAi({ image: inc.images[0] });
    return;
  }
  if (inc.tickets.length) openTickets(inc.tickets);
  else if (inc.text && toChat) toChat({ draft: `Regista esta operação:\n${inc.text}` });
  else if (inc.text) modalAi({ text: inc.text, msg: 'Não encontrei nenhuma operação no que partilhaste.' });
}
