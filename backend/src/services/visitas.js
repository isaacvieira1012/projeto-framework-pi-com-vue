// Regras do módulo visitas (SPEC-visitas.md). RF01 cadastrar, RF02 resultado, RF03/RF04 consultar e filtrar,
// RF05 editar conforme permissão, RF06 painel.
const { comTransacao, pool } = require('../config/database');
const { Validador, validarId, juntarValidacoes, dataDeHoje } = require('../utils/validacao');
const { lerPaginacao, montarPaginacao } = require('../utils/paginacao');
const { lerPeriodo } = require('../utils/periodo');
const { registrarAuditoria, calcularDiferencas } = require('../utils/auditoria');
const { montarDashboard } = require('../utils/dashboard');
const { ErroValidacao, ErroConflito, ErroNaoEncontrado, ErroSemPermissao } = require('../utils/erros');
const repo = require('../repositories/visitas');
const repoAuditoria = require('../repositories/auditoria');

const TIPOS = Object.freeze(['domiciliar', 'institucional', 'tecnica']);
const STATUS = Object.freeze(['agendada', 'realizada', 'cancelada']);
const TRANSICOES = Object.freeze({ agendada: ['realizada', 'cancelada'], realizada: [], cancelada: [] });
const GESTAO = Object.freeze(['admin', 'supervisor']);

// ---------------------------------------------------------------------------------------------
// Validação

/**
 * Regras 1 a 4. Na edição, o status não é lido (só muda pelo PATCH /status) e opcional ausente fica undefined.
 */
function validarVisita(entrada, { edicao = false } = {}) {
  const v = new Validador(entrada);
  const opcional = (valor) => (edicao ? valor : valor ?? null);
  const dados = {
    unidade_id: v.id('unidade_id', { obrigatorio: true }),
    responsavel_id: v.id('responsavel_id'),
    data: v.data('data', { obrigatorio: true }),
    tipo: v.opcao('tipo', TIPOS, { obrigatorio: true }),
    visitado: v.texto('visitado', { obrigatorio: true, max: 150 }),
    finalidade: v.texto('finalidade', { obrigatorio: true, max: 255 }),
    observacoes: opcional(v.texto('observacoes', { max: 5000 })),
    resultado: opcional(v.texto('resultado', { max: 5000 })),
  };
  if (!edicao) dados.status = v.opcao('status', STATUS) ?? 'agendada';
  v.verificar();
  return dados;
}

/** Regras 3 e 4: realizada só com data até hoje (futura: agendada ou cancelada); resultado só em realizada. */
function verificarCoerencia({ data, status, resultado }) {
  const campos = {};
  if (data > dataDeHoje() && status === 'realizada') campos.data = 'visita com data futura não pode estar realizada';
  if (resultado && status !== 'realizada') campos.resultado = 'só é aceito em visita realizada';
  if (Object.keys(campos).length > 0) throw new ErroValidacao('Dados inválidos', campos);
}

async function validarReferencias(executor, dados, atual = null) {
  const campos = {};
  if (!atual || dados.unidade_id !== atual.unidade_id) {
    const unidade = await repo.buscarUnidade(executor, dados.unidade_id);
    if (!unidade) campos.unidade_id = 'unidade não encontrada';
    else if (unidade.status === 'inativa') campos.unidade_id = 'unidade inativa';
  }
  if (!atual || dados.responsavel_id !== atual.responsavel_id) {
    const responsavel = await repo.buscarUsuario(executor, dados.responsavel_id);
    if (!responsavel || responsavel.status !== 'ativo') campos.responsavel_id = 'usuário não encontrado ou inativo';
  }
  if (Object.keys(campos).length > 0) throw new ErroValidacao('Dados inválidos', campos);
}

function definirResponsavel(pedido, usuario, atual = null) {
  if (!GESTAO.includes(usuario.perfil) || pedido === undefined || pedido === null) return atual ? atual.responsavel_id : usuario.id;
  return pedido;
}

// ---------------------------------------------------------------------------------------------
// Consultas (RF03, RF04)

async function listar(query = {}) {
  const [filtros, periodo, paginacao] = juntarValidacoes(() => {
    const v = new Validador(query);
    const lido = {
      responsavel_id: v.id('responsavel_id'),
      tipo: v.opcao('tipo', TIPOS),
      status: v.opcao('status', STATUS),
      visitado: v.texto('visitado', { max: 150 }),
    };
    v.verificar();
    return lido;
  }, () => lerPeriodo(query), () => lerPaginacao(query));
  const criterios = { ...filtros, ...periodo };
  const [dados, total] = await Promise.all([repo.listar(pool, criterios, paginacao), repo.contar(pool, criterios)]);
  return { dados, paginacao: montarPaginacao(paginacao, total) };
}

async function obter(idBruto) {
  const id = validarId(idBruto);
  const visita = await repo.buscarPorId(pool, id);
  if (!visita) throw new ErroNaoEncontrado('Visita não encontrada');
  const correcoes = await repoAuditoria.listarDaEntidade(pool, 'visita', id, ['corrigir', 'alterar_status']);
  return { ...visita, correcoes };
}

// ---------------------------------------------------------------------------------------------
// Escritas

/** RF01. Com `opcoes.client`, usa a transação do importador (SPEC.md §7.11). */
async function criar(entrada, usuario, opcoes = {}) {
  const pedido = validarVisita(entrada);
  const dados = { ...pedido, responsavel_id: definirResponsavel(pedido.responsavel_id, usuario) };
  verificarCoerencia(dados);
  return comTransacao(async (client) => {
    await validarReferencias(client, dados);
    const id = await repo.inserir(client, dados);
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'criar', entidade: 'visita', entidadeId: id, detalhes: { depois: dados } });
    return repo.buscarPorId(client, id);
  }, opcoes);
}

