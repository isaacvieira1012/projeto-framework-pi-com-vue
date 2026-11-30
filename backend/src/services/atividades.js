// Regras das atividades (SPEC-projetos.md, regras 10 e 11).
// `GET /api/atividades/:id` é contrato com `frequencia` e `voluntarios` (E3-d).
const { comTransacao, pool } = require('../config/database');
const { Validador, validarId, juntarValidacoes } = require('../utils/validacao');
const { lerPaginacao, montarPaginacao } = require('../utils/paginacao');
const { lerPeriodo } = require('../utils/periodo');
const { registrarAuditoria, calcularDiferencas } = require('../utils/auditoria');
const { ErroValidacao, ErroConflito, ErroNaoEncontrado } = require('../utils/erros');
const repo = require('../repositories/atividades');

const TURNOS = Object.freeze(['manha', 'tarde', 'noite']);
const STATUS_QUE_BLOQUEIAM_ALTERACAO = Object.freeze(['concluido', 'cancelado']);

/**
 * Valida nome, data e turno. Na edição, turno ausente fica undefined (= mantém); null apaga.
 * O projeto_id nunca é lido do corpo (regra 11: atividade não muda de projeto).
 */
function validarAtividade(entrada, { edicao = false } = {}) {
  const v = new Validador(entrada);
  const turno = v.opcao('turno', TURNOS);
  const dados = {
    nome: v.texto('nome', { obrigatorio: true, max: 150 }),
    data: v.data('data', { obrigatorio: true }),
    turno: edicao ? turno : turno ?? null,
  };
  v.verificar();
  return dados;
}

/** Regra 10: a data precisa estar dentro do intervalo do projeto (projeto sem data_fim = sem limite final). */
function verificarIntervalo(projeto, data) {
  if (data < projeto.data_inicio || (projeto.data_fim && data > projeto.data_fim)) {
    const fim = projeto.data_fim || 'sem data de fim';
    throw new ErroValidacao('Dados inválidos', {
      data: `fora do período do projeto (${projeto.data_inicio} a ${fim})`,
    });
  }
}

async function obter(idBruto) {
  const id = validarId(idBruto);
  const atividade = await repo.buscarPorId(pool, id);
  if (!atividade) throw new ErroNaoEncontrado('Atividade não encontrada');
  return atividade;
}

async function listarDoProjeto(projetoIdBruto, query = {}) {
  const [projetoId, filtros, periodo, paginacao] = juntarValidacoes(
    () => validarId(projetoIdBruto),
    () => {
      const v = new Validador(query);
      const lido = { concluida: v.booleano('concluida'), turno: v.opcao('turno', TURNOS) };
      v.verificar();
      return lido;
    },
    () => lerPeriodo(query),
    () => lerPaginacao(query),
  );
  if (!(await repo.buscarProjeto(pool, projetoId))) throw new ErroNaoEncontrado('Projeto não encontrado');

  const criterios = { ...filtros, data_inicio: periodo.data_inicio, data_fim: periodo.data_fim };
  const [dados, total] = await Promise.all([
    repo.listarDoProjeto(pool, projetoId, criterios, paginacao),
    repo.contarDoProjeto(pool, projetoId, criterios),
  ]);
  return { dados, paginacao: montarPaginacao(paginacao, total) };
}

async function criar(projetoIdBruto, entrada, usuario, opcoes = {}) {
  const [projetoId, dados] = juntarValidacoes(() => validarId(projetoIdBruto), () => validarAtividade(entrada));
  return comTransacao(async (client) => {
    const projeto = await repo.buscarProjeto(client, projetoId);
    if (!projeto) throw new ErroNaoEncontrado('Projeto não encontrado');
    if (STATUS_QUE_BLOQUEIAM_ALTERACAO.includes(projeto.status)) {
      throw new ErroConflito(`Não é possível criar atividade em projeto ${projeto.status}`);
    }
    verificarIntervalo(projeto, dados.data);
    const id = await repo.inserir(client, { ...dados, projeto_id: projetoId });
    const criada = await repo.buscarPorId(client, id);
    await registrarAuditoria(client, {
      usuarioId: usuario ? usuario.id : null, acao: 'criar', entidade: 'atividade', entidadeId: id, detalhes: { depois: criada },
    });
    return criada;
  }, opcoes);
}

/** PUT: nome, data e turno. O projeto continua o mesmo (regra 11) e não pode estar encerrado. */
async function editar(idBruto, entrada, usuario) {
  const [id, novos] = juntarValidacoes(() => validarId(idBruto), () => validarAtividade(entrada, { edicao: true }));
  return comTransacao(async (client) => {
    if (!(await repo.travar(client, id))) throw new ErroNaoEncontrado('Atividade não encontrada');
    const atual = await repo.buscarPorId(client, id);
    const projeto = await repo.buscarProjeto(client, atual.projeto_id);
    if (STATUS_QUE_BLOQUEIAM_ALTERACAO.includes(projeto.status)) {
      throw new ErroConflito(`Não é possível editar atividade de projeto ${projeto.status}`);
    }
    verificarIntervalo(projeto, novos.data);
    await repo.atualizar(client, id, { ...novos, turno: novos.turno === undefined ? atual.turno : novos.turno });
    const depois = await repo.buscarPorId(client, id);
    const diferencas = calcularDiferencas(atual, depois, ['nome', 'data', 'turno']);
    if (diferencas) {
      await registrarAuditoria(client, {
        usuarioId: usuario ? usuario.id : null, acao: 'editar', entidade: 'atividade', entidadeId: id, detalhes: diferencas,
      });
    }
    return depois;
  });
}

/** PATCH /status: { concluida: true | false }. */
async function alterarStatus(idBruto, entrada, usuario) {
  const [id, concluida] = juntarValidacoes(() => validarId(idBruto), () => {
    const v = new Validador(entrada);
    const valor = v.booleano('concluida', { obrigatorio: true });
    v.verificar();
    return valor;
  });
  return comTransacao(async (client) => {
    if (!(await repo.travar(client, id))) throw new ErroNaoEncontrado('Atividade não encontrada');
    const atual = await repo.buscarPorId(client, id);
    const projeto = await repo.buscarProjeto(client, atual.projeto_id);
    if (STATUS_QUE_BLOQUEIAM_ALTERACAO.includes(projeto.status)) {
      throw new ErroConflito(`Não é possível alterar atividade de projeto ${projeto.status}`);
    }
    if (atual.concluida === concluida) return atual;
    await repo.definirConcluida(client, id, concluida);
    const depois = await repo.buscarPorId(client, id);
    await registrarAuditoria(client, {
      usuarioId: usuario ? usuario.id : null,
      acao: 'alterar_status',
      entidade: 'atividade',
      entidadeId: id,
      detalhes: { antes: { concluida: atual.concluida }, depois: { concluida } },
    });
    return depois;
  });
}

module.exports = { obter, listarDoProjeto, criar, editar, alterarStatus, validarAtividade, TURNOS };
