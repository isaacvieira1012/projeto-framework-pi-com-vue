// Usuários com o login de verdade (sem mock): cadastro, aprovação, administração, própria conta e recuperação.
const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { criarUsuario } = require('../helpers/fabricas');
const { gerarHash } = require('../../src/utils/senha');
const { limitador } = require('../../src/services/auth');
const usuariosService = require('../../src/services/usuarios');
const notificacao = require('../../src/utils/notificacao');

const SENHA = 'Segredo123';
let hash;
let admin;

beforeAll(async () => {
  hash = await gerarHash(SENHA);
});

beforeEach(async () => {
  await limparBanco();
  limitador.limpar();
  usuariosService.limparLimiteDeRecuperacao();
  admin = await criarUsuario({ perfil: 'admin', nome: 'Admin', email: 'admin@teste.local', senha_hash: hash });
});
afterEach(() => jest.restoreAllMocks());
afterAll(encerrar);

async function entrar(email, senha = SENHA) {
  const agente = request.agent(app);
  const res = await agente.post('/api/auth/login').send({ email, senha });
  return { agente, res };
}
const comoAdmin = async () => (await entrar('admin@teste.local')).agente;
const semSenhaHash = (res) => expect(JSON.stringify(res.body)).not.toMatch(/senha_hash|scrypt|token_hash/);

describe('cadastro público (D9) e aprovação', () => {
  test('entra pendente como visualizador, mesmo pedindo perfil admin; não consegue entrar até aprovar', async () => {
    const res = await request(app).post('/api/auth/cadastro')
      .send({ nome: 'Nova Pessoa', email: 'Nova@Teste.local', senha: 'Senha2026', perfil: 'admin', status: 'ativo' });
    expect(res.status).toBe(201);
    expect(res.body.dados).toEqual({ id: expect.any(Number), nome: 'Nova Pessoa', email: 'nova@teste.local', status: 'pendente' });
    const { rows } = await query('SELECT p.nome AS perfil FROM usuario u JOIN perfil p ON p.id = u.perfil_id WHERE u.id = $1', [res.body.dados.id]);
    expect(rows[0].perfil).toBe('visualizador');
    expect((await entrar('nova@teste.local', 'Senha2026')).res.body.erro.codigo).toBe('CONTA_PENDENTE');
  });

  test('o admin aprova escolhendo o perfil; depois o login funciona com esse perfil', async () => {
    const id = (await request(app).post('/api/auth/cadastro').send({ nome: 'Nova', email: 'nova@teste.local', senha: 'Senha2026' })).body.dados.id;
    const agente = await comoAdmin();
    const res = await agente.post(`/api/usuarios/${id}/aprovar`).send({ perfil: 'operador' });
    expect(res.status).toBe(200);
    expect(res.body.dados).toMatchObject({ status: 'ativo', perfil: 'operador' });
    expect((await entrar('nova@teste.local', 'Senha2026')).res.body.dados.perfil).toBe('operador');
    expect((await agente.post(`/api/usuarios/${id}/aprovar`).send({ perfil: 'operador' })).status).toBe(409);
  });

  test('e-mail repetido → 409; senha fraca e campos ausentes → 400', async () => {
    expect((await request(app).post('/api/auth/cadastro').send({ nome: 'X', email: 'admin@teste.local', senha: 'Senha2026' })).status).toBe(409);
    const res = await request(app).post('/api/auth/cadastro').send({ email: 'x', senha: 'curta' });
    expect(res.body.erro.campos).toEqual({ nome: 'obrigatório', email: 'e-mail inválido', senha: 'mínimo de 8 caracteres' });
  });
});

