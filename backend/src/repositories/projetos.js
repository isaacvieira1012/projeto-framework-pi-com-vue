// SQL do módulo projetos. Cada função recebe o `executor`: o client da transação ou o pool.

const COLUNAS_DETALHE = `
  p.id, p.codigo, p.nome, p.descricao, p.objetivos, p.unidade_id, u.nome AS unidade_nome,
  p.responsavel_id, r.nome AS responsavel_nome, p.data_inicio, p.data_fim, p.status,
  COALESCE((
    SELECT json_agg(json_build_object('id', c.id, 'nome', c.nome) ORDER BY c.nome)
      FROM projeto_categoria pc
      JOIN categoria c ON c.id = pc.categoria_id
     WHERE pc.projeto_id = p.id
  ), '[]'::json) AS categorias`;

async function buscarPorId(executor, id) {
  const { rows } = await executor.query(
    `SELECT ${COLUNAS_DETALHE}
       FROM projeto p
       JOIN unidade u ON u.id = p.unidade_id
       JOIN usuario r ON r.id = p.responsavel_id
      WHERE p.id = $1`,
    [id],
  );
  return rows[0] || null;
}

// Ordenações permitidas: o valor de `ordenar` só escolhe um destes trechos fixos (nunca vai cru para o SQL).
const ORDENACOES = Object.freeze({
  data_inicio: 'p.data_inicio DESC, p.id DESC',
  nome: 'p.nome ASC, p.id ASC',
  codigo: 'p.codigo ASC',
});

const { escaparLike } = require('../utils/sql');

/** Monta o WHERE a partir dos filtros já validados. Devolve { where, valores }. */
function montarFiltros(f) {
  const condicoes = [];
  const valores = [];
  const parametro = (valor) => `$${valores.push(valor)}`;

  if (f.nome) condicoes.push(`p.nome ILIKE ${parametro(`%${escaparLike(f.nome)}%`)}`);
  if (f.codigo) condicoes.push(`p.codigo = ${parametro(f.codigo)}`);
  if (f.responsavel_id) condicoes.push(`p.responsavel_id = ${parametro(f.responsavel_id)}`);
  if (f.unidade_id) condicoes.push(`p.unidade_id = ${parametro(f.unidade_id)}`);
  if (f.status) condicoes.push(`p.status = ${parametro(f.status)}`);
  if (f.categoria_id) {
    condicoes.push(`EXISTS (SELECT 1 FROM projeto_categoria pc WHERE pc.projeto_id = p.id AND pc.categoria_id = ${parametro(f.categoria_id)})`);
  }
  // Sobreposição de intervalos: o projeto [data_inicio, data_fim ou sem fim] encosta no período pedido.
  if (f.data_fim) condicoes.push(`p.data_inicio <= ${parametro(f.data_fim)}`);
  if (f.data_inicio) condicoes.push(`(p.data_fim IS NULL OR p.data_fim >= ${parametro(f.data_inicio)})`);

  return { where: condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '', valores };
}

