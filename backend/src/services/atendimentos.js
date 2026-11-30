// Regras do módulo atendimentos (SPEC-atendimentos.md). RF24 registrar, RF26 consultar, RF29 corrigir com rastro.
const { comTransacao, pool } = require('../config/database');
const { Validador, validarId, juntarValidacoes, dataDeHoje } = require('../utils/validacao');
const { lerPaginacao, montarPaginacao } = require('../utils/paginacao');
const { lerPeriodo } = require('../utils/periodo');
const { mascararCpf } = require('../utils/cpf');
const { registrarAuditoria, calcularDiferencas } = require('../utils/auditoria');
const { montarDashboard } = require('../utils/dashboard');
const { ErroValidacao, ErroConflito, ErroNaoEncontrado, ErroSemPermissao } = require('../utils/erros');
const repo = require('../repositories/atendimentos');
const repoAuditoria = require('../repositories/auditoria');
const { estaVinculado } = require('./beneficiarios');

const SITUACOES = Object.freeze(['pendente', 'em_andamento', 'concluido', 'cancelado']);
const SITUACOES_FINAIS = Object.freeze(['concluido', 'cancelado']);
// Regra 7. Reabrir um final é tratado à parte (só admin, com motivo).
const TRANSICOES = Object.freeze({
  pendente: ['em_andamento', 'concluido', 'cancelado'],
  em_andamento: ['concluido', 'cancelado'],
  concluido: [],
  cancelado: [],
});
// Regra 5 / P10 (também no CONTRIBUTING).
const TIPOS = Object.freeze(['social', 'psicologico', 'pedagogico', 'saude', 'juridico', 'outro']);
const STATUS_PROJETO_ACEITA = Object.freeze(['pendente', 'em_andamento']);
const GESTAO = Object.freeze(['admin', 'supervisor']);

// ---------------------------------------------------------------------------------------------
// Apresentação

function apresentar(linha, usuario) {
  if (!linha) return linha;
  return { ...linha, beneficiario_cpf: usuario.perfil === 'admin' ? linha.beneficiario_cpf : mascararCpf(linha.beneficiario_cpf) };
}

// ---------------------------------------------------------------------------------------------
// Validação

/**
 * Campos do atendimento (regras 1 e 5). Na correção (`correcao: true`) a situação não é lida
 * (só muda pelo PATCH /status) e opcional ausente fica undefined (= mantém).
 */
function validarAtendimento(entrada, { correcao = false } = {}) {
  const v = new Validador(entrada);
  const opcional = (valor) => (correcao ? valor : valor ?? null);
  const dados = {
    beneficiario_id: v.id('beneficiario_id', { obrigatorio: true }),
    projeto_id: opcional(v.id('projeto_id')),
    unidade_id: v.id('unidade_id', { obrigatorio: true }),
    responsavel_id: v.id('responsavel_id'),
    data: v.data('data', { obrigatorio: true }),
    tipo: v.opcao('tipo', TIPOS, { obrigatorio: true }),
    observacoes: opcional(v.texto('observacoes', { max: 5000 })),
  };
  if (!correcao) dados.situacao = v.opcao('situacao', SITUACOES, { obrigatorio: true });
  v.verificar();
  return dados;
}

/**
 * Regra 4: atendimento com data futura não pode estar em andamento nem concluído.
 * (Pendente e cancelado podem: cancelar um atendimento agendado é o caso mais comum de cancelamento.)
 */
function verificarDataESituacao(data, situacao) {
  if (data > dataDeHoje() && ['em_andamento', 'concluido'].includes(situacao)) {
    throw new ErroValidacao('Dados inválidos', { data: 'atendimento com data futura só pode ser pendente ou cancelado' });
  }
}

/**
 * Regras 2 e 3 contra o banco. Os erros de referência inexistente voltam juntos (400);
 * situações que impedem o registro (beneficiário inativo, projeto encerrado, sem vínculo) são 409.
 * Na correção, só confere o que mudou: um atendimento antigo continua corrigível.
 */
