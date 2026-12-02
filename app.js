// ---------------------------------------------------------------
// CONTROLE DE VERSÃO E DISPONIBILIDADE DO SITE
// Mantido pelo workflow .github/workflows/auto-version.yml
// ---------------------------------------------------------------
const APP_VERSION = '1.0.13';

// Cliente MQTT (criado só depois do login)
let client = null;

(function blindagemContraLoop() {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has('v')) {
      url.searchParams.delete('v');
      window.history.replaceState({}, '', url.toString());
    }
    const ultimoReload = Number(sessionStorage.getItem('casa_barbie_reload_ts') || '0');
    if (ultimoReload && Date.now() - ultimoReload < 10000) {
      window.__BLOQUEAR_RELOAD__ = true;
    }
  } catch (e) {}
})();

let atualizandoPagina = false;

function bloquearSistema(mensagem) {
  try {
    if (client && client.connected) {
      client.end(true);
    }
  } catch (e) {}
  document.body.innerHTML =
    '<div style="display:flex;align-items:center;justify-content:center;height:100vh;font-family:sans-serif;text-align:center;padding:20px;">' +
    '<h2>' + mensagem + '</h2></div>';
}

async function checarDeployNovo() {
  try {
    const resp = await fetch('./version.json?t=' + Date.now(), { cache: 'no-store' });
    if (!resp.ok) {
      bloquearSistema('Sistema indisponível no momento.');
      return;
    }
    const dados = await resp.json();
    const novaVersao = dados.version ? String(dados.version).trim() : '';

    if (novaVersao && novaVersao !== String(APP_VERSION).trim()) {
      if (window.__BLOQUEAR_RELOAD__ || atualizandoPagina) return;
      if (sessionStorage.getItem('versao_recarregada') === novaVersao) return;

      atualizandoPagina = true;
      sessionStorage.setItem('versao_recarregada', novaVersao);
      sessionStorage.setItem('casa_barbie_reload_ts', String(Date.now()));
      window.location.reload();
    }
  } catch (e) {
    bloquearSistema('Sem conexão com o sistema.');
  }
}

checarDeployNovo();
setInterval(checarDeployNovo, 30000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    checarDeployNovo();
  }
});

// ---------------------------------------------------------------
// CONFIGURAÇÃO (igual ao ESP32)
// ---------------------------------------------------------------
// TROQUE pelo endereço do seu cluster HiveMQ (porta 8884 = WebSocket com TLS)
const BROKER_URL = 'wss://SEU-CLUSTER.s1.eu.hivemq.cloud:8884/mqtt';
const BASE = 'casaEu/casa/rele';
const TOPICO_DISPONIBILIDADE = BASE + '/disponibilidade';
const TOPICO_STATUS_PC = BASE + '/pc/status';

// Hash SHA-256 da senha do botão do computador (a senha em si não fica no código).
// Senha atual: casa1234  -> TROQUE! Para gerar o hash de outra senha,
// abra esta página, aperte F12, vá em "Console" e digite:
//   gerarHash('suaNovaSenha')
// Depois cole o resultado abaixo.
const SENHA_HASH = 'c5e7f5250df1bd70fff81d0b674b1dd02629391ab389b130c726eb4dc4383dc1';
const DESBLOQUEIO_MS = 2 * 60 * 1000; // lembra a senha por 2 minutos
const MAX_TENTATIVAS = 5;             // depois disso, trava por 30 s
const BLOQUEIO_MS = 30 * 1000;

// Para adicionar um relé novo, inclua uma linha aqui.
// protegido: true = pede senha antes de acionar
// pulso: true     = botão power (aperta e solta sozinho)
const RELES = [
  { id: 'in1', nome: 'Refletor externo' },
  { id: 'in2', nome: 'Luz da sala' },
  { id: 'in3', nome: 'Lâmpada do quarto' },
  { id: 'in4', nome: 'Computador', protegido: true, pulso: true },
].map((r) => ({
  ...r,
  cmdTopic: BASE + '/' + r.id,
  statusTopic: BASE + '/' + r.id + '/status',
}));

// Símbolo padrão (silhueta com rabo de cavalo), usado quando não existe logo.png
function simboloPadrao() {
  const d = document.createElement('div');
  d.innerHTML =
    '<svg viewBox="0 0 130 100" role="img" aria-label="Silhueta com rabo de cavalo" fill="#ff4d9a">' +
    '<path d="M74 24C96 2 128 14 121 42C117 58 98 62 88 55C104 49 111 37 101 30C93 25 84 31 82 38Z"/>' +
    '<path d="M28 54C26 32 42 17 62 18C82 20 92 38 86 56C83 66 74 72 66 75C64 79 64 83 68 87C60 92 46 95 34 94C40 86 41 80 38 74C36 70 32 68 30 63C29 61 29 57 28 54Z"/>' +
    '</svg>';
  return d.firstChild;
}

(function () {
  const logo = document.getElementById('logo');
  if (!logo) return;
  const trocar = () => logo.replaceWith(simboloPadrao());
  if (logo.complete && logo.naturalWidth === 0) trocar();
  else logo.addEventListener('error', trocar);
})();

