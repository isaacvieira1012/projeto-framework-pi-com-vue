jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { criarUsuario, criarUnidade, criarProjeto } = require('../helpers/fabricas');

let admin;

beforeEach(async () => {
  await limparBanco();
  admin = await criarUsuario({ perfil: 'admin', nome: 'Admin' });
});
afterAll(encerrar);

const como = (perfil, req) => comoPerfil(req, perfil, admin.id);
const criar = (corpo, perfil = 'admin') => como(perfil, request(app).post('/api/unidades')).send(corpo);

async function auditoria() {
  const { rows } = await query('SELECT usuario_id, acao, entidade, entidade_id, detalhes FROM log_auditoria ORDER BY id');
  return rows.map((linha) => ({ ...linha, detalhes: JSON.parse(linha.detalhes) }));
}

describe('POST /api/unidades', () => {
  test('o admin cria (status inicial ativa) e a auditoria registra', async () => {
    const res = await criar({ nome: '  Unidade Centro ', endereco: 'Rua A, 10' });
    expect(res.status).toBe(201);
    expect(res.body.dados).toEqual({ id: expect.any(Number), nome: 'Unidade Centro', endereco: 'Rua A, 10', status: 'ativa' });
    expect(await auditoria()).toEqual([{
      usuario_id: admin.id, acao: 'criar', entidade: 'unidade', entidade_id: res.body.dados.id,
      detalhes: { depois: res.body.dados },
    }]);
  });

  test.each(['supervisor', 'operador', 'visualizador'])('%s → 403', async (perfil) => {
    expect((await criar({ nome: 'X' }, perfil)).status).toBe(403);
  });

  test('sem sessão → 401', async () => {
    expect((await request(app).post('/api/unidades').send({ nome: 'X' })).status).toBe(401);
  });

  test('nome obrigatório (até 120) e endereço até 255', async () => {
    const res = await criar({ endereco: 'x'.repeat(256) });
    expect(res.status).toBe(400);
    expect(res.body.erro.campos).toEqual({ nome: 'obrigatório', endereco: 'máximo de 255 caracteres' });
  });

  test('nome repetido, mesmo com outra caixa → 409 e nada gravado', async () => {
    await criarUnidade({ nome: 'Unidade Norte' });
    const res = await criar({ nome: 'UNIDADE NORTE' });
    expect(res.status).toBe(409);
    expect(res.body.erro.campos).toEqual({ nome: 'já cadastrado' });
    expect(await auditoria()).toEqual([]);
  });
});

describe('GET /api/unidades', () => {
  beforeEach(async () => {
    await criarUnidade({ nome: 'Unidade Sul', status: 'em_manutencao' });
    await criarUnidade({ nome: 'Unidade Centro' });
    await criarUnidade({ nome: 'Unidade Antiga', status: 'inativa' });
  });

  const listar = (params = '', perfil = 'visualizador') => como(perfil, request(app).get(`/api/unidades${params}`));
  const nomes = (res) => res.body.dados.map((u) => u.nome);

  test('todos os perfis listam; padrão esconde as inativas; ordem alfabética', async () => {
    for (const perfil of ['admin', 'supervisor', 'operador', 'visualizador']) {
      const res = await listar('', perfil);
      expect(res.status).toBe(200);
      expect(nomes(res)).toEqual(['Unidade Centro', 'Unidade Sul']);
    }
  });

  test('filtros por status (inclusive inativa) e por nome', async () => {
    expect(nomes(await listar('?status=inativa'))).toEqual(['Unidade Antiga']);
    expect(nomes(await listar('?status=em_manutencao'))).toEqual(['Unidade Sul']);
    expect(nomes(await listar('?nome=centro'))).toEqual(['Unidade Centro']);
  });

  test('filtro inválido → 400', async () => {
    const res = await listar('?status=fechada&por_pagina=0');
    expect(Object.keys(res.body.erro.campos).sort()).toEqual(['por_pagina', 'status']);
  });

  test('GET /:id devolve a unidade; inexistente → 404', async () => {
    const unidade = await criarUnidade({ nome: 'Unidade Leste' });
    expect((await listar(`/${unidade.id}`)).body.dados).toMatchObject({ nome: 'Unidade Leste', status: 'ativa' });
    expect((await listar('/99999')).status).toBe(404);
  });
});

