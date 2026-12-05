/* CriaVídeo IA — cria vídeo a partir de um prompt ou texto falado.
   APIs gratuitas usadas:
   - Roteiro: https://text.pollinations.ai/ (limite grátis de 100/dia por IP; sem chave)
   - Imagens: https://image.pollinations.ai/prompt/... (grátis; pode dar 503 por limite — o app tenta de novo)
   - Narração: endpoint não-oficial do Google Translate TTS (grátis; textos curtos por pedido)
   Se o roteiro por IA falhar, o app monta um roteiro básico local e avisa. */

'use strict';

var $ = function (id) { return document.getElementById(id); };
var TEMPO_MAX_TTS = 180; // caracteres por pedido do TTS do Google
var VIDEOS_KEY = 'cv_videos_v1';

var videosSalvos = [];
var videoAtual = null; // { titulo, blob, url, nomeArquivo, miniatura, data, comAudio }
var roteiroAtual = null;

try { videosSalvos = JSON.parse(localStorage.getItem(VIDEOS_KEY) || '[]'); } catch (e) { videosSalvos = []; }

/* ---------- Capacitor (com fallbacks para navegador comum) ---------- */
function cap() { return (window.Capacitor && window.Capacitor.Plugins) || {}; }
function temCapacitor() { return !!(window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Filesystem); }
function converterSrc(path) {
  if (window.Capacitor && window.Capacitor.convertFileSrc) return window.Capacitor.convertFileSrc(path);
  return path;
}

