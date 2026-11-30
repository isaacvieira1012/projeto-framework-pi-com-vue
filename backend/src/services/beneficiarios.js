// Regras do módulo beneficiários (SPEC-beneficiarios.md).
// Toda saída passa por apresentar(): o CPF só sai completo para o admin (RNF10, SPEC.md §7.7).
const { comTransacao, pool } = require('../config/database');
const { Validador, validarId, juntarValidacoes, dataDeHoje } = require('../utils/validacao');
const { lerPaginacao, montarPaginacao } = require('../utils/paginacao');
const { lerPeriodo } = require('../utils/periodo');
const { normalizarCpf, validarCpf, mascararCpf } = require('../utils/cpf');
const { registrarAuditoria, calcularDiferencas } = require('../utils/auditoria');
const { montarDashboard } = require('../utils/dashboard');
const { ErroValidacao, ErroConflito, ErroNaoEncontrado, ErroSemPermissao } = require('../utils/erros');
const repo = require('../repositories/beneficiarios');

const STATUS = Object.freeze(['ativo', 'inativo']);
const DATA_MINIMA_NASCIMENTO = '1900-01-01';
const STATUS_PROJETO_QUE_ACEITA_VINCULO = Object.freeze(['pendente', 'em_andamento']);

// ---------------------------------------------------------------------------------------------
// Apresentação

/** Idade em anos completos na data `hoje`. 29/02 conta o aniversário em 01/03 nos anos não bissextos. */
function calcularIdade(nascimento, hoje = dataDeHoje()) {
  if (!nascimento) return null;
  const [ano, mes, dia] = nascimento.split('-').map(Number);
  const [anoHoje, mesHoje, diaHoje] = hoje.split('-').map(Number);
  const fezAniversario = mesHoje > mes || (mesHoje === mes && diaHoje >= dia);
  return anoHoje - ano - (fezAniversario ? 0 : 1);
}

/** Linha do banco → representação da API, com o CPF mascarado para quem não é admin. */
function apresentar(linha, usuario) {
  if (!linha) return linha;
  const { ativo, ...resto } = linha;
  return {
    ...resto,
    cpf: usuario.perfil === 'admin' ? linha.cpf : mascararCpf(linha.cpf),
    idade: calcularIdade(linha.data_nascimento),
    status: ativo ? 'ativo' : 'inativo',
  };
}

// ---------------------------------------------------------------------------------------------
// Validação

/** Lê o CPF (com ou sem pontuação) e devolve só os 11 dígitos. Ausente → undefined; null/vazio → null. */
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

/** Regras 1 e 2. Na edição, opcional ausente fica undefined (= mantém); null apaga. */
function validarBeneficiario(entrada, { edicao = false } = {}) {
  const v = new Validador(entrada);
  const opcional = (valor) => (edicao ? valor : valor ?? null);
  const dados = {
    nome: v.texto('nome', { obrigatorio: true, max: 120 }),
    data_nascimento: opcional(v.data('data_nascimento', { naoFutura: true, minima: DATA_MINIMA_NASCIMENTO })),
    cpf: opcional(lerCpf(v)),
    contato: opcional(v.texto('contato', { max: 100 })),
  };
  v.verificar();
  return dados;
}

async function garantirCpfUnico(executor, cpf, exceto = null) {
  // A mensagem nunca diz a quem o CPF pertence.
  if (cpf && (await repo.existeCpf(executor, cpf, exceto))) {
    throw new ErroConflito('CPF já cadastrado', { cpf: 'já cadastrado' });
  }
}

// ---------------------------------------------------------------------------------------------
// Consultas

