jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { criarUsuario, criarUnidade } = require('../helpers/fabricas');
const { dataDeHoje } = require('../../src/utils/validacao');

const u = {};
let centro;
let norte;

beforeEach(async () => {
  await limparBanco();
  for (const perfil of ['admin', 'supervisor', 'operador', 'visualizador']) {
    u[perfil] = await criarUsuario({ perfil, nome: `Pessoa ${perfil}` });
  }
  centro = await criarUnidade({ nome: 'Centro' });
  norte = await criarUnidade({ nome: 'Norte' });
});
afterAll(encerrar);

const como = (perfil, req) => comoPerfil(req, perfil, u[perfil].id);
const corpo = (extra = {}) => ({ unidade_id: centro.id, data: '2026-03-10', tipo_refeicao: 'almoco', quantidade_servida: 120, ...extra });
const registrar = (dados, perfil = 'operador') => como(perfil, request(app).post('/api/refeicoes')).send(dados);

describe('POST /api/refeicoes (RF07)', () => {
  test('o operador registra em nome próprio; campos opcionais ficam null (não 0)', async () => {
    const res = await registrar(corpo({ responsavel_id: u.admin.id }));
    expect(res.status).toBe(201);
    expect(res.body.dados).toMatchObject({
      unidade_nome: 'Centro', responsavel_id: u.operador.id, tipo_refeicao: 'almoco', quantidade_servida: 120,
      beneficiarios_atendidos: null, desperdicio_kg: null,
    });
  });

  test('com beneficiários e desperdício (até 2 casas)', async () => {
    const res = await registrar(corpo({ beneficiarios_atendidos: 95, desperdicio_kg: 3.5 }));
    expect(res.body.dados).toMatchObject({ beneficiarios_atendidos: 95, desperdicio_kg: 3.5 });
  });

  test('regras 1–3: obrigatórios, tipo, quantidade > 0, data não futura, desperdício com até 2 casas', async () => {
    const amanha = (() => { const d = new Date(); d.setDate(d.getDate() + 1); return dataDeHoje(d); })();
    const res = await registrar({ tipo_refeicao: 'ceia', quantidade_servida: 0, data: amanha, beneficiarios_atendidos: -1, desperdicio_kg: 1.234 });
    expect(res.status).toBe(400);
    expect(Object.keys(res.body.erro.campos).sort()).toEqual(['beneficiarios_atendidos', 'data', 'desperdicio_kg', 'quantidade_servida', 'tipo_refeicao', 'unidade_id']);
  });

  test('regra 4: mesma unidade, data e tipo → 409; outro tipo ou outra unidade pode', async () => {
    await registrar(corpo());
    expect((await registrar(corpo())).status).toBe(409);
    expect((await registrar(corpo({ tipo_refeicao: 'jantar' }))).status).toBe(201);
    expect((await registrar(corpo({ unidade_id: norte.id }))).status).toBe(201);
  });

  test('unidade inativa → 400; visualizador → 403', async () => {
    await query("UPDATE unidade SET status = 'inativa' WHERE id = $1", [norte.id]);
    expect((await registrar(corpo({ unidade_id: norte.id }))).body.erro.campos).toEqual({ unidade_id: 'unidade inativa' });
    expect((await registrar(corpo(), 'visualizador')).status).toBe(403);
  });
});

