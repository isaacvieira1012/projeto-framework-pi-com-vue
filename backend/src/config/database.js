const { Pool, types } = require('pg');
const { databaseUrl } = require('./env');

// Colunas DATE voltam como texto 'YYYY-MM-DD'. Sem isso o pg cria um Date à meia-noite
// do fuso local, e a data "anda" um dia quando é convertida para UTC.
const OID_DATE = 1082;
types.setTypeParser(OID_DATE, (valor) => valor);

if (!databaseUrl) {
  throw new Error('URL do banco não definida: configure DATABASE_URL (ou DATABASE_URL_TEST nos testes) no .env');
}

// Pool único da aplicação. Nenhum outro arquivo cria Pool ou Client.
const pool = new Pool({
  connectionString: databaseUrl,
  max: Number(process.env.DB_POOL_MAX) || 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  statement_timeout: Number(process.env.DB_STATEMENT_TIMEOUT_MS) || 15000,
});

pool.on('error', (erro) => {
  // Erro em uma conexão ociosa (por exemplo, o banco reiniciou). A próxima consulta abre outra.
  console.error('Erro inesperado em conexão ociosa do banco:', erro.message);
});

function query(texto, valores) {
  return pool.query(texto, valores);
}

/**
 * Roda `fn(client)` dentro de uma transação: COMMIT se der certo, ROLLBACK e relança o erro se falhar.
 *
 * Com `opcoes.client`, a função participa da transação de quem chamou (por exemplo, o importador de CSV)
 * e não abre, confirma nem desfaz nada por conta própria.
 */
async function comTransacao(fn, opcoes = {}) {
  if (opcoes.client) {
    return fn(opcoes.client);
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const resultado = await fn(client);
    await client.query('COMMIT');
    return resultado;
  } catch (erro) {
    try {
      await client.query('ROLLBACK');
    } catch (erroRollback) {
      console.error('Falha ao desfazer a transação:', erroRollback.message);
    }
    throw erro;
  } finally {
    client.release();
  }
}

async function verificarConexao() {
  await pool.query('SELECT 1');
}

function encerrar() {
  return pool.end();
}

module.exports = { pool, query, comTransacao, verificarConexao, encerrar };