/* ---------- Utilidades ---------- */
function mostrarErro(msg) {
  var el = $('erro');
  el.textContent = msg;
  el.classList.remove('oculto');
}
function limparErro() { $('erro').classList.add('oculto'); }
function setProgresso(texto, pct) {
  $('progresso').classList.remove('oculto');
  $('progresso-texto').textContent = texto;
  $('progresso-barra').style.width = pct + '%';
}
function esconderProgresso() { $('progresso').classList.add('oculto'); }
function esperar(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }
function hojeBR(ts) {
  try { return new Date(ts).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  catch (e) { return ''; }
}
function blobParaBase64(blob) {
  return new Promise(function (res, rej) {
    var r = new FileReader();
    r.onloadend = function () { res(String(r.result).split(',')[1]); };
    r.onerror = rej;
    r.readAsDataURL(blob);
  });
}
function sleep(ms) { return esperar(ms); }

/* ---------- Abas ---------- */
function mostrarAba(qual) {
  $('aba-criar').classList.toggle('ativa', qual === 'criar');
  $('aba-meus').classList.toggle('ativa', qual === 'meus');
  $('tela-criar').classList.toggle('oculto', qual !== 'criar');
  $('tela-meus').classList.toggle('oculto', qual !== 'meus');
  if (qual === 'meus') renderizarLista();
}

function usarExemplo(btn) { $('prompt').value = btn.textContent.trim(); limparErro(); }

/* ---------- Microfone (Web Speech API) ---------- */
var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
var reconhecendo = false;
(function initMic() {
  if (!SR) {
    var b = $('btn-mic');
    b.disabled = true;
    b.title = 'Reconhecimento de voz não disponível neste aparelho — digite o tema.';
    $('mic-status').textContent = 'Neste aparelho o microfone não funciona — digite o tema.';
  }
})();

function ouvirTema() {
  if (!SR || reconhecendo) return;
  var rec = new SR();
  rec.lang = 'pt-BR';
  rec.interimResults = false;
  rec.maxAlternatives = 1;
  reconhecendo = true;
  $('btn-mic').classList.add('ouvindo');
  $('mic-status').textContent = 'Ouvindo... fale o tema do vídeo.';
  rec.onresult = function (ev) {
    var texto = ev.results[0][0].transcript || '';
    $('prompt').value = texto.trim();
    $('mic-status').textContent = 'Entendi: "' + texto.trim() + '"';
  };
  rec.onerror = function (ev) {
    $('mic-status').textContent = 'Não consegui ouvir. Tente de novo ou digite o tema.';
    if (ev.error === 'not-allowed') $('mic-status').textContent = 'Permita o uso do microfone para falar o tema.';
  };
  rec.onend = function () {
    reconhecendo = false;
    $('btn-mic').classList.remove('ouvindo');
  };
  try { rec.start(); } catch (e) { reconhecendo = false; $('btn-mic').classList.remove('ouvindo'); }
}

/* ---------- Lista: Meus vídeos ---------- */
function salvarLista() {
  try { localStorage.setItem(VIDEOS_KEY, JSON.stringify(videosSalvos)); } catch (e) {}
  $('contador-videos').textContent = videosSalvos.length;
}

function renderizarLista() {
  $('contador-videos').textContent = videosSalvos.length;
  var lista = $('lista-videos');
  lista.innerHTML = '';
  $('lista-vazia').classList.toggle('oculto', videosSalvos.length > 0);
  videosSalvos.forEach(function (v, i) {
    var div = document.createElement('div');
    div.className = 'item-video';
    var img = document.createElement('img');
    img.src = v.miniatura || '';
    img.alt = 'Miniatura';
    var meta = document.createElement('div');
    meta.className = 'meta';
    var h = document.createElement('h3');
    h.textContent = v.titulo;
    var p = document.createElement('p');
    p.textContent = hojeBR(v.data) + (v.comAudio ? ' • com narração' : ' • sem narração');
    meta.appendChild(h); meta.appendChild(p);
    var botoes = document.createElement('div');
    botoes.className = 'botoes';
    var b1 = document.createElement('button'); b1.textContent = '▶ Assistir';
    b1.onclick = function () { assistirVideo(i); };
    var b2 = document.createElement('button'); b2.textContent = '📤 Compartilhar';
    b2.onclick = function () { compartilharVideo(i); };
    var b2b = document.createElement('button'); b2b.textContent = '💾 Baixar';
    b2b.onclick = function () { baixarVideo(i); };
    var b3 = document.createElement('button'); b3.textContent = '🗑 Excluir';
    b3.onclick = function () { excluirVideo(i); };
    botoes.appendChild(b1); botoes.appendChild(b2); botoes.appendChild(b2b); botoes.appendChild(b3);
    div.appendChild(img); div.appendChild(meta); div.appendChild(botoes);
    lista.appendChild(div);
  });
}

async function assistirVideo(i) {
  var v = videosSalvos[i];
  if (!v) return;
  var mv = $('modal-video');
  var P = cap();
  var nome = v.nomeArquivo || (v.caminho ? v.caminho.split('/').pop() : null);
  // Lê o arquivo salvo e toca por blob URL — o caminho direto do arquivo
  // nem sempre toca no player do Android, e a URL blob salva na lista
  // morre quando o app fecha. Ler de novo resolve os dois casos.
  try {
    if (P.Filesystem && nome) {
      var lido = await P.Filesystem.readFile({ path: nome, directory: 'DATA' });
      var blob = await (await fetch('data:video/webm;base64,' + lido.data)).blob();
      mv.src = URL.createObjectURL(blob);
    } else if (v.url) { mv.src = v.url; }
    else { mostrarErro('Não foi possível abrir este vídeo. O arquivo pode ter sido apagado.'); return; }
  } catch (e) {
    if (v.url) { mv.src = v.url; }
    else { mostrarErro('Não foi possível abrir este vídeo. Tente criar de novo.'); return; }
  }
  $('modal-titulo').textContent = v.titulo;
  $('modal').classList.remove('oculto');
  try { await mv.play(); } catch (e) {}
}
function fecharModal() {
  var mv = $('modal-video');
  mv.pause();
  if (mv.src && mv.src.indexOf('blob:') === 0) { try { URL.revokeObjectURL(mv.src); } catch (e) {} }
  mv.removeAttribute('src'); mv.load();
  $('modal').classList.add('oculto');
}

async function compartilharVideo(i) {
  var v = videosSalvos[i];
  if (!v) return;
  var P = cap();
  try {
    if (P.Share && v.caminho) {
      // "files" anexa o vídeo de verdade; "url" só mandava o caminho como texto.
      await P.Share.share({ title: v.titulo, files: [v.caminho], dialogTitle: 'Compartilhar vídeo' });
      return;
    }
    if (P.Share && v.url) {
      var blob = await (await fetch(v.url)).blob();
      var file = new File([blob], (v.titulo || 'video') + '.webm', { type: 'video/webm' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: v.titulo });
        return;
      }
    }
    mostrarErro('Não foi possível compartilhar este vídeo neste aparelho.');
  } catch (e) { mostrarErro('Compartilhamento cancelado ou indisponível.'); }
}

