jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { criarUsuario, criarUnidade, criarVisita } = require('../helpers/fabricas');
const { dataDeHoje } = require('../../src/utils/validacao');

const AMANHA = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return dataDeHoje(d); })();
const u = {};
let centro;
let norte;

beforeEach(async () => {
  await limparBanco();
  for (const perfil of ['admin', 'supervisor', 'operador', 'visualizador']) {
    u[perfil] = await criarUsuario({ perfil, nome: `Pessoa ${perfil}` });
  }
  u.outroOperador = await criarUsuario({ perfil: 'operador', nome: 'Outro operador' });
  centro = await criarUnidade({ nome: 'Centro' });
  norte = await criarUnidade({ nome: 'Norte' });
});
afterAll(encerrar);

const como = (perfil, req, id = (u[perfil] || u.operador).id) => comoPerfil(req, perfil, id);
const corpo = (extra = {}) => ({
  unidade_id: centro.id, data: '2026-03-10', tipo: 'domiciliar', visitado: 'Família Silva', finalidade: 'Acompanhamento', ...extra,
});
const registrar = (dados, perfil = 'operador') => como(perfil, request(app).post('/api/visitas')).send(dados);

describe('POST /api/visitas (RF01)', () => {
  test('o operador agenda em nome próprio; padrão agendada', async () => {
    const res = await registrar(corpo({ responsavel_id: u.admin.id }));
    expect(res.status).toBe(201);
    expect(res.body.dados).toMatchObject({
      unidade_nome: 'Centro', responsavel_id: u.operador.id, tipo: 'domiciliar', status: 'agendada', visitado: 'Família Silva', resultado: null,
    });
  });

  test('registrar já realizada, com resultado (RF02)', async () => {
    const res = await registrar(corpo({ status: 'realizada', resultado: 'Família orientada' }));
    expect(res.body.dados).toMatchObject({ status: 'realizada', resultado: 'Família orientada' });
  });

  test('regras 1–4: obrigatórios, listas, data futura realizada, resultado fora de realizada', async () => {
    expect(Object.keys((await registrar({ tipo: 'social', status: 'feita' })).body.erro.campos).sort())
      .toEqual(['data', 'finalidade', 'status', 'tipo', 'unidade_id', 'visitado']);
    expect((await registrar(corpo({ data: AMANHA, status: 'realizada' }))).body.erro.campos).toEqual({ data: 'visita com data futura não pode estar realizada' });
    expect((await registrar(corpo({ status: 'agendada', resultado: 'x' }))).body.erro.campos).toEqual({ resultado: 'só é aceito em visita realizada' });
    expect((await registrar(corpo({ data: AMANHA, status: 'cancelada' }))).status).toBe(201);
  });

  test('unidade inativa → 400; visualizador → 403', async () => {
    await query("UPDATE unidade SET status = 'inativa' WHERE id = $1", [norte.id]);
    expect((await registrar(corpo({ unidade_id: norte.id }))).body.erro.campos).toEqual({ unidade_id: 'unidade inativa' });
    expect((await registrar(corpo(), 'visualizador')).status).toBe(403);
  });
});

describe('GET /api/visitas (RF03, RF04)', () => {
  beforeEach(async () => {
    await criarVisita({ unidade_id: centro.id, responsavel_id: u.operador.id, data: '2026-03-10', tipo: 'domiciliar', status: 'realizada', visitado: 'Família Silva' });
    await criarVisita({ unidade_id: norte.id, responsavel_id: u.supervisor.id, data: '2026-04-05', tipo: 'tecnica', status: 'agendada', visitado: 'Escola Sol' });
  });
  const listar = (params = '', perfil = 'operador') => como(perfil, request(app).get(`/api/visitas${params}`));
  const nomes = (res) => res.body.dados.map((v) => v.visitado);

  test.each([
    ['', ['Escola Sol', 'Família Silva']],
    ['?tipo=tecnica', ['Escola Sol']],
    ['?status=realizada', ['Família Silva']],
    ['?visitado=silva', ['Família Silva']],
    ['?data_inicio=2026-04-01', ['Escola Sol']],
    [() => `?responsavel_id=${u.supervisor.id}&unidade_id=${norte.id}`, ['Escola Sol']],
  ])('filtro %p', async (params, esperado) => {
    expect(nomes(await listar(typeof params === 'function' ? params() : params))).toEqual(esperado);
  });

  test('visualizador não acessa (o visitado pode ser uma família)', async () => {
    expect((await listar('', 'visualizador')).status).toBe(403);
  });
});

describe('PUT /api/visitas/:id (RF05)', () => {
  test('supervisor corrige com auditoria; operador → 403; status não muda pelo PUT', async () => {
    const visita = await criarVisita({ unidade_id: centro.id, responsavel_id: u.operador.id });
    const res = await como('supervisor', request(app).put(`/api/visitas/${visita.id}`)).send(corpo({ finalidade: 'Entrega de cesta', status: 'cancelada' }));
    expect(res.status).toBe(200);
    expect(res.body.dados).toMatchObject({ finalidade: 'Entrega de cesta', status: 'agendada' });
    const detalhe = await como('operador', request(app).get(`/api/visitas/${visita.id}`));
    expect(detalhe.body.dados.correcoes).toEqual([expect.objectContaining({ acao: 'corrigir', usuario_id: u.supervisor.id })]);
    expect((await como('operador', request(app).put(`/api/visitas/${visita.id}`)).send(corpo())).status).toBe(403);
  });
});

