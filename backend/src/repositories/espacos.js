// SQL do módulo espacos (SPEC-espacos.md): espaços físicos e as utilizações (reservas) de cada um.

const COLUNAS_ESPACO = `
  e.id, e.unidade_id, un.nome AS unidade_nome, e.nome, e.tipo, e.capacidade, e.descricao, e.situacao`;

const JUNCOES_ESPACO = 'FROM espaco e JOIN unidade un ON un.id = e.unidade_id';

const COLUNAS_UTILIZACAO = `
  u.id, u.espaco_id, e.nome AS espaco_nome, e.unidade_id, un.nome AS unidade_nome,
  u.projeto_id, p.nome AS projeto_nome, u.responsavel_id, r.nome AS responsavel_nome,
  u.data, to_char(u.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(u.hora_fim, 'HH24:MI') AS hora_fim,
  u.atividade, u.qtd_participantes, u.status`;

const JUNCOES_UTILIZACAO = `
  FROM utilizacao_espaco u
  JOIN espaco e ON e.id = u.espaco_id
  JOIN unidade un ON un.id = e.unidade_id
  JOIN usuario r ON r.id = u.responsavel_id
  LEFT JOIN projeto p ON p.id = u.projeto_id`;

const { escaparLike } = require('../utils/sql');

// ---------------------------------------------------------------------------------------------
// Espaços

function montarFiltrosEspaco(f) {
  const condicoes = [];
  const valores = [];
  const parametro = (valor) => `$${valores.push(valor)}`;
  for (const campo of ['unidade_id', 'tipo', 'situacao']) {
    if (f[campo]) condicoes.push(`e.${campo} = ${parametro(f[campo])}`);
  }
  if (f.nome) condicoes.push(`e.nome ILIKE ${parametro(`%${escaparLike(f.nome)}%`)}`);
  if (f.capacidade_minima) condicoes.push(`e.capacidade >= ${parametro(f.capacidade_minima)}`);
  return { where: condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '', valores };
}

async function listar(executor, filtros, { limit, offset }) {
  const { where, valores } = montarFiltrosEspaco(filtros);
  const { rows } = await executor.query(
    `SELECT ${COLUNAS_ESPACO} ${JUNCOES_ESPACO} ${where}
      ORDER BY un.nome, e.nome, e.id
      LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limit, offset],
  );
  return rows;
}

async function contar(executor, filtros) {
  const { where, valores } = montarFiltrosEspaco(filtros);
  const { rows } = await executor.query(`SELECT count(*)::int AS total FROM espaco e ${where}`, valores);
  return rows[0].total;
}

async function buscarPorId(executor, id) {
  const { rows } = await executor.query(`SELECT ${COLUNAS_ESPACO} ${JUNCOES_ESPACO} WHERE e.id = $1`, [id]);
  return rows[0] || null;
}

/** Trava a linha do espaço: serializa as reservas do mesmo espaço (regra 4, concorrência). */
async function travar(executor, id) {
  const { rows } = await executor.query('SELECT id FROM espaco WHERE id = $1 FOR UPDATE', [id]);
  return rows.length > 0;
}

async function existeNome(executor, unidadeId, nome, exceto = null) {
  const { rows } = await executor.query(
    'SELECT 1 FROM espaco WHERE unidade_id = $1 AND lower(nome) = lower($2) AND ($3::int IS NULL OR id <> $3)',
    [unidadeId, nome, exceto],
  );
  return rows.length > 0;
}

/** O espaço já tem bens ou utilizações? (não pode trocar de unidade) */
async function temVinculos(executor, id) {
  const { rows } = await executor.query(
    `SELECT EXISTS (SELECT 1 FROM patrimonio WHERE espaco_id = $1)
         OR EXISTS (SELECT 1 FROM utilizacao_espaco WHERE espaco_id = $1) AS tem`,
    [id],
  );
  return rows[0].tem;
}

async function buscarUnidade(executor, id) {
  const { rows } = await executor.query('SELECT id, status FROM unidade WHERE id = $1', [id]);
  return rows[0] || null;
}

async function buscarUsuario(executor, id) {
  const { rows } = await executor.query('SELECT id, status FROM usuario WHERE id = $1', [id]);
  return rows[0] || null;
}

async function buscarProjeto(executor, id) {
  const { rows } = await executor.query('SELECT id, status, unidade_id FROM projeto WHERE id = $1', [id]);
  return rows[0] || null;
}

async function inserir(executor, d) {
  const { rows } = await executor.query(
    `INSERT INTO espaco (unidade_id, nome, tipo, capacidade, descricao, situacao)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [d.unidade_id, d.nome, d.tipo, d.capacidade, d.descricao, d.situacao],
  );
  return rows[0].id;
}