async function validarReferencias(executor, dados, atual = null) {
  const mudou = (campo) => !atual || dados[campo] !== atual[campo];
  const campos = {};
  let conflito = null;

  if (mudou('beneficiario_id')) {
    const beneficiario = await repo.buscarBeneficiario(executor, dados.beneficiario_id);
    if (!beneficiario) campos.beneficiario_id = 'beneficiário não encontrado';
    else if (!beneficiario.ativo) conflito = 'Beneficiário inativo não pode receber atendimento';
  }
  if (mudou('unidade_id')) {
    const unidade = await repo.buscarUnidade(executor, dados.unidade_id);
    if (!unidade) campos.unidade_id = 'unidade não encontrada';
    else if (unidade.status === 'inativa') campos.unidade_id = 'unidade inativa';
  }
  if (dados.projeto_id && (mudou('projeto_id') || mudou('unidade_id'))) {
    const projeto = await repo.buscarProjeto(executor, dados.projeto_id);
    if (!projeto) campos.projeto_id = 'projeto não encontrado';
    else if (mudou('projeto_id') && !STATUS_PROJETO_ACEITA.includes(projeto.status)) conflito = conflito || `Projeto ${projeto.status} não recebe atendimentos`;
    else if (campos.unidade_id === undefined && projeto.unidade_id !== dados.unidade_id) campos.projeto_id = 'projeto pertence a outra unidade';
  }
  if (mudou('responsavel_id')) {
    const responsavel = await repo.buscarUsuario(executor, dados.responsavel_id);
    if (!responsavel || responsavel.status !== 'ativo') campos.responsavel_id = 'usuário não encontrado ou inativo';
  }

  if (Object.keys(campos).length > 0) throw new ErroValidacao('Dados inválidos', campos);
  if (conflito) throw new ErroConflito(conflito);

  // Regra 3 (P1): com projeto, o beneficiário precisa estar vinculado a ele na data do atendimento.
  const precisaConferirVinculo = dados.projeto_id && (mudou('projeto_id') || mudou('beneficiario_id') || mudou('data'));
  if (precisaConferirVinculo && !(await estaVinculado(executor, dados.beneficiario_id, dados.projeto_id, dados.data))) {
    throw new ErroConflito('O beneficiário não estava vinculado a este projeto na data do atendimento');
  }
}

/** Responsável: o operador registra sempre em nome próprio; supervisor e admin podem informar outro usuário. */
function definirResponsavel(pedido, usuario, atual = null) {
  if (!GESTAO.includes(usuario.perfil) || pedido === undefined || pedido === null) {
    return atual ? atual.responsavel_id : usuario.id;
  }
  return pedido;
}

// ---------------------------------------------------------------------------------------------
// Consultas (RF26)

async function listar(query = {}, usuario) {
  const [filtros, periodo, paginacao] = juntarValidacoes(() => {
    const v = new Validador(query);
    const lido = {
      beneficiario_id: v.id('beneficiario_id'),
      projeto_id: v.id('projeto_id'),
      responsavel_id: v.id('responsavel_id'),
      tipo: v.opcao('tipo', TIPOS),
      situacao: v.opcao('situacao', SITUACOES),
    };
    v.verificar();
    return lido;
  }, () => lerPeriodo(query), () => lerPaginacao(query));

  const criterios = { ...filtros, ...periodo };
  const [linhas, total] = await Promise.all([repo.listar(pool, criterios, paginacao), repo.contar(pool, criterios)]);
  return { dados: linhas.map((linha) => apresentar(linha, usuario)), paginacao: montarPaginacao(paginacao, total) };
}

async function obter(idBruto, usuario) {
  const id = validarId(idBruto);
  const linha = await repo.buscarPorId(pool, id);
  if (!linha) throw new ErroNaoEncontrado('Atendimento não encontrado');
  const correcoes = await repoAuditoria.listarDaEntidade(pool, 'atendimento', id, ['corrigir', 'alterar_status']);
  return { ...apresentar(linha, usuario), correcoes };
}

// ---------------------------------------------------------------------------------------------
// Escritas