describe('PATCH /api/visitas/:id/status (RF02)', () => {
  let minha;
  let deOutro;
  beforeEach(async () => {
    minha = await criarVisita({ unidade_id: centro.id, responsavel_id: u.operador.id, data: '2026-03-10' });
    deOutro = await criarVisita({ unidade_id: centro.id, responsavel_id: u.outroOperador.id, data: '2026-03-10' });
  });
  const mudar = (visita, dados, perfil = 'operador') => como(perfil, request(app).patch(`/api/visitas/${visita.id}/status`)).send(dados);

  test('o operador conclui a PRÓPRIA visita com resultado; a de outra pessoa → 403', async () => {
    const res = await mudar(minha, { status: 'realizada', resultado: 'Tudo certo', observacoes: 'Voltar em 30 dias' });
    expect(res.status).toBe(200);
    expect(res.body.dados).toMatchObject({ status: 'realizada', resultado: 'Tudo certo', observacoes: 'Voltar em 30 dias' });
    expect((await mudar(deOutro, { status: 'realizada' })).status).toBe(403);
    expect((await mudar(deOutro, { status: 'cancelada' }, 'supervisor')).status).toBe(200);
  });

  test('transições: realizada e cancelada são finais; reabrir só admin, com motivo', async () => {
    await mudar(minha, { status: 'realizada', resultado: 'Ok' });
    expect((await mudar(minha, { status: 'cancelada' })).status).toBe(400);
    expect((await mudar(minha, { status: 'agendada', motivo: 'x' }, 'supervisor')).status).toBe(403);
    expect((await mudar(minha, { status: 'agendada' }, 'admin')).body.erro.campos).toEqual({ motivo: 'obrigatório para reabrir a visita' });
    const reaberta = await mudar(minha, { status: 'agendada', motivo: 'Registrada por engano' }, 'admin');
    expect(reaberta.body.dados).toMatchObject({ status: 'agendada', resultado: null });
  });

  test('visita futura não pode ser concluída', async () => {
    const futura = await criarVisita({ unidade_id: centro.id, responsavel_id: u.operador.id, data: AMANHA });
    expect((await mudar(futura, { status: 'realizada' })).status).toBe(400);
    expect((await mudar(futura, { status: 'cancelada' })).status).toBe(200);
  });
});

describe('GET /api/dashboard/visitas (RF06)', () => {
  beforeEach(async () => {
    const v = (extra) => criarVisita({ unidade_id: centro.id, responsavel_id: u.operador.id, ...extra });
    await v({ data: '2026-03-02', tipo: 'domiciliar', status: 'realizada', visitado: 'Família A' });
    await v({ data: '2026-03-15', tipo: 'domiciliar', status: 'realizada', visitado: 'Família B' });
    await v({ data: '2026-04-01', tipo: 'institucional', status: 'agendada', visitado: 'Escola C' });
    await v({ data: '2026-04-20', tipo: 'tecnica', status: 'cancelada', visitado: 'UBS D' });
  });
  const pedir = (params, perfil = 'visualizador') => como(perfil, request(app).get(`/api/dashboard/visitas${params}`));
  const PERIODO = '?data_inicio=2026-03-01&data_fim=2026-04-30';

  test('total = realizadas + agendadas + canceladas; por mês; por tipo em fração', async () => {
    const res = await pedir(PERIODO);
    expect(Object.fromEntries(res.body.kpis.map((k) => [k.chave, k.valor]))).toEqual({ total_visitas: 4, realizadas: 2, agendadas: 1, canceladas: 1 });
    const grafico = (chave) => res.body.graficos.find((g) => g.chave === chave).series;
    expect(grafico('por_mes')).toEqual([{ rotulo: '2026-03', valor: 2 }, { rotulo: '2026-04', valor: 2 }]);
    expect(grafico('por_tipo')).toEqual([{ rotulo: 'domiciliar', valor: 0.5 }, { rotulo: 'institucional', valor: 0.25 }, { rotulo: 'tecnica', valor: 0.25 }]);
  });

  test('tabela com data única (D10); o visualizador não vê o visitado', async () => {
    const doVisualizador = await pedir(PERIODO);
    expect(doVisualizador.body.tabela.colunas).toEqual(['responsavel', 'data', 'status']);
    expect(JSON.stringify(doVisualizador.body)).not.toMatch(/Família|Escola|UBS/);
    const doOperador = await pedir(PERIODO, 'operador');
    expect(doOperador.body.tabela.linhas[0]).toEqual({ visitado: 'UBS D', responsavel: 'Pessoa operador', data: '2026-04-20', status: 'cancelada' });
  });

  test('período vazio → sem_dados', async () => {
    const res = await pedir('?data_inicio=2025-01-01&data_fim=2025-01-31');
    expect(res.body.sem_dados).toBe(true);
    expect(res.body.graficos.every((g) => g.series.length === 0)).toBe(true);
  });
});
