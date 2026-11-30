// Login, logout e usuário da sessão (SPEC-auth.md).
const { pool, comTransacao } = require('../config/database');
const { Validador } = require('../utils/validacao');
const { conferirSenha, gerarHash } = require('../utils/senha');
const { registrarAuditoria } = require('../utils/auditoria');
const { ErroNaoAutenticado, ErroSemPermissao, ErroLimite } = require('../utils/erros');
const repo = require('../repositories/usuarios');

const MENSAGEM_LOGIN_INVALIDO = 'E-mail ou senha inválidos';
const MAX_FALHAS = 5;
const JANELA_MS = 15 * 60 * 1000;
const MAX_CHAVES_LOGIN = 10000;
const TAMANHO_MAX_SENHA = 200;

/**
 * Limite de tentativas de login por e-mail (SPEC-auth regra 4): 5 falhas em 15 minutos bloqueiam por 15 minutos.
 * Fica em memória com expurgo de expirados e teto de chaves (`maxChaves`) contra exaustão de RAM.
 */
class LimitadorDeLogin {
  constructor({ maxFalhas = MAX_FALHAS, janelaMs = JANELA_MS, maxChaves = MAX_CHAVES_LOGIN, agora = () => Date.now() } = {}) {
    this.maxFalhas = maxFalhas;
    this.janelaMs = janelaMs;
    this.maxChaves = maxChaves;
    this.agora = agora;
    this.registros = new Map();
    this.ultimaVarredura = 0;
  }

  expurgarExpirados(instante) {
    if (this.registros.size < this.maxChaves && instante - this.ultimaVarredura < this.janelaMs) {
      return;
    }
    this.ultimaVarredura = instante;
    for (const [chave, reg] of this.registros.entries()) {
      const bloqueioAtivo = reg.bloqueadoAte && reg.bloqueadoAte > instante;
      const dentroDaJanela = instante - reg.inicio <= this.janelaMs;
      if (!bloqueioAtivo && !dentroDaJanela) this.registros.delete(chave);
    }
    while (this.registros.size >= this.maxChaves) {
      const maisAntiga = this.registros.keys().next().value;
      if (maisAntiga === undefined) break;
      this.registros.delete(maisAntiga);
    }
  }

  bloqueado(email) {
    const instante = this.agora();
    const registro = this.registros.get(email);
    if (!registro) return false;
    if (registro.bloqueadoAte && registro.bloqueadoAte > instante) return true;
    if (instante - registro.inicio > this.janelaMs) {
      this.registros.delete(email);
    }
    return false;
  }

  registrarFalha(email) {
    const instante = this.agora();
    this.expurgarExpirados(instante);
    let registro = this.registros.get(email);
    if (!registro || instante - registro.inicio > this.janelaMs) {
      registro = { inicio: instante, falhas: 0, bloqueadoAte: null };
    }
    registro.falhas += 1;
    if (registro.falhas >= this.maxFalhas) registro.bloqueadoAte = instante + this.janelaMs;
    this.registros.delete(email);
    this.registros.set(email, registro);
  }

  limpar(email) {
    if (email === undefined) this.registros.clear();
    else this.registros.delete(email);
  }
}

const limitador = new LimitadorDeLogin();

// Hash de uma senha aleatória, conferido quando o e-mail não existe: o tempo de resposta
// fica parecido com o de um e-mail existente e não revela quais e-mails estão cadastrados.
let hashFalso = null;
async function obterHashFalso() {
  if (!hashFalso) hashFalso = await gerarHash(`falso-${Math.random()}`);
  return hashFalso;
}

function lerCredenciais(entrada) {
  const v = new Validador(entrada);
  const email = v.texto('email', { obrigatorio: true, max: 150 });
  const senha = entrada && typeof entrada.senha === 'string' && entrada.senha !== '' ? entrada.senha : null;
  if (!senha) v.erro('senha', 'obrigatório');
  else if (senha.length > TAMANHO_MAX_SENHA) v.erro('senha', `deve ter no máximo ${TAMANHO_MAX_SENHA} caracteres`);
  v.verificar();
  return { email: email.toLowerCase(), senha };
}

/**
 * Confere e-mail e senha. Devolve o usuário (sem senha_hash) ou lança:
 * 401 credenciais inválidas · 403 CONTA_PENDENTE/CONTA_INATIVA (só depois da senha certa) · 429 bloqueado.
 */
async function autenticarCredenciais(entrada) {
  const { email, senha } = lerCredenciais(entrada);

  if (limitador.bloqueado(email)) {
    throw new ErroLimite('Muitas tentativas de login. Tente novamente em 15 minutos');
  }

  const usuario = await repo.buscarParaLogin(pool, email);
  const senhaConfere = await conferirSenha(senha, usuario ? usuario.senha_hash : await obterHashFalso());

  if (!usuario || !senhaConfere) {
    limitador.registrarFalha(email);
    await registrarAuditoria(pool, { acao: 'login_falhou', entidade: 'usuario', detalhes: { email } });
    throw new ErroNaoAutenticado(MENSAGEM_LOGIN_INVALIDO);
  }

  limitador.limpar(email);
  if (usuario.status === 'pendente') {
    throw new ErroSemPermissao('Cadastro aguardando aprovação', 'CONTA_PENDENTE');
  }
  if (usuario.status !== 'ativo') {
    throw new ErroSemPermissao('Conta inativa. Procure um administrador', 'CONTA_INATIVA');
  }

  await comTransacao(async (client) => {
    await repo.registrarAcesso(client, usuario.id);
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'login', entidade: 'usuario', entidadeId: usuario.id });
  });
  return { id: usuario.id, nome: usuario.nome, email: usuario.email, perfil: usuario.perfil };
}

async function registrarSaida(usuario) {
  await registrarAuditoria(pool, { usuarioId: usuario.id, acao: 'logout', entidade: 'usuario', entidadeId: usuario.id });
}

/** Usuário ativo da sessão, ou null se não existe mais ou não está ativo. */
async function usuarioDaSessao(id) {
  const usuario = await repo.buscarParaSessao(pool, id);
  if (!usuario || usuario.status !== 'ativo') return null;
  return { id: usuario.id, nome: usuario.nome, email: usuario.email, perfil: usuario.perfil };
}

module.exports = { autenticarCredenciais, registrarSaida, usuarioDaSessao, limitador, LimitadorDeLogin, MENSAGEM_LOGIN_INVALIDO };
