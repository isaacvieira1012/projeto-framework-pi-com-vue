// Regras do módulo projetos (SPEC-projetos.md).
const { comTransacao, pool } = require('../config/database');
const { Validador, validarId, juntarValidacoes, dataDeHoje } = require('../utils/validacao');
const { lerPaginacao, montarPaginacao } = require('../utils/paginacao');
const { lerPeriodo } = require('../utils/periodo');
const { registrarAuditoria, calcularDiferencas } = require('../utils/auditoria');
const { ErroValidacao, ErroConflito, ErroNaoEncontrado, ErroSemPermissao } = require('../utils/erros');
const repo = require('../repositories/projetos');

const STATUS_PROJETO = Object.freeze(['pendente', 'em_andamento', 'concluido', 'cancelado']);
const STATUS_INICIAL = 'pendente';
const STATUS_FINAIS = Object.freeze(['concluido', 'cancelado']);
// Regra 7: transições permitidas. Reabrir um status final é tratado à parte (só admin, com motivo).
const TRANSICOES = Object.freeze({
  pendente: ['em_andamento', 'cancelado'],
  em_andamento: ['concluido', 'cancelado'],
  concluido: [],
  cancelado: [],
});
const TAMANHO_HISTORICO = 255;

// ---------------------------------------------------------------------------------------------
// Validação

/**
 * Valida e normaliza os campos do projeto (regras 1–4). Não consulta o banco.
 * - Criação: opcional ausente vira null; status ausente vira 'pendente'.
 * - Edição (`edicao: true`): opcional ausente fica undefined (= mantém o valor atual) e o status
 *   não é lido, porque só muda pelo PATCH /status, que aplica as transições.
 */
function validarProjeto(entrada, { edicao = false } = {}) {
  const v = new Validador(entrada);
  const opcional = (valor) => (edicao ? valor : valor ?? null);
  const codigo = v.texto('codigo', { obrigatorio: true, max: 30 });
  const dados = {
    codigo: codigo ? codigo.toUpperCase() : codigo,
    nome: v.texto('nome', { obrigatorio: true, max: 150 }),
    descricao: opcional(v.texto('descricao', { max: 5000 })),
    objetivos: opcional(v.texto('objetivos', { max: 5000 })),
    unidade_id: v.id('unidade_id', { obrigatorio: true }),
    responsavel_id: v.id('responsavel_id', { obrigatorio: true }),
    data_inicio: v.data('data_inicio', { obrigatorio: true }),
    data_fim: opcional(v.data('data_fim')),
    categoria_ids: edicao ? v.listaDeIds('categoria_ids') : (v.listaDeIds('categoria_ids') ?? []),
  };
  if (!edicao) {
    dados.status = v.opcao('status', STATUS_PROJETO) ?? STATUS_INICIAL;
  }
  // `null` explícito em categoria_ids na edição = remover todas.
  if (edicao && dados.categoria_ids === null) dados.categoria_ids = [];
  v.intervalo('data_inicio', dados.data_inicio, 'data_fim', dados.data_fim);
  v.verificar();
  return dados;
}

/**
 * Regras que dependem do banco (2, 5 e 6), com todos os erros de campo juntos.
 * Na edição (`atual` informado), unidade e responsável só são checados se mudaram: um projeto antigo
 * continua editável mesmo que a unidade ou o responsável tenham sido inativados depois.
 */
async function validarReferencias(executor, dados, { atual = null } = {}) {
  const campos = {};

  if (!atual || dados.unidade_id !== atual.unidade_id) {
    const unidade = await repo.buscarUnidade(executor, dados.unidade_id);
    if (!unidade) campos.unidade_id = 'unidade não encontrada';
    else if (unidade.status === 'inativa') campos.unidade_id = 'unidade inativa';
  }

  if (!atual || dados.responsavel_id !== atual.responsavel_id) {
    const responsavel = await repo.buscarUsuario(executor, dados.responsavel_id);
    if (!responsavel) campos.responsavel_id = 'usuário não encontrado';
    else if (responsavel.status === 'pendente') campos.responsavel_id = 'usuário pendente de aprovação';
    else if (responsavel.status !== 'ativo') campos.responsavel_id = 'usuário inativo';
  }

  const existentes = await repo.categoriasExistentes(executor, dados.categoria_ids);
  const faltando = dados.categoria_ids.filter((id) => !existentes.includes(id));
  if (faltando.length > 0) campos.categoria_ids = `categoria não encontrada: ${faltando.join(', ')}`;

  if (Object.keys(campos).length > 0) {
    throw new ErroValidacao('Dados inválidos', campos);
  }

  if (await repo.existeCodigo(executor, dados.codigo, atual ? atual.id : null)) {
    throw new ErroConflito('Já existe um projeto com este código', { codigo: 'já cadastrado' });
  }
}

// ---------------------------------------------------------------------------------------------
// Histórico legível (regra 9)

