// SQL do módulo beneficiários (SPEC-beneficiarios.md). Devolve o CPF sem máscara: quem mascara é o service.

const { escaparLike } = require('../utils/sql');

const COLUNAS = 'b.id, b.nome, b.data_nascimento, b.cpf, b.contato, b.ativo, b.criado_em';

function montarFiltros(f) {
  const condicoes = [];
  const valores = [];
  const parametro = (valor) => `$${valores.push(valor)}`;
  if (f.nome) condicoes.push(`b.nome ILIKE ${parametro(`%${escaparLike(f.nome)}%`)}`);
  if (typeof f.ativo === 'boolean') condicoes.push(`b.ativo = ${parametro(f.ativo)}`);
  if (f.cpf) condicoes.push(`b.cpf = ${parametro(f.cpf)}`);
  if (f.projeto_id) {
    condicoes.push(`EXISTS (SELECT 1 FROM beneficiario_projeto bp
                             WHERE bp.beneficiario_id = b.id AND bp.projeto_id = ${parametro(f.projeto_id)}
                               AND bp.data_saida IS NULL)`);
  }
  return { where: condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '', valores };
}

async function listar(executor, filtros, { limit, offset }) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(
    `SELECT ${COLUNAS} FROM beneficiario b ${where}
      ORDER BY b.nome ASC, b.id ASC
      LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limit, offset],
  );
  return rows;
}

async function contar(executor, filtros) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(`SELECT count(*)::int AS total FROM beneficiario b ${where}`, valores);
  return rows[0].total;
}

async function buscarPorId(executor, id) {
  const { rows } = await executor.query(`SELECT ${COLUNAS} FROM beneficiario b WHERE b.id = $1`, [id]);
  return rows[0] || null;
}

async function buscarParaAtualizar(executor, id) {
  const { rows } = await executor.query(`SELECT ${COLUNAS} FROM beneficiario b WHERE b.id = $1 FOR UPDATE`, [id]);
  return rows[0] || null;
}

async function existeCpf(executor, cpf, exceto = null) {
  const { rows } = await executor.query(
    'SELECT 1 FROM beneficiario WHERE cpf = $1 AND ($2::int IS NULL OR id <> $2) LIMIT 1',
    [cpf, exceto],
  );
  return rows.length > 0;
}

async function inserir(executor, d) {
  const { rows } = await executor.query(
    `INSERT INTO beneficiario (nome, data_nascimento, cpf, contato)
     VALUES ($1, $2, $3, $4) RETURNING ${COLUNAS.replace(/b\./g, '')}`,
    [d.nome, d.data_nascimento, d.cpf, d.contato],
  );
  return rows[0];
}

async function atualizar(executor, id, d) {
  const { rows } = await executor.query(
    `UPDATE beneficiario SET nome = $1, data_nascimento = $2, cpf = $3, contato = $4
      WHERE id = $5 RETURNING ${COLUNAS.replace(/b\./g, '')}`,
    [d.nome, d.data_nascimento, d.cpf, d.contato, id],
  );
  return rows[0];
}

async function definirAtivo(executor, id, ativo) {
  const { rows } = await executor.query(
    `UPDATE beneficiario SET ativo = $1 WHERE id = $2 RETURNING ${COLUNAS.replace(/b\./g, '')}`,
    [ativo, id],
  );
  return rows[0];
}

// ---------------------------------------------------------------------------------------------
// Vínculos com projeto (P1, migration 006)

async function listarVinculos(executor, beneficiarioId) {
  const { rows } = await executor.query(
    `SELECT bp.id, bp.projeto_id, p.codigo AS projeto_codigo, p.nome AS projeto_nome,
            bp.data_entrada, bp.data_saida
       FROM beneficiario_projeto bp JOIN projeto p ON p.id = bp.projeto_id
      WHERE bp.beneficiario_id = $1
      ORDER BY bp.data_entrada DESC, bp.id DESC`,
    [beneficiarioId],
  );
  return rows;
}

async function buscarVinculoAtivo(executor, beneficiarioId, projetoId, { travar = false } = {}) {
  const { rows } = await executor.query(
    `SELECT id, beneficiario_id, projeto_id, data_entrada, data_saida
       FROM beneficiario_projeto
      WHERE beneficiario_id = $1 AND projeto_id = $2 AND data_saida IS NULL
      ${travar ? 'FOR UPDATE' : ''}`,
    [beneficiarioId, projetoId],
  );
  return rows[0] || null;
}

async function buscarProjeto(executor, id) {
  const { rows } = await executor.query('SELECT id, codigo, nome, status FROM projeto WHERE id = $1', [id]);
  return rows[0] || null;
}

async function inserirVinculo(executor, { beneficiarioId, projetoId, dataEntrada }) {
  const { rows } = await executor.query(
    `INSERT INTO beneficiario_projeto (beneficiario_id, projeto_id, data_entrada)
     VALUES ($1, $2, $3) RETURNING id, beneficiario_id, projeto_id, data_entrada, data_saida`,
    [beneficiarioId, projetoId, dataEntrada],
  );
  return rows[0];
}

async function encerrarVinculo(executor, id, dataSaida) {
  const { rows } = await executor.query(
    `UPDATE beneficiario_projeto SET data_saida = $1 WHERE id = $2
     RETURNING id, beneficiario_id, projeto_id, data_entrada, data_saida`,
    [dataSaida, id],
  );
  return rows[0];
}

// ---------------------------------------------------------------------------------------------
// Histórico (RF27): atendimentos + frequências numa linha do tempo, montada e paginada no banco.
// Lê as tabelas dos outros módulos direto (dependência de esquema, não de código; SPEC.md §2).

function montarHistorico(beneficiarioId, f) {
  const valores = [beneficiarioId];
  const parametro = (valor) => `$${valores.push(valor)}`;
  const filtrosAtendimento = [];
  const filtrosFrequencia = [];
  if (f.projeto_id) {
    const p = parametro(f.projeto_id);
    filtrosAtendimento.push(`a.projeto_id = ${p}`);
    filtrosFrequencia.push(`at.projeto_id = ${p}`);
  }
  if (f.data_inicio) {
    const p = parametro(f.data_inicio);
    filtrosAtendimento.push(`a.data >= ${p}`);
    filtrosFrequencia.push(`at.data >= ${p}`);
  }
  if (f.data_fim) {
    const p = parametro(f.data_fim);
    filtrosAtendimento.push(`a.data <= ${p}`);
    filtrosFrequencia.push(`at.data <= ${p}`);
  }
  const e = (lista) => (lista.length ? ` AND ${lista.join(' AND ')}` : '');

  const sql = `
    SELECT 'atendimento' AS tipo, a.id, a.data, a.tipo AS detalhe, a.situacao AS estado,
           a.projeto_id, p.nome AS projeto_nome
      FROM atendimento a LEFT JOIN projeto p ON p.id = a.projeto_id
     WHERE a.beneficiario_id = $1${e(filtrosAtendimento)}
    UNION ALL
    SELECT 'frequencia' AS tipo, f.id, at.data, at.nome AS detalhe, f.status AS estado,
           at.projeto_id, p.nome AS projeto_nome
      FROM frequencia f
      JOIN atividade at ON at.id = f.atividade_id
      JOIN projeto p ON p.id = at.projeto_id
     WHERE f.beneficiario_id = $1${e(filtrosFrequencia)}`;
  return { sql, valores };
}

async function listarHistorico(executor, beneficiarioId, filtros, { limit, offset }) {
  const { sql, valores } = montarHistorico(beneficiarioId, filtros);
  const { rows } = await executor.query(
    `SELECT * FROM (${sql}) h
      ORDER BY h.data DESC, h.tipo ASC, h.id DESC
      LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limit, offset],
  );
  return rows;
}

