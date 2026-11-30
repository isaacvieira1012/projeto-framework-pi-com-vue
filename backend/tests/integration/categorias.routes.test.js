jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { criarCategoria, criarUsuario } = require('../helpers/fabricas');

let admin;

beforeEach(async () => {
  await limparBanco();
  admin = await criarUsuario({ perfil: 'admin' });
});
afterAll(encerrar);

const criar = (corpo, perfil = 'admin') => comoPerfil(request(app).post('/api/categorias'), perfil, admin.id).send(corpo);

test('GET lista em ordem alfabética, para todos os perfis', async () => {
  await criarCategoria('Saúde');
  await criarCategoria('Assistência');
  await criarCategoria('Educação');
  for (const perfil of ['admin', 'supervisor', 'operador', 'visualizador']) {
    const res = await comoPerfil(request(app).get('/api/categorias'), perfil);
    expect(res.status).toBe(200);
    expect(res.body.dados.map((c) => c.nome)).toEqual(['Assistência', 'Educação', 'Saúde']);
    expect(res.body.paginacao.total).toBe(3);
  }
});

test('GET sem sessão → 401', async () => {
  expect((await request(app).get('/api/categorias')).status).toBe(401);
});

test('POST: o admin cria (nome aparado)', async () => {
  const res = await criar({ nome: '  Cultura ' });
  expect(res.status).toBe(201);
  expect(res.body.dados).toEqual({ id: expect.any(Number), nome: 'Cultura' });
});

test.each(['supervisor', 'operador', 'visualizador'])('POST: %s → 403', async (perfil) => {
  expect((await criar({ nome: 'Esporte' }, perfil)).status).toBe(403);
});

test('POST: nome obrigatório e até 60 caracteres', async () => {
  expect((await criar({})).body.erro.campos).toEqual({ nome: 'obrigatório' });
  expect((await criar({ nome: 'x'.repeat(61) })).body.erro.campos).toEqual({ nome: 'máximo de 60 caracteres' });
});

test('POST: nome repetido, mesmo com outra caixa → 409', async () => {
  await criarCategoria('Educação');
  const res = await criar({ nome: 'EDUCAÇÃO' });
  expect(res.status).toBe(409);
  expect(res.body.erro.campos).toEqual({ nome: 'já cadastrado' });
});