async function baixarVideo(i) {
  var v = videosSalvos[i];
  if (!v) return;
  var P = cap();
  try {
    if (P.Share && v.caminho) {
      // No Android, "baixar" é salvar pelo menu de compartilhar: escolha
      // Arquivos, Drive ou WhatsApp para guardar o vídeo no aparelho.
      await P.Share.share({ title: v.titulo, files: [v.caminho], dialogTitle: 'Baixar vídeo — escolha onde salvar' });
      return;
    }
    if (P.Share && v.url) {
      var blob = await (await fetch(v.url)).blob();
      var file = new File([blob], (v.titulo || 'video') + '.webm', { type: 'video/webm' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: v.titulo });
        return;
      }
    }
    mostrarErro('Não foi possível baixar este vídeo neste aparelho.');
  } catch (e) { mostrarErro('Download cancelado ou indisponível.'); }
}

async function excluirVideo(i) {
  var v = videosSalvos[i];
  if (!v) return;
  if (!confirm('Excluir o vídeo "' + v.titulo + '"?')) return;
  var P = cap();
  try {
    if (P.Filesystem && v.nomeArquivo) {
      await P.Filesystem.deleteFile({ path: v.nomeArquivo, directory: 'DATA' });
    }
  } catch (e) {}
  videosSalvos.splice(i, 1);
  salvarLista();
  renderizarLista();
}

function salvarNaLista() {
  if (!videoAtual) return;
  if (!videoAtual.nomeArquivo && !videoAtual.url) { mostrarErro('O vídeo ainda não foi salvo no aparelho.'); return; }
  if (!videoAtual.nomeArquivo) {
    mostrarErro('O vídeo foi criado, mas não consegui salvar o arquivo no aparelho — ele só existe até você fechar o app. Tente criar de novo com a internet ligada.');
  }
  videosSalvos.unshift({
    titulo: videoAtual.titulo,
    data: videoAtual.data,
    nomeArquivo: videoAtual.nomeArquivo || null,
    caminho: videoAtual.caminho || null,
    // Não guarda a URL blob: ela morre quando o app fecha e o vídeo
    // ficava impossível de assistir depois. O arquivo salvo é o que vale.
    url: videoAtual.caminho ? null : (videoAtual.url || null),
    miniatura: videoAtual.miniatura || '',
    comAudio: !!videoAtual.comAudio
  });
  salvarLista();
  renderizarLista();
  mostrarAba('meus');
}

async function compartilharAtual() {
  if (!videoAtual) return;
  var P = cap();
  try {
    if (P.Share && videoAtual.caminho) {
      await P.Share.share({ title: videoAtual.titulo, files: [videoAtual.caminho], dialogTitle: 'Compartilhar vídeo' });
      return;
    }
    if (videoAtual.blob) {
      var file = new File([videoAtual.blob], (videoAtual.titulo || 'video') + '.webm', { type: 'video/webm' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: videoAtual.titulo });
        return;
      }
      var a = document.createElement('a');
      a.href = URL.createObjectURL(videoAtual.blob);
      a.download = (videoAtual.titulo || 'video') + '.webm';
      a.click();
      return;
    }
    mostrarErro('Não foi possível compartilhar este vídeo.');
  } catch (e) { mostrarErro('Compartilhamento cancelado ou indisponível.'); }
}

