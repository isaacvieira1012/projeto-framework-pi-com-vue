// Regras do módulo refeições (SPEC-refeicoes.md). RF07 registrar, RF08/RF09 consultar e filtrar,
// RF10 corrigir conforme permissão, RF11 painel. Refeição não tem status: erro se corrige (PUT), não se apaga.
const { comTransacao, pool } = require('../config/database');
const { Validador, validarId, juntarValidacoes, dataDeHoje } = require('../utils/validacao');
const { lerPaginacao, montarPaginacao } = require('../utils/paginacao');
const { lerPeriodo } = require('../utils/periodo');
const { registrarAuditoria, calcularDiferencas } = require('../utils/auditoria');
const { montarDashboard } = require('../utils/dashboard');
const { ErroValidacao, ErroConflito, ErroNaoEncontrado } = require('../utils/erros');
const repo = require('../repositories/refeicoes');
const repoAuditoria = require('../repositories/auditoria');

const TIPOS = Object.freeze(['cafe_da_manha', 'almoco', 'lanche', 'jantar']); // P18
const GESTAO = Object.freeze(['admin', 'supervisor']);
const CAMPOS = ['unidade_id', 'responsavel_id', 'data', 'tipo_refeicao', 'quantidade_servida', 'beneficiarios_atendidos', 'desperdicio_kg', 'producao_kg'];

/** Regras 1 a 3. Na correção, opcional ausente fica undefined (= mantém); null apaga. */
function validarRefeicao(entrada, { correcao = false } = {}) {
  const v = new Validador(entrada);
  const opcional = (valor) => (correcao ? valor : valor ?? null);
  const dados = {
    unidade_id: v.id('unidade_id', { obrigatorio: true }),
    responsavel_id: v.id('responsavel_id'),
    data: v.data('data', { obrigatorio: true, naoFutura: true }),
    tipo_refeicao: v.opcao('tipo_refeicao', TIPOS, { obrigatorio: true }),
    quantidade_servida: v.inteiro('quantidade_servida', { obrigatorio: true, min: 1 }),
    beneficiarios_atendidos: opcional(v.inteiro('beneficiarios_atendidos', { min: 0 })),
    desperdicio_kg: opcional(v.decimal('desperdicio_kg', { min: 0, max: 999999.99, casas: 2 })),
    producao_kg: opcional(v.decimal('producao_kg', { min: 0.01, max: 999999.99, casas: 2 })),
  };
  v.verificar();
  return dados;
}

/** Migration 018: o desperdício não pode passar da produção (vale depois de juntar com o registro atual). */
function validarDesperdicio({ desperdicio_kg: desperdicio, producao_kg: producao }) {
  if (desperdicio === null || desperdicio === undefined || producao === null || producao === undefined) return;
  if (Number(desperdicio) > Number(producao)) {
    throw new ErroValidacao('Dados inválidos', { desperdicio_kg: 'não pode ser maior que producao_kg' });
  }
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
  if (await repo.existeRegistro(executor, dados, atual ? atual.id : null)) {
    throw new ErroConflito('Refeição já registrada para esta unidade, data e tipo; corrija o registro existente');
  }
}

function definirResponsavel(pedido, usuario, atual = null) {
  if (!GESTAO.includes(usuario.perfil) || pedido === undefined || pedido === null) return atual ? atual.responsavel_id : usuario.id;
  return pedido;
}

async function listar(query = {}) {
  const [filtros, periodo, paginacao] = juntarValidacoes(() => {
    const v = new Validador(query);
    const lido = { tipo_refeicao: v.opcao('tipo_refeicao', TIPOS), responsavel_id: v.id('responsavel_id') };
    v.verificar();
    return lido;
  }, () => lerPeriodo(query), () => lerPaginacao(query));
  const criterios = { ...filtros, ...periodo };
  const [dados, total] = await Promise.all([repo.listar(pool, criterios, paginacao), repo.contar(pool, criterios)]);
  return { dados, paginacao: montarPaginacao(paginacao, total) };
}

async function obter(idBruto, usuario) {
  const id = validarId(idBruto);
  const refeicao = await repo.buscarPorId(pool, id);
  if (!refeicao) throw new ErroNaoEncontrado('Refeição não encontrada');
  const bruto = await repoAuditoria.listarDaEntidade(pool, 'refeicao', id, ['corrigir']);
  const correcoes = usuario && usuario.perfil === 'visualizador'
    ? bruto.map(({ usuario_id: _id, usuario_nome: _nome, ...resto }) => resto)
    : bruto;
  return { ...refeicao, correcoes };
}

