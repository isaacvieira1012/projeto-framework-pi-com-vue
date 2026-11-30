// GET /api/dashboard/unidades (tela unidades.html): status de hoje, evolução mensal e movimentações do período.
jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const { criarUsuario } = require('../helpers/fabricas');
const { dataDeHoje } = require('../../src/utils/validacao');

let admin;
beforeEach(async () => {
  await limparBanco();
  admin = await criarUsuario({ perfil: 'admin', nome: 'Ana Admin' });
});
afterAll(encerrar);

const ver = (url, perfil = 'visualizador') => comoPerfil(request(app).get(url), perfil, admin.id);
const comoAdmin = (req) => comoPerfil(req, 'admin', admin.id);
const kpis = (res) => Object.fromEntries(res.body.kpis.map((k) => [k.chave, k.valor]));
const grafico = (res, chave) => res.body.graficos.find((g) => g.chave === chave).series;

test('banco sem unidades: zeros, gráficos e tabela vazios', async () => {
  const res = await ver('/api/dashboard/unidades');
  expect(res.status).toBe(200);
  expect(res.body.sem_dados).toBe(true);
  expect(kpis(res)).toEqual({ total_unidades: 0, ativas: 0, em_manutencao: 0, inativas: 0 });
  expect(grafico(res, 'por_status')).toEqual([]);
  expect(grafico(res, 'evolucao')).toEqual([]);
  expect(res.body.tabela.linhas).toEqual([]);
});

test('KPIs e pizza por status; evolução pelo mês de cadastro', async () => {
  const unidades = [
    ['A', 'ativa', '2026-05-10'], ['B', 'ativa', '2026-05-20'], ['C', 'em_manutencao', '2026-07-02'], ['D', 'inativa', '2026-10-01'],
  ];
  for (const [nome, status, criado] of unidades) {
    await query('INSERT INTO unidade (nome, status, criado_em) VALUES ($1, $2, $3)', [nome, status, criado]);
  }
  const res = await ver('/api/dashboard/unidades?data_inicio=2026-10-01&data_fim=2026-10-31');
  expect(kpis(res)).toEqual({ total_unidades: 4, ativas: 2, em_manutencao: 1, inativas: 1 });
  expect(grafico(res, 'por_status')).toEqual([
    { rotulo: 'ativa', valor: 2 }, { rotulo: 'em_manutencao', valor: 1 }, { rotulo: 'inativa', valor: 1 },
  ]);
  expect(grafico(res, 'evolucao')).toEqual([
    { rotulo: '2026-05', valor: 2 }, { rotulo: '2026-06', valor: 2 }, { rotulo: '2026-07', valor: 3 },
    { rotulo: '2026-08', valor: 3 }, { rotulo: '2026-09', valor: 3 }, { rotulo: '2026-10', valor: 4 },
  ]);
});

test('movimentações: cadastro, atualização e manutenção vindos do histórico, com responsável e status atual', async () => {
  const criada = await comoAdmin(request(app).post('/api/unidades')).send({ nome: 'Unidade Centro', endereco: 'Rua A, 1' });
  const id = criada.body.dados.id;
  await comoAdmin(request(app).put(`/api/unidades/${id}`)).send({ nome: 'Unidade Centro', endereco: 'Rua B, 2' });
  await comoAdmin(request(app).patch(`/api/unidades/${id}/status`)).send({ status: 'em_manutencao' });

  const hoje = dataDeHoje();
  const res = await ver(`/api/dashboard/unidades?data_inicio=${hoje}&data_fim=${hoje}`);
  expect(res.body.tabela.colunas).toEqual(['data', 'unidade', 'tipo', 'descricao', 'responsavel', 'status']);
  expect(res.body.tabela.linhas.map(({ data, ...resto }) => resto)).toEqual([
    { unidade: 'Unidade Centro', tipo: 'manutencao', descricao: 'Status: Ativa → Em manutenção.', responsavel: 'Ana Admin', status: 'em_manutencao' },
    { unidade: 'Unidade Centro', tipo: 'atualizacao', descricao: 'Atualização de endereço.', responsavel: 'Ana Admin', status: 'em_manutencao' },
    { unidade: 'Unidade Centro', tipo: 'cadastro', descricao: 'Nova unidade cadastrada no sistema.', responsavel: 'Ana Admin', status: 'em_manutencao' },
  ]);

  // Fora do período, a tabela fica vazia (os KPIs continuam o retrato de hoje).
  const antes = await ver('/api/dashboard/unidades?data_inicio=2020-01-01&data_fim=2020-01-31');
  expect(antes.body.tabela.linhas).toEqual([]);
  expect(kpis(antes).total_unidades).toBe(1);
});

test('sem sessão → 401; período invertido → 400', async () => {
  expect((await request(app).get('/api/dashboard/unidades')).status).toBe(401);
  expect((await ver('/api/dashboard/unidades?data_inicio=2026-10-31&data_fim=2026-10-01')).status).toBe(400);
});