describe('administração (só admin)', () => {
  test('lista com filtros, sem senha_hash; perfis disponíveis para todos os logados', async () => {
    await criarUsuario({ nome: 'Pendente', email: 'p@teste.local', status: 'pendente' });
    const agente = await comoAdmin();
    const res = await agente.get('/api/usuarios?status=pendente');
    expect(res.body.dados.map((u) => u.email)).toEqual(['p@teste.local']);
    semSenhaHash(res);
    semSenhaHash(await agente.get(`/api/usuarios/${admin.id}`));
    expect((await agente.get('/api/perfis')).body.dados.map((p) => p.nome)).toEqual(['admin', 'supervisor', 'operador', 'visualizador']);
  });

  test('?busca= procura no nome OU no e-mail (campo único da tela Usuários)', async () => {
    await criarUsuario({ nome: 'Maria Alves', email: 'maria@teste.local' });
    await criarUsuario({ nome: 'Rafael Lima', email: 'rafa.alves@teste.local' });
    await criarUsuario({ nome: 'Carlos Souza', email: 'carlos@teste.local' });
    const agente = await comoAdmin();
    const res = await agente.get('/api/usuarios?busca=ALVES');
    expect(res.body.dados.map((u) => u.nome)).toEqual(['Maria Alves', 'Rafael Lima']);
    expect(res.body.dados[0]).toHaveProperty('ultimo_acesso');
    expect((await agente.get('/api/usuarios?busca=100%')).body.dados).toEqual([]);
  });

  test('não-admin → 403 em toda a administração', async () => {
    await criarUsuario({ perfil: 'supervisor', email: 'sup@teste.local', senha_hash: hash });
    const { agente } = await entrar('sup@teste.local');
    expect((await agente.get('/api/usuarios')).status).toBe(403);
    expect((await agente.post('/api/usuarios').send({})).status).toBe(403);
    expect((await agente.get('/api/perfis')).status).toBe(200);
  });

  test('o admin cria usuário ativo com senha provisória, que já consegue entrar', async () => {
    const agente = await comoAdmin();
    const res = await agente.post('/api/usuarios').send({ nome: 'Op', email: 'op@teste.local', perfil: 'operador', senha_provisoria: 'Provisoria1' });
    expect(res.status).toBe(201);
    expect(res.body.dados).toMatchObject({ status: 'ativo', perfil: 'operador' });
    expect((await entrar('op@teste.local', 'Provisoria1')).res.status).toBe(200);
  });

  test('edição com auditoria; rebaixar o único admin → 409; com dois admins pode', async () => {
    const agente = await comoAdmin();
    expect((await agente.put(`/api/usuarios/${admin.id}`).send({ nome: 'Admin', email: 'admin@teste.local', perfil: 'supervisor' })).status).toBe(409);
    const outro = await criarUsuario({ perfil: 'admin', email: 'admin2@teste.local' });
    const res = await agente.put(`/api/usuarios/${outro.id}`).send({ nome: 'Segundo', email: 'admin2@teste.local', perfil: 'supervisor' });
    expect(res.body.dados).toMatchObject({ nome: 'Segundo', perfil: 'supervisor' });
    const { rows } = await query("SELECT detalhes FROM log_auditoria WHERE acao = 'editar'");
    expect(JSON.parse(rows[0].detalhes).depois).toMatchObject({ perfil: 'supervisor' });
  });

  test('inativar: não a própria conta; inativado perde a sessão na hora', async () => {
    const agente = await comoAdmin();
    expect((await agente.patch(`/api/usuarios/${admin.id}/status`).send({ status: 'inativo' })).status).toBe(409);

    await criarUsuario({ perfil: 'operador', email: 'op@teste.local', senha_hash: hash });
    const operador = await entrar('op@teste.local');
    expect((await operador.agente.get('/api/auth/sessao')).status).toBe(200);
    const res = await agente.patch(`/api/usuarios/${operador.res.body.dados.id}/status`).send({ status: 'inativo' });
    expect(res.body.dados.status).toBe('inativo');
    expect((await operador.agente.get('/api/auth/sessao')).status).toBe(401);
  });
});

describe('própria conta (RF53)', () => {
  test('ver e mudar o próprio nome', async () => {
    const agente = await comoAdmin();
    expect((await agente.get('/api/auth/sessao')).body.dados).toMatchObject({ email: 'admin@teste.local', perfil: 'admin' });
    expect((await agente.put('/api/auth/sessao/usuario').send({ nome: 'Novo Nome' })).body.dados.nome).toBe('Novo Nome');
  });

  test('trocar a senha exige a atual; encerra as outras sessões e mantém a atual', async () => {
    const outraSessao = await comoAdmin();
    const agente = await comoAdmin();
    expect((await agente.put('/api/auth/sessao/senha').send({ senha_atual: 'Errada123', nova_senha: 'NovaSenha9' })).body.erro.campos)
      .toEqual({ senha_atual: 'senha atual incorreta' });
    expect((await agente.put('/api/auth/sessao/senha').send({ senha_atual: SENHA, nova_senha: 'NovaSenha9' })).status).toBe(204);
    expect((await agente.get('/api/auth/sessao')).status).toBe(200);
    expect((await outraSessao.get('/api/auth/sessao')).status).toBe(401);
    expect((await entrar('admin@teste.local', 'NovaSenha9')).res.status).toBe(200);
  });
});

