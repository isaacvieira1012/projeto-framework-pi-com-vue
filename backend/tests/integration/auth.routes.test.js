// Login de verdade, SEM o mock de autenticação: cookie, sessão no Postgres e middleware real.
const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { criarUsuario } = require('../helpers/fabricas');
const { gerarHash } = require('../../src/utils/senha');
const { limitador, MENSAGEM_LOGIN_INVALIDO } = require('../../src/services/auth');

const SENHA = 'Segredo123';
let hashDaSenha;
let ana;

beforeAll(async () => {
  hashDaSenha = await gerarHash(SENHA);
});

beforeEach(async () => {
  await limparBanco();
  limitador.limpar();
  ana = await criarUsuario({ perfil: 'supervisor', nome: 'Ana', email: 'ana@teste.local', senha_hash: hashDaSenha });
});
afterAll(encerrar);

async function entrar(email = 'ana@teste.local', senha = SENHA) {
  const agente = request.agent(app);
  const res = await agente.post('/api/auth/login').send({ email, senha });
  return { agente, res };
}

async function auditoria() {
  const { rows } = await query('SELECT usuario_id, acao, detalhes FROM log_auditoria ORDER BY id');
  return rows;
}

describe('POST /api/auth/login', () => {
  test('credenciais certas: 200, cookie de sessão seguro e dados sem senha', async () => {
    const { res } = await entrar('  ANA@teste.local ');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ dados: { id: ana.id, nome: 'Ana', email: 'ana@teste.local', perfil: 'supervisor' } });

    const cookie = res.headers['set-cookie'].find((c) => c.startsWith('gi.sid='));
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(JSON.stringify(res.body)).not.toMatch(/scrypt|senha/);
  });

  test('registra o acesso e a auditoria de login', async () => {
    await entrar();
    const { rows } = await query('SELECT ultimo_acesso FROM usuario WHERE id = $1', [ana.id]);
    expect(rows[0].ultimo_acesso).toBeInstanceOf(Date);
    expect(await auditoria()).toEqual([{ usuario_id: ana.id, acao: 'login', detalhes: null }]);
  });

  test('senha errada e e-mail inexistente: 401 com a MESMA mensagem', async () => {
    const errada = (await entrar('ana@teste.local', 'Errada999')).res;
    const inexistente = (await entrar('ninguem@teste.local', SENHA)).res;
    for (const res of [errada, inexistente]) {
      expect(res.status).toBe(401);
      expect(res.body.erro).toEqual({ codigo: 'NAO_AUTENTICADO', mensagem: MENSAGEM_LOGIN_INVALIDO });
      expect(res.headers['set-cookie']).toBeUndefined();
    }
  });

  test('falha de login vai para a auditoria com o e-mail, nunca com a senha', async () => {
    await entrar('ana@teste.local', 'Errada999');
    const linhas = await auditoria();
    expect(linhas).toEqual([{ usuario_id: null, acao: 'login_falhou', detalhes: '{"email":"ana@teste.local"}' }]);
    expect(JSON.stringify(linhas)).not.toMatch(/Errada999/);
  });

  test('campos ausentes → 400 com os dois campos', async () => {
    const res = await request(app).post('/api/auth/login').send({});
    expect(res.status).toBe(400);
    expect(res.body.erro.campos).toEqual({ email: 'obrigatório', senha: 'obrigatório' });
  });

  test('cadastro pendente: 403 CONTA_PENDENTE só com a senha certa', async () => {
    await criarUsuario({ email: 'nova@teste.local', senha_hash: hashDaSenha, status: 'pendente' });
    expect((await entrar('nova@teste.local', 'Errada999')).res.status).toBe(401);
    const { res } = await entrar('nova@teste.local');
    expect(res.status).toBe(403);
    expect(res.body.erro.codigo).toBe('CONTA_PENDENTE');
  });

  test('conta inativa: 403 CONTA_INATIVA', async () => {
    await query("UPDATE usuario SET status = 'inativo' WHERE id = $1", [ana.id]);
    const { res } = await entrar();
    expect(res.status).toBe(403);
    expect(res.body.erro.codigo).toBe('CONTA_INATIVA');
  });

  test('5 falhas bloqueiam: a 6ª tentativa recebe 429 mesmo com a senha certa', async () => {
    for (let i = 0; i < 5; i += 1) {
      expect((await entrar('ana@teste.local', 'Errada999')).res.status).toBe(401);
    }
    const { res } = await entrar();
    expect(res.status).toBe(429);
    expect(res.body.erro.codigo).toBe('MUITAS_TENTATIVAS');
  });

  test('cada login gera uma sessão nova (sem fixação de sessão)', async () => {
    const primeiro = (await entrar()).res.headers['set-cookie'][0].split(';')[0];
    const segundo = (await entrar()).res.headers['set-cookie'][0].split(';')[0];
    expect(primeiro).not.toBe(segundo);
  });
});