/** RF07. Com `opcoes.client`, usa a transação do importador (SPEC.md §7.11). */
async function criar(entrada, usuario, opcoes = {}) {
  const pedido = validarRefeicao(entrada);
  const dados = { ...pedido, responsavel_id: definirResponsavel(pedido.responsavel_id, usuario) };
  validarDesperdicio(dados);
  return comTransacao(async (client) => {
    await validarReferencias(client, dados);
    const id = await repo.inserir(client, dados);
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'criar', entidade: 'refeicao', entidadeId: id, detalhes: { depois: dados } });
    return repo.buscarPorId(client, id);
  }, opcoes);
}

/** RF10: correção por supervisor ou admin, com antes/depois na auditoria. */
async function corrigir(idBruto, entrada, usuario) {
  const [id, pedido] = juntarValidacoes(() => validarId(idBruto), () => validarRefeicao(entrada, { correcao: true }));
  return comTransacao(async (client) => {
    if (!(await repo.travar(client, id))) throw new ErroNaoEncontrado('Refeição não encontrada');
    const atual = await repo.buscarPorId(client, id);
    const manter = (campo) => (pedido[campo] === undefined ? atual[campo] : pedido[campo]);
    const dados = {
      ...pedido,
      beneficiarios_atendidos: manter('beneficiarios_atendidos'),
      desperdicio_kg: manter('desperdicio_kg'),
      producao_kg: manter('producao_kg'),
      responsavel_id: definirResponsavel(pedido.responsavel_id, usuario, atual),
    };
    validarDesperdicio(dados);
    await validarReferencias(client, dados, atual);
    const antes = Object.fromEntries(CAMPOS.map((campo) => [campo, atual[campo]]));
    const detalhes = calcularDiferencas(antes, dados, CAMPOS);
    if (!detalhes) return atual;
    await repo.atualizar(client, id, dados);
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'corrigir', entidade: 'refeicao', entidadeId: id, detalhes });
    return repo.buscarPorId(client, id);
  });
}

async function dashboard(query = {}, usuario) {
  const filtros = lerPeriodo(query, { padraoMesCorrente: true });
  const [{ totais, porMes, porTipo, recentes }, evolucao] = await Promise.all([
    repo.dashboard(pool, filtros),
    repo.evolucaoMensal(pool, { ...filtros, data_fim: filtros.data_fim || dataDeHoje() }),
  ]);
  return montarDashboard({
    periodo: filtros,
    perfil: usuario.perfil,
    semDados: totais.registros === 0,
    kpis: [
      { chave: 'refeicoes_servidas', rotulo: 'Refeições servidas', valor: totais.servidas, unidade_medida: 'refeições' },
      { chave: 'media_por_dia', rotulo: 'Média por dia com registro', valor: totais.media_por_dia, unidade_medida: 'refeições/dia' },
      { chave: 'beneficiarios_atendidos', rotulo: 'Beneficiários atendidos (só registros com o campo informado)', valor: totais.beneficiarios, unidade_medida: 'pessoas' },
      { chave: 'desperdicio_kg', rotulo: 'Desperdício (só registros com o campo informado)', valor: totais.desperdicio, unidade_medida: 'kg' },
      {
        chave: 'desperdicio_percentual',
        rotulo: 'Desperdício sobre a produção (só registros com desperdício e produção informados)',
        valor: totais.desperdicio_percentual,
        unidade_medida: '%',
      },
    ],
    graficos: [
      { chave: 'por_mes', titulo: 'Refeições por mês', tipo: 'barra', series: porMes },
      { chave: 'por_tipo', titulo: 'Refeições por tipo', tipo: 'pizza', series: porTipo },
      { chave: 'evolucao', titulo: 'Evolução de refeições servidas (6 meses)', tipo: 'linha', series: evolucao },
    ],
    tabela: {
      colunas: ['data', 'unidade', 'tipo_refeicao', 'quantidade_servida', 'beneficiarios_atendidos', 'desperdicio_kg', 'responsavel'],
      linhas: recentes,
    },
  });
}

module.exports = { listar, obter, criar, corrigir, dashboard, validarRefeicao, TIPOS };
