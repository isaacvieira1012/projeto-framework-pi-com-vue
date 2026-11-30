// Regras do módulo voluntarios (SPEC-voluntarios.md). RF39 cadastrar, RF40 registrar participação,
// RF41 consultar, RF42 histórico, RF43 filtros; dashboard. CPF com as mesmas regras do beneficiário (SPEC.md §7.7).
const { comTransacao, pool } = require('../config/database');
const { Validador, validarId, juntarValidacoes, dataDeHoje } = require('../utils/validacao');
const { lerPaginacao, montarPaginacao } = require('../utils/paginacao');
const { lerPeriodo } = require('../utils/periodo');
const { registrarAuditoria, calcularDiferencas } = require('../utils/auditoria');
const { montarDashboard } = require('../utils/dashboard');
const { normalizarCpf, validarCpf, mascararCpf } = require('../utils/cpf');
const { ErroValidacao, ErroConflito, ErroNaoEncontrado, ErroSemPermissao } = require('../utils/erros');
const repo = require('../repositories/voluntarios');

const SITUACOES = Object.freeze(['ativo', 'inativo', 'em_validacao']);

/** CPF mascarado para quem não é admin. */
function apresentar(linha, usuario) {
  if (!linha) return linha;
  return { ...linha, cpf: usuario.perfil === 'admin' ? linha.cpf : mascararCpf(linha.cpf) };
}

// ---------------------------------------------------------------------------------------------
// Validação

function lerCpf(v) {
  const bruto = v.texto('cpf', { max: 20 });
  if (bruto === undefined || bruto === null) return bruto;
  const cpf = normalizarCpf(bruto);
  if (!validarCpf(cpf)) {
    v.erro('cpf', 'CPF inválido');
    return undefined;
  }
  return cpf;
}

/** Regras 1 e 2. Na edição, opcional ausente fica undefined (mantém); null apaga. */
function validarVoluntario(entrada, { edicao = false } = {}) {
  const v = new Validador(entrada);
  const opcional = (valor) => (edicao ? valor : valor ?? null);
  const dados = {
    nome: v.texto('nome', { obrigatorio: true, max: 120 }),
    cpf: opcional(lerCpf(v)),
    telefone: opcional(v.texto('telefone', { max: 20 })),
    email: opcional(v.email('email', { max: 150 })),
    area_atuacao: opcional(v.texto('area_atuacao', { max: 80 })),
    disponibilidade: opcional(v.texto('disponibilidade', { max: 120 })),
  };
  v.verificar();
  return dados;
}

async function garantirCpfUnico(executor, cpf, exceto = null) {
  // A mensagem nunca diz a quem o CPF pertence.
  if (cpf && (await repo.existeCpf(executor, cpf, exceto))) throw new ErroConflito('CPF já cadastrado', { cpf: 'já cadastrado' });
}

// ---------------------------------------------------------------------------------------------
// Consultas (RF41, RF43)

async function listar(query = {}, usuario) {
  const [filtros, periodo, paginacao] = juntarValidacoes(() => {
    const v = new Validador(query);
    const lido = {
      nome: v.texto('nome', { max: 120 }),
      area_atuacao: v.texto('area_atuacao', { max: 80 }),
      situacao: v.opcao('situacao', SITUACOES),
      projeto_id: v.id('projeto_id'),
      atividade_id: v.id('atividade_id'),
      cpf: v.texto('cpf', { max: 20 }),
      ordenar: v.opcao('ordenar', Object.keys(repo.ORDENACOES)),
    };
    v.verificar();
    return lido;
  }, () => lerPeriodo(query), () => lerPaginacao(query));
  if (filtros.cpf !== undefined && filtros.cpf !== null) {
    if (usuario.perfil !== 'admin') throw new ErroSemPermissao('Só o admin pode buscar por CPF');
    filtros.cpf = normalizarCpf(filtros.cpf);
  }
  const { ordenar, ...demais } = filtros;
  const criterios = { ...demais, data_inicio: periodo.data_inicio, data_fim: periodo.data_fim };
  const [linhas, total] = await Promise.all([repo.listar(pool, criterios, { ...paginacao, ordenar }), repo.contar(pool, criterios)]);
  return { dados: linhas.map((linha) => apresentar(linha, usuario)), paginacao: montarPaginacao(paginacao, total) };
}

async function obter(idBruto, usuario) {
  const id = validarId(idBruto);
  const linha = await repo.buscarPorId(pool, id);
  if (!linha) throw new ErroNaoEncontrado('Voluntário não encontrado');
  return { ...apresentar(linha, usuario), ...(await repo.resumo(pool, id)) };
}