async function atualizar(executor, id, d) {
  await executor.query(
    'UPDATE espaco SET unidade_id = $1, nome = $2, tipo = $3, capacidade = $4, descricao = $5 WHERE id = $6',
    [d.unidade_id, d.nome, d.tipo, d.capacidade, d.descricao, id],
  );
}

async function atualizarSituacao(executor, id, situacao) {
  await executor.query('UPDATE espaco SET situacao = $1 WHERE id = $2', [situacao, id]);
}

// ---------------------------------------------------------------------------------------------
// Utilizações

function montarFiltrosUtilizacao(f) {
  const condicoes = [];
  const valores = [];
  const parametro = (valor) => `$${valores.push(valor)}`;
  if (f.espaco_id) condicoes.push(`u.espaco_id = ${parametro(f.espaco_id)}`);
  if (f.unidade_id) condicoes.push(`e.unidade_id = ${parametro(f.unidade_id)}`);
  if (f.responsavel_id) condicoes.push(`u.responsavel_id = ${parametro(f.responsavel_id)}`);
  if (f.status) condicoes.push(`u.status = ${parametro(f.status)}`);
  if (f.data_inicio) condicoes.push(`u.data >= ${parametro(f.data_inicio)}`);
  if (f.data_fim) condicoes.push(`u.data <= ${parametro(f.data_fim)}`);
  return { where: condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '', valores };
}