async function baixarAtual() {
  if (!videoAtual) return;
  var P = cap();
  try {
    if (P.Share && videoAtual.caminho) {
      await P.Share.share({ title: videoAtual.titulo, files: [videoAtual.caminho], dialogTitle: 'Baixar vídeo — escolha onde salvar' });
      return;
    }
    if (videoAtual.blob) {
      var file = new File([videoAtual.blob], (videoAtual.titulo || 'video') + '.webm', { type: 'video/webm' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: videoAtual.titulo });
        return;
      }
      var a = document.createElement('a');
      a.href = URL.createObjectURL(videoAtual.blob);
      a.download = (videoAtual.titulo || 'video') + '.webm';
      a.click();
      return;
    }
    mostrarErro('Não foi possível baixar este vídeo neste aparelho.');
  } catch (e) { mostrarErro('Download cancelado ou indisponível.'); }
}

/* ---------- Ouvir narração (prévia com voz do aparelho) ---------- */
function ouvirNarracao() {
  if (!roteiroAtual) return;
  if (!('speechSynthesis' in window)) { mostrarErro('Este aparelho não tem voz para leitura.'); return; }
  window.speechSynthesis.cancel();
  var texto = roteiroAtual.cenas.map(function (c) { return c.narracao; }).join(' ');
  var u = new SpeechSynthesisUtterance(texto);
  u.lang = 'pt-BR';
  u.rate = 1;
  window.speechSynthesis.speak(u);
}

renderizarLista();

/* ---------- Roteiro ---------- */
function limparTema(tema) {
  return tema.replace(/^(v[ií]deo\s+(sobre|de|do|da)\s+|um\s+v[ií]deo\s+sobre\s+|fala\s+sobre\s+|me\s+mostra\s+)/i, '').trim();
}

function extrairJSON(texto) {
  if (!texto) return null;
  var t = texto.replace(/```json/gi, '').replace(/```/g, '').trim();
  var ini = t.indexOf('{');
  var fim = t.lastIndexOf('}');
  if (ini < 0 || fim <= ini) return null;
  try { return JSON.parse(t.slice(ini, fim + 1)); } catch (e) { return null; }
}

function normalizarRoteiro(obj, tema) {
  if (!obj || !Array.isArray(obj.cenas) || obj.cenas.length === 0) return null;
  var cenas = obj.cenas.slice(0, 6).map(function (c, i) {
    return {
      narracao: String(c.narracao || c.texto || '').trim() || ('Cena ' + (i + 1) + ' sobre ' + tema + '.'),
      legenda: String(c.legenda || c.titulo || '').trim().slice(0, 90) || ('Cena ' + (i + 1)),
      imagem: String(c.imagem || c.descricao_imagem || c.imagem_descricao || '').trim() || ('ilustração sobre ' + tema)
    };
  });
  return { titulo: String(obj.titulo || tema).trim().slice(0, 80), cenas: cenas };
}

async function gerarRoteiroIA(tema) {
  var prompt = 'Responda SOMENTE com JSON válido, sem markdown e sem texto fora do JSON. ' +
    'Crie um roteiro de vídeo educativo em pt-BR com 5 cenas curtas sobre: ' + tema + '. ' +
    'Formato exato: {"titulo": "título curto do vídeo", "cenas": [{"narracao": "1 a 2 frases explicando a cena", "legenda": "frase curta para aparecer na tela", "imagem": "descrição da imagem em inglês, estilo documentário"}]}. ' +
    'A narração deve explicar o assunto de forma simples e correta, em ordem lógica do começo ao fim.';
  var url = 'https://text.pollinations.ai/' + encodeURIComponent(prompt);
  var ctrl = new AbortController();
  var timer = setTimeout(function () { ctrl.abort(); }, 60000);
  try {
    var resp = await fetch(url, { signal: ctrl.signal });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    var texto = await resp.text();
    return normalizarRoteiro(extrairJSON(texto), tema);
  } finally { clearTimeout(timer); }
}

/* Roteiro básico local — usado quando a IA de texto está fora do ar ou sem limite grátis.
   O app avisa o usuário que o roteiro é básico. */
