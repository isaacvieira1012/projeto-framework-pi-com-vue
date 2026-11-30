// Regras do módulo patrimônio (SPEC-patrimonio.md). RF45 consultar, RF46 editar, RF47 filtrar, RF48 movimentar.
// A situação e a localização de um bem só mudam por movimentação: toda mudança tem data, motivo e responsável.
const { comTransacao, pool } = require('../config/database');
const { Validador, validarId, juntarValidacoes } = require('../utils/validacao');
const { lerPaginacao, montarPaginacao } = require('../utils/paginacao');
const { registrarAuditoria, calcularDiferencas } = require('../utils/auditoria');
const { montarDashboard } = require('../utils/dashboard');
const { lerPeriodo } = require('../utils/periodo');
const { ErroValidacao, ErroConflito, ErroNaoEncontrado } = require('../utils/erros');
const repo = require('../repositories/patrimonio');

const ESTADOS_CONSERVACAO = Object.freeze(['novo', 'bom', 'regular', 'ruim']);
const SITUACOES = Object.freeze(['em_uso', 'em_manutencao', 'inativo']);
const TIPOS_MOVIMENTACAO = Object.freeze(['transferencia', 'manutencao', 'retorno_manutencao', 'baixa']);

// Regra 4: situação exigida antes de cada tipo de movimentação.
const SITUACAO_EXIGIDA = Object.freeze({
  transferencia: ['em_uso'],
  manutencao: ['em_uso'],
  retorno_manutencao: ['em_manutencao'],
  baixa: ['em_uso', 'em_manutencao'],
});
const MOTIVO_OBRIGATORIO = Object.freeze(['manutencao', 'baixa']);

// ---------------------------------------------------------------------------------------------
// Cadastro

function validarBem(entrada, { edicao = false } = {}) {
  const v = new Validador(entrada);
  const opcional = (valor) => (edicao ? valor : valor ?? null);
  const dados = {
    nome: v.texto('nome', { obrigatorio: true, max: 120 }),
    categoria: opcional(v.texto('categoria', { max: 60 })),
    estado_conservacao: v.opcao('estado_conservacao', ESTADOS_CONSERVACAO, { obrigatorio: true }),
    data_aquisicao: opcional(v.data('data_aquisicao', { naoFutura: true })),
  };
  if (!edicao) {
    const codigo = v.texto('codigo', { obrigatorio: true, max: 30 });
    dados.codigo = codigo ? codigo.toUpperCase() : codigo;
    dados.unidade_id = v.id('unidade_id', { obrigatorio: true });
    dados.espaco_id = v.id('espaco_id') ?? null;
  }
  v.verificar();
  return dados;
}

/** Regra 3 e unidade ativa: unidade existe e não está inativa; o espaço, se vier, é da mesma unidade. */
async function validarLocalizacao(executor, unidadeId, espacoId) {
  const campos = {};
  const unidade = await repo.buscarUnidade(executor, unidadeId);
  if (!unidade) campos.unidade_id = 'unidade não encontrada';
  else if (unidade.status === 'inativa') campos.unidade_id = 'unidade inativa';
  if (espacoId) {
    const espaco = await repo.buscarEspaco(executor, espacoId);
    if (!espaco) campos.espaco_id = 'espaço não encontrado';
    else if (unidade && espaco.unidade_id !== unidade.id) campos.espaco_id = 'o espaço não pertence a esta unidade';
  }
  if (Object.keys(campos).length > 0) throw new ErroValidacao('Dados inválidos', campos);
}

async function listar(query = {}) {
  const [filtros, paginacao] = juntarValidacoes(() => {
    const v = new Validador(query);
    const codigo = v.texto('codigo', { max: 30 });
    const lido = {
      codigo: codigo ? codigo.toUpperCase() : codigo,
      nome: v.texto('nome', { max: 120 }),
      categoria: v.texto('categoria', { max: 60 }),
      estado_conservacao: v.opcao('estado_conservacao', ESTADOS_CONSERVACAO),
      unidade_id: v.id('unidade_id'),
      espaco_id: v.id('espaco_id'),
      situacao: v.opcao('situacao', SITUACOES),
    };
    v.verificar();
    return lido;
  }, () => lerPaginacao(query));
  const [dados, total] = await Promise.all([repo.listar(pool, filtros, paginacao), repo.contar(pool, filtros)]);
  return { dados, paginacao: montarPaginacao(paginacao, total) };
}