describe('consultas e correção (RF08–RF10)', () => {
  test('todos leem; filtros por período e tipo', async () => {
    await registrar(corpo({ data: '2026-03-10', tipo_refeicao: 'almoco' }));
    await registrar(corpo({ data: '2026-04-02', tipo_refeicao: 'lanche' }));
    const listar = (params, perfil = 'visualizador') => como(perfil, request(app).get(`/api/refeicoes${params}`));
    expect((await listar('')).body.dados.map((r) => r.data)).toEqual(['2026-04-02', '2026-03-10']);
    expect((await listar('?tipo_refeicao=lanche')).body.dados).toHaveLength(1);
    expect((await listar('?data_inicio=2026-04-01')).body.dados).toHaveLength(1);
  });

  test('supervisor corrige com auditoria; opcional ausente é mantido; operador → 403', async () => {
    const id = (await registrar(corpo({ beneficiarios_atendidos: 90, desperdicio_kg: 2 }))).body.dados.id;
    const corrigir = (dados, perfil = 'supervisor') => como(perfil, request(app).put(`/api/refeicoes/${id}`)).send(dados);

    const res = await corrigir(corpo({ quantidade_servida: 130 }));
    expect(res.body.dados).toMatchObject({ quantidade_servida: 130, beneficiarios_atendidos: 90, desperdicio_kg: 2 });
    const detalhe = await como('visualizador', request(app).get(`/api/refeicoes/${id}`));
    expect(detalhe.body.dados.correcoes[0]).toMatchObject({ acao: 'corrigir', detalhes: { antes: { quantidade_servida: 120 }, depois: { quantidade_servida: 130 } } });
    expect((await corrigir(corpo(), 'operador')).status).toBe(403);
  });

  test('corrigir para uma combinação que já existe → 409', async () => {
    await registrar(corpo({ tipo_refeicao: 'jantar' }));
    const id = (await registrar(corpo())).body.dados.id;
    expect((await como('supervisor', request(app).put(`/api/refeicoes/${id}`)).send(corpo({ tipo_refeicao: 'jantar' }))).status).toBe(409);
  });
});

