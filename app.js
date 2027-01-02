// Mantido pelo workflow .github/workflows/auto-version.yml
const APP_VERSION = '1.0.18';

// ----------------- COLE SEUS HASHES AQUI -----------------
const USUARIO_LOGIN = 'Morador';
const SENHA_LOGIN_HASH = '7efa7696581612af0858f70419fc9d168c8ca48f3b9127c387b02a432dabb539'; // senha para entrar no painel
const SENHA_HASH = '7efa7696581612af0858f70419fc9d168c8ca48f3b9127c387b02a432dabb539';       // senha do botão do computador
// ---------------------------------------------------------

(function blindagemContraLoop() {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('v') || url.searchParams.has('_r')) {
      url.searchParams.delete('v');
      url.searchParams.delete('_r');
      window.history.replaceState({}, '', url.toString());
    }
    const ultimoReload = Number(sessionStorage.getItem('casa_reload_ts') || '0');
    if (ultimoReload && Date.now() - ultimoReload < 10000) window.__BLOQUEAR_RELOAD__ = true;
  } catch (e) {}
})();

let atualizandoPagina = false;
let sistemaBloqueado = false;

function bloquearSistema(mensagem) {
  sistemaBloqueado = true;
  try {
    if (typeof client !== 'undefined' && client && client.connected) client.end(true);
  } catch (e) {}
  document.body.innerHTML =
    '<div style="display:flex;align-items:center;justify-content:center;height:100vh;font-family:sans-serif;text-align:center;padding:20px;color:#fff;">' +
    '<h2>' + mensagem + '</h2></div>';
}

async function checarDeployNovo() {
  try {
    const resp = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!resp.ok) {
      bloquearSistema('Sistema indisponível no momento.');
      return;
    }
    // a conexão voltou depois de um bloqueio: recarrega o painel
    if (sistemaBloqueado) {
      window.location.reload();
      return;
    }
    const dados = await resp.json();
    const novaVersao = dados.version ? String(dados.version).trim() : '';
    if (novaVersao && novaVersao !== String(APP_VERSION).trim()) {
      if (window.__BLOQUEAR_RELOAD__ || atualizandoPagina) return;
      if (sessionStorage.getItem('versao_recarregada') === novaVersao) return;
      atualizandoPagina = true;
      sessionStorage.setItem('versao_recarregada', novaVersao);
      sessionStorage.setItem('casa_reload_ts', String(Date.now()));
      const proxUrl = new URL(window.location.href);
      proxUrl.searchParams.set('v', novaVersao);
      proxUrl.searchParams.set('_r', String(Date.now()));
      window.location.replace(proxUrl.toString());
    }
  } catch (e) {
    bloquearSistema('Sem conexão com o sistema.');
  }
}

checarDeployNovo();
// enquanto estiver bloqueado, tenta de novo a cada 5 s
setInterval(() => { if (sistemaBloqueado) checarDeployNovo(); }, 5000);
setInterval(checarDeployNovo, 30000);
window.addEventListener('online', checarDeployNovo);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') checarDeployNovo();
});

// ----------------- CONFIGURAÇÃO (igual ao ESP32) -----------------
const BROKER_URL = 'wss://broker.emqx.io:8084/mqtt';
const BASE = 'casaEu/casa/rele';
const TOPICO_DISPONIBILIDADE = BASE + '/disponibilidade';
const TOPICO_STATUS_PC = BASE + '/pc/status';
const DESBLOQUEIO_MS = 2 * 60 * 1000;
const MAX_TENTATIVAS = 5;
const BLOQUEIO_MS = 30 * 1000;

const RELES = [
  { id: 'in1', nome: 'Refletor externo' },
  { id: 'in2', nome: 'Luz da sala' },
  { id: 'in3', nome: 'Lâmpada do quarto' },
  { id: 'in4', nome: 'Computador', protegido: true, pulso: true },
].map((r) => ({ ...r, cmdTopic: BASE + '/' + r.id, statusTopic: BASE + '/' + r.id + '/status' }));

// ----------------- INTERFACE -----------------
const $ = (id) => document.getElementById(id);
const lampServidor = $('lampServidor');
const txtServidor = $('txtServidor');

const ICONE_POWER = '<svg viewBox="0 0 24 24"><path d="M12 3v9"/><path d="M6.4 6.6a8 8 0 1 0 11.2 0"/></svg>';
const ICONE_CADEADO =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-label="protegido por senha">' +
  '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';

