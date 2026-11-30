// SQL do módulo relatorios: as consultas que viram CSV e o registro dos relatórios gerados (tabela relatorio).
//
// Cada tipo de dado devolve as colunas da IMPORTAÇÃO (com chaves naturais: nome da unidade, CPF, código do projeto,
// e-mail do responsável), para o arquivo exportado poder ser importado de volta, mais algumas colunas extras de
// leitura (nome do beneficiário, responsável...), que só entram quando pedidas.

// Para cada tipo: o SELECT (com todas as colunas possíveis) e as expressões dos filtros aceitos.
const CONSULTAS = Object.freeze({
  beneficiario: {
    sql: `SELECT b.nome, b.data_nascimento, b.cpf, b.contato, b.ativo, b.criado_em::date AS data_cadastro
            FROM beneficiario b`,
    periodoTimestamp: 'b.criado_em',
    ordem: 'b.nome, b.id',
  },
  visita: {
    sql: `SELECT un.nome AS unidade, v.data, v.tipo, v.visitado, v.finalidade, v.observacoes, v.resultado, v.status,
                 r.nome AS responsavel
            FROM visita v JOIN unidade un ON un.id = v.unidade_id JOIN usuario r ON r.id = v.responsavel_id`,
    periodo: 'v.data',
    unidade: 'v.unidade_id',
    ordem: 'v.data, v.id',
  },
  refeicao: {
    sql: `SELECT un.nome AS unidade, f.data, f.tipo_refeicao, f.quantidade_servida, f.beneficiarios_atendidos,
                 f.desperdicio_kg::float AS desperdicio_kg, f.producao_kg::float AS producao_kg, r.nome AS responsavel
            FROM refeicao f JOIN unidade un ON un.id = f.unidade_id JOIN usuario r ON r.id = f.responsavel_id`,
    periodo: 'f.data',
    unidade: 'f.unidade_id',
    ordem: 'f.data, f.id',
  },
  atendimento: {
    sql: `SELECT a.beneficiario_id, b.cpf AS beneficiario_cpf, p.codigo AS projeto_codigo, un.nome AS unidade, a.data,
                 a.tipo, a.situacao, a.observacoes, b.nome AS beneficiario_nome, p.nome AS projeto_nome,
                 r.nome AS responsavel
            FROM atendimento a
            JOIN beneficiario b ON b.id = a.beneficiario_id
            JOIN unidade un ON un.id = a.unidade_id
            JOIN usuario r ON r.id = a.responsavel_id
            LEFT JOIN projeto p ON p.id = a.projeto_id`,
    periodo: 'a.data',
    unidade: 'a.unidade_id',
    projeto: 'a.projeto_id',
    ordem: 'a.data, a.id',
  },
  frequencia: {
    sql: `SELECT f.atividade_id, f.beneficiario_id, b.cpf AS beneficiario_cpf, f.status, f.justificativa,
                 at.data, p.nome AS projeto, at.nome AS atividade, b.nome AS beneficiario_nome
            FROM frequencia f
            JOIN atividade at ON at.id = f.atividade_id
            JOIN projeto p ON p.id = at.projeto_id
            JOIN beneficiario b ON b.id = f.beneficiario_id`,
    periodo: 'at.data',
    unidade: 'p.unidade_id',
    projeto: 'p.id',
    ordem: 'at.data, at.id, b.nome, f.id',
  },
  projeto: {
    sql: `SELECT p.codigo, p.nome, p.descricao, p.objetivos, un.nome AS unidade, u.email AS responsavel_email,
                 p.data_inicio, p.data_fim, p.status, u.nome AS responsavel
            FROM projeto p JOIN unidade un ON un.id = p.unidade_id JOIN usuario u ON u.id = p.responsavel_id`,
    // Projeto ativo em algum momento do período (vigência que encosta no período).
    periodoSobreposto: { inicio: 'p.data_inicio', fim: 'p.data_fim' },
    unidade: 'p.unidade_id',
    projeto: 'p.id',
    ordem: 'p.data_inicio, p.id',
  },
  voluntario: {
    sql: `SELECT v.nome, v.cpf, v.telefone, v.email, v.area_atuacao, v.disponibilidade, v.situacao, v.data_cadastro
            FROM voluntario v`,
    periodo: 'v.data_cadastro',
    ordem: 'v.nome, v.id',
  },
  patrimonio: {
    sql: `SELECT b.codigo, b.nome, b.categoria, b.estado_conservacao, un.nome AS unidade, b.espaco_id, b.data_aquisicao,
                 b.situacao, e.nome AS espaco
            FROM patrimonio b JOIN unidade un ON un.id = b.unidade_id LEFT JOIN espaco e ON e.id = b.espaco_id`,
    unidade: 'b.unidade_id',
    ordem: 'b.codigo',
  },
  unidade: {
    sql: 'SELECT un.nome, un.endereco, un.status FROM unidade un',
    unidade: 'un.id',
    ordem: 'un.nome',
  },
});

