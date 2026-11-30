// Regras do módulo usuários (SPEC-usuarios.md): cadastro público, administração, própria conta e recuperação de senha.
const crypto = require('crypto');
const { comTransacao, pool } = require('../config/database');
const { appUrl, resetTokenExpiresMinutes } = require('../config/env');
const { Validador, validarId, juntarValidacoes } = require('../utils/validacao');
const { lerPaginacao, montarPaginacao } = require('../utils/paginacao');
const { gerarHash, conferirSenha, problemaNaSenha } = require('../utils/senha');
const { LimitadorJanela } = require('../utils/limitador');
const { registrarAuditoria, calcularDiferencas } = require('../utils/auditoria');
const notificacao = require('../utils/notificacao'); // chamado pelo módulo para os testes poderem interceptar
const { ErroValidacao, ErroConflito, ErroNaoEncontrado } = require('../utils/erros');
const repo = require('../repositories/usuarios');

const PERFIS = Object.freeze(['admin', 'supervisor', 'operador', 'visualizador']);
const STATUS = Object.freeze(['ativo', 'inativo', 'pendente']);
const PERFIL_PROVISORIO = 'visualizador'; // perfil_id é NOT NULL; o perfil de verdade vem na aprovação (D9)
const MENSAGEM_TOKEN_INVALIDO = 'Link inválido ou expirado';
const MAX_PEDIDOS_RECUPERACAO = 3;
const JANELA_RECUPERACAO_MS = 60 * 60 * 1000;
const TAMANHO_MAX_SENHA = 200;

// ---------------------------------------------------------------------------------------------
// Validação

function validarSenha(v, campo, senha) {
  const problema = problemaNaSenha(senha);
  if (problema) v.erro(campo, senha === undefined || senha === null || senha === '' ? 'obrigatório' : problema);
  return problema ? undefined : senha;
}

async function garantirEmailLivre(executor, email, exceto = null) {
  if (await repo.existeEmail(executor, email, exceto)) {
    throw new ErroConflito('E-mail já cadastrado', { email: 'já cadastrado' });
  }
}

async function perfilPorNome(executor, nome) {
  const perfil = await repo.buscarPerfil(executor, nome);
  if (!perfil) throw new ErroValidacao('Dados inválidos', { perfil: 'perfil não encontrado' });
  return perfil;
}

/** Regra 5: o sistema nunca fica sem admin ativo. */
async function garantirOutroAdmin(executor, usuarioId) {
  const admins = await repo.adminsAtivos(executor);
  if (admins.length === 1 && admins[0] === usuarioId) {
    throw new ErroConflito('Este é o único admin ativo: crie ou ative outro admin antes');
  }
}

// ---------------------------------------------------------------------------------------------
// Cadastro público (D9)

/** POST /api/auth/cadastro — entra sempre como pendente. Perfil e status do corpo são ignorados. */
async function cadastroPublico(entrada) {
  const v = new Validador(entrada);
  const dados = {
    nome: v.texto('nome', { obrigatorio: true, max: 120 }),
    email: v.email('email', { obrigatorio: true }),
    senha: validarSenha(v, 'senha', entrada && entrada.senha),
  };
  v.verificar();

  // Deriva o hash scrypt fora da transação para não reter conexão do pool durante trabalho de CPU.
  const senhaHash = await gerarHash(dados.senha);
  return comTransacao(async (client) => {
    await garantirEmailLivre(client, dados.email);
    const perfil = await perfilPorNome(client, PERFIL_PROVISORIO);
    const criado = await repo.inserir(client, {
      perfilId: perfil.id, nome: dados.nome, email: dados.email, senhaHash, status: 'pendente',
    });
    await registrarAuditoria(client, { usuarioId: null, acao: 'criar', entidade: 'usuario', entidadeId: criado.id, detalhes: { depois: criado } });
    return criado;
  });
}

// ---------------------------------------------------------------------------------------------
// Administração (só admin)

async function listar(query = {}) {
  const [filtros, paginacao] = juntarValidacoes(() => {
    const v = new Validador(query);
    const lido = {
      nome: v.texto('nome', { max: 120 }),
      email: v.texto('email', { max: 150 }),
      busca: v.texto('busca', { max: 150 }),
      perfil: v.opcao('perfil', PERFIS),
      status: v.opcao('status', STATUS),
      ordenar: v.opcao('ordenar', Object.keys(repo.ORDENACOES)),
    };
    v.verificar();
    return lido;
  }, () => lerPaginacao(query));
  const [dados, total] = await Promise.all([
    repo.listar(pool, filtros, { ...paginacao, ordenar: filtros.ordenar }),
    repo.contar(pool, filtros),
  ]);
  return { dados, paginacao: montarPaginacao(paginacao, total) };
}

async function obter(idBruto) {
  const id = validarId(idBruto);
  const usuario = await repo.buscarPorId(pool, id);
  if (!usuario) throw new ErroNaoEncontrado('Usuário não encontrado');
  return usuario;
}

