import { state, hasData } from '../store.js';
import { syncEnabled } from '../sync/engine.js';
import { CURRENCIES } from '../config.js';
import { parseTickets, findOpen, aiInstructions, KIND } from '../ai/ticket.js';
import { readPrint, geminiKey, setGeminiKey, geminiModel, setGeminiModel, checkGeminiKey, cleanKey, DEFAULT_MODEL } from '../ai/gemini.js';
import { portfolioDigest } from '../ai/digest.js';
import { cfdUnderlying, xtbToYahoo, coinBySymbol } from '../import/xtb.js';
import { STOCKS, byQuote, searchLocal } from '../stocks.js';
import { searchCoins } from '../quotes/crypto.js';
import { searchYahoo } from '../quotes/stocks.js';
import { conv } from '../fx.js';
import { metrics, qty, quoteCurOf } from '../calc.js';
import { esc, money, units, signed } from '../format.js';
import { $, toast, openModal, modalEl, onNextClose } from './dom.js';
import { modalAdd, modalReinforce, modalClose } from './modal-position.js';
import { modalCfd } from './modal-cfd.js';
import { knownCoins } from './modal-import.js';

/*
 * Assistente de IA: lê prints de operações (pelo Gemini, com a chave do utilizador, ou pela app de IA que ele
 * já usa, que responde com um link "#ia?…") e abre o formulário certo preenchido. Nada se grava sem confirmação.
 */

const SHARE_CACHE = 'aurora-share';
const appUrl = () => location.origin + location.pathname.replace(/index\.html$/, '');
const sharedUrl = name => new URL(`shared/${name}`, appUrl()).href;
const upper = s => String(s ?? '').trim().toUpperCase();

/* ---------- ativos ---------- */

async function findCoin(t) {
  const sym = upper(t.simbolo).replace(/[^A-Z0-9]/g, '');
  const known = knownCoins()[sym];
  if (known) return { id: known.id, name: known.name, symbol: sym, thumb: known.thumb || '' };
  const u = cfdUnderlying(t.simbolo ?? '', t.nome ?? '');
  const fixed = coinBySymbol(sym) ?? (u.coin ? { coin: u.coin, symbol: u.symbol, name: u.name } : null);
  const want = fixed?.symbol || sym;
  const res = await searchCoins(want || t.nome).catch(() => []);
  const hit = res.find(c => c.id === fixed?.coin)
    ?? res.filter(c => upper(c.symbol) === want).sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity))[0];
  if (hit) return { id: hit.id, name: hit.name, symbol: upper(hit.symbol), thumb: hit.thumb };
  return fixed ? { id: fixed.coin, name: fixed.name, symbol: fixed.symbol, thumb: '' } : null;
}

async function findStock(t) {
  if (t.isin) {
    const r = searchLocal(t.isin, 3);
    if (r.length) return { ...(r.find(s => s.c === t.moeda) ?? r[0]) };
  }
  const raw = upper(t.simbolo).replace(/_\d+$/, '');
  const x = xtbToYahoo(raw);
  if (x && byQuote(x.y)) return { ...byQuote(x.y) };
  const sym = x?.ticker ?? raw.replace(/\.[A-Z]{1,3}$/, '');
  const cands = sym ? STOCKS.filter(s => s.t === sym || s.y === raw) : [];
  const tr = t.corretora === 'Trade Republic';
  const best = cands.find(s => s.y === raw)
    ?? cands.find(s => s.c === (tr ? 'EUR' : t.moeda))
    ?? (cands.length === 1 ? cands[0] : null);
  if (best) return { ...best };
  if (x) return { n: t.nome || x.ticker, t: x.ticker, x: x.market, y: x.y, c: t.moeda ?? null };
  const res = await searchYahoo(sym || t.nome).catch(() => []);
  const hit = res.find(s => upper(s.t) === sym && (!t.moeda || !s.c || s.c === t.moeda));
  return hit ? { ...hit } : null;
}

function guessKind(t) {
  const sym = upper(t.simbolo);
  return knownCoins()[sym] || coinBySymbol(sym) || cfdUnderlying(t.simbolo ?? '', t.nome ?? '').coin ? 'cripto' : 'acao';
}

/* ---------- abrir uma operação no formulário certo ---------- */

// um link aberto noutro browser cai numa Aurora vazia e sem sincronização: o que se gravar lá não chega aos outros dispositivos
const LONELY = '⚠ Esta Aurora está vazia neste browser e sem sincronização. Se os teus dados estão noutro browser ou na app instalada, abre o link lá.';

function banner(t, lines, step) {
  const all = [!hasData() && !syncEnabled() && LONELY, ...lines, t.nota && `Nota da IA: ${esc(t.nota)}`].filter(Boolean);
  modalEl().querySelector('.mh')?.insertAdjacentHTML('afterend',
    `<div class="aifill"><b>🤖 Lido do print${step}</b> — confirma os valores antes de guardar.${all.map(l => `<div>${l}</div>`).join('')}</div>`);
}

