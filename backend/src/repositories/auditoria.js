// SQL de log_auditoria. A gravação é usada por todos os módulos via utils/auditoria.js;
// as consultas da tela "Histórico" entram aqui no módulo `auditoria` (I9).

async function inserir(executor, { usuarioId, acao, entidade, entidadeId, detalhes }) {
  const { rows } = await executor.query(
    `INSERT INTO log_auditoria (usuario_id, acao, entidade, entidade_id, detalhes)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [usuarioId, acao, entidade, entidadeId, detalhes],
  );
  return rows[0].id;
}

/**
 * Alterações de um registro, da mais antiga para a mais recente, com quem fez (RF29: `correcoes` no detalhe).
 * `detalhes` volta como objeto; texto que não for JSON volta em `detalhes_texto`.
 */
async function listarDaEntidade(executor, entidade, entidadeId, acoes) {
  const { rows } = await executor.query(
    `SELECT l.id, l.data_hora, l.acao, l.usuario_id, u.nome AS usuario_nome, l.detalhes
       FROM log_auditoria l
       LEFT JOIN usuario u ON u.id = l.usuario_id
      WHERE l.entidade = $1 AND l.entidade_id = $2 AND l.acao = ANY($3::text[])
      ORDER BY l.data_hora ASC, l.id ASC`,
    [entidade, entidadeId, acoes],
  );
  return rows.map(({ detalhes, ...linha }) => {
    try {
      return { ...linha, detalhes: detalhes === null ? null : JSON.parse(detalhes) };
    } catch {
      return { ...linha, detalhes: null, detalhes_texto: detalhes };
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Tela "Histórico" (módulo auditoria, I9)

const COLUNAS = 'l.id, l.data_hora, l.usuario_id, u.nome AS usuario_nome, l.acao, l.entidade, l.entidade_id, l.detalhes';

function montarFiltros(f) {
  const condicoes = [];
  const valores = [];
  const parametro = (valor) => `$${valores.push(valor)}`;
  if (f.usuario_id) condicoes.push(`l.usuario_id = ${parametro(f.usuario_id)}`);
  if (f.acao) condicoes.push(`l.acao = ${parametro(f.acao)}`);
  if (f.entidade) condicoes.push(`l.entidade = ${parametro(f.entidade)}`);
  if (f.entidade_id) condicoes.push(`l.entidade_id = ${parametro(f.entidade_id)}`);
  if (f.data_inicio) condicoes.push(`l.data_hora >= ${parametro(f.data_inicio)}::date`);
  if (f.data_fim) condicoes.push(`l.data_hora < ${parametro(f.data_fim)}::date + 1`);
  return { where: condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '', valores };
}

async function listar(executor, filtros, { limit, offset }) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(
    `SELECT ${COLUNAS} FROM log_auditoria l LEFT JOIN usuario u ON u.id = l.usuario_id ${where}
      ORDER BY l.data_hora DESC, l.id DESC
      LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limit, offset],
  );
  return rows;
}

async function contar(executor, filtros) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(`SELECT count(*)::int AS total FROM log_auditoria l ${where}`, valores);
  return rows[0].total;
}

async function buscarPorId(executor, id) {
  const { rows } = await executor.query(`SELECT ${COLUNAS} FROM log_auditoria l LEFT JOIN usuario u ON u.id = l.usuario_id WHERE l.id = $1`, [id]);
  return rows[0] || null;
}

module.exports = { inserir, listarDaEntidade, listar, contar, buscarPorId };