// Campos comparados, na ordem em que aparecem na descrição. Ids viram nomes para quem lê.
function visaoLegivel(projeto) {
  return {
    codigo: projeto.codigo,
    nome: projeto.nome,
    descricao: projeto.descricao,
    objetivos: projeto.objetivos,
    unidade: projeto.unidade_nome,
    responsavel: projeto.responsavel_nome,
    data_inicio: projeto.data_inicio,
    data_fim: projeto.data_fim,
    status: projeto.status,
    categorias: projeto.categorias.map((categoria) => categoria.nome).join(', '),
  };
}
const CAMPOS_TEXTO_LONGO = new Set(['descricao', 'objetivos']);

function formatar(valor) {
  return valor === null || valor === undefined || valor === '' ? '—' : String(valor);
}

function cortar(texto, tamanho = TAMANHO_HISTORICO) {
  return texto.length <= tamanho ? texto : `${texto.slice(0, tamanho - 1)}…`;
}

/** "status: em_andamento → concluido; data_fim: — → 2026-11-08". Sem mudanças → null. */
function descreverMudancas(antes, depois) {
  const a = visaoLegivel(antes);
  const d = visaoLegivel(depois);
  const partes = Object.keys(d)
    .filter((campo) => formatar(a[campo]) !== formatar(d[campo]))
    .map((campo) => (CAMPOS_TEXTO_LONGO.has(campo)
      ? `${campo}: alterada`
      : `${campo}: ${formatar(a[campo])} → ${formatar(d[campo])}`));
  return partes.length > 0 ? partes.join('; ') : null;
}

// ---------------------------------------------------------------------------------------------
// Consultas

/** Filtros do RF23 (nome, código, responsável, situação) + unidade e categoria. Período e paginação à parte. */
function lerFiltrosDeLista(query) {
  const v = new Validador(query);
  const codigo = v.texto('codigo', { max: 30 });
  const filtros = {
    nome: v.texto('nome', { max: 150 }),
    codigo: codigo ? codigo.toUpperCase() : codigo,
    responsavel_id: v.id('responsavel_id'),
    status: v.opcao('status', STATUS_PROJETO),
    categoria_id: v.id('categoria_id'),
    ordenar: v.opcao('ordenar', Object.keys(repo.ORDENACOES)),
  };
  v.verificar();
  return filtros;
}

async function listar(query = {}) {
  const [filtros, periodo, paginacao] = juntarValidacoes(
    () => lerFiltrosDeLista(query),
    () => lerPeriodo(query),
    () => lerPaginacao(query),
  );
  const criterios = { ...filtros, ...periodo };
  const [dados, total] = await Promise.all([
    repo.listar(pool, criterios, { limit: paginacao.limit, offset: paginacao.offset, ordenar: filtros.ordenar }),
    repo.contar(pool, criterios),
  ]);
  return { dados, paginacao: montarPaginacao(paginacao, total) };
}

/** Detalhe + categorias + resumo (RF20/RF21). `beneficiarios_vinculados` entra com a migration 006 (P1). */
async function obter(idBruto) {
  const id = validarId(idBruto);
  const projeto = await repo.buscarPorId(pool, id);
  if (!projeto) throw new ErroNaoEncontrado('Projeto não encontrado');
  return { ...projeto, resumo: await repo.resumo(pool, id) };
}

async function historico(idBruto, query = {}) {
  const [id, paginacao] = juntarValidacoes(() => validarId(idBruto), () => lerPaginacao(query));
  if (!(await repo.buscarPorId(pool, id))) throw new ErroNaoEncontrado('Projeto não encontrado');
  const [dados, total] = await Promise.all([
    repo.listarHistorico(pool, id, paginacao),
    repo.contarHistorico(pool, id),
  ]);
  return { dados, paginacao: montarPaginacao(paginacao, total) };
}

// ---------------------------------------------------------------------------------------------
// Escritas

/**
 * Cria o projeto, as categorias e a primeira linha do histórico em uma transação.
 * Com `opcoes.client`, usa a transação de quem chamou (importação de CSV, SPEC.md §7.11).
 */
async function criar(entrada, usuario, opcoes = {}) {
  const dados = validarProjeto(entrada);
  return comTransacao(async (client) => {
    await validarReferencias(client, dados);
    const id = await repo.inserir(client, dados);
    await repo.definirCategorias(client, id, dados.categoria_ids);
    await repo.inserirHistorico(client, {
      projetoId: id,
      usuarioId: usuario.id,
      descricao: cortar(`Projeto criado (status: ${dados.status})`),
    });
    const criado = await repo.buscarPorId(client, id);
    await registrarAuditoria(client, {
      usuarioId: usuario.id, acao: 'criar', entidade: 'projeto', entidadeId: id, detalhes: { depois: criado },
    });
    return criado;
  }, opcoes);
}

