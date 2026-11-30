// SQL do módulo atendimentos (SPEC-atendimentos.md). Devolve o CPF do beneficiário sem máscara: quem mascara é o service.

const COLUNAS = `
  a.id, a.beneficiario_id, b.nome AS beneficiario_nome, b.cpf AS beneficiario_cpf,
  a.projeto_id, p.nome AS projeto_nome, a.unidade_id, un.nome AS unidade_nome,
  a.responsavel_id, r.nome AS responsavel_nome, a.data, a.tipo, a.situacao, a.observacoes`;

const JUNCOES = `
  FROM atendimento a
  JOIN beneficiario b ON b.id = a.beneficiario_id
  LEFT JOIN projeto p ON p.id = a.projeto_id
  JOIN unidade un ON un.id = a.unidade_id
  JOIN usuario r ON r.id = a.responsavel_id`;

function montarFiltros(f) {
  const condicoes = [];
  const valores = [];
  const parametro = (valor) => `$${valores.push(valor)}`;
  for (const campo of ['beneficiario_id', 'projeto_id', 'unidade_id', 'responsavel_id', 'tipo', 'situacao']) {
    if (f[campo]) condicoes.push(`a.${campo} = ${parametro(f[campo])}`);
  }
  if (f.data_inicio) condicoes.push(`a.data >= ${parametro(f.data_inicio)}`);
  if (f.data_fim) condicoes.push(`a.data <= ${parametro(f.data_fim)}`);
  return { where: condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '', valores };
}

async function listar(executor, filtros, { limit, offset }) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(
    `SELECT ${COLUNAS} ${JUNCOES} ${where}
      ORDER BY a.data DESC, a.id DESC
      LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limit, offset],
  );
  return rows;
}

async function contar(executor, filtros) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(`SELECT count(*)::int AS total FROM atendimento a ${where}`, valores);
  return rows[0].total;
}

async function buscarPorId(executor, id) {
  const { rows } = await executor.query(`SELECT ${COLUNAS} ${JUNCOES} WHERE a.id = $1`, [id]);
  return rows[0] || null;
}

async function travar(executor, id) {
  const { rows } = await executor.query('SELECT id FROM atendimento WHERE id = $1 FOR UPDATE', [id]);
  return rows.length > 0;
}

// Referências que as regras 2 e 3 conferem.
async function buscarBeneficiario(executor, id) {
  const { rows } = await executor.query('SELECT id, ativo FROM beneficiario WHERE id = $1', [id]);
  return rows[0] || null;
}
async function buscarUnidade(executor, id) {
  const { rows } = await executor.query('SELECT id, status FROM unidade WHERE id = $1', [id]);
  return rows[0] || null;
}
async function buscarProjeto(executor, id) {
  const { rows } = await executor.query('SELECT id, status, unidade_id FROM projeto WHERE id = $1', [id]);
  return rows[0] || null;
}
async function buscarUsuario(executor, id) {
  const { rows } = await executor.query('SELECT id, status FROM usuario WHERE id = $1', [id]);
  return rows[0] || null;
}

async function inserir(executor, d) {
  const { rows } = await executor.query(
    `INSERT INTO atendimento (beneficiario_id, projeto_id, unidade_id, responsavel_id, data, tipo, situacao, observacoes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [d.beneficiario_id, d.projeto_id, d.unidade_id, d.responsavel_id, d.data, d.tipo, d.situacao, d.observacoes],
  );
  return rows[0].id;
}

async function atualizar(executor, id, d) {
  await executor.query(
    `UPDATE atendimento
        SET beneficiario_id = $1, projeto_id = $2, unidade_id = $3, responsavel_id = $4,
            data = $5, tipo = $6, observacoes = $7
      WHERE id = $8`,
    [d.beneficiario_id, d.projeto_id, d.unidade_id, d.responsavel_id, d.data, d.tipo, d.observacoes, id],
  );
}

