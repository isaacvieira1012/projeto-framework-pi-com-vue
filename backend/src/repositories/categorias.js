// SQL das categorias de projeto (parte do módulo projetos, SPEC-projetos.md).

async function listar(executor, { limit, offset }) {
  const { rows } = await executor.query(
    'SELECT id, nome FROM categoria ORDER BY nome ASC, id ASC LIMIT $1 OFFSET $2',
    [limit, offset],
  );
  return rows;
}

async function contar(executor) {
  const { rows } = await executor.query('SELECT count(*)::int AS total FROM categoria');
  return rows[0].total;
}

/** Procura pelo nome sem diferenciar maiúsculas ("Educação" = "educação"). */
async function existeNome(executor, nome) {
  const { rows } = await executor.query('SELECT 1 FROM categoria WHERE lower(nome) = lower($1) LIMIT 1', [nome]);
  return rows.length > 0;
}

async function inserir(executor, nome) {
  const { rows } = await executor.query('INSERT INTO categoria (nome) VALUES ($1) RETURNING id, nome', [nome]);
  return rows[0];
}

module.exports = { listar, contar, existeNome, inserir };
