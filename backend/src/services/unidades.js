// Regras do módulo unidades (SPEC-unidades.md). Toda escrita grava auditoria na mesma transação.
const { comTransacao, pool } = require('../config/database');
const { Validador, validarId, juntarValidacoes, dataDeHoje } = require('../utils/validacao');
const { lerPeriodo } = require('../utils/periodo');
const { montarDashboard } = require('../utils/dashboard');
const { lerPaginacao, montarPaginacao } = require('../utils/paginacao');
const { registrarAuditoria, calcularDiferencas } = require('../utils/auditoria');
const { ErroConflito, ErroNaoEncontrado } = require('../utils/erros');
const repo = require('../repositories/unidades');

const STATUS_UNIDADE = Object.freeze(['ativa', 'em_manutencao', 'inativa']);

function validarUnidade(entrada, { edicao = false } = {}) {
  const v = new Validador(entrada);
  const endereco = v.texto('endereco', { max: 255 });
  const dados = {
    nome: v.texto('nome', { obrigatorio: true, max: 120 }),
    endereco: edicao ? endereco : endereco ?? null,
  };
  v.verificar();
  return dados;
}

async function garantirNomeUnico(executor, nome, exceto = null) {
  if (await repo.existeNome(executor, nome, exceto)) {
    throw new ErroConflito('Já existe uma unidade com este nome', { nome: 'já cadastrado' });
  }
}

async function listar(query = {}) {
  const [filtros, paginacao] = juntarValidacoes(() => {
    const v = new Validador(query);
    const lido = { nome: v.texto('nome', { max: 120 }), status: v.opcao('status', STATUS_UNIDADE) };
    v.verificar();
    return lido;
  }, () => lerPaginacao(query));
  const [dados, total] = await Promise.all([repo.listar(pool, filtros, paginacao), repo.contar(pool, filtros)]);
  return { dados, paginacao: montarPaginacao(paginacao, total) };
}

async function obter(idBruto) {
  const id = validarId(idBruto);
  const unidade = await repo.buscarPorId(pool, id);
  if (!unidade) throw new ErroNaoEncontrado('Unidade não encontrada');
  return unidade;
}

/** Cadastro. Com `opcoes.client`, usa a transação do importador de CSV (SPEC.md §7.11). */
async function criar(entrada, usuario, opcoes = {}) {
  const dados = validarUnidade(entrada);
  return comTransacao(async (client) => {
    await garantirNomeUnico(client, dados.nome);
    const unidade = await repo.inserir(client, dados);
    await registrarAuditoria(client, {
      usuarioId: usuario.id, acao: 'criar', entidade: 'unidade', entidadeId: unidade.id, detalhes: { depois: unidade },
    });
    return unidade;
  }, opcoes);
}

/** PUT: nome obrigatório; endereço ausente mantém, null apaga. */
async function editar(idBruto, entrada, usuario) {
  const [id, novos] = juntarValidacoes(() => validarId(idBruto), () => validarUnidade(entrada, { edicao: true }));
  return comTransacao(async (client) => {
    const antes = await repo.buscarParaAtualizar(client, id);
    if (!antes) throw new ErroNaoEncontrado('Unidade não encontrada');
    await garantirNomeUnico(client, novos.nome, id);
    const depois = await repo.atualizar(client, id, {
      nome: novos.nome,
      endereco: novos.endereco === undefined ? antes.endereco : novos.endereco,
    });
    const detalhes = calcularDiferencas(antes, depois);
    if (detalhes) {
      await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'editar', entidade: 'unidade', entidadeId: id, detalhes });
    }
    return depois;
  });
}

/** PATCH /status. "Inativar" = 'inativa' (nunca apagar). Pedir o status atual não grava nada. */
async function alterarStatus(idBruto, entrada, usuario) {
  const [id, status] = juntarValidacoes(() => validarId(idBruto), () => {
    const v = new Validador(entrada);
    const valor = v.opcao('status', STATUS_UNIDADE, { obrigatorio: true });
    v.verificar();
    return valor;
  });
  return comTransacao(async (client) => {
    const antes = await repo.buscarParaAtualizar(client, id);
    if (!antes) throw new ErroNaoEncontrado('Unidade não encontrada');
    if (antes.status === status) return antes;
    const depois = await repo.atualizarStatus(client, id, status);
    await registrarAuditoria(client, {
      usuarioId: usuario.id, acao: 'alterar_status', entidade: 'unidade', entidadeId: id,
      detalhes: calcularDiferencas(antes, depois),
    });
    return depois;
  });
}