/** PUT: edita os campos e (se vierem) as categorias. Grava o histórico só se algo mudou. */
async function editar(idBruto, entrada, usuario) {
  const [id, novos] = juntarValidacoes(() => validarId(idBruto), () => validarProjeto(entrada, { edicao: true }));

  return comTransacao(async (client) => {
    if (!(await repo.travar(client, id))) throw new ErroNaoEncontrado('Projeto não encontrado');
    const atual = await repo.buscarPorId(client, id);

    const manter = (campo) => (novos[campo] === undefined ? atual[campo] : novos[campo]);
    const dados = {
      ...novos,
      descricao: manter('descricao'),
      objetivos: manter('objetivos'),
      data_fim: manter('data_fim'),
      categoria_ids: novos.categoria_ids === undefined
        ? atual.categorias.map((categoria) => categoria.id)
        : novos.categoria_ids,
    };
    // data_fim pode ter sido mantida do banco: confere o intervalo de novo depois de juntar.
    if (dados.data_fim && dados.data_fim < dados.data_inicio) {
      throw new ErroValidacao('Dados inválidos', { data_fim: 'não pode ser antes de data_inicio' });
    }

    await validarReferencias(client, dados, { atual });
    await repo.atualizar(client, id, dados);
    if (novos.categoria_ids !== undefined) {
      await repo.definirCategorias(client, id, dados.categoria_ids);
    }

    const depois = await repo.buscarPorId(client, id);
    const descricao = descreverMudancas(atual, depois);
    if (descricao) {
      await repo.inserirHistorico(client, { projetoId: id, usuarioId: usuario.id, descricao: cortar(descricao) });
      const diferencas = calcularDiferencas(atual, depois, [
        'codigo', 'nome', 'descricao', 'objetivos', 'unidade_id', 'responsavel_id', 'data_inicio', 'data_fim', 'categorias',
      ]);
      if (diferencas) {
        await registrarAuditoria(client, {
          usuarioId: usuario.id, acao: 'editar', entidade: 'projeto', entidadeId: id, detalhes: diferencas,
        });
      }
    }
    return depois;
  });
}

/** PATCH /status: aplica as transições (regra 7), a data de conclusão (regra 8) e grava o histórico. */
async function alterarStatus(idBruto, entrada, usuario) {
  const [id, pedido] = juntarValidacoes(() => validarId(idBruto), () => {
    const v = new Validador(entrada);
    const lido = { status: v.opcao('status', STATUS_PROJETO, { obrigatorio: true }), motivo: v.texto('motivo', { max: 200 }) ?? null };
    v.verificar();
    return lido;
  });

  return comTransacao(async (client) => {
    if (!(await repo.travar(client, id))) throw new ErroNaoEncontrado('Projeto não encontrado');
    const atual = await repo.buscarPorId(client, id);

    const reabertura = STATUS_FINAIS.includes(atual.status) && pedido.status === 'em_andamento';
    if (reabertura) {
      if (usuario.perfil !== 'admin') {
        throw new ErroSemPermissao('Só o admin pode reabrir um projeto concluído ou cancelado');
      }
      if (!pedido.motivo) {
        throw new ErroValidacao('Dados inválidos', { motivo: 'obrigatório para reabrir o projeto' });
      }
    } else if (!TRANSICOES[atual.status].includes(pedido.status)) {
      throw new ErroValidacao('Dados inválidos', { status: `transição não permitida: ${atual.status} → ${pedido.status}` });
    }

    let dataFim = atual.data_fim;
    if (pedido.status === 'concluido' && !dataFim) {
      dataFim = dataDeHoje();
      if (dataFim < atual.data_inicio) {
        throw new ErroValidacao('Dados inválidos', { status: 'o projeto ainda não começou (data_inicio no futuro)' });
      }
    }

    await repo.atualizarStatus(client, id, { status: pedido.status, dataFim });
    const depois = await repo.buscarPorId(client, id);
    const mudancas = descreverMudancas(atual, depois);
    const descricao = pedido.motivo ? `${mudancas}; motivo: ${pedido.motivo}` : mudancas;
    await repo.inserirHistorico(client, { projetoId: id, usuarioId: usuario.id, descricao: cortar(descricao) });
    await registrarAuditoria(client, {
      usuarioId: usuario.id,
      acao: 'alterar_status',
      entidade: 'projeto',
      entidadeId: id,
      detalhes: {
        antes: { status: atual.status, data_fim: atual.data_fim },
        depois: { status: depois.status, data_fim: depois.data_fim },
        ...(pedido.motivo ? { motivo: pedido.motivo } : {}),
      },
    });
    return depois;
  });
}

module.exports = {
  listar,
  obter,
  historico,
  criar,
  editar,
  alterarStatus,
  validarProjeto,
  lerFiltrosDeLista,
  descreverMudancas,
  STATUS_PROJETO,
  TRANSICOES,
};
