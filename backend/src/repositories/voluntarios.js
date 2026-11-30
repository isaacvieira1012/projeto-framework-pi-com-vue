// SQL do módulo voluntarios (SPEC-voluntarios.md): cadastro e participações em atividades de projetos.

const { escaparLike } = require('../utils/sql');

const COLUNAS = 'v.id, v.nome, v.cpf, v.telefone, v.email, v.area_atuacao, v.disponibilidade, v.situacao, v.data_cadastro';

/** RF43: filtros do cadastro e, por projeto/atividade/período, voluntários com participação que bate. */
function montarFiltros(f) {
  const condicoes = [];
  const valores = [];
  const parametro = (valor) => `$${valores.push(valor)}`;
  if (f.nome) condicoes.push(`v.nome ILIKE ${parametro(`%${escaparLike(f.nome)}%`)}`);
  if (f.area_atuacao) condicoes.push(`v.area_atuacao ILIKE ${parametro(`%${escaparLike(f.area_atuacao)}%`)}`);
  if (f.situacao) condicoes.push(`v.situacao = ${parametro(f.situacao)}`);
  if (f.cpf) condicoes.push(`v.cpf = ${parametro(f.cpf)}`);
  const participacao = [];
  if (f.projeto_id) participacao.push(`a.projeto_id = ${parametro(f.projeto_id)}`);
  if (f.atividade_id) participacao.push(`pv.atividade_id = ${parametro(f.atividade_id)}`);
  if (f.data_inicio) participacao.push(`pv.data >= ${parametro(f.data_inicio)}`);
  if (f.data_fim) participacao.push(`pv.data <= ${parametro(f.data_fim)}`);
  if (participacao.length) {
    condicoes.push(`EXISTS (SELECT 1 FROM participacao_voluntario pv JOIN atividade a ON a.id = pv.atividade_id
                            WHERE pv.voluntario_id = v.id AND ${participacao.join(' AND ')})`);
  }
  return { where: condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '', valores };
}

const ORDENACOES = Object.freeze({ nome: 'v.nome, v.id', recentes: 'v.data_cadastro DESC, v.id DESC' });

async function listar(executor, filtros, { limit, offset, ordenar = 'nome' }) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(
    `SELECT ${COLUNAS},
            (SELECT COALESCE(sum(horas), 0)::float FROM participacao_voluntario WHERE voluntario_id = v.id) AS total_horas
       FROM voluntario v ${where}
      ORDER BY ${ORDENACOES[ordenar] || ORDENACOES.nome}
      LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limit, offset],
  );
  return rows;
}

async function contar(executor, filtros) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(`SELECT count(*)::int AS total FROM voluntario v ${where}`, valores);
  return rows[0].total;
}

async function buscarPorId(executor, id) {
  const { rows } = await executor.query(`SELECT ${COLUNAS} FROM voluntario v WHERE v.id = $1`, [id]);
  return rows[0] || null;
}

/** Trava a linha do voluntário (serializa participações e edições do mesmo voluntário). */
async function buscarParaAtualizar(executor, id) {
  const { rows } = await executor.query(`SELECT ${COLUNAS} FROM voluntario v WHERE v.id = $1 FOR UPDATE`, [id]);
  return rows[0] || null;
}

async function resumo(executor, id) {
  const { rows } = await executor.query(
    `SELECT COALESCE(sum(pv.horas), 0)::float AS total_horas,
            COALESCE(json_agg(DISTINCT jsonb_build_object('id', p.id, 'nome', p.nome)) FILTER (WHERE p.id IS NOT NULL), '[]') AS projetos
       FROM participacao_voluntario pv
       JOIN atividade a ON a.id = pv.atividade_id
       JOIN projeto p ON p.id = a.projeto_id
      WHERE pv.voluntario_id = $1`,
    [id],
  );
  return rows[0];
}

async function existeCpf(executor, cpf, exceto = null) {
  const { rows } = await executor.query('SELECT 1 FROM voluntario WHERE cpf = $1 AND ($2::int IS NULL OR id <> $2) LIMIT 1', [cpf, exceto]);
  return rows.length > 0;
}

async function inserir(executor, d) {
  const { rows } = await executor.query(
    `INSERT INTO voluntario (nome, cpf, telefone, email, area_atuacao, disponibilidade, situacao, data_cadastro)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [d.nome, d.cpf, d.telefone, d.email, d.area_atuacao, d.disponibilidade, d.situacao, d.data_cadastro],
  );
  return rows[0].id;
}

async function atualizar(executor, id, d) {
  await executor.query(
    `UPDATE voluntario SET nome = $1, cpf = $2, telefone = $3, email = $4, area_atuacao = $5, disponibilidade = $6
      WHERE id = $7`,
    [d.nome, d.cpf, d.telefone, d.email, d.area_atuacao, d.disponibilidade, id],
  );
}

async function atualizarSituacao(executor, id, situacao) {
  await executor.query('UPDATE voluntario SET situacao = $1 WHERE id = $2', [situacao, id]);
}