/** Valores de uma compra para o formulário: com o total pago fica exato. */
function buyFill(t, kind, moneyCur) {
  const total = t.total > 0 && (!t.conta || t.conta === moneyCur) ? t.total : undefined;
  if (kind === 'stock') return { shares: t.qtd, priceQ: t.preco, priceCur: t.moeda, cost: total, rate: total ? undefined : t.cambio };
  if (t.qtd > 0 && total) return { shares: t.qtd, cost: total };
  if (t.preco > 0 && total && (!t.moeda || t.moeda === moneyCur)) return { entry: t.preco, amount: total };
  if (t.qtd > 0 && t.preco > 0) {
    const fees = t.taxas > 0 && (!t.conta || t.conta === moneyCur) ? t.taxas : 0;
    return { shares: t.qtd, cost: conv(t.qtd * t.preco, t.moeda || moneyCur, moneyCur) + fees };
  }
  return { entry: t.preco, amount: total };
}

const SIZES = [0.001, 0.01, 0.1, 1, 2, 5, 10, 20, 25, 50, 100, 1000, 10_000, 100_000];
const nearest = x => SIZES.reduce((b, v) => (Math.abs(Math.log(v / x)) < Math.abs(Math.log(b / x)) ? v : b));

async function openCfd(t, step) {
  const u = cfdUnderlying(t.simbolo ?? '', t.nome ?? '');
  let coin = null, stock = null;
  if (u.coin || knownCoins()[upper(t.simbolo)] || coinBySymbol(t.simbolo)) coin = await findCoin(u.coin ? { ...t, simbolo: u.symbol, nome: u.name } : t);
  else if (u.y) stock = { n: u.name, t: u.symbol, y: u.y, c: u.quoteCur };
  else {
    const s = await findStock(t);
    if (s) stock = { n: s.n, t: s.t, y: s.y, c: s.c };
  }
  const qc = t.moeda ?? (coin ? 'USD' : stock?.c) ?? 'USD', lines = [];
  let vol = t.qtd;
  // na XTB o volume vem em lotes: com a margem e a alavancagem do print dá para saber quantas unidades vale cada lote
  if (vol > 0 && t.preco > 0 && t.margem > 0 && t.alav > 0) {
    const ratio = conv(t.margem * t.alav, t.conta || 'EUR', qc) / (vol * t.preco), size = nearest(ratio);
    if (size !== 1 && Math.abs(Math.log(ratio / size)) < 0.25) {
      vol = Math.round(vol * size * 1e8) / 1e8;
      lines.push(`Volume: ${units(t.qtd)} lotes × ${units(size)} = <b>${units(vol)} unidades</b> (pela margem e alavancagem do print).`);
    }
  } else if (u.y && /[\^=]/.test(u.y)) {
    lines.push('⚠ Num índice ou matéria-prima, 1 lote pode valer várias unidades — confirma o volume com o valor do contrato.');
  }
  modalCfd(null, {
    coin, stock, side: t.lado, vol, px: t.preco, qc, lev: t.alav ?? u.leverage, margin: t.margem, swap: t.swap, spread: t.spread,
    platform: t.corretora === 'Outra' ? undefined : t.corretora, date: t.data,
  });
  if (!coin && !stock) {
    lines.push('Escolhe o ativo na lista — não o encontrei sozinho.');
    const s = $('#cSearch');
    if (s) { s.value = t.simbolo || t.nome || ''; s.dispatchEvent(new Event('input')); }
  }
  banner(t, lines, step);
  return true;
}

function openClose(t, step) {
  const p = findOpen(t, state.positions);
  if (!p) {
    toast(`Não encontrei ${t.nome || t.simbolo} em aberto${t.corretora && t.corretora !== 'Outra' ? ` na ${t.corretora}` : ''} — regista primeiro a compra.`, true);
    return false;
  }
  const lines = [], m = metrics(p), held = qty(p);
  if (t.corretora && t.corretora !== 'Outra' && p.platform !== t.corretora) lines.push(`⚠ O print é da ${esc(t.corretora)}, mas esta posição está na ${esc(p.platform)}.`);
  const px = t.preco > 0 ? (t.moeda && t.moeda !== m.nativeCur ? conv(t.preco, t.moeda, m.nativeCur) : t.preco) : 0;
  if (p.kind === 'cfd') {
    if (t.qtd > 0 && Math.abs(t.qtd - held) > held * 0.001) lines.push(`⚠ O print fala em ${units(t.qtd)} e o CFD tem ${units(held)} — aqui fecha-se o CFD todo.`);
    if (Number.isFinite(t.resultado)) lines.push(`Resultado na corretora: <b>${signed(t.resultado, money(t.resultado, t.conta || p.currency))}</b> — compara com o de baixo.`);
    modalClose(p.id, { price: px, swap: t.swappago, date: t.data });
  } else {
    if (t.qtd > held * 1.000001) lines.push(`⚠ O print vende ${units(t.qtd)}, mas só tens ${units(held)} registadas.`);
    const received = t.total > 0 && (!t.conta || t.conta === p.currency) ? t.total : undefined;
    const sold = t.qtd > 0 ? Math.min(t.qtd, held) : held;
    // na moeda da conta o recebido entra pelo preço: com as comissões descontadas, o resultado bate com a corretora
    const exact = received && m.nativeCur === p.currency;
    if (exact) lines.push(`Recebido segundo a corretora: <b>${money(received, p.currency)}</b> — o preço de venda fica ${money(received / sold, p.currency)} para bater certo.`);
    modalClose(p.id, { qty: t.qtd, price: exact ? received / sold : px, date: t.data, received, rate: t.cambio });
  }
  banner(t, lines, step);
  return true;
}

