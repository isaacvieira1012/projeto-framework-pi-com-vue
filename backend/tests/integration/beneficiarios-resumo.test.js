// GET /api/beneficiarios/dashboard — resumo no formato da tela de Beneficiários (frontend/src/views/painel/BeneficiariosPage.vue).
jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { completarCpf } = require('../../src/utils/cpf');
const { dataDeHoje } = require('../../src/utils/validacao');
const {
  criarUsuario, criarUnidade, criarProjeto, criarBeneficiario,
} = require('../helpers/fabricas');

const u = {};
beforeEach(async () => {
  await limparBanco();
  for (const perfil of ['admin', 'supervisor', 'operador', 'visualizador']) {
    u[perfil] = await criarUsuario({ perfil });
  }
});
afterAll(encerrar);

const como = (perfil, url) => comoPerfil(request(app).get(url), perfil, u[perfil].id);

function anosAtras(anos) {
  const [a, m, d] = dataDeHoje().split('-');
  return `${Number(a) - anos}-${m}-${d === '29' && m === '02' ? '28' : d}`;
}

test('banco vazio: zeros e listas vazias, nunca valores inventados', async () => {
  const res = await como('operador', '/api/beneficiarios/dashboard');
  expect(res.status).toBe(200);
  expect(res.body.dados).toMatchObject({
    sem_dados: true,
    kpis: { total: 0, ativos: 0, inativos: 0 },
    projetos: [],
    perfil: { criancas: 0, jovens: 0, adultos: 0 },
    lista: [],
  });
});

test('KPIs, projetos com percentual, perfil etário e lista com CPF mascarado', async () => {
  const unidade = await criarUnidade();
  const horta = await criarProjeto({ nome: 'Horta', unidade_id: unidade.id, data_inicio: '2020-01-01', data_fim: null });
  const reforco = await criarProjeto({ nome: 'Reforço', unidade_id: unidade.id, data_inicio: '2020-01-01', data_fim: null });
  const crianca = await criarBeneficiario({ nome: 'Criança', data_nascimento: anosAtras(8), cpf: completarCpf('529982247') });
  const jovem = await criarBeneficiario({ nome: 'Jovem', data_nascimento: anosAtras(20) });
  const adulto = await criarBeneficiario({ nome: 'Adulto', data_nascimento: anosAtras(40) });
  await criarBeneficiario({ nome: 'Inativo', ativo: false });
  const vincular = (b, p) => query(
    'INSERT INTO beneficiario_projeto (beneficiario_id, projeto_id, data_entrada) VALUES ($1, $2, $3)', [b.id, p.id, '2021-01-01'],
  );
  await vincular(crianca, horta);
  await vincular(jovem, horta);
  await vincular(adulto, reforco);

  const res = await como('supervisor', '/api/beneficiarios/dashboard?dias=60');
  expect(res.status).toBe(200);
  const d = res.body.dados;
  expect(d.kpis).toEqual({ total: 4, ativos: 3, inativos: 1 });
  expect(d.projetos).toEqual([
    { nome: 'Horta', total: 2, percentual: 66.7 },
    { nome: 'Reforço', total: 1, percentual: 33.3 },
  ]);
  expect(d.perfil).toMatchObject({ criancas: 34, jovens: 33, adultos: 33 });
  const linhaCrianca = d.lista.find((l) => l.nome === 'Criança');
  expect(linhaCrianca).toMatchObject({ cpf: '***.982.247-**', projeto: 'Horta', status: 'ativo' });
  expect(d.lista.find((l) => l.nome === 'Inativo')).toMatchObject({ status: 'inativo', projeto: 'Sem projeto' });

  const admin = await como('admin', '/api/beneficiarios/dashboard');
  expect(admin.body.dados.lista.find((l) => l.nome === 'Criança').cpf).toBe(completarCpf('529982247'));
});

test('período: dias define o intervalo até hoje; dias inválido → 400; visualizador → 403', async () => {
  const res = await como('admin', '/api/beneficiarios/dashboard?dias=90');
  expect(res.body.dados.periodo.data_fim).toBe(dataDeHoje());
  expect((await como('admin', '/api/beneficiarios/dashboard?dias=0')).status).toBe(400);
  expect((await como('admin', '/api/beneficiarios/dashboard?dias=abc')).status).toBe(400);
  expect((await como('visualizador', '/api/beneficiarios/dashboard')).status).toBe(403);
});
