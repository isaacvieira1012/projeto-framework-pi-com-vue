jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { criarProjeto, criarAtividade } = require('../helpers/fabricas');

let projeto;

beforeEach(async () => {
  await limparBanco();
  projeto = await criarProjeto({ nome: 'Reforço escolar', codigo: 'RE-01', data_inicio: '2026-03-01', data_fim: '2026-06-30', status: 'em_andamento' });
});
afterAll(encerrar);

const criar = (corpo, perfil = 'operador', projetoId = projeto.id) =>
  comoPerfil(request(app).post(`/api/projetos/${projetoId}/atividades`), perfil).send(corpo);

describe('POST /api/projetos/:id/atividades', () => {
  test('o operador cria uma atividade com turno', async () => {
    const res = await criar({ nome: '  Aula 1 ', data: '2026-03-10', turno: 'tarde' });
    expect(res.status).toBe(201);
    expect(res.body.dados).toMatchObject({
      projeto_id: projeto.id, projeto_nome: 'Reforço escolar', projeto_codigo: 'RE-01', projeto_status: 'em_andamento',
      nome: 'Aula 1', data: '2026-03-10', turno: 'tarde', concluida: false,
    });
  });

  test('turno é opcional', async () => {
    const res = await criar({ nome: 'Aula 2', data: '2026-03-11' });
    expect(res.status).toBe(201);
    expect(res.body.dados.turno).toBeNull();
  });

  test('admin e supervisor também criam; visualizador → 403; sem sessão → 401', async () => {
    expect((await criar({ nome: 'A', data: '2026-03-10' }, 'admin')).status).toBe(201);
    expect((await criar({ nome: 'B', data: '2026-03-10' }, 'supervisor')).status).toBe(201);
    expect((await criar({ nome: 'C', data: '2026-03-10' }, 'visualizador')).status).toBe(403);
    expect((await request(app).post(`/api/projetos/${projeto.id}/atividades`).send({})).status).toBe(401);
  });

  test('nome e data obrigatórios; turno fora da lista → 400 com tudo junto', async () => {
    const res = await criar({ turno: 'madrugada' });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.erro.campos).sort()).toEqual(['data', 'nome', 'turno']);
  });

  test.each([
    ['2026-02-28', 'antes do início'],
    ['2026-07-01', 'depois do fim'],
  ])('data %s (%s) → 400', async (data) => {
    const res = await criar({ nome: 'Fora', data });
    expect(res.status).toBe(400);
    expect(res.body.erro.campos.data).toBe('fora do período do projeto (2026-03-01 a 2026-06-30)');
  });

  test('limites do período são aceitos (primeiro e último dia)', async () => {
    expect((await criar({ nome: 'Primeiro', data: '2026-03-01' })).status).toBe(201);
    expect((await criar({ nome: 'Último', data: '2026-06-30' })).status).toBe(201);
  });

  test('projeto sem data_fim aceita qualquer data a partir do início', async () => {
    const aberto = await criarProjeto({ data_inicio: '2026-03-01', data_fim: null });
    expect((await criar({ nome: 'Longe', data: '2030-01-01' }, 'operador', aberto.id)).status).toBe(201);
  });

  test.each(['concluido', 'cancelado'])('projeto %s → 409', async (status) => {
    const fechado = await criarProjeto({ status });
    const res = await criar({ nome: 'Tarde demais', data: '2026-03-10' }, 'operador', fechado.id);
    expect(res.status).toBe(409);
  });

  test('projeto inexistente → 404', async () => {
    expect((await criar({ nome: 'X', data: '2026-03-10' }, 'operador', 99999)).status).toBe(404);
  });

  test('projeto_id no corpo é ignorado: a atividade fica no projeto da URL', async () => {
    const outro = await criarProjeto();
    const res = await criar({ nome: 'X', data: '2026-03-10', projeto_id: outro.id });
    expect(res.body.dados.projeto_id).toBe(projeto.id);
  });
});

