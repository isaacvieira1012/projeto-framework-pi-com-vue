// SQL da tela Histórico (comparativo mês a mês). Só leitura. As fórmulas de atendimentos, beneficiários
// e frequência são as mesmas do Início (repositories/dashboard-geral.js), para os números baterem.

/** Quantos registros cada módulo tem em cada mês do ano ($1), com unidade opcional ($2). */
async function registrosPorMes(executor, ano, unidade) {
  const { rows } = await executor.query(
    `SELECT to_char(m.inicio, 'YYYY-MM') AS mes,
       (SELECT count(*) FROM atendimento a
         WHERE a.data >= m.inicio AND a.data < m.inicio + interval '1 month'
           AND ($2::int IS NULL OR a.unidade_id = $2))::int AS atendimentos,
       (SELECT count(*) FROM frequencia f JOIN atividade at ON at.id = f.atividade_id JOIN projeto p ON p.id = at.projeto_id
         WHERE at.data >= m.inicio AND at.data < m.inicio + interval '1 month'
           AND ($2::int IS NULL OR p.unidade_id = $2))::int AS frequencias,
       (SELECT count(*) FROM refeicao r
         WHERE r.data >= m.inicio AND r.data < m.inicio + interval '1 month'
           AND ($2::int IS NULL OR r.unidade_id = $2))::int AS refeicoes,
       (SELECT count(*) FROM visita v
         WHERE v.data >= m.inicio AND v.data < m.inicio + interval '1 month'
           AND ($2::int IS NULL OR v.unidade_id = $2))::int AS visitas
       FROM generate_series(make_date($1, 1, 1), make_date($1, 12, 1), interval '1 month') AS m(inicio)
      ORDER BY m.inicio`,
    [ano, unidade],
  );
  return rows;
}

/** Indicadores de um mês ($1 = primeiro dia, $2 = último dia), com unidade opcional ($3). */
async function indicadoresDoMes(executor, { inicio, fim }, unidade) {
  const { rows } = await executor.query(
    `SELECT
       (SELECT count(*) FROM atendimento a
         WHERE a.data BETWEEN $1 AND $2 AND a.situacao <> 'cancelado' AND ($3::int IS NULL OR a.unidade_id = $3))::int AS atendimentos,
       (SELECT count(DISTINCT a.beneficiario_id) FROM atendimento a
         WHERE a.data BETWEEN $1 AND $2 AND a.situacao <> 'cancelado' AND ($3::int IS NULL OR a.unidade_id = $3))::int AS beneficiarios_atendidos,
       -- Projeto ativo no mês: em andamento ou concluído, com vigência que encosta no mês (pendente e cancelado ficam fora).
       (SELECT count(*) FROM projeto p
         WHERE p.status IN ('em_andamento', 'concluido') AND p.data_inicio <= $2 AND (p.data_fim IS NULL OR p.data_fim >= $1)
           AND ($3::int IS NULL OR p.unidade_id = $3))::int AS projetos_ativos,
       (SELECT ROUND((count(*) FILTER (WHERE f.status = 'presente'))::numeric / NULLIF(count(*), 0) * 100, 1)::float
          FROM frequencia f JOIN atividade at ON at.id = f.atividade_id JOIN projeto p ON p.id = at.projeto_id
         WHERE at.data BETWEEN $1 AND $2 AND ($3::int IS NULL OR p.unidade_id = $3)) AS frequencia_media`,
    [inicio, fim, unidade],
  );
  return rows[0];
}

/**
 * Atendimentos (sem cancelados) por categoria do projeto, nos dois meses de uma vez.
 * Projeto com duas categorias conta nas duas (como no Institucional); atendimento sem projeto → 'Sem projeto'.
 */
async function atendimentosPorCategoria(executor, mesA, mesB, unidade) {
  const { rows } = await executor.query(
    `SELECT COALESCE(c.nome, CASE WHEN a.projeto_id IS NULL THEN 'Sem projeto' ELSE 'Sem categoria' END) AS rotulo,
            count(*) FILTER (WHERE a.data BETWEEN $1 AND $2)::int AS valor_a,
            count(*) FILTER (WHERE a.data BETWEEN $3 AND $4)::int AS valor_b
       FROM atendimento a
       LEFT JOIN projeto_categoria pc ON pc.projeto_id = a.projeto_id
       LEFT JOIN categoria c ON c.id = pc.categoria_id
      WHERE a.situacao <> 'cancelado' AND ($5::int IS NULL OR a.unidade_id = $5)
        AND (a.data BETWEEN $1 AND $2 OR a.data BETWEEN $3 AND $4)
      GROUP BY 1
      ORDER BY (count(*)) DESC, rotulo`,
    [mesA.inicio, mesA.fim, mesB.inicio, mesB.fim, unidade],
  );
  return rows;
}

module.exports = { registrosPorMes, indicadoresDoMes, atendimentosPorCategoria };
