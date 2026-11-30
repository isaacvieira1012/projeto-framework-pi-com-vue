// Regras do módulo frequência (SPEC-frequencia.md). RF25 chamada, RF26 consulta, RF29 correção com rastro.
const { comTransacao, pool } = require('../config/database');
const { Validador, validarId, juntarValidacoes, dataDeHoje } = require('../utils/validacao');
const { lerPaginacao, montarPaginacao } = require('../utils/paginacao');
const { lerPeriodo } = require('../utils/periodo');
const { mascararCpf } = require('../utils/cpf');
const { registrarAuditoria, calcularDiferencas } = require('../utils/auditoria');
const { montarDashboard } = require('../utils/dashboard');
const { ErroValidacao, ErroConflito, ErroNaoEncontrado } = require('../utils/erros');
const repo = require('../repositories/frequencia');
const repoAuditoria = require('../repositories/auditoria');

const STATUS = Object.freeze(['presente', 'falta', 'falta_justificada']);
const TURNOS = Object.freeze(['manha', 'tarde', 'noite']);
const TAMANHO_MAXIMO_LOTE = 200;
const DIAS_PARA_CHAMADA_ATRASADA = 30; // FR2: projeto concluído aceita chamada até 30 dias depois do fim

function somarDias(data, dias) {
  const [ano, mes, dia] = data.split('-').map(Number);
  return new Date(Date.UTC(ano, mes - 1, dia + dias)).toISOString().slice(0, 10);
}

function apresentar(linha, usuario) {
  if (!linha) return linha;
  return { ...linha, beneficiario_cpf: usuario.perfil === 'admin' ? linha.beneficiario_cpf : mascararCpf(linha.beneficiario_cpf) };
}

// ---------------------------------------------------------------------------------------------
// Validação

/** Regra 5 para um registro. `prefixo` indexa os erros do lote: "registros[2].justificativa". */
function validarMarcacao(item, campos, prefixo = '') {
  const v = new Validador(item);
  const beneficiarioId = prefixo ? v.id('beneficiario_id', { obrigatorio: true }) : undefined;
  const status = v.opcao('status', STATUS, { obrigatorio: true });
  const justificativa = v.texto('justificativa', { max: 255 }) ?? null;
  if (status === 'falta_justificada' && !justificativa) v.erro('justificativa', 'obrigatória para falta_justificada');
  if (status && status !== 'falta_justificada' && justificativa) v.erro('justificativa', 'só é aceita para falta_justificada');
  for (const [campo, mensagem] of Object.entries(v.erros)) campos[`${prefixo}${campo}`] = mensagem;
  return { beneficiario_id: beneficiarioId, status, justificativa };
}

/** Regras 3 e 5 do lote, sem banco. Todos os erros voltam juntos, indexados (regra 9). */
function validarLote(entrada) {
  const v = new Validador(entrada);
  const atividadeId = v.id('atividade_id', { obrigatorio: true });
  const campos = { ...v.erros };
  const registros = entrada && entrada.registros;

  if (!Array.isArray(registros) || registros.length === 0 || registros.length > TAMANHO_MAXIMO_LOTE) {
    campos.registros = `deve ser uma lista de 1 a ${TAMANHO_MAXIMO_LOTE} registros`;
    throw new ErroValidacao('Dados inválidos', campos);
  }

  const vistos = new Set();
  const lidos = registros.map((item, i) => {
    const lido = validarMarcacao(item, campos, `registros[${i}].`);
    if (lido.beneficiario_id) {
      if (vistos.has(lido.beneficiario_id)) campos[`registros[${i}].beneficiario_id`] = 'repetido no lote';
      vistos.add(lido.beneficiario_id);
    }
    return lido;
  });

  if (Object.keys(campos).length > 0) throw new ErroValidacao('Dados inválidos', campos);
  return { atividadeId, registros: lidos };
}