/** RF42: participações do voluntário, mais recentes primeiro. Filtros: período e projeto. */
async function listarParticipacoes(idBruto, query = {}) {
  const [id, projetoId, periodo, paginacao] = juntarValidacoes(() => validarId(idBruto), () => {
    const v = new Validador(query);
    const valor = v.id('projeto_id');
    v.verificar();
    return valor;
  }, () => lerPeriodo(query), () => lerPaginacao(query));
  if (!(await repo.buscarPorId(pool, id))) throw new ErroNaoEncontrado('Voluntário não encontrado');
  const filtros = { projeto_id: projetoId, data_inicio: periodo.data_inicio, data_fim: periodo.data_fim };
  const [dados, total] = await Promise.all([repo.listarParticipacoes(pool, id, filtros, paginacao), repo.contarParticipacoes(pool, id, filtros)]);
  return { dados, paginacao: montarPaginacao(paginacao, total) };
}

// ---------------------------------------------------------------------------------------------
// Escritas

/** RF39. Começa em validação (VO1). Com `opcoes.client`, usa a transação do importador (SPEC.md §7.11). */
async function criar(entrada, usuario, opcoes = {}) {
  const dados = { ...validarVoluntario(entrada), situacao: 'em_validacao', data_cadastro: dataDeHoje() };
  return comTransacao(async (client) => {
    await garantirCpfUnico(client, dados.cpf);
    const id = await repo.inserir(client, dados);
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'criar', entidade: 'voluntario', entidadeId: id, detalhes: { depois: dados } });
    return apresentar(await repo.buscarPorId(client, id), usuario);
  }, opcoes);
}

const CAMPOS = ['nome', 'cpf', 'telefone', 'email', 'area_atuacao', 'disponibilidade'];

/** PUT (supervisor, admin). Só o admin mexe no CPF, porque só ele vê o valor completo. */
async function editar(idBruto, entrada, usuario) {
  const enviouCpf = entrada && Object.prototype.hasOwnProperty.call(entrada, 'cpf');
  if (enviouCpf && usuario.perfil !== 'admin') throw new ErroSemPermissao('Só o admin pode alterar o CPF');
  const [id, novos] = juntarValidacoes(() => validarId(idBruto), () => validarVoluntario(entrada, { edicao: true }));
  return comTransacao(async (client) => {
    const antes = await repo.buscarParaAtualizar(client, id);
    if (!antes) throw new ErroNaoEncontrado('Voluntário não encontrado');
    const dados = Object.fromEntries(CAMPOS.map((campo) => [campo, novos[campo] === undefined ? antes[campo] : novos[campo]]));
    if (dados.cpf !== antes.cpf) await garantirCpfUnico(client, dados.cpf, id);
    const detalhes = calcularDiferencas(antes, dados, CAMPOS);
    if (!detalhes) return apresentar(antes, usuario);
    await repo.atualizar(client, id, dados);
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'editar', entidade: 'voluntario', entidadeId: id, detalhes });
    return apresentar(await repo.buscarPorId(client, id), usuario);
  });
}

async function alterarSituacao(idBruto, entrada, usuario) {
  const [id, situacao] = juntarValidacoes(() => validarId(idBruto), () => {
    const v = new Validador(entrada);
    const valor = v.opcao('situacao', SITUACOES, { obrigatorio: true });
    v.verificar();
    return valor;
  });
  return comTransacao(async (client) => {
    const antes = await repo.buscarParaAtualizar(client, id);
    if (!antes) throw new ErroNaoEncontrado('Voluntário não encontrado');
    if (antes.situacao !== situacao) {
      await repo.atualizarSituacao(client, id, situacao);
      await registrarAuditoria(client, {
        usuarioId: usuario.id, acao: 'alterar_status', entidade: 'voluntario', entidadeId: id,
        detalhes: { antes: { situacao: antes.situacao }, depois: { situacao } },
      });
    }
    return apresentar(await repo.buscarPorId(client, id), usuario);
  });
}

/** Regra 4: participação. A data é a da atividade quando não vier no corpo. */
function validarParticipacao(entrada) {
  const v = new Validador(entrada);
  const dados = {
    atividade_id: v.id('atividade_id', { obrigatorio: true }),
    data: v.data('data', { naoFutura: true }),
    horas: v.decimal('horas', { obrigatorio: true, min: 0.01, max: 24, casas: 2 }),
  };
  v.verificar();
  return dados;
}

async function verificarParticipacao(client, voluntarioId, dados, exceto = null) {
  const atividade = await repo.buscarAtividade(client, dados.atividade_id);
  if (!atividade) throw new ErroValidacao('Dados inválidos', { atividade_id: 'atividade não encontrada' });
  if (atividade.projeto_status === 'cancelado') throw new ErroConflito('O projeto da atividade está cancelado', { atividade_id: 'projeto cancelado' });
  const data = dados.data ?? atividade.data;
  const campos = {};
  if (data !== atividade.data) campos.data = `deve ser a data da atividade (${atividade.data})`;
  else if (data > dataDeHoje()) campos.data = 'a atividade ainda não aconteceu';
  if (Object.keys(campos).length > 0) throw new ErroValidacao('Dados inválidos', campos);
  if (await repo.existeParticipacao(client, voluntarioId, dados.atividade_id, exceto)) {
    throw new ErroConflito('A participação do voluntário nesta atividade já foi registrada', { atividade_id: 'já registrada' });
  }
  return { ...dados, data };
}