// ---------------------------------------------------------------
// INTERFACE
// ---------------------------------------------------------------
const lampServidor = document.getElementById('lampServidor');
const txtServidor = document.getElementById('txtServidor');
const lampEsp = document.getElementById('lampEsp');
const txtEsp = document.getElementById('txtEsp');
const fileira = document.getElementById('fileira');
const blocoPc = document.getElementById('blocoPc');
const listaPulso = document.getElementById('listaPulso');

const ICONE_POWER =
  '<svg viewBox="0 0 24 24"><path d="M12 3v9"/><path d="M6.4 6.6a8 8 0 1 0 11.2 0"/></svg>';
const ICONE_CADEADO =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' +
  '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';

function criarRotulo(r) {
  const el = document.createElement('span');
  el.className = 'rotulo';
  el.textContent = r.nome;
  if (r.protegido) {
    el.insertAdjacentHTML('beforeend', ICONE_CADEADO);
    el.querySelector('svg').setAttribute('aria-label', 'protegido por senha');
  }
  return el;
}

RELES.forEach((r) => {
  if (r.pulso) {
    // Botão redondo (power)
    blocoPc.hidden = false;
    const linha = document.createElement('div');
    linha.className = 'pc';

    const aro = document.createElement('div');
    aro.className = 'aro';
    aro.id = 'aro-' + r.id;
    aro.innerHTML = '<button class="botao" id="power-' + r.id + '" aria-label="Apertar o botão power" disabled>' + ICONE_POWER + '</button>';

    const texto = document.createElement('div');
    texto.className = 'pc-texto';
    texto.appendChild(criarRotulo(r));
    const sub = document.createElement('div');
    sub.className = 'pc-sub';
    sub.innerHTML = '<span class="lampada" id="lampPc"></span><span id="txtPc">Estado desconhecido</span>';
    texto.appendChild(sub);

    linha.appendChild(aro);
    linha.appendChild(texto);
    listaPulso.appendChild(linha);

    aro.querySelector('.botao').addEventListener('click', () => pedirAcao(r, '1'));
  } else {
    // Interruptor de tecla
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
      const ligado = sw.getAttribute('aria-checked') === 'true';
      pedirAcao(r, ligado ? '0' : '1');
    });

    mod.appendChild(sw);
    mod.appendChild(criarRotulo(r));
    fileira.appendChild(mod);
  }
});

function habilitarBotoes(habilitar) {
  document.querySelectorAll('.moldura, .botao').forEach((b) => {
    b.disabled = !habilitar;
  });
}

function atualizarDisponibilidadeEsp(estado) {
  if (estado === 'online') {
    lampEsp.className = 'lampada ok';
    txtEsp.textContent = 'ESP32 online';
  } else {
    lampEsp.className = 'lampada err';
    txtEsp.textContent = 'ESP32 offline';
  }
}

function atualizarPulso(r, apertado) {
  document.getElementById('power-' + r.id).classList.toggle('apertado', apertado);
  document.getElementById('aro-' + r.id).classList.toggle('ativo', apertado);
}

function atualizarInterruptor(r, ligado) {
  document.getElementById('sw-' + r.id).setAttribute('aria-checked', ligado ? 'true' : 'false');
}

function atualizarEstadoPc(ligado) {
  document.getElementById('lampPc').className = 'lampada ' + (ligado ? 'ok' : '');
  document.getElementById('txtPc').textContent = ligado ? 'Ligado' : 'Desligado';
}

// ---------------------------------------------------------------
// MQTT (só conecta depois do login, com usuário e senha digitados)
// ---------------------------------------------------------------
function conectarMqtt(usuario, senha) {
  return new Promise((resolve, reject) => {
    let primeira = true;
    let limite = null;

    const c = mqtt.connect(BROKER_URL, {
      clientId: 'web-' + Math.random().toString(16).slice(2, 10),
      username: usuario,
      password: senha,
      clean: true,
      connectTimeout: 5000,
      reconnectPeriod: 3000
    });
    client = c;

    const falhar = (err) => {
      if (!primeira) return;
      primeira = false;
      clearTimeout(limite);
      c.end(true);
      if (client === c) client = null;
      reject(err);
    };
    limite = setTimeout(() => falhar(new Error('timeout')), 10000);

    c.on('connect', () => {
      lampServidor.className = 'lampada ok';
      txtServidor.textContent = 'Conectado';
      habilitarBotoes(true);

      c.subscribe(TOPICO_DISPONIBILIDADE);
      c.subscribe(TOPICO_STATUS_PC);
      RELES.forEach((r) => c.subscribe(r.statusTopic));

      if (primeira) {
        primeira = false;
        clearTimeout(limite);
        resolve();
      }
    });

    c.on('message', (topic, message) => {
      const valor = message.toString().trim();

      if (topic === TOPICO_DISPONIBILIDADE) {
        atualizarDisponibilidadeEsp(valor);
        return;
      }
      if (topic === TOPICO_STATUS_PC) {
        atualizarEstadoPc(valor === '1');
        return;
      }

      const rele = RELES.find((r) => r.statusTopic === topic);
      if (rele) {
        if (rele.pulso) atualizarPulso(rele, valor === '1');
        else atualizarInterruptor(rele, valor === '1');
      }
    });

    c.on('error', (err) => {
      // códigos 4 e 5 = usuário/senha recusados pelo broker
      if (primeira && err && (err.code === 4 || err.code === 5)) {
        falhar(err);
        return;
      }
      lampServidor.className = 'lampada err';
      txtServidor.textContent = 'Erro de conexão';
      habilitarBotoes(false);
    });

    c.on('close', () => {
      if (!primeira || client === c) {
        lampServidor.className = 'lampada err';
        txtServidor.textContent = 'Reconectando...';
        habilitarBotoes(false);
      }
    });
  });
}