function gerarRoteiroLocal(tema) {
  var topico = limparTema(tema) || tema;
  var capTopico = topico.charAt(0).toUpperCase() + topico.slice(1);
  return {
    titulo: capTopico,
    basico: true,
    cenas: [
      { narracao: 'Você já parou para pensar em ' + topico + '? Neste vídeo, vamos descobrir como isso funciona, passo a passo.', legenda: 'Vamos descobrir: ' + capTopico, imagem: 'curious person looking at an industrial documentary scene, cinematic light' },
      { narracao: 'Tudo começa com a matéria-prima. É dela que sai tudo o que vamos ver neste vídeo.', legenda: 'Tudo começa na matéria-prima', imagem: 'raw material extraction, oil pumpjack and industrial landscape, documentary photography' },
      { narracao: 'Depois, o material passa por um processo de transformação em grandes instalações industriais, com máquinas e profissionais especializados.', legenda: 'A transformação na indústria', imagem: 'inside an industrial refinery plant, pipes and steel structures, documentary photography' },
      { narracao: 'No final do processo, o produto fica pronto e é distribuído para chegar até a gente, no nosso dia a dia.', legenda: 'Do processo até você', imagem: 'trucks and distribution logistics at sunset, documentary photography' },
      { narracao: 'E é assim que ' + topico + ' acontece. Gostou? Compartilhe este vídeo com alguém que também vai curtir saber disso.', legenda: 'Agora você já sabe!', imagem: 'happy person smiling at camera, bright daylight, documentary style' }
    ]
  };
}

/* ---------- Imagens ---------- */
async function gerarImagem(descricao, tentativa) {
  tentativa = tentativa || 1;
  var url = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(descricao) +
    '?width=1080&height=1920&nologo=true&seed=' + Math.floor(Math.random() * 100000);
  var ctrl = new AbortController();
  var timer = setTimeout(function () { ctrl.abort(); }, 90000);
  try {
    var resp = await fetch(url, { signal: ctrl.signal });
    if (resp.status === 503 && tentativa < 4) {
      // Limite momentâneo do serviço grátis — espera e tenta de novo.
      clearTimeout(timer);
      await esperar(11000);
      return gerarImagem(descricao, tentativa + 1);
    }
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    var blob = await resp.blob();
    if (!blob.type || blob.type.indexOf('image') !== 0) throw new Error('resposta não é imagem');
    return URL.createObjectURL(blob);
  } finally { clearTimeout(timer); }
}

function carregarImagem(url) {
  return new Promise(function (res, rej) {
    var img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = function () { res(img); };
    img.onerror = function () { rej(new Error('imagem')); };
    img.src = url;
  });
}