async function listar(query = {}, usuario) {
  const [filtros, paginacao] = juntarValidacoes(() => {
    const v = new Validador(query);
    const status = v.opcao('status', STATUS) ?? 'ativo';
    const lido = {
      nome: v.texto('nome', { max: 120 }),
      ativo: status === 'ativo',
      projeto_id: v.id('projeto_id'),
      cpf: v.texto('cpf', { max: 20 }),
    };
    v.verificar();
    return lido;
  }, () => lerPaginacao(query));

  if (filtros.cpf !== undefined && filtros.cpf !== null) {
    // Busca por CPF só para quem pode ver o CPF completo (SPEC.md §7.7).
    if (usuario.perfil !== 'admin') throw new ErroSemPermissao('Só o admin pode buscar por CPF');
    filtros.cpf = normalizarCpf(filtros.cpf);
  }

  const [linhas, total] = await Promise.all([repo.listar(pool, filtros, paginacao), repo.contar(pool, filtros)]);
  return { dados: linhas.map((linha) => apresentar(linha, usuario)), paginacao: montarPaginacao(paginacao, total) };
}

async function obter(idBruto, usuario) {
  const id = validarId(idBruto);
  const linha = await repo.buscarPorId(pool, id);
  if (!linha) throw new ErroNaoEncontrado('Beneficiário não encontrado');
  return { ...apresentar(linha, usuario), projetos: await repo.listarVinculos(pool, id) };
}

// Rótulos legíveis dos tipos de atendimento (lista fechada da P10), usados no histórico.
const ROTULOS_TIPO_ATENDIMENTO = Object.freeze({
  social: 'Social', psicologico: 'Psicológico', pedagogico: 'Pedagógico', saude: 'Saúde', juridico: 'Jurídico', outro: 'Outro',
});

/**
 * RF27 (regra 6): linha do tempo com atendimentos e frequências, mais recentes primeiro, paginada no banco.
 * Filtros: data_inicio/data_fim e projeto_id. Só leitura.
 */
async function historico(idBruto, query = {}) {
  const [id, projetoId, periodo, paginacao] = juntarValidacoes(
    () => validarId(idBruto),
    () => {
      const v = new Validador(query);
      const valor = v.id('projeto_id');
      v.verificar();
      return valor;
    },
    () => lerPeriodo(query),
    () => lerPaginacao(query),
  );
  if (!(await repo.buscarPorId(pool, id))) throw new ErroNaoEncontrado('Beneficiário não encontrado');

  const filtros = { projeto_id: projetoId, data_inicio: periodo.data_inicio, data_fim: periodo.data_fim };
  const [linhas, total] = await Promise.all([
    repo.listarHistorico(pool, id, filtros, paginacao),
    repo.contarHistorico(pool, id, filtros),
  ]);
  const dados = linhas.map((linha) => {
    const comum = { tipo: linha.tipo, data: linha.data, id: linha.id, projeto_id: linha.projeto_id, projeto: linha.projeto_nome };
    return linha.tipo === 'atendimento'
      ? { ...comum, descricao: ROTULOS_TIPO_ATENDIMENTO[linha.detalhe] || linha.detalhe, situacao: linha.estado }
      : { ...comum, descricao: linha.detalhe, status: linha.estado };
  });
  return { dados, paginacao: montarPaginacao(paginacao, total) };
}