/** POST /api/usuarios — o admin cria já ativo, com senha provisória. */
async function criar(entrada, admin) {
  const v = new Validador(entrada);
  const dados = {
    nome: v.texto('nome', { obrigatorio: true, max: 120 }),
    email: v.email('email', { obrigatorio: true }),
    perfil: v.opcao('perfil', PERFIS, { obrigatorio: true }),
    senha: validarSenha(v, 'senha_provisoria', entrada && entrada.senha_provisoria),
  };
  v.verificar();

  const senhaHash = await gerarHash(dados.senha);
  return comTransacao(async (client) => {
    await garantirEmailLivre(client, dados.email);
    const perfil = await perfilPorNome(client, dados.perfil);
    const criado = await repo.inserir(client, {
      perfilId: perfil.id, nome: dados.nome, email: dados.email, senhaHash, status: 'ativo',
    });
    const usuario = await repo.buscarPorId(client, criado.id);
    await registrarAuditoria(client, { usuarioId: admin.id, acao: 'criar', entidade: 'usuario', entidadeId: criado.id, detalhes: { depois: usuario } });
    return usuario;
  });
}

/** PUT /api/usuarios/:id — nome, e-mail e perfil. Rebaixar o último admin → 409. */
async function editar(idBruto, entrada, admin) {
  const [id, dados] = juntarValidacoes(() => validarId(idBruto), () => {
    const v = new Validador(entrada);
    const lido = {
      nome: v.texto('nome', { obrigatorio: true, max: 120 }),
      email: v.email('email', { obrigatorio: true }),
      perfil: v.opcao('perfil', PERFIS, { obrigatorio: true }),
    };
    v.verificar();
    return lido;
  });

  return comTransacao(async (client) => {
    const antes = await repo.buscarPorId(client, id, { travar: true });
    if (!antes) throw new ErroNaoEncontrado('Usuário não encontrado');
    if (antes.perfil === 'admin' && dados.perfil !== 'admin' && antes.status === 'ativo') await garantirOutroAdmin(client, id);
    await garantirEmailLivre(client, dados.email, id);
    const perfil = await perfilPorNome(client, dados.perfil);
    await repo.atualizar(client, id, { nome: dados.nome, email: dados.email, perfilId: perfil.id });
    if (id !== admin.id && antes.email !== dados.email) {
      await repo.encerrarSessoes(client, id);
    }
    const depois = await repo.buscarPorId(client, id);
    const detalhes = calcularDiferencas(antes, depois, ['nome', 'email', 'perfil']);
    if (detalhes) await registrarAuditoria(client, { usuarioId: admin.id, acao: 'editar', entidade: 'usuario', entidadeId: id, detalhes });
    return depois;
  });
}

/** PATCH /api/usuarios/:id/status — ativo | inativo (RF56). Inativar encerra as sessões do usuário. */
async function alterarStatus(idBruto, entrada, admin) {
  const [id, status] = juntarValidacoes(() => validarId(idBruto), () => {
    const v = new Validador(entrada);
    const valor = v.opcao('status', ['ativo', 'inativo'], { obrigatorio: true });
    v.verificar();
    return valor;
  });

  return comTransacao(async (client) => {
    const antes = await repo.buscarPorId(client, id, { travar: true });
    if (!antes) throw new ErroNaoEncontrado('Usuário não encontrado');
    if (antes.status === status) return antes;
    if (status === 'inativo') {
      if (id === admin.id) throw new ErroConflito('Você não pode inativar a própria conta');
      if (antes.perfil === 'admin') await garantirOutroAdmin(client, id);
    }
    await repo.definirStatus(client, id, status);
    if (status === 'inativo') await repo.encerrarSessoes(client, id);
    await registrarAuditoria(client, {
      usuarioId: admin.id, acao: 'alterar_status', entidade: 'usuario', entidadeId: id,
      detalhes: { antes: { status: antes.status }, depois: { status } },
    });
    return repo.buscarPorId(client, id);
  });
}

/** POST /api/usuarios/:id/aprovar — { perfil }: pendente → ativo com o perfil escolhido (regra 4). */
async function aprovar(idBruto, entrada, admin) {
  const [id, perfilNome] = juntarValidacoes(() => validarId(idBruto), () => {
    const v = new Validador(entrada);
    const valor = v.opcao('perfil', PERFIS, { obrigatorio: true });
    v.verificar();
    return valor;
  });

  return comTransacao(async (client) => {
    const antes = await repo.buscarPorId(client, id, { travar: true });
    if (!antes) throw new ErroNaoEncontrado('Usuário não encontrado');
    if (antes.status !== 'pendente') throw new ErroConflito(`Só cadastros pendentes são aprovados (este está ${antes.status})`);
    const perfil = await perfilPorNome(client, perfilNome);
    await repo.definirStatus(client, id, 'ativo', perfil.id);
    const depois = await repo.buscarPorId(client, id);
    await registrarAuditoria(client, {
      usuarioId: admin.id, acao: 'aprovar', entidade: 'usuario', entidadeId: id,
      detalhes: { antes: { status: 'pendente', perfil: antes.perfil }, depois: { status: 'ativo', perfil: depois.perfil } },
    });
    return depois;
  });
}

