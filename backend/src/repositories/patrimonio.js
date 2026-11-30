// SQL do módulo patrimônio (SPEC-patrimonio.md).

const COLUNAS = `
  b.id, b.codigo, b.nome, b.categoria, b.estado_conservacao, b.situacao, b.data_aquisicao,
  b.unidade_id, u.nome AS unidade_nome, b.espaco_id, e.nome AS espaco_nome`;

const JUNCOES = `
  FROM patrimonio b
  JOIN unidade u ON u.id = b.unidade_id
  LEFT JOIN espaco e ON e.id = b.espaco_id`;

const { escaparLike } = require('../utils/sql');

function montarFiltros(f) {
  const condicoes = [];
  const valores = [];
  const parametro = (valor) => `$${valores.push(valor)}`;
  if (f.codigo) condicoes.push(`b.codigo = ${parametro(f.codigo)}`);
  if (f.nome) condicoes.push(`b.nome ILIKE ${parametro(`%${escaparLike(f.nome)}%`)}`);
  if (f.categoria) condicoes.push(`lower(b.categoria) = lower(${parametro(f.categoria)})`);
  if (f.estado_conservacao) condicoes.push(`b.estado_conservacao = ${parametro(f.estado_conservacao)}`);
  if (f.unidade_id) condicoes.push(`b.unidade_id = ${parametro(f.unidade_id)}`);
  if (f.espaco_id) condicoes.push(`b.espaco_id = ${parametro(f.espaco_id)}`);
  // Sem situação pedida, a lista esconde os bens baixados.
  if (f.situacao) condicoes.push(`b.situacao = ${parametro(f.situacao)}`);
  else condicoes.push("b.situacao <> 'inativo'");
  return { where: `WHERE ${condicoes.join(' AND ')}`, valores };
}

async function listar(executor, filtros, { limit, offset }) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(
    `SELECT ${COLUNAS} ${JUNCOES} ${where}
      ORDER BY b.codigo ASC
      LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limit, offset],
  );
  return rows;
}

async function contar(executor, filtros) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(`SELECT count(*)::int AS total FROM patrimonio b ${where}`, valores);
  return rows[0].total;
}

async function buscarPorId(executor, id) {
  const { rows } = await executor.query(`SELECT ${COLUNAS} ${JUNCOES} WHERE b.id = $1`, [id]);
  return rows[0] || null;
}

/** Trava o bem até o fim da transação: duas movimentações simultâneas do mesmo bem esperam a vez. */
async function travar(executor, id) {
  const { rows } = await executor.query('SELECT id FROM patrimonio WHERE id = $1 FOR UPDATE', [id]);
  return rows.length > 0;
}

async function existeCodigo(executor, codigo) {
  const { rows } = await executor.query('SELECT 1 FROM patrimonio WHERE codigo = $1', [codigo]);
  return rows.length > 0;
}

async function buscarUnidade(executor, id) {
  const { rows } = await executor.query('SELECT id, status FROM unidade WHERE id = $1', [id]);
  return rows[0] || null;
}

async function buscarEspaco(executor, id) {
  const { rows } = await executor.query('SELECT id, nome, unidade_id, situacao FROM espaco WHERE id = $1', [id]);
  return rows[0] || null;
}

async function inserir(executor, d) {
  const { rows } = await executor.query(
    `INSERT INTO patrimonio (codigo, nome, categoria, estado_conservacao, situacao, data_aquisicao, unidade_id, espaco_id)
     VALUES ($1, $2, $3, $4, 'em_uso', $5, $6, $7) RETURNING id`,
    [d.codigo, d.nome, d.categoria, d.estado_conservacao, d.data_aquisicao, d.unidade_id, d.espaco_id],
  );
  return rows[0].id;
}

/** PUT (RF46): só os campos editáveis. Situação e localização mudam apenas por movimentação. */
async function atualizarCadastro(executor, id, d) {
  await executor.query(
    'UPDATE patrimonio SET nome = $1, categoria = $2, estado_conservacao = $3, data_aquisicao = $4 WHERE id = $5',
    [d.nome, d.categoria, d.estado_conservacao, d.data_aquisicao, id],
  );
}

/** Efeito de uma movimentação no bem (regra 4). */
async function aplicarMovimentacao(executor, id, { situacao, unidadeId, espacoId, estadoConservacao }) {
  await executor.query(
    `UPDATE patrimonio
        SET situacao = $1, unidade_id = $2, espaco_id = $3, estado_conservacao = $4
      WHERE id = $5`,
    [situacao, unidadeId, espacoId, estadoConservacao, id],
  );
}

// ---------------------------------------------------------------------------------------------
// Movimentações (RF48). Imutáveis: não há UPDATE nem DELETE.

const COLUNAS_MOVIMENTACAO = `
  m.id, m.patrimonio_id, m.tipo, m.data, m.motivo, m.espaco_destino_id, e.nome AS espaco_destino_nome,
  m.usuario_id, u.nome AS usuario_nome`;

async function listarMovimentacoes(executor, patrimonioId, { limit, offset }) {
  const { rows } = await executor.query(
    `SELECT ${COLUNAS_MOVIMENTACAO}
       FROM movimentacao_patrimonio m
       JOIN usuario u ON u.id = m.usuario_id
       LEFT JOIN espaco e ON e.id = m.espaco_destino_id
      WHERE m.patrimonio_id = $1
      ORDER BY m.data DESC, m.id DESC
      LIMIT $2 OFFSET $3`,
    [patrimonioId, limit, offset],
  );
  return rows;
}

async function contarMovimentacoes(executor, patrimonioId) {
  const { rows } = await executor.query(
    'SELECT count(*)::int AS total FROM movimentacao_patrimonio WHERE patrimonio_id = $1',
    [patrimonioId],
  );
  return rows[0].total;
}

/** Datas que limitam uma nova movimentação ou a edição da aquisição (regra 5). */
async function datasDasMovimentacoes(executor, patrimonioId) {
  const { rows } = await executor.query(
    'SELECT min(data) AS primeira, max(data) AS ultima FROM movimentacao_patrimonio WHERE patrimonio_id = $1',
    [patrimonioId],
  );
  return rows[0];
}

async function inserirMovimentacao(executor, d) {
  const { rows } = await executor.query(
    `INSERT INTO movimentacao_patrimonio (patrimonio_id, espaco_destino_id, usuario_id, tipo, data, motivo)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [d.patrimonio_id, d.espaco_destino_id, d.usuario_id, d.tipo, d.data, d.motivo],
  );
  return rows[0].id;
}