/* ---------- Narração (TTS do Google, grátis) ---------- */
function dividirTexto(texto) {
  var partes = [];
  var frases = texto.match(/[^.!?]+[.!?]+["']?\s*/g) || [texto];
  var atual = '';
  frases.forEach(function (f) {
    f = f.trim();
    if (!f) return;
    if ((atual + ' ' + f).trim().length > TEMPO_MAX_TTS && atual) { partes.push(atual.trim()); atual = f; }
    else { atual = (atual + ' ' + f).trim(); }
  });
  if (atual) partes.push(atual.trim());
  // Corta qualquer parte que ainda passe do limite.
  var final = [];
  partes.forEach(function (p) {
    while (p.length > TEMPO_MAX_TTS) { final.push(p.slice(0, TEMPO_MAX_TTS)); p = p.slice(TEMPO_MAX_TTS); }
    if (p) final.push(p);
  });
  return final;
}

async function buscarTTS(texto) {
  var url = 'https://translate.google.com/translate_tts?ie=UTF-8&q=' + encodeURIComponent(texto) + '&tl=pt-BR&client=tw-ob';
  var resp = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36' } });
  if (!resp.ok) throw new Error('TTS HTTP ' + resp.status);
  var buf = await resp.arrayBuffer();
  if (!buf || buf.byteLength < 1000) throw new Error('TTS vazio');
  return buf;
}

async function buscarNarracaoCena(narracao) {
  var buffers = [];
  var partes = dividirTexto(narracao);
  for (var i = 0; i < partes.length; i++) {
    try {
      buffers.push(await buscarTTS(partes[i]));
      await esperar(300);
    } catch (e) { /* parte sem áudio — segue sem travar */ }
  }
  return buffers;
}

/* ---------- Montagem do vídeo ---------- */
function estimarDuracao(narracao, temAudio, durAudio) {
  if (temAudio && durAudio) return Math.min(Math.max(durAudio + 0.6, 4), 14);
  var s = Math.round(narracao.length / 14);
  return Math.min(Math.max(s, 5), 10);
}

function desenharCena(ctx, W, H, img, progressoCena, cena, titulo, indice, total, tempoGlobal, tempoTotal) {
  // Fundo
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  if (img) {
    // Ken Burns: zoom lento de 1.00 até 1.12
    var zoom = 1 + 0.12 * progressoCena;
    var iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    var escala = Math.max(W / iw, H / ih) * zoom;
    var dw = iw * escala, dh = ih * escala;
    ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
  }
  // Escurece em cima e embaixo para o texto ficar legível
  var gradTopo = ctx.createLinearGradient(0, 0, 0, 320);
  gradTopo.addColorStop(0, 'rgba(0,0,0,0.75)'); gradTopo.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradTopo; ctx.fillRect(0, 0, W, 320);
  var gradBase = ctx.createLinearGradient(0, H - 620, 0, H);
  gradBase.addColorStop(0, 'rgba(0,0,0,0)'); gradBase.addColorStop(1, 'rgba(0,0,0,0.85)');
  ctx.fillStyle = gradBase; ctx.fillRect(0, H - 620, W, 620);

  // Título na primeira cena
  if (indice === 0) {
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 84px system-ui, sans-serif';
    ctx.textAlign = 'center';
    desenharTextoQuebrado(ctx, titulo, W / 2, 150, W - 120, 96);
  }
  // Legenda grande
  ctx.textAlign = 'center';
  ctx.font = 'bold 62px system-ui, sans-serif';
  desenharTextoQuebrado(ctx, cena.legenda, W / 2, H - 430, W - 110, 76);
  // Indicador de cena
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = '40px system-ui, sans-serif';
  ctx.fillText((indice + 1) + ' / ' + total, W - 110, H - 120);
  // Barra de progresso geral
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(60, H - 70, W - 120, 10);
  ctx.fillStyle = '#6c4cf1';
  ctx.fillRect(60, H - 70, (W - 120) * (tempoGlobal / tempoTotal), 10);
}

function desenharTextoQuebrado(ctx, texto, x, y, larguraMax, alturaLinha) {
  var palavras = String(texto).split(/\s+/);
  var linhas = [], linha = '';
  palavras.forEach(function (p) {
    var teste = linha ? linha + ' ' + p : p;
    if (ctx.measureText(teste).width > larguraMax && linha) { linhas.push(linha); linha = p; }
    else { linha = teste; }
  });
  if (linha) linhas.push(linha);
  linhas.forEach(function (l, i) {
    var yy = y + i * alturaLinha;
    ctx.strokeStyle = 'rgba(0,0,0,0.9)';
    ctx.lineWidth = 10;
    ctx.strokeText(l, x, yy);
    ctx.fillStyle = '#fff';
    ctx.fillText(l, x, yy);
  });
}

function criarMiniatura(canvas) {
  var mini = document.createElement('canvas');
  mini.width = 180; mini.height = 320;
  var mctx = mini.getContext('2d');
  mctx.drawImage(canvas, 0, 0, 180, 320);
  return mini.toDataURL('image/jpeg', 0.7);
}

async function montarVideo(roteiro, imagens, audiosPorCena, onProgresso) {
  var W = 1080, H = 1920;
  var canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  var ctx = canvas.getContext('2d');

  var duracoes = roteiro.cenas.map(function (c, i) {
    return estimarDuracao(c.narracao, !!(audiosPorCena[i] && audiosPorCena[i].length), audiosPorCena[i] ? audiosPorCena[i].duracao : 0);
  });
  var tempoTotal = duracoes.reduce(function (a, b) { return a + b; }, 0);
  var inicios = [];
  duracoes.reduce(function (acc, d, i) { inicios[i] = acc; return acc + d; }, 0);

  // Áudio: mistura as narrações no stream do canvas
  var audioCtx = null, destino = null, comAudio = false;
  try {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      audioCtx = new AC();
      if (audioCtx.state === 'suspended') await audioCtx.resume();
      destino = audioCtx.createMediaStreamDestination();
      for (var i = 0; i < roteiro.cenas.length; i++) {
        var lista = audiosPorCena[i];
        if (!lista || !lista.buffers || !lista.buffers.length) continue;
        var t = inicios[i];
        for (var j = 0; j < lista.buffers.length; j++) {
          try {
            var ab = await audioCtx.decodeAudioData(lista.buffers[j].slice(0));
            var src = audioCtx.createBufferSource();
            src.buffer = ab;
            src.connect(destino);
            src.start(audioCtx.currentTime + t + 0.15);
            t += ab.duration + 0.25;
          } catch (e) {}
        }
      }
      comAudio = true;
    }
  } catch (e) { comAudio = false; }

  var streamCanvas = canvas.captureStream(30);
  var trilhas = streamCanvas.getVideoTracks().slice();
  if (destino) trilhas = trilhas.concat(destino.stream.getAudioTracks());
  var streamFinal = new MediaStream(trilhas);

  var mime = '';
  ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].forEach(function (m) {
    if (!mime && window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) mime = m;
  });
  var gravador = new MediaRecorder(streamFinal, mime ? { mimeType: mime, videoBitsPerSecond: 5000000 } : undefined);
  var partes = [];
  gravador.ondataavailable = function (ev) { if (ev.data && ev.data.size) partes.push(ev.data); };
  var pronto = new Promise(function (res) { gravador.onstop = res; });

  var inicio = performance.now();
  var miniatura = null;
  gravador.start(500);

  await new Promise(function (resolver) {
    function quadro() {
      var decorrido = (performance.now() - inicio) / 1000;
      if (decorrido >= tempoTotal) { resolver(); return; }
      var idx = 0;
      for (var i = 0; i < duracoes.length; i++) {
        if (decorrido >= inicios[i]) idx = i;
      }
      var progCena = Math.min(1, (decorrido - inicios[idx]) / duracoes[idx]);
      desenharCena(ctx, W, H, imagens[idx] || null, progCena, roteiro.cenas[idx], roteiro.titulo, idx, roteiro.cenas.length, decorrido, tempoTotal);
      if (!miniatura && decorrido > 1) miniatura = criarMiniatura(canvas);
      if (onProgresso) onProgresso(Math.round((decorrido / tempoTotal) * 100));
      requestAnimationFrame(quadro);
    }
    requestAnimationFrame(quadro);
  });

  gravador.stop();
  await pronto;
  if (audioCtx) { try { await audioCtx.close(); } catch (e) {} }
  var blob = new Blob(partes, { type: 'video/webm' });
  return { blob: blob, miniatura: miniatura, comAudio: comAudio, duracao: Math.round(tempoTotal) };
}

