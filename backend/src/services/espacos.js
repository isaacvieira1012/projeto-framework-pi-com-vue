// Regras do módulo espacos (SPEC-espacos.md). RF49 cadastrar espaços, RF50 registrar utilização,
// RNF19 organização por tipo, situação e unidade; dashboard (RF13).
const { comTransacao, pool } = require('../config/database');
const { Validador, validarId, juntarValidacoes, dataDeHoje } = require('../utils/validacao');
const { lerPaginacao, montarPaginacao } = require('../utils/paginacao');
const { lerPeriodo, limitesDoMes } = require('../utils/periodo');
const { registrarAuditoria, calcularDiferencas } = require('../utils/auditoria');
const { montarDashboard } = require('../utils/dashboard');
const { ErroValidacao, ErroConflito, ErroNaoEncontrado, ErroSemPermissao } = require('../utils/erros');
const repo = require('../repositories/espacos');

const TIPOS = Object.freeze(['sala', 'auditorio', 'quadra', 'cozinha', 'refeitorio', 'outro']);
const SITUACOES = Object.freeze(['disponivel', 'em_manutencao', 'inativo']);
const STATUS = Object.freeze(['confirmada', 'realizada', 'cancelada']);
const TRANSICOES = Object.freeze({ confirmada: ['realizada', 'cancelada'], realizada: [], cancelada: [] });
const GESTAO = Object.freeze(['admin', 'supervisor']);

function falhar(campos) {
  if (Object.keys(campos).length > 0) throw new ErroValidacao('Dados inválidos', campos);
}

/** Regra 2: o fim precisa vir depois do início (14–16 e 16–18 não conflitam). */
function horariosSobrepoem(a, b) {
  return a.hora_inicio < b.hora_fim && b.hora_inicio < a.hora_fim;
}

// ---------------------------------------------------------------------------------------------
// Espaços (RF49)

/** Regra 1. Na edição, opcional ausente fica undefined (mantém o valor atual); null limpa. */
function validarEspaco(entrada, { edicao = false } = {}) {
  const v = new Validador(entrada);
  const opcional = (valor) => (edicao ? valor : valor ?? null);
  const dados = {
    unidade_id: v.id('unidade_id', { obrigatorio: true }),
    nome: v.texto('nome', { obrigatorio: true, max: 100 }),
    tipo: v.opcao('tipo', TIPOS, { obrigatorio: true }),
    capacidade: opcional(v.inteiro('capacidade', { min: 1 })),
    descricao: opcional(v.texto('descricao', { max: 255 })),
  };
  v.verificar();
  return dados;
}

async function validarUnidade(executor, unidadeId) {
  const unidade = await repo.buscarUnidade(executor, unidadeId);
  if (!unidade) falhar({ unidade_id: 'unidade não encontrada' });
  if (unidade.status === 'inativa') falhar({ unidade_id: 'unidade inativa' });
}

async function listar(query = {}) {
  const [filtros, paginacao] = juntarValidacoes(() => {
    const v = new Validador(query);
    const lido = {
      unidade_id: v.id('unidade_id'),
      tipo: v.opcao('tipo', TIPOS),
      situacao: v.opcao('situacao', SITUACOES),
      nome: v.texto('nome', { max: 100 }),
      capacidade_minima: v.inteiro('capacidade_minima', { min: 1 }),
    };
    v.verificar();
    return lido;
  }, () => lerPaginacao(query));
  const [dados, total] = await Promise.all([repo.listar(pool, filtros, paginacao), repo.contar(pool, filtros)]);
  return { dados, paginacao: montarPaginacao(paginacao, total) };
}

async function obter(idBruto) {
  const id = validarId(idBruto);
  const espaco = await repo.buscarPorId(pool, id);
  if (!espaco) throw new ErroNaoEncontrado('Espaço não encontrado');
  const proximas_reservas = await repo.proximasReservas(pool, id, dataDeHoje());
  return { ...espaco, proximas_reservas };
}

async function criar(entrada, usuario, opcoes = {}) {
  const dados = { ...validarEspaco(entrada), situacao: 'disponivel' };
  return comTransacao(async (client) => {
    await validarUnidade(client, dados.unidade_id);
    if (await repo.existeNome(client, dados.unidade_id, dados.nome)) {
      throw new ErroConflito('Já existe um espaço com esse nome nesta unidade', { nome: 'já usado nesta unidade' });
    }
    const id = await repo.inserir(client, dados);
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'criar', entidade: 'espaco', entidadeId: id, detalhes: { depois: dados } });
    return repo.buscarPorId(client, id);
  }, opcoes);
}