/** Dashboard (T26). Filtros: período (padrão: mês corrente) e unidade (pela unidade do atendimento). */
async function dashboard(query = {}, usuario) {
  const filtros = lerPeriodo(query, { padraoMesCorrente: true });
  const [totais, series, ultimos] = await Promise.all([
    repo.totaisDashboard(pool, filtros),
    repo.seriesDashboard(pool, filtros),
    repo.ultimosAtendidosDashboard(pool, filtros),
  ]);
  const linhas = ultimos.map((linha) => ({ ...linha, cpf: usuario.perfil === 'admin' ? linha.cpf : mascararCpf(linha.cpf) }));
  return montarDashboard({
    periodo: filtros,
    perfil: usuario.perfil,
    semDados: totais.atendidos === 0 && totais.comFrequencia === 0 && totais.novos === 0,
    kpis: [
      { chave: 'total_ativos', rotulo: 'Beneficiários ativos hoje (todas as unidades)', valor: totais.ativos, unidade_medida: 'pessoas' },
      { chave: 'atendidos_no_periodo', rotulo: 'Beneficiários atendidos no período', valor: totais.atendidos, unidade_medida: 'pessoas' },
      { chave: 'com_frequencia_no_periodo', rotulo: 'Beneficiários com frequência no período', valor: totais.comFrequencia, unidade_medida: 'pessoas' },
      { chave: 'novos_no_periodo', rotulo: 'Novos cadastros no período (todas as unidades)', valor: totais.novos, unidade_medida: 'pessoas' },
    ],
    graficos: [
      { chave: 'por_faixa_etaria', titulo: 'Atendidos por faixa etária', tipo: 'barra', series: series.faixas },
      { chave: 'atendidos_por_mes', titulo: 'Beneficiários atendidos por mês', tipo: 'linha', series: series.porMes },
      { chave: 'por_projeto', titulo: 'Beneficiários vinculados por projeto', tipo: 'barra', series: series.porProjeto },
    ],
    tabela: { colunas: ['nome', 'cpf', 'ultimo_atendimento', 'projeto'], linhas },
    colunasPessoais: ['nome', 'cpf'],
  });
}

// ---------------------------------------------------------------------------------------------
// Escritas

/** Cadastro (operador, supervisor, admin). Com `opcoes.client`, usa a transação do importador (SPEC.md §7.11). */
async function criar(entrada, usuario, opcoes = {}) {
  const dados = validarBeneficiario(entrada);
  return comTransacao(async (client) => {
    await garantirCpfUnico(client, dados.cpf);
    const criado = await repo.inserir(client, dados);
    await registrarAuditoria(client, {
      usuarioId: usuario.id, acao: 'criar', entidade: 'beneficiario', entidadeId: criado.id, detalhes: { depois: criado },
    });
    return apresentar(criado, usuario);
  }, opcoes);
}

/** PUT (supervisor, admin). Regra 4: só o admin mexe no CPF, porque só ele vê o valor completo. */
async function editar(idBruto, entrada, usuario) {
  const enviouCpf = entrada && Object.prototype.hasOwnProperty.call(entrada, 'cpf');
  if (enviouCpf && usuario.perfil !== 'admin') {
    throw new ErroSemPermissao('Só o admin pode alterar o CPF');
  }
  const [id, novos] = juntarValidacoes(() => validarId(idBruto), () => validarBeneficiario(entrada, { edicao: true }));

  return comTransacao(async (client) => {
    const antes = await repo.buscarParaAtualizar(client, id);
    if (!antes) throw new ErroNaoEncontrado('Beneficiário não encontrado');
    const manter = (campo) => (novos[campo] === undefined ? antes[campo] : novos[campo]);
    const dados = {
      nome: novos.nome,
      data_nascimento: manter('data_nascimento'),
      cpf: manter('cpf'),
      contato: manter('contato'),
    };
    if (dados.cpf !== antes.cpf) await garantirCpfUnico(client, dados.cpf, id);
    const depois = await repo.atualizar(client, id, dados);
    const detalhes = calcularDiferencas(antes, depois);
    if (detalhes) {
      await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'editar', entidade: 'beneficiario', entidadeId: id, detalhes });
    }
    return apresentar(depois, usuario);
  });
}