/** RF24. Com `opcoes.client`, usa a transação do importador (SPEC.md §7.11). */
async function criar(entrada, usuario, opcoes = {}) {
  const pedido = validarAtendimento(entrada);
  const dados = { ...pedido, responsavel_id: definirResponsavel(pedido.responsavel_id, usuario) };
  verificarDataESituacao(dados.data, dados.situacao);

  return comTransacao(async (client) => {
    await validarReferencias(client, dados);
    const id = await repo.inserir(client, dados);
    await registrarAuditoria(client, {
      usuarioId: usuario.id, acao: 'criar', entidade: 'atendimento', entidadeId: id, detalhes: { depois: dados },
    });
    return apresentar(await repo.buscarPorId(client, id), usuario);
  }, opcoes);
}

// Campos que a correção compara e grava (a situação fica de fora: PATCH /status).
const CAMPOS_CORRIGIVEIS = ['beneficiario_id', 'projeto_id', 'unidade_id', 'responsavel_id', 'data', 'tipo', 'observacoes'];

/** RF29: correção por supervisor ou admin, com antes/depois na auditoria. Cancelado só o admin corrige. */
async function corrigir(idBruto, entrada, usuario) {
  const [id, pedido] = juntarValidacoes(() => validarId(idBruto), () => validarAtendimento(entrada, { correcao: true }));

  return comTransacao(async (client) => {
    if (!(await repo.travar(client, id))) throw new ErroNaoEncontrado('Atendimento não encontrado');
    const atual = await repo.buscarPorId(client, id);
    if (atual.situacao === 'cancelado' && usuario.perfil !== 'admin') {
      throw new ErroConflito('Atendimento cancelado só pode ser corrigido pelo admin');
    }

    const manter = (campo) => (pedido[campo] === undefined ? atual[campo] : pedido[campo]);
    const dados = {
      ...pedido,
      projeto_id: manter('projeto_id'),
      observacoes: manter('observacoes'),
      responsavel_id: definirResponsavel(pedido.responsavel_id, usuario, atual),
    };
    verificarDataESituacao(dados.data, atual.situacao);
    await validarReferencias(client, dados, atual);

    const antesDosCampos = Object.fromEntries(CAMPOS_CORRIGIVEIS.map((campo) => [campo, atual[campo]]));
    const detalhes = calcularDiferencas(antesDosCampos, dados, CAMPOS_CORRIGIVEIS);
    if (!detalhes) return apresentar(atual, usuario);

    await repo.atualizar(client, id, dados);
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'corrigir', entidade: 'atendimento', entidadeId: id, detalhes });
    return apresentar(await repo.buscarPorId(client, id), usuario);
  });
}

/** PATCH /status — { situacao, motivo }. Regra 7. Reabrir (concluido/cancelado → pendente/em_andamento): só admin, com motivo. */
async function alterarSituacao(idBruto, entrada, usuario) {
  const [id, pedido] = juntarValidacoes(() => validarId(idBruto), () => {
    const v = new Validador(entrada);
    const lido = { situacao: v.opcao('situacao', SITUACOES, { obrigatorio: true }), motivo: v.texto('motivo', { max: 255 }) ?? null };
    v.verificar();
    return lido;
  });

  return comTransacao(async (client) => {
    if (!(await repo.travar(client, id))) throw new ErroNaoEncontrado('Atendimento não encontrado');
    const atual = await repo.buscarPorId(client, id);
    const de = atual.situacao;
    const para = pedido.situacao;

    const reabertura = SITUACOES_FINAIS.includes(de) && !SITUACOES_FINAIS.includes(para);
    if (reabertura) {
      if (usuario.perfil !== 'admin') throw new ErroSemPermissao('Só o admin pode reabrir um atendimento concluído ou cancelado');
      if (!pedido.motivo) throw new ErroValidacao('Dados inválidos', { motivo: 'obrigatório para reabrir o atendimento' });
    } else if (!TRANSICOES[de].includes(para)) {
      throw new ErroValidacao('Dados inválidos', { situacao: `transição não permitida: ${de} → ${para}` });
    }
    verificarDataESituacao(atual.data, para);

    await repo.atualizarSituacao(client, id, para);
    const detalhes = { antes: { situacao: de }, depois: { situacao: para } };
    if (pedido.motivo) detalhes.motivo = pedido.motivo;
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'alterar_status', entidade: 'atendimento', entidadeId: id, detalhes });
    return apresentar(await repo.buscarPorId(client, id), usuario);
  });
}