describe('recuperação de senha (RF54)', () => {
  function capturarLink() {
    return jest.spyOn(notificacao, 'enviarLinkDeRecuperacao').mockResolvedValue();
  }
  const tokenDe = (espiao) => new URL(espiao.mock.calls.at(-1)[1]).searchParams.get('token');
  const pedir = (email) => request(app).post('/api/auth/recuperar-senha').send({ email });
  const redefinir = (token, nova = 'Recuperada1') => request(app).post('/api/auth/redefinir-senha').send({ token, nova_senha: nova });
  async function tokensGuardados() {
    const { rows } = await query('SELECT token_hash FROM recuperacao_senha');
    return rows;
  }

  test('fluxo completo: pedido → link → nova senha → login; o token guardado é só o hash', async () => {
    const espiao = capturarLink();
    expect((await pedir('ADMIN@teste.local')).status).toBe(202);
    const token = tokenDe(espiao);
    expect(espiao.mock.calls[0][1]).toBe(`http://localhost:3000/recuperar-senha.html?token=${token}`);
    expect((await tokensGuardados())[0].token_hash).not.toBe(token);

    expect((await redefinir(token)).status).toBe(204);
    expect((await entrar('admin@teste.local', 'Recuperada1')).res.status).toBe(200);
    expect((await entrar('admin@teste.local', SENHA)).res.status).toBe(401);
  });

  test('e-mail inexistente ou usuário inativo: mesma resposta 202 e nada gerado', async () => {
    const espiao = capturarLink();
    await criarUsuario({ email: 'inativo@teste.local', status: 'inativo' });
    expect((await pedir('ninguem@teste.local')).status).toBe(202);
    expect((await pedir('inativo@teste.local')).status).toBe(202);
    expect(espiao).not.toHaveBeenCalled();
    expect(await tokensGuardados()).toEqual([]);
  });

  test('o token vale uma vez só; vencido ou inventado → 400 com a mesma mensagem', async () => {
    const espiao = capturarLink();
    await pedir('admin@teste.local');
    const token = tokenDe(espiao);
    expect((await redefinir(token)).status).toBe(204);
    const reuso = await redefinir(token);
    expect(reuso.status).toBe(400);
    expect(reuso.body.erro.mensagem).toBe('Link inválido ou expirado');

    await pedir('admin@teste.local');
    const outro = tokenDe(espiao);
    await query("UPDATE recuperacao_senha SET expira_em = now() - interval '1 minute'");
    expect((await redefinir(outro)).status).toBe(400);
    expect((await redefinir('inventado')).status).toBe(400);
  });

  test('um pedido novo invalida o anterior', async () => {
    const espiao = capturarLink();
    await pedir('admin@teste.local');
    const primeiro = tokenDe(espiao);
    await pedir('admin@teste.local');
    const segundo = tokenDe(espiao);
    expect((await redefinir(primeiro)).status).toBe(400);
    expect((await redefinir(segundo)).status).toBe(204);
  });

  test('redefinir encerra as sessões abertas do usuário', async () => {
    const espiao = capturarLink();
    const sessao = await comoAdmin();
    await pedir('admin@teste.local');
    await redefinir(tokenDe(espiao));
    expect((await sessao.get('/api/auth/sessao')).status).toBe(401);
  });

  test('limite: o 4º pedido na mesma hora responde 202, mas não gera token', async () => {
    const espiao = capturarLink();
    for (let i = 0; i < 4; i += 1) expect((await pedir('admin@teste.local')).status).toBe(202);
    expect(espiao).toHaveBeenCalledTimes(3);
  });

  test('senha nova fraca → 400', async () => {
    const espiao = capturarLink();
    await pedir('admin@teste.local');
    expect((await redefinir(tokenDe(espiao), 'fraca')).body.erro.campos).toEqual({ nova_senha: 'mínimo de 8 caracteres' });
  });
});