/** PATCH /status: { status: 'ativo' | 'inativo' } → coluna booleana `ativo` (P14). Pedir o atual não grava nada. */
async function alterarStatus(idBruto, entrada, usuario) {
  const [id, status] = juntarValidacoes(() => validarId(idBruto), () => {
    const v = new Validador(entrada);
    const valor = v.opcao('status', STATUS, { obrigatorio: true });
    v.verificar();
    return valor;
  });
  return comTransacao(async (client) => {
    const antes = await repo.buscarParaAtualizar(client, id);
    if (!antes) throw new ErroNaoEncontrado('Beneficiário não encontrado');
    const ativo = status === 'ativo';
    if (antes.ativo === ativo) return apresentar(antes, usuario);
    const depois = await repo.definirAtivo(client, id, ativo);
    await registrarAuditoria(client, {
      usuarioId: usuario.id, acao: 'alterar_status', entidade: 'beneficiario', entidadeId: id,
      detalhes: { antes: { status: antes.ativo ? 'ativo' : 'inativo' }, depois: { status } },
    });
    return apresentar(depois, usuario);
  });
}

// ---------------------------------------------------------------------------------------------
// Vínculo com projeto (regra 7, P1)

/** POST /:id/projetos — { projeto_id, data_entrada }. */
async function vincular(idBruto, entrada, usuario) {
  const [id, pedido] = juntarValidacoes(() => validarId(idBruto), () => {
    const v = new Validador(entrada);
    const lido = { projeto_id: v.id('projeto_id', { obrigatorio: true }), data_entrada: v.data('data_entrada', { obrigatorio: true }) };
    v.verificar();
    return lido;
  });

  return comTransacao(async (client) => {
    const beneficiario = await repo.buscarParaAtualizar(client, id);
    if (!beneficiario) throw new ErroNaoEncontrado('Beneficiário não encontrado');
    if (!beneficiario.ativo) throw new ErroConflito('Beneficiário inativo não pode ser vinculado a projeto');

    const projeto = await repo.buscarProjeto(client, pedido.projeto_id);
    if (!projeto) throw new ErroValidacao('Dados inválidos', { projeto_id: 'projeto não encontrado' });
    if (!STATUS_PROJETO_QUE_ACEITA_VINCULO.includes(projeto.status)) {
      throw new ErroConflito(`Projeto ${projeto.status} não aceita novos vínculos`);
    }
    if (await repo.buscarVinculoAtivo(client, id, projeto.id)) {
      throw new ErroConflito('O beneficiário já está vinculado a este projeto');
    }

    const vinculo = await repo.inserirVinculo(client, { beneficiarioId: id, projetoId: projeto.id, dataEntrada: pedido.data_entrada });
    await registrarAuditoria(client, {
      usuarioId: usuario.id, acao: 'criar', entidade: 'beneficiario_projeto', entidadeId: vinculo.id, detalhes: { depois: vinculo },
    });
    return { ...vinculo, projeto_codigo: projeto.codigo, projeto_nome: projeto.nome };
  });
}

/** PATCH /:id/projetos/:projetoId — { data_saida }: encerra o vínculo ativo (nunca apaga). */
async function encerrarVinculo(idBruto, projetoIdBruto, entrada, usuario) {
  const [id, projetoId, dataSaida] = juntarValidacoes(
    () => validarId(idBruto),
    () => validarId(projetoIdBruto, 'projeto_id'),
    () => {
      const v = new Validador(entrada);
      const valor = v.data('data_saida', { obrigatorio: true });
      v.verificar();
      return valor;
    },
  );

  return comTransacao(async (client) => {
    const vinculo = await repo.buscarVinculoAtivo(client, id, projetoId, { travar: true });
    if (!vinculo) throw new ErroNaoEncontrado('Vínculo ativo não encontrado');
    if (dataSaida < vinculo.data_entrada) {
      throw new ErroValidacao('Dados inválidos', { data_saida: 'não pode ser antes de data_entrada' });
    }
    const depois = await repo.encerrarVinculo(client, vinculo.id, dataSaida);
    await registrarAuditoria(client, {
      usuarioId: usuario.id, acao: 'editar', entidade: 'beneficiario_projeto', entidadeId: vinculo.id,
      detalhes: calcularDiferencas(vinculo, depois),
    });
    return depois;
  });
}