/* ---------- Fluxo principal ---------- */
async function criarVideo() {
  var tema = $('prompt').value.trim();
  limparErro();
  $('previa').classList.add('oculto');
  if (!tema) { mostrarErro('Digite ou fale o tema do vídeo primeiro. Ex.: "Vídeo sobre como é feita a gasolina".'); return; }
  if (!navigator.onLine) { mostrarErro('Você está sem internet. Conecte-se e tente de novo.'); return; }

  var btn = $('btn-criar');
  btn.disabled = true;
  btn.textContent = '⏳ Criando seu vídeo...';
  var avisoBasico = '';

  try {
    // 1. Roteiro
    setProgresso('Gerando o roteiro...', 8);
    var roteiro = null;
    try { roteiro = await gerarRoteiroIA(tema); } catch (e) { roteiro = null; }
    if (!roteiro) {
      roteiro = gerarRoteiroLocal(tema);
      avisoBasico = 'O serviço de roteiro estava fora do ar ou sem limite grátis, então montei um roteiro básico. O vídeo vai sair mesmo assim — e você pode ouvir a narração na prévia.';
    }
    roteiroAtual = roteiro;

    // 2. Imagens
    var imagens = [];
    for (var i = 0; i < roteiro.cenas.length; i++) {
      setProgresso('Gerando as imagens... cena ' + (i + 1) + ' de ' + roteiro.cenas.length, 15 + Math.round((i / roteiro.cenas.length) * 35));
      try {
        var url = await gerarImagem(roteiro.cenas[i].imagem);
        imagens.push(await carregarImagem(url));
      } catch (e) {
        imagens.push(null); // cena fica com fundo preto e legenda
      }
    }

    // 3. Narração
    setProgresso('Gerando a narração...', 55);
    var audiosPorCena = [];
    for (var j = 0; j < roteiro.cenas.length; j++) {
      try {
        var bufs = await buscarNarracaoCena(roteiro.cenas[j].narracao);
        audiosPorCena.push({ buffers: bufs, duracao: 0 });
      } catch (e) { audiosPorCena.push({ buffers: [], duracao: 0 }); }
    }
    // Estima a duração do áudio (24 kHz, 64 kbps, mono ≈ 8000 bytes por segundo)
    audiosPorCena.forEach(function (a) {
      var bytes = a.buffers.reduce(function (s, b) { return s + b.byteLength; }, 0);
      a.duracao = bytes / 8000;
    });
    var temAudio = audiosPorCena.some(function (a) { return a.buffers.length > 0; });

    // 4. Montagem
    setProgresso('Montando o vídeo...', 65);
    var resultado = await montarVideo(roteiro, imagens, audiosPorCena, function (pct) {
      setProgresso('Montando o vídeo... ' + pct + '%', 65 + Math.round(pct * 0.33));
    });

    // 5. Salvar arquivo
    setProgresso('Salvando o vídeo...', 99);
    var nomeBase = 'criavideo-' + Date.now();
    var urlVideo = URL.createObjectURL(resultado.blob);
    var caminho = null, nomeArquivo = nomeBase + '.webm';
    if (temCapacitor()) {
      try {
        var b64 = await blobParaBase64(resultado.blob);
        var salvo = await cap().Filesystem.writeFile({ path: nomeArquivo, data: b64, directory: 'DATA' });
        caminho = salvo.uri;
      } catch (e) {
        caminho = null;
        avisoBasico += (avisoBasico ? ' ' : '') + 'Não consegui salvar o arquivo do vídeo no aparelho, então ele só existe nesta tela até você fechar o app.';
      }
    }

    videoAtual = {
      titulo: roteiro.titulo,
      data: Date.now(),
      blob: resultado.blob,
      url: urlVideo,
      caminho: caminho,
      nomeArquivo: caminho ? nomeArquivo : null,
      miniatura: resultado.miniatura || '',
      comAudio: resultado.comAudio && temAudio
    };

    esconderProgresso();
    $('previa-titulo').textContent = roteiro.titulo;
    $('previa-video').src = urlVideo;
    $('previa-info').textContent =
      roteiro.cenas.length + ' cenas • ' + resultado.duracao + ' segundos • formato WebM vertical 9:16 • ' +
      (videoAtual.comAudio ? 'com narração embutida.' : 'sem narração embutida — toque em "Ouvir narração" para ouvir as falas.') +
      (avisoBasico ? ' ' + avisoBasico : '');
    $('previa').classList.remove('oculto');
    $('previa').scrollIntoView({ behavior: 'smooth' });
  } catch (e) {
    esconderProgresso();
    mostrarErro('Não foi possível criar o vídeo: ' + (e && e.message ? e.message : 'erro desconhecido') +
      '. Confira a internet e tente de novo. Se continuar, tente um tema mais curto.');
  } finally {
    btn.disabled = false;
    btn.textContent = '🎬 Criar vídeo';
  }
}