async function atualizarSituacao(executor, id, situacao) {
  await executor.query('UPDATE atendimento SET situacao = $1 WHERE id = $2', [situacao, id]);
}

// ---------------------------------------------------------------------------------------------
// Dashboard (RF28). Tudo agregado no banco. Cancelados ficam fora dos totais (AT3).

function filtrosDashboard(f) {
  const condicoes = [
    '($1::date IS NULL OR a.data >= $1::date)',
    '($2::date IS NULL OR a.data <= $2::date)',
  ];
  const valores = [f.data_inicio, f.data_fim];
  if (f.unidade_id) condicoes.push(`a.unidade_id = $${valores.push(f.unidade_id)}`);
  if (f.projeto_id) condicoes.push(`a.projeto_id = $${valores.push(f.projeto_id)}`);
  return { where: `WHERE ${condicoes.join(' AND ')}`, valores };
}

async function totaisDashboard(executor, f) {
  const { where, valores } = filtrosDashboard(f);
  const { rows } = await executor.query(
    `SELECT count(*)::int AS registros,
            count(*) FILTER (WHERE a.situacao <> 'cancelado')::int AS total,
            count(DISTINCT a.beneficiario_id) FILTER (WHERE a.situacao <> 'cancelado')::int AS beneficiarios,
            count(*) FILTER (WHERE a.situacao = 'concluido')::int AS concluidos,
            count(*) FILTER (WHERE a.situacao IN ('pendente', 'em_andamento'))::int AS pendentes,
            count(*) FILTER (WHERE a.situacao = 'pendente')::int AS so_pendentes,
            count(*) FILTER (WHERE a.situacao = 'em_andamento')::int AS em_andamento,
            count(*) FILTER (WHERE a.situacao = 'cancelado')::int AS cancelados
       FROM atendimento a ${where}`,
    valores,
  );
  return rows[0];
}

async function seriesDashboard(executor, f) {
  const { where, valores } = filtrosDashboard(f);
  const validos = `${where} AND a.situacao <> 'cancelado'`;
  const [porMes, porTipo, porProjeto] = await Promise.all([
    executor.query(
      `SELECT to_char(date_trunc('month', a.data), 'YYYY-MM') AS rotulo, count(*)::int AS valor
         FROM atendimento a ${validos} GROUP BY 1 ORDER BY 1`,
      valores,
    ),
    executor.query(
      `SELECT a.tipo AS rotulo, count(*)::int AS valor
         FROM atendimento a ${validos} GROUP BY 1 ORDER BY valor DESC, rotulo`,
      valores,
    ),
    executor.query(
      `SELECT COALESCE(p.nome, 'Serviço avulso') AS rotulo, count(*)::int AS valor
         FROM atendimento a LEFT JOIN projeto p ON p.id = a.projeto_id
         ${validos} GROUP BY 1 ORDER BY valor DESC, rotulo`,
      valores,
    ),
  ]);
  return { porMes: porMes.rows, porTipo: porTipo.rows, porProjeto: porProjeto.rows };
}

async function ultimosDashboard(executor, f, limite = 10) {
  const { where, valores } = filtrosDashboard(f);
  const { rows } = await executor.query(
    `SELECT a.data, b.nome AS beneficiario, a.tipo, COALESCE(p.nome, 'Serviço avulso') AS projeto,
            a.situacao, r.nome AS responsavel
       ${JUNCOES} ${where}
      ORDER BY a.data DESC, a.id DESC
      LIMIT $${valores.length + 1}`,
    [...valores, limite],
  );
  return rows;
}

module.exports = {
  totaisDashboard,
  seriesDashboard,
  ultimosDashboard,
  listar,
  contar,
  buscarPorId,
  travar,
  buscarBeneficiario,
  buscarUnidade,
  buscarProjeto,
  buscarUsuario,
  inserir,
  atualizar,
  atualizarSituacao,
};