describe('GET /api/dashboard/refeicoes (RF11)', () => {
  beforeEach(async () => {
    await registrar(corpo({ data: '2026-03-10', tipo_refeicao: 'almoco', quantidade_servida: 100, beneficiarios_atendidos: 80, desperdicio_kg: 2.5 }));
    await registrar(corpo({ data: '2026-03-10', tipo_refeicao: 'lanche', quantidade_servida: 50 }));
    await registrar(corpo({ data: '2026-04-05', tipo_refeicao: 'almoco', quantidade_servida: 150, beneficiarios_atendidos: 120, desperdicio_kg: 1.25 }));
  });
  const pedir = (params) => como('visualizador', request(app).get(`/api/dashboard/refeicoes${params}`));
  const kpis = (res) => Object.fromEntries(res.body.kpis.map((k) => [k.chave, k.valor]));

  test('soma, média por dia com registro, e somas só do que foi informado', async () => {
    const res = await pedir('?data_inicio=2026-03-01&data_fim=2026-04-30');
    // 300 refeições em 2 dias com registro → 150 por dia; o lanche sem beneficiários/desperdício fica fora das somas.
    // Sem producao_kg em nenhum registro, não há base para o desperdício em %: null, nunca 0 (RNF16).
    expect(kpis(res)).toEqual({
      refeicoes_servidas: 300, media_por_dia: 150, beneficiarios_atendidos: 200, desperdicio_kg: 3.75, desperdicio_percentual: null,
    });
    const grafico = (chave) => res.body.graficos.find((g) => g.chave === chave).series;
    expect(grafico('por_mes')).toEqual([{ rotulo: '2026-03', valor: 150 }, { rotulo: '2026-04', valor: 150 }]);
    expect(grafico('por_tipo')).toEqual([{ rotulo: 'almoco', valor: 250 }, { rotulo: 'lanche', valor: 50 }]);
    expect(res.body.tabela.linhas[0]).toEqual({
      data: '2026-04-05', unidade: 'Centro', tipo_refeicao: 'almoco', quantidade_servida: 150, beneficiarios_atendidos: 120, desperdicio_kg: 1.25,
      responsavel: 'Pessoa operador',
    });
  });

  test('campos nunca informados no período → null, não 0 (RNF16)', async () => {
    await query('UPDATE refeicao SET beneficiarios_atendidos = NULL, desperdicio_kg = NULL');
    const res = await pedir('?data_inicio=2026-03-01&data_fim=2026-04-30');
    expect(kpis(res)).toEqual({
      refeicoes_servidas: 300, media_por_dia: 150, beneficiarios_atendidos: null, desperdicio_kg: null, desperdicio_percentual: null,
    });
  });

  test('período vazio: média null, sem_dados', async () => {
    const res = await pedir('?data_inicio=2025-01-01&data_fim=2025-01-31');
    expect(res.body.sem_dados).toBe(true);
    expect(kpis(res)).toEqual({
      refeicoes_servidas: 0, media_por_dia: null, beneficiarios_atendidos: null, desperdicio_kg: null, desperdicio_percentual: null,
    });
  });

  test('desperdício em %: só registros com desperdício E produção informados', async () => {
    // Março almoço: 2,5 kg de 50 kg. Abril almoço: 1,25 kg sem produção (fica fora). Jantar: produção sem desperdício (fora).
    await query("UPDATE refeicao SET producao_kg = 50 WHERE data = '2026-03-10' AND tipo_refeicao = 'almoco'");
    await registrar(corpo({ data: '2026-03-11', tipo_refeicao: 'jantar', quantidade_servida: 10, producao_kg: 30 }));
    const res = await pedir('?data_inicio=2026-03-01&data_fim=2026-04-30');
    expect(kpis(res).desperdicio_percentual).toBe(5); // 2,5 ÷ 50
    expect(kpis(res).desperdicio_kg).toBe(3.75); // o KPI em kg continua somando tudo o que foi informado
  });

  test('evolução: os 6 meses que terminam no fim do período, mês sem registro = 0', async () => {
    const res = await pedir('?data_inicio=2026-04-01&data_fim=2026-04-30');
    expect(res.body.graficos.find((g) => g.chave === 'evolucao')).toEqual({
      chave: 'evolucao',
      titulo: 'Evolução de refeições servidas (6 meses)',
      tipo: 'linha',
      series: [
        { rotulo: '2025-11', valor: 0 }, { rotulo: '2025-12', valor: 0 }, { rotulo: '2026-01', valor: 0 },
        { rotulo: '2026-02', valor: 0 }, { rotulo: '2026-03', valor: 150 }, { rotulo: '2026-04', valor: 150 },
      ],
    });
    const naUnidade = await pedir(`?data_inicio=2026-04-01&data_fim=2026-04-30&unidade_id=${norte.id}`);
    expect(naUnidade.body.graficos.find((g) => g.chave === 'evolucao').series.every((p) => p.valor === 0)).toBe(true);
  });
});

describe('producao_kg (migration 018)', () => {
  test('opcional; com desperdício maior que a produção → 400', async () => {
    expect((await registrar(corpo())).body.dados.producao_kg).toBeNull();
    const res = await registrar(corpo({ tipo_refeicao: 'jantar', producao_kg: 2, desperdicio_kg: 3 }));
    expect(res.status).toBe(400);
    expect(res.body.erro.campos).toEqual({ desperdicio_kg: 'não pode ser maior que producao_kg' });
    expect((await registrar(corpo({ tipo_refeicao: 'lanche', producao_kg: 0 }))).body.erro.campos).toHaveProperty('producao_kg');
  });

  test('na correção, a produção mantida também limita o desperdício novo', async () => {
    const id = (await registrar(corpo({ producao_kg: 40, desperdicio_kg: 1 }))).body.dados.id;
    const corrigir = (dados) => como('supervisor', request(app).put(`/api/refeicoes/${id}`)).send(dados);
    expect((await corrigir(corpo({ desperdicio_kg: 41 }))).status).toBe(400);
    const res = await corrigir(corpo({ desperdicio_kg: 4 }));
    expect(res.body.dados).toMatchObject({ producao_kg: 40, desperdicio_kg: 4 });
  });
});
