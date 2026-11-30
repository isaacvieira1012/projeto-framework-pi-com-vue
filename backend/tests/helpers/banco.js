// Utilitários do banco de teste. Só funcionam com NODE_ENV=test e um banco cujo nome termina em "_test".
const fs = require('fs');
const path = require('path');

const PASTA_MIGRATIONS = path.join(__dirname, '..', '..', 'migrations');

/**
 * Garante que os testes nunca rodem contra o banco de desenvolvimento ou de produção.
 * Lança um erro com o motivo quando alguma condição falha.
 */
function verificarBancoDeTeste({ nodeEnv, urlTeste, urlDesenvolvimento }) {
  if (nodeEnv !== 'test') {
    throw new Error(`Os testes de banco só rodam com NODE_ENV=test (atual: ${nodeEnv || 'vazio'})`);
  }
  if (!urlTeste) {
    throw new Error('DATABASE_URL_TEST não definida no .env');
  }
  if (urlDesenvolvimento && urlTeste === urlDesenvolvimento) {
    throw new Error('DATABASE_URL_TEST é igual a DATABASE_URL: os testes apagariam o banco de desenvolvimento');
  }
  const nomeBanco = new URL(urlTeste).pathname.replace(/^\//, '');
  if (!nomeBanco.endsWith('_test')) {
    throw new Error(`O banco de teste precisa terminar em "_test" (atual: "${nomeBanco}")`);
  }
}

function listarMigrations() {
  return fs.readdirSync(PASTA_MIGRATIONS)
    .filter((arquivo) => /^\d{3}_.+\.sql$/.test(arquivo))
    .sort();
}

/** Apaga o schema public e aplica todas as migrations em ordem, usando o client informado. */
async function recriarEsquema(client) {
  await client.query('DROP SCHEMA IF EXISTS public CASCADE');
  await client.query('CREATE SCHEMA public');
  for (const arquivo of listarMigrations()) {
    const sql = fs.readFileSync(path.join(PASTA_MIGRATIONS, arquivo), 'utf8');
    try {
      await client.query(sql);
    } catch (erro) {
      throw new Error(`Falha ao aplicar a migration ${arquivo}: ${erro.message}`);
    }
  }
}

// Mapa do esquema, montado uma vez por processo:
//   ordem       → tabelas em ordem de exclusão (filhas antes das mães, pelas chaves estrangeiras)
//   sequencias  → sequência do id de cada tabela (quando existe)
//   sondagem    → consulta que devolve as tabelas "sujas": com linhas ou com a sequência já usada
//                 (um INSERT desfeito por rollback avança a sequência sem deixar linha)
let mapa = null;

// Dados de referência criados pelas migrations (ex.: os 4 perfis da 002). A limpeza não apaga estas tabelas.
const TABELAS_DE_REFERENCIA = new Set(['perfil']);

/** Ordena as tabelas para exclusão: uma tabela só aparece depois de todas as que apontam para ela. */
function ordenarParaExclusao(tabelas, chaves) {
  const filhasPendentes = new Map(tabelas.map((tabela) => [tabela, new Set()]));
  for (const { filha, mae } of chaves) {
    if (filha !== mae) filhasPendentes.get(mae).add(filha);
  }
  const ordem = [];
  while (ordem.length < tabelas.length) {
    const livres = tabelas.filter((t) => !ordem.includes(t) && filhasPendentes.get(t).size === 0);
    if (livres.length === 0) throw new Error('Ciclo de chaves estrangeiras: limparBanco não sabe a ordem');
    for (const tabela of livres) {
      ordem.push(tabela);
      for (const filhas of filhasPendentes.values()) filhas.delete(tabela);
    }
  }
  return ordem;
}

async function montarMapa(pool) {
  const { rows: tabelas } = await pool.query(
    `SELECT t.tablename AS tabela,
            CASE WHEN EXISTS (SELECT 1 FROM information_schema.columns c
                               WHERE c.table_schema = 'public' AND c.table_name = t.tablename AND c.column_name = 'id')
                 THEN pg_get_serial_sequence(format('%I', t.tablename), 'id') END AS sequencia
       FROM pg_tables t
      WHERE t.schemaname = 'public'`,
  );
  const { rows: chaves } = await pool.query(
    `SELECT filha.relname AS filha, mae.relname AS mae
       FROM pg_constraint c
       JOIN pg_class filha ON filha.oid = c.conrelid
       JOIN pg_class mae ON mae.oid = c.confrelid
       JOIN pg_namespace n ON n.oid = filha.relnamespace
      WHERE c.contype = 'f' AND n.nspname = 'public'`,
  );

  const limpaveis = tabelas.filter((linha) => !TABELAS_DE_REFERENCIA.has(linha.tabela));
  const nomes = limpaveis.map((linha) => linha.tabela);
  const sequencias = Object.fromEntries(limpaveis.map((linha) => [linha.tabela, linha.sequencia]));
  const chavesLimpaveis = chaves.filter((c) => !TABELAS_DE_REFERENCIA.has(c.filha) && !TABELAS_DE_REFERENCIA.has(c.mae));
  const sondagem = limpaveis.map(({ tabela, sequencia }) => {
    const sequenciaUsada = sequencia
      ? ` OR EXISTS (SELECT 1 FROM pg_sequences WHERE format('%I.%I', schemaname, sequencename) = '${sequencia}' AND last_value IS NOT NULL)`
      : '';
    return `SELECT '${tabela}' AS tabela WHERE EXISTS (SELECT 1 FROM "${tabela}")${sequenciaUsada}`;
  }).join(' UNION ALL ');

  return { ordem: ordenarParaExclusao(nomes, chavesLimpaveis), sequencias, sondagem };
}

/**
 * Esvazia as tabelas usadas pelo teste anterior e reinicia as sequências delas.
 * Use no beforeEach dos testes de integração.
 * Só mexe nas tabelas "sujas" e usa DELETE na ordem das chaves estrangeiras: o TRUNCATE ... CASCADE
 * custava de 90 a 390 ms por teste; assim custa poucos milissegundos.
 */
async function limparBanco() {
  const { pool } = require('../../src/config/database');
  if (!mapa) mapa = await montarMapa(pool);
  if (mapa.ordem.length === 0) return;

  const { rows } = await pool.query(mapa.sondagem);
  const sujas = new Set(rows.map((linha) => linha.tabela));
  if (sujas.size === 0) return;

  const comandos = mapa.ordem.filter((tabela) => sujas.has(tabela)).map((tabela) => `DELETE FROM "${tabela}"`);
  for (const tabela of sujas) {
    if (mapa.sequencias[tabela]) comandos.push(`ALTER SEQUENCE ${mapa.sequencias[tabela]} RESTART`);
  }
  await pool.query(comandos.join('; '));
}

module.exports = { verificarBancoDeTeste, listarMigrations, recriarEsquema, limparBanco };
