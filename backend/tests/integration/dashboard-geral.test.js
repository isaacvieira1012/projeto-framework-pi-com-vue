jest.mock('../../src/middlewares/autenticacao', () => require('../helpers/autenticacao'));

const request = require('supertest');
const app = require('../../src/app');
const { query, encerrar } = require('../../src/config/database');
const { limparBanco } = require('../helpers/banco');
const { comoPerfil } = require('../helpers/autenticacao');
const {
  criarUsuario, criarUnidade, criarProjeto, criarAtividade, criarBeneficiario, criarAtendimento, criarFrequencia,
  criarVisita, criarCategoria, criarBem,
} = require('../helpers/fabricas');
const { periodoAnterior, variacao } = require('../../src/services/dashboard-geral');

let centro;

// Março de 2026 (período) e fevereiro (anterior, mesmo tamanho: 31 dias → 29/01 a 28/02)
beforeEach(async () => {
  await limparBanco();
  const operador = await criarUsuario({ perfil: 'operador', nome: 'Op' });
  centro = await criarUnidade({ nome: 'Centro' });
  const norte = await criarUnidade({ nome: 'Norte' });
  const educacao = await criarCategoria('Educação');
  const reforco = await criarProjeto({ nome: 'Reforço', unidade_id: centro.id, status: 'em_andamento', responsavel_id: operador.id, data_inicio: '2026-01-10' });
  await criarProjeto({ nome: 'Horta', unidade_id: norte.id, status: 'em_andamento', responsavel_id: operador.id, data_inicio: '2026-02-01' });
  await criarProjeto({ nome: 'Antigo', unidade_id: centro.id, status: 'concluido' });
  await query('INSERT INTO projeto_categoria (projeto_id, categoria_id) VALUES ($1, $2)', [reforco.id, educacao.id]);

  const [maria, joao] = [await criarBeneficiario({ nome: 'Maria' }), await criarBeneficiario({ nome: 'João' })];
  await criarBeneficiario({ nome: 'Inativa', ativo: false });
  const atend = (b, data, situacao = 'concluido', unidadeId = centro.id) => criarAtendimento({ beneficiario_id: b.id, unidade_id: unidadeId, responsavel_id: operador.id, data, situacao });
  await atend(maria, '2026-03-05');
  await atend(joao, '2026-03-10');
  await atend(joao, '2026-03-12', 'cancelado');
  await atend(maria, '2026-03-20', 'concluido', norte.id);
  await atend(maria, '2026-02-15'); // período anterior

  const aula = await criarAtividade({ projeto_id: reforco.id, data: '2026-03-08' });
  await criarFrequencia({ atividade_id: aula.id, beneficiario_id: maria.id, registrado_por: operador.id, status: 'presente' });
  await criarFrequencia({ atividade_id: aula.id, beneficiario_id: joao.id, registrado_por: operador.id, status: 'falta' });
  await query("INSERT INTO refeicao (unidade_id, responsavel_id, data, tipo_refeicao, quantidade_servida) VALUES ($1, $2, '2026-03-03', 'almoco', 120)", [centro.id, operador.id]);
  await criarVisita({ unidade_id: centro.id, responsavel_id: operador.id, data: '2026-03-04', status: 'realizada' });
  await criarBem({ unidade_id: centro.id });
});
afterAll(encerrar);

const pedir = (modulo, params = '?data_inicio=2026-03-01&data_fim=2026-03-31') => comoPerfil(request(app).get(`/api/dashboard/${modulo}${params}`), 'visualizador');
const kpis = (res) => Object.fromEntries(res.body.kpis.map((k) => [k.chave, k]));

test('período anterior de mesmo tamanho e variação', () => {
  expect(periodoAnterior({ data_inicio: '2026-03-01', data_fim: '2026-03-31' })).toEqual({ data_inicio: '2026-01-29', data_fim: '2026-02-28' });
  expect(variacao(3, 1)).toBe(200);
  expect(variacao(5, 0)).toBeNull();
  expect(variacao(null, 2)).toBeNull();
});

test('Início: indicadores do período, comparação com o anterior e link para o detalhe', async () => {
  const res = await pedir('inicio');
  expect(res.status).toBe(200);
  const k = kpis(res);
  expect(k.atendimentos).toMatchObject({ valor: 3, valor_anterior: 1, variacao_percentual: 200, detalhe: '/api/dashboard/atendimentos' });
  expect(k.beneficiarios_atendidos.valor).toBe(2);
  expect(k.taxa_frequencia.valor).toBe(0.5);
  expect(k.refeicoes_servidas.valor).toBe(120);
  expect(k.visitas_realizadas.valor).toBe(1);
  expect(k.bens_ativos.valor).toBe(1);
  expect(k.refeicoes_servidas.variacao_percentual).toBeNull(); // sem base no período anterior
});

test('consistência: o Início bate com os dashboards dos módulos', async () => {
  const k = kpis(await pedir('inicio'));
  const atend = kpis(await pedir('atendimentos'));
  const freq = kpis(await pedir('frequencia'));
  const refe = kpis(await pedir('refeicoes'));
  const visi = kpis(await pedir('visitas'));
  expect(k.atendimentos.valor).toBe(atend.total_atendimentos.valor);
  expect(k.beneficiarios_atendidos.valor).toBe(atend.beneficiarios_atendidos.valor);
  expect(k.taxa_frequencia.valor).toBe(freq.taxa_frequencia.valor);
  expect(k.refeicoes_servidas.valor).toBe(refe.refeicoes_servidas.valor);
  expect(k.visitas_realizadas.valor).toBe(visi.realizadas.valor);
});

test('Institucional: KPIs, atendimentos por mês, projetos por categoria e a tabela de projetos em andamento', async () => {
  const res = await pedir('institucional', '?data_inicio=2026-01-01&data_fim=2026-03-31');
  const k = kpis(res);
  expect(k.total_atendimentos.valor).toBe(4);
  expect(k.beneficiarios_ativos.valor).toBe(2);
  expect(k.projetos_em_andamento.valor).toBe(2);
  const grafico = (chave) => res.body.graficos.find((g) => g.chave === chave).series;
  expect(grafico('atendimentos_por_mes')).toEqual([{ rotulo: '2026-02', valor: 1 }, { rotulo: '2026-03', valor: 3 }]);
  expect(grafico('projetos_por_categoria')).toEqual([{ rotulo: 'Educação', valor: 1 }, { rotulo: 'Sem categoria', valor: 1 }]);
  expect(res.body.tabela.linhas.map((l) => l.nome)).toEqual(['Horta', 'Reforço']);
});

test('filtro de unidade', async () => {
  const k = kpis(await pedir('institucional', `?data_inicio=2026-03-01&data_fim=2026-03-31&unidade_id=${centro.id}`));
  expect(k.total_atendimentos.valor).toBe(2);
  expect(k.projetos_em_andamento.valor).toBe(1);
  expect(k.beneficiarios_ativos.rotulo).toMatch(/unidade/);
});

test('período vazio → sem_dados; todos os perfis leem', async () => {
  expect((await pedir('inicio', '?data_inicio=2025-06-01&data_fim=2025-06-30')).body.sem_dados).toBe(true);
  for (const perfil of ['admin', 'supervisor', 'operador']) {
    expect((await comoPerfil(request(app).get('/api/dashboard/institucional'), perfil)).status).toBe(200);
  }
});