// ---------------------------------------------------------------------------------------------
// Participações (RF40, RF42)

const COLUNAS_PARTICIPACAO = `
  pv.id, pv.voluntario_id, pv.atividade_id, a.nome AS atividade_nome, a.projeto_id, p.nome AS projeto_nome,
  pv.data, pv.horas::float AS horas`;
const JUNCOES_PARTICIPACAO = 'FROM participacao_voluntario pv JOIN atividade a ON a.id = pv.atividade_id JOIN projeto p ON p.id = a.projeto_id';

async function listarParticipacoes(executor, voluntarioId, f, { limit, offset }) {
  const { rows } = await executor.query(
    `SELECT ${COLUNAS_PARTICIPACAO} ${JUNCOES_PARTICIPACAO}
      WHERE pv.voluntario_id = $1 AND ($2::date IS NULL OR pv.data >= $2) AND ($3::date IS NULL OR pv.data <= $3)
        AND ($4::int IS NULL OR a.projeto_id = $4)
      ORDER BY pv.data DESC, pv.id DESC LIMIT $5 OFFSET $6`,
    [voluntarioId, f.data_inicio ?? null, f.data_fim ?? null, f.projeto_id ?? null, limit, offset],
  );
  return rows;
}

async function contarParticipacoes(executor, voluntarioId, f) {
  const { rows } = await executor.query(
    `SELECT count(*)::int AS total ${JUNCOES_PARTICIPACAO}
      WHERE pv.voluntario_id = $1 AND ($2::date IS NULL OR pv.data >= $2) AND ($3::date IS NULL OR pv.data <= $3)
        AND ($4::int IS NULL OR a.projeto_id = $4)`,
    [voluntarioId, f.data_inicio ?? null, f.data_fim ?? null, f.projeto_id ?? null],
  );
  return rows[0].total;
}

async function buscarParticipacao(executor, id) {
  const { rows } = await executor.query(`SELECT ${COLUNAS_PARTICIPACAO} ${JUNCOES_PARTICIPACAO} WHERE pv.id = $1`, [id]);
  return rows[0] || null;
}

async function buscarAtividade(executor, id) {
  const { rows } = await executor.query(
    'SELECT a.id, a.data, a.projeto_id, p.status AS projeto_status FROM atividade a JOIN projeto p ON p.id = a.projeto_id WHERE a.id = $1',
    [id],
  );
  return rows[0] || null;
}

async function existeParticipacao(executor, voluntarioId, atividadeId, exceto = null) {
  const { rows } = await executor.query(
    'SELECT 1 FROM participacao_voluntario WHERE voluntario_id = $1 AND atividade_id = $2 AND ($3::int IS NULL OR id <> $3)',
    [voluntarioId, atividadeId, exceto],
  );
  return rows.length > 0;
}

async function inserirParticipacao(executor, d) {
  const { rows } = await executor.query(
    'INSERT INTO participacao_voluntario (voluntario_id, atividade_id, data, horas) VALUES ($1, $2, $3, $4) RETURNING id',
    [d.voluntario_id, d.atividade_id, d.data, d.horas],
  );
  return rows[0].id;
}

async function atualizarParticipacao(executor, id, d) {
  await executor.query('UPDATE participacao_voluntario SET atividade_id = $1, data = $2, horas = $3 WHERE id = $4', [d.atividade_id, d.data, d.horas, id]);
}

// ---------------------------------------------------------------------------------------------
// Dashboard