async function listar(executor, filtros, { limit, offset, ordenar = 'data_inicio' }) {
  const { where, valores } = montarFiltros(filtros);
  const ordem = ORDENACOES[ordenar] || ORDENACOES.data_inicio;
  const { rows } = await executor.query(
    `SELECT ${COLUNAS_DETALHE}
       FROM projeto p
       JOIN unidade u ON u.id = p.unidade_id
       JOIN usuario r ON r.id = p.responsavel_id
       ${where}
      ORDER BY ${ordem}
      LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limit, offset],
  );
  return rows;
}

async function contar(executor, filtros) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(`SELECT count(*)::int AS total FROM projeto p ${where}`, valores);
  return rows[0].total;
}

async function existeCodigo(executor, codigo, exceto = null) {
  const { rows } = await executor.query(
    'SELECT 1 FROM projeto WHERE codigo = $1 AND ($2::int IS NULL OR id <> $2) LIMIT 1',
    [codigo, exceto],
  );
  return rows.length > 0;
}

async function buscarUnidade(executor, id) {
  const { rows } = await executor.query('SELECT id, nome, status FROM unidade WHERE id = $1', [id]);
  return rows[0] || null;
}

async function buscarUsuario(executor, id) {
  const { rows } = await executor.query('SELECT id, nome, status FROM usuario WHERE id = $1', [id]);
  return rows[0] || null;
}

/** Devolve os ids da lista que existem em `categoria`. */
async function categoriasExistentes(executor, ids) {
  if (ids.length === 0) return [];
  const { rows } = await executor.query('SELECT id FROM categoria WHERE id = ANY($1::int[])', [ids]);
  return rows.map((linha) => linha.id);
}

async function inserir(executor, d) {
  const { rows } = await executor.query(
    `INSERT INTO projeto (codigo, nome, descricao, objetivos, unidade_id, responsavel_id, data_inicio, data_fim, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id`,
    [d.codigo, d.nome, d.descricao, d.objetivos, d.unidade_id, d.responsavel_id, d.data_inicio, d.data_fim, d.status],
  );
  return rows[0].id;
}

/** Substitui as categorias do projeto pela lista informada. */
async function definirCategorias(executor, projetoId, categoriaIds) {
  await executor.query('DELETE FROM projeto_categoria WHERE projeto_id = $1', [projetoId]);
  if (categoriaIds.length === 0) return;
  await executor.query(
    `INSERT INTO projeto_categoria (projeto_id, categoria_id)
     SELECT $1, unnest($2::int[])`,
    [projetoId, categoriaIds],
  );
}

/**
 * Resumo do projeto (RF20/RF21), todo calculado no banco. Taxas sem denominador voltam null (RNF16).
 * - Atendimentos cancelados não contam (mesma regra do dashboard de atendimentos, AT3).
 * - Taxa de frequência = presente / (presente + falta + falta_justificada) (FR1).
 */
async function resumo(executor, projetoId) {
  const { rows } = await executor.query(
    `WITH ativ AS (
       SELECT count(*)::int AS total, count(*) FILTER (WHERE concluida)::int AS concluidas
         FROM atividade WHERE projeto_id = $1
     ), atend AS (
       SELECT count(*)::int AS total, count(DISTINCT beneficiario_id)::int AS beneficiarios
         FROM atendimento WHERE projeto_id = $1 AND situacao <> 'cancelado'
     ), freq AS (
       SELECT count(*)::int AS total, count(*) FILTER (WHERE f.status = 'presente')::int AS presentes
         FROM frequencia f JOIN atividade a ON a.id = f.atividade_id
        WHERE a.projeto_id = $1
     )
     SELECT ativ.total AS total_atividades,
            ativ.concluidas AS atividades_concluidas,
            ROUND(100.0 * ativ.concluidas / NULLIF(ativ.total, 0), 1)::float AS percentual_concluido,
            atend.total AS total_atendimentos,
            atend.beneficiarios AS beneficiarios_atendidos,
            ROUND(freq.presentes::numeric / NULLIF(freq.total, 0), 4)::float AS taxa_frequencia
       FROM ativ, atend, freq`,
    [projetoId],
  );
  return rows[0];
}

/** Trava a linha do projeto até o fim da transação (edições simultâneas esperam a vez). */
async function travar(executor, id) {
  const { rows } = await executor.query('SELECT id FROM projeto WHERE id = $1 FOR UPDATE', [id]);
  return rows.length > 0;
}

async function atualizar(executor, id, d) {
  await executor.query(
    `UPDATE projeto
        SET codigo = $1, nome = $2, descricao = $3, objetivos = $4, unidade_id = $5,
            responsavel_id = $6, data_inicio = $7, data_fim = $8
      WHERE id = $9`,
    [d.codigo, d.nome, d.descricao, d.objetivos, d.unidade_id, d.responsavel_id, d.data_inicio, d.data_fim, id],
  );
}

async function atualizarStatus(executor, id, { status, dataFim }) {
  await executor.query('UPDATE projeto SET status = $1, data_fim = $2 WHERE id = $3', [status, dataFim, id]);
}

async function nomesDasCategorias(executor, ids) {
  if (ids.length === 0) return [];
  const { rows } = await executor.query(
    'SELECT nome FROM categoria WHERE id = ANY($1::int[]) ORDER BY nome',
    [ids],
  );
  return rows.map((linha) => linha.nome);
}

async function listarHistorico(executor, projetoId, { limit, offset }) {
  const { rows } = await executor.query(
    `SELECT h.id, h.data_hora, h.descricao, h.usuario_id, u.nome AS usuario_nome
       FROM historico_projeto h
       JOIN usuario u ON u.id = h.usuario_id
      WHERE h.projeto_id = $1
      ORDER BY h.data_hora DESC, h.id DESC
      LIMIT $2 OFFSET $3`,
    [projetoId, limit, offset],
  );
  return rows;
}

async function contarHistorico(executor, projetoId) {
  const { rows } = await executor.query(
    'SELECT count(*)::int AS total FROM historico_projeto WHERE projeto_id = $1',
    [projetoId],
  );
  return rows[0].total;
}

async function inserirHistorico(executor, { projetoId, usuarioId, descricao }) {
  await executor.query(
    'INSERT INTO historico_projeto (projeto_id, usuario_id, descricao) VALUES ($1, $2, $3)',
    [projetoId, usuarioId, descricao],
  );
}

module.exports = {
  ORDENACOES,
  listar,
  contar,
  buscarPorId,
  existeCodigo,
  buscarUnidade,
  buscarUsuario,
  categoriasExistentes,
  inserir,
  definirCategorias,
  inserirHistorico,
  resumo,
  travar,
  atualizar,
  atualizarStatus,
  nomesDasCategorias,
  listarHistorico,
  contarHistorico,
};
