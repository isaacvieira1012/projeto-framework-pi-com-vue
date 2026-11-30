// SQL do módulo frequência (SPEC-frequencia.md). Devolve o CPF sem máscara: quem mascara é o service.

const COLUNAS = `
  f.id, f.atividade_id, a.nome AS atividade_nome, a.data AS atividade_data, a.turno AS atividade_turno,
  a.projeto_id, p.nome AS projeto_nome, f.beneficiario_id, b.nome AS beneficiario_nome, b.cpf AS beneficiario_cpf,
  f.status, f.justificativa, f.registrado_por, r.nome AS registrado_por_nome, f.registrado_em`;

const JUNCOES = `
  FROM frequencia f
  JOIN atividade a ON a.id = f.atividade_id
  JOIN projeto p ON p.id = a.projeto_id
  JOIN beneficiario b ON b.id = f.beneficiario_id
  JOIN usuario r ON r.id = f.registrado_por`;

function montarFiltros(f) {
  const condicoes = [];
  const valores = [];
  const parametro = (valor) => `$${valores.push(valor)}`;
  if (f.atividade_id) condicoes.push(`f.atividade_id = ${parametro(f.atividade_id)}`);
  if (f.projeto_id) condicoes.push(`a.projeto_id = ${parametro(f.projeto_id)}`);
  if (f.beneficiario_id) condicoes.push(`f.beneficiario_id = ${parametro(f.beneficiario_id)}`);
  if (f.status) condicoes.push(`f.status = ${parametro(f.status)}`);
  if (f.turno) condicoes.push(`a.turno = ${parametro(f.turno)}`);
  // O período é sempre pela data da atividade (P15: obrigatória).
  if (f.data_inicio) condicoes.push(`a.data >= ${parametro(f.data_inicio)}`);
  if (f.data_fim) condicoes.push(`a.data <= ${parametro(f.data_fim)}`);
  return { where: condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '', valores };
}

async function listar(executor, filtros, { limit, offset, ordem = 'recentes' }) {
  const { where, valores } = montarFiltros(filtros);
  const ordenacao = ordem === 'chamada' ? 'b.nome ASC, f.id ASC' : 'a.data DESC, f.id DESC';
  const { rows } = await executor.query(
    `SELECT ${COLUNAS} ${JUNCOES} ${where}
      ORDER BY ${ordenacao}
      LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limit, offset],
  );
  return rows;
}

async function contar(executor, filtros) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(
    `SELECT count(*)::int AS total FROM frequencia f JOIN atividade a ON a.id = f.atividade_id ${where}`,
    valores,
  );
  return rows[0].total;
}

async function buscarPorId(executor, id) {
  const { rows } = await executor.query(`SELECT ${COLUNAS} ${JUNCOES} WHERE f.id = $1`, [id]);
  return rows[0] || null;
}

async function buscarPorIds(executor, ids) {
  if (!ids.length) return [];
  const { rows } = await executor.query(
    `SELECT ${COLUNAS} ${JUNCOES}
      WHERE f.id = ANY($1::int[])
      ORDER BY array_position($1::int[], f.id)`,
    [ids],
  );
  return rows;
}

async function travar(executor, id) {
  const { rows } = await executor.query('SELECT id FROM frequencia WHERE id = $1 FOR UPDATE', [id]);
  return rows.length > 0;
}

/** Atividade com os dados do projeto que as regras 1 e 2 usam. */
async function buscarAtividade(executor, id) {
  const { rows } = await executor.query(
    `SELECT a.id, a.data, a.projeto_id, p.status AS projeto_status, p.data_fim AS projeto_data_fim
       FROM atividade a JOIN projeto p ON p.id = a.projeto_id
      WHERE a.id = $1`,
    [id],
  );
  return rows[0] || null;
}

/** Beneficiários do lote com o que a regra 4 precisa: existe, está ativo, está vinculado ao projeto na data. */
async function situacaoDosBeneficiarios(executor, ids, projetoId, data) {
  const { rows } = await executor.query(
    `SELECT b.id, b.ativo,
            EXISTS (SELECT 1 FROM beneficiario_projeto bp
                     WHERE bp.beneficiario_id = b.id AND bp.projeto_id = $2
                       AND bp.data_entrada <= $3 AND (bp.data_saida IS NULL OR bp.data_saida >= $3)) AS vinculado
       FROM beneficiario b
      WHERE b.id = ANY($1::int[])`,
    [ids, projetoId, data],
  );
  return new Map(rows.map((linha) => [linha.id, linha]));
}

/** Beneficiários do lote que já têm frequência nesta atividade (regra 6). */
async function jaRegistrados(executor, atividadeId, ids) {
  const { rows } = await executor.query(
    'SELECT beneficiario_id FROM frequencia WHERE atividade_id = $1 AND beneficiario_id = ANY($2::int[])',
    [atividadeId, ids],
  );
  return rows.map((linha) => linha.beneficiario_id);
}

async function inserir(executor, { atividadeId, beneficiarioId, status, justificativa, registradoPor }) {
  const { rows } = await executor.query(
    `INSERT INTO frequencia (atividade_id, beneficiario_id, status, justificativa, registrado_por)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [atividadeId, beneficiarioId, status, justificativa, registradoPor],
  );
  return rows[0].id;
}