async function obter(idBruto) {
  const id = validarId(idBruto);
  const bem = await repo.buscarPorId(pool, id);
  if (!bem) throw new ErroNaoEncontrado('Bem não encontrado');
  const ultimas = await repo.listarMovimentacoes(pool, id, { limit: 5, offset: 0 });
  return { ...bem, movimentacoes: ultimas };
}

/** Cadastro (situação inicial em_uso). Com `opcoes.client`, usa a transação do importador (SPEC.md §7.11). */
async function criar(entrada, usuario, opcoes = {}) {
  const dados = validarBem(entrada);
  return comTransacao(async (client) => {
    await validarLocalizacao(client, dados.unidade_id, dados.espaco_id);
    if (await repo.existeCodigo(client, dados.codigo)) {
      throw new ErroConflito('Já existe um bem com este código', { codigo: 'já cadastrado' });
    }
    const id = await repo.inserir(client, dados);
    const bem = await repo.buscarPorId(client, id);
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'criar', entidade: 'patrimonio', entidadeId: id, detalhes: { depois: bem } });
    return bem;
  }, opcoes);
}

const CAMPOS_EDITAVEIS = ['nome', 'categoria', 'estado_conservacao', 'data_aquisicao'];

/** PUT (RF46): nome, categoria, estado e aquisição. Código, situação e localização são ignorados. */
async function editar(idBruto, entrada, usuario) {
  const [id, novos] = juntarValidacoes(() => validarId(idBruto), () => validarBem(entrada, { edicao: true }));
  return comTransacao(async (client) => {
    if (!(await repo.travar(client, id))) throw new ErroNaoEncontrado('Bem não encontrado');
    const atual = await repo.buscarPorId(client, id);
    const manter = (campo) => (novos[campo] === undefined ? atual[campo] : novos[campo]);
    const dados = { nome: novos.nome, estado_conservacao: novos.estado_conservacao, categoria: manter('categoria'), data_aquisicao: manter('data_aquisicao') };

    // A aquisição não pode ficar depois da primeira movimentação (regra 5, vista pelo outro lado).
    const { primeira } = await repo.datasDasMovimentacoes(client, id);
    if (dados.data_aquisicao && primeira && dados.data_aquisicao > primeira) {
      throw new ErroValidacao('Dados inválidos', { data_aquisicao: `não pode ser depois da primeira movimentação (${primeira})` });
    }

    const antes = Object.fromEntries(CAMPOS_EDITAVEIS.map((campo) => [campo, atual[campo]]));
    const detalhes = calcularDiferencas(antes, dados, CAMPOS_EDITAVEIS);
    if (!detalhes) return atual;
    await repo.atualizarCadastro(client, id, dados);
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'editar', entidade: 'patrimonio', entidadeId: id, detalhes });
    return repo.buscarPorId(client, id);
  });
}

// ---------------------------------------------------------------------------------------------
// Movimentações (RF48)

async function listarMovimentacoes(idBruto, query = {}) {
  const [id, paginacao] = juntarValidacoes(() => validarId(idBruto), () => lerPaginacao(query));
  if (!(await repo.buscarPorId(pool, id))) throw new ErroNaoEncontrado('Bem não encontrado');
  const [dados, total] = await Promise.all([repo.listarMovimentacoes(pool, id, paginacao), repo.contarMovimentacoes(pool, id)]);
  return { dados, paginacao: montarPaginacao(paginacao, total) };
}

function validarMovimentacao(entrada) {
  const v = new Validador(entrada);
  const dados = {
    tipo: v.opcao('tipo', TIPOS_MOVIMENTACAO, { obrigatorio: true }),
    data: v.data('data', { obrigatorio: true, naoFutura: true }),
    motivo: v.texto('motivo', { max: 255 }) ?? null,
    espaco_destino_id: v.id('espaco_destino_id') ?? null,
    estado_conservacao: v.opcao('estado_conservacao', ESTADOS_CONSERVACAO) ?? null,
  };
  if (MOTIVO_OBRIGATORIO.includes(dados.tipo) && !dados.motivo) v.erro('motivo', `obrigatório para ${dados.tipo}`);
  if (dados.tipo === 'transferencia' && !dados.espaco_destino_id) v.erro('espaco_destino_id', 'obrigatório para transferência');
  if (dados.tipo && dados.tipo !== 'transferencia' && dados.espaco_destino_id) v.erro('espaco_destino_id', 'só é aceito em transferência');
  if (dados.tipo && dados.tipo !== 'retorno_manutencao' && dados.estado_conservacao) {
    v.erro('estado_conservacao', 'só é aceito no retorno de manutenção');
  }
  v.verificar();
  return dados;
}