const CAMPOS_ESPACO = ['unidade_id', 'nome', 'tipo', 'capacidade', 'descricao'];

async function editar(idBruto, entrada, usuario) {
  const [id, pedido] = juntarValidacoes(() => validarId(idBruto), () => validarEspaco(entrada, { edicao: true }));
  return comTransacao(async (client) => {
    if (!(await repo.travar(client, id))) throw new ErroNaoEncontrado('Espaço não encontrado');
    const atual = await repo.buscarPorId(client, id);
    const dados = Object.fromEntries(CAMPOS_ESPACO.map((campo) => [campo, pedido[campo] === undefined ? atual[campo] : pedido[campo]]));

    if (dados.unidade_id !== atual.unidade_id) {
      await validarUnidade(client, dados.unidade_id);
      if (await repo.temVinculos(client, id)) {
        throw new ErroConflito('O espaço tem bens ou utilizações e não pode mudar de unidade', { unidade_id: 'espaço com bens ou utilizações' });
      }
    }
    if (await repo.existeNome(client, dados.unidade_id, dados.nome, id)) {
      throw new ErroConflito('Já existe um espaço com esse nome nesta unidade', { nome: 'já usado nesta unidade' });
    }

    const antes = Object.fromEntries(CAMPOS_ESPACO.map((campo) => [campo, atual[campo]]));
    const detalhes = calcularDiferencas(antes, dados, CAMPOS_ESPACO);
    if (!detalhes) return atual;
    await repo.atualizar(client, id, dados);
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'editar', entidade: 'espaco', entidadeId: id, detalhes });
    return repo.buscarPorId(client, id);
  });
}

async function alterarSituacao(idBruto, entrada, usuario) {
  const [id, situacao] = juntarValidacoes(() => validarId(idBruto), () => {
    const v = new Validador(entrada);
    const lido = v.opcao('situacao', SITUACOES, { obrigatorio: true });
    v.verificar();
    return lido;
  });
  return comTransacao(async (client) => {
    if (!(await repo.travar(client, id))) throw new ErroNaoEncontrado('Espaço não encontrado');
    const atual = await repo.buscarPorId(client, id);
    if (atual.situacao === situacao) return atual;
    await repo.atualizarSituacao(client, id, situacao);
    await registrarAuditoria(client, {
      usuarioId: usuario.id, acao: 'alterar_status', entidade: 'espaco', entidadeId: id,
      detalhes: { antes: { situacao: atual.situacao }, depois: { situacao } },
    });
    return repo.buscarPorId(client, id);
  });
}

// ---------------------------------------------------------------------------------------------
// Utilizações (RF50)

/** Regra 2. Na correção, opcional ausente fica undefined (mantém o valor atual). */
function validarUtilizacao(entrada, { edicao = false } = {}) {
  const v = new Validador(entrada);
  const opcional = (valor) => (edicao ? valor : valor ?? null);
  const dados = {
    data: v.data('data', { obrigatorio: true }),
    hora_inicio: v.hora('hora_inicio', { obrigatorio: true }),
    hora_fim: v.hora('hora_fim', { obrigatorio: true }),
    projeto_id: opcional(v.id('projeto_id')),
    atividade: opcional(v.texto('atividade', { max: 150 })),
    qtd_participantes: opcional(v.inteiro('qtd_participantes', { min: 0 })),
    responsavel_id: v.id('responsavel_id'),
  };
  if (!edicao) dados.status = v.opcao('status', ['confirmada', 'realizada']) ?? 'confirmada';
  if (typeof dados.hora_inicio === 'string' && typeof dados.hora_fim === 'string' && dados.hora_fim <= dados.hora_inicio) {
    v.erro('hora_fim', 'deve ser depois de hora_inicio');
  }
  v.verificar();
  return dados;
}

function definirResponsavel(pedido, usuario, atual = null) {
  if (!GESTAO.includes(usuario.perfil) || pedido === undefined || pedido === null) return atual ? atual.responsavel_id : usuario.id;
  return pedido;
}