describe('GET /api/projetos/:id/atividades', () => {
  beforeEach(async () => {
    await criarAtividade({ projeto_id: projeto.id, nome: 'Aula 3', data: '2026-04-10', turno: 'noite', concluida: true });
    await criarAtividade({ projeto_id: projeto.id, nome: 'Aula 1', data: '2026-03-10', turno: 'manha' });
    await criarAtividade({ projeto_id: projeto.id, nome: 'Aula 2', data: '2026-03-20' });
    await criarAtividade({ nome: 'De outro projeto', data: '2026-03-15' });
  });

  const listar = (params = '', perfil = 'visualizador') =>
    comoPerfil(request(app).get(`/api/projetos/${projeto.id}/atividades${params}`), perfil);
  const nomes = (res) => res.body.dados.map((atividade) => atividade.nome);

  test('só as atividades do projeto, em ordem de data, paginadas', async () => {
    const res = await listar();
    expect(res.status).toBe(200);
    expect(nomes(res)).toEqual(['Aula 1', 'Aula 2', 'Aula 3']);
    expect(res.body.paginacao.total).toBe(3);
  });

  test.each([
    ['?data_inicio=2026-03-15&data_fim=2026-03-31', ['Aula 2']],
    ['?concluida=true', ['Aula 3']],
    ['?concluida=false', ['Aula 1', 'Aula 2']],
    ['?turno=manha', ['Aula 1']],
  ])('filtro %s', async (params, esperado) => {
    expect(nomes(await listar(params))).toEqual(esperado);
  });

  test('filtros inválidos → 400 juntos; projeto inexistente → 404', async () => {
    const res = await listar('?concluida=talvez&turno=x&por_pagina=0');
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.erro.campos).sort()).toEqual(['concluida', 'por_pagina', 'turno']);
    expect((await comoPerfil(request(app).get('/api/projetos/99999/atividades'), 'operador')).status).toBe(404);
  });
});

describe('/api/atividades/:id', () => {
  let atividade;

  beforeEach(async () => {
    atividade = await criarAtividade({ projeto_id: projeto.id, nome: 'Aula 1', data: '2026-03-10', turno: 'manha' });
  });

  test.each(['admin', 'supervisor', 'operador', 'visualizador'])('GET: %s lê (contrato com frequência e voluntários)', async (perfil) => {
    const res = await comoPerfil(request(app).get(`/api/atividades/${atividade.id}`), perfil);
    expect(res.status).toBe(200);
    expect(res.body.dados).toEqual({
      id: atividade.id, projeto_id: projeto.id, projeto_nome: 'Reforço escolar', projeto_codigo: 'RE-01',
      projeto_status: 'em_andamento', unidade_id: projeto.unidade_id, nome: 'Aula 1', data: '2026-03-10',
      turno: 'manha', concluida: false,
    });
  });

  test('GET inexistente → 404; id inválido → 400', async () => {
    expect((await comoPerfil(request(app).get('/api/atividades/99999'), 'operador')).status).toBe(404);
    expect((await comoPerfil(request(app).get('/api/atividades/x'), 'operador')).status).toBe(400);
  });

  test('PUT edita nome e data; turno ausente é mantido; projeto_id não muda', async () => {
    const outro = await criarProjeto();
    const res = await comoPerfil(request(app).put(`/api/atividades/${atividade.id}`), 'operador')
      .send({ nome: 'Aula 1 (remarcada)', data: '2026-03-12', projeto_id: outro.id });
    expect(res.status).toBe(200);
    expect(res.body.dados).toMatchObject({ nome: 'Aula 1 (remarcada)', data: '2026-03-12', turno: 'manha', projeto_id: projeto.id });
  });

  test('PUT com turno null apaga o turno', async () => {
    const res = await comoPerfil(request(app).put(`/api/atividades/${atividade.id}`), 'operador')
      .send({ nome: 'Aula 1', data: '2026-03-10', turno: null });
    expect(res.body.dados.turno).toBeNull();
  });

  test('PUT com data fora do período → 400 e nada muda', async () => {
    const res = await comoPerfil(request(app).put(`/api/atividades/${atividade.id}`), 'operador')
      .send({ nome: 'Aula 1', data: '2027-01-01' });
    expect(res.status).toBe(400);
    const { rows } = await query('SELECT data FROM atividade WHERE id = $1', [atividade.id]);
    expect(rows[0].data).toBe('2026-03-10');
  });

  test('PATCH /status conclui e reabre', async () => {
    const patch = (corpo) => comoPerfil(request(app).patch(`/api/atividades/${atividade.id}/status`), 'operador').send(corpo);
    expect((await patch({ concluida: true })).body.dados.concluida).toBe(true);
    expect((await patch({ concluida: false })).body.dados.concluida).toBe(false);
    expect((await patch({})).body.erro.campos).toEqual({ concluida: 'obrigatório' });
  });

  test('visualizador não edita nem conclui', async () => {
    expect((await comoPerfil(request(app).put(`/api/atividades/${atividade.id}`), 'visualizador').send({ nome: 'x', data: '2026-03-10' })).status).toBe(403);
    expect((await comoPerfil(request(app).patch(`/api/atividades/${atividade.id}/status`), 'visualizador').send({ concluida: true })).status).toBe(403);
  });
});

describe('migration 008', () => {
  test('o banco recusa turno fora da lista e data nula', async () => {
    const atividade = await criarAtividade({ projeto_id: projeto.id });
    await expect(query("UPDATE atividade SET turno = 'madrugada' WHERE id = $1", [atividade.id])).rejects.toMatchObject({ code: '23514' });
    await expect(query('UPDATE atividade SET data = NULL WHERE id = $1', [atividade.id])).rejects.toMatchObject({ code: '23502' });
  });
});