/** Linhas de um tipo de dado, com os filtros aceitos. Busca `limite + 1` para o service saber se passou do limite. */
async function linhasDoTipo(executor, tipo, filtros, limite) {
  const consulta = CONSULTAS[tipo];
  const condicoes = [];
  const valores = [];
  const p = (valor) => `$${valores.push(valor)}`;
  if (consulta.periodo) {
    if (filtros.data_inicio) condicoes.push(`${consulta.periodo} >= ${p(filtros.data_inicio)}`);
    if (filtros.data_fim) condicoes.push(`${consulta.periodo} <= ${p(filtros.data_fim)}`);
  }
  if (consulta.periodoTimestamp) {
    if (filtros.data_inicio) condicoes.push(`${consulta.periodoTimestamp} >= ${p(filtros.data_inicio)}::date`);
    if (filtros.data_fim) condicoes.push(`${consulta.periodoTimestamp} < (${p(filtros.data_fim)}::date + 1)`);
  }
  if (consulta.periodoSobreposto) {
    const { inicio, fim } = consulta.periodoSobreposto;
    if (filtros.data_fim) condicoes.push(`${inicio} <= ${p(filtros.data_fim)}`);
    if (filtros.data_inicio) condicoes.push(`(${fim} IS NULL OR ${fim} >= ${p(filtros.data_inicio)})`);
  }
  if (filtros.unidade_id) condicoes.push(`${consulta.unidade} = ${p(filtros.unidade_id)}`);
  if (filtros.projeto_id) condicoes.push(`${consulta.projeto} = ${p(filtros.projeto_id)}`);
  const where = condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';
  const { rows } = await executor.query(`${consulta.sql} ${where} ORDER BY ${consulta.ordem} LIMIT ${p(limite + 1)}`, valores);
  return rows;
}

/** Quais filtros cada tipo de dado aceita (o service usa para validar e para listar os tipos). */
function filtrosDoTipo(tipo) {
  const consulta = CONSULTAS[tipo];
  return [
    ...(consulta.periodo || consulta.periodoTimestamp || consulta.periodoSobreposto ? ['data_inicio', 'data_fim'] : []),
    ...(consulta.unidade ? ['unidade_id'] : []),
    ...(consulta.projeto ? ['projeto_id'] : []),
  ];
}

// ---------------------------------------------------------------------------------------------
// Tabela relatorio

const COLUNAS_RELATORIO = `
  r.id, r.nome, r.tipo, r.formato, r.status, r.periodo_inicio, r.periodo_fim, r.filtros, r.colunas,
  r.linhas, r.tamanho_bytes, r.gerado_em, r.usuario_id, u.nome AS usuario_nome`;

async function inserir(executor, d) {
  const { rows } = await executor.query(
    `INSERT INTO relatorio (usuario_id, nome, tipo, periodo_inicio, periodo_fim, formato, filtros, colunas, status,
                            conteudo, linhas, tamanho_bytes)
     VALUES ($1, $2, $3, $4, $5, 'csv', $6, $7, 'concluido', $8, $9, $10) RETURNING id`,
    [d.usuario_id, d.nome, d.tipo, d.periodo_inicio, d.periodo_fim, JSON.stringify(d.filtros), JSON.stringify(d.colunas),
      d.conteudo, d.linhas, d.tamanho_bytes],
  );
  return rows[0].id;
}

/** Admin vê todos; os outros perfis, só os próprios e compatíveis com o perfil atual. */
function montarFiltros({ tipo, usuario_id: usuarioId, tipos_permitidos: tiposPermitidos }) {
  const condicoes = [];
  const valores = [];
  if (tipo) condicoes.push(`r.tipo = $${valores.push(tipo)}`);
  if (usuarioId) condicoes.push(`r.usuario_id = $${valores.push(usuarioId)}`);
  if (tiposPermitidos) condicoes.push(`r.tipo = ANY($${valores.push(tiposPermitidos)}::text[])`);
  return { where: condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '', valores };
}

async function listar(executor, filtros, { limit, offset }) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(
    `SELECT ${COLUNAS_RELATORIO} FROM relatorio r JOIN usuario u ON u.id = r.usuario_id ${where}
      ORDER BY r.gerado_em DESC, r.id DESC LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limit, offset],
  );
  return rows;
}

async function contar(executor, filtros) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(`SELECT count(*)::int AS total FROM relatorio r ${where}`, valores);
  return rows[0].total;
}

async function buscarPorId(executor, id, { comConteudo = false } = {}) {
  const { rows } = await executor.query(
    `SELECT ${COLUNAS_RELATORIO}${comConteudo ? ', r.conteudo' : ''}
       FROM relatorio r JOIN usuario u ON u.id = r.usuario_id WHERE r.id = $1`,
    [id],
  );
  return rows[0] || null;
}

module.exports = { CONSULTAS, linhasDoTipo, filtrosDoTipo, inserir, listar, contar, buscarPorId };