async function listarPerfis() {
  return repo.listarPerfis(pool);
}

// ---------------------------------------------------------------------------------------------
// Própria conta (RF53)

async function editarMinhaConta(entrada, usuario) {
  const v = new Validador(entrada);
  const nome = v.texto('nome', { obrigatorio: true, max: 120 });
  v.verificar();
  return comTransacao(async (client) => {
    const antes = await repo.buscarPorId(client, usuario.id, { travar: true });
    if (antes.nome !== nome) {
      await repo.atualizarNome(client, usuario.id, nome);
      await registrarAuditoria(client, {
        usuarioId: usuario.id, acao: 'editar', entidade: 'usuario', entidadeId: usuario.id,
        detalhes: { antes: { nome: antes.nome }, depois: { nome } },
      });
    }
    return repo.buscarPorId(client, usuario.id);
  });
}

/** PUT /api/auth/sessao/senha — exige a senha atual. As outras sessões do usuário são encerradas. */
async function trocarMinhaSenha(entrada, usuario, sessaoAtual) {
  const v = new Validador(entrada);
  const atual = entrada && typeof entrada.senha_atual === 'string' && entrada.senha_atual !== '' ? entrada.senha_atual : null;
  if (!atual) v.erro('senha_atual', 'obrigatório');
  else if (atual.length > TAMANHO_MAX_SENHA) v.erro('senha_atual', `deve ter no máximo ${TAMANHO_MAX_SENHA} caracteres`);
  const nova = validarSenha(v, 'nova_senha', entrada && entrada.nova_senha);
  v.verificar();

  const hashAtual = await repo.buscarSenhaHash(pool, usuario.id);
  if (!hashAtual || !(await conferirSenha(atual, hashAtual))) {
    throw new ErroValidacao('Dados inválidos', { senha_atual: 'senha atual incorreta' });
  }
  const novoHash = await gerarHash(nova);
  await comTransacao(async (client) => {
    await repo.definirSenha(client, usuario.id, novoHash);
    await repo.encerrarSessoes(client, usuario.id, sessaoAtual);
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'redefinir_senha', entidade: 'usuario', entidadeId: usuario.id });
  });
}

// ---------------------------------------------------------------------------------------------
// Recuperação de senha (RF54, regra 6)

const hashDoToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

/** Limite em memória: 3 pedidos por e-mail por hora, com teto de chaves contra exaustão de RAM. */
const limitadorRecuperacao = new LimitadorJanela({
  maxTentativas: MAX_PEDIDOS_RECUPERACAO,
  janelaMs: JANELA_RECUPERACAO_MS,
});

/**
 * POST /api/auth/recuperar-senha — resposta sempre igual (202), exista o e-mail ou não.
 * Só gera token para usuário ativo; um pedido novo invalida os anteriores.
 */
async function pedirRecuperacao(entrada) {
  const v = new Validador(entrada);
  const email = v.email('email', { obrigatorio: true });
  v.verificar();
  if (!limitadorRecuperacao.consumir(email)) return;

  const usuario = await repo.buscarParaLogin(pool, email);
  if (!usuario || usuario.status !== 'ativo') return;

  const token = crypto.randomBytes(32).toString('base64url');
  await comTransacao(async (client) => {
    await repo.invalidarTokens(client, usuario.id);
    await repo.inserirToken(client, { usuarioId: usuario.id, tokenHash: hashDoToken(token), minutos: resetTokenExpiresMinutes });
  });
  await notificacao.enviarLinkDeRecuperacao(email, `${appUrl}/recuperar-senha.html?token=${token}`);
}

/** POST /api/auth/redefinir-senha — { token, nova_senha }. Token de uso único; encerra as sessões abertas. */
async function redefinirSenha(entrada) {
  const v = new Validador(entrada);
  const token = v.texto('token', { obrigatorio: true, max: 200 });
  const nova = validarSenha(v, 'nova_senha', entrada && entrada.nova_senha);
  v.verificar();

  const novoHash = await gerarHash(nova);
  await comTransacao(async (client) => {
    const registro = await repo.buscarTokenValido(client, hashDoToken(token));
    if (!registro) throw new ErroValidacao(MENSAGEM_TOKEN_INVALIDO, { token: MENSAGEM_TOKEN_INVALIDO });
    await repo.marcarTokenUsado(client, registro.id);
    await repo.definirSenha(client, registro.usuario_id, novoHash);
    await repo.encerrarSessoes(client, registro.usuario_id);
    await registrarAuditoria(client, { usuarioId: registro.usuario_id, acao: 'redefinir_senha', entidade: 'usuario', entidadeId: registro.usuario_id });
  });
}

function limparLimiteDeRecuperacao() {
  limitadorRecuperacao.limpar();
}

module.exports = {
  cadastroPublico,
  listar,
  obter,
  criar,
  editar,
  alterarStatus,
  aprovar,
  listarPerfis,
  editarMinhaConta,
  trocarMinhaSenha,
  pedirRecuperacao,
  redefinirSenha,
  limparLimiteDeRecuperacao,
  limitadorRecuperacao,
  MENSAGEM_TOKEN_INVALIDO,
};