async function contarHistorico(executor, beneficiarioId, filtros) {
  const { sql, valores } = montarHistorico(beneficiarioId, filtros);
  const { rows } = await executor.query(`SELECT count(*)::int AS total FROM (${sql}) h`, valores);
  return rows[0].total;
}

// ---------------------------------------------------------------------------------------------
// Dashboard (T26). O beneficiário não tem unidade: o filtro de unidade vale para quem foi ATENDIDO nela.

function filtrosAtendidos(f) {
  const condicoes = [
    '($1::date IS NULL OR a.data >= $1::date)',
    '($2::date IS NULL OR a.data <= $2::date)',
    "a.situacao <> 'cancelado'",
  ];
  const valores = [f.data_inicio, f.data_fim];
  if (f.unidade_id) condicoes.push(`a.unidade_id = $${valores.push(f.unidade_id)}`);
  return { where: `WHERE ${condicoes.join(' AND ')}`, valores };
}

async function totaisDashboard(executor, f) {
  const atendidos = filtrosAtendidos(f);
  const freqValores = [f.data_inicio, f.data_fim];
  const freqUnidade = f.unidade_id ? ` AND p.unidade_id = $${freqValores.push(f.unidade_id)}` : '';
  const [ativos, comAtendimento, comFrequencia, novos] = await Promise.all([
    executor.query('SELECT count(*)::int AS total FROM beneficiario WHERE ativo'),
    executor.query(`SELECT count(DISTINCT a.beneficiario_id)::int AS total FROM atendimento a ${atendidos.where}`, atendidos.valores),
    executor.query(
      `SELECT count(DISTINCT f.beneficiario_id)::int AS total
         FROM frequencia f JOIN atividade at ON at.id = f.atividade_id JOIN projeto p ON p.id = at.projeto_id
        WHERE ($1::date IS NULL OR at.data >= $1::date) AND ($2::date IS NULL OR at.data <= $2::date)${freqUnidade}`,
      freqValores,
    ),
    executor.query(
      `SELECT count(*)::int AS total FROM beneficiario
        WHERE ($1::date IS NULL OR criado_em >= $1::date) AND ($2::date IS NULL OR criado_em < ($2::date + 1))`,
      [f.data_inicio, f.data_fim],
    ),
  ]);
  return {
    ativos: ativos.rows[0].total,
    atendidos: comAtendimento.rows[0].total,
    comFrequencia: comFrequencia.rows[0].total,
    novos: novos.rows[0].total,
  };
}

