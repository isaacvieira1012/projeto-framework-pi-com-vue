jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { criarUsuario, criarUnidade, criarProjeto, criarBeneficiario, criarAtendimento } = require('../helpers/fabricas');

let centro;
let reforco;

// Fixtures (período de março e abril de 2026):
//   03-05 Maria  social      Reforço  concluido     (Centro)
//   03-20 Maria  psicologico Reforço  em_andamento  (Centro)
//   03-25 João   social      avulso   cancelado     (Centro)  ← fora dos totais
//   04-02 João   saude       avulso   pendente      (Norte)
//   05-10 Rita   social      Reforço  concluido     (Centro)  ← fora do período
beforeEach(async () => {
  await limparBanco();
  const operador = await criarUsuario({ perfil: 'operador', nome: 'Op' });
  centro = await criarUnidade({ nome: 'Centro' });
  const norte = await criarUnidade({ nome: 'Norte' });
  reforco = await criarProjeto({ nome: 'Reforço', unidade_id: centro.id });
  const [maria, joao, rita] = [await criarBeneficiario({ nome: 'Maria' }), await criarBeneficiario({ nome: 'João' }), await criarBeneficiario({ nome: 'Rita' })];
  const a = (beneficiario, extra) => criarAtendimento({ beneficiario_id: beneficiario.id, unidade_id: centro.id, responsavel_id: operador.id, ...extra });
  await a(maria, { data: '2026-03-05', tipo: 'social', projeto_id: reforco.id, situacao: 'concluido' });
  await a(maria, { data: '2026-03-20', tipo: 'psicologico', projeto_id: reforco.id, situacao: 'em_andamento' });
  await a(joao, { data: '2026-03-25', tipo: 'social', situacao: 'cancelado' });
  await a(joao, { data: '2026-04-02', tipo: 'saude', situacao: 'pendente', unidade_id: norte.id });
  await a(rita, { data: '2026-05-10', tipo: 'social', projeto_id: reforco.id, situacao: 'concluido' });
});
afterAll(encerrar);

const pedir = (params, perfil = 'visualizador') => comoPerfil(request(app).get(`/api/dashboard/atendimentos${params}`), perfil);
const kpis = (res) => Object.fromEntries(res.body.kpis.map((k) => [k.chave, k.valor]));
const grafico = (res, chave) => res.body.graficos.find((g) => g.chave === chave).series;

test('valores exatos para as fixtures', async () => {
  const res = await pedir('?data_inicio=2026-03-01&data_fim=2026-04-30', 'operador');
  expect(res.status).toBe(200);
  expect(res.body.periodo).toEqual({ data_inicio: '2026-03-01', data_fim: '2026-04-30', unidade_id: null });
  expect(res.body.sem_dados).toBe(false);
  expect(kpis(res)).toEqual({ total_atendimentos: 3, beneficiarios_atendidos: 2, concluidos: 1, pendentes: 2, registrados: 4, em_andamento: 1, so_pendentes: 1, cancelados: 1 });
  expect(grafico(res, 'por_mes')).toEqual([{ rotulo: '2026-03', valor: 2 }, { rotulo: '2026-04', valor: 1 }]);
  expect(grafico(res, 'por_tipo')).toEqual([{ rotulo: 'psicologico', valor: 1 }, { rotulo: 'saude', valor: 1 }, { rotulo: 'social', valor: 1 }]);
  expect(grafico(res, 'por_projeto')).toEqual([{ rotulo: 'Reforço', valor: 2 }, { rotulo: 'Serviço avulso', valor: 1 }]);
  // A tabela lista os registros do período, inclusive o cancelado, mais recentes primeiro.
  expect(res.body.tabela.colunas).toEqual(['data', 'beneficiario', 'tipo', 'projeto', 'situacao', 'responsavel']);
  expect(res.body.tabela.linhas.map((l) => `${l.data} ${l.beneficiario} ${l.situacao}`))
    .toEqual(['2026-04-02 João pendente', '2026-03-25 João cancelado', '2026-03-20 Maria em_andamento', '2026-03-05 Maria concluido']);
  for (const kpi of res.body.kpis) expect(kpi).toMatchObject({ rotulo: expect.any(String), unidade_medida: expect.any(String) });
});

test('filtros de unidade e de projeto', async () => {
  const daUnidade = await pedir(`?data_inicio=2026-03-01&data_fim=2026-04-30&unidade_id=${centro.id}`);
  expect(kpis(daUnidade).total_atendimentos).toBe(2);
  const doProjeto = await pedir(`?data_inicio=2026-01-01&data_fim=2026-12-31&projeto_id=${reforco.id}`);
  expect(kpis(doProjeto)).toMatchObject({ total_atendimentos: 3, beneficiarios_atendidos: 2 });
});

test('período vazio: sem_dados, contagens 0, séries e linhas vazias', async () => {
  const res = await pedir('?data_inicio=2025-01-01&data_fim=2025-01-31');
  expect(res.body.sem_dados).toBe(true);
  expect(kpis(res)).toEqual({ total_atendimentos: 0, beneficiarios_atendidos: 0, concluidos: 0, pendentes: 0, registrados: 0, em_andamento: 0, so_pendentes: 0, cancelados: 0 });
  expect(res.body.graficos.every((g) => g.series.length === 0)).toBe(true);
  expect(res.body.tabela.linhas).toEqual([]);
});

test('sem período: mês corrente', async () => {
  const res = await pedir('');
  expect(res.body.periodo.data_inicio).toMatch(/^\d{4}-\d{2}-01$/);
});

test('visualizador não recebe a coluna beneficiário; o operador recebe', async () => {
  const doVisualizador = await pedir('?data_inicio=2026-03-01&data_fim=2026-04-30', 'visualizador');
  expect(doVisualizador.body.tabela.colunas).not.toContain('beneficiario');
  expect(JSON.stringify(doVisualizador.body.tabela)).not.toMatch(/Maria|João/);
  const doOperador = await pedir('?data_inicio=2026-03-01&data_fim=2026-04-30', 'operador');
  expect(doOperador.body.tabela.colunas).toContain('beneficiario');
});

test('filtros inválidos → 400 juntos; sem sessão → 401', async () => {
  const res = await pedir('?data_inicio=2026-05-01&data_fim=2026-04-01&projeto_id=x');
  expect(Object.keys(res.body.erro.campos).sort()).toEqual(['data_fim', 'projeto_id']);
  expect((await request(app).get('/api/dashboard/atendimentos')).status).toBe(401);
});