function criarRotulo(r) {
  const el = document.createElement('span');
  el.className = 'rotulo';
  el.textContent = r.nome;
  if (r.protegido) el.insertAdjacentHTML('beforeend', ICONE_CADEADO);
  return el;
}

RELES.forEach((r) => {
  if (r.pulso) {
    $('blocoPc').hidden = false;
    const linha = document.createElement('div');
    linha.className = 'pc';
    linha.innerHTML =
      '<div class="aro" id="aro-' + r.id + '"><button class="botao" id="power-' + r.id +
      '" aria-label="Apertar o botão power" disabled>' + ICONE_POWER + '</button></div>' +
      '<div class="pc-texto"><div class="pc-sub"><span class="lampada" id="lampPc"></span><span id="txtPc">Estado desconhecido</span></div></div>';
    linha.querySelector('.pc-texto').prepend(criarRotulo(r));
    linha.querySelector('.botao').addEventListener('click', () => pedirAcao(r, '1'));
    $('listaPulso').appendChild(linha);
  } else {
    const mod = document.createElement('div');
    mod.className = 'modulo';
    const sw = document.createElement('button');
    sw.className = 'moldura';
    sw.id = 'sw-' + r.id;
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', 'false');
    sw.setAttribute('aria-label', r.nome);
    sw.disabled = true;
    sw.innerHTML = '<span class="tecla"></span>';
    sw.addEventListener('click', () => {
      pedirAcao(r, sw.getAttribute('aria-checked') === 'true' ? '0' : '1');
    });
    mod.append(sw, criarRotulo(r));
    $('fileira').appendChild(mod);
  }
});

function habilitarBotoes(habilitar) {
  document.querySelectorAll('.moldura, .botao').forEach((b) => { b.disabled = !habilitar; });
}

// ----------------- MQTT -----------------
const client = mqtt.connect(BROKER_URL, {
  clientId: 'web-' + Math.random().toString(16).slice(2, 10),
  clean: true,
  connectTimeout: 5000,
  reconnectPeriod: 3000
});

function estadoServidor(classe, texto, habilitar) {
  if (sistemaBloqueado) return;
  lampServidor.className = 'lampada ' + classe;
  txtServidor.textContent = texto;
  habilitarBotoes(habilitar);
}

client.on('connect', () => {
  estadoServidor('ok', 'Conectado', true);
  client.subscribe([TOPICO_DISPONIBILIDADE, TOPICO_STATUS_PC, ...RELES.map((r) => r.statusTopic)]);
});
client.on('error', () => estadoServidor('err', 'Erro de conexão', false));
client.on('close', () => estadoServidor('err', 'Reconectando...', false));

client.on('message', (topic, message) => {
  if (sistemaBloqueado) return;
  const valor = message.toString().trim();
  if (topic === TOPICO_DISPONIBILIDADE) {
    const online = valor === 'online';
    $('lampEsp').className = 'lampada ' + (online ? 'ok' : 'err');
    $('txtEsp').textContent = online ? 'ESP32 online' : 'ESP32 offline';
    return;
  }
  if (topic === TOPICO_STATUS_PC) {
    $('lampPc').className = 'lampada ' + (valor === '1' ? 'ok' : '');
    $('txtPc').textContent = valor === '1' ? 'Ligado' : 'Desligado';
    return;
  }
  const r = RELES.find((x) => x.statusTopic === topic);
  if (!r) return;
  if (r.pulso) {
    $('power-' + r.id).classList.toggle('apertado', valor === '1');
    $('aro-' + r.id).classList.toggle('ativo', valor === '1');
  } else {
    $('sw-' + r.id).setAttribute('aria-checked', valor === '1' ? 'true' : 'false');
  }
});

function acionarRele(topico, comando) {
  if (client.connected) client.publish(topico, comando);
}