describe('sessão', () => {
  test('GET /api/auth/sessao e rotas protegidas funcionam com o cookie', async () => {
    const { agente } = await entrar();
    expect((await agente.get('/api/auth/sessao')).body.dados).toEqual({ id: ana.id, nome: 'Ana', email: 'ana@teste.local', perfil: 'supervisor' });
    expect((await agente.get('/api/projetos')).status).toBe(200);
  });

  test('sem cookie → 401 (não existe mais usuário fixo)', async () => {
    expect((await request(app).get('/api/auth/sessao')).status).toBe(401);
    expect((await request(app).get('/api/projetos')).status).toBe(401);
  });

  test('a permissão vem do perfil real: supervisor recebe 403 numa rota só de admin', async () => {
    const { agente } = await entrar();
    expect((await agente.post('/api/unidades').send({ nome: 'X' })).status).toBe(403);
  });

  test('sessão vencida por inatividade → 401 (RNF12)', async () => {
    const { agente } = await entrar();
    await query("UPDATE sessao SET expire = now() - interval '1 minute'");
    expect((await agente.get('/api/auth/sessao')).status).toBe(401);
  });

  test('cada requisição renova o prazo da sessão', async () => {
    const { agente } = await entrar();
    await query("UPDATE sessao SET expire = now() + interval '1 minute'");
    await agente.get('/api/auth/sessao');
    const { rows } = await query("SELECT expire > now() + interval '20 minutes' AS renovada FROM sessao");
    expect(rows[0].renovada).toBe(true);
  });

  test('usuário inativado no meio da sessão perde o acesso na próxima requisição', async () => {
    const { agente } = await entrar();
    await query("UPDATE usuario SET status = 'inativo' WHERE id = $1", [ana.id]);
    expect((await agente.get('/api/auth/sessao')).status).toBe(401);
    const { rows } = await query('SELECT count(*)::int AS total FROM sessao');
    expect(rows[0].total).toBe(0);
  });

  test('perfil trocado vale na hora', async () => {
    const { agente } = await entrar();
    await query("UPDATE usuario SET perfil_id = (SELECT id FROM perfil WHERE nome = 'admin') WHERE id = $1", [ana.id]);
    expect((await agente.get('/api/auth/sessao')).body.dados.perfil).toBe('admin');
  });
});

describe('POST /api/auth/logout', () => {
  test('encerra a sessão: 204, auditoria, e o cookie deixa de valer', async () => {
    const { agente } = await entrar();
    const res = await agente.post('/api/auth/logout');
    expect(res.status).toBe(204);
    expect((await agente.get('/api/auth/sessao')).status).toBe(401);
    expect((await auditoria()).map((l) => l.acao)).toEqual(['login', 'logout']);
    const { rows } = await query('SELECT count(*)::int AS total FROM sessao');
    expect(rows[0].total).toBe(0);
  });

  test('sem sessão → 401', async () => {
    expect((await request(app).post('/api/auth/logout')).status).toBe(401);
  });
});

describe('front servido pela API (mesma origem)', () => {
  test('as páginas estáticas abrem; /api continua respondendo JSON', async () => {
    const pagina = await request(app).get('/login.html');
    expect(pagina.status).toBe(200);
    expect(pagina.headers['content-type']).toMatch(/html/);
    expect((await request(app).get('/api/nao-existe')).body.erro.codigo).toBe('NAO_ENCONTRADO');
  });
});
