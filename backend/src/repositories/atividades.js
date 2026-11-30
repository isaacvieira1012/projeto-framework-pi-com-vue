// SQL das atividades (parte do módulo projetos, SPEC-projetos.md).

const COLUNAS = `
  a.id, a.projeto_id, p.nome AS projeto_nome, p.codigo AS projeto_codigo, p.status AS projeto_status,
  p.unidade_id, a.nome, a.data, a.turno, a.concluida`;

async function buscarPorId(executor, id) {
  const { rows } = await executor.query(
    `SELECT ${COLUNAS} FROM atividade a JOIN projeto p ON p.id = a.projeto_id WHERE a.id = $1`,
    [id],
  );
  return rows[0] || null;
}

async function travar(executor, id) {
  const { rows } = await executor.query('SELECT id FROM atividade WHERE id = $1 FOR UPDATE', [id]);
  return rows.length > 0;
}

/** Dados do projeto que as regras da atividade usam (intervalo e situação). */
async function buscarProjeto(executor, projetoId) {
  const { rows } = await executor.query(
    'SELECT id, data_inicio, data_fim, status FROM projeto WHERE id = $1',
    [projetoId],
  );
  return rows[0] || null;
}

function montarFiltros(projetoId, f) {
  const condicoes = ['a.projeto_id = $1'];
  const valores = [projetoId];
  const parametro = (valor) => `$${valores.push(valor)}`;
  if (f.data_inicio) condicoes.push(`a.data >= ${parametro(f.data_inicio)}`);
  if (f.data_fim) condicoes.push(`a.data <= ${parametro(f.data_fim)}`);
  if (typeof f.concluida === 'boolean') condicoes.push(`a.concluida = ${parametro(f.concluida)}`);
  if (f.turno) condicoes.push(`a.turno = ${parametro(f.turno)}`);
  return { where: `WHERE ${condicoes.join(' AND ')}`, valores };
}

async function listarDoProjeto(executor, projetoId, filtros, { limit, offset }) {
  const { where, valores } = montarFiltros(projetoId, filtros);
  const { rows } = await executor.query(
    `SELECT ${COLUNAS}
       FROM atividade a JOIN projeto p ON p.id = a.projeto_id
       ${where}
      ORDER BY a.data ASC, a.id ASC
      LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limit, offset],
  );
  return rows;
}

async function contarDoProjeto(executor, projetoId, filtros) {
  const { where, valores } = montarFiltros(projetoId, filtros);
  const { rows } = await executor.query(`SELECT count(*)::int AS total FROM atividade a ${where}`, valores);
  return rows[0].total;
}

async function inserir(executor, d) {
  const { rows } = await executor.query(
    'INSERT INTO atividade (projeto_id, nome, data, turno) VALUES ($1, $2, $3, $4) RETURNING id',
    [d.projeto_id, d.nome, d.data, d.turno],
  );
  return rows[0].id;
}

async function atualizar(executor, id, d) {
  await executor.query('UPDATE atividade SET nome = $1, data = $2, turno = $3 WHERE id = $4', [d.nome, d.data, d.turno, id]);
}

async function definirConcluida(executor, id, concluida) {
  await executor.query('UPDATE atividade SET concluida = $1 WHERE id = $2', [concluida, id]);
}

module.exports = {
  buscarPorId,
  travar,
  buscarProjeto,
  listarDoProjeto,
  contarDoProjeto,
  inserir,
  atualizar,
  definirConcluida,
};
