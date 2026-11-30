// SQL dos painéis Início e Institucional (SPEC-dashboard-geral.md). Só leitura, direto no esquema.
// As fórmulas são as MESMAS dos dashboards de cada módulo (atendimentos sem cancelados, taxa FR1...);
// um teste de consistência confere que os números batem.

const noPeriodo = (coluna) => `($1::date IS NULL OR ${coluna} >= $1::date) AND ($2::date IS NULL OR ${coluna} <= $2::date)`;

/** Indicadores do Início num período ($1..$2, podendo ter limite aberto), com unidade opcional ($3). */
async function indicadoresDoPeriodo(executor, { data_inicio: inicio, data_fim: fim, unidade_id: unidade }) {
  const { rows } = await executor.query(
    `SELECT
       (SELECT count(*) FROM atendimento a
         WHERE ${noPeriodo('a.data')} AND a.situacao <> 'cancelado' AND ($3::int IS NULL OR a.unidade_id = $3))::int AS atendimentos,
       (SELECT count(DISTINCT a.beneficiario_id) FROM atendimento a
         WHERE ${noPeriodo('a.data')} AND a.situacao <> 'cancelado' AND ($3::int IS NULL OR a.unidade_id = $3))::int AS beneficiarios_atendidos,
       (SELECT ROUND((count(*) FILTER (WHERE f.status = 'presente'))::numeric / NULLIF(count(*), 0), 4)::float
          FROM frequencia f JOIN atividade at ON at.id = f.atividade_id JOIN projeto p ON p.id = at.projeto_id
         WHERE ${noPeriodo('at.data')} AND ($3::int IS NULL OR p.unidade_id = $3)) AS taxa_frequencia,
       (SELECT COALESCE(sum(r.quantidade_servida), 0) FROM refeicao r
         WHERE ${noPeriodo('r.data')} AND ($3::int IS NULL OR r.unidade_id = $3))::int AS refeicoes_servidas,
       (SELECT count(*) FROM visita v
         WHERE ${noPeriodo('v.data')} AND v.status = 'realizada' AND ($3::int IS NULL OR v.unidade_id = $3))::int AS visitas_realizadas,
       (SELECT COALESCE(sum(pv.horas), 0) FROM participacao_voluntario pv
          JOIN atividade at ON at.id = pv.atividade_id JOIN projeto p ON p.id = at.projeto_id
         WHERE ${noPeriodo('pv.data')} AND ($3::int IS NULL OR p.unidade_id = $3))::float AS horas_voluntariado,
       (SELECT count(*) FROM utilizacao_espaco ue JOIN espaco e ON e.id = ue.espaco_id
         WHERE ${noPeriodo('ue.data')} AND ue.status <> 'cancelada' AND ($3::int IS NULL OR e.unidade_id = $3))::int AS utilizacoes_espacos`,
    [inicio, fim, unidade],
  );
  return rows[0];
}

/** Retrato atual: bens ativos (situação ≠ inativo). */
async function bensAtivos(executor, unidade) {
  const { rows } = await executor.query(
    "SELECT count(*)::int AS total FROM patrimonio WHERE situacao <> 'inativo' AND ($1::int IS NULL OR unidade_id = $1)",
    [unidade],
  );
  return rows[0].total;
}

/** Painel Institucional (tela institucional.html). */
async function institucional(executor, { data_inicio: inicio, data_fim: fim, unidade_id: unidade }, limite = 10) {
  const valores = [inicio, fim, unidade];
  const [totais, porMes, porCategoria, projetos] = await Promise.all([
    executor.query(
      `SELECT
         (SELECT count(*) FROM atendimento a
           WHERE ${noPeriodo('a.data')} AND a.situacao <> 'cancelado' AND ($3::int IS NULL OR a.unidade_id = $3))::int AS atendimentos,
         -- Beneficiário não tem unidade: com unidade, conta os ativos atendidos nela no período.
         (CASE WHEN $3::int IS NULL THEN (SELECT count(*) FROM beneficiario WHERE ativo)
               ELSE (SELECT count(DISTINCT b.id) FROM beneficiario b JOIN atendimento a ON a.beneficiario_id = b.id
                      WHERE b.ativo AND a.unidade_id = $3 AND ${noPeriodo('a.data')} AND a.situacao <> 'cancelado') END)::int AS beneficiarios_ativos,
         (SELECT count(*) FROM projeto WHERE status = 'em_andamento' AND ($3::int IS NULL OR unidade_id = $3))::int AS projetos_em_andamento`,
      valores,
    ),
    executor.query(
      `SELECT to_char(date_trunc('month', a.data), 'YYYY-MM') AS rotulo, count(*)::int AS valor
         FROM atendimento a
        WHERE ${noPeriodo('a.data')} AND a.situacao <> 'cancelado' AND ($3::int IS NULL OR a.unidade_id = $3)
        GROUP BY 1 ORDER BY 1`,
      valores,
    ),
    // Projetos em andamento por categoria; um projeto com duas categorias conta nas duas.
    executor.query(
      `SELECT COALESCE(c.nome, 'Sem categoria') AS rotulo, count(*)::int AS valor
         FROM projeto p
         LEFT JOIN projeto_categoria pc ON pc.projeto_id = p.id
         LEFT JOIN categoria c ON c.id = pc.categoria_id
        WHERE p.status = 'em_andamento' AND ($1::int IS NULL OR p.unidade_id = $1)
        GROUP BY 1 ORDER BY valor DESC, rotulo`,
      [unidade],
    ),
    executor.query(
      `SELECT p.nome, u.nome AS responsavel, p.data_inicio, p.data_fim, p.status
         FROM projeto p JOIN usuario u ON u.id = p.responsavel_id
        WHERE p.status = 'em_andamento' AND ($1::int IS NULL OR p.unidade_id = $1)
        ORDER BY p.data_inicio DESC, p.id DESC LIMIT $2`,
      [unidade, limite],
    ),
  ]);
  return { totais: totais.rows[0], porMes: porMes.rows, porCategoria: porCategoria.rows, projetos: projetos.rows };
}

module.exports = { indicadoresDoPeriodo, bensAtivos, institucional };
