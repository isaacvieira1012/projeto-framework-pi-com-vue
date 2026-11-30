// SQL da importação de CSV (SPEC-importacao-csv.md): histórico em importacao_csv e tradução das chaves naturais.

async function inserir(executor, { usuarioId, tabelaDestino, nomeArquivo, linhasImportadas, status, arquivo = null }) {
  const { rows } = await executor.query(
    `INSERT INTO importacao_csv (usuario_id, tabela_destino, nome_arquivo, linhas_importadas, status, arquivo, tamanho_bytes)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, usuario_id, tabela_destino, nome_arquivo, linhas_importadas, status, data_hora, tamanho_bytes,
               (arquivo IS NOT NULL) AS tem_arquivo`,
    [usuarioId, tabelaDestino, nomeArquivo, linhasImportadas, status, arquivo, arquivo ? arquivo.length : null],
  );
  return rows[0];
}

function montarFiltros({ tabela, status }) {
  const condicoes = [];
  const valores = [];
  if (tabela) condicoes.push(`i.tabela_destino = $${valores.push(tabela)}`);
  if (status) condicoes.push(`i.status = $${valores.push(status)}`);
  return { where: condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '', valores };
}

async function listar(executor, filtros, { limit, offset }) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(
    `SELECT i.id, i.tabela_destino, i.nome_arquivo, i.linhas_importadas, i.status, i.data_hora,
            i.usuario_id, u.nome AS usuario_nome, i.tamanho_bytes, (i.arquivo IS NOT NULL) AS tem_arquivo
       FROM importacao_csv i JOIN usuario u ON u.id = i.usuario_id
       ${where}
      ORDER BY i.data_hora DESC, i.id DESC
      LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limit, offset],
  );
  return rows;
}

async function contar(executor, filtros) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(`SELECT count(*)::int AS total FROM importacao_csv i ${where}`, valores);
  return rows[0].total;
}

// Chaves naturais → ids. Cada função devolve a lista de ids encontrados (0, 1 ou mais, para detectar ambiguidade).

async function idsDaUnidadePorNome(executor, nome) {
  const { rows } = await executor.query('SELECT id FROM unidade WHERE lower(nome) = lower($1) ORDER BY id LIMIT 2', [nome]);
  return rows.map((r) => r.id);
}

async function idsDoProjetoPorCodigo(executor, codigo) {
  const { rows } = await executor.query('SELECT id FROM projeto WHERE upper(codigo) = upper($1) ORDER BY id LIMIT 2', [codigo]);
  return rows.map((r) => r.id);
}

async function idsDoBeneficiarioPorCpf(executor, cpf) {
  const { rows } = await executor.query('SELECT id FROM beneficiario WHERE cpf = $1 ORDER BY id LIMIT 2', [cpf]);
  return rows.map((r) => r.id);
}

async function idsDoUsuarioPorEmail(executor, email) {
  const { rows } = await executor.query('SELECT id FROM usuario WHERE lower(email) = lower($1) ORDER BY id LIMIT 2', [email]);
  return rows.map((r) => r.id);
}

/** O arquivo original de uma importação (BYTEA → Buffer), com quem enviou e a tabela de destino. */
async function buscarArquivo(executor, id) {
  const { rows } = await executor.query(
    'SELECT id, usuario_id, tabela_destino, nome_arquivo, arquivo FROM importacao_csv WHERE id = $1',
    [id],
  );
  return rows[0] || null;
}

module.exports = {
  inserir,
  buscarArquivo,
  listar,
  contar,
  idsDaUnidadePorNome,
  idsDoProjetoPorCodigo,
  idsDoBeneficiarioPorCpf,
  idsDoUsuarioPorEmail,
};
