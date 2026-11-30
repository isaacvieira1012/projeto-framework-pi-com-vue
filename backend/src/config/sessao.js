// Sessão por cookie guardada no Postgres (tabela `sessao`, migration 004). SPEC-auth, regras 5 e 6.
// Expira por inatividade (RNF12): com `rolling`, cada requisição renova o prazo do cookie e da sessão.
const session = require('express-session');
const criarStore = require('connect-pg-simple');
const { pool } = require('./database');
const { nodeEnv, sessionSecret, sessionTimeoutMinutes } = require('./env');

if (!sessionSecret || sessionSecret === 'troque-por-um-valor-aleatorio') {
  throw new Error('SESSION_SECRET não definido (ou ainda com o valor de exemplo): configure um valor aleatório no .env');
}
if (nodeEnv === 'production' && sessionSecret.length < 32) {
  throw new Error('SESSION_SECRET em produção deve ter pelo menos 32 caracteres aleatórios');
}

const PgStore = criarStore(session);
const NOME_COOKIE = 'gi.sid';
const OPCOES_COOKIE = Object.freeze({
  httpOnly: true,
  sameSite: 'lax',
  secure: nodeEnv === 'production',
  path: '/',
});

const sessao = session({
  name: NOME_COOKIE,
  secret: sessionSecret,
  store: new PgStore({
    pool,
    tableName: 'sessao',
    createTableIfMissing: false,
    // Limpeza periódica das sessões vencidas; desligada nos testes para não deixar timer aberto.
    pruneSessionInterval: nodeEnv === 'test' ? false : 15 * 60,
  }),
  resave: false,
  saveUninitialized: false,
  rolling: true,
  cookie: {
    ...OPCOES_COOKIE,
    maxAge: sessionTimeoutMinutes * 60 * 1000,
  },
});

module.exports = { sessao, NOME_COOKIE, OPCOES_COOKIE };