/** RF40. Só voluntário ativo recebe participação nova (regra 3). */
async function registrarParticipacao(idBruto, entrada, usuario) {
  const [id, pedido] = juntarValidacoes(() => validarId(idBruto), () => validarParticipacao(entrada));
  return comTransacao(async (client) => {
    const voluntario = await repo.buscarParaAtualizar(client, id);
    if (!voluntario) throw new ErroNaoEncontrado('Voluntário não encontrado');
    if (voluntario.situacao !== 'ativo') throw new ErroConflito('Só voluntário ativo recebe participação', { situacao: voluntario.situacao });
    const dados = await verificarParticipacao(client, id, pedido);
    const participacaoId = await repo.inserirParticipacao(client, { ...dados, voluntario_id: id });
    await registrarAuditoria(client, {
      usuarioId: usuario.id, acao: 'criar', entidade: 'participacao_voluntario', entidadeId: participacaoId, detalhes: { depois: { ...dados, voluntario_id: id } },
    });
    return repo.buscarParticipacao(client, participacaoId);
  });
}

async function corrigirParticipacao(idBruto, participacaoBruto, entrada, usuario) {
  const [id, participacaoId, pedido] = juntarValidacoes(
    () => validarId(idBruto), () => validarId(participacaoBruto, 'participacaoId'), () => validarParticipacao(entrada),
  );
  return comTransacao(async (client) => {
    if (!(await repo.buscarParaAtualizar(client, id))) throw new ErroNaoEncontrado('Voluntário não encontrado');
    const atual = await repo.buscarParticipacao(client, participacaoId);
    if (!atual || atual.voluntario_id !== id) throw new ErroNaoEncontrado('Participação não encontrada');
    const dados = await verificarParticipacao(client, id, pedido, participacaoId);
    const campos = ['atividade_id', 'data', 'horas'];
    const detalhes = calcularDiferencas(atual, dados, campos);
    if (!detalhes) return atual;
    await repo.atualizarParticipacao(client, participacaoId, dados);
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'corrigir', entidade: 'participacao_voluntario', entidadeId: participacaoId, detalhes });
    return repo.buscarParticipacao(client, participacaoId);
  });
}

// ---------------------------------------------------------------------------------------------
// Dashboard

async function dashboard(query = {}, usuario) {
  const filtros = lerPeriodo(query, { padraoMesCorrente: true });
  const [{ cadastro, totais, porMes, porProjeto, porArea, ranking }, ativosPorMes] = await Promise.all([
    repo.dashboard(pool, filtros),
    repo.ativosPorMes(pool, filtros.data_fim || dataDeHoje()),
  ]);
  return montarDashboard({
    periodo: filtros,
    perfil: usuario.perfil,
    semDados: totais.registros === 0,
    kpis: [
      { chave: 'voluntarios_ativos', rotulo: 'Voluntários ativos', valor: cadastro.ativos, unidade_medida: 'pessoas' },
      { chave: 'em_validacao', rotulo: 'Em validação', valor: cadastro.em_validacao, unidade_medida: 'pessoas' },
      { chave: 'participantes_no_periodo', rotulo: 'Voluntários que atuaram no período', valor: totais.participantes, unidade_medida: 'pessoas' },
      { chave: 'horas_no_periodo', rotulo: 'Horas de voluntariado', valor: totais.horas, unidade_medida: 'horas' },
      { chave: 'total_voluntarios', rotulo: 'Voluntários cadastrados', valor: cadastro.total, unidade_medida: 'pessoas' },
      { chave: 'inativos', rotulo: 'Inativos', valor: cadastro.inativos, unidade_medida: 'pessoas' },
    ],
    graficos: [
      { chave: 'horas_por_mes', titulo: 'Horas por mês', tipo: 'barra', series: porMes },
      { chave: 'horas_por_projeto', titulo: 'Horas por projeto', tipo: 'barra', series: porProjeto },
      { chave: 'por_area_atuacao', titulo: 'Voluntários ativos por área', tipo: 'pizza', series: porArea },
      { chave: 'ativos_por_mes', titulo: 'Evolução de voluntários ativos', tipo: 'barra', series: cadastro.total === 0 ? [] : ativosPorMes },
    ],
    tabela: { colunas: ['nome', 'area', 'horas', 'participacoes'], linhas: ranking },
    colunasPessoais: ['nome'],
  });
}

module.exports = {
  listar, obter, listarParticipacoes, criar, editar, alterarSituacao, registrarParticipacao, corrigirParticipacao, dashboard,
  validarVoluntario, validarParticipacao, SITUACOES,
};