/** Insere toda a chamada de uma atividade em um único comando SQL (elimina N+1 de até 400 queries). */
async function inserirLote(executor, { atividadeId, registradoPor, registros }) {
  const beneficiarioIds = registros.map((r) => r.beneficiario_id);
  const statuses = registros.map((r) => r.status);
  const justificativas = registros.map((r) => r.justificativa ?? null);
  const { rows } = await executor.query(
    `INSERT INTO frequencia (atividade_id, beneficiario_id, status, justificativa, registrado_por)
     SELECT $1, u.beneficiario_id, u.status, u.justificativa, $2
       FROM unnest($3::int[], $4::varchar[], $5::varchar[]) AS u(beneficiario_id, status, justificativa)
     RETURNING id`,
    [atividadeId, registradoPor, beneficiarioIds, statuses, justificativas],
  );
  return rows.map((r) => r.id);
}

async function corrigir(executor, id, { status, justificativa }) {
  await executor.query('UPDATE frequencia SET status = $1, justificativa = $2 WHERE id = $3', [status, justificativa, id]);
}

// ---------------------------------------------------------------------------------------------
// Dashboard (RF28, T25). Período pela data da atividade; unidade pela unidade do projeto.
// Taxa = presente / (presente + falta + falta_justificada) (FR1); sem registros → NULL (RNF16).

const TAXA = "ROUND((count(*) FILTER (WHERE f.status = 'presente'))::numeric / NULLIF(count(*), 0), 4)::float";

function filtrosDashboard(f) {
  const condicoes = [
    '($1::date IS NULL OR at.data >= $1::date)',
    '($2::date IS NULL OR at.data <= $2::date)',
  ];
  const valores = [f.data_inicio, f.data_fim];
  if (f.unidade_id) condicoes.push(`p.unidade_id = $${valores.push(f.unidade_id)}`);
  if (f.projeto_id) condicoes.push(`at.projeto_id = $${valores.push(f.projeto_id)}`);
  return {
    base: `FROM frequencia f JOIN atividade at ON at.id = f.atividade_id JOIN projeto p ON p.id = at.projeto_id
           WHERE ${condicoes.join(' AND ')}`,
    valores,
  };
}

async function totaisDashboard(executor, filtros) {
  const { base, valores } = filtrosDashboard(filtros);
  const { rows } = await executor.query(
    `SELECT count(*)::int AS registros,
            count(*) FILTER (WHERE f.status = 'presente')::int AS presencas,
            count(*) FILTER (WHERE f.status = 'falta')::int AS faltas,
            count(*) FILTER (WHERE f.status = 'falta_justificada')::int AS faltas_justificadas,
            count(DISTINCT f.atividade_id)::int AS atividades,
            ${TAXA} AS taxa
       ${base}`,
    valores,
  );
  return rows[0];
}

async function seriesDashboard(executor, filtros) {
  const { base, valores } = filtrosDashboard(filtros);
  const [porMes, porTurno, porProjeto] = await Promise.all([
    // Mês sem registros simplesmente não aparece (não vira 0).
    executor.query(`SELECT to_char(date_trunc('month', at.data), 'YYYY-MM') AS rotulo, ${TAXA} AS valor ${base} GROUP BY 1 ORDER BY 1`, valores),
    // Percentual das presenças do período em cada turno (P17, D7).
    executor.query(
      `SELECT COALESCE(at.turno, 'nao_informado') AS rotulo,
              ROUND((count(*) FILTER (WHERE f.status = 'presente'))::numeric
                    / NULLIF(sum(count(*) FILTER (WHERE f.status = 'presente')) OVER (), 0), 4)::float AS valor
         ${base}
        GROUP BY 1
       HAVING count(*) FILTER (WHERE f.status = 'presente') > 0
        ORDER BY array_position(ARRAY['manha', 'tarde', 'noite', 'nao_informado'], COALESCE(at.turno, 'nao_informado'))`,
      valores,
    ),
    executor.query(`SELECT p.nome AS rotulo, ${TAXA} AS valor ${base} GROUP BY p.id, p.nome ORDER BY p.nome`, valores),
  ]);
  return { porMes: porMes.rows, porTurno: porTurno.rows, porProjeto: porProjeto.rows };
}

/** Últimas atividades com chamada (D6): uma linha por atividade, sem dado pessoal. */
async function ultimasAtividadesDashboard(executor, filtros, limite = 10) {
  const { base, valores } = filtrosDashboard(filtros);
  const { rows } = await executor.query(
    `SELECT at.data, p.nome AS projeto, at.nome AS atividade,
            ${TAXA} AS percentual_presenca,
            ROUND((count(*) FILTER (WHERE f.status <> 'presente'))::numeric / NULLIF(count(*), 0), 4)::float AS percentual_falta
       ${base}
      GROUP BY at.id, at.data, p.nome, at.nome
      ORDER BY at.data DESC, at.id DESC
      LIMIT $${valores.length + 1}`,
    [...valores, limite],
  );
  return rows;
}

module.exports = {
  totaisDashboard,
  seriesDashboard,
  ultimasAtividadesDashboard,
  listar,
  contar,
  buscarPorId,
  buscarPorIds,
  travar,
  buscarAtividade,
  situacaoDosBeneficiarios,
  jaRegistrados,
  inserir,
  inserirLote,
  corrigir,
};