/** Regras 1 e 2: atividade existe, não é futura, e o projeto aceita chamada. */
function verificarAtividade(atividade) {
  if (!atividade) throw new ErroValidacao('Dados inválidos', { atividade_id: 'atividade não encontrada' });
  if (atividade.data > dataDeHoje()) {
    throw new ErroValidacao('Dados inválidos', { atividade_id: 'não é possível registrar frequência de atividade futura' });
  }
  const { projeto_status: status, projeto_data_fim: fim } = atividade;
  const atrasadaPermitida = status === 'concluido' && fim && dataDeHoje() <= somarDias(fim, DIAS_PARA_CHAMADA_ATRASADA);
  if (status !== 'em_andamento' && !atrasadaPermitida) {
    throw new ErroConflito(`O projeto da atividade está ${status} e não recebe chamada`);
  }
}

// ---------------------------------------------------------------------------------------------
// Consultas

function lerFiltros(query) {
  const v = new Validador(query);
  const filtros = {
    atividade_id: v.id('atividade_id'),
    projeto_id: v.id('projeto_id'),
    beneficiario_id: v.id('beneficiario_id'),
    status: v.opcao('status', STATUS),
    turno: v.opcao('turno', TURNOS),
  };
  v.verificar();
  return filtros;
}

async function listar(query = {}, usuario) {
  const [filtros, periodo, paginacao] = juntarValidacoes(() => lerFiltros(query), () => lerPeriodo(query), () => lerPaginacao(query));
  const criterios = { ...filtros, data_inicio: periodo.data_inicio, data_fim: periodo.data_fim };
  // Com ?atividade_id= a lista é a chamada da atividade: em ordem de nome. Sem ele, mais recentes primeiro.
  const ordem = filtros.atividade_id ? 'chamada' : 'recentes';
  const [linhas, total] = await Promise.all([repo.listar(pool, criterios, { ...paginacao, ordem }), repo.contar(pool, criterios)]);
  return { dados: linhas.map((linha) => apresentar(linha, usuario)), paginacao: montarPaginacao(paginacao, total) };
}

async function obter(idBruto, usuario) {
  const id = validarId(idBruto);
  const linha = await repo.buscarPorId(pool, id);
  if (!linha) throw new ErroNaoEncontrado('Registro de frequência não encontrado');
  const correcoes = await repoAuditoria.listarDaEntidade(pool, 'frequencia', id, ['corrigir']);
  return { ...apresentar(linha, usuario), correcoes };
}

// ---------------------------------------------------------------------------------------------
// Escritas

/**
 * POST /api/frequencia — chamada em lote, tudo ou nada (RF25).
 * registrado_por é sempre o usuário da sessão (regra 7). Com `opcoes.client`, usa a transação de quem chamou.
 */
async function registrarChamada(entrada, usuario, opcoes = {}) {
  const { atividadeId, registros } = validarLote(entrada);

  return comTransacao(async (client) => {
    const atividade = await repo.buscarAtividade(client, atividadeId);
    verificarAtividade(atividade);

    const ids = registros.map((r) => r.beneficiario_id);
    const situacao = await repo.situacaoDosBeneficiarios(client, ids, atividade.projeto_id, atividade.data);
    const inexistentes = {};
    const impedidos = {};
    registros.forEach((registro, i) => {
      const campo = `registros[${i}].beneficiario_id`;
      const beneficiario = situacao.get(registro.beneficiario_id);
      if (!beneficiario) inexistentes[campo] = 'beneficiário não encontrado';
      else if (!beneficiario.ativo) impedidos[campo] = 'beneficiário inativo';
      else if (!beneficiario.vinculado) impedidos[campo] = 'sem vínculo com o projeto na data da atividade';
    });
    if (Object.keys(inexistentes).length > 0) throw new ErroValidacao('Dados inválidos', inexistentes);
    if (Object.keys(impedidos).length > 0) throw new ErroConflito('Há beneficiários que não podem receber frequência nesta atividade', impedidos);

    // Regra 6: sem "upsert" silencioso. Quem já tem marcação é corrigido pelo PUT, que deixa rastro.
    const repetidos = new Set(await repo.jaRegistrados(client, atividadeId, ids));
    if (repetidos.size > 0) {
      const campos = {};
      registros.forEach((registro, i) => {
        if (repetidos.has(registro.beneficiario_id)) campos[`registros[${i}].beneficiario_id`] = 'já tem frequência nesta atividade';
      });
      throw new ErroConflito('Parte dos beneficiários já tem frequência nesta atividade; use a correção', campos);
    }

    const idsCriados = await repo.inserirLote(client, {
      atividadeId,
      registradoPor: usuario.id,
      registros,
    });
    await registrarAuditoria(client, {
      usuarioId: usuario.id,
      acao: 'criar',
      entidade: 'frequencia',
      entidadeId: idsCriados[0],
      detalhes: { atividade_id: atividadeId, quantidade: idsCriados.length, ids: idsCriados },
    });
    const linhasCriadas = await repo.buscarPorIds(client, idsCriados);
    return linhasCriadas.map((linha) => apresentar(linha, usuario));
  }, opcoes);
}