async function seriesDashboard(executor, f) {
  const atendidos = filtrosAtendidos(f);
  const vinculoValores = [f.data_inicio, f.data_fim];
  const vinculoUnidade = f.unidade_id ? ` AND p.unidade_id = $${vinculoValores.push(f.unidade_id)}` : '';
  const [faixas, porMes, porProjeto] = await Promise.all([
    // Faixa etária dos atendidos no período, com a idade no fim do período (ou hoje, se o período vai além ou está aberto).
    executor.query(
      `WITH pessoas AS (
         SELECT DISTINCT b.id, b.data_nascimento FROM atendimento a JOIN beneficiario b ON b.id = a.beneficiario_id ${atendidos.where}
       ), idades AS (
         SELECT EXTRACT(YEAR FROM age(LEAST(COALESCE($2::date, CURRENT_DATE), CURRENT_DATE), data_nascimento))::int AS idade FROM pessoas
       )
       SELECT faixa AS rotulo, count(*)::int AS valor FROM (
         SELECT CASE WHEN idade IS NULL THEN 'sem data'
                     WHEN idade <= 11 THEN '0–11' WHEN idade <= 17 THEN '12–17' WHEN idade <= 29 THEN '18–29'
                     WHEN idade <= 59 THEN '30–59' ELSE '60+' END AS faixa
           FROM idades) t
       GROUP BY faixa
       ORDER BY array_position(ARRAY['0–11', '12–17', '18–29', '30–59', '60+', 'sem data'], faixa)`,
      atendidos.valores,
    ),
    executor.query(
      `SELECT to_char(date_trunc('month', a.data), 'YYYY-MM') AS rotulo, count(DISTINCT a.beneficiario_id)::int AS valor
         FROM atendimento a ${atendidos.where} GROUP BY 1 ORDER BY 1`,
      atendidos.valores,
    ),
    // Vínculos que estiveram ativos em algum dia do período (P1).
    executor.query(
      `SELECT p.nome AS rotulo, count(DISTINCT bp.beneficiario_id)::int AS valor
         FROM beneficiario_projeto bp JOIN projeto p ON p.id = bp.projeto_id
        WHERE ($2::date IS NULL OR bp.data_entrada <= $2::date)
          AND (bp.data_saida IS NULL OR $1::date IS NULL OR bp.data_saida >= $1::date)${vinculoUnidade}
        GROUP BY p.id, p.nome ORDER BY valor DESC, p.nome`,
      vinculoValores,
    ),
  ]);
  return { faixas: faixas.rows, porMes: porMes.rows, porProjeto: porProjeto.rows };
}

/** Os 10 atendidos mais recentes no período, com a data do último atendimento de cada um. */
async function ultimosAtendidosDashboard(executor, f, limite = 10) {
  const atendidos = filtrosAtendidos(f);
  const { rows } = await executor.query(
    `SELECT nome, cpf, ultimo_atendimento, projeto FROM (
       SELECT DISTINCT ON (a.beneficiario_id) b.nome, b.cpf, a.data AS ultimo_atendimento,
              COALESCE(p.nome, 'Serviço avulso') AS projeto, a.id
         FROM atendimento a JOIN beneficiario b ON b.id = a.beneficiario_id LEFT JOIN projeto p ON p.id = a.projeto_id
         ${atendidos.where}
        ORDER BY a.beneficiario_id, a.data DESC, a.id DESC
     ) t
     ORDER BY ultimo_atendimento DESC, id DESC
     LIMIT $${atendidos.valores.length + 1}`,
    [...atendidos.valores, limite],
  );
  return rows;
}

/** true se o beneficiário estava vinculado ao projeto na data (contrato com atendimentos e frequência). */
async function estaVinculado(executor, beneficiarioId, projetoId, data) {
  const { rows } = await executor.query(
    `SELECT 1 FROM beneficiario_projeto
      WHERE beneficiario_id = $1 AND projeto_id = $2
        AND data_entrada <= $3 AND (data_saida IS NULL OR data_saida >= $3)
      LIMIT 1`,
    [beneficiarioId, projetoId, data],
  );
  return rows.length > 0;
}