describe('PUT /api/unidades/:id', () => {
  let unidade;
  beforeEach(async () => {
    unidade = await criarUnidade({ nome: 'Unidade Centro' });
  });
  const editar = (corpo, perfil = 'admin', id = unidade.id) => como(perfil, request(app).put(`/api/unidades/${id}`)).send(corpo);

  test('edita e grava na auditoria só o que mudou', async () => {
    const res = await editar({ nome: 'Unidade Central', endereco: 'Rua B, 20' });
    expect(res.status).toBe(200);
    expect(res.body.dados).toMatchObject({ nome: 'Unidade Central', endereco: 'Rua B, 20' });
    const [linha] = await auditoria();
    expect(linha).toMatchObject({ acao: 'editar', entidade_id: unidade.id });
    expect(linha.detalhes).toEqual({
      antes: { nome: 'Unidade Centro', endereco: 'Rua Fictícia, 100' },
      depois: { nome: 'Unidade Central', endereco: 'Rua B, 20' },
    });
  });

  test('endereço ausente é mantido; sem mudança não grava auditoria', async () => {
    const res = await editar({ nome: 'Unidade Centro' });
    expect(res.body.dados.endereco).toBe('Rua Fictícia, 100');
    expect(await auditoria()).toEqual([]);
  });

  test('null apaga o endereço', async () => {
    expect((await editar({ nome: 'Unidade Centro', endereco: null })).body.dados.endereco).toBeNull();
  });

  test('nome de outra unidade → 409; manter o próprio nome passa', async () => {
    await criarUnidade({ nome: 'Unidade Norte' });
    expect((await editar({ nome: 'unidade norte' })).status).toBe(409);
    expect((await editar({ nome: 'Unidade Centro', endereco: 'Outro' })).status).toBe(200);
  });

  test('supervisor → 403; inexistente → 404', async () => {
    expect((await editar({ nome: 'X' }, 'supervisor')).status).toBe(403);
    expect((await editar({ nome: 'X' }, 'admin', 99999)).status).toBe(404);
  });
});

describe('PATCH /api/unidades/:id/status', () => {
  let unidade;
  beforeEach(async () => {
    unidade = await criarUnidade({ nome: 'Unidade Centro' });
  });
  const mudar = (corpo, perfil = 'admin') => como(perfil, request(app).patch(`/api/unidades/${unidade.id}/status`)).send(corpo);

  test('inativar não apaga: a unidade com projeto continua existindo, só muda o status', async () => {
    await criarProjeto({ unidade_id: unidade.id });
    const res = await mudar({ status: 'inativa' });
    expect(res.status).toBe(200);
    expect(res.body.dados.status).toBe('inativa');
    const [linha] = await auditoria();
    expect(linha).toMatchObject({ acao: 'alterar_status', detalhes: { antes: { status: 'ativa' }, depois: { status: 'inativa' } } });
  });

  test('unidade inativa não recebe novos projetos (regra 2, contrato com os outros módulos)', async () => {
    await mudar({ status: 'inativa' });
    const gestor = await criarUsuario({ perfil: 'supervisor' });
    const res = await comoPerfil(request(app).post('/api/projetos'), 'supervisor', gestor.id).send({
      codigo: 'P-1', nome: 'Novo', unidade_id: unidade.id, responsavel_id: gestor.id, data_inicio: '2026-01-01',
    });
    expect(res.status).toBe(400);
    expect(res.body.erro.campos).toEqual({ unidade_id: 'unidade inativa' });
  });

  test('pedir o status atual responde 200 sem gravar auditoria', async () => {
    expect((await mudar({ status: 'ativa' })).status).toBe(200);
    expect(await auditoria()).toEqual([]);
  });

  test('status inválido → 400; supervisor → 403', async () => {
    expect((await mudar({ status: 'fechada' })).status).toBe(400);
    expect((await mudar({ status: 'inativa' }, 'supervisor')).status).toBe(403);
  });
});