async function buscarMovimentacao(executor, id) {
  const { rows } = await executor.query(
    `SELECT ${COLUNAS_MOVIMENTACAO}
       FROM movimentacao_patrimonio m
       JOIN usuario u ON u.id = m.usuario_id
       LEFT JOIN espaco e ON e.id = m.espaco_destino_id
      WHERE m.id = $1`,
    [id],
  );
  return rows[0] || null;
}

// ---------------------------------------------------------------------------------------------
// Dashboard (T27). Inventário = retrato atual (o banco não guarda a situação em datas passadas);
// o período filtra só as movimentações. O filtro de unidade usa a unidade atual do bem.

async function inventarioDashboard(executor, unidadeId) {
  const valores = [];
  const where = unidadeId ? `WHERE b.unidade_id = $${valores.push(unidadeId)}` : '';
  const ativos = `${where ? `${where} AND` : 'WHERE'} b.situacao <> 'inativo'`;
  const [totais, porCategoria, porUnidade, porEstado, porCategoriaTodos] = await Promise.all([
    executor.query(
      `SELECT count(*) FILTER (WHERE b.situacao <> 'inativo')::int AS total,
              count(*) FILTER (WHERE b.situacao = 'em_uso')::int AS em_uso,
              count(*) FILTER (WHERE b.situacao = 'em_manutencao')::int AS em_manutencao,
              count(*) FILTER (WHERE b.situacao = 'inativo')::int AS baixados,
              count(*)::int AS total_com_inativos
         FROM patrimonio b ${where}`,
      valores,
    ),
    executor.query(
      `SELECT COALESCE(NULLIF(lower(b.categoria), ''), 'sem categoria') AS rotulo, count(*)::int AS valor
         FROM patrimonio b ${ativos} GROUP BY 1 ORDER BY valor DESC, rotulo`,
      valores,
    ),
    executor.query(
      `SELECT u.nome AS rotulo, count(*)::int AS valor
         FROM patrimonio b JOIN unidade u ON u.id = b.unidade_id ${ativos} GROUP BY u.id, u.nome ORDER BY valor DESC, rotulo`,
      valores,
    ),
    executor.query(
      `SELECT b.estado_conservacao AS rotulo, count(*)::int AS valor
         FROM patrimonio b ${ativos}
        GROUP BY 1 ORDER BY array_position(ARRAY['novo', 'bom', 'regular', 'ruim'], b.estado_conservacao::text)`,
      valores,
    ),
    // Todos os bens, inativos incluídos: base do card "Patrimônios" do protótipo (em uso + manutenção + inativos).
    executor.query(
      `SELECT COALESCE(NULLIF(lower(b.categoria), ''), 'sem categoria') AS rotulo, count(*)::int AS valor
         FROM patrimonio b ${where} GROUP BY 1 ORDER BY valor DESC, rotulo`,
      valores,
    ),
  ]);
  return {
    totais: totais.rows[0],
    porCategoria: porCategoria.rows,
    porUnidade: porUnidade.rows,
    porEstado: porEstado.rows,
    porCategoriaTodos: porCategoriaTodos.rows,
  };
}

/**
 * Total de bens (inativos incluídos) no fim de cada um dos `meses` meses que terminam no mês de `dataFim`.
 * Um bem conta a partir da data de aquisição; sem ela, a partir do cadastro (migration 017).
 */