/**
 * POST /:id/movimentacoes — registra a movimentação e aplica o efeito no bem NA MESMA transação,
 * com o bem travado (regra 4). Devolve { movimentacao, bem }.
 */
async function movimentar(idBruto, entrada, usuario) {
  const [id, mov] = juntarValidacoes(() => validarId(idBruto), () => validarMovimentacao(entrada));

  return comTransacao(async (client) => {
    if (!(await repo.travar(client, id))) throw new ErroNaoEncontrado('Bem não encontrado');
    const bem = await repo.buscarPorId(client, id);

    if (!SITUACAO_EXIGIDA[mov.tipo].includes(bem.situacao)) {
      const mensagem = bem.situacao === 'inativo'
        ? 'Bem baixado não pode ser movimentado'
        : `${mov.tipo} exige o bem ${SITUACAO_EXIGIDA[mov.tipo].join(' ou ')} (está ${bem.situacao})`;
      throw new ErroConflito(mensagem);
    }

    // Regra 5: ordem cronológica.
    const { ultima } = await repo.datasDasMovimentacoes(client, id);
    if (bem.data_aquisicao && mov.data < bem.data_aquisicao) {
      throw new ErroValidacao('Dados inválidos', { data: `não pode ser antes da aquisição (${bem.data_aquisicao})` });
    }
    if (ultima && mov.data < ultima) {
      throw new ErroValidacao('Dados inválidos', { data: `não pode ser antes da última movimentação (${ultima})` });
    }

    const efeito = { situacao: bem.situacao, unidadeId: bem.unidade_id, espacoId: bem.espaco_id, estadoConservacao: bem.estado_conservacao };
    if (mov.tipo === 'transferencia') {
      const destino = await repo.buscarEspaco(client, mov.espaco_destino_id);
      if (!destino) throw new ErroValidacao('Dados inválidos', { espaco_destino_id: 'espaço não encontrado' });
      if (destino.id === bem.espaco_id) throw new ErroValidacao('Dados inválidos', { espaco_destino_id: 'o bem já está neste espaço' });
      if (destino.situacao === 'inativo') throw new ErroConflito('Espaço de destino inativo');
      const unidadeDestino = await repo.buscarUnidade(client, destino.unidade_id);
      if (unidadeDestino.status === 'inativa') throw new ErroConflito('A unidade do espaço de destino está inativa');
      efeito.espacoId = destino.id;
      efeito.unidadeId = destino.unidade_id; // PA3: a unidade do bem passa a ser a do destino
    } else if (mov.tipo === 'manutencao') {
      efeito.situacao = 'em_manutencao';
    } else if (mov.tipo === 'retorno_manutencao') {
      efeito.situacao = 'em_uso';
      if (mov.estado_conservacao) efeito.estadoConservacao = mov.estado_conservacao;
    } else if (mov.tipo === 'baixa') {
      efeito.situacao = 'inativo';
    }

    const movimentacaoId = await repo.inserirMovimentacao(client, {
      patrimonio_id: id, espaco_destino_id: mov.espaco_destino_id, usuario_id: usuario.id,
      tipo: mov.tipo, data: mov.data, motivo: mov.motivo,
    });
    await repo.aplicarMovimentacao(client, id, efeito);
    await registrarAuditoria(client, {
      usuarioId: usuario.id,
      acao: 'movimentar',
      entidade: 'patrimonio',
      entidadeId: id,
      detalhes: {
        tipo: mov.tipo,
        data: mov.data,
        motivo: mov.motivo,
        espaco_destino_id: mov.espaco_destino_id,
        antes: {
          situacao: bem.situacao,
          unidade_id: bem.unidade_id,
          espaco_id: bem.espaco_id,
          estado_conservacao: bem.estado_conservacao,
        },
        depois: {
          situacao: efeito.situacao,
          unidade_id: efeito.unidadeId,
          espaco_id: efeito.espacoId,
          estado_conservacao: efeito.estadoConservacao,
        },
      },
    });
    return {
      movimentacao: await repo.buscarMovimentacao(client, movimentacaoId),
      bem: await repo.buscarPorId(client, id),
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Dashboard (T27)

/** Texto da coluna "Descrição" da tabela de movimentações do protótipo. */
function descreverMovimentacao(linha) {
  const comMotivo = (texto) => (linha.motivo ? `${texto}: ${linha.motivo}.` : `${texto}.`);
  switch (linha.tipo) {
    case 'cadastro':
      return 'Novo patrimônio cadastrado no sistema.';
    case 'transferencia':
      if (linha.origem && linha.destino) return `Transferido de ${linha.origem} para ${linha.destino}.`;
      return linha.destino ? `Transferido para ${linha.destino}.` : 'Transferido.';
    case 'manutencao':
      return comMotivo('Enviado para manutenção');
    case 'retorno_manutencao':
      return 'Retornou da manutenção.';
    case 'baixa':
      return comMotivo('Baixa do patrimônio');
    default:
      return comMotivo(linha.tipo);
  }
}

/**
 * KPIs de inventário são o retrato atual; o período filtra só as movimentações (o rótulo diz qual é qual, RNF14).
 * sem_dados = nenhuma movimentação no período (os gráficos de inventário continuam preenchidos).
 */
async function dashboard(query = {}, usuario) {
  const filtros = lerPeriodo(query, { padraoMesCorrente: true });
  const [inventario, movimentacoes, evolucao] = await Promise.all([
    repo.inventarioDashboard(pool, filtros.unidade_id),
    repo.movimentacoesDashboard(pool, filtros),
    repo.evolucaoTotal(pool, { ...filtros, data_fim: filtros.data_fim || dataDeHoje() }),
  ]);
  const { totais } = inventario;
  return montarDashboard({
    periodo: filtros,
    perfil: usuario.perfil,
    semDados: movimentacoes.total === 0,
    kpis: [
      { chave: 'total_bens', rotulo: 'Bens ativos hoje', valor: totais.total, unidade_medida: 'bens' },
      { chave: 'em_uso', rotulo: 'Em uso hoje', valor: totais.em_uso, unidade_medida: 'bens' },
      { chave: 'em_manutencao', rotulo: 'Em manutenção hoje', valor: totais.em_manutencao, unidade_medida: 'bens' },
      { chave: 'baixados', rotulo: 'Baixados (total)', valor: totais.baixados, unidade_medida: 'bens' },
      { chave: 'movimentacoes_no_periodo', rotulo: 'Movimentações no período', valor: movimentacoes.total, unidade_medida: 'movimentações' },
      { chave: 'total_patrimonios', rotulo: 'Patrimônios (inativos incluídos)', valor: totais.total_com_inativos, unidade_medida: 'bens' },
    ],
    graficos: [
      {
        chave: 'patrimonios_por_categoria',
        titulo: 'Patrimônios por categoria (inativos incluídos)',
        tipo: 'pizza',
        series: inventario.porCategoriaTodos,
      },
      { chave: 'evolucao_total', titulo: 'Evolução do total de patrimônios (6 meses)', tipo: 'linha', series: evolucao },
      { chave: 'por_categoria', titulo: 'Bens ativos por categoria (hoje)', tipo: 'pizza', series: inventario.porCategoria },
      { chave: 'por_unidade', titulo: 'Bens ativos por unidade (hoje)', tipo: 'barra', series: inventario.porUnidade },
      { chave: 'por_estado', titulo: 'Bens ativos por estado de conservação (hoje)', tipo: 'barra', series: inventario.porEstado },
      { chave: 'movimentacoes_por_mes', titulo: 'Movimentações por mês', tipo: 'barra', series: movimentacoes.porMes },
      { chave: 'movimentacoes_por_tipo', titulo: 'Movimentações por tipo', tipo: 'pizza', series: movimentacoes.porTipo },
    ],
    tabela: {
      colunas: ['data', 'codigo', 'bem', 'tipo', 'origem', 'destino', 'responsavel', 'motivo', 'descricao', 'situacao'],
      linhas: movimentacoes.ultimas.map((linha) => ({ ...linha, descricao: descreverMovimentacao(linha) })),
    },
  });
}

module.exports = {
  dashboard,
  listar,
  obter,
  criar,
  editar,
  listarMovimentacoes,
  movimentar,
  validarBem,
  validarMovimentacao,
  ESTADOS_CONSERVACAO,
  TIPOS_MOVIMENTACAO,
  SITUACAO_EXIGIDA,
};
