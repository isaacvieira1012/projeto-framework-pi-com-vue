// SQL de usuário: login (auth), administração (usuarios), recuperação de senha e o script do primeiro admin.
// Só buscarParaLogin e buscarSenhaHash devolvem senha_hash, e só os services de auth/usuarios as usam.
const { escaparLike } = require('../utils/sql');

const COLUNAS_PUBLICAS = 'u.id, u.nome, u.email, p.nome AS perfil, u.status, u.ultimo_acesso, u.criado_em';
const DE_USUARIOS = 'FROM usuario u JOIN perfil p ON p.id = u.perfil_id';

// ---------------------------------------------------------------------------------------------
// Login e sessão

async function buscarParaLogin(executor, email) {
  const { rows } = await executor.query(
    `SELECT u.id, u.nome, u.email, u.status, u.senha_hash, p.nome AS perfil ${DE_USUARIOS} WHERE u.email = $1`,
    [email],
  );
  return rows[0] || null;
}

/** Usuário da sessão, relido a cada requisição (SPEC-auth regra 7). Sem senha_hash. */
async function buscarParaSessao(executor, id) {
  const { rows } = await executor.query(`SELECT u.id, u.nome, u.email, u.status, p.nome AS perfil ${DE_USUARIOS} WHERE u.id = $1`, [id]);
  return rows[0] || null;
}

async function registrarAcesso(executor, id) {
  await executor.query('UPDATE usuario SET ultimo_acesso = CURRENT_TIMESTAMP WHERE id = $1', [id]);
}

/** Encerra as sessões abertas do usuário (menos `exceto`, a sessão atual, quando informada). */
async function encerrarSessoes(executor, usuarioId, exceto = null) {
  await executor.query(
    "DELETE FROM sessao WHERE (sess->>'usuarioId') = $1::text AND ($2::text IS NULL OR sid <> $2)",
    [String(usuarioId), exceto],
  );
}

// ---------------------------------------------------------------------------------------------
// Consulta e administração

function montarFiltros(f) {
  const condicoes = [];
  const valores = [];
  const parametro = (valor) => `$${valores.push(valor)}`;
  if (f.nome) condicoes.push(`u.nome ILIKE ${parametro(`%${escaparLike(f.nome)}%`)}`);
  if (f.email) condicoes.push(`u.email ILIKE ${parametro(`%${escaparLike(f.email)}%`)}`);
  // Campo único de busca da tela Usuários: nome OU e-mail.
  if (f.busca) {
    const termo = parametro(`%${escaparLike(f.busca)}%`);
    condicoes.push(`(u.nome ILIKE ${termo} OR u.email ILIKE ${termo})`);
  }
  if (f.perfil) condicoes.push(`p.nome = ${parametro(f.perfil)}`);
  if (f.status) condicoes.push(`u.status = ${parametro(f.status)}`);
  return { where: condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '', valores };
}

const ORDENACOES = Object.freeze({ nome: 'u.nome ASC, u.id ASC', criado_em: 'u.criado_em DESC, u.id DESC' });