async function dashboard(executor, f, limite = 10) {
  const valores = [f.data_inicio, f.data_fim, f.unidade_id ?? null];
  const juncoes = 'JOIN atividade a ON a.id = pv.atividade_id JOIN projeto p ON p.id = a.projeto_id';
  const noPeriodo = 'WHERE ($1::date IS NULL OR pv.data >= $1::date) AND ($2::date IS NULL OR pv.data <= $2::date) AND ($3::int IS NULL OR p.unidade_id = $3)';
  const base = `FROM participacao_voluntario pv ${juncoes} ${noPeriodo}`;
  const [cadastro, totais, porMes, porProjeto, porArea, ranking] = await Promise.all([
    executor.query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE situacao = 'ativo')::int AS ativos,
              count(*) FILTER (WHERE situacao = 'em_validacao')::int AS em_validacao,
              count(*) FILTER (WHERE situacao = 'inativo')::int AS inativos
         FROM voluntario`,
    ),
    executor.query(`SELECT count(*)::int AS registros, count(DISTINCT pv.voluntario_id)::int AS participantes, COALESCE(sum(pv.horas), 0)::float AS horas ${base}`, valores),
    executor.query(`SELECT to_char(date_trunc('month', pv.data), 'YYYY-MM') AS rotulo, sum(pv.horas)::float AS valor ${base} GROUP BY 1 ORDER BY 1`, valores),
    executor.query(`SELECT p.nome AS rotulo, sum(pv.horas)::float AS valor ${base} GROUP BY p.id, p.nome ORDER BY valor DESC, p.nome LIMIT 10`, valores),
    executor.query(
      `SELECT COALESCE(NULLIF(area_atuacao, ''), 'Não informada') AS rotulo, count(*)::int AS valor
         FROM voluntario WHERE situacao = 'ativo' GROUP BY 1 ORDER BY valor DESC, 1`,
    ),
    executor.query(
      `SELECT v.nome, v.area_atuacao AS area, sum(pv.horas)::float AS horas, count(*)::int AS participacoes
         FROM participacao_voluntario pv JOIN voluntario v ON v.id = pv.voluntario_id ${juncoes} ${noPeriodo}
        GROUP BY v.id, v.nome, v.area_atuacao ORDER BY horas DESC, v.nome LIMIT $4`,
      [...valores, limite],
    ),
  ]);
  return {
    cadastro: cadastro.rows[0],
    totais: totais.rows[0],
    porMes: porMes.rows,
    porProjeto: porProjeto.rows,
    porArea: porArea.rows,
    ranking: ranking.rows,
  };
}

/**
 * Voluntários ativos no fim de cada um dos `meses` meses até `dataFim`. A situação de cada voluntário naquela data
 * é reconstruída pelo histórico (log_auditoria, acao alterar_status): a última troca até a data; sem troca até ali,
 * o "antes" da primeira troca depois dela; sem nenhuma troca, a situação atual. Só conta quem já estava cadastrado.
 * O parse JSON ocorre em JS com try/catch para nunca falhar caso `log_auditoria.detalhes` contenha texto livre legado,
 * evitando também subqueries correlacionadas O(meses × voluntários × trocas).
 */
async function ativosPorMes(executor, dataFim, meses = 6) {
  const { rows: fins } = await executor.query(
    `SELECT to_char(m, 'YYYY-MM') AS rotulo,
            (m + interval '1 month' - interval '1 day')::date AS fim
       FROM generate_series(date_trunc('month', $1::date) - make_interval(months => $2 - 1),
                            date_trunc('month', $1::date), interval '1 month') AS m
      ORDER BY m`,
    [dataFim, meses],
  );
  if (fins.length === 0) return [];

  const ultimoFim = fins[fins.length - 1].fim;
  const [{ rows: voluntarios }, { rows: logs }] = await Promise.all([
    executor.query(
      'SELECT id, data_cadastro, situacao FROM voluntario WHERE data_cadastro <= $1::date',
      [ultimoFim],
    ),
    executor.query(
      `SELECT entidade_id AS voluntario_id, data_hora::date AS dia, id, detalhes
         FROM log_auditoria
        WHERE entidade = 'voluntario' AND acao = 'alterar_status'
        ORDER BY entidade_id ASC, data_hora ASC, id ASC`,
    ),
  ]);

  const trocasPorVoluntario = new Map();
  for (const linha of logs) {
    if (!linha.detalhes) continue;
    let obj;
    try {
      obj = JSON.parse(linha.detalhes);
    } catch {
      continue;
    }
    if (!obj || typeof obj !== 'object') continue;
    const antes = obj.antes && typeof obj.antes === 'object' ? obj.antes.situacao : undefined;
    const depois = obj.depois && typeof obj.depois === 'object' ? obj.depois.situacao : undefined;
    let lista = trocasPorVoluntario.get(linha.voluntario_id);
    if (!lista) {
      lista = [];
      trocasPorVoluntario.set(linha.voluntario_id, lista);
    }
    lista.push({ dia: linha.dia, antes, depois });
  }

  return fins.map(({ rotulo, fim }) => {
    let ativos = 0;
    for (const v of voluntarios) {
      if (v.data_cadastro > fim) continue;
      const trocas = trocasPorVoluntario.get(v.id);
      let situacao = null;
      if (trocas && trocas.length > 0) {
        for (let i = trocas.length - 1; i >= 0; i -= 1) {
          if (trocas[i].dia <= fim && trocas[i].depois) {
            situacao = trocas[i].depois;
            break;
          }
        }
        if (!situacao) {
          for (let i = 0; i < trocas.length; i += 1) {
            if (trocas[i].dia > fim && trocas[i].antes) {
              situacao = trocas[i].antes;
              break;
            }
          }
        }
      }
      if ((situacao || v.situacao) === 'ativo') ativos += 1;
    }
    return { rotulo, valor: ativos };
  });
}

module.exports = {
  ativosPorMes,
  ORDENACOES,
  listar,
  contar,
  buscarPorId,
  buscarParaAtualizar,
  resumo,
  existeCpf,
  inserir,
  atualizar,
  atualizarSituacao,
  listarParticipacoes,
  contarParticipacoes,
  buscarParticipacao,
  buscarAtividade,
  existeParticipacao,
  inserirParticipacao,
  atualizarParticipacao,
  dashboard,
};
