// SQL do módulo refeições (SPEC-refeicoes.md).

const COLUNAS = `
  f.id, f.unidade_id, un.nome AS unidade_nome, f.responsavel_id, r.nome AS responsavel_nome,
  f.data, f.tipo_refeicao, f.quantidade_servida, f.beneficiarios_atendidos, f.desperdicio_kg::float AS desperdicio_kg,
  f.producao_kg::float AS producao_kg`;

const JUNCOES = 'FROM refeicao f JOIN unidade un ON un.id = f.unidade_id JOIN usuario r ON r.id = f.responsavel_id';

function montarFiltros(f) {
  const condicoes = [];
  const valores = [];
  const parametro = (valor) => `$${valores.push(valor)}`;
  for (const campo of ['unidade_id', 'tipo_refeicao', 'responsavel_id']) {
    if (f[campo]) condicoes.push(`f.${campo} = ${parametro(f[campo])}`);
  }
  if (f.data_inicio) condicoes.push(`f.data >= ${parametro(f.data_inicio)}`);
  if (f.data_fim) condicoes.push(`f.data <= ${parametro(f.data_fim)}`);
  return { where: condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '', valores };
}

async function listar(executor, filtros, { limit, offset }) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(
    `SELECT ${COLUNAS} ${JUNCOES} ${where}
      ORDER BY f.data DESC, f.id DESC
      LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limit, offset],
  );
  return rows;
}

async function contar(executor, filtros) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(`SELECT count(*)::int AS total FROM refeicao f ${where}`, valores);
  return rows[0].total;
}

async function buscarPorId(executor, id) {
  const { rows } = await executor.query(`SELECT ${COLUNAS} ${JUNCOES} WHERE f.id = $1`, [id]);
  return rows[0] || null;
}

async function travar(executor, id) {
  const { rows } = await executor.query('SELECT id FROM refeicao WHERE id = $1 FOR UPDATE', [id]);
  return rows.length > 0;
}

/** Regra 4: um registro por unidade, data e tipo de refeição. */
async function existeRegistro(executor, { unidade_id: unidadeId, data, tipo_refeicao: tipo }, exceto = null) {
  const { rows } = await executor.query(
    'SELECT 1 FROM refeicao WHERE unidade_id = $1 AND data = $2 AND tipo_refeicao = $3 AND ($4::int IS NULL OR id <> $4)',
    [unidadeId, data, tipo, exceto],
  );
  return rows.length > 0;
}

async function buscarUnidade(executor, id) {
  const { rows } = await executor.query('SELECT id, status FROM unidade WHERE id = $1', [id]);
  return rows[0] || null;
}

async function buscarUsuario(executor, id) {
  const { rows } = await executor.query('SELECT id, status FROM usuario WHERE id = $1', [id]);
  return rows[0] || null;
}

async function inserir(executor, d) {
  const { rows } = await executor.query(
    `INSERT INTO refeicao (unidade_id, responsavel_id, data, tipo_refeicao, quantidade_servida, beneficiarios_atendidos, desperdicio_kg, producao_kg)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [d.unidade_id, d.responsavel_id, d.data, d.tipo_refeicao, d.quantidade_servida, d.beneficiarios_atendidos, d.desperdicio_kg, d.producao_kg ?? null],
  );
  return rows[0].id;
}

async function atualizar(executor, id, d) {
  await executor.query(
    `UPDATE refeicao SET unidade_id = $1, responsavel_id = $2, data = $3, tipo_refeicao = $4,
                         quantidade_servida = $5, beneficiarios_atendidos = $6, desperdicio_kg = $7, producao_kg = $8
      WHERE id = $9`,
    [d.unidade_id, d.responsavel_id, d.data, d.tipo_refeicao, d.quantidade_servida, d.beneficiarios_atendidos, d.desperdicio_kg, d.producao_kg ?? null, id],
  );
}

// ---------------------------------------------------------------------------------------------
// Dashboard (RF11). SUM de coluna só com NULL dá NULL: "não informado" nunca vira 0.

async function dashboard(executor, f, limite = 10) {
  const condicoes = [
    '($1::date IS NULL OR f.data >= $1::date)',
    '($2::date IS NULL OR f.data <= $2::date)',
  ];
  const valores = [f.data_inicio, f.data_fim];
  if (f.unidade_id) condicoes.push(`f.unidade_id = $${valores.push(f.unidade_id)}`);
  const where = `WHERE ${condicoes.join(' AND ')}`;
  const [totais, porMes, porTipo, recentes] = await Promise.all([
    executor.query(
      `SELECT count(*)::int AS registros,
              COALESCE(sum(f.quantidade_servida), 0)::int AS servidas,
              ROUND(sum(f.quantidade_servida)::numeric / NULLIF(count(DISTINCT f.data), 0), 2)::float AS media_por_dia,
              sum(f.beneficiarios_atendidos)::int AS beneficiarios,
              sum(f.desperdicio_kg)::float AS desperdicio,
              -- Desperdício % (migration 018): só registros com desperdício E produção informados.
              ROUND(sum(f.desperdicio_kg) FILTER (WHERE f.producao_kg IS NOT NULL)
                    / NULLIF(sum(f.producao_kg) FILTER (WHERE f.desperdicio_kg IS NOT NULL), 0) * 100, 1)::float AS desperdicio_percentual
         FROM refeicao f ${where}`,
      valores,
    ),
    executor.query(`SELECT to_char(date_trunc('month', f.data), 'YYYY-MM') AS rotulo, sum(f.quantidade_servida)::int AS valor FROM refeicao f ${where} GROUP BY 1 ORDER BY 1`, valores),
    executor.query(
      `SELECT f.tipo_refeicao AS rotulo, sum(f.quantidade_servida)::int AS valor FROM refeicao f ${where}
        GROUP BY 1 ORDER BY array_position(ARRAY['cafe_da_manha', 'almoco', 'lanche', 'jantar'], f.tipo_refeicao::text)`,
      valores,
    ),
    executor.query(
      `SELECT f.data, un.nome AS unidade, f.tipo_refeicao, f.quantidade_servida, f.beneficiarios_atendidos,
              f.desperdicio_kg::float AS desperdicio_kg, r.nome AS responsavel
         ${JUNCOES} ${where}
        ORDER BY f.data DESC, f.id DESC LIMIT $${valores.length + 1}`,
      [...valores, limite],
    ),
  ]);
  return { totais: totais.rows[0], porMes: porMes.rows, porTipo: porTipo.rows, recentes: recentes.rows };
}

/** Refeições servidas em cada um dos `meses` meses que terminam no mês de `dataFim` (mês sem registro = 0). */
async function evolucaoMensal(executor, { data_fim: dataFim, unidade_id: unidadeId }, meses = 6) {
  const { rows } = await executor.query(
    `SELECT to_char(m.inicio, 'YYYY-MM') AS rotulo,
            (SELECT COALESCE(sum(f.quantidade_servida), 0)::int FROM refeicao f
              WHERE f.data >= m.inicio AND f.data < m.inicio + interval '1 month'
                AND ($3::int IS NULL OR f.unidade_id = $3)) AS valor
       FROM generate_series(date_trunc('month', $1::date) - make_interval(months => $2 - 1),
                            date_trunc('month', $1::date), interval '1 month') AS m(inicio)
      ORDER BY m.inicio`,
    [dataFim, meses, unidadeId ?? null],
  );
  return rows;
}

module.exports = {
  listar,
  contar,
  buscarPorId,
  travar,
  existeRegistro,
  buscarUnidade,
  buscarUsuario,
  inserir,
  atualizar,
  dashboard,
  evolucaoMensal,
};