/** Regras 2, 4 e 5: capacidade, data de uma utilização realizada, referências e conflito de horário. */
async function verificarUtilizacao(client, espaco, dados, atual = null) {
  const campos = {};
  if (dados.status === 'realizada' && dados.data > dataDeHoje()) campos.data = 'utilização com data futura não pode estar realizada';
  if (espaco.capacidade && dados.qtd_participantes > espaco.capacidade) {
    campos.qtd_participantes = `acima da capacidade do espaço (${espaco.capacidade})`;
  }
  if (dados.projeto_id && (!atual || dados.projeto_id !== atual.projeto_id)) {
    const projeto = await repo.buscarProjeto(client, dados.projeto_id);
    if (!projeto) campos.projeto_id = 'projeto não encontrado';
    else if (projeto.status === 'cancelado') campos.projeto_id = 'projeto cancelado';
    else if (projeto.unidade_id !== espaco.unidade_id) campos.projeto_id = 'projeto pertence a outra unidade';
  }
  if (!atual || dados.responsavel_id !== atual.responsavel_id) {
    const responsavel = await repo.buscarUsuario(client, dados.responsavel_id);
    if (!responsavel || responsavel.status !== 'ativo') campos.responsavel_id = 'usuário não encontrado ou inativo';
  }
  falhar(campos);

  const conflito = await repo.buscarConflito(client, { espaco_id: espaco.id, ...dados }, atual ? atual.id : null);
  if (conflito) {
    const descricao = `${conflito.hora_inicio}–${conflito.hora_fim}${conflito.atividade ? ` (${conflito.atividade})` : ''}`;
    throw new ErroConflito(`O espaço já está reservado nesse horário: ${descricao}`, { hora_inicio: `conflita com a reserva ${conflito.id}` });
  }
}

/** Reservas (tela Reservas e agenda de um espaço): filtros espaco_id, unidade_id, responsavel_id, status e período. */
async function listarReservas(query = {}) {
  const [filtros, periodo, paginacao] = juntarValidacoes(() => {
    const v = new Validador(query);
    const lido = {
      espaco_id: v.id('espaco_id'),
      responsavel_id: v.id('responsavel_id'),
      status: v.opcao('status', STATUS),
    };
    v.verificar();
    return lido;
  }, () => lerPeriodo(query), () => lerPaginacao(query));
  const criterios = { ...filtros, ...periodo };
  const [dados, total] = await Promise.all([repo.listarUtilizacoes(pool, criterios, paginacao), repo.contarUtilizacoes(pool, criterios)]);
  return { dados, paginacao: montarPaginacao(paginacao, total) };
}

/** RF50. A checagem de conflito e a inserção rodam com a linha do espaço travada (regra 4). */
async function criarUtilizacao(idBruto, entrada, usuario, opcoes = {}) {
  const [espacoId, pedido] = juntarValidacoes(() => validarId(idBruto), () => validarUtilizacao(entrada));
  const dados = { ...pedido, espaco_id: espacoId, responsavel_id: definirResponsavel(pedido.responsavel_id, usuario) };
  return comTransacao(async (client) => {
    if (!(await repo.travar(client, espacoId))) throw new ErroNaoEncontrado('Espaço não encontrado');
    const espaco = await repo.buscarPorId(client, espacoId);
    if (espaco.situacao !== 'disponivel') throw new ErroConflito('O espaço não está disponível para reservas', { espaco_id: `situação: ${espaco.situacao}` });
    const unidade = await repo.buscarUnidade(client, espaco.unidade_id);
    if (unidade.status !== 'ativa') throw new ErroConflito('A unidade do espaço não está ativa', { espaco_id: `unidade: ${unidade.status}` });
    await verificarUtilizacao(client, espaco, dados);
    const id = await repo.inserirUtilizacao(client, dados);
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'criar', entidade: 'utilizacao_espaco', entidadeId: id, detalhes: { depois: dados } });
    return repo.buscarUtilizacao(client, id);
  }, opcoes);
}

/** Trava o espaço da utilização (serializa com as reservas) e devolve a utilização atual. Regra 6 para o operador. */
async function abrirUtilizacao(client, id, usuario) {
  const espacoId = await repo.buscarEspacoDaUtilizacao(client, id);
  if (!espacoId) throw new ErroNaoEncontrado('Utilização não encontrada');
  await repo.travar(client, espacoId);
  const atual = await repo.buscarUtilizacao(client, id);
  if (!GESTAO.includes(usuario.perfil) && atual.responsavel_id !== usuario.id) {
    throw new ErroSemPermissao('O operador só altera as utilizações de que é responsável');
  }
  return { atual, espaco: await repo.buscarPorId(client, espacoId) };
}