function acionarRele(topico, comando) {
  if (client && client.connected) {
    client.publish(topico, comando);
  }
}

// ---------------------------------------------------------------
// SENHA PARA RELÉS PROTEGIDOS E FUNÇÃO SHA-256
// ---------------------------------------------------------------
async function sha256(texto) {
  if (!window.crypto || !window.crypto.subtle) {
    throw new Error('Abra a página por HTTPS para usar a senha.');
  }
  const dados = new TextEncoder().encode(texto);
  const hash = await crypto.subtle.digest('SHA-256', dados);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// Ajuda para trocar a senha (use no console do navegador)
window.gerarHash = async function (senha) {
  const h = await sha256(senha);
  console.log(h);
  return h;
};

const overlay = document.getElementById('overlaySenha');
const campoSenha = document.getElementById('campoSenha');
const erroSenha = document.getElementById('erroSenha');
const textoSenha = document.getElementById('textoSenha');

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
  textoSenha.textContent =
    (rele.pulso ? 'Apertar o botão power: ' : comando === '1' ? 'Ligar ' : 'Desligar ') + rele.nome;
  erroSenha.textContent = '';
  overlay.classList.add('aberto');
  campoSenha.focus();
}

async function confirmarSenha() {
  if (!acaoPendente) return;

  const agora = Date.now();
  if (agora < bloqueadoAte) {
    const seg = Math.ceil((bloqueadoAte - agora) / 1000);
    erroSenha.textContent = 'Muitas tentativas. Aguarde ' + seg + 's.';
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
  } else {
    tentativas++;
    campoSenha.value = '';
    if (tentativas >= MAX_TENTATIVAS) {
      bloqueadoAte = Date.now() + BLOQUEIO_MS;
      tentativas = 0;
      erroSenha.textContent = 'Muitas tentativas. Aguarde 30s.';
    } else {
      erroSenha.textContent = 'Senha incorreta.';
    }
  }
}

document.getElementById('btnConfirmar').addEventListener('click', confirmarSenha);
document.getElementById('btnCancelar').addEventListener('click', fecharModal);
overlay.addEventListener('click', (e) => { if (e.target === overlay) fecharModal(); });
campoSenha.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') confirmarSenha();
  if (e.key === 'Escape') fecharModal();
});

// ---------------------------------------------------------------
// LOGIN DA TELA DO SITE / APP (usuário e senha do HiveMQ)
// ---------------------------------------------------------------
(function iniciarTelaLogin() {
  const telaLogin = document.getElementById('telaLogin');
  const inputUser = document.getElementById('loginUsuario');
  const inputPass = document.getElementById('loginSenha');
  const btnEntrar = document.getElementById('btnEntrar');
  const erroLogin = document.getElementById('erroLogin');

  if (!telaLogin || !inputUser || !inputPass || !btnEntrar) return;

  let entrando = false;

  async function entrar() {
    if (entrando) return;
    const user = inputUser.value.trim();
    const pass = inputPass.value;

    if (!user || !pass) {
      erroLogin.textContent = 'Preencha usuário e senha.';
      return;
    }

    entrando = true;
    btnEntrar.disabled = true;
    erroLogin.textContent = 'Entrando...';

    try {
      await conectarMqtt(user, pass);
      telaLogin.classList.remove('aberto');
      telaLogin.style.display = 'none';
      erroLogin.textContent = '';
      inputPass.value = '';
    } catch (e) {
      inputPass.value = '';
      erroLogin.textContent = (e && (e.code === 4 || e.code === 5))
        ? 'Usuário ou senha inválidos.'
        : 'Não foi possível conectar. Tente de novo.';
    } finally {
      entrando = false;
      btnEntrar.disabled = false;
    }
  }

  btnEntrar.addEventListener('click', entrar);
  inputPass.addEventListener('keydown', (e) => { if (e.key === 'Enter') entrar(); });
  inputUser.addEventListener('keydown', (e) => { if (e.key === 'Enter') inputPass.focus(); });
})();

// ---------------------------------------------------------------
// Trava zoom por gesto e menu de contexto (comportamento de app)
// ---------------------------------------------------------------
['gesturestart', 'gesturechange', 'gestureend'].forEach((ev) =>
  document.addEventListener(ev, (e) => e.preventDefault())
);
document.addEventListener('touchmove', (e) => {
  if (e.touches.length > 1) e.preventDefault();
}, { passive: false });
document.addEventListener('contextmenu', (e) => e.preventDefault());