async function evolucaoTotal(executor, { data_fim: dataFim, unidade_id: unidadeId }, meses = 6) {
  const { rows } = await executor.query(
    `SELECT to_char(m.inicio, 'YYYY-MM') AS rotulo,
            (SELECT count(*)::int FROM patrimonio b
              WHERE COALESCE(b.data_aquisicao, b.criado_em::date) < m.inicio + interval '1 month'
                AND ($3::int IS NULL OR b.unidade_id = $3)) AS valor
       FROM generate_series(date_trunc('month', $1::date) - make_interval(months => $2 - 1),
                            date_trunc('month', $1::date), interval '1 month') AS m(inicio)
      ORDER BY m.inicio`,
    [dataFim, meses, unidadeId ?? null],
  );
  return rows;
}

function filtrosMovimentacoes(f) {
  const condicoes = [
    '($1::date IS NULL OR m.data >= $1::date)',
    '($2::date IS NULL OR m.data <= $2::date)',
  ];
  const valores = [f.data_inicio, f.data_fim];
  if (f.unidade_id) condicoes.push(`b.unidade_id = $${valores.push(f.unidade_id)}`);
  return { where: `WHERE ${condicoes.join(' AND ')}`, valores };
}

const DE_MOVIMENTACOES = 'FROM movimentacao_patrimonio m JOIN patrimonio b ON b.id = m.patrimonio_id';

async function movimentacoesDashboard(executor, f, limite = 10) {
  const { where, valores } = filtrosMovimentacoes(f);
  const [total, porMes, porTipo, ultimas] = await Promise.all([
    executor.query(`SELECT count(*)::int AS total ${DE_MOVIMENTACOES} ${where}`, valores),
    executor.query(
      `SELECT to_char(date_trunc('month', m.data), 'YYYY-MM') AS rotulo, count(*)::int AS valor
         ${DE_MOVIMENTACOES} ${where} GROUP BY 1 ORDER BY 1`,
      valores,
    ),
    executor.query(`SELECT m.tipo AS rotulo, count(*)::int AS valor ${DE_MOVIMENTACOES} ${where} GROUP BY 1 ORDER BY valor DESC, rotulo`, valores),
    // A origem de uma transferência não é gravada (P19): é o destino da transferência anterior do mesmo bem.
    // Na primeira transferência de cada bem, fica null. Em movimentações que não são transferência, origem e destino ficam null.
    // Os cadastros do período entram como tipo 'cadastro' ("Novo patrimônio cadastrado"), com quem cadastrou (auditoria).
    // `situacao` é a situação ATUAL do bem (coluna Status do protótipo).
    executor.query(
      `WITH transferencias AS (
         SELECT id, LAG(espaco_destino_id) OVER (PARTITION BY patrimonio_id ORDER BY data, id) AS origem_id
           FROM movimentacao_patrimonio WHERE tipo = 'transferencia'
       ),
       linhas AS (
         SELECT m.data, 1 AS ordem, m.id, b.codigo, b.nome AS bem, m.tipo, eo.nome AS origem, ed.nome AS destino,
                u.nome AS responsavel, m.motivo, b.situacao
           ${DE_MOVIMENTACOES}
           JOIN usuario u ON u.id = m.usuario_id
           LEFT JOIN espaco ed ON ed.id = m.espaco_destino_id
           LEFT JOIN transferencias t ON t.id = m.id
           LEFT JOIN espaco eo ON eo.id = t.origem_id
           ${where}
         UNION ALL
         SELECT b.criado_em::date, 0, b.id, b.codigo, b.nome, 'cadastro', NULL, NULL,
                (SELECT us.nome FROM log_auditoria l JOIN usuario us ON us.id = l.usuario_id
                  WHERE l.entidade = 'patrimonio' AND l.entidade_id = b.id AND l.acao = 'criar'
                  ORDER BY l.data_hora, l.id LIMIT 1),
                NULL, b.situacao
           FROM patrimonio b
          WHERE ($1::date IS NULL OR b.criado_em >= $1::date)
            AND ($2::date IS NULL OR b.criado_em < ($2::date + 1))${f.unidade_id ? ' AND b.unidade_id = $3' : ''}
       )
       SELECT data, codigo, bem, tipo, origem, destino, responsavel, motivo, situacao
         FROM linhas
        ORDER BY data DESC, ordem DESC, id DESC
        LIMIT $${valores.length + 1}`,
      [...valores, limite],
    ),
  ]);
  return { total: total.rows[0].total, porMes: porMes.rows, porTipo: porTipo.rows, ultimas: ultimas.rows };
}

module.exports = {
  inventarioDashboard,
  evolucaoTotal,
  movimentacoesDashboard,
  listar,
  contar,
  buscarPorId,
  travar,
  existeCodigo,
  buscarUnidade,
  buscarEspaco,
  inserir,
  atualizarCadastro,
  aplicarMovimentacao,
  listarMovimentacoes,
  contarMovimentacoes,
  datasDasMovimentacoes,
  inserirMovimentacao,
  buscarMovimentacao,
};