const CAMPOS_UTILIZACAO = ['data', 'hora_inicio', 'hora_fim', 'projeto_id', 'atividade', 'qtd_participantes', 'responsavel_id'];

async function corrigirUtilizacao(idBruto, entrada, usuario) {
  const [id, pedido] = juntarValidacoes(() => validarId(idBruto, 'utilizacaoId'), () => validarUtilizacao(entrada, { edicao: true }));
  return comTransacao(async (client) => {
    const { atual, espaco } = await abrirUtilizacao(client, id, usuario);
    if (atual.status === 'cancelada') throw new ErroConflito('Utilização cancelada não pode ser corrigida');
    const manter = (campo) => (pedido[campo] === undefined ? atual[campo] : pedido[campo]);
    const dados = {
      data: pedido.data,
      hora_inicio: pedido.hora_inicio,
      hora_fim: pedido.hora_fim,
      projeto_id: manter('projeto_id'),
      atividade: manter('atividade'),
      qtd_participantes: manter('qtd_participantes'),
      responsavel_id: definirResponsavel(pedido.responsavel_id, usuario, atual),
      status: atual.status,
    };
    await verificarUtilizacao(client, espaco, dados, atual);

    const antes = Object.fromEntries(CAMPOS_UTILIZACAO.map((campo) => [campo, atual[campo]]));
    const detalhes = calcularDiferencas(antes, dados, CAMPOS_UTILIZACAO);
    if (!detalhes) return atual;
    await repo.atualizarUtilizacao(client, id, dados);
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'corrigir', entidade: 'utilizacao_espaco', entidadeId: id, detalhes });
    return repo.buscarUtilizacao(client, id);
  });
}

/** Regra 5: confirmada → realizada (data ≤ hoje, com participantes) | cancelada; as duas são finais. */
async function alterarStatusUtilizacao(idBruto, entrada, usuario) {
  const [id, pedido] = juntarValidacoes(() => validarId(idBruto, 'utilizacaoId'), () => {
    const v = new Validador(entrada);
    const lido = {
      status: v.opcao('status', STATUS, { obrigatorio: true }),
      qtd_participantes: v.inteiro('qtd_participantes', { min: 0 }),
    };
    v.verificar();
    return lido;
  });
  return comTransacao(async (client) => {
    const { atual, espaco } = await abrirUtilizacao(client, id, usuario);
    if (!TRANSICOES[atual.status].includes(pedido.status)) {
      throw new ErroValidacao('Dados inválidos', { status: `transição não permitida: ${atual.status} → ${pedido.status}` });
    }
    const novo = {
      status: pedido.status,
      qtd_participantes: pedido.qtd_participantes === undefined || pedido.qtd_participantes === null ? atual.qtd_participantes : pedido.qtd_participantes,
    };
    if (novo.status === 'realizada') {
      const campos = {};
      if (atual.data > dataDeHoje()) campos.status = 'utilização com data futura não pode ser marcada como realizada';
      if (novo.qtd_participantes === null) campos.qtd_participantes = 'informe quantas pessoas participaram';
      else if (espaco.capacidade && novo.qtd_participantes > espaco.capacidade) {
        campos.qtd_participantes = `acima da capacidade do espaço (${espaco.capacidade})`;
      }
      falhar(campos);
    }
    await repo.atualizarStatusUtilizacao(client, id, novo);
    const detalhes = calcularDiferencas(
      { status: atual.status, qtd_participantes: atual.qtd_participantes }, novo, ['status', 'qtd_participantes'],
    );
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'alterar_status', entidade: 'utilizacao_espaco', entidadeId: id, detalhes });
    return repo.buscarUtilizacao(client, id);
  });
}

// ---------------------------------------------------------------------------------------------
// Dashboard (RF13, RNF19). Sem taxa de ocupação: não há horário de funcionamento para servir de denominador.

// Base da taxa de ocupação: um espaço fica disponível 10 horas por dia útil (08h–18h, segunda a sexta).
const HORAS_DISPONIVEIS_POR_DIA_UTIL = 10;
const MAX_DIAS_DASHBOARD_ESPACOS = 1830; // até ~5 anos (evita DoS por generate_series com intervalos gigantes)
const DIA_MS = 24 * 60 * 60 * 1000;