// ---------------------------------------------------------------------------------------------
// Resumo da tela de Beneficiários do front estático (GET /api/beneficiarios/dashboard)

/** Total, ativos e inativos (todas as unidades, hoje). */
async function contagemPorSituacao(executor) {
  const { rows } = await executor.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE ativo)::int AS ativos,
            count(*) FILTER (WHERE NOT ativo)::int AS inativos
       FROM beneficiario`,
  );
  return rows[0];
}

/** Ativos por faixa da tela: crianças (0–11), jovens (12–29) e adultos (30+). Sem data de nascimento fica de fora. */
async function perfilEtarioDosAtivos(executor) {
  const { rows } = await executor.query(
    `SELECT count(*) FILTER (WHERE idade <= 11)::int AS criancas,
            count(*) FILTER (WHERE idade BETWEEN 12 AND 29)::int AS jovens,
            count(*) FILTER (WHERE idade >= 30)::int AS adultos
       FROM (SELECT EXTRACT(YEAR FROM age(CURRENT_DATE, data_nascimento))::int AS idade
               FROM beneficiario WHERE ativo AND data_nascimento IS NOT NULL) t`,
  );
  return rows[0];
}

/** Beneficiários com vínculo ativo em algum dia do período, por projeto (mesma regra do dashboard, P1). */
async function vinculadosPorProjeto(executor, f) {
  const valores = [f.data_inicio, f.data_fim];
  const unidade = f.unidade_id ? ` AND p.unidade_id = $${valores.push(f.unidade_id)}` : '';
  const { rows } = await executor.query(
    `SELECT p.nome, count(DISTINCT bp.beneficiario_id)::int AS total
       FROM beneficiario_projeto bp JOIN projeto p ON p.id = bp.projeto_id
      WHERE ($2::date IS NULL OR bp.data_entrada <= $2::date)
        AND (bp.data_saida IS NULL OR $1::date IS NULL OR bp.data_saida >= $1::date)${unidade}
      GROUP BY p.id, p.nome ORDER BY total DESC, p.nome`,
    valores,
  );
  return rows;
}

/**
 * Beneficiários com movimento no período (cadastro, atendimento ou vínculo ativo), do mais recente para o
 * mais antigo, com os projetos em que estão vinculados hoje.
 */
async function movimentadosNoPeriodo(executor, f, limite = 20) {
  const { rows } = await executor.query(
    `WITH mov AS (
       SELECT id AS beneficiario_id, criado_em::date AS data
         FROM beneficiario
        WHERE ($1::date IS NULL OR criado_em >= $1::date) AND ($2::date IS NULL OR criado_em < ($2::date + 1))
       UNION ALL
       SELECT beneficiario_id, data
         FROM atendimento
        WHERE ($1::date IS NULL OR data >= $1::date) AND ($2::date IS NULL OR data <= $2::date)
       UNION ALL
       SELECT beneficiario_id, GREATEST(data_entrada, COALESCE($1::date, data_entrada))
         FROM beneficiario_projeto
        WHERE ($2::date IS NULL OR data_entrada <= $2::date)
          AND (data_saida IS NULL OR $1::date IS NULL OR data_saida >= $1::date)
     ), ultimo AS (
       SELECT beneficiario_id, max(data) AS data FROM mov GROUP BY beneficiario_id
     )
     SELECT b.id, b.nome, b.cpf, b.ativo,
            (SELECT string_agg(p.nome, ', ' ORDER BY p.nome)
               FROM beneficiario_projeto bp JOIN projeto p ON p.id = bp.projeto_id
              WHERE bp.beneficiario_id = b.id AND bp.data_saida IS NULL) AS projetos
       FROM ultimo u JOIN beneficiario b ON b.id = u.beneficiario_id
      ORDER BY u.data DESC, b.nome
      LIMIT $3`,
    [f.data_inicio, f.data_fim, limite],
  );
  return rows;
}

module.exports = {
  contagemPorSituacao,
  perfilEtarioDosAtivos,
  vinculadosPorProjeto,
  movimentadosNoPeriodo,
  listar,
  contar,
  buscarPorId,
  buscarParaAtualizar,
  existeCpf,
  inserir,
  atualizar,
  definirAtivo,
  listarVinculos,
  buscarVinculoAtivo,
  buscarProjeto,
  inserirVinculo,
  encerrarVinculo,
  listarHistorico,
  contarHistorico,
  totaisDashboard,
  seriesDashboard,
  ultimosAtendidosDashboard,
  estaVinculado,
};
