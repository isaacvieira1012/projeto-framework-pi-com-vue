// SQL do módulo visitas (SPEC-visitas.md).

const COLUNAS = `
  v.id, v.unidade_id, un.nome AS unidade_nome, v.responsavel_id, r.nome AS responsavel_nome,
  v.data, v.tipo, v.status, v.visitado, v.finalidade, v.observacoes, v.resultado`;

const JUNCOES = 'FROM visita v JOIN unidade un ON un.id = v.unidade_id JOIN usuario r ON r.id = v.responsavel_id';

const { escaparLike } = require('../utils/sql');

function montarFiltros(f) {
  const condicoes = [];
  const valores = [];
  const parametro = (valor) => `$${valores.push(valor)}`;
  for (const campo of ['responsavel_id', 'unidade_id', 'tipo', 'status']) {
    if (f[campo]) condicoes.push(`v.${campo} = ${parametro(f[campo])}`);
  }
  if (f.visitado) condicoes.push(`v.visitado ILIKE ${parametro(`%${escaparLike(f.visitado)}%`)}`);
  if (f.data_inicio) condicoes.push(`v.data >= ${parametro(f.data_inicio)}`);
  if (f.data_fim) condicoes.push(`v.data <= ${parametro(f.data_fim)}`);
  return { where: condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '', valores };
}

async function listar(executor, filtros, { limit, offset }) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(
    `SELECT ${COLUNAS} ${JUNCOES} ${where}
      ORDER BY v.data DESC, v.id DESC
      LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limit, offset],
  );
  return rows;
}

async function contar(executor, filtros) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(`SELECT count(*)::int AS total FROM visita v ${where}`, valores);
  return rows[0].total;
}

async function buscarPorId(executor, id) {
  const { rows } = await executor.query(`SELECT ${COLUNAS} ${JUNCOES} WHERE v.id = $1`, [id]);
  return rows[0] || null;
}

async function travar(executor, id) {
  const { rows } = await executor.query('SELECT id FROM visita WHERE id = $1 FOR UPDATE', [id]);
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
    `INSERT INTO visita (unidade_id, responsavel_id, data, tipo, status, visitado, finalidade, observacoes, resultado)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [d.unidade_id, d.responsavel_id, d.data, d.tipo, d.status, d.visitado, d.finalidade, d.observacoes, d.resultado],
  );
  return rows[0].id;
}

async function atualizar(executor, id, d) {
  await executor.query(
    `UPDATE visita SET unidade_id = $1, responsavel_id = $2, data = $3, tipo = $4, visitado = $5,
                       finalidade = $6, observacoes = $7, resultado = $8
      WHERE id = $9`,
    [d.unidade_id, d.responsavel_id, d.data, d.tipo, d.visitado, d.finalidade, d.observacoes, d.resultado, id],
  );
}

async function atualizarStatus(executor, id, { status, resultado, observacoes }) {
  await executor.query('UPDATE visita SET status = $1, resultado = $2, observacoes = $3 WHERE id = $4', [status, resultado, observacoes, id]);
}

// ---------------------------------------------------------------------------------------------
// Dashboard (RF06, tela Visitas)

function filtrosDashboard(f) {
  const condicoes = [
    '($1::date IS NULL OR v.data >= $1::date)',
    '($2::date IS NULL OR v.data <= $2::date)',
  ];
  const valores = [f.data_inicio, f.data_fim];
  if (f.unidade_id) condicoes.push(`v.unidade_id = $${valores.push(f.unidade_id)}`);
  return { where: `WHERE ${condicoes.join(' AND ')}`, valores };
}

async function dashboard(executor, f, limite = 10) {
  const { where, valores } = filtrosDashboard(f);
  const [totais, porMes, porTipo, recentes] = await Promise.all([
    executor.query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE v.status = 'realizada')::int AS realizadas,
              count(*) FILTER (WHERE v.status = 'agendada')::int AS agendadas,
              count(*) FILTER (WHERE v.status = 'cancelada')::int AS canceladas
         FROM visita v ${where}`,
      valores,
    ),
    executor.query(`SELECT to_char(date_trunc('month', v.data), 'YYYY-MM') AS rotulo, count(*)::int AS valor FROM visita v ${where} GROUP BY 1 ORDER BY 1`, valores),
    executor.query(
      `SELECT v.tipo AS rotulo, ROUND(count(*)::numeric / sum(count(*)) OVER (), 4)::float AS valor
         FROM visita v ${where} GROUP BY 1
        ORDER BY array_position(ARRAY['domiciliar', 'institucional', 'tecnica'], v.tipo::text)`,
      valores,
    ),
    executor.query(
      `SELECT v.visitado, r.nome AS responsavel, v.data, v.status
         ${JUNCOES} ${where}
        ORDER BY v.data DESC, v.id DESC LIMIT $${valores.length + 1}`,
      [...valores, limite],
    ),
  ]);
  return { totais: totais.rows[0], porMes: porMes.rows, porTipo: porTipo.rows, recentes: recentes.rows };
}

module.exports = {
  listar,
  contar,
  buscarPorId,
  travar,
  buscarUnidade,
  buscarUsuario,
  inserir,
  atualizar,
  atualizarStatus,
  dashboard,
};