// ----------------- SENHAS -----------------
async function sha256(texto) {
  if (!window.crypto || !window.crypto.subtle) throw new Error('Abra a página por HTTPS para usar a senha.');
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

window.gerarHash = async function (senha) {
  const h = await sha256(senha);
  console.log(h);
  return h;
};

const overlay = $('overlaySenha');
const campoSenha = $('campoSenha');
const erroSenha = $('erroSenha');
let acaoPendente = null;
let desbloqueadoAte = 0;
let tentativas = 0;
let bloqueadoAte = 0;

function fecharModal() {
  overlay.classList.remove('aberto');
  campoSenha.value = '';
  erroSenha.textContent = '';
  acaoPendente = null;
}

function pedirAcao(rele, comando) {
  if (!rele.protegido || Date.now() < desbloqueadoAte) {
    acionarRele(rele.cmdTopic, comando);
    return;
  }
  acaoPendente = { rele, comando };
  $('textoSenha').textContent =
    (rele.pulso ? 'Apertar o botão power: ' : comando === '1' ? 'Ligar ' : 'Desligar ') + rele.nome;
  erroSenha.textContent = '';
  overlay.classList.add('aberto');
  campoSenha.focus();
}

async function confirmarSenha() {
  if (!acaoPendente) return;
  const agora = Date.now();
  if (agora < bloqueadoAte) {
    erroSenha.textContent = 'Muitas tentativas. Aguarde ' + Math.ceil((bloqueadoAte - agora) / 1000) + 's.';
    return;
  }
  let ok = false;
  try {
    ok = (await sha256(campoSenha.value)) === SENHA_HASH;
  } catch (e) {
    erroSenha.textContent = e.message;
    return;
  }
  if (ok) {
    tentativas = 0;
    desbloqueadoAte = Date.now() + DESBLOQUEIO_MS;
    const { rele, comando } = acaoPendente;
    fecharModal();
    acionarRele(rele.cmdTopic, comando);
    return;
  }
  tentativas++;
  campoSenha.value = '';
  erroSenha.textContent = 'Senha incorreta.';
  if (tentativas >= MAX_TENTATIVAS) {
    bloqueadoAte = Date.now() + BLOQUEIO_MS;
    tentativas = 0;
    erroSenha.textContent = 'Muitas tentativas. Aguarde 30s.';
  }
}

$('btnConfirmar').addEventListener('click', confirmarSenha);
$('btnCancelar').addEventListener('click', fecharModal);
overlay.addEventListener('click', (e) => { if (e.target === overlay) fecharModal(); });
campoSenha.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') confirmarSenha();
  if (e.key === 'Escape') fecharModal();
});

// ----------------- LOGIN -----------------
(function iniciarTelaLogin() {
  const telaLogin = $('telaLogin');
  const inputUser = $('loginUsuario');
  const inputPass = $('loginSenha');
  const btnEntrar = $('btnEntrar');
  const erroLogin = $('erroLogin');
  if (!telaLogin || !inputUser || !inputPass || !btnEntrar) return;

  function fecharLogin() {
    telaLogin.classList.remove('aberto');
    telaLogin.style.display = 'none';
  }
  if (sessionStorage.getItem('login_ok') === '1') {
    fecharLogin();
    return;
  }

  async function validarLogin() {
    const user = inputUser.value.trim().toLowerCase();
    const pass = inputPass.value;
    if (!user || !pass) {
      erroLogin.textContent = 'Preencha usuário e senha.';
      return;
    }
    try {
      const hash = await sha256(pass);
      inputPass.value = '';
      if (user === USUARIO_LOGIN.toLowerCase() && hash === SENHA_LOGIN_HASH) {
        sessionStorage.setItem('login_ok', '1');
        erroLogin.textContent = '';
        fecharLogin();
      } else {
        erroLogin.textContent = 'Usuário ou senha inválidos.';
      }
    } catch (e) {
      erroLogin.textContent = e.message;
    }
  }

  btnEntrar.addEventListener('click', validarLogin);
  inputPass.addEventListener('keydown', (e) => { if (e.key === 'Enter') validarLogin(); });
  inputUser.addEventListener('keydown', (e) => { if (e.key === 'Enter') inputPass.focus(); });
})();

// ----------------- TRAVA ZOOM E ARRASTO NO APP -----------------
(function travarTelaApenasNoApp() {
  const ehAppInstalado =
    window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  document.addEventListener('contextmenu', (e) => e.preventDefault());
  if (!ehAppInstalado) return;
  const parar = (e) => e.preventDefault();
  ['gesturestart', 'gesturechange', 'gestureend', 'touchmove'].forEach((ev) =>
    document.addEventListener(ev, parar, { passive: false })
  );
  document.addEventListener('touchstart', (e) => {
    if (e.touches && e.touches.length > 1) e.preventDefault();
  }, { passive: false });
})();