async function openTicket(t0, step) {
  const t = { ...t0, tipo: t0.tipo ?? guessKind(t0) };
  if (t.op === 'fechar') return openClose(t, step);
  if (t.tipo === 'cfd') return openCfd(t, step);
  const kind = KIND[t.tipo], platform = t.corretora === 'Outra' ? undefined : t.corretora;
  const same = platform ? findOpen(t, state.positions.filter(p => p.platform === platform)) : null;
  if (same) {
    modalReinforce(same.id, { ...buyFill(t, kind, same.currency), priceCur: kind === 'stock' ? t.moeda ?? quoteCurOf(same) : undefined, date: t.data });
    banner(t, [`Já tens ${esc(same.name)} na ${esc(same.platform)}: entra como <b>reforço</b> e o preço médio é recalculado.`], step);
    return true;
  }
  const opts = kind === 'crypto' ? ['EUR', 'USD'] : CURRENCIES;
  const account = opts.includes(t.conta) ? t.conta : 'EUR';
  const asset = kind === 'crypto' ? await findCoin(t) : await findStock(t);
  modalAdd({
    kind, coin: kind === 'crypto' ? asset : null, stock: kind === 'stock' ? asset : null,
    search: asset ? null : t.simbolo || t.nome, account, platform, date: t.data, fill: buyFill(t, kind, account),
  });
  banner(t, asset ? [] : ['Escolhe o ativo na lista — não o encontrei sozinho.'], step);
  return true;
}

let queue = [], total = 0;

/** Abre as operações uma a uma: a seguinte aparece quando a anterior é gravada ou cancelada. */
export function openTickets(list) {
  queue = [...list];
  total = list.length;
  next();
}

async function next() {
  const t = queue.shift();
  if (!t) return;
  const step = total > 1 ? ` · ${total - queue.length} de ${total}` : '';
  let opened = false;
  try {
    opened = await openTicket(t, step);
  } catch (e) {
    toast(e?.message || 'Não consegui abrir esta operação', true);
  }
  if (!queue.length) return;
  if (opened) onNextClose(() => setTimeout(next, 300));
  else setTimeout(next, 1800);
}

/* ---------- prints ---------- */

const b64 = blob => new Promise((res, rej) => {
  const fr = new FileReader();
  fr.onload = () => res(String(fr.result).split(',')[1] ?? '');
  fr.onerror = () => rej(new Error('Não consegui ler a imagem.'));
  fr.readAsDataURL(blob);
});

/** Reduz o print (lado maior até 2000 px, JPEG) para ir mais depressa e gastar menos quota. */
async function prepImage(file) {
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

/** Lê (e limpa do endereço) o que chegou: um link da IA, texto ou um print partilhado. */
export async function takeIncoming() {
  const u = new URL(location.href);
  const hash = u.hash.startsWith('#ia?') ? u.hash : '';
  const shared = u.searchParams.has('partilha');
  let text = ['title', 'text', 'url'].map(k => u.searchParams.get(k)).filter(Boolean).join('\n');
  if (!hash && !shared && !text) return null;
  history.replaceState(null, '', u.pathname);
  let image = null;
  if (shared && 'caches' in self) {
    try {
      const cache = await caches.open(SHARE_CACHE);
      const [img, txt] = await Promise.all([cache.match(sharedUrl('print')), cache.match(sharedUrl('text'))]);
      if (img) image = await img.blob();
      if (txt) text = `${text}\n${await txt.text()}`;
      await caches.delete(SHARE_CACHE);
    } catch { /* sem cache: segue sem o print */ }
  }
  return { tickets: parseTickets(`${hash}\n${text}`), text: text.trim(), image };
}

export function handleIncoming(inc) {
  if (!inc) return;
  if (inc.image) {
    modalAi({ image: inc.image, msg: geminiKey() ? '' : 'Para a Aurora ler o print sozinha, liga o Gemini (grátis) aqui em baixo — ou envia o print para a tua app de IA.' });
    return;
  }
  if (inc.tickets.length) openTickets(inc.tickets);
  else if (inc.text) modalAi({ text: inc.text, msg: 'Não encontrei nenhuma operação no que partilhaste.' });
}