// ---------------------------------------------------------------------------------------------
// Dashboard Unidades (tela unidades.html)

const ROTULO_STATUS = Object.freeze({ ativa: 'Ativa', em_manutencao: 'Em manutenção', inativa: 'Inativa' });
const ROTULO_CAMPO = Object.freeze({ nome: 'nome', endereco: 'endereço', status: 'status' });

function lerDetalhes(texto) {
  try {
    return texto ? JSON.parse(texto) : {};
  } catch {
    return {};
  }
}

/** Linha do log de auditoria → movimentação legível: tipo (cadastro/atualizacao/manutencao/...) e descrição. */
function descreverMovimentacao(linha) {
  const detalhes = lerDetalhes(linha.detalhes);
  const depois = detalhes.depois || {};
  const antes = detalhes.antes || {};
  let tipo;
  let descricao;
  if (linha.acao === 'criar') {
    tipo = 'cadastro';
    descricao = 'Nova unidade cadastrada no sistema.';
  } else if (linha.acao === 'alterar_status') {
    const novo = depois.status;
    tipo = { em_manutencao: 'manutencao', inativa: 'inativacao', ativa: 'reativacao' }[novo] || 'status';
    descricao = `Status: ${ROTULO_STATUS[antes.status] || antes.status || '—'} → ${ROTULO_STATUS[novo] || novo || '—'}.`;
  } else {
    tipo = 'atualizacao';
    const campos = Object.keys(depois).map((c) => ROTULO_CAMPO[c] || c);
    descricao = campos.length ? `Atualização de ${campos.join(', ')}.` : 'Atualização de dados da unidade.';
  }
  return {
    data: linha.data_hora,
    unidade: linha.unidade,
    tipo,
    descricao,
    responsavel: linha.responsavel,
    status: linha.status_atual,
  };
}

/** GET /api/dashboard/unidades — KPIs e status de hoje; evolução mensal; movimentações do período. */
async function dashboard(query = {}, usuario) {
  const periodo = lerPeriodo(query, { padraoMesCorrente: true });
  const fim = periodo.data_fim || dataDeHoje();
  const [totais, evolucao, linhas] = await Promise.all([
    repo.totaisPorStatus(pool),
    repo.evolucaoMensal(pool, fim),
    repo.movimentacoes(pool, { ...periodo, data_inicio: periodo.data_inicio || '1900-01-01', data_fim: fim }),
  ]);
  return montarDashboard({
    periodo,
    perfil: usuario.perfil,
    semDados: totais.total === 0,
    kpis: [
      { chave: 'total_unidades', rotulo: 'Unidades', valor: totais.total, unidade_medida: 'unidades' },
      { chave: 'ativas', rotulo: 'Ativas', valor: totais.ativas, unidade_medida: 'unidades' },
      { chave: 'em_manutencao', rotulo: 'Em manutenção', valor: totais.em_manutencao, unidade_medida: 'unidades' },
      { chave: 'inativas', rotulo: 'Inativas', valor: totais.inativas, unidade_medida: 'unidades' },
    ],
    graficos: [
      {
        chave: 'por_status',
        titulo: 'Unidades por status',
        tipo: 'pizza',
        series: totais.total === 0 ? [] : [
          { rotulo: 'ativa', valor: totais.ativas },
          { rotulo: 'em_manutencao', valor: totais.em_manutencao },
          { rotulo: 'inativa', valor: totais.inativas },
        ],
      },
      { chave: 'evolucao', titulo: 'Evolução de unidades', tipo: 'linha', series: totais.total === 0 ? [] : evolucao },
    ],
    tabela: {
      colunas: ['data', 'unidade', 'tipo', 'descricao', 'responsavel', 'status'],
      linhas: linhas.map(descreverMovimentacao),
    },
  });
}

module.exports = { listar, obter, criar, editar, alterarStatus, dashboard, descreverMovimentacao, STATUS_UNIDADE };
