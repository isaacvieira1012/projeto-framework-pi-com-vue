jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { criarUsuario } = require('../helpers/fabricas');
const { registrarAuditoria } = require('../../src/utils/auditoria');
const { pool } = require('../../src/config/database');
const { mascararEmail } = require('../../src/services/auditoria');

let ana;
let bruno;

beforeEach(async () => {
  await limparBanco();
  ana = await criarUsuario({ perfil: 'supervisor', nome: 'Ana' });
  bruno = await criarUsuario({ perfil: 'admin', nome: 'Bruno' });
  await registrarAuditoria(pool, { usuarioId: ana.id, acao: 'corrigir', entidade: 'frequencia', entidadeId: 7, detalhes: { antes: { status: 'falta' }, depois: { status: 'presente' } } });
  await registrarAuditoria(pool, { usuarioId: bruno.id, acao: 'criar', entidade: 'unidade', entidadeId: 3, detalhes: { depois: { nome: 'Centro' } } });
  await registrarAuditoria(pool, { acao: 'login_falhou', entidade: 'usuario', detalhes: { email: 'alguem@exemplo.org' } });
  // Linha antiga, gravada fora do formato JSON: não pode quebrar a lista.
  await query("INSERT INTO log_auditoria (usuario_id, acao, entidade, entidade_id, detalhes) VALUES ($1, 'editar', 'projeto', 1, 'texto livre')", [ana.id]);
  // Linha antiga (60 dias atrás): fora do período padrão de 30 dias.
  await query("INSERT INTO log_auditoria (usuario_id, acao, entidade, entidade_id, data_hora) VALUES ($1, 'criar', 'projeto', 2, now() - interval '60 days')", [ana.id]);
});
afterAll(encerrar);

const listar = (params = '', perfil = 'admin') => comoPerfil(request(app).get(`/api/auditoria${params}`), perfil);

test('admin vê tudo dos últimos 30 dias, mais recentes primeiro, com o nome de quem fez', async () => {
  const res = await listar();
  expect(res.status).toBe(200);
  expect(res.body.dados.map((l) => l.acao)).toEqual(['editar', 'login_falhou', 'criar', 'corrigir']);
  expect(res.body.dados[3]).toMatchObject({
    usuario_id: ana.id, usuario_nome: 'Ana', entidade: 'frequencia', entidade_id: 7,
    detalhes: { antes: { status: 'falta' }, depois: { status: 'presente' } },
  });
});

test('detalhes que não são JSON voltam em detalhes_texto, sem quebrar', async () => {
  const linha = (await listar('?acao=editar')).body.dados[0];
  expect(linha).toMatchObject({ detalhes: null, detalhes_texto: 'texto livre' });
});

test('período explícito alcança registros antigos', async () => {
  const res = await listar('?data_inicio=2000-01-01');
  expect(res.body.paginacao.total).toBe(5);
});

test.each([
  [() => `?usuario_id=${ana.id}`, 2],
  [() => '?entidade=frequencia&entidade_id=7', 1],
  [() => '?acao=criar', 1],
])('filtro %#', async (params, total) => {
  expect((await listar(params())).body.paginacao.total).toBe(total);
});

test('e-mail de login_falhou: completo para o admin, mascarado para o supervisor', async () => {
  const doAdmin = (await listar('?acao=login_falhou')).body.dados[0];
  expect(doAdmin.detalhes.email).toBe('alguem@exemplo.org');
  const doSupervisor = (await listar('?acao=login_falhou', 'supervisor')).body.dados[0];
  expect(doSupervisor.detalhes.email).toBe('a***@exemplo.org');
  expect(mascararEmail('x@y.com')).toBe('x***@y.com');
});

test('operador e visualizador → 403; filtros fora da lista → 400; detalhe e 404', async () => {
  expect((await listar('', 'operador')).status).toBe(403);
  expect((await listar('', 'visualizador')).status).toBe(403);
  expect(Object.keys((await listar('?acao=apagar&entidade=senha')).body.erro.campos).sort()).toEqual(['acao', 'entidade']);
  const id = (await listar('?acao=criar')).body.dados[0].id;
  expect((await comoPerfil(request(app).get(`/api/auditoria/${id}`), 'supervisor')).body.dados.entidade).toBe('unidade');
  expect((await comoPerfil(request(app).get('/api/auditoria/99999'), 'admin')).status).toBe(404);
});

test('não existem rotas de escrita', async () => {
  expect((await comoPerfil(request(app).post('/api/auditoria'), 'admin').send({})).status).toBe(404);
  expect((await comoPerfil(request(app).delete('/api/auditoria/1'), 'admin')).status).toBe(404);
});