async function listar(executor, filtros, { limit, offset, ordenar = 'nome' }) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(
    `SELECT ${COLUNAS_PUBLICAS} ${DE_USUARIOS} ${where}
      ORDER BY ${ORDENACOES[ordenar] || ORDENACOES.nome}
      LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
    [...valores, limit, offset],
  );
  return rows;
}

async function contar(executor, filtros) {
  const { where, valores } = montarFiltros(filtros);
  const { rows } = await executor.query(`SELECT count(*)::int AS total ${DE_USUARIOS} ${where}`, valores);
  return rows[0].total;
}

async function buscarPorId(executor, id, { travar = false } = {}) {
  const { rows } = await executor.query(
    `SELECT ${COLUNAS_PUBLICAS} ${DE_USUARIOS} WHERE u.id = $1 ${travar ? 'FOR UPDATE OF u' : ''}`,
    [id],
  );
  return rows[0] || null;
}

async function buscarSenhaHash(executor, id) {
  const { rows } = await executor.query('SELECT senha_hash FROM usuario WHERE id = $1', [id]);
  return rows[0] ? rows[0].senha_hash : null;
}

async function existeEmail(executor, email, exceto = null) {
  const { rows } = await executor.query('SELECT 1 FROM usuario WHERE email = $1 AND ($2::int IS NULL OR id <> $2)', [email, exceto]);
  return rows.length > 0;
}

/** Admins ativos, travados: a regra do último admin não pode ser furada por duas requisições ao mesmo tempo. */
async function adminsAtivos(executor) {
  const { rows } = await executor.query(
    `SELECT u.id FROM usuario u JOIN perfil p ON p.id = u.perfil_id
      WHERE p.nome = 'admin' AND u.status = 'ativo' FOR UPDATE OF u`,
  );
  return rows.map((linha) => linha.id);
}

async function buscarPerfil(executor, nome) {
  const { rows } = await executor.query('SELECT id, nome FROM perfil WHERE nome = $1', [nome]);
  return rows[0] || null;
}

async function listarPerfis(executor) {
  const { rows } = await executor.query(
    `SELECT id, nome, descricao FROM perfil
      ORDER BY array_position(ARRAY['admin', 'supervisor', 'operador', 'visualizador'], nome::text), id`,
  );
  return rows;
}

async function inserir(executor, { perfilId, nome, email, senhaHash, status }) {
  const { rows } = await executor.query(
    `INSERT INTO usuario (perfil_id, nome, email, senha_hash, status)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, nome, email, status`,
    [perfilId, nome, email, senhaHash, status],
  );
  return rows[0];
}

async function atualizar(executor, id, { nome, email, perfilId }) {
  await executor.query('UPDATE usuario SET nome = $1, email = $2, perfil_id = $3 WHERE id = $4', [nome, email, perfilId, id]);
}

async function atualizarNome(executor, id, nome) {
  await executor.query('UPDATE usuario SET nome = $1 WHERE id = $2', [nome, id]);
}

async function definirStatus(executor, id, status, perfilId = null) {
  await executor.query(
    'UPDATE usuario SET status = $1, perfil_id = COALESCE($2, perfil_id) WHERE id = $3',
    [status, perfilId, id],
  );
}

async function definirSenha(executor, id, senhaHash) {
  await executor.query('UPDATE usuario SET senha_hash = $1 WHERE id = $2', [senhaHash, id]);
}

// ---------------------------------------------------------------------------------------------
// Recuperação de senha (só o hash do token é guardado)

/** Invalida (expira agora) os tokens ainda não usados do usuário. */
async function invalidarTokens(executor, usuarioId) {
  await executor.query(
    'UPDATE recuperacao_senha SET expira_em = CURRENT_TIMESTAMP WHERE usuario_id = $1 AND usado_em IS NULL AND expira_em > CURRENT_TIMESTAMP',
    [usuarioId],
  );
}

async function inserirToken(executor, { usuarioId, tokenHash, minutos }) {
  await executor.query(
    `INSERT INTO recuperacao_senha (usuario_id, token_hash, expira_em)
     VALUES ($1, $2, CURRENT_TIMESTAMP + make_interval(mins => $3))`,
    [usuarioId, tokenHash, minutos],
  );
}

/** Token válido: existe, não foi usado e não venceu. Travado até o fim da transação (uso único). */
async function buscarTokenValido(executor, tokenHash) {
  const { rows } = await executor.query(
    `SELECT id, usuario_id FROM recuperacao_senha
      WHERE token_hash = $1 AND usado_em IS NULL AND expira_em > CURRENT_TIMESTAMP
      FOR UPDATE`,
    [tokenHash],
  );
  return rows[0] || null;
}

async function marcarTokenUsado(executor, id) {
  await executor.query('UPDATE recuperacao_senha SET usado_em = CURRENT_TIMESTAMP WHERE id = $1', [id]);
}

module.exports = {
  buscarParaLogin,
  buscarParaSessao,
  registrarAcesso,
  encerrarSessoes,
  ORDENACOES,
  listar,
  contar,
  buscarPorId,
  buscarSenhaHash,
  existeEmail,
  adminsAtivos,
  buscarPerfil,
  listarPerfis,
  inserir,
  atualizar,
  atualizarNome,
  definirStatus,
  definirSenha,
  invalidarTokens,
  inserirToken,
  buscarTokenValido,
  marcarTokenUsado,
};
