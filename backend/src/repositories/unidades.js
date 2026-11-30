// SQL do módulo unidades (SPEC-unidades.md).

const COLUNAS = 'u.id, u.nome, u.endereco, u.status';

function montarFiltros(f) {
  const condicoes = [];
  const valores = [];
  const parametro = (valor) => `$${valores.push(valor)}`;
  if (f.nome) condicoes.push(`u.nome ILIKE ${parametro(`%${f.nome.replace(/[\\%_]/g, (c) => `\\${c}`)}%`)}`);
  // Sem status pedido, a lista esconde as inativas (é a lista dos selects das telas).
  if (f.status) condicoes.push(`u.status = ${parametro(f.status)}`);
  else condicoes.push("u.status <> 'inativa'");
  return { where: `WHERE ${condicoes.join(' AND ')}`, valores };
}

async function listar(executor, filtros, { limit, offset }) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(
    `SELECT ${COLUNAS} FROM unidade u ${where}
      ORDER BY u.nome ASC, u.id ASC
      LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limit, offset],
  );
  return rows;
}

async function contar(executor, filtros) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(`SELECT count(*)::int AS total FROM unidade u ${where}`, valores);
  return rows[0].total;
}

async function buscarPorId(executor, id) {
  const { rows } = await executor.query(`SELECT ${COLUNAS} FROM unidade u WHERE u.id = $1`, [id]);
  return rows[0] || null;
}

async function buscarParaAtualizar(executor, id) {
  const { rows } = await executor.query(`SELECT ${COLUNAS} FROM unidade u WHERE u.id = $1 FOR UPDATE`, [id]);
  return rows[0] || null;
}

/** Nome repetido sem diferenciar maiúsculas, ignorando a própria unidade na edição. */
async function existeNome(executor, nome, exceto = null) {
  const { rows } = await executor.query(
    'SELECT 1 FROM unidade WHERE lower(nome) = lower($1) AND ($2::int IS NULL OR id <> $2) LIMIT 1',
    [nome, exceto],
  );
  return rows.length > 0;
}

async function inserir(executor, { nome, endereco }) {
  const { rows } = await executor.query(
    `INSERT INTO unidade (nome, endereco, status) VALUES ($1, $2, 'ativa') RETURNING id, nome, endereco, status`,
    [nome, endereco],
  );
  return rows[0];
}

async function atualizar(executor, id, { nome, endereco }) {
  const { rows } = await executor.query(
    'UPDATE unidade SET nome = $1, endereco = $2 WHERE id = $3 RETURNING id, nome, endereco, status',
    [nome, endereco, id],
  );
  return rows[0];
}

async function atualizarStatus(executor, id, status) {
  const { rows } = await executor.query(
    'UPDATE unidade SET status = $1 WHERE id = $2 RETURNING id, nome, endereco, status',
    [status, id],
  );
  return rows[0];
}

// ---------------------------------------------------------------------------------------------
// Dashboard Unidades

/** Quantas unidades há hoje em cada status (todas, inclusive as inativas). */
async function totaisPorStatus(executor) {
  const { rows } = await executor.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE status = 'ativa')::int AS ativas,
            count(*) FILTER (WHERE status = 'em_manutencao')::int AS em_manutencao,
            count(*) FILTER (WHERE status = 'inativa')::int AS inativas
       FROM unidade`,
  );
  return rows[0];
}

/** Total de unidades cadastradas até o fim de cada mês, nos `meses` meses que terminam no mês de `dataFim`. */
async function evolucaoMensal(executor, dataFim, meses = 6) {
  const { rows } = await executor.query(
    `SELECT to_char(m.inicio, 'YYYY-MM') AS rotulo,
            (SELECT count(*)::int FROM unidade u WHERE u.criado_em < m.inicio + interval '1 month') AS valor
       FROM generate_series(date_trunc('month', $1::date) - make_interval(months => $2 - 1),
                            date_trunc('month', $1::date), interval '1 month') AS m(inicio)
      ORDER BY m.inicio`,
    [dataFim, meses],
  );
  return rows;
}

/** As alterações mais recentes das unidades no período (o log de auditoria), com quem fez e o status atual. */
async function movimentacoes(executor, f, limite = 10) {
  const valores = [f.data_inicio, f.data_fim];
  const unidade = f.unidade_id ? ` AND un.id = $${valores.push(f.unidade_id)}` : '';
  const { rows } = await executor.query(
    `SELECT l.id, l.data_hora, l.acao, l.detalhes, un.nome AS unidade, un.status AS status_atual, us.nome AS responsavel
       FROM log_auditoria l
       JOIN unidade un ON un.id = l.entidade_id
       LEFT JOIN usuario us ON us.id = l.usuario_id
      WHERE l.entidade = 'unidade'
        AND ($1::date IS NULL OR l.data_hora >= $1::date)
        AND ($2::date IS NULL OR l.data_hora < ($2::date + 1))${unidade}
      ORDER BY l.data_hora DESC, l.id DESC
      LIMIT $${valores.length + 1}`,
    [...valores, limite],
  );
  return rows;
}

module.exports = {
  listar, contar, buscarPorId, buscarParaAtualizar, existeNome, inserir, atualizar, atualizarStatus,
  totaisPorStatus, evolucaoMensal, movimentacoes,
};