// ---------------------------------------------------------------------------------------------
// Resumo para a tela de Beneficiários do front (frontend/src/views/painel/BeneficiariosPage.vue)

const DIAS_PERMITIDOS_MAX = 366;

function somarDiasData(data, dias) {
  const d = new Date(`${data}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/**
 * Percentuais inteiros que somam exatamente 100 (maior resto), para o gráfico de rosca não "sobrar" nem "faltar".
 * Tudo zero → tudo zero (a tela mostra o gráfico vazio, sem valores inventados).
 */
function percentuaisInteiros(valores) {
  const soma = valores.reduce((a, b) => a + b, 0);
  if (soma === 0) return valores.map(() => 0);
  const brutos = valores.map((v) => (v * 100) / soma);
  const base = brutos.map(Math.floor);
  let faltam = 100 - base.reduce((a, b) => a + b, 0);
  const ordem = brutos.map((b, i) => [b - Math.floor(b), i]).sort((a, b) => b[0] - a[0]);
  for (const [, i] of ordem) {
    if (faltam <= 0) break;
    base[i] += 1;
    faltam -= 1;
  }
  return base;
}

/**
 * GET /api/beneficiarios/dashboard?dias=30 — no formato que beneficiarios.js do front consome:
 * { kpis: { total, ativos, inativos }, projetos: [{ nome, percentual }], perfil: { criancas, jovens, adultos }, lista: [...] }.
 * Período: os últimos `dias` dias até hoje (padrão 30), ou data_inicio/data_fim explícitos. unidade_id filtra os projetos.
 */
async function resumoTela(query = {}, usuario) {
  const v = new Validador(query);
  const dias = v.inteiro('dias', { min: 1, max: DIAS_PERMITIDOS_MAX }) ?? 30;
  v.verificar('Filtro de período inválido');
  const periodo = lerPeriodo(query);
  const hoje = dataDeHoje();
  const filtros = {
    data_fim: periodo.data_fim ?? hoje,
    data_inicio: periodo.data_inicio ?? somarDiasData(periodo.data_fim ?? hoje, -(dias - 1)),
    unidade_id: periodo.unidade_id,
  };
  if (filtros.data_inicio > filtros.data_fim) {
    throw new ErroValidacao('Filtro de período inválido', { data_fim: 'não pode ser antes de data_inicio' });
  }

  const [kpis, faixas, porProjeto, movimentados] = await Promise.all([
    repo.contagemPorSituacao(pool),
    repo.perfilEtarioDosAtivos(pool),
    repo.vinculadosPorProjeto(pool, filtros),
    repo.movimentadosNoPeriodo(pool, filtros),
  ]);

  const somaProjetos = porProjeto.reduce((a, p) => a + p.total, 0);
  const [criancas, jovens, adultos] = percentuaisInteiros([faixas.criancas, faixas.jovens, faixas.adultos]);

  return {
    periodo: filtros,
    atualizado_em: new Date().toISOString(),
    sem_dados: kpis.total === 0,
    kpis,
    projetos: porProjeto.map((p) => ({
      nome: p.nome,
      total: p.total,
      percentual: somaProjetos === 0 ? 0 : Math.round((p.total * 1000) / somaProjetos) / 10,
    })),
    perfil: { criancas, jovens, adultos, totais: faixas },
    lista: movimentados.map((b) => ({
      id: b.id,
      nome: b.nome,
      cpf: usuario.perfil === 'admin' ? b.cpf : mascararCpf(b.cpf),
      projeto: b.projetos || 'Sem projeto',
      status: b.ativo ? 'ativo' : 'inativo',
    })),
  };
}

module.exports = {
  listar,
  obter,
  historico,
  dashboard,
  resumoTela,
  percentuaisInteiros,
  criar,
  editar,
  alterarStatus,
  vincular,
  encerrarVinculo,
  validarBeneficiario,
  calcularIdade,
  apresentar,
  estaVinculado: repo.estaVinculado,
};
