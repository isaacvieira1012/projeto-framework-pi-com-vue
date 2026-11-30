// Roda uma vez antes de todos os testes: recria o banco de teste a partir das migrations.
const { Client } = require('pg');
const { verificarBancoDeTeste, recriarEsquema } = require('./banco');

module.exports = async function globalSetup() {
  const path = require('path');
  const fs = require('fs');
  const envLocal = path.resolve(process.cwd(), '.env');
  const envBackend = path.resolve(__dirname, '..', '..', '.env');
  if (fs.existsSync(envLocal)) {
    require('dotenv').config({ path: envLocal });
  } else if (fs.existsSync(envBackend)) {
    require('dotenv').config({ path: envBackend });
  } else {
    require('dotenv').config();
  }
  process.env.NODE_ENV = process.env.NODE_ENV || 'test';

  const urlTeste = process.env.DATABASE_URL_TEST;
  verificarBancoDeTeste({
    nodeEnv: process.env.NODE_ENV,
    urlTeste,
    urlDesenvolvimento: process.env.DATABASE_URL,
  });

  const client = new Client({ connectionString: urlTeste });
  await client.connect();
  try {
    await recriarEsquema(client);
  } finally {
    await client.end();
  }
};