/** PUT /api/frequencia/:id — correção de status e justificativa (RF29). registrado_por e registrado_em nunca mudam. */
async function corrigir(idBruto, entrada, usuario) {
  const [id, novos] = juntarValidacoes(() => validarId(idBruto), () => {
    const campos = {};
    const lido = validarMarcacao(entrada, campos);
    if (Object.keys(campos).length > 0) throw new ErroValidacao('Dados inválidos', campos);
    return { status: lido.status, justificativa: lido.justificativa };
  });

  return comTransacao(async (client) => {
    if (!(await repo.travar(client, id))) throw new ErroNaoEncontrado('Registro de frequência não encontrado');
    const atual = await repo.buscarPorId(client, id);
    const detalhes = calcularDiferencas(
      { status: atual.status, justificativa: atual.justificativa },
      novos,
      ['status', 'justificativa'],
    );
    if (!detalhes) return apresentar(atual, usuario);

    await repo.corrigir(client, id, novos);
    await registrarAuditoria(client, { usuarioId: usuario.id, acao: 'corrigir', entidade: 'frequencia', entidadeId: id, detalhes });
    return apresentar(await repo.buscarPorId(client, id), usuario);
  });
}

// ---------------------------------------------------------------------------------------------
// Dashboard (RF28, T25) — é o que a tela de Frequência em Vue desenha (D6, D7)

async function dashboard(query = {}, usuario) {
  const [periodo, projetoId] = juntarValidacoes(
    () => lerPeriodo(query, { padraoMesCorrente: true }),
    () => {
      const v = new Validador(query);
      const valor = v.id('projeto_id');
      v.verificar();
      return valor;
    },
  );
  const filtros = { ...periodo, projeto_id: projetoId ?? null };
  const [totais, series, atividades] = await Promise.all([
    repo.totaisDashboard(pool, filtros),
    repo.seriesDashboard(pool, filtros),
    repo.ultimasAtividadesDashboard(pool, filtros),
  ]);
  return montarDashboard({
    periodo: filtros,
    perfil: usuario.perfil,
    semDados: totais.registros === 0,
    kpis: [
      { chave: 'presencas', rotulo: 'Presenças', valor: totais.presencas, unidade_medida: 'registros' },
      { chave: 'faltas', rotulo: 'Faltas', valor: totais.faltas, unidade_medida: 'registros' },
      { chave: 'faltas_justificadas', rotulo: 'Faltas justificadas', valor: totais.faltas_justificadas, unidade_medida: 'registros' },
      // De 0 a 1; a tela multiplica por 100. Justificada conta como ausência (FR1).
      { chave: 'taxa_frequencia', rotulo: 'Taxa de frequência', valor: totais.taxa, unidade_medida: '%' },
      { chave: 'atividades_com_chamada', rotulo: 'Atividades com chamada', valor: totais.atividades, unidade_medida: 'atividades' },
    ],
    graficos: [
      { chave: 'taxa_por_mes', titulo: 'Evolução da frequência', tipo: 'linha', series: series.porMes },
      { chave: 'por_turno', titulo: 'Distribuição por período', tipo: 'pizza', series: series.porTurno },
      { chave: 'taxa_por_projeto', titulo: 'Frequência por projeto', tipo: 'barra', series: series.porProjeto },
    ],
    tabela: { colunas: ['data', 'projeto', 'atividade', 'percentual_presenca', 'percentual_falta'], linhas: atividades },
  });
}

module.exports = {
  dashboard,
  listar,
  obter,
  registrarChamada,
  corrigir,
  validarLote,
  somarDias,
  STATUS,
};