async function listarUtilizacoes(executor, filtros, { limit, offset }, ordem = 'DESC') {
  const { where, valores } = montarFiltrosUtilizacao(filtros);
  const sentido = ordem === 'ASC' ? 'ASC' : 'DESC';
  const { rows } = await executor.query(
    `SELECT ${COLUNAS_UTILIZACAO} ${JUNCOES_UTILIZACAO} ${where}
      ORDER BY u.data ${sentido}, u.hora_inicio ${sentido}, u.id ${sentido}
      LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limit, offset],
  );
  return rows;
}

async function contarUtilizacoes(executor, filtros) {
  const { where, valores } = montarFiltrosUtilizacao(filtros);
  const { rows } = await executor.query(`SELECT count(*)::int AS total FROM utilizacao_espaco u JOIN espaco e ON e.id = u.espaco_id ${where}`, valores);
  return rows[0].total;
}

async function proximasReservas(executor, espacoId, hoje, limite = 5) {
  const { rows } = await executor.query(
    `SELECT ${COLUNAS_UTILIZACAO} ${JUNCOES_UTILIZACAO}
      WHERE u.espaco_id = $1 AND u.status = 'confirmada' AND u.data >= $2
      ORDER BY u.data, u.hora_inicio, u.id LIMIT $3`,
    [espacoId, hoje, limite],
  );
  return rows;
}

async function buscarUtilizacao(executor, id) {
  const { rows } = await executor.query(`SELECT ${COLUNAS_UTILIZACAO} ${JUNCOES_UTILIZACAO} WHERE u.id = $1`, [id]);
  return rows[0] || null;
}

async function buscarEspacoDaUtilizacao(executor, id) {
  const { rows } = await executor.query('SELECT espaco_id FROM utilizacao_espaco WHERE id = $1', [id]);
  return rows[0] ? rows[0].espaco_id : null;
}

/** Regra 4: utilização ativa do mesmo espaço e dia cujo horário se sobrepõe (encostar não conflita). */
async function buscarConflito(executor, { espaco_id, data, hora_inicio, hora_fim }, exceto = null) {
  const { rows } = await executor.query(
    `SELECT u.id, u.data, to_char(u.hora_inicio, 'HH24:MI') AS hora_inicio, to_char(u.hora_fim, 'HH24:MI') AS hora_fim,
            COALESCE(u.atividade, p.nome) AS atividade
       FROM utilizacao_espaco u LEFT JOIN projeto p ON p.id = u.projeto_id
      WHERE u.espaco_id = $1 AND u.data = $2 AND u.status IN ('confirmada', 'realizada')
        AND u.hora_inicio < $4::time AND $3::time < COALESCE(u.hora_fim, u.hora_inicio + interval '1 minute')
        AND ($5::int IS NULL OR u.id <> $5)
      ORDER BY u.hora_inicio LIMIT 1`,
    [espaco_id, data, hora_inicio, hora_fim, exceto],
  );
  return rows[0] || null;
}

async function inserirUtilizacao(executor, d) {
  const { rows } = await executor.query(
    `INSERT INTO utilizacao_espaco (espaco_id, projeto_id, responsavel_id, data, hora_inicio, hora_fim, atividade, qtd_participantes, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
    [d.espaco_id, d.projeto_id, d.responsavel_id, d.data, d.hora_inicio, d.hora_fim, d.atividade, d.qtd_participantes, d.status],
  );
  return rows[0].id;
}

async function atualizarUtilizacao(executor, id, d) {
  await executor.query(
    `UPDATE utilizacao_espaco SET projeto_id = $1, responsavel_id = $2, data = $3, hora_inicio = $4, hora_fim = $5,
                                  atividade = $6, qtd_participantes = $7
      WHERE id = $8`,
    [d.projeto_id, d.responsavel_id, d.data, d.hora_inicio, d.hora_fim, d.atividade, d.qtd_participantes, id],
  );
}

async function atualizarStatusUtilizacao(executor, id, { status, qtd_participantes }) {
  await executor.query('UPDATE utilizacao_espaco SET status = $1, qtd_participantes = $2 WHERE id = $3', [status, qtd_participantes, id]);
}

// ---------------------------------------------------------------------------------------------
// Dashboard (RF13, RNF19)

async function dashboard(executor, f, hoje, limite = 10) {
  const valores = [f.data_inicio, f.data_fim, f.unidade_id ?? null];
  const noPeriodo = '($1::date IS NULL OR u.data >= $1::date) AND ($2::date IS NULL OR u.data <= $2::date) AND ($3::int IS NULL OR e.unidade_id = $3)';
  const horas = "EXTRACT(EPOCH FROM (u.hora_fim - u.hora_inicio)) / 3600.0";
  const [espacos, totais, porEspaco, porMes, porTipo, proximas] = await Promise.all([
    executor.query(
      `SELECT count(*) FILTER (WHERE situacao = 'disponivel')::int AS disponiveis,
              count(*) FILTER (WHERE situacao = 'em_manutencao')::int AS em_manutencao
         FROM espaco e WHERE ($1::int IS NULL OR e.unidade_id = $1)`,
      [f.unidade_id ?? null],
    ),
    executor.query(
      `SELECT count(*)::int AS registros,
              count(*) FILTER (WHERE u.status IN ('confirmada', 'realizada'))::int AS utilizacoes,
              ROUND(COALESCE(sum(${horas}) FILTER (WHERE u.status = 'realizada'), 0)::numeric, 1)::float AS horas,
              COALESCE(sum(u.qtd_participantes) FILTER (WHERE u.status = 'realizada'), 0)::int AS participantes
         FROM utilizacao_espaco u JOIN espaco e ON e.id = u.espaco_id WHERE ${noPeriodo}`,
      valores,
    ),
    executor.query(
      `SELECT e.nome AS rotulo, ROUND(sum(${horas})::numeric, 1)::float AS valor
         FROM utilizacao_espaco u JOIN espaco e ON e.id = u.espaco_id
        WHERE ${noPeriodo} AND u.status = 'realizada' AND u.hora_fim IS NOT NULL
        GROUP BY e.id, e.nome ORDER BY valor DESC, e.nome LIMIT 10`,
      valores,
    ),
    executor.query(
      `SELECT to_char(date_trunc('month', u.data), 'YYYY-MM') AS rotulo, count(*)::int AS valor
         FROM utilizacao_espaco u JOIN espaco e ON e.id = u.espaco_id
        WHERE ${noPeriodo} AND u.status IN ('confirmada', 'realizada') GROUP BY 1 ORDER BY 1`,
      valores,
    ),
    executor.query(
      `SELECT e.tipo AS rotulo, count(*)::int AS valor
         FROM utilizacao_espaco u JOIN espaco e ON e.id = u.espaco_id
        WHERE ${noPeriodo} AND u.status IN ('confirmada', 'realizada') GROUP BY 1 ORDER BY valor DESC, 1`,
      valores,
    ),
    executor.query(
      `SELECT u.data, to_char(u.hora_inicio, 'HH24:MI') || '–' || COALESCE(to_char(u.hora_fim, 'HH24:MI'), '?') AS horario,
              e.nome AS espaco, un.nome AS unidade, COALESCE(u.atividade, p.nome) AS atividade, r.nome AS responsavel
         ${JUNCOES_UTILIZACAO}
        WHERE u.status = 'confirmada' AND u.data >= $1 AND ($2::int IS NULL OR e.unidade_id = $2)
        ORDER BY u.data, u.hora_inicio, u.id LIMIT $3`,
      [hoje, f.unidade_id ?? null, limite],
    ),
  ]);
  return {
    espacos: espacos.rows[0],
    totais: totais.rows[0],
    porEspaco: porEspaco.rows,
    porMes: porMes.rows,
    porTipo: porTipo.rows,
    proximas: proximas.rows,
  };
}

/**
 * Números da tela Espaços que não dependem de reserva (retrato de hoje) e a taxa de ocupação por mês.
 * Taxa de ocupação = horas reservadas (confirmadas ou realizadas) ÷ horas disponíveis, onde horas disponíveis =
 * espaços não inativos × dias úteis do mês dentro do período × `horasPorDia`. Vai de 0 a 1.
 */
async function painelTelaEspacos(executor, f, hoje, horasPorDia) {
  const unidade = f.unidade_id ?? null;
  const [situacao, reservadosHoje, porTipo, ocupacao] = await Promise.all([
    executor.query(
      `SELECT count(*) FILTER (WHERE situacao <> 'inativo')::int AS total,
              count(*) FILTER (WHERE situacao = 'inativo')::int AS inativos
         FROM espaco e WHERE ($1::int IS NULL OR e.unidade_id = $1)`,
      [unidade],
    ),
    executor.query(
      `SELECT count(DISTINCT e.id)::int AS reservados
         FROM espaco e JOIN utilizacao_espaco u ON u.espaco_id = e.id
        WHERE e.situacao = 'disponivel' AND u.data = $1 AND u.status IN ('confirmada', 'realizada')
          AND ($2::int IS NULL OR e.unidade_id = $2)`,
      [hoje, unidade],
    ),
    executor.query(
      `SELECT e.tipo AS rotulo, count(*)::int AS valor
         FROM espaco e WHERE e.situacao <> 'inativo' AND ($1::int IS NULL OR e.unidade_id = $1)
        GROUP BY 1 ORDER BY valor DESC, 1`,
      [unidade],
    ),
    executor.query(
      `WITH dias AS (
         SELECT d::date AS dia FROM generate_series($1::date, $2::date, interval '1 day') AS d
          WHERE EXTRACT(ISODOW FROM d) < 6
       ), meses AS (
         SELECT date_trunc('month', dia) AS mes, count(*) AS dias_uteis FROM dias GROUP BY 1
       ), espacos AS (
         SELECT count(*) AS n FROM espaco e WHERE e.situacao <> 'inativo' AND ($3::int IS NULL OR e.unidade_id = $3)
       ), uso AS (
         SELECT date_trunc('month', u.data) AS mes,
                sum(EXTRACT(EPOCH FROM (u.hora_fim - u.hora_inicio)) / 3600.0) AS horas
           FROM utilizacao_espaco u JOIN espaco e ON e.id = u.espaco_id
          WHERE u.data BETWEEN $1 AND $2 AND u.status IN ('confirmada', 'realizada') AND u.hora_fim IS NOT NULL
            AND ($3::int IS NULL OR e.unidade_id = $3)
          GROUP BY 1
       )
       SELECT to_char(m.mes, 'YYYY-MM') AS rotulo,
              CASE WHEN es.n = 0 THEN NULL
                   ELSE ROUND((COALESCE(uso.horas, 0) / (es.n * m.dias_uteis * $4))::numeric, 4)::float END AS valor
         FROM meses m CROSS JOIN espacos es LEFT JOIN uso ON uso.mes = m.mes
        ORDER BY m.mes`,
      [f.data_inicio, f.data_fim, unidade, horasPorDia],
    ),
  ]);
  return {
    situacao: situacao.rows[0],
    reservadosHoje: reservadosHoje.rows[0].reservados,
    porTipoDeEspaco: porTipo.rows,
    ocupacao: ocupacao.rows,
  };
}

module.exports = {
  painelTelaEspacos,
  listar,
  contar,
  buscarPorId,
  travar,
  existeNome,
  temVinculos,
  buscarUnidade,
  buscarUsuario,
  buscarProjeto,
  inserir,
  atualizar,
  atualizarSituacao,
  listarUtilizacoes,
  contarUtilizacoes,
  proximasReservas,
  buscarUtilizacao,
  buscarEspacoDaUtilizacao,
  buscarConflito,
  inserirUtilizacao,
  atualizarUtilizacao,
  atualizarStatusUtilizacao,
  dashboard,
};