// ---------------------------------------------------------------------------------------------
// Dashboard (RF28, T24)

/** Período (padrão: mês corrente), unidade e projeto (RF28: "período e projeto selecionados"). */
function lerFiltrosDashboard(query) {
  const [periodo, projetoId] = juntarValidacoes(
    () => lerPeriodo(query, { padraoMesCorrente: true }),
    () => {
      const v = new Validador(query);
      const valor = v.id('projeto_id');
      v.verificar();
      return valor;
    },
  );
  return { ...periodo, projeto_id: projetoId ?? null };
}

async function dashboard(query = {}, usuario) {
  const filtros = lerFiltrosDashboard(query);
  const [totais, series, ultimos] = await Promise.all([
    repo.totaisDashboard(pool, filtros),
    repo.seriesDashboard(pool, filtros),
    repo.ultimosDashboard(pool, filtros),
  ]);
  return montarDashboard({
    periodo: filtros,
    perfil: usuario.perfil,
    semDados: totais.registros === 0,
    kpis: [
      { chave: 'total_atendimentos', rotulo: 'Atendimentos realizados (sem cancelados)', valor: totais.total, unidade_medida: 'atendimentos' },
      { chave: 'beneficiarios_atendidos', rotulo: 'Beneficiários atendidos', valor: totais.beneficiarios, unidade_medida: 'pessoas' },
      { chave: 'concluidos', rotulo: 'Atendimentos concluídos', valor: totais.concluidos, unidade_medida: 'atendimentos' },
      { chave: 'pendentes', rotulo: 'Pendentes ou em andamento', valor: totais.pendentes, unidade_medida: 'atendimentos' },
      // Cards da tela Atendimentos: total de registros (todas as situações) e cada situação separada.
      { chave: 'registrados', rotulo: 'Atendimentos registrados (todas as situações)', valor: totais.registros, unidade_medida: 'atendimentos' },
      { chave: 'em_andamento', rotulo: 'Em andamento', valor: totais.em_andamento, unidade_medida: 'atendimentos' },
      { chave: 'so_pendentes', rotulo: 'Pendentes', valor: totais.so_pendentes, unidade_medida: 'atendimentos' },
      { chave: 'cancelados', rotulo: 'Cancelados', valor: totais.cancelados, unidade_medida: 'atendimentos' },
    ],
    graficos: [
      { chave: 'por_mes', titulo: 'Atendimentos por mês', tipo: 'barra', series: series.porMes },
      {
        chave: 'por_situacao',
        titulo: 'Status dos atendimentos',
        tipo: 'pizza',
        series: totais.registros === 0 ? [] : [
          { rotulo: 'concluido', valor: totais.concluidos },
          { rotulo: 'em_andamento', valor: totais.em_andamento },
          { rotulo: 'pendente', valor: totais.so_pendentes },
          { rotulo: 'cancelado', valor: totais.cancelados },
        ],
      },
      { chave: 'por_tipo', titulo: 'Atendimentos por tipo', tipo: 'pizza', series: series.porTipo },
      { chave: 'por_projeto', titulo: 'Atendimentos por projeto', tipo: 'barra', series: series.porProjeto },
    ],
    tabela: { colunas: ['data', 'beneficiario', 'tipo', 'projeto', 'situacao', 'responsavel'], linhas: ultimos },
    colunasPessoais: ['beneficiario'],
  });
}

module.exports = { listar, obter, criar, corrigir, alterarSituacao, dashboard, validarAtendimento, TIPOS, SITUACOES, TRANSICOES };