const CAMPOS_EDITAVEIS = ['unidade_id', 'responsavel_id', 'data', 'tipo', 'visitado', 'finalidade', 'observacoes', 'resultado'];

/** RF05: edição por supervisor ou admin, com antes/depois na auditoria. */
async function corrigir(idBruto, entrada, usuario) {
  const [id, pedido] = juntarValidacoes(() => validarId(idBruto), () => validarVisita(entrada, { edicao: true }));
  return comTransacao(async (client) => {
    if (!(await repo.travar(client, id))) throw new ErroNaoEncontrado('Visita não encontrada');
    const atual = await repo.buscarPorId(client, id);
    const manter = (campo) => (pedido[campo] === undefined ? atual[campo] : pedido[campo]);
    const dados = {
      ...pedido,
      observacoes: manter('observacoes'),
      resultado: manter('resultado'),
      responsavel_id: definirResponsavel(pedido.responsavel_id, usuario, atual),
    };
    verificarCoerencia({ ...dados, status: atual.status });
    await validarReferencias(client, dados, atual);

    const antes = Object.fromEntries(CAMPOS_EDITAVEIS.map((campo) => [campo, atual[campo]]));
    const detalhes = calcularDiferencas(antes, dados, CAMPOS_EDITAVEIS);
    if (!detalhes) return atual;
    await repo.atualizar(client, id, dados);
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'corrigir', entidade: 'visita', entidadeId: id, detalhes });
    return repo.buscarPorId(client, id);
  });
}

/**
 * PATCH /status — { status, resultado, observacoes, motivo } (RF02).
 * agendada → realizada | cancelada; finais só o admin reabre (→ agendada), com motivo.
 * O operador só mexe na visita de que é responsável (regra 6).
 */
async function alterarStatus(idBruto, entrada, usuario) {
  const [id, pedido] = juntarValidacoes(() => validarId(idBruto), () => {
    const v = new Validador(entrada);
    const lido = {
      status: v.opcao('status', STATUS, { obrigatorio: true }),
      resultado: v.texto('resultado', { max: 5000 }),
      observacoes: v.texto('observacoes', { max: 5000 }),
      motivo: v.texto('motivo', { max: 255 }) ?? null,
    };
    v.verificar();
    return lido;
  });

  return comTransacao(async (client) => {
    if (!(await repo.travar(client, id))) throw new ErroNaoEncontrado('Visita não encontrada');
    const atual = await repo.buscarPorId(client, id);
    if (!GESTAO.includes(usuario.perfil) && atual.responsavel_id !== usuario.id) {
      throw new ErroSemPermissao('O operador só altera as próprias visitas');
    }

    const reabertura = atual.status !== 'agendada' && pedido.status === 'agendada';
    if (reabertura) {
      if (usuario.perfil !== 'admin') throw new ErroSemPermissao('Só o admin pode reabrir uma visita realizada ou cancelada');
      if (!pedido.motivo) throw new ErroValidacao('Dados inválidos', { motivo: 'obrigatório para reabrir a visita' });
    } else if (!TRANSICOES[atual.status].includes(pedido.status)) {
      throw new ErroValidacao('Dados inválidos', { status: `transição não permitida: ${atual.status} → ${pedido.status}` });
    }

    const novo = {
      status: pedido.status,
      resultado: pedido.resultado === undefined ? atual.resultado : pedido.resultado,
      observacoes: pedido.observacoes === undefined ? atual.observacoes : pedido.observacoes,
    };
    if (novo.status !== 'realizada') novo.resultado = null; // resultado só existe em visita realizada
    verificarCoerencia({ data: atual.data, ...novo });

    await repo.atualizarStatus(client, id, novo);
    const detalhes = calcularDiferencas(
      { status: atual.status, resultado: atual.resultado, observacoes: atual.observacoes }, novo, ['status', 'resultado', 'observacoes'],
    );
    if (pedido.motivo) detalhes.motivo = pedido.motivo;
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'alterar_status', entidade: 'visita', entidadeId: id, detalhes });
    return repo.buscarPorId(client, id);
  });
}

// ---------------------------------------------------------------------------------------------
// Dashboard (RF06)

async function dashboard(query = {}, usuario) {
  const filtros = lerPeriodo(query, { padraoMesCorrente: true });
  const { totais, porMes, porTipo, recentes } = await repo.dashboard(pool, filtros);
  return montarDashboard({
    periodo: filtros,
    perfil: usuario.perfil,
    semDados: totais.total === 0,
    kpis: [
      { chave: 'total_visitas', rotulo: 'Total de visitas', valor: totais.total, unidade_medida: 'visitas' },
      { chave: 'realizadas', rotulo: 'Visitas realizadas', valor: totais.realizadas, unidade_medida: 'visitas' },
      { chave: 'agendadas', rotulo: 'Visitas agendadas', valor: totais.agendadas, unidade_medida: 'visitas' },
      { chave: 'canceladas', rotulo: 'Visitas canceladas', valor: totais.canceladas, unidade_medida: 'visitas' },
    ],
    graficos: [
      { chave: 'por_mes', titulo: 'Visitas por mês', tipo: 'barra', series: porMes },
      { chave: 'por_tipo', titulo: 'Visitas por tipo', tipo: 'pizza', series: porTipo },
    ],
    tabela: { colunas: ['visitado', 'responsavel', 'data', 'status'], linhas: recentes },
    colunasPessoais: ['visitado'],
  });
}

module.exports = { listar, obter, criar, corrigir, alterarStatus, dashboard, validarVisita, TIPOS, STATUS };