function resolverJanelaOcupacao(filtros, hoje) {
  const fim = filtros.data_fim || hoje;
  const inicio = filtros.data_inicio || limitesDoMes(fim).inicio;
  const dias = Math.round((new Date(`${fim}T00:00:00Z`) - new Date(`${inicio}T00:00:00Z`)) / DIA_MS);
  if (dias < 0) {
    throw new ErroValidacao('Filtro de período inválido', { data_fim: 'não pode ser antes de data_inicio' });
  }
  if (dias > MAX_DIAS_DASHBOARD_ESPACOS) {
    throw new ErroValidacao('Filtro de período inválido', {
      data_fim: `o intervalo do painel de espaços não pode ultrapassar ${MAX_DIAS_DASHBOARD_ESPACOS} dias (5 anos)`,
    });
  }
  return { ...filtros, data_inicio: inicio, data_fim: fim };
}

async function dashboard(query = {}, usuario) {
  const filtros = lerPeriodo(query, { padraoMesCorrente: true });
  const hoje = dataDeHoje();
  const janelaOcupacao = resolverJanelaOcupacao(filtros, hoje);
  const [{ espacos, totais, porEspaco, porMes, porTipo, proximas }, tela] = await Promise.all([
    repo.dashboard(pool, filtros, hoje),
    repo.painelTelaEspacos(pool, janelaOcupacao, hoje, HORAS_DISPONIVEIS_POR_DIA_UTIL),
  ]);
  return montarDashboard({
    periodo: filtros,
    perfil: usuario.perfil,
    semDados: totais.registros === 0,
    kpis: [
      { chave: 'espacos_disponiveis', rotulo: 'Espaços disponíveis', valor: espacos.disponiveis, unidade_medida: 'espaços' },
      { chave: 'em_manutencao', rotulo: 'Em manutenção', valor: espacos.em_manutencao, unidade_medida: 'espaços' },
      { chave: 'utilizacoes_no_periodo', rotulo: 'Utilizações no período', valor: totais.utilizacoes, unidade_medida: 'utilizações' },
      { chave: 'horas_de_uso', rotulo: 'Horas de uso', valor: totais.horas, unidade_medida: 'horas' },
      { chave: 'participantes', rotulo: 'Participantes', valor: totais.participantes, unidade_medida: 'pessoas' },
      // Retrato de hoje para os cards da tela Espaços (livres + reservados hoje + em manutenção = total).
      { chave: 'total_espacos', rotulo: 'Total de espaços (sem os inativos)', valor: tela.situacao.total, unidade_medida: 'espaços' },
      { chave: 'reservados_hoje', rotulo: 'Reservados hoje', valor: tela.reservadosHoje, unidade_medida: 'espaços' },
      { chave: 'livres_hoje', rotulo: 'Disponíveis sem reserva hoje', valor: espacos.disponiveis - tela.reservadosHoje, unidade_medida: 'espaços' },
      { chave: 'inativos', rotulo: 'Espaços inativos', valor: tela.situacao.inativos, unidade_medida: 'espaços' },
    ],
    graficos: [
      { chave: 'uso_por_espaco', titulo: 'Horas de uso por espaço', tipo: 'barra', series: porEspaco },
      { chave: 'uso_por_mes', titulo: 'Utilizações por mês', tipo: 'barra', series: porMes },
      { chave: 'por_tipo', titulo: 'Utilizações por tipo de espaço', tipo: 'pizza', series: porTipo },
      { chave: 'espacos_por_tipo', titulo: 'Espaços por tipo', tipo: 'pizza', series: tela.porTipoDeEspaco },
      {
        chave: 'taxa_ocupacao_por_mes',
        titulo: `Taxa de ocupação (horas reservadas ÷ ${HORAS_DISPONIVEIS_POR_DIA_UTIL}h por dia útil)`,
        tipo: 'barra',
        series: tela.situacao.total === 0 ? [] : tela.ocupacao,
      },
    ],
    tabela: { colunas: ['data', 'horario', 'espaco', 'unidade', 'atividade', 'responsavel'], linhas: proximas },
  });
}

module.exports = {
  listar, obter, criar, editar, alterarSituacao,
  listarReservas, criarUtilizacao, corrigirUtilizacao, alterarStatusUtilizacao,
  dashboard, horariosSobrepoem, validarEspaco, validarUtilizacao, TIPOS, SITUACOES, STATUS,
};
